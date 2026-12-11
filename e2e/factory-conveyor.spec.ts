import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { needsServer } from "../scripts/needs-server";
import { validate, type Schema } from "../scripts/factory/schema";
import { listSteps, readStep } from "../scripts/factory/spec";

// The conveyor CLI (scripts/factory/): node only, no browser, no Next server. Every test builds a throwaway git
// repository under os.tmpdir() with a minimal spec, a stub `claude` (FACTORY_CLAUDE_BIN) that prints canned JSON, a
// stub `npx` that fakes Playwright's JSON report, and stub step:packet / check:task scripts.

const ROOT = process.cwd();
const TSX = path.join(ROOT, "node_modules", "tsx", "dist", "cli.mjs");
const CLI = path.join(ROOT, "scripts", "factory", "cli.ts");
const EVENT_SCHEMA = JSON.parse(fs.readFileSync(path.join(ROOT, "scripts", "factory", "schemas", "event.json"), "utf8")) as Schema;

const SPEC = `# Demo feature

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
- **Risk:** high — auth.
- **Verify:**
  - \`npx playwright test e2e/demo.spec.ts\` → 0 failed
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
if (rule) {
  if (rule.status) out.status = rule.status;
  if (rule.report) Object.assign(out, rule.report);
  for (const [file, text] of Object.entries(rule.write || {})) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); }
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
// Fakes \`npx playwright test <files>\`: a test titled "[passes]" passes, any other fails.
const fs = require("fs");
const files = process.argv.slice(2).filter((a) => a.endsWith(".ts"));
const mode = process.env.NPX_MODE || "";
if (mode === "noreport") process.exit(1);
if (mode === "hang") setTimeout(() => {}, 20000);
else {
const suites = []; let bad = 0;
for (const file of files) {
  const specs = [];
  fs.readFileSync(file, "utf8").split("\\n").forEach((l, i) => {
    const m = /test\\("([^"]+)"/.exec(l);
    if (!m) return;
    const ok = m[1].includes("[passes]");
    if (!ok) bad++;
    specs.push({ title: m[1], line: i + 1, tests: [{ status: mode === "skipped" ? "skipped" : ok ? "expected" : "unexpected" }] });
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
console.log("MECH: " + mech);
console.log("TIER: " + (process.env.FIX_TIER || "low"));
console.log("ESCALATE: " + (process.env.FIX_ESCALATE || "none"));
process.exit(mech === "PASS" ? 0 : 1);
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

type Fixture = { dir: string; stubDir: string; env: Record<string, string> };

function write(dir: string, rel: string, text: string, mode?: number): void {
  const file = path.join(dir, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  if (mode !== undefined) fs.chmodSync(file, mode);
}
function git(dir: string, ...args: string[]): string {
  const r = spawnSync("git", args, { cwd: dir, encoding: "utf8" });
  expect(r.status, `git ${args.join(" ")}: ${r.stderr}`).toBe(0);
  return r.stdout;
}

function makeRepo(branch = "work"): Fixture {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "factory-conveyor-"));
  const dir = path.join(base, "repo");
  const stubDir = path.join(base, "stub");
  fs.mkdirSync(dir);
  fs.mkdirSync(stubDir);
  git(dir, "init", "-q", "-b", branch);
  git(dir, "config", "user.email", "factory@example.test");
  git(dir, "config", "user.name", "Factory Test");
  write(dir, ".gitignore", ".run-logs/\nignored.log\n.next/\n");
  write(dir, "package.json", JSON.stringify({ name: "fixture", private: true, scripts: { "step:packet": "node tools/packet.js", "check:task": "node tools/check.js", build: "node tools/build.js" } }));
  write(dir, "tools/build.js", 'require("fs").mkdirSync(".next", { recursive: true }); require("fs").writeFileSync(".next/BUILD_ID", "x");\n');
  write(dir, "tools/packet.js", PACKET_STUB);
  write(dir, "tools/check.js", CHECK_STUB);
  write(dir, "docs/features/demo/spec.md", SPEC);
  for (const [agent, model] of [["pipeline-implementer", "sonnet"], ["pipeline-test-author", "sonnet"], ["pipeline-risk-reviewer", "sonnet"], ["code-search", "haiku"]]) {
    write(dir, `.claude/agents/${agent}.md`, `---\nname: ${agent}\ndescription: stub\nmodel: ${model}\n---\n\nbody\n`);
  }
  write(dir, "src/b.ts", "export const b = 1;\n");
  write(dir, "README.md", "fixture\n");
  git(dir, "add", ".gitignore", "package.json", "tools", "docs", ".claude", "src", "README.md");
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

type Out = { status: number | null; text: string; machine: string };
function factory(f: Fixture, args: string[], env: Record<string, string> = {}): Out {
  const full: Record<string, string | undefined> = { ...process.env, ...f.env, ...env };
  if (full.FACTORY_RUN === "") delete full.FACTORY_RUN;
  const r = spawnSync(process.execPath, [TSX, CLI, ...args], { cwd: f.dir, env: full as NodeJS.ProcessEnv, encoding: "utf8", timeout: 60_000 });
  const text = (r.stdout ?? "") + (r.stderr ?? "");
  const machine = text.split("\n").filter((l) => l.startsWith("FACTORY: ")).pop() ?? "";
  return { status: r.status, text, machine };
}

const calls = (f: Fixture): string[][] => {
  const file = path.join(f.stubDir, "calls.jsonl");
  return fs.existsSync(file) ? fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as string[]) : [];
};
const events = (f: Fixture): Record<string, unknown>[] => {
  const file = path.join(f.dir, "docs/features/demo/events.jsonl");
  return fs.existsSync(file) ? fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as Record<string, unknown>) : [];
};
const expectValidEvents = (f: Fixture): void => {
  for (const e of events(f)) expect(validate(e, EVENT_SCHEMA), JSON.stringify(e)).toEqual([]);
};

/** A change that belongs to Step 1 and a passing gate. */
function stepOneChange(f: Fixture): void {
  write(f.dir, "src/a.ts", "export const a = 1;\n");
  write(f.dir, "e2e/demo.spec.ts", 'test("E2E-01: a", () => {});\n');
}

test("E2E-01: dispatch is refused when the agent file names another model than the table", () => {
  const f = makeRepo();
  write(f.dir, ".claude/agents/pipeline-implementer.md", "---\nname: pipeline-implementer\nmodel: opus\n---\nbody\n");
  const r = factory(f, ["dispatch", "implement", "demo", "1"]);
  expect(r.status).toBe(2);
  expect(r.machine).toMatch(/^FACTORY: dispatch REFUSED model-mismatch/);
  expect(calls(f)).toEqual([]);
  expect(events(f)).toEqual([]);
});

test("E2E-02: dispatch is refused when the agent file is missing or the station is unknown", () => {
  const f = makeRepo();
  fs.rmSync(path.join(f.dir, ".claude/agents/pipeline-test-author.md"));
  const missing = factory(f, ["dispatch", "tests", "demo", "1"]);
  expect(missing.status).toBe(2);
  expect(missing.machine).toMatch(/REFUSED agent-file-missing/);
  const unknown = factory(f, ["dispatch", "nonsense", "demo", "1"]);
  expect(unknown.status).toBe(2);
  expect(unknown.machine).toMatch(/REFUSED unknown-station/);
  expect(calls(f)).toEqual([]);
});

test("E2E-21: an agent whose tools list lacks StructuredOutput is refused, since its answer could never be structured", () => {
  const f = makeRepo();
  write(f.dir, ".claude/agents/pipeline-risk-reviewer.md", "---\nname: pipeline-risk-reviewer\ntools: Read, Grep, Glob\nmodel: sonnet\n---\nbody\n");
  const r = factory(f, ["dispatch", "risk-review", "demo", "1"]);
  expect(r.status).toBe(2);
  expect(r.machine).toMatch(/^FACTORY: dispatch REFUSED agent-tools-lack-StructuredOutput/);
  write(f.dir, ".claude/agents/pipeline-risk-reviewer.md", "---\nname: pipeline-risk-reviewer\ntools: Read, Grep, Glob, StructuredOutput\nmodel: sonnet\n---\nbody\n");
  expect(factory(f, ["dispatch", "risk-review", "demo", "1"]).status).toBe(0);
});

test("E2E-03: the prompt is paths and ids only and the call carries the station's flags", () => {
  const f = makeRepo();
  write(f.dir, "notes/brief.md", "BRIEF-FILE-TEXT-58 do not paste me\n");
  const r = factory(f, ["dispatch", "implement", "demo", "1", "--level", "L2", "--brief", "notes/brief.md", "--attempt", "2"]);
  expect(r.status, r.text).toBe(0);
  const [argv] = calls(f);
  expect(argv[0]).toBe("-p");
  const prompt = argv[1];
  expect(prompt).toContain(".run-logs/demo/step-1.md");
  expect(prompt).toContain("notes/brief.md");
  expect(prompt).toContain("demo");
  expect(prompt).not.toContain("BRIEF-FILE-TEXT-58");
  expect(prompt).not.toContain("PACKET-FILE-TEXT-31");
  expect(fs.readFileSync(path.join(f.dir, ".run-logs/demo/step-1.md"), "utf8")).toContain("PACKET-FILE-TEXT-31");
  const flag = (name: string): string => argv[argv.indexOf(name) + 1];
  expect(flag("--agent")).toBe("pipeline-implementer");
  expect(flag("--model")).toBe("sonnet");
  expect(flag("--output-format")).toBe("json");
  expect(Number(flag("--max-turns"))).toBeGreaterThan(0);
  expect(flag("--permission-mode")).toBe("acceptEdits");
  expect(argv).toContain("--allowedTools");
  const schema = JSON.parse(flag("--json-schema")) as Schema;
  expect(schema.required).toEqual(expect.arrayContaining(["status", "summary"]));
  expect(prompt).not.toMatch(/BLOCKED|DONE/);
});

test("E2E-04: a valid answer writes the report and one schema-valid event with no text in it", () => {
  const f = makeRepo();
  const r = factory(f, ["dispatch", "implement", "demo", "1", "--level", "L3", "--attempt", "2"]);
  expect(r.status, r.text).toBe(0);
  expect(r.machine).toMatch(/^FACTORY: dispatch OK /);
  const reportPath = path.join(f.dir, ".run-logs/demo/reports/implement-1-a2.json");
  expect(r.text).toContain(".run-logs/demo/reports/implement-1-a2.json");
  const report = JSON.parse(fs.readFileSync(reportPath, "utf8")) as Record<string, unknown>;
  expect(report.status).toBe("DONE");
  const list = events(f);
  expect(list).toHaveLength(1);
  expectValidEvents(f);
  const e = list[0];
  expect(e).toMatchObject({ v: 1, type: "dispatch", slug: "demo", step: 1, station: "implement", attempt: 2, outcome: "done", model: "claude-sonnet-5-5", durationMs: 1234, session: "sess-1", detail: "level=L3" });
  expect(e.tokens).toEqual({ in: 11, out: 22, cacheRead: 33, cacheWrite: 44 });
  expect(e.run).toBe(fs.readFileSync(path.join(f.dir, ".run-logs/demo/run-id"), "utf8").trim());
  const raw = fs.readFileSync(path.join(f.dir, "docs/features/demo/events.jsonl"), "utf8");
  expect(raw).not.toContain("STUB-SUMMARY-TEXT-77");
  expect(raw).not.toMatch(/cost|usd|0\.5/i);
});

test("E2E-05: an invalid answer is a fault, retried once, then FAIL station-fault with no report", () => {
  const f = makeRepo();
  const r = factory(f, ["dispatch", "implement", "demo", "1"], { STUB_MODE: "invalid" });
  expect(r.status).toBe(1);
  expect(r.machine).toBe("FACTORY: dispatch FAIL station-fault");
  expect(calls(f)).toHaveLength(2);
  expect(events(f).map((e) => e.type)).toEqual(["fault", "fault"]);
  expect(events(f)[0].outcome).toBe("invalid-answer");
  expect(fs.existsSync(path.join(f.dir, ".run-logs/demo/reports"))).toBe(false);
  expectValidEvents(f);
});

test("E2E-06: a fault followed by a good answer succeeds on the one retry", () => {
  const f = makeRepo();
  const r = factory(f, ["dispatch", "tests", "demo", "1"], { STUB_MODE: "faultonce" });
  expect(r.status, r.text).toBe(0);
  expect(calls(f)).toHaveLength(2);
  expect(events(f).map((e) => e.type)).toEqual(["fault", "dispatch"]);
  expect(fs.existsSync(path.join(f.dir, ".run-logs/demo/reports/tests-1-a1.json"))).toBe(true);
  expectValidEvents(f);
});

test("E2E-07: a non-zero exit, an error answer and an answer with no structured output are all faults", () => {
  for (const mode of ["exit1", "error", "nostructured"]) {
    const f = makeRepo();
    const r = factory(f, ["dispatch", "implement", "demo", "1"], { STUB_MODE: mode });
    expect(r.machine, mode).toBe("FACTORY: dispatch FAIL station-fault");
    expect(calls(f), mode).toHaveLength(2);
  }
});

test("E2E-08: a worker that outlasts --timeout-min is a timeout fault", () => {
  const f = makeRepo();
  const r = factory(f, ["dispatch", "implement", "demo", "1", "--timeout-min", "0.02"], { STUB_MODE: "slow" });
  expect(r.status).toBe(1);
  expect(r.machine).toBe("FACTORY: dispatch FAIL station-fault");
  expect(events(f).map((e) => e.outcome)).toEqual(["timeout", "timeout"]);
});

test("E2E-09: the search station runs the code-search agent on haiku", () => {
  const f = makeRepo();
  write(f.dir, "ask.md", "where is x\n");
  const r = factory(f, ["dispatch", "search", "demo", "--brief", "ask.md"]);
  expect(r.status, r.text).toBe(0);
  const [argv] = calls(f);
  expect(argv[argv.indexOf("--agent") + 1]).toBe("code-search");
  expect(argv[argv.indexOf("--model") + 1]).toBe("haiku");
  expect(fs.existsSync(path.join(f.dir, ".run-logs/demo/reports/search-feature-a1.json"))).toBe(true);
  expect(events(f)[0]).toMatchObject({ station: "search", step: null, model: "claude-haiku-4-5" });
});

test("E2E-10: the gate writes the verdict with the tree hash and an event", () => {
  const f = makeRepo();
  stepOneChange(f);
  const r = factory(f, ["gate", "demo", "1"], { FIX_TIER: "high", FIX_ESCALATE: "attempt-2,implementer-deviation" });
  expect(r.status, r.text).toBe(0);
  const gate = JSON.parse(fs.readFileSync(path.join(f.dir, ".run-logs/demo/gate-1.json"), "utf8")) as Record<string, unknown>;
  expect(gate).toMatchObject({ mech: "PASS", tier: "high", escalate: ["attempt-2", "implementer-deviation"] });
  expect(gate.treeHash).toMatch(/^[0-9a-f]{64}$/);
  expect(events(f)[0]).toMatchObject({ type: "gate", step: 1, outcome: "pass" });
  const failed = factory(f, ["gate", "demo", "1"], { FIX_MECH: "FAIL" });
  expect(failed.status).toBe(1);
  expect(failed.machine).toMatch(/^FACTORY: gate FAIL mech-fail/);
  expectValidEvents(f);
});

test("E2E-11: commit is refused with no gate, with a failed gate, and when the tree changed after the gate", () => {
  const f = makeRepo();
  stepOneChange(f);
  expect(factory(f, ["commit", "demo", "1", "--no-push"]).machine).toBe("FACTORY: commit REFUSED no-passing-gate");
  factory(f, ["gate", "demo", "1"], { FIX_MECH: "FAIL" });
  expect(factory(f, ["commit", "demo", "1", "--no-push"]).machine).toBe("FACTORY: commit REFUSED no-passing-gate");
  expect(factory(f, ["gate", "demo", "1"]).status).toBe(0);
  write(f.dir, "src/a.ts", "export const a = 2; // edited after the gate\n");
  const r = factory(f, ["commit", "demo", "1", "--no-push"]);
  expect(r.status).toBe(2);
  expect(r.machine).toBe("FACTORY: commit REFUSED tree-changed-since-gate");
  expect(git(f.dir, "log", "--oneline")).not.toContain("feat(demo)");
});

test("E2E-12: commit is refused when a changed path is outside the Step's files", () => {
  const f = makeRepo();
  stepOneChange(f);
  write(f.dir, "src/sneaky.ts", "export {};\n");
  factory(f, ["gate", "demo", "1"]);
  const r = factory(f, ["commit", "demo", "1", "--no-push"]);
  expect(r.status).toBe(2);
  expect(r.machine).toMatch(/^FACTORY: commit REFUSED path-outside-the-step src\/sneaky\.ts/);
  expect(git(f.dir, "log", "--oneline").split("\n").filter(Boolean)).toHaveLength(1);
});

test("E2E-13: a high-tier commit needs a PASS review report for this step and attempt, made on this tree", () => {
  const f = makeRepo();
  write(f.dir, "src/b.ts", "export const b = 2;\n");
  expect(factory(f, ["gate", "demo", "2"], { FIX_TIER: "high" }).status).toBe(0);
  const tree = (JSON.parse(fs.readFileSync(path.join(f.dir, ".run-logs/demo/gate-2.json"), "utf8")) as { treeHash: string }).treeHash;
  const none = factory(f, ["commit", "demo", "2", "--no-push"]);
  expect(none.machine).toBe("FACTORY: commit REFUSED high-tier-needs-a-pass-review");
  write(f.dir, ".run-logs/demo/reports/risk-review-2-a1.json", JSON.stringify({ status: "FAIL", summary: "x", findings: [], treeHash: tree }));
  expect(factory(f, ["commit", "demo", "2", "--no-push"]).status).toBe(2);
  write(f.dir, ".run-logs/demo/reports/risk-review-2-a1.json", JSON.stringify({ status: "PASS", summary: "x", findings: [], treeHash: tree }));
  expect(factory(f, ["commit", "demo", "2", "--attempt", "2", "--no-push"]).status).toBe(2); // the review is for attempt 1
  const ok = factory(f, ["commit", "demo", "2", "--no-push"]);
  expect(ok.status, ok.text).toBe(0);
});

test("E2E-22: a PASS review that did not record the tree, or recorded another one, does not let a high-tier commit through", () => {
  const f = makeRepo();
  write(f.dir, "src/b.ts", "export const b = 2;\n");
  expect(factory(f, ["gate", "demo", "2"], { FIX_TIER: "high" }).status).toBe(0);
  const report = ".run-logs/demo/reports/risk-review-2-a1.json";
  write(f.dir, report, JSON.stringify({ status: "PASS", summary: "x", findings: [] }));
  expect(factory(f, ["commit", "demo", "2", "--no-push"]).machine).toBe("FACTORY: commit REFUSED review-is-for-another-tree");
  write(f.dir, report, JSON.stringify({ status: "PASS", summary: "x", findings: [], treeHash: "0".repeat(64) }));
  expect(factory(f, ["commit", "demo", "2", "--no-push"]).machine).toBe("FACTORY: commit REFUSED review-is-for-another-tree");
});

test("E2E-23: dispatching the risk review records the tree it ran on, and a change after it makes the review stale", () => {
  const f = makeRepo();
  write(f.dir, "src/b.ts", "export const b = 2;\n");
  expect(factory(f, ["dispatch", "risk-review", "demo", "2"]).status).toBe(0);
  const review = JSON.parse(fs.readFileSync(path.join(f.dir, ".run-logs/demo/reports/risk-review-2-a1.json"), "utf8")) as { status: string; treeHash: string };
  expect(review.status).toBe("PASS");
  expect(review.treeHash).toMatch(/^[0-9a-f]{64}$/);
  expect(factory(f, ["gate", "demo", "2"], { FIX_TIER: "high" }).status).toBe(0);
  const gate = JSON.parse(fs.readFileSync(path.join(f.dir, ".run-logs/demo/gate-2.json"), "utf8")) as { treeHash: string };
  expect(gate.treeHash).toBe(review.treeHash);
  // The reviewed tree is changed after the review and the gate is run again: the review is stale.
  write(f.dir, "src/b.ts", "export const b = 3;\n");
  expect(factory(f, ["gate", "demo", "2"], { FIX_TIER: "high" }).status).toBe(0);
  expect(factory(f, ["commit", "demo", "2", "--no-push"]).machine).toBe("FACTORY: commit REFUSED review-is-for-another-tree");
  expect(factory(f, ["dispatch", "risk-review", "demo", "2"]).status).toBe(0);
  expect(factory(f, ["commit", "demo", "2", "--no-push"]).status).toBe(0);
});

test("E2E-14: commit stages only declared paths and carries the trailers; the commit event follows the commit", () => {
  const f = makeRepo();
  stepOneChange(f);
  write(f.dir, "ignored.log", "git-ignored scratch\n");
  expect(factory(f, ["dispatch", "implement", "demo", "1"]).status).toBe(0);
  expect(factory(f, ["gate", "demo", "1"], { FACTORY_RUN: "r-test-run" }).status).toBe(0);
  const r = factory(f, ["commit", "demo", "1", "--attempt", "1", "--no-push"], { FACTORY_RUN: "r-test-run" });
  expect(r.status, r.text).toBe(0);
  expect(r.machine).toMatch(/^FACTORY: commit OK committed [0-9a-f]+ \(not pushed\)/);
  const names = git(f.dir, "show", "--name-only", "--format=", "HEAD").split("\n").filter(Boolean).sort();
  expect(names).toEqual(["docs/features/demo/events.jsonl", "e2e/demo.spec.ts", "src/a.ts"]); // log.md is rendered by close, not here
  const message = git(f.dir, "log", "-1", "--format=%B");
  expect(message.split("\n")[0]).toBe("feat(demo): step 1 Add the thing");
  expect(message).toContain("Factory-Run: r-test-run");
  expect(message).toContain("Factory-Stage: task");
  expect(message).toContain("Factory-Step: demo/1");
  expect(message).toContain("Factory-Attempt: 1");
  // The commit event is written after the commit exists, with its sha, and waits for the next commit.
  expect(git(f.dir, "status", "--porcelain").trim().split("\n").map((l) => l.trim()).sort()).toEqual(["M docs/features/demo/events.jsonl"]);
  expect(fs.existsSync(path.join(f.dir, "docs/features/demo/log.md"))).toBe(false);
  const committed = git(f.dir, "show", "HEAD:docs/features/demo/events.jsonl").split("\n").filter(Boolean).map((l) => JSON.parse(l) as { type: string });
  expect(committed.map((e) => e.type)).toEqual(["dispatch", "gate"]);
  const sha = git(f.dir, "rev-parse", "--short", "HEAD").trim();
  expect(events(f).map((e) => e.type)).toEqual(["dispatch", "gate", "commit"]);
  expect(String(events(f)[2].detail)).toContain(sha);
  expectValidEvents(f);
});

test("E2E-15: commit is refused on develop, main and master", () => {
  const f = makeRepo("develop");
  stepOneChange(f);
  factory(f, ["gate", "demo", "1"]);
  expect(factory(f, ["commit", "demo", "1", "--no-push"]).machine).toBe("FACTORY: commit REFUSED protected-branch-develop");
});

test("E2E-16: the red check fails naming a test that passes before the code, and passes when all fail", () => {
  const f = makeRepo();
  write(f.dir, "e2e/demo.spec.ts", 'test("E2E-01: first", () => {});\ntest("E2E-02: second [passes]", () => {});\n');
  const bad = factory(f, ["red", "demo", "1"]);
  expect(bad.status).toBe(1);
  expect(bad.machine).toMatch(/^FACTORY: red FAIL tests-pass-before-code .*E2E-02: second \[passes\]/);
  expect(bad.text).toContain("PASSES before the code");
  expect(bad.text).toContain("building first: .next has no build");
  write(f.dir, "e2e/demo.spec.ts", 'test("E2E-01: first", () => {});\ntest("E2E-02: second", () => {});\n');
  const good = factory(f, ["red", "demo", "1"]);
  expect(good.status, good.text).toBe(0);
  expect(good.machine).toMatch(/^FACTORY: red OK/);
  expect(good.text).not.toContain("building first"); // .next is newer than src/
  write(f.dir, "src/b.ts", "export const b = 3;\n");
  const future = new Date(Date.now() + 60_000);
  fs.utimesSync(path.join(f.dir, "src/b.ts"), future, future);
  expect(factory(f, ["red", "demo", "1"]).text).toContain("building first: .next is older than the last change to src/");
  expect(events(f).map((e) => `${e.type}:${e.outcome}`)).toEqual(["red:fail", "red:pass", "red:pass"]);
  expectValidEvents(f);
});

test("E2E-17: a lock whose pid is dead is taken over with a warning; a live one refuses", async () => {
  const f = makeRepo();
  stepOneChange(f);
  const gone = spawnSync(process.execPath, ["-e", ""]);
  write(f.dir, ".run-logs/factory.lock", String(gone.pid));
  const stale = factory(f, ["gate", "demo", "1"]);
  expect(stale.status, stale.text).toBe(0);
  expect(stale.text).toContain("stale lock");
  expect(fs.existsSync(path.join(f.dir, ".run-logs/factory.lock"))).toBe(false);

  const holder = spawn(process.execPath, ["-e", "setTimeout(() => {}, 30000)"], { stdio: "ignore" });
  try {
    write(f.dir, ".run-logs/factory.lock", String(holder.pid));
    const live = factory(f, ["gate", "demo", "1"]);
    expect(live.status).toBe(2);
    expect(live.machine).toBe(`FACTORY: gate REFUSED locked-by-pid-${holder.pid}`);
  } finally {
    if (holder.pid !== undefined) process.kill(holder.pid);
  }
});

test("E2E-18: the event schema rejects unknown fields, unknown types and missing keys", () => {
  const good = { v: 1, ts: "2026-12-11T03:14:07Z", run: "r-1", type: "dispatch", slug: "demo", step: 1, station: "implement", attempt: 1, outcome: "done", model: null, tokens: null, durationMs: null, session: null, detail: null };
  expect(validate(good, EVENT_SCHEMA)).toEqual([]);
  expect(validate({ ...good, costUsd: 1 }, EVENT_SCHEMA)).not.toEqual([]);
  expect(validate({ ...good, type: "wait" }, EVENT_SCHEMA)).not.toEqual([]);
  expect(validate({ ...good, ts: "yesterday" }, EVENT_SCHEMA)).not.toEqual([]);
  const { detail: _detail, ...missing } = good;
  expect(validate(missing, EVENT_SCHEMA)).not.toEqual([]);
});

test("E2E-19: stop writes stop.md and an event; brief reports progress, the last gate, the stop and the limits", () => {
  const f = makeRepo();
  const before = factory(f, ["brief", "demo"]);
  expect(before.status, before.text).toBe(0);
  expect(before.text).toContain("steps: 0/2 done");
  expect(before.text).toContain("current step: 1, attempt 1");
  expect(before.text).toContain("last gate: none");

  stepOneChange(f);
  factory(f, ["dispatch", "implement", "demo", "1", "--attempt", "2"]);
  factory(f, ["gate", "demo", "1"]);
  expect(factory(f, ["commit", "demo", "1", "--attempt", "2", "--no-push"]).status).toBe(0);
  write(f.dir, "detail.txt", "the gate failed twice\n");
  const stop = factory(f, ["stop", "demo", "task-failed-twice", "--detail", "detail.txt"]);
  expect(stop.status, stop.text).toBe(0);
  const stopText = fs.readFileSync(path.join(f.dir, ".run-logs/demo/stop.md"), "utf8");
  expect(stopText).toContain("task-failed-twice");
  expect(stopText).toContain("the gate failed twice");
  expect(events(f).at(-1)).toMatchObject({ type: "stop", outcome: "task-failed-twice", step: null });

  const after = factory(f, ["brief", "demo"]);
  expect(after.text).toContain("steps: 1/2 done");
  expect(after.text).toContain("current step: 2");
  expect(after.text).toMatch(/last gate: step 1 MECH PASS, tier low/);
  expect(after.text).toContain("open stop: task-failed-twice");
  expect(after.text).toContain("spec revisions 0/2");
  expect(after.machine).toBe("FACTORY: brief OK 1/2 steps done");
  expectValidEvents(f);
});

test("E2E-20: an unknown command or a bad slug is REFUSED with exit 2", () => {
  const f = makeRepo();
  expect(factory(f, ["frobnicate"]).status).toBe(2);
  expect(factory(f, ["gate", "Bad Slug", "1"]).machine).toBe("FACTORY: gate REFUSED bad-slug");
  expect(factory(f, ["gate", "demo", "x"]).machine).toBe("FACTORY: gate REFUSED bad-step");
});

test("E2E-24: a red check with no test run, no report, a skipped test or a run error is not a proof", () => {
  const f = makeRepo();
  write(f.dir, "e2e/demo.spec.ts", "// no tests here\n");
  const none = factory(f, ["red", "demo", "1"]);
  expect(none.status).toBe(1);
  expect(none.machine).toMatch(/^FACTORY: red FAIL red-not-proven no test ran/);
  write(f.dir, "e2e/demo.spec.ts", 'test("E2E-01: first", () => {});\n');
  const noReport = factory(f, ["red", "demo", "1"], { NPX_MODE: "noreport" });
  expect(noReport.status).toBe(1);
  expect(noReport.machine).toMatch(/^FACTORY: red FAIL red-not-proven no test report was written/);
  const skipped = factory(f, ["red", "demo", "1"], { NPX_MODE: "skipped" });
  expect(skipped.machine).toMatch(/^FACTORY: red FAIL red-not-proven skipped /);
  const errors = factory(f, ["red", "demo", "1"], { NPX_MODE: "errors" });
  expect(errors.machine).toMatch(/^FACTORY: red FAIL red-not-proven the test run reported 1 error/);
  expect(events(f).map((e) => `${e.type}:${e.outcome}`)).toEqual(["red:fail", "red:fail", "red:fail", "red:fail"]);
  expect(factory(f, ["red", "demo", "1"]).machine).toMatch(/^FACTORY: red OK/);
});

test("E2E-25: the gate records no pass when the tree moved while the check ran", () => {
  const f = makeRepo();
  stepOneChange(f);
  const r = factory(f, ["gate", "demo", "1"], { FIX_TOUCH: path.join(f.dir, "src/a.ts") });
  expect(r.status).toBe(1);
  expect(r.machine).toBe("FACTORY: gate FAIL tree-changed-during-gate");
  expect(fs.existsSync(path.join(f.dir, ".run-logs/demo/gate-1.json"))).toBe(false);
  expect(factory(f, ["commit", "demo", "1", "--no-push"]).machine).toBe("FACTORY: commit REFUSED no-passing-gate");
  expect(events(f).at(-1)).toMatchObject({ type: "gate", outcome: "fail", detail: "tree-changed-during-gate" });
});

test("E2E-26: a path staged out of band does not ride along; a failed commit leaves no commit event", () => {
  const f = makeRepo();
  stepOneChange(f);
  write(f.dir, "AGENTS.md", "smuggled\n");
  git(f.dir, "add", "AGENTS.md");
  expect(factory(f, ["gate", "demo", "1"]).status).toBe(0);
  const r = factory(f, ["commit", "demo", "1", "--no-push"]);
  expect(r.status).toBe(2);
  expect(r.machine).toMatch(/^FACTORY: commit REFUSED staged-outside-the-step AGENTS\.md/);
  expect(git(f.dir, "log", "--oneline").split("\n").filter(Boolean)).toHaveLength(1);
  git(f.dir, "reset", "-q", "AGENTS.md");
  fs.rmSync(path.join(f.dir, "AGENTS.md"));

  write(f.dir, ".git/hooks/pre-commit", "#!/bin/sh\necho refused by hook >&2\nexit 1\n", 0o755);
  expect(factory(f, ["gate", "demo", "1"]).status).toBe(0);
  const bad = factory(f, ["commit", "demo", "1", "--no-push"]);
  expect(bad.status).toBe(1);
  expect(bad.machine).toMatch(/^FACTORY: commit FAIL git-commit-failed/);
  expect(git(f.dir, "log", "--oneline").split("\n").filter(Boolean)).toHaveLength(1);
  expect(events(f).map((e) => e.type)).not.toContain("commit");
  expect(events(f).at(-1)).toMatchObject({ type: "fault", outcome: "git-commit-failed" });
  expectValidEvents(f);
});

test("E2E-27: a commit on a detached HEAD is refused", () => {
  const f = makeRepo();
  stepOneChange(f);
  expect(factory(f, ["gate", "demo", "1"]).status).toBe(0);
  git(f.dir, "checkout", "-q", "--detach");
  expect(factory(f, ["commit", "demo", "1", "--no-push"]).machine).toBe("FACTORY: commit REFUSED detached-head");
});

test("E2E-28: a lock that cannot be taken fails the command instead of running without it", () => {
  const f = makeRepo();
  stepOneChange(f);
  write(f.dir, ".run-logs/factory.lock/inner", "a directory where the lock file should be\n");
  const r = factory(f, ["gate", "demo", "1"]);
  expect(r.status).toBe(1);
  expect(r.machine).toBe("FACTORY: gate FAIL lock-not-taken");
  expect(fs.existsSync(path.join(f.dir, ".run-logs/demo/gate-1.json"))).toBe(false);
});

test("E2E-29: a run id that could break a trailer is refused; a --brief outside the repo or an env file is refused", () => {
  const f = makeRepo();
  stepOneChange(f);
  expect(factory(f, ["gate", "demo", "1"], { FACTORY_RUN: "r-1\nFactory-Stage: forged" }).machine).toBe("FACTORY: gate REFUSED bad-factory-run");
  expect(factory(f, ["gate", "demo", "1"], { FACTORY_RUN: "r-ok.1_2" }).status).toBe(0);
  write(f.dir, ".env.local", "SECRET=1\n");
  const env = factory(f, ["dispatch", "implement", "demo", "1", "--brief", ".env.local"]);
  expect(env.machine).toBe("FACTORY: dispatch REFUSED brief-is-an-env-file");
  const outside = path.join(path.dirname(f.dir), "outside.md");
  fs.writeFileSync(outside, "x\n");
  expect(factory(f, ["dispatch", "implement", "demo", "1", "--brief", outside]).machine).toBe("FACTORY: dispatch REFUSED brief-outside-repo");
  expect(factory(f, ["dispatch", "implement", "demo", "1", "--brief", "../repo/../outside.md"]).machine).toBe("FACTORY: dispatch REFUSED brief-outside-repo");
  expect(calls(f)).toEqual([]);
});

test("E2E-31: playwright skips its web server only for a run that names nothing but node-only specs, exactly", () => {
  const run = (...a: string[]): boolean => needsServer(["node", "playwright", ...a]);
  expect(run("test", "e2e/factory-conveyor.spec.ts")).toBe(false);
  expect(run("test", "factory-conveyor.spec.ts", "--reporter=list")).toBe(false);
  expect(run("test", "./e2e/factory-conveyor.spec.ts")).toBe(false);
  expect(run("test")).toBe(true);
  expect(run("test", "e2e/factory-conveyor.spec.ts", "e2e/admin.spec.ts")).toBe(true);
  expect(run("test", "e2e/other-factory-conveyor.spec.ts")).toBe(true);
  expect(run("test", "e2e/factory-conveyor.spec.ts", "-g", "E2E-01")).toBe(true); // a stray word keeps the server
  expect(run("test", "conveyor")).toBe(true);
});

test("E2E-30: scripts/check-task.sh and the conveyor's spec reader agree on every Step of every real spec (Files and Risk)", () => {
  test.setTimeout(300_000);
  const shell = fs.readFileSync(path.join(ROOT, "scripts", "check-task.sh"), "utf8");
  const cut = shell.indexOf("# ---- the diff");
  expect(cut).toBeGreaterThan(0);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "factory-parity-"));
  const script = path.join(dir, "parse.sh");
  // check-task.sh up to its own manifest and Risk parse, then print them instead of going on to the checks.
  fs.writeFileSync(script, shell.slice(0, cut) + 'printf "FILE %s\\n" "${manifest[@]}"\necho "RISK ${risk:-none}"\nexit 0\n');
  const slugs = fs.readdirSync(path.join(ROOT, "docs", "features"), { withFileTypes: true }).filter((e) => e.isDirectory() && fs.existsSync(path.join(ROOT, "docs/features", e.name, "spec.md"))).map((e) => e.name);
  let compared = 0;
  const diffs: string[] = [];
  for (const slug of slugs) {
    for (const n of listSteps(slug) ?? []) {
      const info = readStep(slug, n);
      const r = spawnSync("bash", [script, slug, String(n)], { cwd: ROOT, encoding: "utf8" });
      const out = (r.stdout ?? "").split("\n");
      const files = out.filter((l) => l.startsWith("FILE ")).map((l) => l.slice(5));
      const risk = (out.find((l) => l.startsWith("RISK ")) ?? "RISK none").slice(5);
      const mine = info?.files.map((x) => x.path) ?? [];
      compared++;
      if (JSON.stringify(files) !== JSON.stringify(mine)) diffs.push(`${slug}/${n} files: shell ${JSON.stringify(files)} vs cli ${JSON.stringify(mine)}`);
      else if (files.length > 0 && risk !== (info?.risk ?? "none")) diffs.push(`${slug}/${n} risk: shell ${risk} vs cli ${info?.risk ?? "none"}`);
    }
  }
  expect(compared).toBeGreaterThan(50);
  expect(diffs.slice(0, 5)).toEqual([]);
});

test("E2E-32: a Step that also changes a standing doc or the spec passes the gate and commits, as check-task.sh allows", () => {
  const f = makeRepo();
  stepOneChange(f);
  write(f.dir, "CLAUDE.md", "doc update\n");
  write(f.dir, "docs/features/demo/impact.md", "impact\n");
  expect(factory(f, ["gate", "demo", "1"]).status).toBe(0);
  const r = factory(f, ["commit", "demo", "1", "--no-push"]);
  expect(r.status, r.text).toBe(0);
  const names = git(f.dir, "show", "--name-only", "--format=", "HEAD").split("\n").filter(Boolean);
  expect(names).toContain("CLAUDE.md");
  expect(names).toContain("docs/features/demo/impact.md");
  // A doc that check-task.sh does not allow is still outside the Step.
  write(f.dir, "src/b.ts", "export const b = 9;\n");
  write(f.dir, "AGENTS-notes.md", "not an allowed doc\n");
  expect(factory(f, ["gate", "demo", "2"]).status).toBe(0);
  expect(factory(f, ["commit", "demo", "2", "--no-push"]).machine).toMatch(/^FACTORY: commit REFUSED path-outside-the-step AGENTS-notes\.md/);
});

test("E2E-33: close renders log.md and commits it with the events file alone, leaving the tree clean; it refuses protected branches", () => {
  const f = makeRepo();
  stepOneChange(f);
  expect(factory(f, ["gate", "demo", "1"]).status).toBe(0);
  expect(factory(f, ["commit", "demo", "1", "--no-push"]).status).toBe(0);
  expect(git(f.dir, "status", "--porcelain").trim().split("\n").map((l) => l.trim()).sort()).toEqual(["M docs/features/demo/events.jsonl"]);
  write(f.dir, "src/b.ts", "export const b = 5;\n"); // not staged, not carried
  git(f.dir, "add", "src/b.ts");
  expect(factory(f, ["close", "demo", "--no-push"]).machine).toBe("FACTORY: close REFUSED staged-outside-the-step src/b.ts");
  git(f.dir, "reset", "-q", "src/b.ts");
  git(f.dir, "checkout", "--", "src/b.ts");
  const r = factory(f, ["close", "demo", "--no-push"]);
  expect(r.status, r.text).toBe(0);
  expect(git(f.dir, "status", "--porcelain").trim()).toBe("");
  expect(git(f.dir, "show", "--name-only", "--format=", "HEAD").trim().split("\n").sort()).toEqual(["docs/features/demo/events.jsonl", "docs/features/demo/log.md"]);
  const message = git(f.dir, "log", "-1", "--format=%B");
  expect(message.split("\n")[0]).toBe("chore(demo): factory events");
  expect(message).toContain("Factory-Stage: close");
  expect(factory(f, ["close", "demo", "--no-push"]).machine).toBe("FACTORY: close OK events.jsonl is clean: nothing to close");
  const g = makeRepo("main");
  write(g.dir, "docs/features/demo/events.jsonl", "{}\n");
  expect(factory(g, ["close", "demo", "--no-push"]).machine).toBe("FACTORY: close REFUSED protected-branch-main");
});

test("E2E-34: the gate is refused when CHECK_SKIP_RUN is set, and the test-only switch is passed on explicitly", () => {
  const f = makeRepo();
  stepOneChange(f);
  const r = factory(f, ["gate", "demo", "1"], { CHECK_SKIP_RUN: "1" });
  expect(r.status).toBe(2);
  expect(r.machine).toBe("FACTORY: gate REFUSED check-skip-run-set");
  expect(fs.existsSync(path.join(f.dir, ".run-logs/demo/gate-1.json"))).toBe(false);
  write(f.dir, "tools/check.js", 'console.log("SEEN " + process.env.CHECK_SKIP_RUN);\nconsole.log("MECH: PASS");\nconsole.log("TIER: low");\nconsole.log("ESCALATE: none");\n');
  expect(factory(f, ["gate", "demo", "1"]).text).toContain("SEEN undefined");
  expect(factory(f, ["gate", "demo", "1"], { FACTORY_TEST_SKIP_RUN: "1" }).text).toContain("SEEN 1");
});

test("E2E-35: a red test command that outlasts its limit is not a proof", () => {
  const f = makeRepo();
  write(f.dir, "e2e/demo.spec.ts", 'test("E2E-01: first", () => {});\n');
  const r = factory(f, ["red", "demo", "1"], { NPX_MODE: "hang", FACTORY_RED_TIMEOUT_MS: "1500" });
  expect(r.status).toBe(1);
  expect(r.machine).toMatch(/^FACTORY: red FAIL red-not-proven timeout after /);
});

test("E2E-36: a --brief under .git, the agent settings or the run logs, or a directory, is refused", () => {
  const f = makeRepo();
  write(f.dir, ".claude/settings.json", "{}\n");
  write(f.dir, ".claude/settings.local.json", "{}\n");
  write(f.dir, ".run-logs/demo/step-1.md", "packet\n");
  const refused = (b: string): string => factory(f, ["dispatch", "implement", "demo", "1", "--brief", b]).machine;
  expect(refused(".git/HEAD")).toBe("FACTORY: dispatch REFUSED brief-is-protected");
  expect(refused(".claude/settings.json")).toBe("FACTORY: dispatch REFUSED brief-is-protected");
  expect(refused(".claude/settings.local.json")).toBe("FACTORY: dispatch REFUSED brief-is-protected");
  expect(refused(".run-logs/demo/step-1.md")).toBe("FACTORY: dispatch REFUSED brief-is-protected");
  expect(refused("src")).toBe("FACTORY: dispatch REFUSED brief-not-a-file");
});

test("E2E-37: an empty lock file that is only just written counts as held, not stale", () => {
  const f = makeRepo();
  stepOneChange(f);
  write(f.dir, ".run-logs/factory.lock", "");
  expect(factory(f, ["gate", "demo", "1"]).machine).toBe("FACTORY: gate REFUSED locked-by-unreadable-lock");
  const old = new Date(Date.now() - 60_000);
  fs.utimesSync(path.join(f.dir, ".run-logs/factory.lock"), old, old);
  const r = factory(f, ["gate", "demo", "1"]);
  expect(r.status, r.text).toBe(0);
  expect(r.text).toContain("stale lock");
});

// ---- step, log, stop --pr and the push path -----------------------------------------------------------------------

const TESTS_RED = { station: "tests", write: { "e2e/demo.spec.ts": 'test("E2E-01: a", () => {});\n' } };
const TESTS_GREEN = { station: "tests", write: { "e2e/demo.spec.ts": 'test("E2E-01: [passes] a", () => {});\n' } };
const IMPLEMENT = { station: "implement", write: { "src/a.ts": "export const a = 1;\n" } };
const plan = (...rules: Record<string, unknown>[]): Record<string, string> => ({ STUB_PLAN: JSON.stringify(rules) });
const stations = (f: Fixture): string[] => calls(f).map((a) => /Factory station: ([a-z-]+)\./.exec(a[1])?.[1] ?? "?");
const subjects = (f: Fixture): string[] => git(f.dir, "log", "--format=%s").split("\n").filter(Boolean);

test("E2E-38: step runs a Step end to end with stub workers: tests, red, implement, gate, commit", () => {
  const f = makeRepo();
  const r = factory(f, ["step", "demo", "1", "--no-push"], plan(TESTS_RED, IMPLEMENT));
  expect(r.status, r.text).toBe(0);
  expect(r.machine).toMatch(/^FACTORY: step OK committed [0-9a-f]+ \(not pushed\) \(attempt 1\)/);
  expect(stations(f)).toEqual(["tests", "implement"]);
  expect(subjects(f)[0]).toBe("feat(demo): step 1 Add the thing");
  expect(git(f.dir, "log", "-1", "--format=%B")).toContain("Factory-Step: demo/1");
  expect(events(f).map((e) => `${e.type}:${e.outcome}`)).toEqual(["dispatch:done", "red:pass", "dispatch:done", "gate:pass", "commit:committed"]);
  expectValidEvents(f);
  // Resumable: the committed Step is not run again.
  const again = factory(f, ["step", "demo", "1", "--no-push"], plan(TESTS_RED, IMPLEMENT));
  expect(again.machine).toBe("FACTORY: step OK already-done");
  expect(calls(f)).toHaveLength(2);
});

test("E2E-39: step resumes after a recorded red check: the tests are not written or run again", () => {
  const f = makeRepo();
  expect(factory(f, ["dispatch", "tests", "demo", "1"], plan(TESTS_RED)).status).toBe(0);
  expect(factory(f, ["red", "demo", "1"]).status).toBe(0);
  const r = factory(f, ["step", "demo", "1", "--no-push"], plan(IMPLEMENT));
  expect(r.status, r.text).toBe(0);
  expect(stations(f)).toEqual(["tests", "implement"]); // the one tests call is the manual one
  expect(events(f).filter((e) => e.type === "red")).toHaveLength(1);
});

test("E2E-40: step gives the test author a second attempt, with the red output as a brief, then stops tests-not-red", () => {
  const f = makeRepo();
  const r = factory(f, ["step", "demo", "1", "--no-push"], plan(TESTS_GREEN, IMPLEMENT));
  expect(r.status, r.text).toBe(1);
  expect(r.machine).toBe("FACTORY: step FAIL tests-not-red");
  expect(stations(f)).toEqual(["tests", "tests"]);
  const second = calls(f)[1][1];
  expect(second).toContain("Attempt: 2.");
  expect(second).toContain(".run-logs/demo/briefs/red-1-a1.md");
  expect(fs.readFileSync(path.join(f.dir, ".run-logs/demo/briefs/red-1-a1.md"), "utf8")).toContain("PASSES before the code");
  expect(fs.readFileSync(path.join(f.dir, ".run-logs/demo/stop.md"), "utf8")).toContain("tests-not-red");
});

test("E2E-41: step: a gate that fails twice is a fix with the gate output as the brief, then FAIL task-failed-twice and a stop", () => {
  const f = makeRepo();
  const r = factory(f, ["step", "demo", "1", "--no-push"], { ...plan(TESTS_RED, IMPLEMENT), FIX_MECH: "FAIL" });
  expect(r.status, r.text).toBe(1);
  expect(r.machine).toBe("FACTORY: step FAIL task-failed-twice");
  expect(stations(f)).toEqual(["tests", "implement", "fix"]);
  const fix = calls(f)[2][1];
  expect(fix).toContain("Attempt: 2.");
  expect(fix).toContain(".run-logs/demo/briefs/fix-1-a2.md");
  expect(fs.readFileSync(path.join(f.dir, ".run-logs/demo/briefs/fix-1-a2.md"), "utf8")).toContain("MECH: FAIL");
  expect(events(f).filter((e) => e.type === "gate").map((e) => e.outcome)).toEqual(["fail", "fail"]);
  expect(fs.readFileSync(path.join(f.dir, ".run-logs/demo/stop.md"), "utf8")).toContain("task-failed-twice");
  expect(subjects(f)).toEqual(["fixture"]);
});

test("E2E-42: step: a gate that fails once is fixed once, and the commit carries attempt 2", () => {
  const f = makeRepo();
  const fix = { station: "fix", write: { "src/a.ts": "export const a = 2; // fixed\n" } };
  const r = factory(f, ["step", "demo", "1", "--no-push"], { ...plan(TESTS_RED, IMPLEMENT, fix), FIX_NEED_FIXED: "1" });
  expect(r.status, r.text).toBe(0);
  expect(r.machine).toMatch(/\(attempt 2\)$/);
  expect(stations(f)).toEqual(["tests", "implement", "fix"]);
  expect(git(f.dir, "log", "-1", "--format=%B")).toContain("Factory-Attempt: 2");
  expect(events(f).filter((e) => e.type === "gate").map((e) => e.outcome)).toEqual(["fail", "pass"]);
});

test("E2E-43: step: a high tier or an escalated gate gets a risk review; a FAIL review is fixed once and reviewed again", () => {
  const f = makeRepo();
  const r = factory(f, ["step", "demo", "1", "--no-push"], { ...plan(TESTS_RED, IMPLEMENT, { station: "risk-review", attempt: 1, status: "FAIL" }, { station: "fix", write: { "src/a.ts": "export const a = 2;\n" } }), FIX_TIER: "high" });
  expect(r.status, r.text).toBe(0);
  expect(stations(f)).toEqual(["tests", "implement", "risk-review", "fix", "risk-review"]);
  expect(calls(f)[3][1]).toContain(".run-logs/demo/briefs/fix-1-a2.md");
  expect(git(f.dir, "log", "-1", "--format=%B")).toContain("Factory-Attempt: 2");
  // An escalation on a low tier asks for the review just as the high tier does.
  const g = makeRepo();
  expect(factory(g, ["step", "demo", "1", "--no-push"], { ...plan(TESTS_RED, IMPLEMENT), FIX_ESCALATE: "implementer-deviation" }).status).toBe(0);
  expect(stations(g)).toContain("risk-review");
});

test("E2E-52: step: a review that fails on the second attempt too stops the run with risk-review-failed", () => {
  const g = makeRepo();
  const bad = factory(g, ["step", "demo", "1", "--no-push"], { ...plan(TESTS_RED, IMPLEMENT, { station: "risk-review", status: "FAIL" }), FIX_TIER: "high" });
  expect(bad.status).toBe(1);
  expect(bad.machine).toBe("FACTORY: step FAIL risk-review-failed");
  expect(fs.existsSync(path.join(g.dir, ".run-logs/demo/stop.md"))).toBe(true);
  expect(subjects(g)).toEqual(["fixture"]);
});

test("E2E-53: step: a low tier with nothing escalated gets no risk review", () => {
  const h = makeRepo();
  expect(factory(h, ["step", "demo", "1", "--no-push"], plan(TESTS_RED, IMPLEMENT)).status).toBe(0);
  expect(stations(h)).not.toContain("risk-review");
});

test("E2E-44: step: a BLOCKED worker ends the run with exit 3 and no stop", () => {
  const f = makeRepo();
  const t = factory(f, ["step", "demo", "1", "--no-push"], plan({ station: "tests", status: "BLOCKED" }));
  expect(t.status).toBe(3);
  expect(t.machine).toBe("FACTORY: step BLOCKED tests-blocked");
  expect(t.text).toContain(".run-logs/demo/reports/tests-1-a1.json");
  expect(fs.existsSync(path.join(f.dir, ".run-logs/demo/stop.md"))).toBe(false);
  const g = makeRepo();
  const i = factory(g, ["step", "demo", "1", "--no-push"], plan(TESTS_RED, { station: "implement", status: "BLOCKED" }));
  expect(i.status).toBe(3);
  expect(i.machine).toBe("FACTORY: step BLOCKED implement-blocked");
  expect(fs.existsSync(path.join(g.dir, ".run-logs/demo/stop.md"))).toBe(false);
});

test("E2E-45: step is refused on a protected branch, a detached HEAD and an unknown Step, before any worker runs", () => {
  const f = makeRepo("main");
  expect(factory(f, ["step", "demo", "1"]).machine).toBe("FACTORY: step REFUSED protected-branch-main");
  const g = makeRepo();
  expect(factory(g, ["step", "demo", "9"]).machine).toMatch(/^FACTORY: step REFUSED no-step-9/);
  git(g.dir, "checkout", "-q", "--detach");
  expect(factory(g, ["step", "demo", "1"]).machine).toBe("FACTORY: step REFUSED detached-head");
  expect(calls(f)).toEqual([]);
  expect(calls(g)).toEqual([]);
});

test("E2E-46: a station fault inside step stops the run with station-fault", () => {
  const f = makeRepo();
  const r = factory(f, ["step", "demo", "1", "--no-push"], { STUB_MODE: "invalid" });
  expect(r.status).toBe(1);
  expect(r.machine).toBe("FACTORY: step FAIL station-fault");
  expect(fs.readFileSync(path.join(f.dir, ".run-logs/demo/stop.md"), "utf8")).toContain("station-fault");
});

test("E2E-47: log renders log.md from the events: a row per event, a summary per step, totals; deterministic", () => {
  const f = makeRepo();
  const ev = (o: Record<string, unknown>): string =>
    JSON.stringify({ v: 1, run: "r-1", slug: "demo", step: null, station: null, attempt: null, model: null, tokens: null, durationMs: null, session: null, detail: null, ...o });
  write(
    f.dir,
    "docs/features/demo/events.jsonl",
    [
      ev({ ts: "2026-01-01T10:00:00.000Z", type: "dispatch", step: 1, station: "tests", attempt: 1, outcome: "done", model: "claude-sonnet-5-5", tokens: { in: 1, out: 2, cacheRead: 3, cacheWrite: 4 }, durationMs: 1500 }),
      ev({ ts: "2026-01-01T10:01:00.000Z", type: "dispatch", step: 1, station: "fix", attempt: 2, outcome: "done", model: "claude-sonnet-5-5", tokens: { in: 10, out: 20, cacheRead: 30, cacheWrite: 40 }, durationMs: 800 }),
      ev({ ts: "2026-01-01T10:02:05.000Z", type: "commit", step: 1, attempt: 2, outcome: "committed" }),
      ev({ ts: "2026-01-01T10:03:00.000Z", type: "gate", step: 2, outcome: "fail" }),
      ev({ ts: "2026-01-01T10:03:05.000Z", type: "stop", outcome: "task-failed-twice" }),
    ].join("\n") + "\n",
  );
  const r = factory(f, ["log", "demo"]);
  expect(r.status, r.text).toBe(0);
  expect(r.machine).toBe("FACTORY: log OK wrote docs/features/demo/log.md");
  const text = fs.readFileSync(path.join(f.dir, "docs/features/demo/log.md"), "utf8");
  expect(text).toContain("| 2026-01-01T10:00:00.000Z | dispatch | 1 | tests | 1 | done | claude-sonnet-5-5 | 1/2/3/4 | 1.5s |");
  expect(text).toContain("| 2026-01-01T10:03:05.000Z | stop | - | - | - | task-failed-twice | - | - | - |");
  expect(text).toContain("| 1 | 2 | committed |");
  expect(text).toContain("| 2 | 1 | gate fail |");
  expect(text).toContain("Stops: task-failed-twice");
  expect(text).toContain("## Decisions and deviations\n\nNone reported.");
  expect(text).toContain("Wall time: 3m 5s");
  expect(text).toContain("| claude-sonnet-5-5 | 11 | 22 | 33 | 44 |");
  expect(text.split("\n").filter((l) => l.startsWith("| 2026-")).length).toBe(5);
  expect(factory(f, ["log", "demo"]).status).toBe(0);
  expect(fs.readFileSync(path.join(f.dir, "docs/features/demo/log.md"), "utf8")).toBe(text);
  expect(factory(makeRepo(), ["log", "demo"]).machine).toBe("FACTORY: log REFUSED no-events-for-demo");
});

test("E2E-48: log never carries prompt or report text", () => {
  const f = makeRepo();
  expect(factory(f, ["dispatch", "implement", "demo", "1"]).status).toBe(0);
  expect(factory(f, ["log", "demo"]).status).toBe(0);
  const text = fs.readFileSync(path.join(f.dir, "docs/features/demo/log.md"), "utf8");
  expect(text).toContain("| dispatch | 1 | implement | 1 | done |");
  expect(text).not.toContain("STUB-SUMMARY-TEXT-77");
  expect(text).not.toContain("PACKET-FILE-TEXT-31");
});

/** A fixture whose `origin` is a bare repository at <base>/acme/demo.git, and a gh stub. */
function withOrigin(branch = "work"): Fixture & { bare: string } {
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
const remoteHead = (f: { bare: string }, branch = "work"): string => spawnSync("git", ["--git-dir", f.bare, "rev-parse", "--verify", "-q", `refs/heads/${branch}`], { encoding: "utf8" }).stdout.trim();
const ghCalls = (f: Fixture): string[][] => {
  const file = path.join(f.stubDir, "gh.jsonl");
  return fs.existsSync(file) ? fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as string[]) : [];
};

test("E2E-49: commit without --no-push pushes the branch to origin; close pushes its commit too", () => {
  const f = withOrigin();
  stepOneChange(f);
  expect(factory(f, ["gate", "demo", "1"]).status).toBe(0);
  const c = factory(f, ["commit", "demo", "1"]);
  expect(c.status, c.text).toBe(0);
  expect(c.machine).toMatch(/committed [0-9a-f]+ and pushed$/);
  expect(remoteHead(f)).toBe(git(f.dir, "rev-parse", "HEAD").trim());
  const before = remoteHead(f);
  const close = factory(f, ["close", "demo"]);
  expect(close.status, close.text).toBe(0);
  expect(close.machine).toMatch(/and pushed$/);
  expect(remoteHead(f)).toBe(git(f.dir, "rev-parse", "HEAD").trim());
  expect(remoteHead(f)).not.toBe(before);
  expect(git(f.dir, "log", "-1", "--format=%s").trim()).toBe("chore(demo): factory events");
});

test("E2E-50: stop --pr pushes the branch and opens a draft pull request into develop; a second one updates it", () => {
  const f = withOrigin();
  const first = factory(f, ["stop", "demo", "task-failed-twice", "--pr"]);
  expect(first.status, first.text).toBe(0);
  expect(first.machine).toBe("FACTORY: stop OK task-failed-twice; opened draft pull request https://example.test/pull/7");
  expect(remoteHead(f)).toBe(git(f.dir, "rev-parse", "HEAD").trim());
  const [list, post] = ghCalls(f);
  expect(list[0]).toBe("api");
  expect(list[1]).toContain("repos/acme/demo/pulls?head=acme%3Awork&state=open");
  expect(post).toEqual(expect.arrayContaining(["--method", "POST", "repos/acme/demo/pulls", "base=develop", "head=work", "draft=true"]));
  const body = post.find((a) => a.startsWith("body=")) ?? "";
  expect(body).toContain("task-failed-twice");
  expect(body).toContain("steps: 0/2 done"); // the brief output
  expect(post.join(" ")).not.toMatch(/ready|merge/i);

  const second = factory(f, ["stop", "demo", "risk-review-failed", "--pr"]);
  expect(second.status, second.text).toBe(0);
  expect(second.machine).toBe("FACTORY: stop OK risk-review-failed; updated draft pull request #7");
  const all = ghCalls(f);
  expect(all.filter((a) => a.includes("POST"))).toHaveLength(1);
  const patch = all.find((a) => a.includes("PATCH")) ?? [];
  expect(patch).toEqual(expect.arrayContaining(["--method", "PATCH", "repos/acme/demo/pulls/7"]));
  const patched = patch.find((a) => a.startsWith("body=")) ?? "";
  expect(patched).toContain("task-failed-twice"); // the first section stays
  expect(patched).toContain("risk-review-failed");
  expectValidEvents(f);
});

test("E2E-51: stop --pr is refused on a protected branch or a detached HEAD, writes nothing and calls nothing; a gh failure is FAIL", () => {
  const f = withOrigin("main");
  const r = factory(f, ["stop", "demo", "task-failed-twice", "--pr"]);
  expect(r.machine).toBe("FACTORY: stop REFUSED protected-branch-main");
  expect(fs.existsSync(path.join(f.dir, ".run-logs/demo/stop.md"))).toBe(false);
  expect(ghCalls(f)).toEqual([]);
  const g = withOrigin();
  const bad = factory(g, ["stop", "demo", "task-failed-twice", "--pr"], { GH_FAIL: "1" });
  expect(bad.status).toBe(1);
  expect(bad.machine).toBe("FACTORY: stop FAIL gh-failed");
  expect(fs.existsSync(path.join(g.dir, ".run-logs/demo/stop.md"))).toBe(true);
  // Without --pr nothing is pushed and gh is never called.
  const h = withOrigin();
  expect(factory(h, ["stop", "demo", "task-failed-twice"]).status).toBe(0);
  expect(ghCalls(h)).toEqual([]);
  expect(remoteHead(h)).toBe("");
});

// ---- a failed step is always a stop with a draft pull request; resume, completion fix, log sources ----------------

const FAILING = { ...plan(TESTS_RED, IMPLEMENT), FIX_MECH: "FAIL" };

test("E2E-54: step --pr: a failed step writes its stop with the real token, pushes the branch and opens a draft pull request", () => {
  const f = withOrigin();
  const r = factory(f, ["step", "demo", "1", "--pr"], FAILING);
  expect(r.status, r.text).toBe(1);
  expect(r.machine).toBe("FACTORY: step FAIL task-failed-twice (opened draft pull request https://example.test/pull/7)");
  expect(fs.readFileSync(path.join(f.dir, ".run-logs/demo/stop.md"), "utf8")).toContain("Reason: task-failed-twice");
  expect(remoteHead(f)).toBe(git(f.dir, "rev-parse", "HEAD").trim());
  const post = ghCalls(f).find((a) => a.includes("POST")) ?? [];
  expect(post).toEqual(expect.arrayContaining(["base=develop", "head=work", "draft=true"]));
  expect(post.find((a) => a.startsWith("body=")) ?? "").toContain("task-failed-twice");
  expect(events(f).at(-1)).toMatchObject({ type: "stop", outcome: "task-failed-twice" });
  // --no-push turns the pull request off: nothing is pushed and gh is never called.
  const g = withOrigin();
  const quiet = factory(g, ["step", "demo", "1", "--pr", "--no-push"], FAILING);
  expect(quiet.machine).toBe("FACTORY: step FAIL task-failed-twice");
  expect(ghCalls(g)).toEqual([]);
  expect(remoteHead(g)).toBe("");
  // A pull request that cannot be opened does not hide the stop's own reason.
  const h = withOrigin();
  const broken = factory(h, ["step", "demo", "1", "--pr"], { ...FAILING, GH_FAIL: "1" });
  expect(broken.machine).toBe("FACTORY: step FAIL task-failed-twice (draft pull request not opened: gh-failed)");
});

test("E2E-55: step: a refusal after a worker has run is a stop (refused-<token>), a refusal before any worker stays plain", () => {
  const f = withOrigin();
  const outside = { station: "implement", write: { "src/a.ts": "export const a = 1;\n", "src/elsewhere.ts": "export const x = 1;\n" } };
  const r = factory(f, ["step", "demo", "1", "--pr"], plan(TESTS_RED, outside));
  expect(r.status, r.text).toBe(1);
  expect(r.machine).toMatch(/^FACTORY: step FAIL refused-path-outside-the-step \(opened draft pull request /);
  const stop = fs.readFileSync(path.join(f.dir, ".run-logs/demo/stop.md"), "utf8");
  expect(stop).toContain("Reason: refused-path-outside-the-step");
  expect(stop).toContain("src/elsewhere.ts");
  expect(subjects(f)).toEqual(["fixture"]);
  expect(ghCalls(f).some((a) => a.includes("POST"))).toBe(true);
  // Before any worker: plain REFUSED, no stop.
  const g = makeRepo("main");
  expect(factory(g, ["step", "demo", "1", "--pr"]).machine).toBe("FACTORY: step REFUSED protected-branch-main");
  expect(fs.existsSync(path.join(g.dir, ".run-logs/demo/stop.md"))).toBe(false);
});

test("E2E-56: step resumes with the recorded tests only while spec.md is the one the red check ran under; a revision runs the test author again", () => {
  const f = makeRepo();
  expect(factory(f, ["dispatch", "tests", "demo", "1"], plan(TESTS_RED)).status).toBe(0);
  expect(factory(f, ["red", "demo", "1"]).status).toBe(0);
  expect(String(events(f).find((e) => e.type === "red")?.detail)).toMatch(/spec=[0-9a-f]{64}$/);
  // The spec was revised after the blocked task (a new line in spec.md): the recorded red check no longer holds.
  write(f.dir, "docs/features/demo/spec.md", SPEC + "\nRevised after a blocked task.\n");
  const r = factory(f, ["step", "demo", "1", "--no-push"], plan(TESTS_RED, IMPLEMENT));
  expect(r.status, r.text).toBe(0);
  expect(stations(f)).toEqual(["tests", "tests", "implement"]);
  expect(events(f).filter((e) => e.type === "red").map((e) => e.outcome)).toEqual(["pass", "pass"]);
  expect(git(f.dir, "show", "--name-only", "--format=", "HEAD")).toContain("docs/features/demo/spec.md");
});

test("E2E-57: step removes a previous stop.md when it starts and keeps the stop events; close removes it too; briefs/ exists", () => {
  const f = makeRepo();
  expect(factory(f, ["stop", "demo", "old-reason"]).status).toBe(0);
  expect(fs.existsSync(path.join(f.dir, ".run-logs/demo/stop.md"))).toBe(true);
  const r = factory(f, ["step", "demo", "1", "--no-push"], plan(TESTS_RED, IMPLEMENT));
  expect(r.status, r.text).toBe(0);
  expect(fs.existsSync(path.join(f.dir, ".run-logs/demo/stop.md"))).toBe(false);
  expect(fs.statSync(path.join(f.dir, ".run-logs/demo/briefs")).isDirectory()).toBe(true);
  expect(events(f).filter((e) => e.type === "stop").map((e) => e.outcome)).toEqual(["old-reason"]);
  expect(factory(f, ["brief", "demo"]).text).toContain("open stops: none");
  // A stop that came after the last step (a completion stop) ends when close runs.
  expect(factory(f, ["stop", "demo", "feature-review-failed"]).status).toBe(0);
  expect(factory(f, ["close", "demo", "--no-push"]).status).toBe(0);
  expect(fs.existsSync(path.join(f.dir, ".run-logs/demo/stop.md"))).toBe(false);
  // A committed step is not run again and does not clear a stop.
  expect(factory(f, ["stop", "demo", "again"]).status).toBe(0);
  expect(factory(f, ["step", "demo", "1", "--no-push"]).machine).toBe("FACTORY: step OK already-done");
  expect(fs.existsSync(path.join(f.dir, ".run-logs/demo/stop.md"))).toBe(true);
});

test("E2E-58: step --fix makes a completion fix on a committed step: the next attempt, the gate, a fix commit with its own stage trailer", () => {
  const f = makeRepo();
  expect(factory(f, ["step", "demo", "1", "--no-push"], plan(TESTS_RED, IMPLEMENT)).status).toBe(0);
  write(f.dir, ".run-logs/demo/briefs/completion.txt", "the feature's e2e spec failed\n");
  const fixed = { station: "fix", write: { "src/a.ts": "export const a = 3;\n" } };
  const r = factory(f, ["step", "demo", "1", "--fix", ".run-logs/demo/briefs/completion.txt", "--no-push"], plan(fixed));
  expect(r.status, r.text).toBe(0);
  expect(r.machine).toMatch(/\(attempt 2\)$/);
  expect(stations(f).slice(-1)).toEqual(["fix"]);
  expect(calls(f).at(-1)?.[1]).toContain("Attempt: 2.");
  expect(calls(f).at(-1)?.[1]).toContain("Brief: .run-logs/demo/briefs/completion.txt");
  expect(subjects(f)[0]).toBe("fix(demo): step 1 completion fix");
  const message = git(f.dir, "log", "-1", "--format=%B");
  expect(message).toContain("Factory-Stage: completion-fix");
  expect(message).toContain("Factory-Step: demo/1");
  expect(message).toContain("Factory-Attempt: 2");
  expect(git(f.dir, "show", "HEAD:src/a.ts")).toContain("a = 3");
  // The next completion fix takes the next attempt number.
  write(f.dir, ".run-logs/demo/briefs/completion2.txt", "again\n");
  const again = factory(f, ["step", "demo", "1", "--fix", ".run-logs/demo/briefs/completion2.txt", "--no-push"], plan({ station: "fix", write: { "src/a.ts": "export const a = 4;\n" } }));
  expect(again.machine).toMatch(/\(attempt 3\)$/);
});

test("E2E-59: step --fix: a gate that fails stops with completion-fix-failed and a draft pull request; a fix outside the Step's files stops refused-path-outside-the-step", () => {
  const f = withOrigin();
  expect(factory(f, ["step", "demo", "1", "--no-push"], plan(TESTS_RED, IMPLEMENT)).status).toBe(0);
  write(f.dir, ".run-logs/demo/briefs/completion.txt", "failed\n");
  const bad = factory(f, ["step", "demo", "1", "--fix", ".run-logs/demo/briefs/completion.txt", "--pr"], { ...plan({ station: "fix", write: { "src/a.ts": "export const a = 9;\n" } }), FIX_MECH: "FAIL" });
  expect(bad.status).toBe(1);
  expect(bad.machine).toMatch(/^FACTORY: step FAIL completion-fix-failed \(opened draft pull request /);
  expect(stations(f).filter((s) => s === "fix")).toHaveLength(1); // no second attempt
  const g = withOrigin();
  expect(factory(g, ["step", "demo", "1", "--no-push"], plan(TESTS_RED, IMPLEMENT)).status).toBe(0);
  write(g.dir, ".run-logs/demo/briefs/completion.txt", "failed\n");
  const out = factory(g, ["step", "demo", "1", "--fix", ".run-logs/demo/briefs/completion.txt", "--pr"], plan({ station: "fix", write: { "src/other.ts": "export const o = 1;\n" } }));
  expect(out.machine).toMatch(/^FACTORY: step FAIL refused-path-outside-the-step \(opened draft pull request /);
  expect(ghCalls(g).some((a) => a.includes("POST"))).toBe(true);
  // A fix of a Step that does not exist is refused up front.
  expect(factory(g, ["step", "demo", "9", "--fix", ".run-logs/demo/briefs/completion.txt"]).machine).toMatch(/^FACTORY: step REFUSED no-step-9/);
});

test("E2E-60: log renders the DONE workers' decisions and deviations per Step and the orchestrator's completion.md; never a summary", () => {
  const f = makeRepo();
  const implement = { ...IMPLEMENT, report: { decisions: ["kept the helper private", "named it\nbuildThing"], deviations: ["none beyond the Step"] } };
  expect(factory(f, ["step", "demo", "1", "--no-push"], plan(TESTS_RED, implement)).status).toBe(0);
  write(f.dir, ".run-logs/demo/reports/implement-2-a1.json", JSON.stringify({ status: "BLOCKED", summary: "x", files: [], decisions: ["from a blocked report"] }));
  write(f.dir, ".run-logs/demo/completion.md", "## Summary\n\nAll steps done.\n\n## Manual checks pending\n\nE2E-09\n");
  expect(factory(f, ["close", "demo", "--no-push"]).status).toBe(0);
  const text = fs.readFileSync(path.join(f.dir, "docs/features/demo/log.md"), "utf8");
  expect(text).toContain("## Decisions and deviations\n\n### Step 1\n\n- Decision (implement a1): kept the helper private\n- Decision (implement a1): named it buildThing\n- Deviation (implement a1): none beyond the Step");
  expect(text).not.toContain("from a blocked report");
  expect(text).not.toContain("STUB-SUMMARY-TEXT-77");
  expect(text).toMatch(/\n## Completion\n\n### Summary\n\nAll steps done\.\n\n### Manual checks pending\n\nE2E-09\n$/);
  // Each section is one `## ` heading, so a consumer can cut it out by heading.
  expect(text.split("\n").filter((l) => l.startsWith("## "))).toEqual(["## Events", "## Steps", "## Decisions and deviations", "## Totals", "## Completion"]);
  expect(git(f.dir, "show", "--name-only", "--format=", "HEAD").trim().split("\n").sort()).toEqual(["docs/features/demo/events.jsonl", "docs/features/demo/log.md"]);
});

test("E2E-61: stop --pr on an open pull request clips the old body, never the newest section", () => {
  const f = withOrigin();
  expect(factory(f, ["stop", "demo", "first-reason", "--pr"]).status).toBe(0);
  write(f.stubDir, "gh-open.json", JSON.stringify([{ number: 7, body: "OLD-BODY-START " + "x".repeat(80_000) }]));
  const r = factory(f, ["stop", "demo", "newest-reason", "--pr"]);
  expect(r.status, r.text).toBe(0);
  const patch = ghCalls(f).find((a) => a.includes("PATCH")) ?? [];
  const body = patch.find((a) => a.startsWith("body=")) ?? "";
  expect(body.length).toBeLessThan(61_000);
  expect(body).toContain("OLD-BODY-START");
  expect(body).toContain("(cut)");
  expect(body).toContain("## Factory stop: newest-reason");
  expect(body.trimEnd().endsWith("```")).toBe(true); // the newest section's closing fence is there
});
