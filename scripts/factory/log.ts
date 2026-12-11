// `factory log`: renders docs/features/<slug>/log.md from events.jsonl. Deterministic (nothing but the events goes in:
// no clock, no prompt text, no report text), so the same events always give the same file.

import fs from "node:fs";
import path from "node:path";
import { checkSlug, eventsPath, parseArgs, refuse, say, writeFileDeep } from "./lib";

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

/** The text of log.md for these events (one JSON object per line; unreadable lines are skipped). */
export function renderLog(slug: string, raw: string): string {
  const evs: Ev[] = [];
  for (const line of raw.split("\n")) {
    if (line.trim() === "") continue;
    try {
      evs.push(JSON.parse(line) as Ev);
    } catch {
      /* a torn line is not part of the log */
    }
  }
  const out: string[] = [`# Factory log: ${slug}`, "", "Rendered by `npm run factory -- log` from events.jsonl. Do not edit.", ""];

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
  return out.join("\n") + "\n";
}

/** Writes log.md when there are events; returns whether the file was written. */
export function writeLog(slug: string): boolean {
  const file = eventsPath(slug);
  if (!fs.existsSync(file)) return false;
  writeFileDeep(logPath(slug), renderLog(slug, fs.readFileSync(file, "utf8")));
  return true;
}

export function cmdLog(args: string[]): string {
  const p = parseArgs(args, []);
  const slug = checkSlug(p.positional[0]);
  if (!writeLog(slug)) return refuse(`no-events-for-${slug}`);
  say(`wrote ${logPath(slug)}`);
  return `wrote ${logPath(slug)}`;
}
