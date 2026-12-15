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
  commitPaths,
  eventsPath,
  fail,
  parseArgs,
  pushHead,
  readJson,
  refuse,
  requireWorkBranch,
  runDir,
  say,
  sh,
  takeLock,
  treeHash,
  walkPlaywright,
  type PwSuite,
  warn,
  writeFileDeep,
  packetFreshness,
} from "./lib";
import { checkDesignSpec, designFor, type DesignRef } from "./designModel";
import { writeGuards, type GuardKind } from "./guards";
import { logPath, writeLog } from "./log";
import { inManifest, isFixStepTitle, listSteps, readStep, specHash, specPath } from "./spec";
import { RULE_HINT, addedLines, unwaitedReads } from "./testLint";

// ---- red ----------------------------------------------------------------------------------------------------------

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

/**
 * Builds when `buildNeeded` says so, in this process, with the environment the conveyor itself has. `log` set: through
 * the `verify` script (the whole output in that log, a digest here); unset: `npm run build` directly. `lines` holds the
 * tail of the output of a failed build.
 */
export function buildIfStale(log?: string): { ok: boolean; built: boolean; lines: string[] } {
  const why = buildNeeded();
  if (why === null) return { ok: true, built: false, lines: [] };
  say(`building first: ${why}`);
  const b = log === undefined ? sh("npm", ["run", "build"]) : sh("npm", ["run", "-s", "verify", "--", "--log", log, "npm run build"]);
  if (b.status === 0) return { ok: true, built: true, lines: [] };
  return { ok: false, built: true, lines: (b.stdout + b.stderr).split("\n").slice(-90) };
}

/** The title patterns a test file declares: the first argument of every `test(`, `test.skip(`, `test.fixme(`, `test.only(`
 *  or `test.fail(` call. A template literal's `${...}` parts match any text, but only after a literal prefix of at least six
 *  characters (`E2E-05: ...`): a title that starts with a placeholder could match a genuinely new test, which would then
 *  pass red unjudged. Such a template is left out, so a test it declares reads as new (the safe side). */
export function titlePatterns(source: string): RegExp[] {
  const out: RegExp[] = [];
  const call = /\btest(?:\.(?:skip|fixme|only|fail))?\(\s*(?:"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)'|`((?:[^`\\]|\\.)*)`)/g;
  for (const m of source.matchAll(call)) {
    const raw = m[1] ?? m[2] ?? m[3] ?? "";
    const unescape = (x: string): string => x.replace(/\\(.)/g, "$1");
    if (m[3] === undefined || !raw.includes("${")) {
      out.push(new RegExp("^" + escapeRegExp(unescape(raw)) + "$"));
      continue;
    }
    const literal = raw.split(/\$\{[^}]*\}/).map(unescape);
    if (literal[0].trim().length < 6) continue;
    out.push(new RegExp("^" + literal.map(escapeRegExp).join("[\\s\\S]*?") + "$"));
  }
  return out;
}

export const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

/**
 * True when a test is new in this step: its spec file is not in HEAD, or no title the HEAD copy of that file declares
 * matches it. A title built from a template literal (`E2E-05: … (${label})`) matches with its `${...}` parts as any
 * text, so an outline test committed in an earlier Step is not read as new. The report's file path is relative to
 * Playwright's test directory, so `e2e/` is tried too.
 */
function isNewTest(file: string, title: string, heads: Map<string, { text: string; patterns: RegExp[] } | null>): boolean {
  let head = heads.get(file);
  if (head === undefined) {
    head = null;
    for (const cand of [file, path.posix.join("e2e", file)]) {
      if (!fs.existsSync(cand)) continue;
      const r = sh("git", ["show", `HEAD:${cand}`]);
      const text = String(r.stdout ?? "");
      head = r.status === 0 ? { text, patterns: titlePatterns(text) } : null;
      break;
    }
    heads.set(file, head);
  }
  if (head === null) return true;
  return !titleInSource(head.text, title, head.patterns);
}

/** True when a test file's source declares a test with this title: the title in quotes, or a declared title pattern (a
 *  template literal's `${...}` parts match any text) that matches it. Shared by the red check (is a test new?) and by
 *  the guards (is a recorded guard still in its spec file?). */
export function titleInSource(source: string, title: string, patterns: RegExp[] = titlePatterns(source)): boolean {
  if (["\"", "'", "`"].some((q) => source.includes(q + title + q))) return true;
  return patterns.some((re) => re.test(title));
}

/** Runs one test of a red command on its own (`--grep` on its exact title) and answers its status, or null when the
 *  run wrote no result for it. */
function aloneStatus(cmd: string, title: string): string | null {
  const report = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "factory-red-alone-")), "report.json");
  const grep = `'${(escapeRegExp(title) + "$").replace(/'/g, "'\\''")}'`;
  const r = sh("bash", ["-c", `${cmd} --grep ${grep}`], { env: { ...process.env, VERIFY_PLAYWRIGHT_JSON: report }, timeout: RED_TIMEOUT_MS, killSignal: "SIGKILL" });
  if (r.error) return null;
  let status: string | null = null;
  walkPlaywright(readJson<{ suites?: PwSuite[] }>(report)?.suites, (spec) => {
    if (spec.title !== title) return;
    for (const t of spec.tests ?? []) status = t.status ?? null;
  });
  return status;
}

