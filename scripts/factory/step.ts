// `factory step <slug> <N>`: one task end to end, so the rules (attempt limits, what triggers a risk review, when a
// stop is written) live in code and not in a skill's prose. The skills call this one command per task.
//
//   tests (test author) -> red -> implement -> gate -> [fix -> gate] -> [risk-review -> [fix -> gate -> risk-review]] -> commit
//
// One fix per step: the Step gets at most two attempts in all (implement, then one fix), whichever check failed first.
//
// Resuming (run the same command again; nothing is repeated that already holds):
//   - the Step has a `Factory-Step: <slug>/<N>` trailer in the branch history: OK `already-done`, nothing is run;
//   - a `red` event with outcome `pass` for this Step in events.jsonl and a DONE tests report on disk: the tests and
//     the red check are skipped (the tests stay exactly as they are);
//   - then, an implement report that is DONE (attempt 1) means the first implementation is not run again, and a fix
//     report of attempt 2 means the second attempt was already made. The gate and the reviews are always run again,
//     since a verdict is only worth something for the tree it ran on.

import fs from "node:fs";
import path from "node:path";
import { cmdDispatch } from "./dispatch";
import { cmdCommit, cmdGate, cmdRed, gatePath, type GateFile } from "./gates";
import { blocked, capture, checkSlug, checkStep, eventsPath, fail, git, parseArgs, readJson, refuse, runDir, say, takeLock, writeFileDeep } from "./lib";
import { readStep, specPath } from "./spec";
import { writeStop } from "./stop";

type Report = { status?: string; summary?: string; findings?: { file: string; line: number; severity: string; summary: string }[] };
type Ran = { ok: boolean; reason: string; lines: string[] };

const reportPath = (slug: string, station: string, step: number, attempt: number): string => path.join(runDir(slug), "reports", `${station}-${step}-a${attempt}.json`);

/** Runs one conveyor command in-process. A REFUSED ends `step` the same way; a FAIL comes back for the caller to judge. */
function run(fn: (args: string[]) => string, args: string[]): Ran {
  const c = capture(() => fn(args));
  if (c.finish === null) return { ok: true, reason: String(c.result), lines: c.lines };
  if (c.finish.verdict === "REFUSED") throw c.finish;
  return { ok: false, reason: c.finish.reason, lines: c.lines };
}

function committedSteps(slug: string): Set<number> {
  const log = git(["log", "--format=%(trailers:key=Factory-Step,valueonly,separator=%x2C)"]).out;
  const done = new Set<number>();
  for (const v of log.split(/[\n,]/)) {
    const m = new RegExp(`^${slug}/(\\d+)$`).exec(v.trim());
    if (m) done.add(Number(m[1]));
  }
  return done;
}

function redPassed(slug: string, step: number): boolean {
  try {
    return fs
      .readFileSync(eventsPath(slug), "utf8")
      .split("\n")
      .filter(Boolean)
      .some((l) => {
        try {
          const e = JSON.parse(l) as { type?: string; step?: number; outcome?: string };
          return e.type === "red" && e.step === step && e.outcome === "pass";
        } catch {
          return false;
        }
      });
  } catch {
    return false;
  }
}

/** A brief is a file the next worker reads. Only the tail of a long output goes in. */
function writeBrief(slug: string, name: string, title: string, lines: string[]): string {
  const file = path.join(runDir(slug), "briefs", `${name}.md`);
  const tail = lines.slice(-150).join("\n").slice(-20_000);
  writeFileDeep(file, `# ${title}\n\n\`\`\`\n${tail}\n\`\`\`\n`);
  return file;
}

function findingLines(r: Report | null): string[] {
  if (r === null) return ["(the review report could not be read)"];
  return [r.summary ?? "", ...(r.findings ?? []).map((f) => `${f.severity} ${f.file}:${f.line} ${f.summary}`)];
}

