// `factory design <goal>`: the design stage (docs/factory/design-stage.md). One design for a goal, before its first slice:
//
//   designer (opus) -> design-lint -> design review -> Status: reviewed -> boundary tests -> one commit
//
// The designer gets two attempts in all, whichever check failed (the lint or the review); the boundary tests get two.
// `design <goal> --check-complete` is the check before acceptance: every path the design adds exists and its spec passes.
// A stop goes through `failWithStop` with the goal as the slug; its event lands in docs/requirements/<goal>-events.jsonl.
//
// Resume: run the same command. A DONE design report whose design file still has the hash the lint passed on skips the
// designer; the review and the boundary tests always run again, since a verdict belongs to the file it read.

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { boundaryNumbers, lintDesign, runOrder, sliceBlocks } from "./designLint";
import { cmdDispatch } from "./dispatch";
import {
  appendEvent,
  capture,
  checkSlug,
  designPathOf,
  designSpecPath,
  eventsPath,
  git,
  gitLiteral,
  parseArgs,
  readJson,
  refuse,
  requireWorkBranch,
  runDesignSpec,
  runDir,
  runId,
  say,
  takeLock,
  writeBrief,
  writeFileDeep,
  type Finish,
} from "./lib";
import { failWithStop } from "./stop";

type Report = { status?: string; summary?: string; findings?: { file: string; line: number; severity: string; summary: string }[] };

const MAP = "docs/factory/extension-points.md";
const intentPath = (goal: string): string => `docs/requirements/${goal}-intent.md`;
const decompositionPath = (goal: string): string => `docs/requirements/${goal}.md`;
const reportFile = (goal: string, station: string, attempt: number): string => path.join(runDir(goal), "reports", `${station}-goal-a${attempt}.json`);
const lintRecordFile = (goal: string): string => path.join(runDir(goal), "design-lint.json");