/** The static checks of the work tree's tests, with no browser and no build: `tsc` errors in a test file the work tree adds
 *  or changes (Playwright transpiles without type checks, so red would not see them), the type errors elsewhere (not the
 *  test author's), and the reads that do not wait. Shared by `red` and `check-tests`. */
export function testReadiness(): { typeErrors: string[]; otherTypeErrors: string[]; unwaited: string[] } {
  const tc = sh("npm", ["run", "-s", "typecheck"], { timeout: RED_TIMEOUT_MS, killSignal: "SIGKILL" });
  let typeErrors: string[] = [];
  let otherTypeErrors: string[] = [];
  if (tc.status !== 0) {
    const errors = (String(tc.stdout ?? "") + String(tc.stderr ?? "")).split("\n").filter((l) => /^\S.*\(\d+,\d+\): error TS\d+/.test(l));
    const mine = new Set(changedPaths());
    typeErrors = errors.filter((l) => {
      const file = l.slice(0, l.indexOf("(")).replace(/\\/g, "/").replace(/^\.\//, "");
      return mine.has(file) && /(^e2e\/|\.(spec|test)\.[cm]?[jt]sx?$)/.test(file);
    });
    otherTypeErrors = errors.filter((x) => !typeErrors.includes(x));
  }
  return { typeErrors, otherTypeErrors, unwaited: unwaitedTestReads() };
}

/**
 * `check-tests <slug> <step>`: the test author's own check before it reports DONE, so a test that would fail red's static
 * checks is fixed in the same dispatch instead of costing a second one. Read-only: it takes no lock (it runs while `step`
 * holds it), writes no event and builds nothing. OK when red's static checks would pass; FAIL `tests-not-ready` naming
 * each problem otherwise.
 */
export function cmdCheckTests(args: string[]): string {
  const p = parseArgs(args, []);
  const slug = checkSlug(p.positional[0]);
  const step = checkStep(p.positional[1]);
  const info = readStep(slug, step);
  if (info === null) return refuse(`no-step-${step}-in-${specPath(slug)}`);
  const ready = testReadiness();
  const problems = [...ready.typeErrors.map((l) => `TYPE ERROR ${l}`), ...ready.unwaited.map((u) => `UNWAITED READ ${u}`)];
  if (!isFixStepTitle(info.title)) {
    for (const file of [...new Set(changedPaths())].filter((f) => /^e2e\/.+\.spec\.ts$/.test(f) && fs.existsSync(f))) {
      const lines = fs.readFileSync(file, "utf8").split("\n");
      const added = addedLines(file, lines.length);
      lines.forEach((l, i) => {
        if (added.has(i + 1) && /\btest(?:\.\w+)?\(\s*["'`][^"'`]*\[regression\]/.test(l)) problems.push(`REGRESSION TAG outside a fix Step: ${file}:${i + 1}: use \`${GUARD_MARKER}\` for an absence check, or make the test fail before the code`);
      });
    }
  }
  for (const l of ready.otherTypeErrors) say(`note: type error outside the test files (not yours): ${l}`);
  for (const l of problems) say(l);
  if (problems.length > 0) return fail(`tests-not-ready ${problems.length} problem(s): fix each, then run this again`);
  return `tests ready for red (typecheck of the test files, reads that wait${isFixStepTitle(info.title) ? "" : ", no [regression] tag"})`;
}

/** The reads that do not wait on the lines the work tree adds to its e2e spec files, one `file:line rule: text — hint` each. */
export function unwaitedTestReads(): string[] {
  const out: string[] = [];
  for (const file of [...new Set(changedPaths())].filter((f) => /^e2e\/.+\.spec\.ts$/.test(f) && fs.existsSync(f)).sort()) {
    const source = fs.readFileSync(file, "utf8");
    const added = addedLines(file, source.split("\n").length);
    for (const u of unwaitedReads(source)) if (added.has(u.line)) out.push(`${file}:${u.line} ${u.rule}: ${u.text.slice(0, 100)} — ${RULE_HINT[u.rule]}`);
  }
  return out;
}

/** One test command of a red check may run this long; a longer one proves nothing. */
export const RED_TIMEOUT_MS = Number(process.env.FACTORY_RED_TIMEOUT_MS) > 0 ? Number(process.env.FACTORY_RED_TIMEOUT_MS) : 30 * 60_000;

/** A new test whose title carries this marker is an absence/invariant check that may already pass before the change. */
export const GUARD_MARKER = "[guard]";
/** A new test whose title carries this marker covers behaviour an earlier Step already built, so it passes before the new
 *  code. Allowed only in a fix Step (`isFixStepTitle`); anywhere else red refuses it. */
export const REGRESSION_MARKER = "[regression]";

export function cmdRed(args: string[]): string {
  const p = parseArgs(args, []);
  const slug = checkSlug(p.positional[0]);
  const step = checkStep(p.positional[1]);
  const info = readStep(slug, step);
  if (info === null) return refuse(`no-step-${step}-in-${specPath(slug)}`);
  if (info.commands.length === 0) return refuse("no-test-commands");
  takeLock();

  const built = buildIfStale();
  if (!built.ok) {
    say(built.lines.join("\n"));
    fail("build-failed");
  }

  // The static checks of the tests (typecheck, reads that do not wait), the same ones the test author runs itself through
  // `check-tests` before it reports DONE: a test that fails them is the test author's to rewrite.
  const ready = testReadiness();
  for (const l of ready.otherTypeErrors) say(`WARNING type error outside the step's test files (not the test author's): ${l}`);
  if (ready.typeErrors.length > 0) {
    for (const l of ready.typeErrors) say(`TYPE ERROR in a test file: ${l}`);
    appendEvent({ type: "red", slug, step, outcome: "fail", detail: `tests do not typecheck: ${ready.typeErrors.length}` });
    return fail(`tests-do-not-typecheck ${ready.typeErrors.join("; ").slice(0, 300)}`);
  }
  // A read that does not wait passes or fails by timing (docs/factory/reviews/monthly-card-spending.md): the test author
  // rewrites it now, before the tests are locked, and no later Step's gate can fail on it.
  if (ready.unwaited.length > 0) {
    for (const u of ready.unwaited) say(`UNWAITED READ ${u}`);
    appendEvent({ type: "red", slug, step, outcome: "fail", detail: `reads that do not wait: ${ready.unwaited.length}` });
    return fail(`tests-unwaited-read ${ready.unwaited.join("; ").slice(0, 300)}`);
  }

  const passing: string[] = [];
  const guards: string[] = [];
  const guardList: { title: string; file: string; passedAtRed: boolean; kind: GuardKind }[] = [];
  const misused: string[] = [];
  const fixStep = isFixStepTitle(info.title);
  let failingNonGuard = 0;
  const unproven: string[] = [];
  const regression: string[] = [];
  const heads = new Map<string, { text: string; patterns: RegExp[] } | null>();
  let ran = 0;
  let existing = 0;
  for (const cmd of info.commands) {
    const report = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "factory-red-")), "report.json");
    const r = sh("bash", ["-c", cmd], { env: { ...process.env, VERIFY_PLAYWRIGHT_JSON: report }, timeout: RED_TIMEOUT_MS, killSignal: "SIGKILL" });
    if (r.error && (r.error as NodeJS.ErrnoException).code === "ETIMEDOUT") {
      unproven.push(`timeout after ${RED_TIMEOUT_MS / 60_000} min: ${cmd}`);
      say(`${cmd} -> timed out`);
      continue;
    }
    const json = readJson<{ suites?: PwSuite[]; errors?: unknown[] }>(report);
    let here = 0;
    let hereNonGuard = 0;
    let read = 0;
    const skipped: { title: string; file: string; where: string; isGuard: boolean }[] = [];
    walkPlaywright(json?.suites, (spec, file) => {
      for (const t of spec.tests ?? []) {
        read++;
        const where = `${file}:${spec.line ?? 0} ${spec.title}`;
        // A test that already existed in HEAD is a regression check: it is not judged here, the gate catches regressions.
        if (!isNewTest(file, spec.title, heads)) {
          if (t.status !== "expected") regression.push(`${t.status ?? "unknown"} ${where}`);
          existing++;
          continue;
        }
        here++;
        const tagged = spec.title.includes(REGRESSION_MARKER);
        if (tagged && !fixStep) misused.push(where);
        const isGuard = spec.title.includes(GUARD_MARKER) || (tagged && fixStep);
        const kind: GuardKind = tagged ? "regression" : "guard";
        if (!isGuard) hereNonGuard++;
        if (isGuard && !guardList.some((g) => g.title === spec.title && g.file === file)) guardList.push({ title: spec.title, file, passedAtRed: t.status !== "unexpected", kind });
        if (t.status === "unexpected") { // the one status that proves a test fails
          if (!isGuard) failingNonGuard++;
          continue;
        }
        if (t.status === "skipped") skipped.push({ title: spec.title, file, where, isGuard }); // judged alone below
        else if (isGuard && t.status === "expected") guards.push(where); // already true by design
        else passing.push(where); // expected, flaky (passed on retry) or anything else
      }
    });
    // A serial spec file skips every test after the first failure, so a skipped new test is run again on its own: its
    // own result is the proof. One that is skipped alone too (test.skip, a fixme) stays unproven.
    for (const k of skipped) {
      const status = aloneStatus(cmd, k.title);
      say(`${k.where} was skipped; run alone -> ${status ?? "no result"}`);
      const g = guardList.find((x) => x.title === k.title && x.file === k.file);
      if (g !== undefined) g.passedAtRed = status !== "unexpected";
      if (status === "unexpected") {
        if (!k.isGuard) failingNonGuard++;
      } else if (status === "expected") (k.isGuard ? guards : passing).push(k.where);
      else unproven.push(`skipped ${k.where}${status === null ? "" : ` (${status} when run alone)`}`);
    }
    ran += here;
    say(`${cmd} -> exit ${r.status}, ${read} test(s) read, ${here} new`);
    // A red check is a proof that tests ran and failed. Anything less is not one.
    if (json === null) unproven.push(`no test report was written (exit ${r.status}): ${cmd}`);
    else if (Array.isArray(json.errors) && json.errors.length > 0) unproven.push(`the test run reported ${json.errors.length} error(s): ${cmd}`);
    else if (read === 0) unproven.push(`no test ran: ${cmd}`);
    else if (r.status === 0 && hereNonGuard > 0) unproven.push(`exit 0 although every new test should fail: ${cmd}`);
  }
  writeGuards(slug, step, guardList); // the reviews judge each one
  if (ran === 0 && unproven.length === 0) unproven.push("no new test ran (every test that ran already existed in HEAD)");
  if (existing > 0) say(`regression checks (existing tests, not judged): ${existing}`);
  for (const t of regression) say(`WARNING regression check did not pass: ${t}`);
  if (misused.length > 0) {
    for (const t of misused) say(`REGRESSION tag outside a fix Step: ${t}`);
    appendEvent({ type: "red", slug, step, outcome: "fail", detail: `${misused.length} regression tag(s) outside a fix Step` });
    say(`\`${REGRESSION_MARKER}\` is allowed only in a fix Step (heading with "thermos fix (" or "completion fix"). Here, write the test so it fails before the code, or title it \`${GUARD_MARKER}\` if it is an absence check.`);
    return fail(`regression-tag-misused ${misused.map((t) => t.replace(/^.*\//, "")).join("; ").slice(0, 300)}`);
  }
  if (passing.length > 0) {
    for (const t of passing) say(`PASSES before the code: ${t}`);
    appendEvent({ type: "red", slug, step, outcome: "fail", detail: `${passing.length} passing` });
    say("If a passing test is a guard that is already true by design (an absence check the earlier steps already established), add `[guard]` to its title; a test of behaviour that passes before the code is a wrong test: rewrite it so it fails for the reason its row describes, never retitle it.");
    if (fixStep) say("In this fix Step, a test of behaviour an earlier Step already built is titled `[regression]`.");
    return fail(`tests-pass-before-code ${passing.map((t) => t.replace(/^.*\//, "")).join("; ").slice(0, 300)}`);
  }
  if (unproven.length > 0) {
    for (const u of unproven) say(`NOT PROVEN: ${u}`);
    appendEvent({ type: "red", slug, step, outcome: "fail", detail: `not proven: ${unproven.length}` });
    return fail(`red-not-proven ${unproven.join("; ").slice(0, 300)}`);
  }
  for (const g of guards) say(`guard (already true): ${g}`);
  if (failingNonGuard === 0) {
    say("every new test is a guard; nothing proves the change");
    appendEvent({ type: "red", slug, step, outcome: "pass", detail: `guards-only; ${guards.length} guard(s); spec=${specHash(slug) ?? "none"}` });
    return `every new test is a guard; nothing proves the change (${ran} new test(s))`;
  }
  appendEvent({ type: "red", slug, step, outcome: "pass", detail: `${ran - guards.length} failing new${guards.length > 0 ? `, ${guards.length} guard(s)` : ""}; spec=${specHash(slug) ?? "none"}` });
  return `every new test fails (${ran} new test(s)${guards.length > 0 ? `, ${guards.length} guard(s) already true` : ""}${existing > 0 ? `, ${existing} regression check(s) ignored` : ""})`;
}

// ---- gate ---------------------------------------------------------------------------------------------------------

export type GateFile = { slug: string; step: number; mech: "PASS" | "FAIL"; tier: "high" | "low"; escalate: string[]; warnings?: string[]; treeHash: string; ts: string };
export const gatePath = (slug: string, step: number): string => path.join(runDir(slug), `gate-${step}.json`);

/** A slice a design names also keeps the design's boundary rules: its design spec runs after `check:task` passed. The FAIL lines
 *  it adds to the gate's verdict (none when the slice has no design or the spec passes); the digest is printed. */
function designGate(slug: string, design: DesignRef | null): string[] {
  if (design === null) return [];
  say(`design spec of ${design.file}`);
  const d = checkDesignSpec(design.goal, fs.readFileSync(design.file, "utf8"), path.join(runDir(slug), "design-spec.log"));
  say(d.lines.join("\n").trimEnd());
  if (d.ok) return [];
  say("MECH: FAIL the design spec does not pass");
  return ["the design spec does not pass"];
}

/** What failed, by check (`RUN npm run typecheck`, `MANIFEST`, ...): the gate event's reason, so a record says why a gate
 *  failed without carrying its raw output. */
export function failedChecks(lines: string[]): string[] {
  return [...new Set(lines.filter((l) => l.startsWith("FAIL ")).map((l) => {
    const [, kind, ...rest] = l.split(" ");
    return kind === "RUN" ? `RUN ${rest.join(" ").replace(/ \(exit \d+\)$/, "")}` : kind;
  }))];
}

/** The most failing tests a gate reruns: more than this is not a flake. */
export const FLAKE_LIMIT = 3;
const PLAYWRIGHT_RUN = /^RUN (?:npm run build && )?(npx playwright .*)$/;

/**
 * A gate that failed only on browser runs, where every failing test already existed in HEAD (not the Step's own), runs each
 * failing command once more. Answers the failing tests when every rerun passes (a flake: the gate passes, the Step goes to
 * the risk review), or null when the failure stands. A rerun reads the same tree, so a regression the Step caused fails again.
 */
function rerunFlakes(slug: string, lines: string[], since: number): string[] | null {
  const failed = failedChecks(lines);
  const commands = failed.map((f) => PLAYWRIGHT_RUN.exec(f)?.[1] ?? null);
  if (failed.length === 0 || commands.some((c) => c === null)) return null;
  const dir = runDir(slug);
  const reports = (fs.existsSync(dir) ? fs.readdirSync(dir) : []).filter((f) => /^run-\d+\.playwright\.json$/.test(f)).map((f) => path.join(dir, f)).filter((f) => fs.statSync(f).mtimeMs >= since);
  const failing: { file: string; title: string }[] = [];
  for (const r of reports) {
    const json = readJson<{ suites?: PwSuite[]; errors?: unknown[] }>(r);
    if (json === null || (Array.isArray(json.errors) && json.errors.length > 0)) return null;
    walkPlaywright(json.suites, (spec, file) => {
      if ((spec.tests ?? []).some((t) => t.status === "unexpected")) failing.push({ file, title: spec.title });
    });
  }
  if (failing.length === 0) return null;
  if (failing.length > FLAKE_LIMIT) {
    say(`not rerun: ${failing.length} tests failed (a flake is at most ${FLAKE_LIMIT})`);
    return null;
  }
  const heads = new Map<string, { text: string; patterns: RegExp[] } | null>();
  const own = failing.filter((t) => isNewTest(t.file, t.title, heads));
  if (own.length > 0) {
    say(`not rerun: the Step's own test failed: ${own.map((t) => t.title).join("; ")}`);
    return null;
  }
  for (const cmd of commands as string[]) {
    say(`rerunning once (only tests that predate the Step failed): ${cmd}`);
    const report = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "factory-rerun-")), "report.json");
    const r = sh("bash", ["-c", cmd], { env: { ...process.env, VERIFY_PLAYWRIGHT_JSON: report }, timeout: RED_TIMEOUT_MS, killSignal: "SIGKILL" });
    let unexpected = 0;
    walkPlaywright(readJson<{ suites?: PwSuite[] }>(report)?.suites, (spec) => {
      unexpected += (spec.tests ?? []).filter((t) => t.status === "unexpected").length;
    });
    if (r.status !== 0 || unexpected > 0) {
      say(`the rerun failed too (exit ${r.status}, ${unexpected} failed): the failure stands`);
      return null;
    }
  }
  return failing.map((t) => `${t.file.replace(/^.*\//, "")} ${t.title}`);
}

