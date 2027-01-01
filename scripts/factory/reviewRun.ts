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

type Item = { what?: string; cause?: string; change?: string; where?: string; answers?: string; evidence?: string[] };
type RunReview = { status?: string; summary?: string; wentWrong?: Item[]; wentRight?: Item[]; doBetter?: Item[]; suggestions?: Item[] };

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
  reviseReasons: string[]; // the reason each spec-revise dispatch gave (`--reason`), "none recorded" for one that gave none
  cost: Record<string, StationCost>; // the tokens of every worker dispatch, by station
  outside: string[]; // commits of the slice with no Factory-Run trailer: a skill stage's (the spec, the thermos fixes) or one made by hand
};

export type StationCost = { calls: number; input: number; output: number };
const NO_REASON = "none recorded";
const reasonOf = (detail: unknown): string => /(?:^| )reason=(\S+)/.exec(String(detail ?? ""))?.[1] ?? NO_REASON;
const reasonKind = (reason: string): string => reason.split(":")[0];

/** Input counts what the worker read: fresh, cache read and cache write tokens. */
function costOf(ev: Record<string, unknown>[]): Record<string, StationCost> {
  const out: Record<string, StationCost> = {};
  for (const e of ev.filter((x) => x.type === "dispatch")) {
    const t = (e.tokens ?? {}) as Partial<Record<"in" | "out" | "cacheRead" | "cacheWrite", number>>;
    const c = (out[String(e.station)] ??= { calls: 0, input: 0, output: 0 });
    c.calls += 1;
    c.input += (t.in ?? 0) + (t.cacheRead ?? 0) + (t.cacheWrite ?? 0);
    c.output += t.out ?? 0;
  }
  return out;
}

/** A blocked worker's own reason, kept in its dispatch event's detail as `why=...` (the rest of the detail). */
const whyOf = (detail: unknown): string => {
  const why = /(?:^| )why=(.+)$/.exec(String(detail ?? ""))?.[1];
  return why === undefined ? "" : `: ${why}`;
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
    blockedWorkers: ev.filter((e) => e.type === "dispatch" && e.outcome === "blocked").map((e) => `${at(e)}${String(e.station)}${whyOf(e.detail)}`),
    stops: ev.filter((e) => e.type === "stop").map((e) => at(e) + String(e.outcome)),
    revisions: revisionCount(slug),
    corrections: correctionCount(slug),
    reviseReasons: ev.filter((e) => e.type === "dispatch" && e.station === "spec-revise").map((e) => reasonOf(e.detail)),
    cost: costOf(ev),
    outside,
  };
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
  return candidates.filter((f) => fs.existsSync(f));
}

function factsLines(f: SliceFacts): string[] {
  const out = [
    `### ${f.slug}${f.blocked ? " (BLOCKED in Run order)" : ""}`,
    `Steps: ${f.committed}/${f.steps ?? "no spec"} committed; worker dispatches: ${f.dispatches}; spec revisions: ${f.revisions}; plan corrections: ${f.corrections}`,
  ];
  if (f.reviseReasons.length > 0) out.push(`Spec revision reasons: ${f.reviseReasons.join(", ")}`);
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
  const better = withEvidence(r.doBetter);
  const sugg = withEvidence(r.suggestions);
  const dropped = wrong.dropped + right.dropped + better.dropped + sugg.dropped;
  const sec = (title: string, items: Item[], line: (i: Item) => string): string[] => [`## ${title}`, "", ...(items.length === 0 ? ["None recorded."] : items.map((i) => `- ${line(i)}${ev(i)}`)), ""];
  const n = (k: keyof SliceFacts): number => facts.reduce((a, f) => a + (Array.isArray(f[k]) ? (f[k] as string[]).length : Number(f[k]) || 0), 0);
  const thousands = (x: number): string => x.toLocaleString("en-US");
  const cost: Record<string, StationCost> = {};
  for (const f of facts) for (const [station, c] of Object.entries(f.cost)) {
    const all = (cost[station] ??= { calls: 0, input: 0, output: 0 });
    all.calls += c.calls;
    all.input += c.input;
    all.output += c.output;
  }
  const costRows = Object.entries(cost).sort((a, b) => b[1].input - a[1].input || a[0].localeCompare(b[0]));
  const reasonCell = (reasons: string[]): string => {
    const counts = new Map<string, number>();
    for (const r of reasons.map(reasonKind)) counts.set(r, (counts.get(r) ?? 0) + 1);
    const named = [...counts].filter(([k]) => k !== NO_REASON).map(([k, v]) => `${k}: ${v}`);
    return [...named, ...(counts.has(NO_REASON) ? [`${NO_REASON}: ${counts.get(NO_REASON)}`] : [])].join(", ");
  };
  const revised = facts.filter((f) => f.reviseReasons.length > 0);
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
    "## Cost by station",
    "",
    ...(costRows.length === 0 ? ["No worker dispatch recorded tokens."] : [
      "| Station | Calls | Input tokens | Output tokens |",
      "| --- | --- | --- | --- |",
      ...costRows.map(([station, c]) => `| ${station} | ${c.calls} | ${thousands(c.input)} | ${thousands(c.output)} |`),
    ]),
    "",
    "## Why the specs were revised",
    "",
    ...(revised.length === 0 ? ["No spec revision was dispatched."] : [
      "| Slice | Reasons |",
      "| --- | --- |",
      ...revised.map((f) => `| ${f.slug} | ${reasonCell(f.reviseReasons)} |`),
    ]),
    "",
    ...sec("What went wrong", wrong.kept, (i) => `**${i.what}** Cause: ${i.cause}`),
    ...sec("What went right", right.kept, (i) => `${i.what}`),
    ...sec("What could have been done better", better.kept, (i) => `${i.what}`),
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
