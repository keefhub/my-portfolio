// Shared pieces of the conveyor CLI: outcome type, git helpers, the lock, the run id and the event log.

import { spawnSync, type SpawnSyncOptionsWithStringEncoding } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { validate, type Schema } from "./schema";

export type Verdict = "OK" | "REFUSED" | "FAIL" | "BLOCKED";

/** Thrown to end a command with a verdict other than OK. */
export class Finish extends Error {
  constructor(
    public verdict: Verdict,
    public reason: string,
  ) {
    super(reason);
  }
}
export const refuse = (reason: string): never => {
  throw new Finish("REFUSED", reason);
};
export const fail = (reason: string): never => {
  throw new Finish("FAIL", reason);
};
/** A worker reported BLOCKED: the spec needs a decision. Nothing failed and no stop is written. */
export const blocked = (reason: string): never => {
  throw new Finish("BLOCKED", reason);
};

// Everything the commands print is also kept (the last 2000 lines), so `step` can hand a failing command's output to
// a worker as a brief and `stop --pr` can put `brief` into a pull request body.
const printed: string[] = [];
let printedTotal = 0;
export const say = (line: string): void => {
  console.log(line);
  const parts = line.split("\n");
  printed.push(...parts);
  printedTotal += parts.length;
  if (printed.length > 2000) printed.splice(0, printed.length - 2000);
};
export const warn = (line: string): void => say(`WARN ${line}`);
/** Runs `fn` and returns what it printed, however it ended (the Finish it threw is returned too). */
export function capture<T>(fn: () => T): { lines: string[]; result: T | null; finish: Finish | null } {
  const start = printedTotal;
  let result: T | null = null;
  let finish: Finish | null = null;
  try {
    result = fn();
  } catch (e) {
    if (e instanceof Finish) finish = e;
    else throw e;
  }
  const n = Math.min(printedTotal - start, printed.length);
  return { lines: n === 0 ? [] : printed.slice(-n), result, finish };
}

export const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export function checkSlug(slug: string | undefined): string {
  if (slug === undefined || !SLUG.test(slug)) return refuse("bad-slug");
  return slug;
}
export function checkStep(step: string | undefined): number {
  if (step === undefined || !/^[1-9][0-9]*$/.test(step)) return refuse("bad-step");
  return Number(step);
}

// ---- arguments ----------------------------------------------------------------------------------------------------

export type Parsed = { positional: string[]; flags: Record<string, string>; bools: Set<string> };

/** `--name value` / `--name=value` for the names in `valued`; `--name` alone for the names in `boolean`. */
export function parseArgs(args: string[], valued: string[], boolean: string[] = []): Parsed {
  const out: Parsed = { positional: [], flags: {}, bools: new Set() };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (!a.startsWith("--")) {
      out.positional.push(a);
      continue;
    }
    const eq = a.indexOf("=");
    const name = a.slice(2, eq === -1 ? undefined : eq);
    const inline = eq === -1 ? undefined : a.slice(eq + 1);
    if (boolean.includes(name)) out.bools.add(name);
    else if (valued.includes(name)) {
      const value = inline ?? args[++i];
      if (value === undefined) refuse(`missing-value-for-${name}`);
      out.flags[name] = value;
    } else refuse(`unknown-flag-${name}`);
  }
  return out;
}

// ---- git and files ------------------------------------------------------------------------------------------------

export function sh(cmd: string, args: string[], opts: Partial<SpawnSyncOptionsWithStringEncoding> = {}) {
  return spawnSync(cmd, args, { encoding: "utf8", maxBuffer: 256 * 1024 * 1024, ...opts });
}

export function git(args: string[]): { status: number; out: string; err: string } {
  const r = sh("git", args);
  return { status: r.status ?? 1, out: r.stdout ?? "", err: r.stderr ?? "" };
}

export function repoRoot(): string {
  const r = git(["rev-parse", "--show-toplevel"]);
  if (r.status !== 0) return refuse("not-a-git-repo");
  return r.out.trim();
}

