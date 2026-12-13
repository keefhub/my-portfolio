// `factory log`: renders docs/features/<slug>/log.md. The one record of a run that reaches the pull request: the event
// table, the steps, the decisions and deviations the DONE implementer/fix reports named, the totals and, when the
// orchestrator wrote one, .run-logs/<slug>/completion.md. Deterministic (no clock; the same inputs give the same file);
// never a prompt, a worker's summary or a gate's raw output. Rendered by `close` and on demand by `log`, not by `commit`.

import fs from "node:fs";
import path from "node:path";
import { checkSlug, eventsPath, parseArgs, readEvents, readJson, refuse, runDir, say, writeFileDeep } from "./lib";

type Ev = {
  ts: string;
  type: string;
  step: number | null;
  station: string | null;
  attempt: number | null;
  outcome: string;
  model: string | null;
  tokens: { in: number; out: number; cacheRead: number; cacheWrite: number } | null;
  durationMs: number | null;
};

export const logPath = (slug: string): string => path.join("docs", "features", slug, "log.md");

const cell = (v: string | number | null): string => (v === null || v === "" ? "-" : String(v).replace(/\|/g, "/").replace(/\s+/g, " "));
const dur = (ms: number | null): string => (ms === null ? "-" : ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`);
const tok = (t: Ev["tokens"]): string => (t === null ? "-" : `${t.in}/${t.out}/${t.cacheRead}/${t.cacheWrite}`);
function wall(ms: number): string {
  const s = Math.round(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h > 0 ? `${h}h ${m}m ${s % 60}s` : m > 0 ? `${m}m ${s % 60}s` : `${s}s`;
}

type ReportLike = { status?: string; decisions?: unknown; deviations?: unknown };

/** "- Decision (implement a1): ..." lines of the DONE implement and fix reports of each Step, in step, station, attempt order. */
function decisionLines(slug: string): string[] {
  const dir = path.join(runDir(slug), "reports");
  const names = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
  const found = names
    .map((f) => /^(implement|fix)-(\d+)-a(\d+)\.json$/.exec(f))
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => ({ file: m[0], station: m[1], step: Number(m[2]), attempt: Number(m[3]) }))
    .sort((a, b) => a.step - b.step || (a.station === b.station ? 0 : a.station === "implement" ? -1 : 1) || a.attempt - b.attempt);
  const out: string[] = [];
  let current = 0;
  for (const r of found) {
    const report = readJson<ReportLike>(path.join(dir, r.file));
    if (report === null || report.status !== "DONE") continue;
    const items = (label: string, v: unknown): string[] =>
      (Array.isArray(v) ? v : []).filter((x): x is string => typeof x === "string" && x.trim() !== "").map((x) => `- ${label} (${r.station} a${r.attempt}): ${x.replace(/\s+/g, " ").trim()}`);
    const lines = [...items("Decision", report.decisions), ...items("Deviation", report.deviations)];
    if (lines.length === 0) continue;
    if (r.step !== current) {
      current = r.step;
      out.push("", `### Step ${r.step}`, "");
    }
    out.push(...lines);
  }
  return out;
}

/** The text of log.md for these events. */
export function renderLog(slug: string, evs: Ev[]): string {
  const out: string[] = [`# Factory log: ${slug}`, "", "Rendered by `npm run factory -- close` (or `log`) from events.jsonl, the DONE worker reports and completion.md. Do not edit.", ""];

  out.push("## Events", "", "| Time | Type | Step | Station | Attempt | Outcome | Model | Tokens in/out/cache read/cache write | Duration |", "| --- | --- | --- | --- | --- | --- | --- | --- | --- |");
  for (const e of evs) out.push(`| ${cell(e.ts)} | ${cell(e.type)} | ${cell(e.step)} | ${cell(e.station)} | ${cell(e.attempt)} | ${cell(e.outcome)} | ${cell(e.model)} | ${tok(e.tokens)} | ${dur(e.durationMs)} |`);

  // Per step: the highest attempt any event names, and where it ended (committed, else the last event's outcome).
  const steps = [...new Set(evs.filter((e) => e.step !== null).map((e) => e.step as number))].sort((a, b) => a - b);
  out.push("", "## Steps", "", "| Step | Attempts | Outcome |", "| --- | --- | --- |");
  for (const n of steps) {
    const mine = evs.filter((e) => e.step === n);
    const attempts = Math.max(1, ...mine.map((e) => e.attempt ?? 1));
    const last = mine[mine.length - 1];
    const outcome = mine.some((e) => e.type === "commit" && e.outcome === "committed") ? "committed" : `${last.type} ${last.outcome}`;
    out.push(`| ${n} | ${attempts} | ${cell(outcome)} |`);
  }
  const stops = evs.filter((e) => e.type === "stop");
  if (stops.length > 0) out.push("", `Stops: ${stops.map((e) => e.outcome).join(", ")}`);

  out.push("", "## Decisions and deviations", "");
  const decisions = decisionLines(slug);
  if (decisions.length === 0) out.push("None reported.");
  else out.push(...decisions.slice(1));

  out.push("", "## Totals", "");
  const first = evs[0];
  const last = evs[evs.length - 1];
  out.push(`- Events: ${evs.length}`);
  out.push(`- Wall time: ${first === undefined ? "0s" : wall(Math.max(0, Date.parse(last.ts) - Date.parse(first.ts)))} (first to last event)`);
  const byModel = new Map<string, { in: number; out: number; cacheRead: number; cacheWrite: number }>();
  for (const e of evs) {
    if (e.tokens === null) continue;
    const key = e.model ?? "unknown";
    const t = byModel.get(key) ?? { in: 0, out: 0, cacheRead: 0, cacheWrite: 0 };
    t.in += e.tokens.in;
    t.out += e.tokens.out;
    t.cacheRead += e.tokens.cacheRead;
    t.cacheWrite += e.tokens.cacheWrite;
    byModel.set(key, t);
  }
  out.push("", "| Model | In | Out | Cache read | Cache write |", "| --- | --- | --- | --- | --- |");
  for (const [m, t] of [...byModel.entries()].sort((a, b) => a[0].localeCompare(b[0]))) out.push(`| ${cell(m)} | ${t.in} | ${t.out} | ${t.cacheRead} | ${t.cacheWrite} |`);
  let completion: string | null = null;
  try {
    completion = fs.readFileSync(path.join(runDir(slug), "completion.md"), "utf8").trim();
  } catch {
    /* none yet: the section is left out */
  }
  if (completion !== null && completion !== "") out.push("", "## Completion", "", completion.replace(/^#{1,2} /gm, "### ")); // its own headings sit below ours
  return out.join("\n") + "\n";
}

/** Writes log.md when there are events; returns whether the file was written. */
export function writeLog(slug: string): boolean {
  if (!fs.existsSync(eventsPath(slug))) return false;
  writeFileDeep(logPath(slug), renderLog(slug, readEvents(slug) as unknown as Ev[]));
  return true;
}

export function cmdLog(args: string[]): string {
  const p = parseArgs(args, []);
  const slug = checkSlug(p.positional[0]);
  if (!writeLog(slug)) return refuse(`no-events-for-${slug}`);
  say(`wrote ${logPath(slug)}`);
  return `wrote ${logPath(slug)}`;
}
