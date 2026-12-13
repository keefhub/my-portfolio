// `factory design <goal>`: the design stage (docs/factory/design-stage.md). One design for a goal, before its first slice:
//
//   designer (opus) -> design-lint -> design review -> Status: reviewed -> boundary tests -> one commit
//
// The designer gets two attempts in all (counted from the reports on disk, so across runs), whichever check failed; the
// boundary tests get two. Each worker may change only its own files: the tree is compared before and after it runs.
// `design <goal> --check-complete` is the check before acceptance: every path the design adds exists, the design is
// `Status: reviewed` and the design spec passes. A stop goes through `failWithStop` with the goal as the slug (its event
// lands in docs/requirements/<goal>-events.jsonl).
//
// Resume: run the same command. A DONE design report whose design file passes the lint now skips the designer; the review
// and the boundary tests always run again, since a verdict belongs to the file it read.

import fs from "node:fs";
import path from "node:path";
import { boundaryNumbers, lintDesign, runOrder, sliceBlocks } from "./designLint";
import {
  checkSlug,
  commitPaths,
  designPathOf,
  designSpecPath,
  eventsPath,
  git,
  lastFeatureAttempt,
  parseArgs,
  pushHead,
  readJson,
  refuse,
  requireWorkBranch,
  runDesignSpec,
  runDir,
  say,
  takeLock,
  writeBrief,
} from "./lib";
import { createRunner, findingLines, reportFileOf, type Report, type Runner } from "./runner";
import { failWithStop } from "./stop";
import { dirtySnapshot, strayChanges } from "./tree";

const MAP = "docs/factory/extension-points.md";
const intentPath = (goal: string): string => `docs/requirements/${goal}-intent.md`;
const decompositionPath = (goal: string): string => `docs/requirements/${goal}.md`;
const MAX_DESIGN_ATTEMPTS = 2;
const MAX_TEST_ATTEMPTS = 2;

type Ctx = { goal: string; design: string; specFile: string; runner: Runner; stopWith: (token: string, lines: string[]) => never };

/** True when a commit of the current branch's history carries both `Factory-Stage: design` and `Factory-Goal: <goal>`. */
function designCommitted(goal: string): boolean {
  const r = git(["log", "HEAD", "--format=%H", "--all-match", "--grep=^Factory-Stage: design$", `--grep=^Factory-Goal: ${goal}$`]);
  return r.status === 0 && r.out.trim() !== "";
}

/** Why a design spec cannot count as the design's boundary tests (empty when each rule has exactly one real test). */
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
  for (const m of text.matchAll(/\.(skip|fixme|fail|only)\s*\(/g)) out.push(`FAIL ${file}: \`.${m[1]}(\` makes a test vacuous; every boundary test must run`);
  return out;
}

/** One goal-level worker; it may change only `allowed` (and the goal's events file): any other changed path is the stop `design-failed`. */
function guarded(ctx: Ctx, station: string, attempt: number, brief: string | undefined, allowed: string[]): Report {
  const before = dirtySnapshot();
  const report = ctx.runner.worker([station, ctx.goal, "--attempt", String(attempt), ...(brief === undefined ? [] : ["--brief", brief])], reportFileOf(ctx.goal, station, "goal", attempt));
  const stray = strayChanges(before, [...allowed, eventsPath(ctx.goal, true)]);
  if (stray.length > 0) ctx.stopWith("design-failed", [`the ${station} worker changed files that are not its own:`, ...stray]);
  return report;
}

/** A review passes only when it says PASS and carries no blocking finding. */
const reviewPassed = (r: Report): boolean => r.status === "PASS" && !(r.findings ?? []).some((f) => f.severity === "blocking");

/** The designer, the lint and the review, two design attempts in all. Returns once a review passed. */
function designLoop(ctx: Ctx): void {
  const { goal, design } = ctx;
  let used = lastFeatureAttempt(goal, "design", "goal");
  const earlier = used > 0 ? readJson<Report>(reportFileOf(goal, "design", "goal", used)) : null;
  let needDesign = !(earlier?.status === "DONE" && fs.existsSync(design) && lintDesign(goal).ok);
  if (!needDesign) {
    ctx.runner.markRan();
    say(`resuming: ${design} is a finished design that passes the lint; the designer is not run again`);
  }
  let brief: string | undefined;
  for (;;) {
    if (needDesign) {
      if (used >= MAX_DESIGN_ATTEMPTS) return ctx.stopWith("design-failed", [`${used} design attempts are already on disk and the design does not pass the lint`, ...lintDesign(goal).lines]);
      const n = ++used;
      const report = guarded(ctx, "design", n, brief, [design, MAP]);
      if (report.status === "BLOCKED") return ctx.stopWith("design-failed", ["the designer reported BLOCKED", ...findingLines(report)]);
      const lint = lintDesign(goal);
      for (const l of lint.lines) say(l);
      if (!lint.ok) {
        if (used >= MAX_DESIGN_ATTEMPTS) return ctx.stopWith("design-failed", ["the design lint still fails after the second attempt", ...lint.lines]);
        say(`design-lint FAIL ${lint.broken[0]}: one more design attempt`);
        brief = writeBrief(goal, `design-lint-a${n}`, "The design lint failed", lint.lines);
        continue;
      }
    }
    needDesign = true;
    const stories = runOrder(fs.readFileSync(decompositionPath(goal), "utf8")).filter((r) => !r.blocked).map((r) => `Story: docs/features/${r.slug}/story.md`);
    const input = writeBrief(goal, `design-review-input-a${used}`, "What to review", [`Goal: ${goal}`, `Intent: ${intentPath(goal)}`, `Decomposition: ${decompositionPath(goal)}`, ...stories, `Design: ${design}`, `Map: ${MAP}`]);
    const review = guarded(ctx, "design-review", used, input, []);
    if (reviewPassed(review)) return;
    if (used >= MAX_DESIGN_ATTEMPTS) return ctx.stopWith("design-failed", ["the design review still fails after the second attempt", ...findingLines(review)]);
    say("design review FAIL: one more design attempt");
    brief = writeBrief(goal, `design-review-a${used}`, "The design review found problems", findingLines(review));
  }
}