export function cmdGate(args: string[]): string {
  const p = parseArgs(args, [], ["completion-fix"]);
  const slug = checkSlug(p.positional[0]);
  const step = checkStep(p.positional[1]);
  const design = designFor(slug); // two designs naming one slice: refused before anything runs
  // The check's own test-fixture switch skips typecheck, lint, build and the tests: a verdict made that way is no proof.
  if (process.env.CHECK_SKIP_RUN !== undefined) return refuse("check-skip-run-set");
  takeLock();

  const packet = path.join(runDir(slug), `step-${step}.md`);
  const packetState = packetFreshness(slug, packet);
  if (packetState !== "fresh") {
    say(`packet ${packet} is ${packetState}: running step:packet`);
    const r = sh("npm", ["run", "-s", "step:packet", "--", slug, String(step)]);
    if (r.status !== 0) {
      say((r.stdout + r.stderr).split("\n").slice(-10).join("\n"));
      fail("packet-failed");
    }
  }
  const before = treeHash(slug);
  const started = Date.now();
  // Only the factory-test-only switch reaches check:task, and only by this explicit line.
  const checkEnv: NodeJS.ProcessEnv = { ...process.env };
  delete checkEnv.CHECK_SKIP_RUN;
  if (process.env.FACTORY_TEST_SKIP_RUN === "1") checkEnv.CHECK_SKIP_RUN = "1";
  // A completion fix may change the Files of any Step of the slice: check:task then takes every Step's Files as the manifest.
  delete checkEnv.CHECK_SLICE_MANIFEST;
  if (p.bools.has("completion-fix")) checkEnv.CHECK_SLICE_MANIFEST = "1";
  const run = sh("npm", ["run", "-s", "check:task", "--", slug, String(step)], { timeout: 90 * 60_000, env: checkEnv });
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
  const warnings = lines.filter((l) => l.startsWith("WARN ")).map((l) => l.trim());
  if (warnings.length > 0) {
    say(`WARNINGS to judge (${warnings.length}):`);
    for (const w of warnings) say(`  ${w}`);
  }
  const mechRaw = last("MECH");
  const tier = last("TIER");
  const esc = last("ESCALATE");
  if ((mechRaw !== "PASS" && mechRaw !== "FAIL") || (tier !== "high" && tier !== "low") || esc === null) {
    return fail("gate-output-unreadable");
  }
  let mech: "PASS" | "FAIL" = mechRaw;
  let escalate = esc === "none" || esc === "" ? [] : esc.split(",").map((s) => s.trim()).filter(Boolean);
  let tierNow: "high" | "low" = tier;
  const flaky = mech === "FAIL" ? rerunFlakes(slug, lines, started) : null;
  if (flaky !== null) {
    // A flake is not the Step's failure, but it may be a race the Step made: the risk review judges it.
    mech = "PASS";
    tierNow = "high";
    escalate = [...escalate, "flaky-test"];
    for (const t of flaky) warnings.push(`WARN FLAKY ${t}: failed in the gate, passed when its command ran again`);
    say(`MECH: PASS after one rerun; flaky: ${flaky.join("; ")}`);
  }
  const extra = mech === "PASS" ? designGate(slug, design) : [];
  if (extra.length > 0) mech = "FAIL";
  // The verdict belongs to the tree it ran on: a tree that moved while the check ran proves nothing.
  const after = treeHash(slug);
  if (after !== before) {
    fs.rmSync(gatePath(slug, step), { force: true });
    appendEvent({ type: "gate", slug, step, outcome: "fail", detail: "tree-changed-during-gate" });
    return fail("tree-changed-during-gate");
  }
  const gate: GateFile = {
    slug,
    step,
    mech,
    tier: tierNow,
    escalate,
    warnings,
    treeHash: after,
    ts: new Date().toISOString(),
  };
  writeFileDeep(gatePath(slug, step), JSON.stringify(gate, null, 2) + "\n");
  const why = mech === "FAIL" ? [...failedChecks(lines), ...(extra.length > 0 ? ["DESIGN"] : [])] : [];
  const reason = [
    `tier=${tierNow} escalate=${gate.escalate.join(",") || "none"}`,
    ...(why.length > 0 ? [`failed: ${why.join(", ")}`] : []),
    ...(flaky !== null ? [`flaky: ${flaky.join("; ")}`] : []),
  ].join("; ");
  appendEvent({ type: "gate", slug, step, outcome: mech.toLowerCase(), detail: reason.slice(0, 300) });
  if (mech === "FAIL") return fail(`mech-fail tier=${tierNow}${why.length > 0 ? ` ${why.join(", ").slice(0, 200)}` : ""}`);
  return `mech pass tier=${tierNow} escalate=${gate.escalate.join(",") || "none"}`;
}

