// The guard tests of a step: new tests whose title carries `[guard]` (or `[regression]`, in a fix Step only), recorded by `factory red` in
// `.run-logs/<slug>/briefs/guards-<N>.md` (one `GUARD <json>` line each: title, spec file, whether it passed at red) so the
// reviews can judge each one (`absence` or `vacuous`) and the conveyor can hold them to it.

import fs from "node:fs";
import path from "node:path";
import { factoryConfig } from "./config";
import { titleInSource } from "./gates";
import { runDir, say, writeFileDeep } from "./lib";

export type GuardKind = "guard" | "regression";
export type Guard = { title: string; file: string; step: number; passedAtRed: boolean; kind: GuardKind };

const guardsFile = (slug: string, step: number): string => path.join(runDir(slug), "briefs", `guards-${step}.md`);

/** One entry per title and file: a test listed twice (a title with `[guard]` twice, or one the run reported twice) counts once. */
function dedupe<T extends { title: string; file: string }>(list: T[]): T[] {
  const seen = new Set<string>();
  return list.filter((g) => {
    const key = JSON.stringify([g.title, g.file]);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function writeGuards(slug: string, step: number, all: Omit<Guard, "step">[]): void {
  const guards = dedupe(all);
  writeFileDeep(
    guardsFile(slug, step),
    [`# Guard tests of ${slug} step ${step}`, "", "Written by `factory red`: every new test whose title contains `[guard]`, or `[regression]` in a fix Step.", "", ...guards.map((g) => `GUARD ${JSON.stringify(g)}`), ""].join("\n"),
  );
}

export function readGuards(slug: string, step: number): Guard[] {
  let text: string;
  try {
    text = fs.readFileSync(guardsFile(slug, step), "utf8");
  } catch {
    return [];
  }
  const out: Guard[] = [];
  for (const m of text.matchAll(/^GUARD (\{.*\})$/gm)) {
    try {
      const g = JSON.parse(m[1]!) as Omit<Guard, "step">;
      if (typeof g.title === "string" && typeof g.file === "string") out.push({ title: g.title, file: g.file, passedAtRed: g.passedAtRed === true, step, kind: g.kind === "regression" ? "regression" : "guard" });
    } catch {
      /* a damaged line is skipped */
    }
  }
  return dropStale(dedupe(out));
}

/** Keeps the guards whose title still occurs in the named spec file on disk, matched as the red check matches titles (a
 *  template literal's `${...}` parts match any text). A later attempt that renamed a test leaves a stale entry in an
 *  earlier `guards-<N>.md`; judging a test that no longer exists would fail a review for nothing. What is dropped is
 *  printed; the file is not rewritten. A spec file that cannot be read keeps its entries. */
function dropStale(list: Guard[]): Guard[] {
  const sources = new Map<string, string | null>();
  const sourceOf = (file: string): string | null => {
    if (!sources.has(file)) {
      let text: string | null = null;
      for (const cand of [file, path.posix.join(factoryConfig().testDir, file)]) {
        try {
          text = fs.readFileSync(cand, "utf8");
          break;
        } catch {
          /* try the next place */
        }
      }
      sources.set(file, text);
    }
    return sources.get(file) ?? null;
  };
  return list.filter((g) => {
    const text = sourceOf(g.file);
    if (text === null || titleInSource(text, g.title)) return true;
    say(`dropped stale guard (step ${g.step}): "${g.title}" is no longer in ${g.file}`);
    return false;
  });
}

/** Every step's guards of the slice, in step order. */
export function readAllGuards(slug: string): Guard[] {
  const dir = path.join(runDir(slug), "briefs");
  const steps = (fs.existsSync(dir) ? fs.readdirSync(dir) : [])
    .map((f) => /^guards-(\d+)\.md$/.exec(f)?.[1])
    .filter((n): n is string => n !== undefined)
    .map(Number)
    .sort((a, b) => a - b);
  return steps.flatMap((s) => readGuards(slug, s));
}

/** The index's section: `GUARD: <title>` lines (each followed by a line naming the spec file), or nothing when there are no guards. */
export function guardSection(all: Guard[]): string[] {
  const guards = dedupe(all);
  if (guards.length === 0) return [];
  return [
    "## Guard tests to judge",
    "",
    "Give a verdict for each of these in `guards`, with why: for a `[guard]` test `absence` (it checks that something forbidden is absent or unchanged) or `vacuous`; for a `[regression]` test `real` (it would fail if the fixed behaviour broke) or `vacuous`.",
    "",
    ...guards.flatMap((g) => [`GUARD: ${g.title}`, `  spec file: ${g.file} (step ${g.step}, ${g.passedAtRed ? "passed" : "failed"} at red)`]),
    "",
  ];
}

/** The `GUARD:` lines of a review index, with the spec file of each. */
export function briefGuards(brief: string): { title: string; file: string }[] {
  let text: string;
  try {
    text = fs.readFileSync(brief, "utf8");
  } catch {
    return [];
  }
  const lines = text.split("\n");
  const out: { title: string; file: string }[] = [];
  lines.forEach((l, i) => {
    const m = /^GUARD: (.+)$/.exec(l);
    if (!m) return;
    const f = /^ {2}spec file: (.+?) \(step /.exec(lines[i + 1] ?? "");
    out.push({ title: m[1]!.trim(), file: f?.[1] ?? "(unknown spec file)" });
  });
  return dedupe(out);
}