export function cmdStep(args: string[]): string {
  const p = parseArgs(args, [], ["no-push"]);
  const slug = checkSlug(p.positional[0]);
  const step = checkStep(p.positional[1]);
  if (p.positional.length > 2) refuse("too-many-arguments");
  if (readStep(slug, step) === null) return refuse(`no-step-${step}-in-${specPath(slug)}`);

  // Refused up front: the whole run would end in a refused commit otherwise.
  const head = git(["symbolic-ref", "--short", "-q", "HEAD"]);
  const branch = head.out.trim();
  if (head.status !== 0 || branch === "") return refuse("detached-head");
  if (["develop", "main", "master"].includes(branch)) return refuse(`protected-branch-${branch}`);
  takeLock();

  if (committedSteps(slug).has(step)) return "already-done";

  const stopAndFail = (reason: string, lines: string[]): never => {
    const token = reason.split(" ")[0].toLowerCase().replace(/[^a-z0-9-]/g, "-").replace(/^-+/, "") || "failed";
    const detail = writeBrief(slug, `stop-detail-${step}`, `Step ${step} stopped: ${token}`, lines);
    writeStop(slug, token, detail);
    return fail(token);
  };

  /** One worker, with an optional brief. A station fault stops the run; BLOCKED ends it with exit 3 and no stop. */
  const worker = (station: string, attempt: number, brief?: string): Report => {
    const r = run(cmdDispatch, [station, slug, String(step), "--attempt", String(attempt), ...(brief === undefined ? [] : ["--brief", brief])]);
    if (!r.ok) return stopAndFail("station-fault", r.lines);
    const file = reportPath(slug, station, step, attempt);
    const report = readJson<Report>(file);
    if (report === null) return stopAndFail("report-unreadable", [file]);
    if (report.status === "BLOCKED") {
      say(`REPORT: ${file}`);
      return blocked(`${station}-blocked`);
    }
    return report;
  };

  // ---- tests and red ----
  const resumed = redPassed(slug, step) && readJson<Report>(reportPath(slug, "tests", step, 1))?.status === "DONE";
  if (resumed) say(`resuming: step ${step} already has its tests and a recorded red check`);
  else {
    let brief: string | undefined;
    for (let attempt = 1; ; attempt++) {
      worker("tests", attempt, brief);
      const red = run(cmdRed, [slug, String(step)]);
      if (red.ok) break;
      const token = red.reason.split(" ")[0];
      if (token !== "tests-pass-before-code" && token !== "red-not-proven") return stopAndFail(red.reason, red.lines);
      if (attempt >= 2) return stopAndFail("tests-not-red", red.lines);
      brief = writeBrief(slug, `red-${step}-a${attempt}`, `The red check failed: ${red.reason}`, red.lines);
    }
  }

  // ---- implement ----
  let attempt = 1;
  const reports = (station: string, n: number): boolean => readJson<Report>(reportPath(slug, station, step, n))?.status === "DONE";
  if (resumed && reports("fix", 2)) attempt = 2;
  else if (resumed && reports("implement", 1)) say("resuming: the first implementation is already done");
  else worker("implement", 1);

  // ---- gate, fix, risk review ----
  const fix = (title: string, lines: string[]): void => {
    attempt = 2;
    worker("fix", 2, writeBrief(slug, `fix-${step}-a2`, title, lines));
  };
  for (;;) {
    const gate = run(cmdGate, [slug, String(step)]);
    if (!gate.ok) {
      if (attempt >= 2) return stopAndFail("task-failed-twice", gate.lines);
      fix(`The gate failed: ${gate.reason}`, gate.lines);
      continue;
    }
    const g = readJson<GateFile>(gatePath(slug, step));
    if (g === null) return stopAndFail("gate-unreadable", gate.lines);
    if (g.tier !== "high" && g.escalate.length === 0) break;
    const review = run(cmdDispatch, ["risk-review", slug, String(step), "--attempt", String(attempt)]);
    if (!review.ok) return stopAndFail("station-fault", review.lines);
    const file = reportPath(slug, "risk-review", step, attempt);
    const report = readJson<Report>(file);
    if (report?.status === "PASS") break;
    if (attempt >= 2) return stopAndFail("risk-review-failed", findingLines(report));
    fix("The risk review found problems", findingLines(report));
  }

  // ---- commit ----
  const commit = run(cmdCommit, [slug, String(step), "--attempt", String(attempt), ...(p.bools.has("no-push") ? ["--no-push"] : [])]);
  if (!commit.ok) return stopAndFail(commit.reason, commit.lines);
  return `${commit.reason} (attempt ${attempt})`;
}

