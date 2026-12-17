import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { expect } from "@playwright/test";
import { validate, type Schema } from "../../scripts/factory/schema";

// Shared by e2e/factory-conveyor.spec.ts, factory-step.spec.ts and factory-stop.spec.ts (the conveyor CLI, scripts/factory/):
// node only, no browser, no Next server. Every test builds a throwaway git
// repository under os.tmpdir() with a minimal spec, a stub `claude` (FACTORY_CLAUDE_BIN) that prints canned JSON, a
// stub `npx` that fakes Playwright's JSON report, and stub step:packet / check:task scripts.

export const ROOT = process.cwd();
const TSX = path.join(ROOT, "node_modules", "tsx", "dist", "cli.mjs");
const CLI = path.join(ROOT, "scripts", "factory", "cli.ts");
export const EVENT_SCHEMA = JSON.parse(fs.readFileSync(path.join(ROOT, "scripts", "factory", "schemas", "event.json"), "utf8")) as Schema;

export const SPEC = `# Demo feature

## 2. Design

### 2.1 Approach

Do the thing.

## 8. Implementation plan

## Phase A — One

**Delivers:** E2E-01

### Step 1 — Add the thing

- **Satisfies:** TS-01
- **Files:**
  - add \`src/a.ts\`
  - add \`e2e/demo.spec.ts\`
- **Change:**
  - \`src/a.ts\` does it.
- **Risk:** low — small.
- **Verify:**
  - \`npx playwright test e2e/demo.spec.ts\` → 0 failed

### Step 2 — Change the other thing

- **Satisfies:** TS-02
- **Files:**
  - change \`src/b.ts\`
  - add \`e2e/demo2.spec.ts\`
- **Risk:** high — auth.
- **Verify:**
  - \`npx playwright test e2e/demo2.spec.ts\` → 0 failed
`;

