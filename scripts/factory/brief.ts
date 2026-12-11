// `factory brief`: where a feature stands (steps done, current step, last gate, open stop, limits used).

import fs from "node:fs";
import path from "node:path";
import type { GateFile } from "./gates";
import { checkSlug, git, parseArgs, readJson, refuse, runDir, say, treeHash } from "./lib";
import { listSteps } from "./spec";

export function cmdBrief(args: string[]): string {
  const p = parseArgs(args, []);
  const slug = checkSlug(p.positional[0]);
  const steps = listSteps(slug);
  if (steps === null) return refuse(`no-section-8-in-docs/features/${slug}/spec.md`);

  const log = git(["log", "--format=%(trailers:key=Factory-Step,valueonly,separator=%x2C)"]).out;
  const done = new Set<number>();
  for (const v of log.split(/[\n,]/)) {
    const m = new RegExp(`^${slug}/(\\d+)$`).exec(v.trim());
    if (m) done.add(Number(m[1]));
  }
  const doneCount = steps.filter((s) => done.has(s)).length;
  const current = steps.find((s) => !done.has(s)) ?? null;

  const reports = path.join(runDir(slug), "reports");
  const names = fs.existsSync(reports) ? fs.readdirSync(reports) : [];
  const attemptsFor = (n: number): number =>
    Math.max(0, ...names.map((f) => new RegExp(`^(?:tests|implement|fix|risk-review)-${n}-a(\\d+)\\.json$`).exec(f)).filter((m): m is RegExpExecArray => m !== null).map((m) => Number(m[1])));
  const revisions = new Set(names.filter((f) => /^spec-revise-feature-a\d+\.json$/.test(f))).size;

  say(`steps: ${doneCount}/${steps.length} done`);
  if (current === null) say("current step: none (all steps committed)");
  else say(`current step: ${current}, attempt ${Math.max(1, attemptsFor(current))}`);

  const gates = fs.existsSync(runDir(slug)) ? fs.readdirSync(runDir(slug)).filter((f) => /^gate-\d+\.json$/.test(f)) : [];
  const latest = gates
    .map((f) => ({ f, t: fs.statSync(path.join(runDir(slug), f)).mtimeMs }))
    .sort((a, b) => b.t - a.t)[0];
  if (latest === undefined) say("last gate: none");
  else {
    const g = readJson<GateFile>(path.join(runDir(slug), latest.f));
    if (g === null) say(`last gate: ${latest.f} unreadable`);
    else say(`last gate: step ${g.step} MECH ${g.mech}, tier ${g.tier}, escalate ${g.escalate.join(",") || "none"}, ${g.treeHash === treeHash(slug) ? "tree unchanged since" : "tree changed since"}`);
  }

  const stop = path.join(runDir(slug), "stop.md");
  if (fs.existsSync(stop)) say(`open stop: ${(/- Reason: (.*)/.exec(fs.readFileSync(stop, "utf8")) ?? [])[1] ?? "unknown"} (${stop})`);
  else say("open stops: none");

  const stepAttempts = current === null ? 0 : attemptsFor(current);
  say(`limits used: attempts for the current step ${stepAttempts}/2, spec revisions ${revisions}/2`);
  return `${doneCount}/${steps.length} steps done`;
}
