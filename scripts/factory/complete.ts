// `factory complete <slug> --verify | --finish`: Completion, with its limits in code. Two commands because the
// orchestrator agent writes `.run-logs/<slug>/completion.md` (a summary only it has) between them.
//
//   --verify  Needs every Step committed. The build and the feature's own e2e spec (`npm run -s verify`, output in
//             briefs/completion.txt); a failure gets ONE completion fix (`step <last> --fix`) and a second run into
//             completion-2.txt; still failing: stop `completion-e2e-failed`. Then the feature review
//             (`dispatch feature-review`, with the conveyor's `briefs/feature-review-input.md` index (digest path, changed files, part list; the slice's diff is in `-<k>.md` parts) as its brief; its `read` must list the index and every part or the review is `review-incomplete`; log.md is rendered first, for the reviewer); a FAIL gets ONE completion fix
//             (`step <last> --fix <the review report>`) and one more review; a second FAIL: stop `feature-review-failed`.
//             A fix of the review is followed by a build and e2e run again before the second review.
//             Each phase's one fix is recorded as a `completion` event (`e2e-fix`, `review-fix`) with the last Step's
//             number, so no run, however often it is repeated, makes a second one for that Step; a Step added later (a
//             thermos fix) gets its own. A completion fix may change the files of any Step of the slice (never a file no Step lists).
//   --finish  Needs completion.md (REFUSED `completion-summary-missing`) and a passed review of the code as it is
//             (REFUSED `completion-not-verified`: the last `review-pass` event, which records the HEAD it reviewed,
//             must be at or after the slug's last `feat(`/`fix(` commit). Renders log.md and commits it with
//             events.jsonl as `docs(<slug>): mark implementation complete`, then pushes (unless `--no-push`; a
//             rejected push is stop `push-rejected`). A completion fix made after that commit gets the log
//             rendered and committed again (`chore(<slug>): factory log after a completion fix`).
// `--pr` makes a stop open a draft pull request, as `step --pr` does; `--no-push` turns it and every push off.

import fs from "node:fs";
import path from "node:path";
import { cmdDispatch } from "./dispatch";
import { writeFeatureReviewInput } from "./reviewInput";
import { commitBookkeeping } from "./gates";
import { writeLog } from "./log";
import { appendEvent, capture, checkSlug, committedSteps, git, lastFeatureAttempt, parseArgs, pushHead, readEvents, readJson, refuse, requireWorkBranch, runDir, say, sh, takeLock } from "./lib";
import { listSteps, specPath } from "./spec";
import { discardStep, stepManifest } from "./tree";
import { failWithStop } from "./stop";
import { cmdStep } from "./step";
import { config } from "./config";

type Review = { status?: string; summary?: string; findings?: { file: string; line: number; severity: string; summary: string }[] };

const tailOf = (file: string): string[] => {
  try {
    return fs.readFileSync(file, "utf8").split("\n").slice(-150);
  } catch {
    return [`(${file} could not be read)`];
  }
};

/** The failing lines of a review report, as the stop's detail (`FAIL` lines are what a pull request body keeps). */
const findingLines = (r: Review | null): string[] =>
  r === null ? ["(the review report could not be read)"] : [r.summary ?? "", ...(r.findings ?? []).map((f) => `FAIL ${f.severity} ${f.file}:${f.line} ${f.summary}`)];