const CLAUDE_STUB = `#!/usr/bin/env node
const fs = require("fs"), path = require("path");
const dir = process.env.STUB_DIR, mode = process.env.STUB_MODE || "ok";
const cf = path.join(dir, "count");
const n = (fs.existsSync(cf) ? Number(fs.readFileSync(cf, "utf8")) : 0) + 1;
fs.writeFileSync(cf, String(n));
const argv = process.argv.slice(2);
fs.appendFileSync(path.join(dir, "calls.jsonl"), JSON.stringify(argv) + "\\n");
const schema = JSON.parse(argv[argv.indexOf("--json-schema") + 1]);
const model = argv[argv.indexOf("--model") + 1] === "haiku" ? "claude-haiku-4-5" : "claude-sonnet-5-5";
const out = {};
for (const k of schema.required) {
  const p = schema.properties[k];
  out[k] = p.enum ? p.enum[0] : p.type === "array" ? [] : "STUB-SUMMARY-TEXT-77";
}
if (mode === "invalid") delete out.summary;
// STUB_PLAN: a JSON list of {station, attempt?, status?, report?: {extra answer fields}, write?: {path: text}} rules; the first match is applied.
const prompt = argv[argv.indexOf("-p") + 1] || "";
const station = (/Factory station: ([a-z-]+)\\./.exec(prompt) || [])[1];
const attempt = Number((/Attempt: (\\d+)\\./.exec(prompt) || [])[1] || 1);
const rule = JSON.parse(process.env.STUB_PLAN || "[]").find((r) => r.station === station && (r.attempt === undefined || r.attempt === attempt));
// A review that was given the conveyor's input brief lists it and every part it names (PART: lines) in \`read\`, unless STUB_NOREAD is set
// (nothing listed) or STUB_SKIPPART is set (the last part left out); a rule's report may set \`read\` itself.
const briefPath = (/^Brief: (.*)$/m.exec(prompt) || [])[1];
if ((station === "risk-review" || station === "feature-review") && briefPath && !process.env.STUB_NOREAD) {
  let parts = [];
  try { parts = [...fs.readFileSync(briefPath, "utf8").matchAll(/^PART: (.+)$/gm)].map((m) => m[1].trim()); } catch {}
  if (process.env.STUB_SKIPPART) parts = parts.slice(0, -1);
  out.read = [briefPath, ...parts];
}
// A design review lists the brief and every path the brief names (lines like "Intent: <path>", "Story: <path>") in read, unless STUB_NOREAD is set.
if (station === "design-review" && briefPath && !process.env.STUB_NOREAD) {
  let named = [];
  try { named = [...fs.readFileSync(briefPath, "utf8").matchAll(/^[A-Za-z]+: (\\S+\\.[a-z]+)$/gm)].map((m) => m[1]); } catch {}
  out.read = [briefPath, ...named];
}
// An after-action review lists the brief and every record it names ("Record: <path>") in read, unless STUB_NOREAD is set.
if (station === "review-run" && briefPath && !process.env.STUB_NOREAD) {
  let named = [];
  try { named = [...fs.readFileSync(briefPath, "utf8").matchAll(/^Record: (.+)$/gm)].map((m) => m[1].trim()); } catch {}
  out.read = [briefPath, ...named];
}
// A review whose index lists guard tests (GUARD: lines) answers \`absence\` for each; STUB_GUARDS=vacuous answers \`vacuous\` instead and
// STUB_GUARDS=none leaves \`guards\` out; a rule's report may set \`guards\` itself.
if ((station === "risk-review" || station === "feature-review") && briefPath && process.env.STUB_GUARDS !== "none") {
  let titles = [];
  try { titles = [...fs.readFileSync(briefPath, "utf8").matchAll(/^GUARD: (.+)$/gm)].map((m) => m[1].trim()); } catch {}
  if (titles.length > 0) out.guards = titles.map((title) => ({ title, verdict: process.env.STUB_GUARDS === "vacuous" ? "vacuous" : "absence", why: "STUB-WHY-" + title.length }));
}
if (rule) {
  if (rule.status) out.status = rule.status;
  if (rule.report) Object.assign(out, rule.report);
  for (const [file, text] of Object.entries(rule.write || {})) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); }
  // A rule may also delete files (\`remove\`: a list of paths) and rename them (\`rename\`: {from: to}), the way a stray worker might.
  for (const file of rule.remove || []) fs.rmSync(file, { force: true });
  for (const [from, to] of Object.entries(rule.rename || {})) fs.renameSync(from, to);
}
const result = (extra) => ({ type: "result", subtype: "success", is_error: false, duration_ms: 1234, session_id: "sess-" + n,
  usage: { input_tokens: 11, output_tokens: 22, cache_read_input_tokens: 33, cache_creation_input_tokens: 44 },
  total_cost_usd: 0.5, modelUsage: { [model]: { inputTokens: 11, costUSD: 0.5 } }, ...extra });
const print = (o) => process.stdout.write(JSON.stringify(o));
if (mode === "slow") setTimeout(() => print(result({ structured_output: out })), 8000);
else if (mode === "exit1") process.exit(1);
else if (mode === "error" || (mode === "faultonce" && n === 1)) print(result({ is_error: true, subtype: "error_max_turns" }));
else if (mode === "nostructured") print(result({ result: "prose" }));
else print(result({ structured_output: out }));
`;

const NPX_STUB = `#!/usr/bin/env node
// Fakes \`npx playwright test <files> [--grep <re>]\`: a test titled "[passes]" passes, any other fails. A title in backticks has
// its \${...} parts read as "alpha". In a file with mode: "serial", every test after the first failure is skipped.
const fs = require("fs");
const args = process.argv.slice(2);
const gi = args.indexOf("--grep");
const grep = gi >= 0 ? new RegExp(args[gi + 1]) : null;
const files = args.filter((a) => a.endsWith(".ts"));
const mode = process.env.NPX_MODE || "";
if (mode === "noreport") process.exit(1);
if (mode === "hang") setTimeout(() => {}, 20000);
else {
const suites = []; let bad = 0;
for (const file of files) {
  const specs = [];
  const src = fs.readFileSync(file, "utf8");
  const serial = src.includes('mode: "serial"');
  let failed = false;
  src.split("\\n").forEach((l, i) => {
    const m = /test\\((["\`])(.+?)\\1/.exec(l);
    if (!m) return;
    const title = m[2].replace(/\\$\\{[^}]*\\}/g, "alpha");
    if (grep && !grep.test(title)) return;
    const ok = title.includes("[passes]");
    const status = mode === "skipped" || (serial && failed) ? "skipped" : ok ? "expected" : "unexpected";
    if (status === "unexpected") { bad++; failed = true; }
    specs.push({ title, line: i + 1, tests: [{ status }] });
  });
  suites.push({ file, specs });
}
if (process.env.VERIFY_PLAYWRIGHT_JSON) fs.writeFileSync(process.env.VERIFY_PLAYWRIGHT_JSON, JSON.stringify({ suites, errors: mode === "errors" ? [{ message: "boom" }] : [] }));
process.exit(bad > 0 ? 1 : 0);
}
`;

