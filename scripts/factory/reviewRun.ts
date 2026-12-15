// `factory review-run <goal> [--pr] [--no-push]`: the after-action review of a finished run, once its pull request is
// open. The conveyor counts the facts from the run's own records (events, commits, stops), never from memory; one
// read-only worker (`review-run`, pipeline-after-action-reviewer) reads them and the records they come from and answers
// what went wrong and why, what went right, what could have been done better, and which factory changes it suggests,
// each with evidence. An item that cites no evidence is dropped. The review is written to docs/factory/reviews/<goal>.md,
// committed with the goal's events and pushed; with --pr it is also added to the run's open pull request. Suggestions are
// only suggestions: the owner decides which are made, each in its own pull request.
//
// Resume: a commit carrying `Factory-Stage: review-run` and `Factory-Goal: <goal>` means it is done (OK `already-done`).

import fs from "node:fs";
import path from "node:path";
import { revisionCount } from "./brief";
import { runOrder } from "./designModel";
import { checkSlug, commitFailure, commitPaths, committedSteps, eventsPath, fail, git, goalScope, lastFeatureAttempt, parseArgs, pushHead, readEvents, refuse, requireWorkBranch, runDir, say, takeLock, warn, writeFileDeep } from "./lib";
import { correctionCount } from "./planCorrection";
import { createRunner, reportFileOf } from "./runner";
import { listSteps } from "./spec";
import { gh, ownerRepo } from "./stop";

export const reviewPath = (goal: string): string => `docs/factory/reviews/${goal}.md`;
const intentPath = (goal: string): string => `docs/requirements/${goal}-intent.md`;
const decompositionPath = (goal: string): string => `docs/requirements/${goal}.md`;

type Item = {
  what?: string;
  cause?: string;
  change?: string;
  where?: string;
  answers?: string;
  // a gap: the problem, the factory check that should have caught it, what that check does today, the rule it lacks, and
  // whether the factory as it is now still lacks it
  problem?: string;
  missedAt?: string;
  today?: string;
  gap?: string;
  state?: "open" | "closed";
  evidence?: string[];
};
type RunReview = { status?: string; summary?: string; wentWrong?: Item[]; wentRight?: Item[]; gaps?: Item[]; suggestions?: Item[] };

export type SliceFacts = {
  slug: string;
  blocked: boolean;
  steps: number | null;
  committed: number;
  dispatches: number;
  redFails: string[];
  gateFails: string[];
  faults: string[];
  blockedWorkers: string[];
  stops: string[];
  revisions: number;
  corrections: number;
  outside: string[]; // commits of the slice with no Factory-Run trailer: a skill stage's (the spec, the thermos fixes) or one made by hand
};

const short = (v: unknown): string => String(v ?? "").replace(/\s+/g, " ").slice(0, 160);

/** The facts of one slice, counted from its events and the branch's commits. */
export function sliceFacts(slug: string, blocked: boolean): SliceFacts {
  const ev = readEvents(slug);
  const at = (e: Record<string, unknown>): string => (e.step === null || e.step === undefined ? "" : `step ${String(e.step)}: `);
  const hashes = git(["log", "HEAD", "--format=%H", "--fixed-strings", `--grep=(${slug})`]).out.split("\n").filter(Boolean);
  const outside = hashes.filter((h) => !/^Factory-Run: /m.test(git(["show", "-s", "--format=%B", h]).out)).map((h) => git(["show", "-s", "--format=%h %s", h]).out.trim());
  return {
    slug,
    blocked,
    steps: listSteps(slug)?.length ?? null,
    committed: committedSteps(slug).size,
    dispatches: ev.filter((e) => e.type === "dispatch").length,
    redFails: ev.filter((e) => e.type === "red" && e.outcome === "fail").map((e) => at(e) + short(e.detail)),
    gateFails: ev.filter((e) => e.type === "gate" && e.outcome !== "pass").map((e) => at(e) + short(e.detail ?? e.outcome)),
    faults: ev.filter((e) => e.type === "fault").map((e) => `${at(e)}${String(e.station)} ${String(e.outcome)} ${short(e.detail)}`),
    blockedWorkers: ev.filter((e) => e.type === "dispatch" && e.outcome === "blocked").map((e) => `${at(e)}${String(e.station)}`),
    stops: ev.filter((e) => e.type === "stop").map((e) => at(e) + String(e.outcome)),
    revisions: revisionCount(slug),
    corrections: correctionCount(slug),
    outside,
  };
}

