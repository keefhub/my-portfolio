// `factory revise <slug> --brief <report>`: the answer to a worker that reported BLOCKED. The limit (two revisions per
// feature), the spec writer, the commit and the discard of the blocked step's work all live here, so the orchestrator
// agent only decides to call it.
//
//   revisions < 2: dispatch `spec-revise` with the blocked report as the brief -> commit spec.md and impact.md as
//                  `docs(<slug>): revise the spec after a blocked task` -> `discard` the blocked step (the first
//                  uncommitted one: steps run in order) -> OK; the caller runs the same step again.
//   revisions = 2: stop `revisions-exhausted`.   Writer BLOCKED: stop `spec-blocked`.
// A stop is written the way `step` writes one (a draft pull request with `--pr`, none with `--no-push`) and the command
// ends FAIL with its token; the caller never runs `stop` after it.

import fs from "node:fs";
import path from "node:path";
import { revisionCount } from "./brief";
import { cmdDispatch } from "./dispatch";
import { capture, checkSlug, git, gitLiteral, lastFeatureAttempt, parseArgs, readJson, refuse, requireWorkBranch, runDir, runId, say, takeLock, warn } from "./lib";
import { listSteps, specPath } from "./spec";
import { failWithStop } from "./stop";
import { cmdCheckTree, currentStep, discardStep, stepManifest } from "./tree";


export const MAX_REVISIONS = 2;

/** Copies step N's worker reports to `reports/superseded/<name>.r<revision>.json`; returns how many. */
function keepSuperseded(slug: string, step: number, revision: number): number {
  const dir = path.join(runDir(slug), "reports");
  if (!fs.existsSync(dir)) return 0;
  const re = new RegExp(`^([a-z]+(?:-[a-z]+)*-${step}-a\\d+)\\.json$`);
  let n = 0;
  for (const f of fs.readdirSync(dir)) {
    const m = re.exec(f);
    if (m === null) continue;
    const to = path.join(dir, "superseded", `${m[1]}.r${revision}.json`);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(path.join(dir, f), to);
    n++;
  }
  if (n > 0) say(`kept ${n} report(s) of step ${step} in ${path.join(dir, "superseded")}/<name>.r${revision}.json`);
  return n;
}

export function cmdRevise(args: string[]): string {
  const p = parseArgs(args, ["brief"], ["pr", "no-push"]);
  const slug = checkSlug(p.positional[0]);
  if (p.positional.length > 1) refuse("too-many-arguments");
  const brief = p.flags.brief;
  if (brief === undefined) return refuse("missing-brief");
  if (!fs.existsSync(brief)) return refuse("brief-missing");
  if (listSteps(slug) === null) return refuse(`no-section-8-in-${specPath(slug)}`);
  const branch = requireWorkBranch();
  takeLock();
  fs.rmSync(path.join(runDir(slug), "stop.md"), { force: true }); // a resumed run is no longer stopped
  const pr = p.bools.has("pr") && !p.bools.has("no-push") ? branch : null;
  const stop = (reason: string, lines: string[]): never => failWithStop(slug, reason, lines, { detailName: "stop-detail-revise", branch: pr, step: currentStep(slug) });
  const summaryOf = (file: string): string[] => {
    const r = readJson<{ summary?: string }>(file);
    return [`report: ${file}`, ...(r?.summary === undefined ? [] : [r.summary])];
  };

  // The blocked step and what it may leave in the tree are read from the spec as it is now: the writer may rewrite
  // the Step's Files, and a manifest read afterwards would miss what the blocked work created.
  const blocked = currentStep(slug);
  const manifest = blocked === null ? null : stepManifest(slug, blocked);

  const revisions = revisionCount(slug);
  if (revisions >= MAX_REVISIONS) return stop("revisions-exhausted", [`${revisions} spec revisions are already committed`, ...summaryOf(brief)]);

  // ---- the spec writer ----
  // The next free attempt number, not the revision count: the spec stage's review-apply revise already wrote a1.
  const attempt = lastFeatureAttempt(slug, "spec-revise") + 1;
  const d = capture(() => cmdDispatch(["spec-revise", slug, "--attempt", String(attempt), "--brief", brief]));
  if (d.finish !== null) {
    if (d.finish.verdict === "REFUSED") throw d.finish; // refused before the worker ran: nothing to stop
    return stop("station-fault", d.lines);
  }
  const reportFile = path.join(runDir(slug), "reports", `spec-revise-feature-a${attempt}.json`);
  const report = readJson<{ status?: string }>(reportFile);
  if (report === null) return stop("report-unreadable", [reportFile]);
  if (report.status === "BLOCKED") return stop("spec-blocked", summaryOf(reportFile));

  // ---- the commit: the spec and the impact analysis, by path, and nothing else ----
  const impact = `docs/features/${slug}/impact.md`;
  const paths = [specPath(slug), ...(fs.existsSync(impact) ? [impact] : [])];
  const staged = git(["diff", "--cached", "--name-only", "-z"]).out.split("\0").filter(Boolean);
  const stray = staged.filter((x) => !paths.includes(x));
  if (stray.length > 0) return stop("refused-staged-outside-the-step", [`REFUSED staged-outside-the-step ${stray.slice(0, 5).join(", ")}`]);
  const add = gitLiteral(["add", "--", ...paths]);
  const subject = `docs(${slug}): revise the spec after a blocked task`;
  const trailers = [`Factory-Run: ${runId(slug)}`, "Factory-Stage: revise"].join("\n");
  // --allow-empty: a writer that changed nothing still counts as a revision, so the limit is reached and the run cannot loop.
  const commit = add.status !== 0 ? add : gitLiteral(["commit", "--only", "--allow-empty", "-m", subject, "-m", trailers, "--", ...paths]);
  if (commit.status !== 0) return stop("git-commit-failed", [(commit.err || commit.out).split("\n")[0]]);
  const sha = git(["rev-parse", "--short", "HEAD"]).out.trim();
  say(`committed ${sha}: ${subject}`);
  // Pushed like `step` pushes its commits (a plain push of the branch), unless --no-push; the spec revision is in the history before the discard can stop.
  const pushed = !p.bools.has("no-push");
  if (!pushed) warn("--no-push: not pushed");
  else {
    const push = git(["push", "-u", "origin", "HEAD"]);
    if (push.status !== 0) {
      say(push.err.trim());
      return stop("push-failed", [`push-failed (committed ${sha})`, push.err.trim().split("\n")[0] ?? ""]);
    }
  }

  // ---- the blocked step starts again from nothing ----
  if (blocked !== null && manifest !== null) {
    // The discard deletes the step's reports, the blocked worker's among them: copy them aside first (a refused
    // discard then leaves the originals in place, and a rerun may write the a1 names again).
    keepSuperseded(slug, blocked, revisions + 1);
    const x = capture(() => discardStep(slug, blocked, manifest, true));
    if (x.finish !== null) return stop(x.finish.verdict === "REFUSED" ? `refused-${x.finish.reason}` : "step-failed", [`${x.finish.verdict} ${x.finish.reason}`, ...x.lines]);
    // What is left must be the bookkeeping, the spec or the revised Step's own files; nothing else.
    const t = capture(() => cmdCheckTree([slug]));
    if (t.finish !== null) return stop("dirty-tree", [`${t.finish.verdict} ${t.finish.reason}`, ...t.lines]);
  }
  return `revision ${revisions + 1}/${MAX_REVISIONS} committed ${sha}${blocked === null ? "" : `; step ${blocked} discarded`}${pushed ? " and pushed" : " (not pushed)"}`;
}