const PACKET_STUB = `const fs = require("fs");
const [slug, step] = process.argv.slice(2);
fs.mkdirSync(".run-logs/" + slug, { recursive: true });
fs.writeFileSync(".run-logs/" + slug + "/step-" + step + ".md", "PACKET-FILE-TEXT-31\\n");
console.log("PACKET: .run-logs/" + slug + "/step-" + step + ".md (1 lines, E2E rows: 0)");
`;

const CHECK_STUB = `let mech = process.env.FIX_MECH || "PASS";
if (process.env.FIX_NEED_FIXED && !require("fs").readFileSync("src/a.ts", "utf8").includes("fixed")) mech = "FAIL";
if (process.env.FIX_TOUCH) require("fs").appendFileSync(process.env.FIX_TOUCH, "// touched while the check ran\\n");
console.log("PASS RUN fixture");
const warns = (process.env.FIX_WARN || "").split("|").filter(Boolean);
for (const w of warns) console.log("WARN " + w);
if (warns.length) console.log("WARNINGS " + warns.length + ": clear or answer each in the log");
console.log("MECH: " + mech);
console.log("TIER: " + (process.env.FIX_TIER || "low"));
console.log("ESCALATE: " + (process.env.FIX_ESCALATE || "none"));
process.exit(mech === "PASS" ? 0 : 1);
`;

// Fakes `npm run -s verify`: the Nth call exits with the Nth number of VERIFY_PLAN (a JSON list; 0 when the list ends).
const VERIFY_STUB = `const fs = require("fs"), path = require("path");
const dir = process.env.STUB_DIR;
// \`step\` builds through verify before the test author: that call is recorded apart, never counted in VERIFY_PLAN, and makes .next.
if (process.argv[process.argv.length - 1] === "npm run build") {
  fs.appendFileSync(path.join(dir, "build.jsonl"), JSON.stringify(process.argv.slice(2)) + "\\n");
  if (process.env.BUILD_FAILS) { console.log("BUILD-DIGEST-LINE"); process.exit(1); }
  fs.mkdirSync(".next", { recursive: true });
  fs.writeFileSync(".next/BUILD_ID", "x");
  process.exit(0);
}
const cf = path.join(dir, "verify-count");
const n = (fs.existsSync(cf) ? Number(fs.readFileSync(cf, "utf8")) : 0) + 1;
fs.writeFileSync(cf, String(n));
fs.appendFileSync(path.join(dir, "verify.jsonl"), JSON.stringify(process.argv.slice(2)) + "\\n");
const code = JSON.parse(process.env.VERIFY_PLAN || "[]")[n - 1] || 0;
// Like Playwright's JSON reporter: every test of the spec files in the command, passed for a passing run, failed otherwise; [runtime-skip] titles and skipped tests as skipped.
if (process.env.VERIFY_PLAYWRIGHT_JSON && !process.env.VERIFY_NO_REPORT) {
  const suites = [];
  for (const file of new Set(process.argv.slice(2).join(" ").match(/e2e\\/\\S+\\.spec\\.ts/g) || [])) {
    if (!fs.existsSync(file)) continue;
    const specs = [];
    fs.readFileSync(file, "utf8").split("\\n").forEach((l, i) => {
      const t = /test(?:\\.\\w+)?\\("([^"]+)"/.exec(l);
      if (t) specs.push({ title: t[1], line: i + 1, tests: [{ status: t[1].includes("[runtime-skip]") || /test\\.(skip|fixme)/.test(l) ? "skipped" : code === 0 ? "expected" : "unexpected" }] });
    });
    suites.push({ file, specs });
  }
  fs.writeFileSync(process.env.VERIFY_PLAYWRIGHT_JSON, JSON.stringify({ suites, errors: [] }));
}
console.log("VERIFY-DIGEST-LINE-5");
console.log("EXIT " + code);
console.log("[playwright] " + (code === 0 ? "3 passed" : "1 failed"));
process.exit(code);
`;