/** Where the factory's checks live: the reviewer reads what it needs to say which check missed a problem and what that
 *  check does today. Listed in the brief as `Factory:` lines, which are not required reading. */
export const FACTORY_FILES = [
  "docs/factory/conveyor.md",
  "scripts/check-spec.sh",
  "scripts/check-task.sh",
  "scripts/factory/",
  ".claude/agents/pipeline-spec-writer.md",
  ".claude/agents/pipeline-test-author.md",
  ".claude/agents/pipeline-implementer.md",
  ".claude/agents/pipeline-risk-reviewer.md",
  ".claude/agents/pipeline-feature-reviewer.md",
  ".claude/agents/pipeline-designer.md",
  ".claude/skills/spec-this/SKILL.md",
  ".claude/skills/agentic-run/SKILL.md",
];

/** The files under `dir` (any depth) whose name matches `re`, sorted. */
function filesUnder(dir: string, re: RegExp): string[] {
  if (!fs.existsSync(dir)) return [];
  const out: string[] = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...filesUnder(p, re));
    else if (re.test(e.name)) out.push(p);
  }
  return out.sort();
}

/** Why a slice's work was retried or stopped: the briefs that carried a failed red check or gate to the next worker, the
 *  reports of workers that were blocked (kept aside by `revise` and `thermos-fix` before their work was discarded) and the
 *  detail of each stop. Without them the review can count a failed gate or a block but not say why. */
export function retryRecords(slug: string): string[] {
  const dir = runDir(slug);
  return [
    ...filesUnder(path.join(dir, "briefs"), /^(?:red|fix)-\d+-a\d+\.md$/),
    ...filesUnder(path.join(dir, "reports", "superseded"), /\.json$/),
    ...filesUnder(path.join(dir, "blocked"), /\.json$/),
    ...(fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /^stop-detail-[\w-]+\.md$/.test(f)).sort().map((f) => path.join(dir, f)) : []),
  ];
}

/** The run's own records that exist: what the reviewer must read. */
export function runRecords(goal: string, slices: string[]): string[] {
  const candidates = [
    `docs/requirements/${goal}-events.jsonl`,
    `docs/requirements/${goal}-acceptance.md`,
    `docs/requirements/${goal}-thermos.md`,
    path.join(runDir(goal), "stop.md"),
    path.join(runDir(goal), "lessons.md"),
    ...slices.flatMap((s) => [`docs/features/${s}/log.md`, path.join(runDir(s), "stop.md"), path.join(runDir(s), "completion.md")]),
  ];
  return [...candidates.filter((f) => fs.existsSync(f)), ...slices.flatMap(retryRecords)];
}

function factsLines(f: SliceFacts): string[] {
  const out = [
    `### ${f.slug}${f.blocked ? " (BLOCKED in Run order)" : ""}`,
    `Steps: ${f.committed}/${f.steps ?? "no spec"} committed; worker dispatches: ${f.dispatches}; spec revisions: ${f.revisions}; plan corrections: ${f.corrections}`,
  ];
  const list = (name: string, xs: string[]): void => {
    out.push(`${name}: ${xs.length === 0 ? "none" : xs.length}`);
    for (const x of xs.slice(0, 20)) out.push(`  - ${x}`);
    if (xs.length > 20) out.push(`  - (${xs.length - 20} more)`);
  };
  list("Failed red checks", f.redFails);
  list("Failed gates", f.gateFails);
  list("Worker faults", f.faults);
  list("Blocked workers", f.blockedWorkers);
  list("Stops", f.stops);
  list("Commits with no Factory-Run trailer (made by a skill stage, such as the spec or the thermos fixes, or by hand)", f.outside);
  return out;
}

/** The open gaps first (what the factory still lacks), then the ones a later change has closed; each group in the reviewer's order. */
export const gapsInOrder = (items: Item[]): Item[] => [...items.filter((i) => i.state !== "closed"), ...items.filter((i) => i.state === "closed")];

