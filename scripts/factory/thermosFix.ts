// `factory thermos-fix <goal> <finding-id> --brief <file> --files <path>[,<path>...] [--pr] [--no-push]`: the fix of one
// blocking thermos finding, through the conveyor, however many slices' files it names. The thermos stage of /agentic-run
// writes the finding's brief; this command does the rest, so a finding no single Step owns is no longer left open.
//
//   1. refusals (nothing done): bad arguments, no brief, no decomposition or no slice in its Run order, a protected branch,
//      a dirty tree beyond bookkeeping. The lock is taken.
//   2. the host slice: the LAST slice in the goal's Run order whose spec.md Steps list any of --files (any verb); with none,
//      the last slice in Run order. (A BLOCKED slice or one with no spec.md has no Steps and is never the host.)
//   3. resume: a commit `docs(<slice>): add a thermos fix step (<id>)` means the Step is written; the writer is not run again.
//      A Step that is committed and a slice whose completion was recorded after it: OK `already-done`.
//   4. the Step, written by the spec writer (`spec-revise`): ONE new last Step of Section 8, `thermos fix (<id>)`, Risk high,
//      listing every file the fix needs (any slice's) and, for a bug, an e2e test that fails today. The conveyor checks the
//      writer in code (rules unchanged, exactly one Step added and last, the heading, Risk high), undoes it and stops
//      `thermos-fix-refused` when it fails, and commits spec.md (and impact.md) as `docs(<slice>): add a thermos fix step
//      (<id>)` (stage `thermos-fix`). That commit is neither a plan correction nor a rule revision (their counts grep other
//      subjects). A new existing screen in the Step is allowed, and printed.
//   5. the Step is built by `step` (tests, red, implement, gate, risk review, commit). BLOCKED: stop `thermos-fix-refused`
//      (the plan is not renegotiated here). Any FAIL is a stop `step` already wrote.
//   6. the slice is verified again: `complete --verify`, then `complete --finish` (a short completion.md is written when none).
//   7. recorded as a `completion` event of the goal with outcome `thermos-fix`; OK
//      `thermos fix <id>: step <N> of <slice> committed <sha>, slice re-verified`.
// A stop is written the way `revise` writes one (a draft pull request with `--pr`, none with `--no-push`).

import fs from "node:fs";
import path from "node:path";
import { cmdComplete } from "./complete";
import { runOrder } from "./designModel";
import { cmdDispatch } from "./dispatch";
import { listedPaths, newScreens, ruleText } from "./planCorrection";
import { appendEvent, capture, checkSlug, commitFailure, commitPaths, git, gitLiteral, goalScope, lastFeatureAttempt, parseArgs, pushHead, readJson, refuse, requireWorkBranch, runDir, say, takeLock, warn, writeFileDeep } from "./lib";
import { specPath } from "./spec";
import { cmdStep } from "./step";
import { failWithStop } from "./stop";
import { cmdCheckTree } from "./tree";

export const FINDING_ID = /^[A-Z][A-Z0-9]*\d+$/;

export type SpecStep = { number: number; heading: string; text: string };

