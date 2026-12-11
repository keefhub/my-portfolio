// The conveyor CLI. `npm run factory -- <command> ...`. Each command prints human lines and ends with one machine
// line `FACTORY: <command> <OK|REFUSED|FAIL> <reason>`; exit 0 on OK, 1 on FAIL, 2 on REFUSED.
// Station table: stations.ts; report and event shapes: schemas/; details: scripts/factory/README.md.

import fs from "node:fs";
import path from "node:path";
import { cmdDispatch } from "./dispatch";
import { cmdClose, cmdCommit, cmdGate, cmdRed, type GateFile } from "./gates";
import { appendEvent, checkSlug, Finish, git, parseArgs, readJson, refuse, repoRoot, runDir, runId, say, treeHash, writeFileDeep } from "./lib";
import { listSteps } from "./spec";

const HELP = `usage: npm run factory -- <command>
  dispatch <station> <slug> [step] [--attempt N] [--level L1..L4] [--brief <file>] [--timeout-min M]
  red <slug> <step>
  gate <slug> <step>
  commit <slug> <step> [--attempt N] [--no-push]
  close <slug> [--no-push]
  stop <slug> <reason> [--detail <file>]
  brief <slug>`;

function cmdStop(args: string[]): string {
  const p = parseArgs(args, ["detail"]);
  const slug = checkSlug(p.positional[0]);
  const reason = p.positional[1];
  if (reason === undefined || !/^[a-z0-9][a-z0-9-]*$/.test(reason)) return refuse("bad-reason");
  const detail = p.flags.detail;
  if (detail !== undefined && !fs.existsSync(detail)) return refuse("detail-missing");
  const body = [
    `# Stop: ${slug}`,
    "",
    `- Reason: ${reason}`,
    `- Time: ${new Date().toISOString()}`,
    `- Run: ${runId(slug)}`,
    ...(detail === undefined ? [] : ["", "## Detail", "", fs.readFileSync(detail, "utf8").trimEnd()]),
    "",
  ].join("\n");
  const file = path.join(runDir(slug), "stop.md");
  writeFileDeep(file, body);
  appendEvent({ type: "stop", slug, outcome: reason, detail: detail === undefined ? null : path.basename(detail) });
  say(`wrote ${file}`);
  return reason;
}

function cmdBrief(args: string[]): string {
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

function main(argv: string[]): number {
  const [command, ...rest] = argv;
  const tag = command ?? "none";
  try {
    if (command === undefined || command === "--help" || command === "help") {
      say(HELP);
      return refuse("no-command");
    }
    process.chdir(repoRoot());
    const run = { dispatch: cmdDispatch, red: cmdRed, gate: cmdGate, commit: cmdCommit, close: cmdClose, stop: cmdStop, brief: cmdBrief }[command];
    if (run === undefined) {
      say(HELP);
      return refuse("unknown-command");
    }
    const reason = run(rest);
    say(`FACTORY: ${command} OK ${reason}`);
    return 0;
  } catch (e) {
    if (e instanceof Finish) {
      say(`FACTORY: ${tag} ${e.verdict} ${e.reason}`);
      return e.verdict === "REFUSED" ? 2 : 1;
    }
    say(`FACTORY: ${tag} FAIL unexpected-error ${(e as Error).message.split("\n")[0]}`);
    return 1;
  }
}

process.exitCode = main(process.argv.slice(2));