// ---- commit -------------------------------------------------------------------------------------------------------

const DOC_EDITS = ["CLAUDE.md", "Reference.md", ".claude/repo-profile.md"];

export function cmdCommit(args: string[]): string {
  const p = parseArgs(args, ["attempt"], ["no-push", "completion-fix"]);
  const slug = checkSlug(p.positional[0]);
  const step = checkStep(p.positional[1]);
  const attempt = p.flags.attempt === undefined ? 1 : Number(p.flags.attempt);
  if (!Number.isInteger(attempt) || attempt < 1) refuse("bad-attempt");
  takeLock();
  requireWorkBranch();

  const gate = readJson<GateFile>(gatePath(slug, step));
  if (gate === null || gate.mech !== "PASS") return refuse("no-passing-gate");
  const now = treeHash(slug);
  if (gate.treeHash !== now) return refuse("tree-changed-since-gate");

  if (gate.tier === "high") {
    const review = readJson<{ status?: string; treeHash?: string }>(path.join(runDir(slug), "reports", `risk-review-${step}-a${attempt}.json`));
    if (review?.status !== "PASS") return refuse("high-tier-needs-a-pass-review");
    if (review.treeHash !== now) return refuse("review-is-for-another-tree");
  }

  const info = readStep(slug, step);
  if (info === null) return refuse(`no-step-${step}-in-${specPath(slug)}`);
  const fixing = p.bools.has("completion-fix");
  // A completion fix may change the Files of any Step of the slice (the union); a file no Step lists is still refused.
  const stepInfos = fixing ? (listSteps(slug) ?? []).map((n) => readStep(slug, n)).filter((i): i is NonNullable<typeof i> => i !== null) : [info];
  const manifest = [...new Set(stepInfos.flatMap((i) => i.files.map((f) => f.path)))];
  // The same set scripts/check-task.sh accepts (its MANIFEST block): the Step's Files, the lockfile that goes with
  // package.json, the feature's spec and impact, and the three standing docs the orchestrator may update. Plus what
  // the conveyor adds: the e2e files the Step names and the slug's bookkeeping.
  const allowed = [...manifest, ...stepInfos.flatMap((i) => i.named), ...bookkeeping(slug), `docs/features/${slug}/spec.md`, `docs/features/${slug}/impact.md`, ...DOC_EDITS];
  if (manifest.includes("package.json")) allowed.push("package-lock.json");
  const changed = [...new Set(changedPaths())];
  const outside = changed.filter((c) => !inManifest(c, allowed));
  if (outside.length > 0) return refuse(`path-outside-the-step ${outside.slice(0, 5).join(", ")}`);
  if (changed.length === 0) return refuse("nothing-to-commit");

  // Nothing may ride along (the commit routine refuses other staged paths). log.md is not written here: `close` renders it
  // (and `log` on demand); a log.md that is dirty anyway is one of `changed`.
  const events = eventsPath(slug);
  const paths = [...changed];
  if (fs.existsSync(events) && !paths.includes(events)) paths.push(events);
  const subject = (fixing ? `fix(${slug}): step ${step} completion fix` : `feat(${slug}): step ${step} ${info.title}`).slice(0, 100);
  // --only inside the routine: exactly these paths, whatever else the index holds.
  const made = commitPaths({ slug, paths, subject, stage: fixing ? "completion-fix" : "task", extra: [`Factory-Step: ${slug}/${step}`, `Factory-Attempt: ${attempt}`] });
  if (!made.ok) {
    if (made.reason === "staged-outside") return refuse(`staged-outside-the-step ${made.detail.join(", ")}`);
    appendEvent({ type: "fault", slug, step, attempt, outcome: made.reason, detail: (made.detail[0] ?? "").slice(0, 200) });
    return fail(`${made.reason} ${made.detail[0] ?? ""}`);
  }
  const sha = made.sha;
  // The event is written once the commit exists, so a failed commit leaves no commit event. It stays in the work
  // tree and travels with the next commit (events.jsonl is always a path a commit may carry).
  appendEvent({ type: "commit", slug, step, station: null, attempt, outcome: "committed", detail: `${sha} ${changed.length} path(s)` });

  if (p.bools.has("no-push")) {
    warn("--no-push: not pushed");
    return `committed ${sha} (not pushed)`;
  }
  if (!pushHead()) fail(`push-failed (committed ${sha})`);
  return `committed ${sha} and pushed`;
}