export const runDir = (slug: string): string => path.join(".run-logs", slug);

const PROTECTED_BRANCHES = ["develop", "main", "master"];
/** The branch a run may write to: REFUSED `detached-head` or `protected-branch-<name>` otherwise. */
export function requireWorkBranch(): string {
  const head = git(["symbolic-ref", "--short", "-q", "HEAD"]);
  const branch = head.out.trim();
  if (head.status !== 0 || branch === "") return refuse("detached-head");
  if (PROTECTED_BRANCHES.includes(branch)) return refuse(`protected-branch-${branch}`);
  return branch;
}
/** A goal is a slug that has `docs/requirements/<slug>-intent.md` and no feature directory. Only the `stop` command asks this
 *  (a stop does not know which kind of slug it is given); everything else knows from the station or command it is. */
export const isGoal = (slug: string): boolean => fs.existsSync(path.join("docs", "requirements", `${slug}-intent.md`)) && !fs.existsSync(path.join("docs", "features", slug));
/** A feature's events live beside its spec; a goal's (the design stage's) in `docs/requirements/<goal>-events.jsonl`. The caller says which. */
export const eventsPath = (slug: string, goal = false): string => (goal ? path.join("docs", "requirements", `${slug}-events.jsonl`) : path.join("docs", "features", slug, "events.jsonl"));
/** The paths a commit may always carry, besides the Step's own files. */
export const bookkeeping = (slug: string): string[] => ["events.jsonl", "log.md"].map((f) => path.posix.join("docs/features", slug, f));

/** The Steps of `slug` that have a `Factory-Step: <slug>/<N>` trailer in the branch history. */
export function committedSteps(slug: string): Set<number> {
  const log = git(["log", "--format=%(trailers:key=Factory-Step,valueonly,separator=%x2C)"]).out;
  const done = new Set<number>();
  for (const v of log.split(/[\n,]/)) {
    const m = new RegExp(`^${slug}/(\\d+)$`).exec(v.trim());
    if (m) done.add(Number(m[1]));
  }
  return done;
}

/** The highest attempt number any worker report of this Step carries (0 when there is none). */
export function lastAttempt(slug: string, step: number): number {
  const dir = path.join(runDir(slug), "reports");
  const names = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
  let max = 0;
  for (const f of names) {
    const m = new RegExp(`^(?:tests|implement|fix|risk-review)-${step}-a(\\d+)\\.json$`).exec(f);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return max;
}

export function readJson<T>(file: string): T | null {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as T;
  } catch {
    return null;
  }
}

