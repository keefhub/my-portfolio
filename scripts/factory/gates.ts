// `factory red`, `factory gate` and `factory commit`: the checks between the workers and the history.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  appendEvent,
  bookkeeping,
  changedPaths,
  checkSlug,
  checkStep,
  fail,
  git,
  parseArgs,
  readJson,
  refuse,
  runDir,
  runId,
  say,
  sh,
  takeLock,
  treeHash,
  warn,
  writeFileDeep,
} from "./lib";
import { inManifest, readStep, specPath } from "./spec";

// ---- red ----------------------------------------------------------------------------------------------------------

type PwSpec = { title: string; file?: string; line?: number; tests?: { status?: string }[] };
type PwSuite = { file?: string; specs?: PwSpec[]; suites?: PwSuite[] };

function walk(suites: PwSuite[] | undefined, fn: (s: PwSpec, file: string) => void, file = ""): void {
  for (const suite of suites ?? []) {
    const f = suite.file ?? file;
    for (const spec of suite.specs ?? []) fn(spec, spec.file ?? f);
    walk(suite.suites, fn, f);
  }
}

function newestMtime(dir: string): number {
  let newest = 0;
  const stack = [dir];
  while (stack.length > 0) {
    const d = stack.pop() as string;
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) stack.push(p);
      else newest = Math.max(newest, fs.statSync(p).mtimeMs);
    }
  }
  return newest;
}

/** The build is needed when src/ exists and `.next` is missing or older than the newest file in src/. */
function buildNeeded(): string | null {
  if (!fs.existsSync("src")) return null;
  let built = 0;
  try {
    built = fs.statSync(path.join(".next", "BUILD_ID")).mtimeMs;
  } catch {
    return ".next has no build";
  }
  return newestMtime("src") > built ? ".next is older than the last change to src/" : null;
}

export function cmdRed(args: string[]): string {
  const p = parseArgs(args, []);
  const slug = checkSlug(p.positional[0]);
  const step = checkStep(p.positional[1]);
  const info = readStep(slug, step);
  if (info === null) return refuse(`no-step-${step}-in-${specPath(slug)}`);
  if (info.commands.length === 0) return refuse("no-test-commands");
  takeLock();

  const why = buildNeeded();
  if (why !== null) {
    say(`building first: ${why}`);
    const b = sh("npm", ["run", "build"]);
    if (b.status !== 0) {
      say((b.stdout + b.stderr).split("\n").slice(-20).join("\n"));
      fail("build-failed");
    }
  }

  const passing: string[] = [];
  let ran = 0;
  for (const cmd of info.commands) {
    const report = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "factory-red-")), "report.json");
    const r = sh("bash", ["-c", cmd], { env: { ...process.env, VERIFY_PLAYWRIGHT_JSON: report } });
    const json = readJson<{ suites?: PwSuite[] }>(report);
    let here = 0;
    walk(json?.suites, (spec, file) => {
      for (const t of spec.tests ?? []) {
        here++;
        if (t.status === "expected") passing.push(`${file}:${spec.line ?? 0} ${spec.title}`);
      }
    });
    ran += here;
    say(`${cmd} -> exit ${r.status}, ${here} test(s) read`);
    if (json === null && r.status === 0) {
      appendEvent({ type: "red", slug, step, outcome: "fail", detail: "no-report" });
      fail("tests-pass-before-code no test report was written, so nothing proves the tests fail");
    }
  }
  if (passing.length > 0) {
    for (const t of passing) say(`PASSES before the code: ${t}`);
    appendEvent({ type: "red", slug, step, outcome: "fail", detail: `${passing.length} passing` });
    return fail(`tests-pass-before-code ${passing.map((t) => t.replace(/^.*\//, "")).join("; ").slice(0, 300)}`);
  }
  appendEvent({ type: "red", slug, step, outcome: "pass", detail: `${ran} failing` });
  return `every listed test fails (${ran} test(s) read)`;
}

// ---- gate ---------------------------------------------------------------------------------------------------------

export type GateFile = { slug: string; step: number; mech: "PASS" | "FAIL"; tier: "high" | "low"; escalate: string[]; treeHash: string; ts: string };
export const gatePath = (slug: string, step: number): string => path.join(runDir(slug), `gate-${step}.json`);