const GH_STUB = `#!/usr/bin/env node
// Fakes \`gh api\`: records argv; a GET of the pulls list answers the open pull requests; a POST opens one.
const fs = require("fs"), path = require("path");
const dir = process.env.STUB_DIR;
const argv = process.argv.slice(2);
fs.appendFileSync(path.join(dir, "gh.jsonl"), JSON.stringify(argv) + "\\n");
const open = path.join(dir, "gh-open.json");
const field = (name) => { for (let i = 0; i < argv.length; i++) if (argv[i].startsWith(name + "=")) return argv[i].slice(name.length + 1); return null; };
const method = argv.includes("--method") ? argv[argv.indexOf("--method") + 1] : "GET";
if (process.env.GH_FAIL) { process.stderr.write("gh: boom\\n"); process.exit(1); }
if (method === "GET") process.stdout.write(fs.existsSync(open) ? fs.readFileSync(open, "utf8") : "[]");
else if (method === "POST") {
  fs.writeFileSync(open, JSON.stringify([{ number: 7, body: field("body") }]));
  process.stdout.write(JSON.stringify({ number: 7, html_url: "https://example.test/pull/7" }));
} else process.stdout.write(JSON.stringify({ number: 7 }));
`;

export type Fixture = { dir: string; stubDir: string; env: Record<string, string> };

export function write(dir: string, rel: string, text: string, mode?: number): void {
  const file = path.join(dir, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  if (mode !== undefined) fs.chmodSync(file, mode);
}
export function git(dir: string, ...args: string[]): string {
  const r = spawnSync("git", args, { cwd: dir, encoding: "utf8" });
  expect(r.status, `git ${args.join(" ")}: ${r.stderr}`).toBe(0);
  return r.stdout;
}

export const REPO_SETTINGS = {
  commands: { build: "npm run build", featureTest: "npx playwright test e2e/{slug}.spec.ts", singleTest: "npx playwright test" },
  testDir: "e2e",
  testFileTemplate: "{slug}.spec.ts",
  protectedBranches: ["develop", "main", "master"],
  prBase: "develop",
  docFiles: ["CLAUDE.md", "Reference.md", ".claude/repo-profile.md"],
};
/** Writes factory.config.json (the repo values, with shallow overrides) into dir; the caller stages it. */
export function writeFactoryConfig(dir: string, overrides: Record<string, unknown> = {}): void {
  write(dir, "factory.config.json", JSON.stringify({ ...REPO_SETTINGS, ...overrides }, null, 2) + "\n");
}

export function makeRepo(branch = "work"): Fixture {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "factory-conveyor-"));
  const dir = path.join(base, "repo");
  const stubDir = path.join(base, "stub");
  fs.mkdirSync(dir);
  fs.mkdirSync(stubDir);
  git(dir, "init", "-q", "-b", branch);
  git(dir, "config", "user.email", "factory@example.test");
  git(dir, "config", "user.name", "Factory Test");
  write(dir, ".gitignore", ".run-logs/\nignored.log\n.next/\n");
  write(dir, "package.json", JSON.stringify({ name: "fixture", private: true, scripts: { "step:packet": "node tools/packet.js", "check:task": "node tools/check.js", build: "node tools/build.js", verify: "node tools/verify.js" } }));
  write(dir, "tools/build.js", 'require("fs").mkdirSync(".next", { recursive: true }); require("fs").writeFileSync(".next/BUILD_ID", "x");\n');
  write(dir, "tools/packet.js", PACKET_STUB);
  write(dir, "tools/check.js", CHECK_STUB);
  write(dir, "tools/verify.js", VERIFY_STUB);
  write(dir, "docs/features/demo/spec.md", SPEC);
  for (const [agent, model] of [["pipeline-implementer", "sonnet"], ["pipeline-test-author", "sonnet"], ["pipeline-risk-reviewer", "sonnet"], ["pipeline-spec-writer", "sonnet"], ["pipeline-feature-reviewer", "sonnet"], ["code-search", "haiku"]]) {
    write(dir, `.claude/agents/${agent}.md`, `---\nname: ${agent}\ndescription: stub\nmodel: ${model}\n---\n\nbody\n`);
  }
  write(dir, "src/b.ts", "export const b = 1;\n");
  write(dir, "README.md", "fixture\n");
  writeFactoryConfig(dir);
  git(dir, "add", ".gitignore", "package.json", "tools", "docs", ".claude", "src", "README.md", "factory.config.json");
  git(dir, "commit", "-q", "-m", "fixture");
  const bin = path.join(base, "bin");
  write(base, "bin/npx", NPX_STUB, 0o755);
  write(base, "stub/claude", CLAUDE_STUB, 0o755);
  return {
    dir,
    stubDir,
    env: { PATH: `${bin}${path.delimiter}${process.env.PATH ?? ""}`, FACTORY_CLAUDE_BIN: path.join(stubDir, "claude"), STUB_DIR: stubDir, FACTORY_RUN: "" },
  };
}