export function writeFileDeep(file: string, text: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

/** Scratch the conveyor never counts: git-ignored run logs, and AGENTS.md (the next dev server rewrites it). */
export const IGNORED = (p: string): boolean => p.startsWith(".run-logs/") || p === "AGENTS.md";

/** Run git with literal pathspecs, so a file name is never read as a glob or as `:(magic)`. */
export function gitLiteral(args: string[]): { status: number; out: string; err: string } {
  const r = sh("git", args, { env: { ...process.env, GIT_LITERAL_PATHSPECS: "1" } });
  return { status: r.status ?? 1, out: r.stdout ?? "", err: r.stderr ?? "" };
}

export type StatusEntry = { xy: string; path: string; orig?: string };

/** `git status --porcelain -z -uall` as entries (untracked files one by one). A rename or copy carries its old path in
 *  `orig`. Run-log scratch and AGENTS.md are left out. */
export function statusEntries(): StatusEntry[] {
  const r = sh("git", ["status", "--porcelain", "-z", "-uall"]);
  const recs = (r.stdout ?? "").split("\0");
  const out: StatusEntry[] = [];
  for (let i = 0; i < recs.length; i++) {
    const rec = recs[i];
    if (rec.length < 4) continue;
    const xy = rec.slice(0, 2);
    const p = rec.slice(3);
    const orig = xy[0] === "R" || xy[0] === "C" ? recs[++i] || undefined : undefined;
    if (IGNORED(p)) continue;
    out.push({ xy, path: p, ...(orig === undefined ? {} : { orig }) });
  }
  return out;
}

/** Changed paths against HEAD (tracked changes and untracked, non-ignored files), the way check-task.sh sees them. */
export function changedPaths(): string[] {
  return statusEntries().flatMap((e) => (e.orig === undefined ? [e.path] : [e.orig, e.path]));
}

/** Files the conveyor itself or the toolchain rewrites between steps: dirt that is never a step's work and never the owner's. */
export const isNoise = (slug: string, p: string): boolean => IGNORED(p) || p === "next-env.d.ts" || bookkeeping(slug).includes(p);

/** A brief is a file the next worker reads (`.run-logs/<slug>/briefs/<name>.md`). Only the tail of a long output goes in. */
export function writeBrief(slug: string, name: string, title: string, lines: string[]): string {
  const file = path.join(runDir(slug), "briefs", `${name}.md`);
  const tail = lines.slice(-150).join("\n").slice(-20_000);
  writeFileDeep(file, `# ${title}\n\n\`\`\`\n${tail}\n\`\`\`\n`);
  return file;
}

/** The highest attempt of a feature-level (or, with `level: "goal"`, goal-level) station's report (`<station>-<level>-a<N>.json`; 0 when there is none). */
export function lastFeatureAttempt(slug: string, station: string, level: "feature" | "goal" = "feature"): number {
  const dir = path.join(runDir(slug), "reports");
  const names = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
  let max = 0;
  for (const f of names) {
    const m = new RegExp(`^${station}-${level}-a(\\d+)\\.json$`).exec(f);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return max;
}

/** Hash of `git diff HEAD` and every untracked, non-ignored file. The slug's bookkeeping files are left out: the
 *  conveyor itself appends to them after the gate has run. */
export function treeHash(slug: string): string {
  const skip = new Set(bookkeeping(slug));
  const h = crypto.createHash("sha256");
  const exclude = [...skip].map((p) => `:(exclude)${p}`);
  const diff = sh("git", ["diff", "HEAD", "--binary", "--no-color", "--no-ext-diff", "--", ".", ":(exclude).run-logs", ":(exclude)AGENTS.md", ...exclude]);
  h.update(diff.stdout ?? "");
  const untracked = (sh("git", ["ls-files", "--others", "--exclude-standard", "-z"]).stdout ?? "")
    .split("\0")
    .filter((p) => p !== "" && !IGNORED(p) && !skip.has(p))
    .sort();
  for (const p of untracked) {
    h.update(`\0untracked ${p}\0`);
    try {
      h.update(fs.readFileSync(p));
    } catch {
      h.update("unreadable");
    }
  }
  return h.digest("hex");
}

// ---- the lock -----------------------------------------------------------------------------------------------------

const LOCK = path.join(".run-logs", "factory.lock");

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

let releaseRegistered = false;

function release(): void {
  try {
    if (fs.readFileSync(LOCK, "utf8").trim() === String(process.pid)) fs.rmSync(LOCK, { force: true });
  } catch {
    /* already gone */
  }
}

/** One runner per worktree. A lock whose pid is dead is taken over with a warning. Throws (FAIL `lock-not-taken`)
 *  when the lock could not be taken, so a command never runs without it. The lock is released on exit, SIGINT and SIGTERM. */
export function takeLock(): void {
  fs.mkdirSync(path.dirname(LOCK), { recursive: true });
  try {
    if (fs.readFileSync(LOCK, "utf8").trim() === String(process.pid)) return; // this process already holds it (`step` chains commands)
  } catch {
    /* no lock yet */
  }
  let taken = false;
  for (let tries = 0; tries < 3 && !taken; tries++) {
    // The pid is written to a private file first and hard-linked to the lock path, so the lock never exists empty.
    const tmp = `${LOCK}.${process.pid}.tmp`;
    try {
      fs.writeFileSync(tmp, String(process.pid));
      fs.linkSync(tmp, LOCK);
      taken = true;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      let seen: string;
      try {
        seen = fs.readFileSync(LOCK, "utf8").trim();
      } catch {
        continue; // gone, or not a file: try again
      }
      const pid = Number(seen);
      // An empty or unreadable lock this young may be a runner of an older version mid-write: treat it as held.
      if (seen === "" || !Number.isInteger(pid)) {
        try {
          if (Date.now() - fs.statSync(LOCK).mtimeMs < 5000) refuse("locked-by-unreadable-lock");
        } catch (err) {
          if (err instanceof Finish) throw err;
          continue;
        }
      }
      if (Number.isInteger(pid) && pid > 0 && pid !== process.pid && alive(pid)) refuse(`locked-by-pid-${pid}`);
      warn(`stale lock (pid ${Number.isFinite(pid) ? pid : "unreadable"} is not running): taking it over`);
      try {
        // Only remove the file we judged stale: another runner may have replaced it since we read it.
        if (fs.readFileSync(LOCK, "utf8").trim() === seen) fs.rmSync(LOCK, { force: true });
      } catch {
        /* could not remove it: the next try finds out */
      }
    } finally {
      fs.rmSync(tmp, { force: true });
    }
  }
  if (!taken) fail("lock-not-taken");
  if (!releaseRegistered) {
    releaseRegistered = true;
    process.on("exit", release);
    for (const [sig, code] of [["SIGINT", 130], ["SIGTERM", 143]] as const) {
      process.on(sig, () => {
        release();
        process.exit(code);
      });
    }
  }
}

// ---- run id and events --------------------------------------------------------------------------------------------

/** A run id goes into a commit trailer and the event log, so it is a short plain token. */
const RUN_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

export function runId(slug: string): string {
  if (process.env.FACTORY_RUN) return RUN_ID.test(process.env.FACTORY_RUN) ? process.env.FACTORY_RUN : refuse("bad-factory-run");
  const file = path.join(runDir(slug), "run-id");
  try {
    const have = fs.readFileSync(file, "utf8").trim();
    if (RUN_ID.test(have)) return have;
  } catch {
    /* none yet */
  }
  const now = new Date().toISOString();
  const id = `r-${now.slice(0, 10).replace(/-/g, "")}-${now.slice(11, 16).replace(":", "")}-${crypto.randomBytes(2).toString("hex")}`;
  writeFileDeep(file, id + "\n");
  return id;
}

export type EventType = "dispatch" | "fault" | "gate" | "red" | "commit" | "stop" | "completion";
export type Tokens = { in: number; out: number; cacheRead: number; cacheWrite: number };
export type EventInput = {
  type: EventType;
  slug: string;
  outcome: string;
  step?: number | null;
  station?: string | null;
  attempt?: number | null;
  model?: string | null;
  tokens?: Tokens | null;
  durationMs?: number | null;
  session?: string | null;
  detail?: string | null;
  goal?: boolean; // a goal-level event (the design stage's): written to docs/requirements/<slug>-events.jsonl
};

const eventSchema = (): Schema => JSON.parse(fs.readFileSync(path.join(__dirname, "schemas", "event.json"), "utf8")) as Schema;

/** Validate and append one event. A malformed event is a conveyor bug: it fails loudly. */
export function appendEvent(e: EventInput): void {
  const event = {
    v: 1,
    ts: new Date().toISOString(),
    run: runId(e.slug),
    type: e.type,
    slug: e.slug,
    step: e.step ?? null,
    station: e.station ?? null,
    attempt: e.attempt ?? null,
    outcome: e.outcome,
    model: e.model ?? null,
    tokens: e.tokens ?? null,
    durationMs: e.durationMs ?? null,
    session: e.session ?? null,
    detail: e.detail ?? null,
  };
  const errors = validate(event, eventSchema());
  if (errors.length > 0) fail(`event-invalid ${errors.join("; ")}`);
  const file = eventsPath(e.slug, e.goal === true);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, JSON.stringify(event) + "\n");
}

/** Every event of the slug, in order; a torn or unreadable line is skipped. */
export function readEvents(slug: string, goal = false): Record<string, unknown>[] {
  let raw: string;
  try {
    raw = fs.readFileSync(eventsPath(slug, goal), "utf8");
  } catch {
    return [];
  }
  const out: Record<string, unknown>[] = [];
  for (const line of raw.split("\n")) {
    if (line.trim() === "") continue;
    try {
      out.push(JSON.parse(line) as Record<string, unknown>);
    } catch {
      /* a torn line is not an event */
    }
  }
  return out;
}

/** A step packet is copied out of spec.md, so it is stale once the spec is newer than it (a revision, a plan
 *  correction or a review-driven change): a reviewer handed a stale packet judges the work against a withdrawn plan. */
export function packetFreshness(slug: string, packet: string): "missing" | "older than the spec" | "fresh" {
  if (!fs.existsSync(packet)) return "missing";
  const spec = path.join("docs", "features", slug, "spec.md");
  if (fs.existsSync(spec) && fs.statSync(spec).mtimeMs > fs.statSync(packet).mtimeMs) return "older than the spec";
  return "fresh";
}

// ---- the design a slice belongs to (docs/factory/design-stage.md) ---------------------------------------------------

export const designPathOf = (goal: string): string => `docs/requirements/${goal}-design.md`;
export const designSpecPath = (goal: string): string => `e2e/${goal}-design.spec.ts`;
export type DesignRef = { file: string; goal: string };

/** The lines under a `## <heading>` of a markdown text, up to the next `## ` heading (empty when the heading is absent).
 *  Headings are read with surrounding blanks and a trailing carriage return ignored; the lines come back without the `\r`. */
export function sectionLines(text: string, heading: string): string[] {
  const out: string[] = [];
  let on = false;
  for (const raw of text.split("\n")) {
    const line = raw.replace(/\r$/, "");
    if (/^## /.test(line)) {
      on = line.slice(3).trim() === heading;
      continue;
    }
    if (on) out.push(line);
  }
  return out;
}

/** The `### <slug>` headings under `## Slices`, in order. */
export const sliceHeadings = (text: string): string[] =>
  sectionLines(text, "Slices")
    .map((l) => /^### (.+?)\s*$/.exec(l))
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => m[1]);

/** Every `docs/requirements/*-design.md` that names `slice` under `## Slices`. */
export function designsNaming(slice: string): DesignRef[] {
  const dir = path.join("docs", "requirements");
  const names = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith("-design.md")).sort() : [];
  const out: DesignRef[] = [];
  for (const f of names) {
    try {
      if (sliceHeadings(fs.readFileSync(path.join(dir, f), "utf8")).includes(slice)) out.push({ file: `docs/requirements/${f}`, goal: f.replace(/-design\.md$/, "") });
    } catch {
      /* an unreadable design names nothing */
    }
  }
  return out;
}

