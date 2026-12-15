// `factory revise <slug> --brief <report>`: the answer to a worker that reported BLOCKED. The limit (two revisions per
// feature), the spec writer, the commit and the discard of the blocked step's work all live here, so the orchestrator
// agent only decides to call it.
//
//   revisions < 2: dispatch `spec-revise` with the blocked report as the brief -> commit spec.md and impact.md as
//                  `docs(<slug>): revise the spec after a blocked task` -> `discard` the blocked step (the first
//                  uncommitted one: steps run in order) -> OK; the caller runs the same step again.
//   revisions = 2: stop `revisions-exhausted`.   Writer BLOCKED: stop `spec-blocked`.
// A revision that changes only the plan (Section 8 and the Version history, `planCorrection.ts`) is a plan correction:
// committed as `docs(<slug>): correct the plan after a blocked task`, it does not count toward the two; up to three per
// feature. With the two rule revisions used, the writer is told it may only correct the plan, and a writer that
// changes a rule anyway is undone and stopped `revisions-exhausted`; so is one that reports BLOCKED then.
// A stop is written the way `step` writes one (a draft pull request with `--pr`, none with `--no-push`) and the command
// ends FAIL with its token; the caller never runs `stop` after it.

import fs from "node:fs";
import path from "node:path";
import { revisionCount } from "./brief";
import { lineOf, readDecisions } from "./decisions";
import { MAX_CORRECTIONS, correctionCount, newScreens, ruleText } from "./planCorrection";
import { cmdDispatch } from "./dispatch";
import { capture, checkSlug, commitFailure, commitPaths, git, gitLiteral, lastFeatureAttempt, parseArgs, pushHead, readJson, refuse, requireWorkBranch, runDir, say, takeLock, warn } from "./lib";
import { inManifest, listSteps, specPath } from "./spec";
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
  const corrections = correctionCount(slug);
  const planOnly = revisions >= MAX_REVISIONS;
  const exhausted = (why: string, extra: string[]): never =>
    stop("revisions-exhausted", [`${revisions} spec revisions and ${corrections} plan corrections are already committed`, why, ...extra]);
  if (planOnly && corrections >= MAX_CORRECTIONS) return exhausted("no plan correction is left either", summaryOf(brief));

  // ---- the spec writer ----
  // The next free attempt number, not the revision count: the spec stage's review-apply revise already wrote a1.
  const attempt = lastFeatureAttempt(slug, "spec-revise") + 1;
  const specBefore = git(["show", `HEAD:${specPath(slug)}`]).out;
  const reviseBrief = path.join(runDir(slug), "briefs", `spec-revise-a${attempt}.md`);
  fs.mkdirSync(path.dirname(reviseBrief), { recursive: true });
  fs.writeFileSync(reviseBrief, [
    `# Revise the spec after a blocked task`,
    ``,
    `The blocked worker's report: ${brief}. Read it first.`,
    ``,
    `Answer it with the smallest change. When a slip in the plan is the cause (a file missing from a Step's Files, a Verify command that is wrong, a Change line that contradicts a test row of the same Step), change only Section 8 and the Version history: that is a plan correction and costs no rule revision (${corrections} of ${MAX_CORRECTIONS} used). Change a rule, a test row, an acceptance criterion or a decision only when the report cannot be answered otherwise (rule revisions: ${revisions} of ${MAX_REVISIONS} used).`,
    ``,
    `The blocked Step's work is still in the working tree and is thrown away after your revision. Write the plan against the branch's last commit, not the working tree: a file the last commit does not hold is \`add\` in a Step's Files, even when it exists on disk now.`,
    ...(planOnly ? [``, `The rule revisions are used up: change nothing outside Section 8 and the Version history. If the plan alone cannot answer the report, report BLOCKED with the reason.`] : []),
    ``,
  ].join("\n"));
  const d = capture(() => cmdDispatch(["spec-revise", slug, "--attempt", String(attempt), "--brief", reviseBrief]));
  if (d.finish !== null) {
    if (d.finish.verdict === "REFUSED") throw d.finish; // refused before the worker ran: nothing to stop
    return stop("station-fault", d.lines);
  }
  const reportFile = path.join(runDir(slug), "reports", `spec-revise-feature-a${attempt}.json`);
  const report = readJson<{ status?: string }>(reportFile);
  if (report === null) return stop("report-unreadable", [reportFile]);
  const impact = `docs/features/${slug}/impact.md`;
  const paths = [specPath(slug), ...(fs.existsSync(impact) ? [impact] : [])];
  if (report.status === "BLOCKED") {
    if (planOnly) {
      gitLiteral(["checkout", "HEAD", "--", ...paths]);
      return exhausted("the writer could not answer with a plan correction", summaryOf(reportFile));
    }
    return stop("spec-blocked", summaryOf(reportFile));
  }

  // ---- the decision tags: a malformed one would stop the next step (narrows-malformed), so it is fixed before the commit ----
  const malformed = (): string[] => readDecisions([slug]).items.filter((n) => n.malformed && n.file === "spec.md").map(lineOf);
  let bad = malformed();
  if (bad.length > 0) {
    const tagAttempt = attempt + 1;
    const tagBrief = path.join(runDir(slug), "briefs", `spec-revise-a${tagAttempt}.md`);
    fs.writeFileSync(tagBrief, [
      `# Fix the malformed decision tags of your revision`,
      ``,
      `Your revision of ${specPath(slug)} is not committed yet: these narrowing tags are not in an exact form (docs/factory/decisions.md).`,
      ``,
      ...bad.map((l) => `- ${l}`),
      ``,
      `Write each as \`[auto: narrows intent §<n>]\` or \`[auto: narrows story]\` exactly, or drop the tag when the line narrows nothing. Change nothing else.`,
      ``,
    ].join("\n"));
    say(`the revision has ${bad.length} malformed decision tag(s): the writer fixes them before the commit`);
    const again = capture(() => cmdDispatch(["spec-revise", slug, "--attempt", String(tagAttempt), "--brief", tagBrief]));
    if (again.finish !== null && again.finish.verdict === "REFUSED") throw again.finish;
    bad = again.finish === null ? malformed() : bad;
    if (bad.length > 0) {
      gitLiteral(["checkout", "HEAD", "--", ...paths]);
      return stop("narrows-malformed", [`the revision still has malformed decision tags (undone)`, ...bad]);
    }
  }

  // ---- a plan correction or a rule revision ----
  const specAfter = fs.readFileSync(specPath(slug), "utf8");
  const changed = specAfter !== specBefore || git(["status", "--porcelain", "--", impact]).out.trim() !== "";
  // A writer that changed nothing is a rule revision, so the limit is still reached and the run cannot loop.
  const screens = newScreens(specBefore, specAfter, (p) => git(["cat-file", "-e", `HEAD:${p}`]).status === 0);
  if (screens.length > 0) say(`the revision brings an existing screen into a Step (${screens.join(", ")}): a rule revision, not a plan correction`);
  const correction = changed && screens.length === 0 && ruleText(specAfter) === ruleText(specBefore) && corrections < MAX_CORRECTIONS;
  if (planOnly && !correction) {
    gitLiteral(["checkout", "HEAD", "--", ...paths]);
    return exhausted(changed ? "the writer changed a rule, which no revision is left for (undone)" : "the writer changed nothing", summaryOf(reportFile));
  }

  // ---- the commit: the spec and the impact analysis, by path, and nothing else ----
  // A test file the run locked by staging it is still the blocked Step's work, and the discard right after the commit
  // removes it: it is unstaged only now, once the revision is certain, so a stop before this point keeps the lock.
  if (manifest !== null) {
    const staged = git(["diff", "--cached", "--name-only", "-z"]).out.split("\0").filter(Boolean);
    const mine = staged.filter((x) => inManifest(x, manifest));
    if (mine.length > 0) {
      const r = gitLiteral(["reset", "-q", "--", ...mine]);
      if (r.status !== 0) return stop("step-failed", [`could not unstage ${mine.join(", ")}: ${r.err.split("\n")[0]}`]);
      say(`unstaged step ${blocked}'s staged files (the discard after the revision removes them): ${mine.join(", ")}`);
    }
  }
  const subject = correction ? `docs(${slug}): correct the plan after a blocked task` : `docs(${slug}): revise the spec after a blocked task`;
  // allowEmpty: a writer that changed nothing still counts as a revision, so the limit is reached and the run cannot loop.
  const made = commitPaths({ slug, paths, subject, stage: correction ? "correct" : "revise", allowEmpty: true });
  if (!made.ok) {
    const f = commitFailure(made);
    // A failed add is reported as a failed commit, as it always was here.
    return stop(f.token === "git-add-failed" ? "git-commit-failed" : f.token, f.lines);
  }
  const sha = made.sha;
  // Pushed like `step` pushes its commits (a plain push of the branch), unless --no-push; the spec revision is in the history before the discard can stop.
  const pushed = !p.bools.has("no-push");
  if (!pushed) warn("--no-push: not pushed");
  else if (!pushHead()) return stop("push-failed", [`push-failed (committed ${sha})`]);

  // ---- the blocked step starts again from nothing ----
  if (blocked !== null && manifest !== null) {
    // The discard deletes the step's reports, the blocked worker's among them: copy them aside first (a refused
    // discard then leaves the originals in place, and a rerun may write the a1 names again).
    keepSuperseded(slug, blocked, revisions + corrections + 1);
    // Both manifests: the one before the writer (a dropped file is still the blocked work's) and the one after (a
    // correction that adds a file the blocked worker already touched lets the discard restore it).
    const both = [...new Set([...manifest, ...(stepManifest(slug, blocked) ?? [])])];
    const x = capture(() => discardStep(slug, blocked, both, true));
    if (x.finish !== null) return stop(x.finish.verdict === "REFUSED" ? `refused-${x.finish.reason}` : "step-failed", [`${x.finish.verdict} ${x.finish.reason}`, ...x.lines]);
    // What is left must be the bookkeeping, the spec or the revised Step's own files; nothing else.
    const t = capture(() => cmdCheckTree([slug]));
    if (t.finish !== null) return stop("dirty-tree", [`${t.finish.verdict} ${t.finish.reason}`, ...t.lines]);
  }
  const what = correction ? `plan correction ${corrections + 1}/${MAX_CORRECTIONS}` : `revision ${revisions + 1}/${MAX_REVISIONS}`;
  return `${what} committed ${sha}${blocked === null ? "" : `; step ${blocked} discarded`}${pushed ? " and pushed" : " (not pushed)"}`;
}