/** The boundary tests: one real, passing test per rule, two attempts. */
function testsLoop(ctx: Ctx): void {
  const { goal, design, specFile } = ctx;
  const want = boundaryNumbers(fs.readFileSync(design, "utf8"));
  let brief: string | undefined;
  for (let n = 1; ; n++) {
    const report = guarded(ctx, "design-tests", n, brief, [specFile]);
    let lines: string[];
    if (report.status === "BLOCKED") lines = ["the design-tests worker reported BLOCKED", ...findingLines(report)];
    else {
      lines = specProblems(goal, fs.readFileSync(design, "utf8"));
      if (lines.length === 0) {
        const r = runDesignSpec(goal, path.join(runDir(goal), "design-spec.log"));
        say(r.lines.join("\n").trimEnd());
        if (!r.ok) lines = r.lines;
        else if (r.passed === null) {
          say("note: the run wrote no JSON report, so the passed tests were not counted");
          return;
        } else lines = want.filter((b) => !r.passed?.includes(b)).map((b) => `FAIL DESIGN-B${b} did not pass when the spec ran (skipped, or not in the JSON report)`);
        if (lines.length === 0) return;
      }
      for (const l of lines) say(l);
    }
    if (n >= MAX_TEST_ATTEMPTS) return ctx.stopWith("design-failed", ["the design tests still fail after the second attempt", ...lines]);
    brief = writeBrief(goal, `design-tests-a${n}`, "The design tests failed", lines);
  }
}

/** The one commit of the stage: the design, the map, the design spec and the goal's events, by path, then the push. */
function commitDesign(ctx: Ctx, noPush: boolean): string {
  const { goal } = ctx;
  const made = commitPaths({ slug: goal, paths: [ctx.design, MAP, ctx.specFile, eventsPath(goal, true)], subject: `docs(${goal}): design`, stage: "design", extra: [`Factory-Goal: ${goal}`] });
  if (!made.ok) return ctx.stopWith(made.reason === "staged-outside" ? "refused-staged-outside-the-step" : made.reason, made.detail);
  if (noPush) return `committed ${made.sha} (not pushed)`;
  if (!pushHead()) return ctx.stopWith("push-failed", [`committed ${made.sha}, the push was rejected`]);
  return `committed ${made.sha} and pushed`;
}

/** `design <goal> --check-complete`: the design is reviewed, every path any slice adds exists and the design spec passes; else the stop `design-incomplete`. */
function checkComplete(ctx: Ctx): string {
  const { goal, design } = ctx;
  if (!fs.existsSync(design)) return refuse("design-missing");
  const text = fs.readFileSync(design, "utf8");
  if (!/^Status: reviewed\s*$/m.test(text)) return ctx.stopWith("design-incomplete", [`FAIL ${design} is not "Status: reviewed": only the design stage sets it, after a passing review`]);
  const adds = sliceBlocks(text).flatMap((b) => b.adds.map((p) => ({ slice: b.slug, path: p })));
  const missing = adds.filter((a) => !fs.existsSync(a.path));
  if (missing.length > 0) {
    const lines = missing.map((m) => `FAIL ${m.path} is added by ${m.slice} and does not exist`);
    for (const l of lines) say(l);
    return ctx.stopWith("design-incomplete", lines);
  }
  const r = runDesignSpec(goal, path.join(runDir(goal), "design-spec.log"));
  say(r.lines.join("\n").trimEnd());
  if (!r.ok) return ctx.stopWith("design-incomplete", r.lines);
  return `${adds.length} added path(s) exist and the design spec passes`;
}

export function cmdDesign(args: string[]): string {
  const p = parseArgs(args, [], ["pr", "no-push", "check-complete"]);
  const goal = checkSlug(p.positional[0]);
  if (p.positional.length > 1) refuse("too-many-arguments");
  if (!fs.existsSync(intentPath(goal))) refuse("intent-missing");
  if (!fs.existsSync(decompositionPath(goal))) refuse("decomposition-missing");
  if (fs.existsSync(path.join("docs", "features", goal))) refuse("goal-slug-is-a-feature");
  const branch = requireWorkBranch();
  const noPush = p.bools.has("no-push");
  const prBranch = p.bools.has("pr") && !noPush ? branch : null;
  const stopWith = (token: string, lines: string[]): never => failWithStop(goal, token, lines, { detailName: "stop-detail", branch: prBranch, goal: true });
  const ctx: Ctx = { goal, design: designPathOf(goal), specFile: designSpecPath(goal), runner: createRunner(stopWith), stopWith };

  if (p.bools.has("check-complete")) {
    takeLock();
    return checkComplete(ctx);
  }
  if (designCommitted(goal)) return "already-done";
  takeLock();
  fs.mkdirSync(path.join(runDir(goal), "briefs"), { recursive: true });
  fs.rmSync(path.join(runDir(goal), "stop.md"), { force: true });

  designLoop(ctx);
  // Reviewed: the conveyor sets it, not a worker.
  const text = fs.readFileSync(ctx.design, "utf8");
  fs.writeFileSync(ctx.design, text.replace(/^Status: .*$/m, "Status: reviewed"));
  testsLoop(ctx);
  return commitDesign(ctx, noPush);
}