/** The design that names `slice`, or null; REFUSED `design-ambiguous` when two do. */
export function designFor(slice: string): DesignRef | null {
  const found = designsNaming(slice);
  if (found.length > 1) return refuse(`design-ambiguous ${found.map((d) => d.file).join(", ")}`);
  return found[0] ?? null;
}

const testsOf = (suites: unknown, out: { title: string; statuses: string[] }[] = []): { title: string; statuses: string[] }[] => {
  if (!Array.isArray(suites)) return out;
  for (const suite of suites as { specs?: { title?: string; tests?: { status?: string }[] }[]; suites?: unknown }[]) {
    for (const spec of suite.specs ?? []) out.push({ title: spec.title ?? "", statuses: (spec.tests ?? []).map((t) => t.status ?? "unknown") });
    testsOf(suite.suites, out);
  }
  return out;
};

/** Runs the goal's design spec through `verify`. The digest lines come back; the whole output is in `log`. `passed` is the
 *  numbers of the `DESIGN-B<n>:` tests the JSON report says passed (null when no report was written). */
export function runDesignSpec(goal: string, log: string): { ok: boolean; lines: string[]; passed: number[] | null } {
  const spec = designSpecPath(goal);
  if (!fs.existsSync(spec)) return { ok: false, lines: [`FAIL the design spec ${spec} does not exist`], passed: null };
  // Where `verify` writes the Playwright JSON report: next to the log (the stub verifies of the tests read the same variable).
  const json = path.resolve(`${log.replace(/\.[^./\\]+$/, "")}.playwright.json`);
  fs.rmSync(json, { force: true });
  const r = sh("npm", ["run", "-s", "verify", "--", "--log", log, `npx playwright test ${spec}`], { timeout: 30 * 60_000, killSignal: "SIGKILL", env: { ...process.env, VERIFY_PLAYWRIGHT_JSON: json } });
  const report = readJson<{ suites?: unknown }>(json);
  const passed =
    report === null
      ? null
      : testsOf(report.suites)
          .filter((t) => t.statuses.length > 0 && t.statuses.every((x) => x === "expected"))
          .map((t) => /^DESIGN-B(\d+):/.exec(t.title))
          .filter((m): m is RegExpExecArray => m !== null)
          .map((m) => Number(m[1]));
  return { ok: r.status === 0 && !r.error, lines: ((r.stdout ?? "") + (r.stderr ?? "")).split("\n").filter((l, i, a) => l !== "" || i < a.length - 1), passed };
}