/** Items that cite evidence; the rest are dropped (the review rests on the run's records only). */
export function withEvidence(items: Item[] | undefined): { kept: Item[]; dropped: number } {
  const all = items ?? [];
  const kept = all.filter((i) => (i.evidence ?? []).some((e) => String(e).trim() !== ""));
  return { kept, dropped: all.length - kept.length };
}

export function renderReview(goal: string, facts: SliceFacts[], r: RunReview): { text: string; dropped: number } {
  const ev = (i: Item): string => ` _Evidence: ${(i.evidence ?? []).map((e) => `\`${String(e).replace(/`/g, "'")}\``).join(", ")}_`;
  const wrong = withEvidence(r.wentWrong);
  const right = withEvidence(r.wentRight);
  const better = withEvidence(r.gaps);
  const sugg = withEvidence(r.suggestions);
  const dropped = wrong.dropped + right.dropped + better.dropped + sugg.dropped;
  const sec = (title: string, items: Item[], line: (i: Item) => string): string[] => [`## ${title}`, "", ...(items.length === 0 ? ["None recorded."] : items.map((i) => `- ${line(i)}${ev(i)}`)), ""];
  const n = (k: keyof SliceFacts): number => facts.reduce((a, f) => a + (Array.isArray(f[k]) ? (f[k] as string[]).length : Number(f[k]) || 0), 0);
  const text = [
    `# After-action review: ${goal}`,
    "",
    `Written by the conveyor's \`review-run\` stage after the run's pull request was opened, from the run's own records only. Suggestions are not made until the owner approves them, each in its own pull request.`,
    "",
    r.summary ?? "",
    "",
    "## The run in numbers",
    "",
    "| Slice | Steps committed | Dispatches | Failed red | Failed gates | Faults | Blocked | Revisions | Corrections | Stops | No trailer |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ...facts.map((f) => `| ${f.slug} | ${f.committed}/${f.steps ?? "-"} | ${f.dispatches} | ${f.redFails.length} | ${f.gateFails.length} | ${f.faults.length} | ${f.blockedWorkers.length} | ${f.revisions} | ${f.corrections} | ${f.stops.length} | ${f.outside.length} |`),
    `| **all** | | ${n("dispatches")} | ${n("redFails")} | ${n("gateFails")} | ${n("faults")} | ${n("blockedWorkers")} | ${n("revisions")} | ${n("corrections")} | ${n("stops")} | ${n("outside")} |`,
    "",
    ...sec("What went wrong", wrong.kept, (i) => `**${i.what}** Cause: ${i.cause}`),
    ...sec("What went right", right.kept, (i) => `${i.what}`),
    ...sec("What could have been done better: gaps in the factory", gapsInOrder(better.kept), (i) => `**${i.gap}** (${i.state === "closed" ? "closed since the run" : "open"}) ${i.problem} Should have been caught at: ${i.missedAt}. The factory ${i.state === "closed" ? "now" : "today"}: ${i.today}`),
    ...sec("Suggested factory improvements", sugg.kept, (i) => `**${i.change}** (in \`${i.where}\`). Answers: ${i.answers}`),
    ...(dropped > 0 ? [`${dropped} item(s) the reviewer gave without evidence were left out.`, ""] : []),
  ].join("\n");
  return { text, dropped };
}