export function cmdGate(args: string[]): string {
  const p = parseArgs(args, []);
  const slug = checkSlug(p.positional[0]);
  const step = checkStep(p.positional[1]);
  takeLock();

  const packet = path.join(runDir(slug), `step-${step}.md`);
  if (!fs.existsSync(packet)) {
    say(`packet ${packet} is missing: running step:packet`);
    const r = sh("npm", ["run", "-s", "step:packet", "--", slug, String(step)]);
    if (r.status !== 0) {
      say((r.stdout + r.stderr).split("\n").slice(-10).join("\n"));
      fail("packet-failed");
    }
  }
  const run = sh("npm", ["run", "-s", "check:task", "--", slug, String(step)], { timeout: 90 * 60_000 });
  const output = (run.stdout ?? "") + (run.stderr ?? "");
  say(output.trimEnd());
  const lines = output.split("\n");
  const last = (key: string): string | null => {
    for (let i = lines.length - 1; i >= 0; i--) {
      const m = new RegExp(`^${key}:\\s*(.*?)\\s*$`).exec(lines[i]);
      if (m) return m[1];
    }
    return null;
  };
  const mech = last("MECH");
  const tier = last("TIER");
  const esc = last("ESCALATE");
  if ((mech !== "PASS" && mech !== "FAIL") || (tier !== "high" && tier !== "low") || esc === null) {
    return fail("gate-output-unreadable");
  }
  const gate: GateFile = {
    slug,
    step,
    mech,
    tier,
    escalate: esc === "none" || esc === "" ? [] : esc.split(",").map((s) => s.trim()).filter(Boolean),
    treeHash: treeHash(slug),
    ts: new Date().toISOString(),
  };
  writeFileDeep(gatePath(slug, step), JSON.stringify(gate, null, 2) + "\n");
  appendEvent({ type: "gate", slug, step, outcome: mech.toLowerCase(), detail: `tier=${tier} escalate=${gate.escalate.join(",") || "none"}` });
  if (mech === "FAIL") return fail(`mech-fail tier=${tier}`);
  return `mech pass tier=${tier} escalate=${gate.escalate.join(",") || "none"}`;
}

// ---- commit -------------------------------------------------------------------------------------------------------

export function cmdCommit(args: string[]): string {
  const p = parseArgs(args, ["attempt"], ["no-push"]);
  const slug = checkSlug(p.positional[0]);
  const step = checkStep(p.positional[1]);
  const attempt = p.flags.attempt === undefined ? 1 : Number(p.flags.attempt);
  if (!Number.isInteger(attempt) || attempt < 1) refuse("bad-attempt");
  takeLock();

  const branch = git(["rev-parse", "--abbrev-ref", "HEAD"]).out.trim();
  if (["develop", "main", "master"].includes(branch)) refuse(`protected-branch-${branch}`);

  const gate = readJson<GateFile>(gatePath(slug, step));
  if (gate === null || gate.mech !== "PASS") return refuse("no-passing-gate");
  if (gate.treeHash !== treeHash(slug)) return refuse("tree-changed-since-gate");

  if (gate.tier === "high") {
    const review = readJson<{ status?: string }>(path.join(runDir(slug), "reports", `risk-review-${step}-a${attempt}.json`));
    if (review?.status !== "PASS") return refuse("high-tier-needs-a-pass-review");
  }

  const info = readStep(slug, step);
  if (info === null) return refuse(`no-step-${step}-in-${specPath(slug)}`);
  const manifest = info.files.map((f) => f.path);
  const allowed = [...manifest, ...info.named, ...bookkeeping(slug)];
  if (manifest.includes("package.json")) allowed.push("package-lock.json");
  const changed = [...new Set(changedPaths())];
  const outside = changed.filter((c) => !inManifest(c, allowed));
  if (outside.length > 0) return refuse(`path-outside-the-step ${outside.slice(0, 5).join(", ")}`);
  if (changed.length === 0) return refuse("nothing-to-commit");

  appendEvent({ type: "commit", slug, step, station: null, attempt, outcome: "committed", detail: `${changed.length} path(s)` });
  const add = git(["add", "--", ...changed, eventsFileFor(slug)].filter((v, i, a) => a.indexOf(v) === i));
  if (add.status !== 0) fail(`git-add-failed ${add.err.split("\n")[0]}`);

  const subject = `feat(${slug}): step ${step} ${info.title}`.slice(0, 100);
  const trailers = [`Factory-Run: ${runId(slug)}`, "Factory-Stage: task", `Factory-Step: ${slug}/${step}`, `Factory-Attempt: ${attempt}`].join("\n");
  const commit = git(["commit", "-m", subject, "-m", trailers]);
  if (commit.status !== 0) fail(`git-commit-failed ${(commit.err || commit.out).split("\n")[0]}`);
  const sha = git(["rev-parse", "--short", "HEAD"]).out.trim();
  say(`committed ${sha}: ${subject}`);

  if (p.bools.has("no-push")) {
    warn("--no-push: not pushed");
    return `committed ${sha} (not pushed)`;
  }
  const push = git(["push", "-u", "origin", "HEAD"]);
  if (push.status !== 0) {
    say(push.err.trim());
    fail(`push-failed (committed ${sha})`);
  }
  return `committed ${sha} and pushed`;
}

function eventsFileFor(slug: string): string {
  return `docs/features/${slug}/events.jsonl`;
}