// ---- one commit, one push ---------------------------------------------------------------------------------------------------

export type CommitResult = { ok: true; sha: string } | { ok: false; reason: "staged-outside" | "git-add-failed" | "git-commit-failed"; detail: string[] };

/**
 * The conveyor's one commit of given paths: nothing else may be staged, the paths are added by literal pathspec and committed
 * with `--only`, with the trailers `Factory-Run`, `Factory-Stage: <stage>` and any `extra` ones. With no path and `allowEmpty`
 * an empty commit is made. Prints `committed <sha>: <subject>`. The caller decides what each failure means.
 */
export function commitPaths(o: { slug: string; paths: string[]; subject: string; stage: string; extra?: string[]; allowEmpty?: boolean }): CommitResult {
  const staged = git(["diff", "--cached", "--name-only", "-z"]).out.split("\0").filter(Boolean);
  const stray = staged.filter((x) => !o.paths.includes(x));
  if (stray.length > 0) return { ok: false, reason: "staged-outside", detail: stray.slice(0, 5) };
  const trailers = [`Factory-Run: ${runId(o.slug)}`, `Factory-Stage: ${o.stage}`, ...(o.extra ?? [])].join("\n");
  if (o.paths.length > 0) {
    const add = gitLiteral(["add", "--", ...o.paths]);
    if (add.status !== 0) return { ok: false, reason: "git-add-failed", detail: [add.err.split("\n")[0]] };
  }
  const args = o.paths.length > 0 ? ["commit", "--only", ...(o.allowEmpty ? ["--allow-empty"] : []), "-m", o.subject, "-m", trailers, "--", ...o.paths] : ["commit", "--allow-empty", "-m", o.subject, "-m", trailers];
  const commit = gitLiteral(args);
  if (commit.status !== 0) return { ok: false, reason: "git-commit-failed", detail: [(commit.err || commit.out).split("\n")[0]] };
  const sha = git(["rev-parse", "--short", "HEAD"]).out.trim();
  say(`committed ${sha}: ${o.subject}`);
  return { ok: true, sha };
}

/** The conveyor's one push: a plain push of the branch. A failure prints git's reason; the caller names the stop. */
export function pushHead(): boolean {
  const push = git(["push", "-u", "origin", "HEAD"]);
  if (push.status !== 0) say(push.err.trim());
  return push.status === 0;
}
