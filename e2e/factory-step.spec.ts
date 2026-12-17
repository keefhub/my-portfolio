import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { FAILING, briefParts, IMPLEMENT, SPEC, TESTS_GREEN, TESTS_RED, calls, events, expectValidEvents, factory, ghCalls, git, makeRepo, plan, remoteHead, stations, subjects, withOrigin, write } from "./support/factory-fixtures";
import { ruleText } from "../scripts/factory/planCorrection";

// The conveyor CLI (scripts/factory/), part 2: `step` (one task end to end, resume, the completion fix), `revise`, `discard` and
// `check-tree`. Node only: no browser, no Next server.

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

test("E2E-40d: step sends a test author whose tests do not typecheck back with the tsc output as the brief", () => {
  const f = makeRepo();
  const pkg = JSON.parse(fs.readFileSync(path.join(f.dir, "package.json"), "utf8"));
  pkg.scripts.typecheck = "node tools/tc.js";
  write(f.dir, "package.json", JSON.stringify(pkg));
  write(f.dir, "tools/tc.js", 'const fs = require("fs"); const t = fs.existsSync("e2e/demo.spec.ts") ? fs.readFileSync("e2e/demo.spec.ts", "utf8") : ""; if (t.includes("TYPEBAD")) { console.log("e2e/demo.spec.ts(1,1): error TS2322: bad"); process.exit(2); }\n');
  git(f.dir, "add", "package.json", "tools");
  git(f.dir, "commit", "-q", "-m", "typecheck script");
  const bad = { station: "tests", attempt: 1, write: { "e2e/demo.spec.ts": 'test("E2E-01: a", () => {}); // TYPEBAD\n' } };
  const r = factory(f, ["step", "demo", "1", "--no-push"], plan(bad, { ...TESTS_RED, attempt: 2 }, IMPLEMENT));
  expect(r.status, r.text).toBe(0);
  expect(stations(f)).toEqual(["tests", "tests", "implement"]);
  expect(calls(f)[1][1]).toContain(".run-logs/demo/briefs/red-1-a1.md");
  expect(fs.readFileSync(path.join(f.dir, ".run-logs/demo/briefs/red-1-a1.md"), "utf8")).toContain("tests-do-not-typecheck");
});

test("E2E-40b: a rerun after tests-not-red keeps the earlier reports, judges red on the tree first and continues at attempt 3", () => {
  const f = makeRepo();
  expect(factory(f, ["step", "demo", "1", "--no-push"], plan(TESTS_GREEN, IMPLEMENT)).machine).toBe("FACTORY: step FAIL tests-not-red");
  expect(fs.existsSync(path.join(f.dir, ".run-logs/demo/reports/tests-1-a1.json"))).toBe(true);
  expect(fs.existsSync(path.join(f.dir, ".run-logs/demo/reports/tests-1-a2.json"))).toBe(true);
  // Rerun: the stop is cleared, red still fails on the tree, so the test author runs as attempt 3 (never over a report).
  const again = factory(f, ["step", "demo", "1", "--no-push"], plan(TESTS_RED, IMPLEMENT));
  expect(again.status, again.text).toBe(0);
  expect(stations(f)).toEqual(["tests", "tests", "tests", "implement"]);
  expect(calls(f)[2][1]).toContain("Attempt: 3.");
  expect(fs.existsSync(path.join(f.dir, ".run-logs/demo/stop.md"))).toBe(false);
});