/** Adds the review to the open pull request of the branch; a note when there is none or GitHub refuses. */
function addToPr(goal: string, branch: string, text: string): string {
  const { owner, repo } = ownerRepo();
  const found = gh(["api", `repos/${owner}/${repo}/pulls?head=${encodeURIComponent(`${owner}:${branch}`)}&state=open`]);
  if (!found.ok) return `the pull request was not updated (${found.err.split("\n")[0]})`;
  let open: { number?: number; body?: string | null }[] = [];
  try {
    const parsed: unknown = JSON.parse(found.out || "[]");
    if (Array.isArray(parsed)) open = parsed as typeof open;
  } catch {
    return "the pull request was not updated (unreadable answer)";
  }
  const pr = open.find((x) => typeof x.number === "number");
  if (pr === undefined) return "no open pull request to add it to";
  const section = text.replace(/^# After-action review: .*$/m, "## After-action review").replace(/^## /gm, "### ").replace(/^### After-action review$/m, "## After-action review");
  const body = `${(pr.body ?? "").trimEnd()}\n\n---\n\n${section}\n\nFull review: \`${reviewPath(goal)}\``.slice(0, 60_000);
  const patched = gh(["api", "--method", "PATCH", `repos/${owner}/${repo}/pulls/${pr.number}`, "-f", `body=${body}`]);
  return patched.ok ? `added to pull request #${pr.number}` : `the pull request was not updated (${patched.err.split("\n")[0]})`;
}

function reviewCommitted(goal: string): boolean {
  const r = git(["log", "HEAD", "--format=%H", "--all-match", "--grep=^Factory-Stage: review-run$", `--grep=^Factory-Goal: ${goal}$`]);
  return r.status === 0 && r.out.trim() !== "";
}

export function cmdReviewRun(args: string[]): string {
  const p = parseArgs(args, [], ["pr", "no-push"]);
  const goal = checkSlug(p.positional[0]);
  if (p.positional.length > 1) refuse("too-many-arguments");
  if (!fs.existsSync(intentPath(goal))) refuse("intent-missing");
  if (!fs.existsSync(decompositionPath(goal))) refuse("decomposition-missing");
  const branch = requireWorkBranch();
  if (reviewCommitted(goal)) return "already-done";
  takeLock();
  const scope = goalScope(goal);
  const rows = runOrder(fs.readFileSync(decompositionPath(goal), "utf8"));
  if (rows.length === 0) refuse("no-slices-in-run-order");

  // ---- the facts and the records, from the run's own files ----
  const facts = rows.map((r) => sliceFacts(r.slug, r.blocked));
  const records = runRecords(goal, rows.map((r) => r.slug));
  const brief = path.join(runDir(goal), "briefs", "review-run-input.md");
  writeFileDeep(brief, [
    `# After-action review of ${goal}: the run's facts`,
    "",
    `Intent: ${intentPath(goal)} (what was asked; read it only if a fact needs it)`,
    `Decomposition: ${decompositionPath(goal)}`,
    "",
    "## The records of this run (read each in full)",
    "",
    ...(records.length === 0 ? ["(none found)"] : records.map((f) => `Record: ${f}`)),
    "",
    "## The factory as it is now (read what you need to name each gap; not required reading)",
    "",
    ...FACTORY_FILES.filter((f) => fs.existsSync(f)).map((f) => `Factory: ${f}`),
    "",
    "## Facts counted by the conveyor from the events and the commits",
    "",
    ...facts.flatMap(factsLines),
    "",
  ].join("\n"));
  say(`facts: ${facts.length} slice(s), ${records.length} record(s) -> ${brief}`);

  // ---- the reviewer ----
  const failNoStop = (reason: string, lines: string[]): never => {
    for (const l of lines) say(l);
    return fail(reason);
  };
  const attempt = lastFeatureAttempt(scope, "review-run") + 1;
  const report = createRunner(failNoStop).worker(["review-run", goal, "--attempt", String(attempt), "--brief", brief], reportFileOf(goal, "review-run", scope.kind, attempt)) as RunReview;
  if (report.status !== "DONE") return fail(`review-not-done ${String(report.status)}`);

  // ---- the review file, the commit, the pull request ----
  const { text, dropped } = renderReview(goal, facts, report);
  if (dropped > 0) warn(`${dropped} item(s) without evidence were left out`);
  const file = reviewPath(goal);
  writeFileDeep(file, text + "\n");
  const paths = [file, ...(fs.existsSync(eventsPath(scope)) ? [eventsPath(scope)] : [])];
  const made = commitPaths({ slug: goal, paths, subject: `docs(${goal}): after-action review`, stage: "review-run", extra: [`Factory-Goal: ${goal}`] });
  if (!made.ok) {
    const f = commitFailure(made);
    return failNoStop(f.token, f.lines);
  }
  const noPush = p.bools.has("no-push");
  if (noPush) return `committed ${made.sha} (not pushed): ${file}`;
  if (!pushHead()) return fail(`push-failed committed ${made.sha}`);
  const pr = p.bools.has("pr") ? `; ${addToPr(goal, branch, text)}` : "";
  return `committed ${made.sha} and pushed: ${file}${pr}`;
}
