import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { needsServer } from "../scripts/needs-server";
import { validate, type Schema } from "../scripts/factory/schema";
import { listSteps, readStep } from "../scripts/factory/spec";
import { EVENT_SCHEMA, ROOT, calls, events, expectValidEvents, factory, git, makeRepo, stepOneChange, write } from "./support/factory-fixtures";

// The conveyor CLI (scripts/factory/), part 1: dispatch, red, gate, commit, the lock and the guards. Node only: no browser, no
// Next server. The fixtures (a throwaway git repository with stub workers) are in e2e/support/factory-fixtures.ts.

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
  // No report, only the rejected answers kept for inspection (one per try), each named in its fault event.
  expect(fs.readdirSync(path.join(f.dir, ".run-logs/demo/reports")).sort()).toEqual(["implement-1-a1.fault-1.json", "implement-1-a1.fault-2.json"]);
  expect(String(events(f)[1].detail)).toContain("implement-1-a1.fault-2.json");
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

test("E2E-16c: a [guard] new test may pass before the code; a passing non-guard still fails red; all-guard steps are OK", () => {
  const f = makeRepo();
  // A passing guard beside a failing non-guard: OK, the guard is reported and not counted as a failure.
  write(f.dir, "e2e/demo.spec.ts", 'test("E2E-01: first", () => {});\ntest("E2E-02: nothing loads it [guard] [passes]", () => {});\n');
  const ok = factory(f, ["red", "demo", "1"]);
  expect(ok.status, ok.text).toBe(0);
  expect(ok.machine).toMatch(/^FACTORY: red OK/);
  expect(ok.text).toContain("guard (already true): ");
  expect(ok.text).toContain("E2E-02: nothing loads it [guard] [passes]");
  // A passing non-guard still fails red, names itself, and the brief says how to mark a guard.
  write(f.dir, "e2e/demo.spec.ts", 'test("E2E-01: first", () => {});\ntest("E2E-02: guard [guard] [passes]", () => {});\ntest("E2E-03: plain [passes]", () => {});\n');
  const bad = factory(f, ["red", "demo", "1"]);
  expect(bad.status).toBe(1);
  expect(bad.machine).toMatch(/^FACTORY: red FAIL tests-pass-before-code .*E2E-03: plain \[passes\]/);
  expect(bad.machine).not.toContain("E2E-02");
  expect(bad.text).toContain("add `[guard]` to its title; a test of behaviour that passes before the code is a wrong test: rewrite it so it fails for the reason its row describes, never retitle it.");
  // Red recorded the guards of the step: title, spec file and whether each passed at red.
  const recorded = fs.readFileSync(path.join(f.dir, ".run-logs/demo/briefs/guards-1.md"), "utf8");
  expect(recorded).toContain('"title":"E2E-02: guard [guard] [passes]"');
  expect(recorded).toContain('"file":"e2e/demo.spec.ts"');
  expect(recorded).toContain('"passedAtRed":true');
  // Every new test is a guard: OK with the note, recorded as guards-only.
  write(f.dir, "e2e/demo.spec.ts", 'test("E2E-01: a [guard] [passes]", () => {});\ntest("E2E-02: b [guard] [passes]", () => {});\n');
  const only = factory(f, ["red", "demo", "1"]);
  expect(only.status, only.text).toBe(0);
  expect(only.text).toContain("every new test is a guard; nothing proves the change");
  const last = events(f).filter((e) => e.type === "red").pop();
  expect(last?.outcome).toBe("pass");
  expect(String(last?.detail)).toContain("guards-only");
  expectValidEvents(f);
});

test("E2E-16b: red judges only the tests this step added: an existing test that passes is a regression check", () => {
  const f = makeRepo();
  write(f.dir, "e2e/old.spec.ts", 'test("E2E-90: old [passes]", () => {});\n');
  git(f.dir, "add", "e2e/old.spec.ts");
  git(f.dir, "commit", "-q", "-m", "old spec");
  // One command runs the committed spec and the new one: the old test passes, the new ones fail.
  const spec = fs.readFileSync(path.join(f.dir, "docs/features/demo/spec.md"), "utf8");
  write(f.dir, "docs/features/demo/spec.md", spec.replace("npx playwright test e2e/demo.spec.ts", "npx playwright test e2e/demo.spec.ts e2e/old.spec.ts"));
  write(f.dir, "e2e/demo.spec.ts", 'test("E2E-01: first", () => {});\n');
  const mixed = factory(f, ["red", "demo", "1"]);
  expect(mixed.status, mixed.text).toBe(0);
  expect(mixed.machine).toMatch(/^FACTORY: red OK/);
  expect(mixed.text).toContain("regression checks (existing tests, not judged): 1");
  // A new test that passes fails red, naming it.
  write(f.dir, "e2e/demo.spec.ts", 'test("E2E-01: first", () => {});\ntest("E2E-02: second [passes]", () => {});\n');
  const bad = factory(f, ["red", "demo", "1"]);
  expect(bad.status).toBe(1);
  expect(bad.machine).toMatch(/^FACTORY: red FAIL tests-pass-before-code .*E2E-02: second \[passes\]/);
  expect(bad.machine).not.toContain("E2E-90");
  // Only existing tests ran: nothing new is proven.
  write(f.dir, "e2e/demo.spec.ts", "// no tests yet\n");
  const none = factory(f, ["red", "demo", "1"]);
  expect(none.machine).toMatch(/^FACTORY: red FAIL red-not-proven /);
});