test("E2E-40c: a rerun whose tests already fail on the tree writes no tests again", () => {
  const f = makeRepo();
  expect(factory(f, ["step", "demo", "1", "--no-push"], plan(TESTS_GREEN, IMPLEMENT)).machine).toBe("FACTORY: step FAIL tests-not-red");
  write(f.dir, "e2e/demo.spec.ts", 'test("E2E-01: a", () => {});\n'); // the owner fixed the tests by hand
  const again = factory(f, ["step", "demo", "1", "--no-push"], plan(IMPLEMENT));
  expect(again.status, again.text).toBe(0);
  expect(stations(f)).toEqual(["tests", "tests", "implement"]);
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

test("E2E-51b: step: the risk review gets the Step's diff and untracked files in an input brief and must list it in read; without it the step stops review-incomplete", () => {
  const f = makeRepo();
  const ok = factory(f, ["step", "demo", "2", "--no-push"], { ...plan({ station: "tests", write: { "e2e/demo2.spec.ts": 'test("E2E-02: b", () => {});\n' } }, { station: "implement", write: { "src/b.ts": "export const b = 2;\n"} }), FIX_TIER: "high" });
  expect(ok.status, ok.text).toBe(0);
  const riskCall = calls(f).find((a) => a[1].includes("Factory station: risk-review.")) as string[];
  expect(riskCall[1]).toContain("Brief: .run-logs/demo/briefs/risk-review-2-input.md");
  expect(riskCall[1]).toContain("Do not try to run git");
  const brief = briefParts(f, ".run-logs/demo/briefs/risk-review-2-input.md");
  const input = brief.all;
  expect(brief.parts).toHaveLength(1);
  expect(input).toContain("+export const b = 2;");
  expect(input).toContain("Untracked file e2e/demo2.spec.ts"); // an untracked file of the Step, in full
  expect(input).toContain("E2E-02: b");
  expect(brief.index).toContain(".run-logs/demo/gate-2.json");
  // A large diff is split over several parts of at most 60 KB.
  const h = makeRepo();
  const bigText = Array.from({ length: 3500 }, (_, i) => `export const w${i} = ${i};`).join("\n") + "\n";
  const big = factory(h, ["step", "demo", "2", "--no-push"], { ...plan({ station: "tests", write: { "e2e/demo2.spec.ts": 'test("E2E-02: b", () => {});\n' } }, { station: "implement", write: { "src/b.ts": bigText } }), FIX_TIER: "high" });
  expect(big.status, big.text).toBe(0);
  const bb = briefParts(h, ".run-logs/demo/briefs/risk-review-2-input.md");
  expect(bb.parts.length).toBeGreaterThanOrEqual(2);
  for (const p of bb.parts) expect(p.bytes).toBeLessThanOrEqual(60_000);
  const g = makeRepo();
  const miss = factory(g, ["step", "demo", "2", "--no-push"], { ...plan({ station: "tests", write: { "e2e/demo2.spec.ts": 'test("E2E-02: b", () => {});\n' } }, { station: "implement", write: { "src/b.ts": "export const b = 2;\n" } }), FIX_TIER: "high", STUB_SKIPPART: "1" });
  expect(miss.machine).toBe("FACTORY: step FAIL review-incomplete"); // the index alone is not enough
  const g2 = makeRepo();
  const bad = factory(g2, ["step", "demo", "2", "--no-push"], { ...plan({ station: "tests", write: { "e2e/demo2.spec.ts": 'test("E2E-02: b", () => {});\n' } }, { station: "implement", write: { "src/b.ts": "export const b = 2;\n" } }), FIX_TIER: "high", STUB_NOREAD: "1" });
  expect(bad.status, bad.text).toBe(1);
  expect(bad.machine).toBe("FACTORY: step FAIL review-incomplete");
  expect(stations(g2).filter((s) => s === "risk-review")).toHaveLength(2);
  expect(subjects(g2)).not.toContain("feat(demo): step 2 Change the other thing");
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
  expect(factory(f, ["stop", "demo", "tests-not-red"]).status).toBe(0);
  expect(fs.existsSync(path.join(f.dir, ".run-logs/demo/stop.md"))).toBe(true);
  const r = factory(f, ["step", "demo", "1", "--no-push"], plan(TESTS_RED, IMPLEMENT));
  expect(r.status, r.text).toBe(0);
  expect(fs.existsSync(path.join(f.dir, ".run-logs/demo/stop.md"))).toBe(false);
  expect(fs.statSync(path.join(f.dir, ".run-logs/demo/briefs")).isDirectory()).toBe(true);
  expect(events(f).filter((e) => e.type === "stop").map((e) => e.outcome)).toEqual(["tests-not-red"]);
  expect(factory(f, ["brief", "demo"]).text).toContain("open stops: none");
  // A stop that came after the last step (a completion stop) ends when close runs.
  expect(factory(f, ["stop", "demo", "feature-review-failed"]).status).toBe(0);
  expect(factory(f, ["close", "demo", "--no-push"]).status).toBe(0);
  expect(fs.existsSync(path.join(f.dir, ".run-logs/demo/stop.md"))).toBe(false);
  // A committed step is not run again and does not clear a stop.
  expect(factory(f, ["stop", "demo", "station-fault"]).status).toBe(0);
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

// ---- discard, check-tree and revise: the owner's work is never touched ---------------------------------------------

const runLogs = (f: { dir: string }, sub = ""): string[] => {
  const d = path.join(f.dir, ".run-logs/demo", sub);
  return fs.existsSync(d) ? fs.readdirSync(d).sort() : [];
};

test("E2E-62: discard refuses, before changing anything, when a path outside the step's manifest is dirty (the owner's story, an unrelated edit)", () => {
  const f = makeRepo();
  write(f.dir, "docs/features/demo/story.md", "the owner's story\n"); // untracked, in no manifest
  write(f.dir, "README.md", "an unrelated edit\n"); // tracked, in no manifest
  write(f.dir, "src/a.ts", "export const a = 1;\n"); // step 1's own file
  write(f.dir, ".run-logs/demo/reports/implement-1-a1.json", "{}");
  const r = factory(f, ["discard", "demo", "1"]);
  expect(r.status, r.text).toBe(2);
  expect(r.machine).toBe("FACTORY: discard REFUSED dirty-outside-the-step");
  expect(r.text).toContain("kept (not step 1's): untracked docs/features/demo/story.md");
  expect(r.text).toContain("kept (not step 1's): M README.md");
  expect(fs.readFileSync(path.join(f.dir, "docs/features/demo/story.md"), "utf8")).toBe("the owner's story\n");
  expect(fs.readFileSync(path.join(f.dir, "README.md"), "utf8")).toBe("an unrelated edit\n");
  expect(fs.existsSync(path.join(f.dir, "src/a.ts"))).toBe(true); // nothing was changed, the step's own file included
  expect(runLogs(f, "reports")).toEqual(["implement-1-a1.json"]);
});

test("E2E-63: discard restores or removes only the step's manifest paths and deletes only that step's own run-log files", () => {
  const f = makeRepo();
  write(f.dir, "src/a.ts", "export const a = 1;\n"); // added to the index: staged-new
  git(f.dir, "add", "src/a.ts");
  write(f.dir, "src/a.ts", "export const a = 2;\n"); // and changed again after
  write(f.dir, "e2e/demo.spec.ts", 'test("E2E-01: a", () => {});\n'); // untracked, named by the step
  write(f.dir, "docs/features/demo/events.jsonl", "{}\n"); // the factory's own bookkeeping: left alone
  for (const rel of ["reports/tests-1-a1.json", "reports/implement-1-a1.json", "reports/fix-1-a2.json", "reports/risk-review-1-a1.json", "reports/implement-2-a1.json", "reports/tests-11-a1.json", "reports/feature-review-feature-a1.json", "gate-1.json", "gate-2.json", "step-1.md", "step-2.md", "briefs/red-1-a1.md", "briefs/fix-1-a2.md", "briefs/stop-detail-1.md", "briefs/stop-detail-2.md", "briefs/completion.txt", "completion.md", "run-id"]) {
    write(f.dir, `.run-logs/demo/${rel}`, "x\n");
  }
  const r = factory(f, ["discard", "demo", "1"]);
  expect(r.status, r.text).toBe(0);
  expect(r.machine).toMatch(/^FACTORY: discard OK step 1: 0 restored, 2 removed, 9 run-log file\(s\) deleted$/);
  expect(r.text).toContain("removed src/a.ts");
  expect(r.text).toContain("removed e2e/demo.spec.ts");
  expect(fs.existsSync(path.join(f.dir, "src/a.ts"))).toBe(false);
  expect(fs.existsSync(path.join(f.dir, "e2e/demo.spec.ts"))).toBe(false);
  expect(git(f.dir, "status", "--porcelain").trim()).toBe("?? docs/features/demo/events.jsonl");
  expect(runLogs(f, "reports")).toEqual(["feature-review-feature-a1.json", "implement-2-a1.json", "tests-11-a1.json"]);
  expect(runLogs(f, "briefs")).toEqual(["completion.txt", "stop-detail-2.md"]);
  expect(runLogs(f)).toEqual(expect.arrayContaining(["completion.md", "gate-2.json", "run-id", "step-2.md"]));
  expect(runLogs(f)).not.toContain("gate-1.json");
  expect(runLogs(f)).not.toContain("step-1.md");
  // A tracked file the step changed goes back to HEAD. Another step's file is not step 1's to discard.
  write(f.dir, "src/b.ts", "export const b = 99;\n");
  expect(factory(f, ["discard", "demo", "1"]).machine).toBe("FACTORY: discard REFUSED dirty-outside-the-step");
  expect(fs.readFileSync(path.join(f.dir, "src/b.ts"), "utf8")).toBe("export const b = 99;\n");
  const h = factory(f, ["discard", "demo", "2"]);
  expect(h.machine).toMatch(/^FACTORY: discard OK step 2: 1 restored, 0 removed, /);
  expect(fs.readFileSync(path.join(f.dir, "src/b.ts"), "utf8")).toBe("export const b = 1;\n");
});

test("E2E-64: discard is refused on a protected branch, a detached HEAD, a bad or unknown step; a clean tree is a no-op", () => {
  const f = makeRepo("main");
  expect(factory(f, ["discard", "demo", "1"]).machine).toBe("FACTORY: discard REFUSED protected-branch-main");
  const g = makeRepo();
  expect(factory(g, ["discard", "demo", "x"]).machine).toBe("FACTORY: discard REFUSED bad-step");
  expect(factory(g, ["discard", "demo", "9"]).machine).toMatch(/^FACTORY: discard REFUSED no-step-9/);
  expect(factory(g, ["discard", "demo"]).machine).toBe("FACTORY: discard REFUSED bad-step");
  expect(factory(g, ["discard", "demo", "1"]).machine).toBe("FACTORY: discard OK step 1: 0 restored, 0 removed, 0 run-log file(s) deleted");
  // `current` is the first step with no commit.
  write(g.dir, "src/a.ts", "export const a = 1;\n");
  expect(factory(g, ["discard", "demo", "current"]).machine).toMatch(/^FACTORY: discard OK step 1: 0 restored, 1 removed/);
  git(g.dir, "checkout", "-q", "--detach");
  expect(factory(g, ["discard", "demo", "1"]).machine).toBe("FACTORY: discard REFUSED detached-head");
});

test("E2E-65: check-tree is OK for bookkeeping and the unfinished step's own work, and REFUSED dirty-tree (with a detail file) for anything else", () => {
  const f = makeRepo();
  expect(factory(f, ["check-tree", "demo"]).machine).toBe("FACTORY: check-tree OK clean");
  // A resume: only the factory's own files are dirty between steps.
  write(f.dir, "docs/features/demo/events.jsonl", "{}\n");
  write(f.dir, "docs/features/demo/log.md", "# log\n");
  write(f.dir, "next-env.d.ts", "// generated\n");
  expect(factory(f, ["check-tree", "demo"]).machine).toBe("FACTORY: check-tree OK clean");
  // The unfinished step's own work is a stopped or dead run that `step` resumes.
  write(f.dir, "src/a.ts", "export const a = 1;\n");
  const resumable = factory(f, ["check-tree", "demo"]);
  expect(resumable.machine).toBe("FACTORY: check-tree OK clean apart from the work of step 1");
  // The owner's files are not the factory's.
  write(f.dir, "README.md", "owner edit\n");
  write(f.dir, "docs/features/demo/story.md", "story\n");
  const dirty = factory(f, ["check-tree", "demo"]);
  expect(dirty.status).toBe(2);
  expect(dirty.machine).toBe("FACTORY: check-tree REFUSED dirty-tree");
  expect(dirty.text).toContain("dirty: M README.md");
  expect(dirty.text).toContain("dirty: untracked docs/features/demo/story.md");
  expect(dirty.text).not.toContain("src/a.ts");
  const detail = fs.readFileSync(path.join(f.dir, ".run-logs/demo/briefs/dirty-tree.md"), "utf8");
  expect(detail).toContain("README.md");
  expect(detail).not.toContain("events.jsonl");
  // Step 1 committed: its files are no longer "its own work", step 2's are.
  const g = makeRepo();
  expect(factory(g, ["step", "demo", "1", "--no-push"], plan(TESTS_RED, IMPLEMENT)).status).toBe(0);
  write(g.dir, "src/a.ts", "export const a = 5;\n");
  expect(factory(g, ["check-tree", "demo"]).machine).toBe("FACTORY: check-tree REFUSED dirty-tree");
  write(g.dir, "src/a.ts", "export const a = 1;\n");
  write(g.dir, "src/b.ts", "export const b = 5;\n");
  expect(factory(g, ["check-tree", "demo"]).machine).toBe("FACTORY: check-tree OK clean apart from the work of step 2");
});

// A rule revision changes the spec before Section 8; a plan correction changes only Section 8 (planCorrection.ts).
const REVISE = { station: "spec-revise", write: { "docs/features/demo/spec.md": SPEC.replace("Do the thing.", "Do the thing, and say what it means.") } };
const CORRECT = { station: "spec-revise", write: { "docs/features/demo/spec.md": SPEC.replace("`src/a.ts` does it.", "`src/a.ts` does it, as Step 1 means.") } };
const SPEC_PATH = "docs/features/demo/spec.md";
const BLOCKED_IMPLEMENT = { station: "implement", status: "BLOCKED", write: { "src/a.ts": "export const a = 0;\n" } };
const BLOCKED_REPORT = ".run-logs/demo/reports/implement-1-a1.json";

test("E2E-66: revise: a BLOCKED step gets one spec revision, committed by path, and its work discarded; the same step then runs again", () => {
  const f = makeRepo();
  const blocked = factory(f, ["step", "demo", "1", "--no-push"], plan(TESTS_RED, BLOCKED_IMPLEMENT));
  expect(blocked.status, blocked.text).toBe(3);
  expect(blocked.text).toContain(BLOCKED_REPORT);
  const r = factory(f, ["revise", "demo", "--brief", BLOCKED_REPORT, "--no-push"], plan(REVISE));
  expect(r.status, r.text).toBe(0);
  expect(r.machine).toMatch(/^FACTORY: revise OK revision 1\/2 committed [0-9a-f]+; step 1 discarded \(not pushed\)$/);
  const last = calls(f).at(-1) as string[];
  expect(last[1]).toContain("Factory station: spec-revise.");
  expect(last[1]).toContain("Brief: .run-logs/demo/briefs/spec-revise-a1.md");
  const reviseBrief = fs.readFileSync(path.join(f.dir, ".run-logs/demo/briefs/spec-revise-a1.md"), "utf8");
  expect(reviseBrief).toContain(BLOCKED_REPORT);
  expect(reviseBrief).toContain("plan correction");
  expect(reviseBrief).not.toContain("rule revisions are used up");
  expect(subjects(f)[0]).toBe("docs(demo): revise the spec after a blocked task");
  expect(git(f.dir, "show", "--name-only", "--format=", "HEAD").trim()).toBe("docs/features/demo/spec.md");
  expect(git(f.dir, "log", "-1", "--format=%B")).toContain("Factory-Stage: revise");
  // The blocked step's work and run-log files are gone (the spec reviser's own report stays).
  expect(fs.existsSync(path.join(f.dir, "src/a.ts"))).toBe(false);
  expect(fs.existsSync(path.join(f.dir, "e2e/demo.spec.ts"))).toBe(false);
  expect(runLogs(f, "reports")).toEqual(["spec-revise-feature-a1.json", "superseded"]);
  // The blocked worker's reports were kept, not lost, and the output says where.
  expect(runLogs(f, "reports/superseded")).toEqual(["implement-1-a1.r1.json", "tests-1-a1.r1.json"]);
  expect(JSON.parse(fs.readFileSync(path.join(f.dir, ".run-logs/demo/reports/superseded/implement-1-a1.r1.json"), "utf8")).status).toBe("BLOCKED");
  expect(r.text).toContain("reports/superseded/<name>.r1.json");
  expect(factory(f, ["brief", "demo"]).text).toContain("spec revisions 1/2, plan corrections 0/3");
  const again = factory(f, ["step", "demo", "1", "--no-push"], plan(TESTS_RED, IMPLEMENT));
  expect(again.status, again.text).toBe(0);
  expect(stations(f).slice(-2)).toEqual(["tests", "implement"]); // the tests were written again
  // The rerun wrote a1 fresh (DONE), and the superseded copies are untouched.
  const fresh = JSON.parse(fs.readFileSync(path.join(f.dir, ".run-logs/demo/reports/implement-1-a1.json"), "utf8")) as { status: string };
  expect(fresh.status).toBe("DONE");
  expect(JSON.parse(fs.readFileSync(path.join(f.dir, ".run-logs/demo/reports/superseded/implement-1-a1.r1.json"), "utf8")).status).toBe("BLOCKED");
});

test("E2E-88: gate and step print each WARN line of check:task, and the risk review's index lists them under Gate warnings", () => {
  const f = makeRepo();
  const warn = "W1 first thing|W2 second thing";
  const r = factory(f, ["step", "demo", "1", "--no-push"], { ...plan(TESTS_RED, IMPLEMENT), FIX_TIER: "high", FIX_WARN: warn });
  expect(r.status, r.text).toBe(0);
  expect(r.text).toContain("WARNINGS to judge (2):");
  expect(r.text).toContain("  WARN W1 first thing");
  expect(r.text).toContain("  WARN W2 second thing");
  const gate = JSON.parse(fs.readFileSync(path.join(f.dir, ".run-logs/demo/gate-1.json"), "utf8")) as { warnings: string[] };
  expect(gate.warnings).toEqual(["WARN W1 first thing", "WARN W2 second thing"]);
  const brief = briefParts(f, ".run-logs/demo/briefs/risk-review-1-input.md");
  expect(brief.index).toContain("## Gate warnings");
  expect(brief.index).toContain("- WARN W1 first thing");
  expect(brief.index).toContain("- WARN W2 second thing");
  // No warnings: no section.
  const g = makeRepo();
  expect(factory(g, ["step", "demo", "1", "--no-push"], { ...plan(TESTS_RED, IMPLEMENT), FIX_TIER: "high" }).status).toBe(0);
  expect(briefParts(g, ".run-logs/demo/briefs/risk-review-1-input.md").index).not.toContain("Gate warnings");
});

test("E2E-66c: revise never overwrites an earlier spec-revise report: it takes the next free attempt number", () => {
  const f = makeRepo();
  write(f.dir, ".run-logs/demo/reports/spec-revise-feature-a1.json", '{"earlier":true}\n');
  const blocked = factory(f, ["step", "demo", "1", "--no-push"], plan(TESTS_RED, BLOCKED_IMPLEMENT));
  expect(blocked.status, blocked.text).toBe(3);
  const r = factory(f, ["revise", "demo", "--brief", BLOCKED_REPORT, "--no-push"], plan(REVISE));
  expect(r.status, r.text).toBe(0);
  expect(fs.readFileSync(path.join(f.dir, ".run-logs/demo/reports/spec-revise-feature-a1.json"), "utf8")).toBe('{"earlier":true}\n');
  expect(runLogs(f, "reports")).toContain("spec-revise-feature-a2.json");
  expect((calls(f).at(-1) as string[])[1]).toContain("Attempt: 2.");
  // The spec stage's own dispatch (no --attempt) takes the next free number too.
  const g = factory(f, ["dispatch", "spec-revise", "demo", "--reason", "review"], plan({ station: "spec-revise" }));
  expect(g.status, g.text).toBe(0);
  expect(runLogs(f, "reports")).toContain("spec-revise-feature-a3.json");
});

const usedUp = (dir: string, corrections = 3): void => {
  for (let i = 0; i < 2; i++) git(dir, "commit", "-q", "--allow-empty", "-m", "docs(demo): revise the spec after a blocked task");
  for (let i = 0; i < corrections; i++) git(dir, "commit", "-q", "--allow-empty", "-m", "docs(demo): correct the plan after a blocked task");
};

test("E2E-67: revise refuses once both rule revisions and all three plan corrections are used (stop revisions-exhausted, no worker, a draft pull request with --pr) and a missing or unreadable brief", () => {
  const f = withOrigin();
  usedUp(f.dir);
  write(f.dir, BLOCKED_REPORT, JSON.stringify({ status: "BLOCKED", summary: "the Step does not say which column", files: [] }));
  const r = factory(f, ["revise", "demo", "--brief", BLOCKED_REPORT, "--pr"], plan(REVISE));
  expect(r.status, r.text).toBe(1);
  expect(r.machine).toMatch(/^FACTORY: revise FAIL revisions-exhausted \(opened draft pull request /);
  expect(calls(f)).toEqual([]); // no spec writer ran
  const stop = fs.readFileSync(path.join(f.dir, ".run-logs/demo/stop.md"), "utf8");
  expect(stop).toContain("Reason: revisions-exhausted");
  expect(stop).toContain("the Step does not say which column");
  expect(events(f).at(-1)).toMatchObject({ type: "stop", outcome: "revisions-exhausted" });
  expect(ghCalls(f).some((a) => a.includes("POST"))).toBe(true);
  // --no-push keeps it local.
  const g = withOrigin();
  usedUp(g.dir);
  write(g.dir, BLOCKED_REPORT, "{}");
  expect(factory(g, ["revise", "demo", "--brief", BLOCKED_REPORT, "--pr", "--no-push"]).machine).toBe("FACTORY: revise FAIL revisions-exhausted");
  expect(ghCalls(g)).toEqual([]);
  // The brief is required and must exist; a protected branch is refused.
  const h = makeRepo();
  expect(factory(h, ["revise", "demo"]).machine).toBe("FACTORY: revise REFUSED missing-brief");
  expect(factory(h, ["revise", "demo", "--brief", "nope.md"]).machine).toBe("FACTORY: revise REFUSED brief-missing");
  const main = makeRepo("main");
  write(main.dir, BLOCKED_REPORT, "{}");
  expect(factory(main, ["revise", "demo", "--brief", BLOCKED_REPORT]).machine).toBe("FACTORY: revise REFUSED protected-branch-main");
});

test("E2E-89: revise: a change to Section 8 alone is a plan correction that costs no rule revision; with the rule revisions used, only a plan correction is accepted", () => {
  // A plan correction: its own subject and stage, not counted as a revision.
  const f = makeRepo();
  expect(factory(f, ["step", "demo", "1", "--no-push"], plan(TESTS_RED, BLOCKED_IMPLEMENT)).status).toBe(3);
  const r = factory(f, ["revise", "demo", "--brief", BLOCKED_REPORT, "--no-push"], plan(CORRECT));
  expect(r.status, r.text).toBe(0);
  expect(r.machine).toMatch(/^FACTORY: revise OK plan correction 1\/3 committed [0-9a-f]+; step 1 discarded \(not pushed\)$/);
  expect(subjects(f)[0]).toBe("docs(demo): correct the plan after a blocked task");
  expect(git(f.dir, "log", "-1", "--format=%B")).toContain("Factory-Stage: correct");
  expect(factory(f, ["brief", "demo"]).text).toContain("spec revisions 0/2, plan corrections 1/3");
  expect(fs.existsSync(path.join(f.dir, "src/a.ts"))).toBe(false); // the step was discarded as after a revision
  // Both rule revisions used: the writer is told so, and a plan correction still goes through.
  const g = makeRepo();
  usedUp(g.dir, 0);
  expect(factory(g, ["step", "demo", "1", "--no-push"], plan(TESTS_RED, BLOCKED_IMPLEMENT)).status).toBe(3);
  const c = factory(g, ["revise", "demo", "--brief", BLOCKED_REPORT, "--no-push"], plan(CORRECT));
  expect(c.status, c.text).toBe(0);
  expect(c.machine).toContain("plan correction 1/3");
  expect(fs.readFileSync(path.join(g.dir, ".run-logs/demo/briefs/spec-revise-a1.md"), "utf8")).toContain("rule revisions are used up");
  // A rule change with no revision left is undone and stops; so does a writer that reports BLOCKED then.
  const h = makeRepo();
  usedUp(h.dir, 0);
  write(h.dir, BLOCKED_REPORT, JSON.stringify({ status: "BLOCKED", summary: "needs a rule", files: [] }));
  const x = factory(h, ["revise", "demo", "--brief", BLOCKED_REPORT, "--no-push"], plan(REVISE));
  expect(x.status, x.text).toBe(1);
  expect(x.machine).toBe("FACTORY: revise FAIL revisions-exhausted");
  expect(fs.readFileSync(path.join(h.dir, SPEC_PATH), "utf8")).toBe(SPEC);
  expect(fs.readFileSync(path.join(h.dir, ".run-logs/demo/stop.md"), "utf8")).toContain("the writer changed a rule");
  const k = makeRepo();
  usedUp(k.dir, 0);
  write(k.dir, BLOCKED_REPORT, "{}");
  const y = factory(k, ["revise", "demo", "--brief", BLOCKED_REPORT, "--no-push"], plan({ station: "spec-revise", status: "BLOCKED" }));
  expect(y.machine).toBe("FACTORY: revise FAIL revisions-exhausted");
  expect(subjects(k).filter((t) => t.includes("correct the plan"))).toEqual([]);
});

test("E2E-89b: a revision that brings an existing screen (src/app/) into a Step is a rule revision, even when only Section 8 changed", () => {
  const f = makeRepo();
  write(f.dir, "src/app/page.tsx", "export default function P() { return null; }\n");
  git(f.dir, "add", "src/app/page.tsx");
  git(f.dir, "commit", "-q", "-m", "a screen");
  expect(factory(f, ["step", "demo", "1", "--no-push"], plan(TESTS_RED, BLOCKED_IMPLEMENT)).status).toBe(3);
  const screen = { station: "spec-revise", write: { [SPEC_PATH]: SPEC.replace("  - add `src/a.ts`\n", "  - add `src/a.ts`\n  - change `src/app/page.tsx`\n") } };
  const r = factory(f, ["revise", "demo", "--brief", BLOCKED_REPORT, "--no-push"], plan(screen));
  expect(r.status, r.text).toBe(0);
  expect(r.machine).toMatch(/^FACTORY: revise OK revision 1\/2 committed /);
  expect(r.text).toContain("brings an existing screen into a Step (src/app/page.tsx)");
  expect(subjects(f)[0]).toBe("docs(demo): revise the spec after a blocked task");
});

test("E2E-68: revise: a spec writer that is BLOCKED is stop spec-blocked and commits nothing; one that changes nothing still counts as a revision", () => {
  const f = makeRepo();
  write(f.dir, "src/a.ts", "export const a = 0;\n");
  write(f.dir, BLOCKED_REPORT, "{}");
  const r = factory(f, ["revise", "demo", "--brief", BLOCKED_REPORT, "--no-push"], plan({ station: "spec-revise", status: "BLOCKED" }));
  expect(r.status, r.text).toBe(1);
  expect(r.machine).toBe("FACTORY: revise FAIL spec-blocked");
  expect(subjects(f)).toEqual(["fixture"]);
  expect(fs.existsSync(path.join(f.dir, "src/a.ts"))).toBe(true); // the blocked step's work is left for the caller
  expect(fs.readFileSync(path.join(f.dir, ".run-logs/demo/stop.md"), "utf8")).toContain("Reason: spec-blocked");
  const g = makeRepo();
  write(g.dir, BLOCKED_REPORT, "{}");
  const same = factory(g, ["revise", "demo", "--brief", BLOCKED_REPORT, "--no-push"], plan({ station: "spec-revise" }));
  expect(same.status, same.text).toBe(0);
  expect(subjects(g)[0]).toBe("docs(demo): revise the spec after a blocked task"); // an empty commit: the limit is still reached
  // A writer that left the discard impossible (the owner's file is dirty) is a stop, not a silent pass.
  const h = makeRepo();
  write(h.dir, BLOCKED_REPORT, "{}");
  write(h.dir, "README.md", "owner edit\n");
  const stuck = factory(h, ["revise", "demo", "--brief", BLOCKED_REPORT, "--no-push"], plan(REVISE));
  expect(stuck.machine).toBe("FACTORY: revise FAIL refused-dirty-outside-the-step");
  expect(fs.readFileSync(path.join(h.dir, "README.md"), "utf8")).toBe("owner edit\n");
});

test("E2E-82b: revise discards with the manifest after the writer too: a correction that adds a file the blocked worker changed restores it", () => {
  const f = makeRepo();
  const before = fs.readFileSync(path.join(f.dir, "src/b.ts"), "utf8");
  const touched = { station: "implement", status: "BLOCKED", write: { "src/a.ts": "export const a = 0;\n", "src/b.ts": "export const b = 9;\n" } };
  expect(factory(f, ["step", "demo", "1", "--no-push"], plan(TESTS_RED, touched)).status).toBe(3);
  const added = { station: "spec-revise", write: { "docs/features/demo/spec.md": SPEC.replace("  - add `src/a.ts`\n", "  - add `src/a.ts`\n  - change `src/b.ts`\n") } };
  const r = factory(f, ["revise", "demo", "--brief", BLOCKED_REPORT, "--no-push"], plan(added));
  expect(r.status, r.text).toBe(0);
  expect(r.machine).toMatch(/^FACTORY: revise OK plan correction 1\/3 committed [0-9a-f]+; step 1 discarded \(not pushed\)$/);
  expect(fs.readFileSync(path.join(f.dir, "src/b.ts"), "utf8")).toBe(before);
  expect(git(f.dir, "status", "--porcelain").trim()).toBe("?? docs/features/demo/events.jsonl");
});

test("E2E-82: revise discards the blocked step with the manifest it had before the spec writer ran, even when the revision drops a file from the Step's Files", () => {
  const f = makeRepo();
  const blocked = factory(f, ["step", "demo", "1", "--no-push"], plan(TESTS_RED, BLOCKED_IMPLEMENT));
  expect(blocked.status, blocked.text).toBe(3);
  expect(fs.existsSync(path.join(f.dir, "src/a.ts"))).toBe(true);
  const dropped = { station: "spec-revise", write: { "docs/features/demo/spec.md": SPEC.replace("  - add `src/a.ts`\n", "") } };
  const r = factory(f, ["revise", "demo", "--brief", BLOCKED_REPORT, "--no-push"], plan(dropped));
  expect(r.status, r.text).toBe(0);
  // A change to a Step's Files alone is a plan correction (E2E-89).
  expect(r.machine).toMatch(/^FACTORY: revise OK plan correction 1\/3 committed [0-9a-f]+; step 1 discarded \(not pushed\)$/);
  expect(fs.existsSync(path.join(f.dir, "src/a.ts"))).toBe(false); // gone, though the revised Step no longer lists it
  expect(git(f.dir, "status", "--porcelain").trim()).toBe("?? docs/features/demo/events.jsonl");
});

test("E2E-83: discard refuses a Step that has a commit, and the manifest is the Step's Files plus the e2e files of its Tests and Verify lines only", () => {
  const f = makeRepo();
  expect(factory(f, ["step", "demo", "1", "--no-push"], plan(TESTS_RED, IMPLEMENT)).status).toBe(0);
  write(f.dir, "src/a.ts", "export const a = 5;\n");
  const r = factory(f, ["discard", "demo", "1"]);
  expect(r.machine).toBe("FACTORY: discard REFUSED step-already-committed");
  expect(fs.readFileSync(path.join(f.dir, "src/a.ts"), "utf8")).toBe("export const a = 5;\n");

  // An e2e path named only in the Change text is not the Step's to discard; one in its Verify command is.
  const g = makeRepo();
  write(g.dir, "docs/features/demo/spec.md", SPEC.replace("  - `src/a.ts` does it.", "  - `src/a.ts` does it, and leaves `e2e/other.spec.ts` alone."));
  git(g.dir, "commit", "-q", "-am", "name another spec in the change");
  write(g.dir, "e2e/other.spec.ts", "// the owner's\n");
  write(g.dir, "e2e/demo.spec.ts", "// the step's\n");
  expect(factory(g, ["check-tree", "demo"]).machine).toBe("FACTORY: check-tree REFUSED dirty-tree");
  expect(factory(g, ["discard", "demo", "1"]).machine).toBe("FACTORY: discard REFUSED dirty-outside-the-step");
  fs.rmSync(path.join(g.dir, "e2e/other.spec.ts"));
  expect(factory(g, ["discard", "demo", "1"]).machine).toMatch(/^FACTORY: discard OK step 1: 0 restored, 1 removed/);
});

test("E2E-84: discard removes an intent-to-add file, and never restores a noise path that a rename left", () => {
  const f = makeRepo();
  write(f.dir, "src/a.ts", "export const a = 1;\n");
  git(f.dir, "add", "-N", "src/a.ts");
  expect(git(f.dir, "status", "--porcelain").trim()).toMatch(/^A src\/a\.ts$/);
  const r = factory(f, ["discard", "demo", "1"]);
  expect(r.status, r.text).toBe(0);
  expect(r.machine).toMatch(/^FACTORY: discard OK step 1: 0 restored, 1 removed/);
  expect(fs.existsSync(path.join(f.dir, "src/a.ts"))).toBe(false);
  expect(git(f.dir, "status", "--porcelain").trim()).toBe("");

  // A tracked bookkeeping file renamed onto the step's path: the new path goes, the old one is not brought back.
  const g = makeRepo();
  write(g.dir, "docs/features/demo/events.jsonl", "{}\n");
  git(g.dir, "add", "docs/features/demo/events.jsonl");
  git(g.dir, "commit", "-q", "-m", "events");
  git(g.dir, "mv", "docs/features/demo/events.jsonl", "src/a.ts");
  expect(git(g.dir, "status", "--porcelain")).toContain("R  docs/features/demo/events.jsonl -> src/a.ts");
  const h = factory(g, ["discard", "demo", "1"]);
  expect(h.status, h.text).toBe(0);
  expect(h.text).not.toContain("restored docs/features/demo/events.jsonl");
  expect(h.text).toContain("removed src/a.ts");
  expect(fs.existsSync(path.join(g.dir, "src/a.ts"))).toBe(false);
  expect(fs.existsSync(path.join(g.dir, "docs/features/demo/events.jsonl"))).toBe(false);
});

const buildCalls = (f: { stubDir: string }): string[][] => {
  const file = path.join(f.stubDir, "build.jsonl");
  return fs.existsSync(file) ? fs.readFileSync(file, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l) as string[]) : [];
};

test("E2E-85: step builds before the test author when .next is stale, and not when it is fresh", () => {
  const stale = makeRepo();
  const r = factory(stale, ["step", "demo", "1", "--no-push"], plan(TESTS_RED, IMPLEMENT));
  expect(r.status, r.text).toBe(0);
  expect(r.text).toContain("building first: .next has no build");
  expect(buildCalls(stale)).toEqual([["--log", ".run-logs/demo/build-raw.log", "npm run build"]]);
  expect(stations(stale)).toEqual(["tests", "implement"]);

  const fresh = makeRepo();
  write(fresh.dir, ".next/BUILD_ID", "x");
  const future = new Date(Date.now() + 60_000);
  fs.utimesSync(path.join(fresh.dir, ".next/BUILD_ID"), future, future);
  const ok = factory(fresh, ["step", "demo", "1", "--no-push"], plan(TESTS_RED, IMPLEMENT));
  expect(ok.status, ok.text).toBe(0);
  expect(ok.text).not.toContain("building first");
  expect(buildCalls(fresh)).toEqual([]);
});

test("E2E-86: step: a failed build before the test author stops build-failed and dispatches no worker", () => {
  const f = makeRepo();
  const r = factory(f, ["step", "demo", "1", "--no-push"], { ...plan(TESTS_RED, IMPLEMENT), BUILD_FAILS: "1" });
  expect(r.status, r.text).toBe(1);
  expect(r.machine).toBe("FACTORY: step FAIL build-failed");
  expect(stations(f)).toEqual([]);
  expect(fs.readFileSync(path.join(f.dir, ".run-logs/demo/stop.md"), "utf8")).toContain("build-failed");
});

test("E2E-87: the tests station prompt says a build exists and a test that cannot run is a note, not BLOCKED", () => {
  const f = makeRepo();
  factory(f, ["dispatch", "tests", "demo", "1"], plan(TESTS_RED));
  expect(calls(f)[0][1]).toContain("do not run `npm run build`");
  expect(calls(f)[0][1]).toContain("not BLOCKED");
});

// ---- conveyor fixes: required `read`, saved faulted answers, guard verdicts, revise pushes -------------------------

const GUARD_TITLE = "E2E-03: [guard] [passes] nothing forbidden is imported";
const TESTS_WITH_GUARD = { station: "tests", write: { "e2e/demo2.spec.ts": `test("E2E-02: b", () => {});\ntest("${GUARD_TITLE}", () => {});\n` } };
const IMPLEMENT_B = { station: "implement", write: { "src/b.ts": "export const b = 2;\n" } };
const stepTwo = (f: ReturnType<typeof makeRepo>, env: Record<string, string> = {}, ...rules: Record<string, unknown>[]) =>
  factory(f, ["step", "demo", "2", "--no-push"], { ...plan(TESTS_WITH_GUARD, IMPLEMENT_B, ...rules), FIX_TIER: "high", ...env });
const schemaOf = (argv: string[]): { required: string[] } => JSON.parse(argv[argv.indexOf("--json-schema") + 1]) as { required: string[] };

test("E2E-51c: dispatch: a review given an input brief gets a schema that requires read; other stations and a manual review keep it optional", () => {
  const f = makeRepo();
  expect(stepTwo(f).status).toBe(0);
  const risk = calls(f).find((a) => a[1].includes("Factory station: risk-review.")) as string[];
  expect(schemaOf(risk).required).toContain("read");
  // Without a brief (a manual dispatch) and for a station that has no input brief, read stays optional.
  write(f.dir, "docs/features/demo/impact.md", "x\n");
  expect(factory(f, ["dispatch", "risk-review", "demo", "2", "--attempt", "9"]).status).toBe(0);
  expect(schemaOf(calls(f).at(-1) as string[]).required).not.toContain("read");
  expect(schemaOf(calls(f)[0]).required).not.toContain("read"); // the tests station
  const shared = JSON.parse(fs.readFileSync(path.join(process.cwd(), "scripts/factory/schemas/review-report.json"), "utf8")) as { required: string[]; properties: Record<string, unknown> };
  expect(shared.required).not.toContain("read");
  expect(Object.keys(shared.properties)).toContain("guards");
});

test("E2E-51d: red records the step's guard tests; the risk review's index lists each as a GUARD line and the answer's verdicts pass the step", () => {
  const f = makeRepo();
  const r = stepTwo(f);
  expect(r.status, r.text).toBe(0);
  const guards = fs.readFileSync(path.join(f.dir, ".run-logs/demo/briefs/guards-2.md"), "utf8");
  expect(guards).toContain(GUARD_TITLE);
  expect(guards).toContain("e2e/demo2.spec.ts");
  expect(guards).toContain('"passedAtRed":true');
  const index = fs.readFileSync(path.join(f.dir, ".run-logs/demo/briefs/risk-review-2-input.md"), "utf8");
  expect(index).toContain("## Guard tests to judge");
  expect(index).toContain(`GUARD: ${GUARD_TITLE}`);
  const risk = calls(f).find((a) => a[1].includes("Factory station: risk-review.")) as string[];
  expect(risk[1]).toContain("Judge each test listed under Guard tests to judge: `absence` only if");
  const report = JSON.parse(fs.readFileSync(path.join(f.dir, ".run-logs/demo/reports/risk-review-2-a1.json"), "utf8")) as { guards: { title: string; verdict: string }[] };
  expect(report.guards).toEqual([expect.objectContaining({ title: GUARD_TITLE, verdict: "absence" })]);
  // A step with no guard tests has no such section and no such prompt line.
  const g = makeRepo();
  expect(factory(g, ["step", "demo", "2", "--no-push"], { ...plan({ station: "tests", write: { "e2e/demo2.spec.ts": 'test("E2E-02: b", () => {});\n' } }, IMPLEMENT_B), FIX_TIER: "high" }).status).toBe(0);
  expect(fs.readFileSync(path.join(g.dir, ".run-logs/demo/briefs/risk-review-2-input.md"), "utf8")).not.toContain("Guard tests to judge");
  expect((calls(g).find((a) => a[1].includes("Factory station: risk-review.")) as string[])[1]).not.toContain("Judge each test");
});

test("E2E-51e: a review that gives no verdict for a listed guard is review-incomplete, retried once; the rejected answer is saved and named in the fault event", () => {
  const f = makeRepo();
  const r = stepTwo(f, {}, { station: "risk-review", report: { guards: [] } });
  expect(r.status, r.text).toBe(1);
  expect(r.machine).toBe("FACTORY: step FAIL review-incomplete");
  expect(stations(f).filter((s) => s === "risk-review")).toHaveLength(2);
  for (const t of [1, 2]) {
    const file = path.join(f.dir, `.run-logs/demo/reports/risk-review-2-a1.fault-${t}.json`);
    expect(fs.existsSync(file)).toBe(true);
    expect((JSON.parse(fs.readFileSync(file, "utf8")) as { guards: unknown[] }).guards).toEqual([]);
  }
  expect(fs.existsSync(path.join(f.dir, ".run-logs/demo/reports/risk-review-2-a1.json"))).toBe(false);
  const faults = events(f).filter((e) => e.type === "fault");
  expect(faults).toHaveLength(2);
  expect(String(faults[0].detail)).toContain("review-incomplete");
  expect(String(faults[0].detail)).toContain("risk-review-2-a1.fault-1.json");
  expectValidEvents(f);
  // A verdict for another title is no verdict for this one.
  const g = makeRepo();
  expect(stepTwo(g, {}, { station: "risk-review", report: { guards: [{ title: "something else", verdict: "absence", why: "x" }] } }).machine).toBe("FACTORY: step FAIL review-incomplete");
});

test("E2E-51f: a faulted answer is saved whatever the fault: a missing read, and an answer that fails its schema", () => {
  const f = makeRepo();
  const r = stepTwo(f, { STUB_NOREAD: "1" });
  expect(r.machine).toBe("FACTORY: step FAIL review-incomplete");
  expect(fs.existsSync(path.join(f.dir, ".run-logs/demo/reports/risk-review-2-a1.fault-1.json"))).toBe(true);
  const g = makeRepo();
  const bad = factory(g, ["dispatch", "tests", "demo", "1"], { STUB_MODE: "invalid" });
  expect(bad.status).toBe(1);
  const saved = path.join(g.dir, ".run-logs/demo/reports/tests-1-a1.fault-1.json");
  expect(fs.existsSync(saved)).toBe(true);
  expect(String(events(g).at(-1)?.detail)).toContain("tests-1-a1.fault-2.json");
  // An answer with no structured output at all has nothing to save.
  const h = makeRepo();
  factory(h, ["dispatch", "tests", "demo", "1"], { STUB_MODE: "nostructured" });
  expect(fs.existsSync(path.join(h.dir, ".run-logs/demo/reports/tests-1-a1.fault-1.json"))).toBe(false);
});

test("E2E-51g: a vacuous verdict fails the risk review even when its status says PASS, with a synthesized blocking finding; the step then stops risk-review-failed", () => {
  const f = makeRepo();
  const r = stepTwo(f, { STUB_GUARDS: "vacuous" });
  expect(r.status, r.text).toBe(1);
  expect(r.machine).toBe("FACTORY: step FAIL risk-review-failed");
  const report = JSON.parse(fs.readFileSync(path.join(f.dir, ".run-logs/demo/reports/risk-review-2-a1.json"), "utf8")) as { status: string; findings: { file: string; line: number; severity: string; summary: string }[] };
  expect(report.status).toBe("FAIL");
  expect(report.findings).toContainEqual({ file: "e2e/demo2.spec.ts", line: 0, severity: "blocking", summary: `vacuous-test "${GUARD_TITLE}": STUB-WHY-${GUARD_TITLE.length}` });
  expect(stations(f)).toEqual(["tests", "implement", "risk-review", "fix", "risk-review"]); // the existing review-failed handling: one fix, one more review
  expect(subjects(f)).not.toContain("feat(demo): step 2 Change the other thing");
});

test("E2E-66b: revise pushes its commit to origin like step does; --no-push does not; a failed push is stop push-failed", () => {
  const f = withOrigin();
  expect(factory(f, ["step", "demo", "1", "--no-push"], plan(TESTS_RED, BLOCKED_IMPLEMENT)).status).toBe(3);
  const r = factory(f, ["revise", "demo", "--brief", BLOCKED_REPORT], plan(REVISE));
  expect(r.status, r.text).toBe(0);
  expect(r.machine).toMatch(/^FACTORY: revise OK revision 1\/2 committed [0-9a-f]+; step 1 discarded and pushed$/);
  expect(remoteHead(f)).toBe(git(f.dir, "rev-parse", "HEAD").trim());
  // --no-push leaves the remote where it was.
  const g = withOrigin();
  expect(factory(g, ["step", "demo", "1", "--no-push"], plan(TESTS_RED, BLOCKED_IMPLEMENT)).status).toBe(3);
  expect(factory(g, ["revise", "demo", "--brief", BLOCKED_REPORT, "--no-push"], plan(REVISE)).machine).toMatch(/\(not pushed\)$/);
  expect(remoteHead(g)).toBe("");
  // No origin: the push fails and the run stops with that token (the commit stays).
  const h = makeRepo();
  expect(factory(h, ["step", "demo", "1", "--no-push"], plan(TESTS_RED, BLOCKED_IMPLEMENT)).status).toBe(3);
  const bad = factory(h, ["revise", "demo", "--brief", BLOCKED_REPORT], plan(REVISE));
  expect(bad.machine).toBe("FACTORY: revise FAIL push-failed");
  expect(subjects(h)[0]).toBe("docs(demo): revise the spec after a blocked task");
});

// ---- run-2 lessons: a Step with no test file, a staged test at revise, a Step column in a rules table ----

test("E2E-93: a Step whose Files hold no test file gets no test author and no red check: implement, gate, commit", () => {
  const f = makeRepo();
  const docsSpec = SPEC.replace("  - add `src/a.ts`\n  - add `e2e/demo.spec.ts`\n", "  - change `README.md`\n").replace("`npx playwright test e2e/demo.spec.ts` → 0 failed", "`npm run typecheck` → exits 0");
  expect(docsSpec).not.toBe(SPEC);
  write(f.dir, SPEC_PATH, docsSpec);
  git(f.dir, "add", SPEC_PATH);
  git(f.dir, "commit", "-q", "-m", "a docs step");
  const r = factory(f, ["step", "demo", "1", "--no-push"], plan({ station: "implement", write: { "README.md": "fixture, amended\n" } }));
  expect(r.status, r.text).toBe(0);
  expect(r.text).toContain("step 1 names no test file: no test author and no red check");
  expect(stations(f)).toEqual(["implement"]);
  expect(events(f).some((e) => e.type === "red")).toBe(false);
  expect(subjects(f)[0]).toBe("feat(demo): step 1 Add the thing");
});

test("E2E-94: revise unstages the blocked Step's staged test, commits the revision and discards the work; the brief keeps a new file add", () => {
  const f = makeRepo();
  expect(factory(f, ["step", "demo", "1", "--no-push"], plan(TESTS_RED, BLOCKED_IMPLEMENT)).status).toBe(3);
  git(f.dir, "add", "e2e/demo.spec.ts"); // the run locked the test by staging it
  const r = factory(f, ["revise", "demo", "--brief", BLOCKED_REPORT, "--no-push"], plan(CORRECT));
  expect(r.status, r.text).toBe(0);
  expect(r.text).toContain("unstaged step 1's staged files (the discard after the revision removes them): e2e/demo.spec.ts");
  expect(r.machine).toMatch(/^FACTORY: revise OK plan correction 1\/3 committed [0-9a-f]+; step 1 discarded/);
  expect(git(f.dir, "show", "--name-only", "--format=", "HEAD").trim()).toBe(SPEC_PATH);
  expect(fs.existsSync(path.join(f.dir, "e2e/demo.spec.ts"))).toBe(false);
  expect(git(f.dir, "diff", "--cached", "--name-only").trim()).toBe("");
  expect(fs.readFileSync(path.join(f.dir, ".run-logs/demo/briefs/spec-revise-a1.md"), "utf8")).toContain("a file the last commit does not hold is `add`");
  // A revise that stops before its commit leaves the lock (the staged test) as it was.
  const g = makeRepo();
  expect(factory(g, ["step", "demo", "1", "--no-push"], plan(TESTS_RED, BLOCKED_IMPLEMENT)).status).toBe(3);
  git(g.dir, "add", "e2e/demo.spec.ts");
  const stopped = factory(g, ["revise", "demo", "--brief", BLOCKED_REPORT, "--no-push"], plan({ station: "spec-revise", status: "BLOCKED" }));
  expect(stopped.machine).toMatch(/^FACTORY: revise FAIL spec-blocked/);
  expect(git(g.dir, "diff", "--cached", "--name-only").trim()).toBe("e2e/demo.spec.ts");
});

test("E2E-95: moving a test row to another Step (the Step column of a rules table) is a plan change; any other cell is a rule change", () => {
  const rules = "## 5. AC verification matrix\n\n| AC | BR | Step | E2E |\n| --- | --- | --- | --- |\n| AC-16 | BR-11, BR-13b | 1 | E2E-16 |\n\nAfter the table.\n\n## 8. Implementation plan\n\n### Step 1 — x\n";
  const moved = rules.replace("| BR-11, BR-13b | 1 |", "| BR-11, BR-13b | 2 |");
  expect(ruleText(moved)).toBe(ruleText(rules));
  expect(ruleText(rules.replace("BR-11, BR-13b", "BR-11"))).not.toBe(ruleText(rules));
  expect(ruleText(rules.replace("| E2E-16 |", "| E2E-17 |"))).not.toBe(ruleText(rules));
  const mapping = "| E2E ID | AC | Method | Steps | Assertion |\n| --- | --- | --- | --- | --- |\n| E2E-16 | AC-16 | e2e | 1 | shows Untagged |\n";
  expect(ruleText(mapping.replace("| e2e | 1 |", "| e2e | 2 |"))).toBe(ruleText(mapping));
  expect(ruleText(mapping.replace("shows Untagged", "shows nothing"))).not.toBe(ruleText(mapping));
  // A Steps column in a table that traces nothing (no E2E or AC column) is a rule like any other.
  const scenarios = "| Scenario | Steps |\n| --- | --- |\n| Add | Given a tag, when added, then it shows |\n";
  expect(ruleText(scenarios.replace("then it shows", "then it hides"))).not.toBe(ruleText(scenarios));
});

test("E2E-158: every spec revision records why: dispatch refuses spec-revise without a known --reason, logs the reason in the event, and revise passes blocked:<step>", () => {
  const f = makeRepo();
  const none = factory(f, ["dispatch", "spec-revise", "demo"], plan({ station: "spec-revise" }));
  expect(none.status, none.text).toBe(2);
  expect(none.machine).toBe("FACTORY: dispatch REFUSED missing-reason");
  const bad = factory(f, ["dispatch", "spec-revise", "demo", "--reason", "because"], plan({ station: "spec-revise" }));
  expect(bad.machine).toBe("FACTORY: dispatch REFUSED bad-reason");
  const other = factory(f, ["dispatch", "spec-write", "demo", "--reason", "review"], plan({ station: "spec-write" }));
  expect(other.machine).toBe("FACTORY: dispatch REFUSED reason-only-for-spec-revise");
  expect(calls(f)).toHaveLength(0);
  for (const reason of ["review", "lint", "ruling"]) {
    const r = factory(f, ["dispatch", "spec-revise", "demo", "--reason", reason], plan({ station: "spec-revise" }));
    expect(r.status, `${reason}: ${r.text}`).toBe(0);
  }
  const blocked = factory(f, ["step", "demo", "1", "--no-push"], plan(TESTS_RED, BLOCKED_IMPLEMENT));
  expect(blocked.status, blocked.text).toBe(3);
  expect(factory(f, ["revise", "demo", "--brief", BLOCKED_REPORT, "--no-push"], plan(REVISE)).status).toBe(0);
  const details = events(f).filter((e) => e.type === "dispatch" && e.station === "spec-revise").map((e) => e.detail);
  expect(details).toEqual(["reason=review", "reason=lint", "reason=ruling", "reason=blocked:1"]);
  expectValidEvents(f);
});