/** The highest attempt number of a goal-level station's report (0 when there is none). */
function lastGoalAttempt(goal: string, station: string): number {
  const dir = path.join(runDir(goal), "reports");
  let max = 0;
  for (const f of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
    const m = new RegExp(`^${station}-goal-a(\\d+)\\.json$`).exec(f);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return max;
}

/** Hash of the design with its Status line left out: the conveyor's own `Status: reviewed` must not undo a passed lint. */
const designHash = (text: string): string => crypto.createHash("sha256").update(text.replace(/^Status: .*$/m, "Status: draft")).digest("hex");

function findingLines(r: Report | null): string[] {
  if (r === null) return ["(the review report could not be read)"];
  return [r.summary ?? "", ...(r.findings ?? []).map((f) => `${f.severity} ${f.file}:${f.line} ${f.summary}`)];
}

/** True when a commit of the branch history carries both `Factory-Stage: design` and `Factory-Goal: <goal>`. */
function designCommitted(goal: string): boolean {
  const r = git(["log", "--format=%H", "--all-match", "--grep=^Factory-Stage: design$", `--grep=^Factory-Goal: ${goal}$`]);
  return r.status === 0 && r.out.trim() !== "";
}

/** Why a design spec's test titles do not match the design's Boundaries (empty when exactly one `DESIGN-B<n>:` test per rule). */
function specProblems(goal: string, design: string): string[] {
  const file = designSpecPath(goal);
  if (!fs.existsSync(file)) return [`FAIL ${file} does not exist`];
  const text = fs.readFileSync(file, "utf8");
  const found = [...text.matchAll(/["'`]DESIGN-B(\d+):/g)].map((m) => Number(m[1]));
  const want = boundaryNumbers(design);
  const out: string[] = [];
  for (const n of want) {
    const count = found.filter((f) => f === n).length;
    if (count !== 1) out.push(`FAIL ${file}: Boundaries rule B${n} has ${count} DESIGN-B${n}: tests (want exactly 1)`);
  }
  for (const n of new Set(found)) if (!want.includes(n)) out.push(`FAIL ${file}: DESIGN-B${n}: matches no rule of the Boundaries`);
  return out;
}

export function cmdDesign(args: string[]): string {
  const p = parseArgs(args, [], ["pr", "no-push", "check-complete"]);
  const goal = checkSlug(p.positional[0]);
  if (p.positional.length > 1) refuse("too-many-arguments");
  if (!fs.existsSync(intentPath(goal))) refuse("intent-missing");
  if (!fs.existsSync(decompositionPath(goal))) refuse("decomposition-missing");
  const branch = requireWorkBranch();
  const noPush = p.bools.has("no-push");
  const design = designPathOf(goal);
  const specFile = designSpecPath(goal);
  const prBranch = p.bools.has("pr") && !noPush ? branch : null;

  // A worker has run (or earlier workers' files are in the tree) once this is set: from then on any REFUSED is a stop.
  let workerRan = false;
  const stopWith = (token: string, lines: string[]): never => failWithStop(goal, token, lines, { detailName: "stop-detail", branch: prBranch });

  if (p.bools.has("check-complete")) {
    takeLock();
    return checkComplete(goal, stopWith);
  }

  if (designCommitted(goal)) return "already-done";
  takeLock();
  fs.mkdirSync(path.join(runDir(goal), "briefs"), { recursive: true });
  fs.rmSync(path.join(runDir(goal), "stop.md"), { force: true });

  /** Runs one conveyor command in-process: a REFUSED is a plain refusal until a worker has run, and a stop after that. */
  const run = (fn: (a: string[]) => string, a: string[]): { ok: boolean; reason: string; lines: string[] } => {
    const c = capture(() => fn(a));
    if (c.finish === null) return { ok: true, reason: String(c.result), lines: c.lines };
    const finish: Finish = c.finish;
    if (finish.verdict === "REFUSED") {
      if (!workerRan) throw finish;
      return stopWith(`refused-${finish.reason.split(" ")[0]}`, [`REFUSED ${finish.reason}`, ...c.lines]);
    }
    return { ok: false, reason: finish.reason, lines: c.lines };
  };

  /** One goal-level worker. A fault is a stop; a BLOCKED answer is the stop `design-failed` with the report as its detail. */
  const worker = (station: string, attempt: number, brief?: string): Report => {
    const r = run(cmdDispatch, [station, goal, "--attempt", String(attempt), ...(brief === undefined ? [] : ["--brief", brief])]);
    if (!r.ok) return stopWith("station-fault", r.lines);
    workerRan = true;
    const file = reportFile(goal, station, attempt);
    const report = readJson<Report>(file);
    if (report === null) return stopWith("report-unreadable", [file]);
    if (report.status === "BLOCKED") return stopWith("design-failed", [`${station} reported BLOCKED`, report.summary ?? "", ...findingLines(report).slice(1)]);
    return report;
  };

  // ---- the designer, the lint and the review: two design attempts in all ----
  const lastDesign = lastGoalAttempt(goal, "design");
  let next = lastDesign + 1;
  let current = 0; // the attempt number of the design the checks are about
  let used = 0;
  let needDesign = true;
  let brief: string | undefined;
  const earlier = lastDesign > 0 ? readJson<Report>(reportFile(goal, "design", lastDesign)) : null;
  const recorded = readJson<{ hash?: string; ok?: boolean }>(lintRecordFile(goal));
  if (earlier?.status === "DONE" && recorded?.ok === true && fs.existsSync(design) && recorded.hash === designHash(fs.readFileSync(design, "utf8"))) {
    needDesign = false;
    current = lastDesign;
    used = 1;
    workerRan = true;
    say(`resuming: ${design} is a finished design that passed the lint; the designer is not run again`);
  }
  for (;;) {
    if (needDesign) {
      const n = next++;
      worker("design", n, brief);
      used++;
      current = n;
      const lint = lintDesign(goal);
      for (const l of lint.lines) say(l);
      writeFileDeep(lintRecordFile(goal), JSON.stringify({ hash: fs.existsSync(design) ? designHash(fs.readFileSync(design, "utf8")) : null, ok: lint.ok }) + "\n");
      if (!lint.ok) {
        if (used >= 2) return stopWith("design-failed", ["the design lint still fails after the second attempt", ...lint.lines]);
        say(`design-lint FAIL ${lint.broken[0]}: one more design attempt`);
        brief = writeBrief(goal, `design-lint-a${n}`, "The design lint failed", lint.lines);
        continue;
      }
    }
    needDesign = true;
    const stories = runOrder(fs.readFileSync(decompositionPath(goal), "utf8")).filter((r) => !r.blocked).map((r) => `Story: docs/features/${r.slug}/story.md`);
    const input = writeBrief(goal, `design-review-input-a${current}`, "What to review", [`Goal: ${goal}`, `Intent: ${intentPath(goal)}`, `Decomposition: ${decompositionPath(goal)}`, ...stories, `Design: ${design}`, `Map: ${MAP}`]);
    const review = worker("design-review", current, input);
    if (review.status === "PASS") break;
    if (used >= 2) return stopWith("design-failed", ["the design review still fails after the second attempt", ...findingLines(review)]);
    say("design review FAIL: one more design attempt");
    brief = writeBrief(goal, `design-review-a${current}`, "The design review found problems", findingLines(review));
  }

  // ---- reviewed: the conveyor sets it, not a worker ----
  const text = fs.readFileSync(design, "utf8");
  fs.writeFileSync(design, /^Status: .*$/m.test(text) ? text.replace(/^Status: .*$/m, "Status: reviewed") : text);

  // ---- the boundary tests: one per rule, all passing on the current tree ----
  let testsBrief: string | undefined;
  for (let n = 1; ; n++) {
    worker("design-tests", n, testsBrief);
    let lines = specProblems(goal, fs.readFileSync(design, "utf8"));
    if (lines.length === 0) {
      const r = runDesignSpec(goal, path.join(runDir(goal), "design-spec.log"));
      say(r.lines.join("\n").trimEnd());
      if (r.ok) break;
      lines = r.lines;
    } else for (const l of lines) say(l);
    if (n >= 2) return stopWith("design-failed", ["the design tests still fail after the second attempt", ...lines]);
    testsBrief = writeBrief(goal, `design-tests-a${n}`, "The design tests failed", lines);
  }

  // ---- commit: the design, the map, the design spec and the goal's events, by path ----
  const events = eventsPath(goal);
  appendEvent({ type: "commit", slug: goal, outcome: "committed", detail: "design" });
  const paths = [design, MAP, specFile, events];
  const staged = git(["diff", "--cached", "--name-only", "-z"]).out.split("\0").filter(Boolean);
  const stray = staged.filter((x) => !paths.includes(x));
  if (stray.length > 0) return stopWith("refused-staged-outside-the-design", stray.slice(0, 5));
  const add = gitLiteral(["add", "--", ...paths]);
  if (add.status !== 0) return stopWith("git-add-failed", [add.err.split("\n")[0]]);
  const subject = `docs(${goal}): design`;
  const trailers = [`Factory-Run: ${runId(goal)}`, "Factory-Stage: design", `Factory-Goal: ${goal}`].join("\n");
  const commit = gitLiteral(["commit", "--only", "-m", subject, "-m", trailers, "--", ...paths]);
  if (commit.status !== 0) return stopWith("git-commit-failed", [(commit.err || commit.out).split("\n")[0]]);
  const sha = git(["rev-parse", "--short", "HEAD"]).out.trim();
  say(`committed ${sha}: ${subject}`);
  if (noPush) return `committed ${sha} (not pushed)`;
  const push = git(["push", "-u", "origin", "HEAD"]);
  if (push.status !== 0) {
    say(push.err.trim());
    return stopWith("push-failed", [`committed ${sha}, the push was rejected`]);
  }
  return `committed ${sha} and pushed`;
}

/** `design <goal> --check-complete`: every path any slice adds exists and the design spec passes; else the stop `design-incomplete`. */
function checkComplete(goal: string, stopWith: (token: string, lines: string[]) => never): string {
  const design = designPathOf(goal);
  if (!fs.existsSync(design)) return refuse("design-missing");
  const adds = sliceBlocks(fs.readFileSync(design, "utf8")).flatMap((b) => b.adds.map((p) => ({ slice: b.slug, path: p })));
  const missing = adds.filter((a) => !fs.existsSync(a.path));
  if (missing.length > 0) {
    const lines = missing.map((m) => `FAIL ${m.path} is added by ${m.slice} and does not exist`);
    for (const l of lines) say(l);
    return stopWith("design-incomplete", lines);
  }
  const r = runDesignSpec(goal, path.join(runDir(goal), "design-spec.log"));
  say(r.lines.join("\n").trimEnd());
  if (!r.ok) return stopWith("design-incomplete", r.lines);
  return `${adds.length} added path(s) exist and the design spec passes`;
}