export function cmdComplete(args: string[]): string {
  const p = parseArgs(args, [], ["verify", "finish", "pr", "no-push"]);
  const slug = checkSlug(p.positional[0]);
  if (p.positional.length > 1) refuse("too-many-arguments");
  if (p.bools.has("verify") === p.bools.has("finish")) return refuse("need-exactly-one-of---verify-and---finish");
  const steps = listSteps(slug);
  if (steps === null || steps.length === 0) return refuse(`no-section-8-in-${specPath(slug)}`);
  const done = committedSteps(slug);
  const open = steps.filter((s) => !done.has(s));
  if (open.length > 0) return refuse(`steps-not-committed ${open.join(",")}`);
  const last = steps[steps.length - 1];
  const branch = requireWorkBranch();
  takeLock();
  fs.mkdirSync(path.join(runDir(slug), "briefs"), { recursive: true });
  if (p.bools.has("verify")) fs.rmSync(path.join(runDir(slug), "stop.md"), { force: true }); // a resumed run is no longer stopped (--finish removes it only once it has checked)
  const noPush = p.bools.has("no-push");
  const pr = p.bools.has("pr") && !noPush;
  const stop = (reason: string, lines: string[]): never => failWithStop(slug, reason, lines, { detailName: `stop-detail-completion-${reason}`, branch: pr ? branch : null, step: last });

  if (p.bools.has("finish")) return finish(slug, noPush, stop);

  // One fix per phase per last Step: a Step added later (a thermos fix) is new code and gets its own budget; a missing
  // `step` on an old event counts against the current last Step, so an older run is never given a second fix.
  const did = (outcome: string): boolean => readEvents(slug).some((e) => e.type === "completion" && e.outcome === outcome && (e.step == null || e.step === last));
  const record = (outcome: string): void => appendEvent({ type: "completion", slug, step: last, outcome });
  const briefsDir = path.join(runDir(slug), "briefs");

  /** The build and the feature's own spec, never the full suite. True when the command exited 0. */
  let runs = 0;
  const verify = (): { ok: boolean; file: string } => {
    const n = ++runs;
    const file = path.join(briefsDir, n === 1 ? "completion.txt" : `completion-${n}.txt`);
    const log = path.join(runDir(slug), n === 1 ? "completion-raw.log" : `completion-raw-${n}.log`);
    const r = sh("npm", ["run", "-s", "verify", "--", "--log", log, `${config().buildCommand} && npx playwright test e2e/${slug}.spec.ts`], { timeout: 90 * 60_000 });
    const text = (r.stdout ?? "") + (r.stderr ?? "");
    fs.writeFileSync(file, text);
    say(`completion run ${n}: exit ${r.status} (${file})`);
    for (const l of text.split("\n").filter((x) => /^(EXIT|\[)/.test(x)).slice(0, 20)) say(l);
    return { ok: r.status === 0, file };
  };

  /** One completion fix of the last Step, run through `step --fix`: gate, risk review and commit like any step. */
  const fix = (brief: string): void => {
    const c = capture(() => cmdStep([slug, String(last), "--fix", brief, ...(p.bools.has("pr") ? ["--pr"] : []), ...(noPush ? ["--no-push"] : [])]));
    if (c.finish === null) return;
    if (c.finish.verdict === "BLOCKED") {
      // The blocked fix's dirty files are the slice's own (the Files of any Step) and are thrown away (its reports stay, for the stop's detail).
      const manifest = [...new Set(steps.flatMap((s) => stepManifest(slug, s) ?? []))];
      const d = capture(() => discardStep(slug, last, manifest, false));
      const note = d.finish === null ? `its work in the tree was discarded (${d.result})` : `its work in the tree was kept (${d.finish.reason})`;
      stop("completion-fix-failed", [`the completion fix was blocked (${c.finish.reason}); ${note}`, ...c.lines]);
    }
    throw c.finish; // a FAIL is a stop `step` already wrote; a REFUSED is plain
  };

  // ---- the build and the feature's own e2e spec ----
  let latest = verify();
  if (!latest.ok) {
    if (did("e2e-fix")) return stop("completion-e2e-failed", tailOf(latest.file));
    record("e2e-fix");
    fix(latest.file);
    latest = verify();
    if (!latest.ok) return stop("completion-e2e-failed", tailOf(latest.file));
  }
  record("e2e-pass");

  // ---- the feature review ----
  const review = (): { pass: boolean; file: string; report: Review | null } => {
    const attempt = lastFeatureAttempt(slug, "feature-review") + 1;
    writeLog(slug); // the reviewer reads log.md (the events, the decisions); completion.md joins it at --finish
    const input = writeFeatureReviewInput(slug, latest.file); // the diff itself: the headless reviewer cannot run git
    const c = capture(() => cmdDispatch(["feature-review", slug, "--attempt", String(attempt), "--brief", input]));
    if (c.finish !== null) {
      if (c.finish.verdict === "REFUSED") throw c.finish;
      return stop(c.finish.reason === "review-incomplete" ? "review-incomplete" : "station-fault", c.lines);
    }
    const file = path.join(runDir(slug), "reports", `feature-review-feature-a${attempt}.json`);
    const report = readJson<Review>(file);
    if (report === null) return stop("report-unreadable", [file]);
    return { pass: report.status === "PASS", file, report };
  };
  let r = review();
  if (!r.pass) {
    if (did("review-fix")) return stop("feature-review-failed", findingLines(r.report));
    record("review-fix");
    fix(r.file);
    // The fix changed the code the e2e run vouched for: build and run the feature's spec again before the second review.
    latest = verify();
    if (!latest.ok) return stop("completion-e2e-failed", tailOf(latest.file));
    r = review();
    if (!r.pass) return stop("feature-review-failed", findingLines(r.report));
  }
  // The review passed the code as it stands now: the HEAD is recorded, and --finish holds the run to it.
  appendEvent({ type: "completion", slug, step: last, outcome: "review-pass", detail: git(["rev-parse", "HEAD"]).out.trim() });
  return "the e2e spec and the feature review pass; write .run-logs/<slug>/completion.md, then run complete --finish";
}

/** The newest commit of the slug whose subject matches `re` (an extended regex over the subject line), or "". */
const newest = (re: string): string => git(["rev-list", "-1", "-E", `--grep=${re}`, "HEAD"]).out.trim();
const isAncestor = (a: string, b: string): boolean => git(["merge-base", "--is-ancestor", a, b]).status === 0;

function finish(slug: string, noPush: boolean, stop: (reason: string, lines: string[]) => never): string {
  const summary = path.join(runDir(slug), "completion.md");
  let text = "";
  try {
    text = fs.readFileSync(summary, "utf8");
  } catch {
    /* none */
  }
  if (text.trim() === "") return refuse("completion-summary-missing");

  // The feature review must have passed the code as it is: its recorded HEAD is at or after the last code commit.
  const code = newest(`^(feat|fix)\\(${slug}\\): `);
  const passes = readEvents(slug).filter((e) => e.type === "completion" && e.outcome === "review-pass" && typeof e.detail === "string" && e.detail !== "");
  const reviewed = passes.length === 0 ? "" : String(passes[passes.length - 1].detail);
  const verified = reviewed !== "" && git(["cat-file", "-e", `${reviewed}^{commit}`]).status === 0 && (code === "" || isAncestor(code, reviewed));
  if (!verified) return refuse("completion-not-verified");
  fs.rmSync(path.join(runDir(slug), "stop.md"), { force: true }); // a resumed run is no longer stopped

  const mark = newest(`^docs\\(${slug}\\): mark implementation complete`);
  // The commit that last recorded the run: the mark, or the log refresh after a completion fix.
  const recorded = newest(`^(docs\\(${slug}\\): mark implementation complete|chore\\(${slug}\\): factory log after a completion fix)`);
  let committed: string;
  if (mark === "") {
    // Rendered from events.jsonl and completion.md, so it is the one commit that carries the run's record.
    const sha = commitBookkeeping(slug, { subject: `docs(${slug}): mark implementation complete`, stage: "complete", allowEmpty: true });
    committed = `committed ${sha}`;
  } else if (code !== "" && recorded !== "" && !isAncestor(code, recorded)) {
    // A completion fix came after the commit that recorded the run: the log and the events are rendered again.
    const sha = commitBookkeeping(slug, { subject: `chore(${slug}): factory log after a completion fix`, stage: "complete", allowEmpty: true });
    committed = `committed ${sha} (log renewed after a completion fix)`;
  } else {
    say("the `mark implementation complete` commit exists already");
    committed = "already committed";
  }
  if (noPush) return `${committed} (not pushed)`;
  if (!pushHead()) return stop("push-rejected", ["the push was rejected (git's reason is printed above)"]);
  return `${committed} and pushed`;
}