// ---- close --------------------------------------------------------------------------------------------------------

/** Renders log.md, then commits the slug's `events.jsonl` and `log.md` (whichever is dirty) and nothing else, with
 *  `--only` and literal pathspecs. Returns the short sha, or null when both are clean and `allowEmpty` is not set (with
 *  it the commit is made empty: the `mark implementation complete` commit must exist whatever the files hold). Refused
 *  when anything else is staged. Never pushes. */
export function commitBookkeeping(slug: string, o: { subject: string; stage: string; allowEmpty: boolean }): string | null {
  const events = eventsPath(slug).split(path.sep).join("/");
  const log = logPath(slug).split(path.sep).join("/");
  writeLog(slug);
  const dirtyPaths = changedPaths();
  const mine = [events, log].filter((f) => dirtyPaths.includes(f));
  if (mine.length === 0 && !o.allowEmpty) return null;
  const r = commitPaths({ slug, paths: mine, subject: o.subject, stage: o.stage, allowEmpty: o.allowEmpty });
  if (r.ok) return r.sha;
  if (r.reason === "staged-outside") return refuse(`staged-outside-the-step ${r.detail.join(", ")}`);
  return fail(`${r.reason} ${r.detail[0] ?? ""}`);
}

/** The last commit event is written after the last commit, so events.jsonl is left dirty. `close` commits that file
 *  alone as a bookkeeping commit. Chosen over folding it into the commit command because the commit event can only
 *  be written once a commit exists, so no commit can carry its own event. (`complete --finish` makes the same commit
 *  as the feature's `mark implementation complete` commit instead.) */
export function cmdClose(args: string[]): string {
  const p = parseArgs(args, [], ["no-push"]);
  const slug = checkSlug(p.positional[0]);
  takeLock();
  requireWorkBranch();
  // A run that reaches `close` is no longer stopped; the stop events stay in events.jsonl.
  fs.rmSync(path.join(runDir(slug), "stop.md"), { force: true });

  const sha = commitBookkeeping(slug, { subject: `chore(${slug}): factory events`, stage: "close", allowEmpty: false });
  if (sha === null) return "events.jsonl is clean: nothing to close";
  if (p.bools.has("no-push")) {
    warn("--no-push: not pushed");
    return `committed ${sha} (not pushed)`;
  }
  if (!pushHead()) fail(`push-failed (committed ${sha})`);
  return `committed ${sha} and pushed`;
}