test("E2E-16e: a guard that red sees twice (the Step lists its spec in two commands) is recorded once", () => {
  const f = makeRepo();
  const spec = fs.readFileSync(path.join(f.dir, "docs/features/demo/spec.md"), "utf8");
  write(f.dir, "docs/features/demo/spec.md", spec.replace("npx playwright test e2e/demo.spec.ts", "npx playwright test e2e/demo.spec.ts`, `npx playwright test e2e/demo.spec.ts"));
  write(f.dir, "e2e/demo.spec.ts", 'test("E2E-01: first", () => {});\ntest("E2E-02: absent [guard] [passes]", () => {});\n');
  const r = factory(f, ["red", "demo", "1"]);
  expect(r.status, r.text).toBe(0);
  const recorded = fs.readFileSync(path.join(f.dir, ".run-logs/demo/briefs/guards-1.md"), "utf8");
  expect(recorded.match(/^GUARD /gm)).toHaveLength(1);
});

test("E2E-16f: red runs typecheck first: a type error in a new test file is tests-do-not-typecheck, one outside the tests is only reported", () => {
  const f = makeRepo();
  const pkg = JSON.parse(fs.readFileSync(path.join(f.dir, "package.json"), "utf8"));
  pkg.scripts.typecheck = "node tools/tc.js";
  write(f.dir, "package.json", JSON.stringify(pkg));
  write(f.dir, "tools/tc.js", 'const fs = require("fs"); const o = fs.existsSync("tc.out") ? fs.readFileSync("tc.out", "utf8") : ""; process.stdout.write(o); process.exit(o ? 2 : 0);\n');
  git(f.dir, "add", "package.json", "tools");
  git(f.dir, "commit", "-q", "-m", "typecheck script");
  write(f.dir, "e2e/demo.spec.ts", 'test("E2E-01: first", () => {});\n');
  // A type error in a test file the step added: red fails with its own reason, before any test runs.
  write(f.dir, "tc.out", "e2e/demo.spec.ts(1,7): error TS2322: Type 'string' is not assignable to type 'number'.\n");
  const bad = factory(f, ["red", "demo", "1"]);
  expect(bad.status).toBe(1);
  expect(bad.machine).toMatch(/^FACTORY: red FAIL tests-do-not-typecheck e2e\/demo\.spec\.ts\(1,7\): error TS2322/);
  // A type error only in a file that is not the step's test: reported, red goes on.
  write(f.dir, "tc.out", "src/b.ts(1,7): error TS2322: Type 'string' is not assignable to type 'number'.\n");
  const ok = factory(f, ["red", "demo", "1"]);
  expect(ok.status, ok.text).toBe(0);
  expect(ok.text).toContain("WARNING type error outside the step's test files");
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
  expect(validate({ ...good, type: "completion", station: null, outcome: "e2e-fix" }, EVENT_SCHEMA)).toEqual([]);
  expect(validate({ ...good, type: "wait" }, EVENT_SCHEMA)).not.toEqual([]);
  expect(validate({ ...good, ts: "yesterday" }, EVENT_SCHEMA)).not.toEqual([]);
  const { detail: _detail, ...missing } = good;
  expect(validate(missing, EVENT_SCHEMA)).not.toEqual([]);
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

test("E2E-31: playwright skips its web server only for a run that names nothing but node-only specs, exactly", () => {
  const run = (...a: string[]): boolean => needsServer(["node", "playwright", ...a]);
  expect(run("test", "e2e/factory-conveyor.spec.ts")).toBe(false);
  expect(run("test", "e2e/factory-step.spec.ts", "e2e/factory-stop.spec.ts")).toBe(false);
  expect(run("test", "e2e/factory-review-run.spec.ts", "e2e/factory-completion.spec.ts", "e2e/factory-thermos-fix.spec.ts")).toBe(false);
  expect(run("test", "e2e/factory-conveyor.spec.ts", "factory-step.spec.ts", "./e2e/factory-stop.spec.ts")).toBe(false);
  expect(run("test", "factory-conveyor.spec.ts", "--reporter=list")).toBe(false);
  expect(run("test", "./e2e/factory-conveyor.spec.ts")).toBe(false);
  expect(run("test")).toBe(true);
  expect(run("test", "e2e/factory-conveyor.spec.ts", "e2e/admin.spec.ts")).toBe(true);
  expect(run("test", "e2e/other-factory-conveyor.spec.ts")).toBe(true);
  expect(run("test", "e2e/factory-conveyor.spec.ts", "-g", "E2E-01")).toBe(true); // a stray word keeps the server
  expect(run("test", "conveyor")).toBe(true);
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

test("E2E-93: a goal's events file the conveyor wrote while the Step ran is not outside the Step and rides along with its commit", () => {
  const f = makeRepo();
  stepOneChange(f);
  write(f.dir, "docs/requirements/demo-goal-events.jsonl", '{"type":"completion"}\n');
  expect(factory(f, ["gate", "demo", "1"]).status).toBe(0);
  const r = factory(f, ["commit", "demo", "1", "--no-push"]);
  expect(r.status, r.text).toBe(0);
  const names = git(f.dir, "show", "--name-only", "--format=", "HEAD").split("\n").filter(Boolean);
  expect(names).toContain("docs/requirements/demo-goal-events.jsonl");
  // Any other requirements file is still outside the Step.
  write(f.dir, "src/b.ts", "export const b = 9;\n");
  write(f.dir, "docs/requirements/demo-goal.md", "not the events file\n");
  expect(factory(f, ["gate", "demo", "2"]).status).toBe(0);
  expect(factory(f, ["commit", "demo", "2", "--no-push"]).machine).toMatch(/^FACTORY: commit REFUSED path-outside-the-step docs\/requirements\/demo-goal\.md/);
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

test("E2E-36b: a step packet older than spec.md is written again before a dispatch; a fresh one is kept", () => {
  const f = makeRepo();
  const packet = path.join(f.dir, ".run-logs/demo/step-1.md");
  const spec = path.join(f.dir, "docs/features/demo/spec.md");
  write(f.dir, ".run-logs/demo/step-1.md", "fresh packet\n");
  fs.utimesSync(spec, new Date(Date.now() - 60_000), new Date(Date.now() - 60_000));
  expect(factory(f, ["dispatch", "implement", "demo", "1"]).status).toBe(0);
  expect(fs.readFileSync(packet, "utf8")).toBe("fresh packet\n");
  // The spec changes after the packet was written (a revision or a review-driven change): the packet is stale.
  fs.utimesSync(packet, new Date(Date.now() - 60_000), new Date(Date.now() - 60_000));
  fs.utimesSync(spec, new Date(), new Date());
  const r = factory(f, ["dispatch", "implement", "demo", "1"]);
  expect(r.status, r.text).toBe(0);
  expect(r.text).toContain("is older than the spec: running step:packet");
  expect(fs.readFileSync(packet, "utf8")).toContain("PACKET-FILE-TEXT-31");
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

// ---- run-2 lessons: templated titles, serial files, and the hook that keeps the conveyor from being cut off or raced ----

test("E2E-90: a test whose title is a template literal in HEAD is a regression check in a later step, not a new test", () => {
  const f = makeRepo();
  write(f.dir, "e2e/demo.spec.ts", "const label = 'alpha';\ntest(`E2E-05: outline row (${label}) [passes]`, () => {});\n");
  git(f.dir, "add", "e2e/demo.spec.ts");
  git(f.dir, "commit", "-q", "-m", "an earlier step's outline test");
  write(f.dir, "e2e/demo.spec.ts", "const label = 'alpha';\ntest(`E2E-05: outline row (${label}) [passes]`, () => {});\ntest(\"E2E-06: new row\", () => {});\n");
  const r = factory(f, ["red", "demo", "1"]);
  expect(r.status, r.text).toBe(0);
  expect(r.machine).toMatch(/^FACTORY: red OK every new test fails \(1 new test\(s\), 1 regression check\(s\) ignored\)/);
  expect(r.text).not.toContain("PASSES before the code");
  // A template that starts with a placeholder (or any non-title string) declares no pattern: a new test it would match stays new.
  const g = makeRepo();
  write(g.dir, "e2e/demo.spec.ts", "const rows = [['01', 'a']];\nfor (const [id, name] of rows) test(`${id}: row ${name} [passes]`, () => {});\nconst note = `E2E-${1}: anything at all [passes]`;\n");
  git(g.dir, "add", "e2e/demo.spec.ts");
  git(g.dir, "commit", "-q", "-m", "an earlier step's loop");
  write(g.dir, "e2e/demo.spec.ts", "const rows = [['01', 'a']];\nfor (const [id, name] of rows) test(`${id}: row ${name} [passes]`, () => {});\nconst note = `E2E-${1}: anything at all [passes]`;\ntest(\"E2E-07: anything at all [passes]\", () => {});\n");
  const bad = factory(g, ["red", "demo", "1"]);
  expect(bad.machine).toMatch(/^FACTORY: red FAIL tests-pass-before-code .*E2E-07: anything at all/);
});

test("E2E-91: in a serial spec file a new test skipped after the first failure is run alone and judged by that run", () => {
  const f = makeRepo();
  const serial = 'test.describe.configure({ mode: "serial" });\n';
  write(f.dir, "e2e/demo.spec.ts", serial + 'test("E2E-01: first", () => {});\ntest("E2E-02: second", () => {});\n');
  const ok = factory(f, ["red", "demo", "1"]);
  expect(ok.status, ok.text).toBe(0);
  expect(ok.text).toContain("E2E-02: second was skipped; run alone -> unexpected");
  expect(ok.machine).toMatch(/^FACTORY: red OK every new test fails \(2 new test\(s\)/);
  // Run alone, a skipped test that passes is a test that passes before the code.
  write(f.dir, "e2e/demo.spec.ts", serial + 'test("E2E-01: first", () => {});\ntest("E2E-02: second [passes]", () => {});\n');
  const bad = factory(f, ["red", "demo", "1"]);
  expect(bad.status).toBe(1);
  expect(bad.machine).toMatch(/^FACTORY: red FAIL tests-pass-before-code .*E2E-02: second \[passes\]/);
});

function hook(payload: Record<string, unknown>, projectDir: string, wrap = ""): { status: number | null; stderr: string } {
  const guard = path.join(ROOT, "scripts/guard-bash.sh");
  const run = wrap === "" ? spawnSync("bash", [guard], { input: JSON.stringify(payload), encoding: "utf8", env: { ...process.env, CLAUDE_PROJECT_DIR: projectDir } })
    : spawnSync("bash", ["-c", wrap.replace("GUARD", `bash '${guard}'`)], { input: JSON.stringify(payload), encoding: "utf8", env: { ...process.env, CLAUDE_PROJECT_DIR: projectDir } });
  return { status: run.status, stderr: run.stderr };
}

test("E2E-92: the hook keeps long conveyor commands in the background, out of timeout, and keeps builds and tests off a running conveyor", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "factory-hook-"));
  const bash = (command: string, extra: Record<string, unknown> = {}) => hook({ tool_name: "Bash", tool_input: { command, ...extra } }, dir);
  expect(bash("timeout 600 npm run factory -- step demo 2 --pr").stderr).toContain("must not run under 'timeout'");
  expect(bash("npm run factory -- step demo 2 --pr").status).toBe(2);
  expect(bash("npm run factory -- revise demo --brief r.json").status).toBe(2);
  expect(bash("npm run -s factory -- step demo 2").status).toBe(2);
  expect(bash("npm run factory step demo 2").status).toBe(2);
  expect(bash("npm run factory -- complete demo --verify --pr").status).toBe(2);
  expect(bash("npm run factory -- step demo 2 --pr", { run_in_background: true }).status).toBe(0);
  expect(bash("npm run factory -- complete demo --finish").status).toBe(0);
  expect(bash("npm run factory -- brief demo").status).toBe(0);
  // No conveyor running: builds and tests are allowed.
  expect(bash("npx playwright test e2e/a.spec.ts").status).toBe(0);
  // A live conveyor holds the lock: a build or a test run beside it is refused; other commands are not.
  const sleeper = spawn("sleep", ["30"]);
  try {
    write(dir, ".run-logs/factory.lock", String(sleeper.pid));
    for (const c of ["npx playwright test e2e/a.spec.ts", "npm run build", "npm run -s verify -- npm run build", "npx next build", "npm run check:task -- demo 1"]) {
      const r = bash(c);
      expect(r.status, c).toBe(2);
      expect(r.stderr).toContain(`the conveyor is running (pid ${sleeper.pid}`);
    }
    expect(bash("npm run typecheck").status).toBe(0);
    // Only a build or a test run at the command's own position counts: prose that names one does not.
    expect(bash('git commit -m "fix playwright test config"').status).toBe(0);
    expect(bash('grep -rn "next build" docs').status).toBe(0);
    expect(bash("node_modules/.bin/playwright test e2e/a.spec.ts").status).toBe(2);
    // The conveyor's own workers (its descendants) may run tests while it holds the lock.
    const child = hook({ tool_name: "Bash", tool_input: { command: "npx playwright test e2e/a.spec.ts" } }, dir, `echo $$ > '${path.join(dir, ".run-logs/factory.lock")}'; GUARD`);
    expect(child.status, child.stderr).toBe(0);
  } finally {
    sleeper.kill();
  }
  // A lock whose pid is gone is no conveyor.
  write(dir, ".run-logs/factory.lock", "999999");
  expect(bash("npm run build").status).toBe(0);
});