export type Out = { status: number | null; text: string; machine: string };
export function factory(f: Fixture, args: string[], env: Record<string, string> = {}): Out {
  const full: Record<string, string | undefined> = { ...process.env, ...f.env, ...env };
  if (full.FACTORY_RUN === "") delete full.FACTORY_RUN;
  if (full.FORCE_COLOR !== undefined) delete full.NO_COLOR; // node warns on both, and the warning lands in the output a test reads
  const r = spawnSync(process.execPath, [TSX, CLI, ...args], { cwd: f.dir, env: full as NodeJS.ProcessEnv, encoding: "utf8", timeout: 60_000 });
  const text = (r.stdout ?? "") + (r.stderr ?? "");
  const machine = text.split("\n").filter((l) => l.startsWith("FACTORY: ")).pop() ?? "";
  return { status: r.status, text, machine };
}

export const calls = (f: Fixture): string[][] => {
  const file = path.join(f.stubDir, "calls.jsonl");
  return fs.existsSync(file) ? fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as string[]) : [];
};
export const events = (f: Fixture): Record<string, unknown>[] => {
  const file = path.join(f.dir, "docs/features/demo/events.jsonl");
  return fs.existsSync(file) ? fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as Record<string, unknown>) : [];
};
export const expectValidEvents = (f: Fixture): void => {
  for (const e of events(f)) expect(validate(e, EVENT_SCHEMA), JSON.stringify(e)).toEqual([]);
};

/** A change that belongs to Step 1 and a passing gate. */
export function stepOneChange(f: Fixture): void {
  write(f.dir, "src/a.ts", "export const a = 1;\n");
  write(f.dir, "e2e/demo.spec.ts", 'test("E2E-01: a", () => {});\n');
}

export const TESTS_RED = { station: "tests", write: { "e2e/demo.spec.ts": 'test("E2E-01: a", () => {});\n' } };
export const TESTS_GREEN = { station: "tests", write: { "e2e/demo.spec.ts": 'test("E2E-01: [passes] a", () => {});\n' } };
export const IMPLEMENT = { station: "implement", write: { "src/a.ts": "export const a = 1;\n" } };
export const plan = (...rules: Record<string, unknown>[]): Record<string, string> => ({ STUB_PLAN: JSON.stringify(rules) });
export const stations = (f: Fixture): string[] => calls(f).map((a) => /Factory station: ([a-z-]+)\./.exec(a[1])?.[1] ?? "?");
export const subjects = (f: Fixture): string[] => git(f.dir, "log", "--format=%s").split("\n").filter(Boolean);

/** A fixture whose `origin` is a bare repository at <base>/acme/demo.git, and a gh stub. */
export function withOrigin(branch = "work"): Fixture & { bare: string } {
  const f = makeRepo(branch);
  const base = path.dirname(f.dir);
  const bare = path.join(base, "acme", "demo.git");
  fs.mkdirSync(bare, { recursive: true });
  const r = spawnSync("git", ["init", "-q", "--bare", bare], { encoding: "utf8" });
  expect(r.status, r.stderr).toBe(0);
  git(f.dir, "remote", "add", "origin", bare);
  write(base, "stub/gh", GH_STUB, 0o755);
  f.env.FACTORY_GH_BIN = path.join(f.stubDir, "gh");
  return Object.assign(f, { bare });
}
export const remoteHead = (f: { bare: string }, branch = "work"): string => spawnSync("git", ["--git-dir", f.bare, "rev-parse", "--verify", "-q", `refs/heads/${branch}`], { encoding: "utf8" }).stdout.trim();
export const ghCalls = (f: Fixture): string[][] => {
  const file = path.join(f.stubDir, "gh.jsonl");
  return fs.existsSync(file) ? fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as string[]) : [];
};

export const FAILING = { ...plan(TESTS_RED, IMPLEMENT), FIX_MECH: "FAIL" };

/** A review input brief as written: the index, each part file named by its `PART:` lines (in order), and all their text joined. */
export function briefParts(f: Fixture, indexRel: string): { index: string; parts: { path: string; text: string; bytes: number }[]; all: string } {
  const index = fs.readFileSync(path.join(f.dir, indexRel), "utf8");
  const parts = [...index.matchAll(/^PART: (.+)$/gm)].map((m) => {
    const buf = fs.readFileSync(path.join(f.dir, m[1]!.trim()));
    return { path: m[1]!.trim(), text: buf.toString("utf8"), bytes: buf.length };
  });
  return { index, parts, all: [index, ...parts.map((x) => x.text)].join("\n") };
}