/** The Steps of Section 8 of a spec's text, in order, each with its heading line and its whole block. */
export function stepsOf(spec: string): SpecStep[] {
  const out: SpecStep[] = [];
  let on = false;
  for (const line of spec.split("\n")) {
    if (/^## 8[. ]/.test(line)) {
      on = true;
      continue;
    }
    if (on && /^## /.test(line) && !/^## Phase/.test(line)) break;
    if (!on) continue;
    const m = /^### Step (\d+)/.exec(line);
    if (m) out.push({ number: Number(m[1]), heading: line, text: line });
    else if (out.length > 0) out[out.length - 1].text += "\n" + line;
  }
  return out;
}

/** The last Step whose heading names this finding's fix. */
export const fixStepOf = (spec: string, id: string): SpecStep | null => stepsOf(spec).filter((s) => s.heading.includes(`thermos fix (${id})`)).pop() ?? null;

/** What is wrong with the writer's spec, as lines (empty: it is the one new last Step and nothing else of the rules changed). */
export function checkAddedStep(before: string, after: string, id: string): string[] {
  const problems: string[] = [];
  if (ruleText(after) !== ruleText(before)) problems.push("a rule of the spec (before Section 8) was changed");
  const was = stepsOf(before).map((s) => s.number);
  const now = stepsOf(after);
  const expected = (was.length === 0 ? 0 : Math.max(...was)) + 1;
  if (now.length !== was.length + 1 || now.slice(0, was.length).some((s, i) => s.number !== was[i])) {
    problems.push(`expected exactly one new Step after the existing ${was.length}, found ${now.length} Step(s) (${now.map((s) => s.number).join(", ")})`);
    return problems;
  }
  const last = now[now.length - 1];
  if (last.number !== expected) problems.push(`the new Step is numbered ${last.number}, expected ${expected}`);
  if (!last.heading.includes(`thermos fix (${id})`)) problems.push(`the new Step's heading does not contain "thermos fix (${id})"`);
  if (!/^- \*\*Risk:\*\*\s*high/im.test(last.text)) problems.push("the new Step's Risk line does not say high");
  return problems;
}

export type HostSlice = { slug: string; spec: string | null };

/** The host: the last slice (in the order given) whose spec lists any of the files; none: the last slice with a spec. */
export function chooseHost(files: string[], slices: HostSlice[]): { slug: string; why: string } | null {
  const withSpec = slices.filter((s): s is { slug: string; spec: string } => s.spec !== null);
  let hit: string | null = null;
  for (const s of withSpec) if (files.some((f) => listedPaths(s.spec).has(f))) hit = s.slug;
  if (hit !== null) return { slug: hit, why: "the last slice in Run order whose Steps list one of the finding's files" };
  const last = withSpec[withSpec.length - 1];
  return last === undefined ? null : { slug: last.slug, why: "no slice lists the finding's files: the last slice in Run order" };
}

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const subjectOf = (slice: string, id: string): string => `docs(${slice}): add a thermos fix step (${id})`;
const newest = (re: string): string => git(["rev-list", "-1", "-E", `--grep=${re}`, "HEAD"]).out.trim();
const isAncestor = (a: string, b: string): boolean => git(["merge-base", "--is-ancestor", a, b]).status === 0;

export function cmdThermosFix(args: string[]): string {
  const p = parseArgs(args, ["brief", "files"], ["pr", "no-push"]);
  const goal = checkSlug(p.positional[0]);
  const id = p.positional[1];
  if (id === undefined || !FINDING_ID.test(id)) return refuse("bad-finding-id");
  if (p.positional.length > 2) refuse("too-many-arguments");
  const brief = p.flags.brief;
  if (brief === undefined) return refuse("missing-brief");
  const filesFlag = p.flags.files;
  if (filesFlag === undefined) return refuse("missing-files");
  const files = filesFlag.split(",").map((f) => f.trim()).filter(Boolean);
  if (files.length === 0 || files.some((f) => path.isAbsolute(f) || f.split("/").includes("..") || /\s/.test(f))) return refuse("bad-files");
  if (!fs.existsSync(brief)) return refuse("brief-missing");
  const decomposition = `docs/requirements/${goal}.md`;
  if (!fs.existsSync(decomposition)) return refuse("decomposition-missing");
  const rows = runOrder(fs.readFileSync(decomposition, "utf8"));
  if (rows.length === 0) return refuse("no-slices-in-run-order");
  const branch = requireWorkBranch();
  takeLock();

  // ---- the host slice ----
  const host = chooseHost(files, rows.filter((r) => !r.blocked).map((r) => ({ slug: r.slug, spec: fs.existsSync(specPath(r.slug)) ? fs.readFileSync(specPath(r.slug), "utf8") : null })));
  if (host === null) return refuse("no-slice-with-a-spec");
  const slice = host.slug;
  say(`host slice: ${slice} (${host.why})`);
  const t = capture(() => cmdCheckTree([slice]));
  if (t.finish !== null) throw t.finish;

  const noPush = p.bools.has("no-push");
  const pr = p.bools.has("pr") && !noPush ? branch : null;
  const stop = (reason: string, lines: string[]): never => failWithStop(slice, reason, lines, { detailName: `stop-detail-thermos-fix-${id.toLowerCase()}`, branch: pr, step: null });
  const spec = specPath(slice);
  const impact = `docs/features/${slice}/impact.md`;
  fs.rmSync(path.join(runDir(slice), "stop.md"), { force: true }); // a resumed run is no longer stopped

  // ---- resume, or the Step ----
  const written = newest(`^${escapeRe(subjectOf(slice, id))}$`) !== "";
  let step: number;
  if (written) {
    const found = fixStepOf(fs.readFileSync(spec, "utf8"), id);
    if (found === null) return stop("thermos-fix-refused", [`the commit "${subjectOf(slice, id)}" exists but no Step of ${spec} has "thermos fix (${id})" in its heading`]);
    step = found.number;
    say(`resuming: the Step for ${id} is step ${step} of ${slice}; the spec writer is not run again`);
    const stepCommit = git(["log", "-1", "--format=%H", "-E", `--grep=^Factory-Step: ${escapeRe(slice)}/${step}$`]).out.trim();
    const recorded = newest(`^(docs\\(${escapeRe(slice)}\\): mark implementation complete|chore\\(${escapeRe(slice)}\\): factory log after a completion fix)`);
    if (stepCommit !== "" && recorded !== "" && isAncestor(stepCommit, recorded)) return "already-done";
  } else {
    const dirty = git(["status", "--porcelain", "--", spec, impact]).out.trim();
    if (dirty !== "") return refuse("spec-dirty");
    const attempt = lastFeatureAttempt(slice, "spec-revise") + 1;
    const before = git(["show", `HEAD:${spec}`]).out;
    const next = (stepsOf(before).length === 0 ? 0 : Math.max(...stepsOf(before).map((s) => s.number))) + 1;
    const lower = id.toLowerCase();
    const writerBrief = path.join(runDir(slice), "briefs", `thermos-fix-${id}.md`);
    writeFileDeep(writerBrief, [
      `# Add the Step that fixes thermos finding ${id}`,
      ``,
      `Read the finding's brief: ${brief}. It names the finding, its class, why it is blocking and the reviewer report to read. Read that report too.`,
      `The files the finding names: ${files.join(", ")}.`,
      ``,
      `Append ONE new Step at the end of Section 8 of ${spec}, headed exactly \`### Step ${next} — thermos fix (${id}): <short title>\`. Change nothing before \`## 8.\` (no rule, no test row, no decision) and no existing Step; add a Version history row.`,
      ``,
      `- The Step's Files may list files of any slice: every file the fix needs, each with add, change or delete. The slice only hosts the Step.`,
      `- When the finding is a bug, a regression, a security issue or a broken rule (any class other than pure structure or maintainability), the Step's Files must \`add\` an e2e test file \`e2e/${goal}-thermos-${lower}.spec.ts\` whose tests fail on today's code and pass once the fix is made.`,
      `- When the finding is structure only, the Step adds no test, but its Verify must name the e2e specs of every slice whose files it changes.`,
      `- \`Risk: high\`, always.`,
      `- Verify always includes \`npm run typecheck\` and \`npm run lint:new\`.`,
      ``,
      `Write the plan against the branch's last commit. If the fix cannot be made without changing a rule of the spec, or without something intent §4 does not approve, report BLOCKED with the reason.`,
      ``,
    ].join("\n"));
    const d = capture(() => cmdDispatch(["spec-revise", slice, "--attempt", String(attempt), "--brief", writerBrief]));
    if (d.finish !== null) {
      if (d.finish.verdict === "REFUSED") throw d.finish;
      return stop("station-fault", d.lines);
    }
    const reportFile = path.join(runDir(slice), "reports", `spec-revise-feature-a${attempt}.json`);
    const report = readJson<{ status?: string; summary?: string }>(reportFile);
    if (report === null) return stop("report-unreadable", [reportFile]);
    const tracked = git(["cat-file", "-e", `HEAD:${impact}`]).status === 0;
    const undo = (): void => {
      gitLiteral(["checkout", "HEAD", "--", spec, ...(tracked ? [impact] : [])]);
      if (!tracked) fs.rmSync(impact, { force: true });
    };
    if (report.status === "BLOCKED") {
      undo();
      return stop("thermos-fix-refused", [`the spec writer reported BLOCKED`, `report: ${reportFile}`, ...(report.summary === undefined ? [] : [report.summary])]);
    }
    const after = fs.readFileSync(spec, "utf8");
    const problems = checkAddedStep(before, after, id);
    if (problems.length > 0) {
      undo();
      return stop("thermos-fix-refused", ["the writer's spec was undone:", ...problems, `report: ${reportFile}`]);
    }
    const screens = newScreens(before, after, (x) => git(["cat-file", "-e", `HEAD:${x}`]).status === 0);
    if (screens.length > 0) warn(`the thermos fix Step brings an existing screen into a Step (${screens.join(", ")}): allowed here`);
    step = stepsOf(after)[stepsOf(after).length - 1].number;
    const made = commitPaths({ slug: slice, paths: [spec, ...(fs.existsSync(impact) ? [impact] : [])], subject: subjectOf(slice, id), stage: "thermos-fix", allowEmpty: true });
    if (!made.ok) {
      const f = commitFailure(made);
      return stop(f.token === "git-add-failed" ? "git-commit-failed" : f.token, f.lines);
    }
    if (noPush) warn("--no-push: not pushed");
    else if (!pushHead()) return stop("push-failed", [`push-failed (committed ${made.sha})`]);
  }

  // ---- build it ----
  const flags = [...(pr === null ? [] : ["--pr"]), ...(noPush ? ["--no-push"] : [])];
  const s = capture(() => cmdStep([slice, String(step), ...flags]));
  if (s.finish !== null) {
    if (s.finish.verdict === "BLOCKED") return stop("thermos-fix-refused", [`step ${step} was BLOCKED (${s.finish.reason}); the plan is not renegotiated here`, ...s.lines]);
    throw s.finish; // a FAIL is a stop `step` already wrote; a REFUSED is plain
  }

  // ---- verify the slice again ----
  for (const mode of ["--verify", "--finish"]) {
    if (mode === "--finish" && !fs.existsSync(path.join(runDir(slice), "completion.md"))) {
      writeFileDeep(path.join(runDir(slice), "completion.md"), `# Completion of ${slice}\n\nThe slice was re-verified after thermos fix ${id} (step ${step}).\n`);
    }
    const c = capture(() => cmdComplete([slice, mode, ...flags]));
    if (c.finish !== null) throw c.finish; // `complete` writes its own stops
  }

  // ---- record ----
  const sha = git(["log", "-1", "--format=%h", "-E", `--grep=^Factory-Step: ${escapeRe(slice)}/${step}$`]).out.trim();
  appendEvent({ type: "completion", slug: goalScope(goal), step, outcome: "thermos-fix", detail: `${id} step=${step} sha=${sha}` });
  return `thermos fix ${id}: step ${step} of ${slice} committed ${sha}, slice re-verified`;
}
