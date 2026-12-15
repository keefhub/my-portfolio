import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { SPEC, calls, events, expectValidEvents, factory, git, makeRepo, plan, subjects, write, TESTS_RED, type Fixture } from "./support/factory-fixtures";
import { unwaitedReads } from "../scripts/factory/testLint";
import { failedChecks } from "../scripts/factory/gates";
import { retryRecords } from "../scripts/factory/reviewRun";

// The open suggestions of docs/factory/reviews/monthly-card-spending.md: red refuses a test read that does not wait, the gate
// reruns a failure of tests that predate the Step once and records why a gate failed, revise fixes a malformed decision tag
// before it commits, and the after-action review reads why work was retried. Node only: no browser, no Next server.

test("E2E-158: unwaitedReads names one-shot assertions and reads right after a load, and not a read that waits first", () => {
  const src = [
    'const items = (page) => page.getByRole("listitem");',
    "const rowTexts = async (page) =>",
    "  (await items(page).allTextContents()).map((t) => t.trim());",
    "const waited = async (page) => {",
    "  await expect(items(page)).toHaveCount(3);",
    "  return items(page).allTextContents();",
    "};",
    'test("E2E-01: x", async ({ page }) => {',
    "  expect(await items(page).count()).toBe(3);", // 9: assert-once
    "  expect((await items(page).all()).length).toBe(3);", // 10: assert-once
    "  expect(await page.getByText(\"Saved\").isVisible()).toBe(true);", // 11: assert-once
    "  await page.reload();",
    '  await page.getByRole("button", { name: "Open" }).click();', // a click is not a wait for the data
    "  const rows = await rowTexts(page);", // 14: read-after-load through a helper (E2E-19 before its fix)
    "  await page.goto(\"/x/\");",
    "  const n = await items(page).count();", // 16: read-after-load
    "  await page.reload();",
    "  await expect(items(page)).toHaveCount(3);",
    "  const after = await rowTexts(page);", // waited: not flagged
    "  await page.reload();",
    "  const fine = await waited(page);", // the helper waits first: not flagged
    "  // expect(await items(page).count()).toBe(3);", // a comment is not read
    "});",
    'test("E2E-02: y", async ({ page }) => {',
    "  const rows = await rowTexts(page);", // no navigation in this test: not flagged
    "});",
  ].join("\n");
  expect(unwaitedReads(src).map((u) => `${u.line} ${u.rule}`)).toEqual(["9 assert-once", "10 assert-once", "11 assert-once", "14 read-after-load", "16 read-after-load"]);
});

const READS = 'test("E2E-01: a", async ({ page }) => {\n  await page.reload();\n  expect(await page.locator("li").count()).toBe(3);\n});\n';

test("E2E-159: red refuses a read that does not wait on an added line (tests-unwaited-read, retried by the test author); the same line already in HEAD is not judged", () => {
  const f = makeRepo();
  write(f.dir, "e2e/demo.spec.ts", READS);
  const red = factory(f, ["red", "demo", "1"]);
  expect(red.status, red.text).toBe(1);
  expect(red.machine).toMatch(/^FACTORY: red FAIL tests-unwaited-read e2e\/demo\.spec\.ts:3 assert-once:/);
  expect(red.text).toContain("toHaveCount(n)");
  expect(events(f).at(-1)).toMatchObject({ type: "red", outcome: "fail", detail: "reads that do not wait: 1" });
  expectValidEvents(f);
  // In `step`, the test author gets a second try with the red output as its brief, and a fixed test passes red.
  const g = makeRepo();
  const fixed = 'test("E2E-01: a", async ({ page }) => {\n  await page.reload();\n  await expect(page.locator("li")).toHaveCount(3);\n});\n';
  const r = factory(g, ["step", "demo", "1", "--no-push"], plan({ station: "tests", attempt: 1, write: { "e2e/demo.spec.ts": READS } }, { station: "tests", attempt: 2, write: { "e2e/demo.spec.ts": fixed } }, { station: "implement", write: { "src/a.ts": "export const a = 1;\n" } }));
  expect(r.status, r.text).toBe(0);
  expect(fs.readFileSync(path.join(g.dir, ".run-logs/demo/briefs/red-1-a1.md"), "utf8")).toContain("tests-unwaited-read");
  // A line HEAD already holds is an earlier Step's (locked) test: only the added test is judged, and it fails as it should.
  const h = makeRepo();
  write(h.dir, "e2e/demo.spec.ts", READS.replace("E2E-01: a", "E2E-00: [passes] old"));
  git(h.dir, "add", "e2e/demo.spec.ts");
  git(h.dir, "commit", "-q", "-m", "earlier step");
  fs.appendFileSync(path.join(h.dir, "e2e/demo.spec.ts"), 'test("E2E-01: a", () => {});\n');
  const ok = factory(h, ["red", "demo", "1"]);
  expect(ok.status, ok.text).toBe(0);
  expect(ok.text).not.toContain("UNWAITED READ");
});

test("E2E-160: failedChecks names each failed check once, a browser run by its command; the gate event carries them", () => {
  expect(failedChecks([
    "PASS RUN npm run typecheck",
    "FAIL RUN npm run lint:new (exit 1)",
    "    | FAIL something inside a digest",
    "FAIL MANIFEST changed outside the Step's Files: src/x.ts",
    "FAIL MANIFEST again",
    "FAIL RUN npx playwright test e2e/a.spec.ts (exit 1)",
    "WARN DOCS CLAUDE.md changed",
  ])).toEqual(["RUN npm run lint:new", "MANIFEST", "RUN npx playwright test e2e/a.spec.ts"]);
  const f = makeRepo();
  write(f.dir, "src/a.ts", "export const a = 1;\n");
  const g = factory(f, ["gate", "demo", "1"], { FIX_MECH: "FAIL", FIX_FAIL_LINES: "FAIL MANIFEST changed outside the Step's Files: src/x.ts" });
  expect(g.machine).toBe("FACTORY: gate FAIL mech-fail tier=low MANIFEST");
  expect(events(f).at(-1)).toMatchObject({ type: "gate", outcome: "fail", detail: "tier=low escalate=none; failed: MANIFEST" });
  expectValidEvents(f);
});

const report = (title: string, file = "e2e/old.spec.ts"): string => JSON.stringify({ suites: [{ file, specs: [{ title, line: 1, tests: [{ status: "unexpected" }] }] }], errors: [] });
const RUN_FAIL = "FAIL RUN npx playwright test e2e/old.spec.ts (exit 1)";

/** A repo whose HEAD holds e2e/old.spec.ts (tests that predate Step 1), with Step 1's change in the tree. */
function withEarlierTests(source: string): Fixture {
  const f = makeRepo();
  write(f.dir, "e2e/old.spec.ts", source);
  git(f.dir, "add", "e2e/old.spec.ts");
  git(f.dir, "commit", "-q", "-m", "earlier step");
  write(f.dir, "src/a.ts", "export const a = 1;\n");
  return f;
}

test("E2E-161: a gate that failed only on tests that predate the Step reruns the command once; a pass is a flake, sent to the risk review", () => {
  const f = withEarlierTests('test("E2E-00: [passes] old", () => {});\n');
  const g = factory(f, ["gate", "demo", "1"], { FIX_MECH: "FAIL", FIX_FAIL_LINES: RUN_FAIL, FIX_RUN_REPORT: report("E2E-00: [passes] old") });
  expect(g.status, g.text).toBe(0);
  expect(g.machine).toBe("FACTORY: gate OK mech pass tier=high escalate=flaky-test");
  expect(g.text).toContain("rerunning once (only tests that predate the Step failed): npx playwright test e2e/old.spec.ts");
  const gate = JSON.parse(fs.readFileSync(path.join(f.dir, ".run-logs/demo/gate-1.json"), "utf8")) as { mech: string; tier: string; escalate: string[]; warnings: string[] };
  expect(gate).toMatchObject({ mech: "PASS", tier: "high", escalate: ["flaky-test"] });
  expect(gate.warnings).toContain("WARN FLAKY old.spec.ts E2E-00: [passes] old: failed in the gate, passed when its command ran again");
  expect(events(f).at(-1)).toMatchObject({ type: "gate", outcome: "pass", detail: "tier=high escalate=flaky-test; flaky: old.spec.ts E2E-00: [passes] old" });
  expectValidEvents(f);
  // Through `step`, the flake is judged by the risk review before the commit.
  const s = withEarlierTests('test("E2E-00: [passes] old", () => {});\n');
  const run = factory(s, ["step", "demo", "1", "--no-push"], { ...plan(TESTS_RED, { station: "implement", write: { "src/a.ts": "export const a = 1;\n" } }), FIX_MECH: "FAIL", FIX_FAIL_LINES: RUN_FAIL, FIX_RUN_REPORT: report("E2E-00: [passes] old") });
  expect(run.status, run.text).toBe(0);
  expect(calls(s).some((a) => a[1].includes("Factory station: risk-review."))).toBe(true);
  expect(subjects(s)[0]).toBe("feat(demo): step 1 Add the thing");
});

test("E2E-162: the failure stands when the rerun fails too, when the Step's own test failed, when too many failed, and when another check failed", () => {
  // The rerun fails again: a real failure.
  const a = withEarlierTests('test("E2E-00: old", () => {});\n');
  const ga = factory(a, ["gate", "demo", "1"], { FIX_MECH: "FAIL", FIX_FAIL_LINES: RUN_FAIL, FIX_RUN_REPORT: report("E2E-00: old") });
  expect(ga.machine).toBe("FACTORY: gate FAIL mech-fail tier=low RUN npx playwright test e2e/old.spec.ts");
  expect(ga.text).toContain("the rerun failed too");
  // The failing test is new in this Step: never rerun.
  const b = makeRepo();
  write(b.dir, "e2e/demo.spec.ts", 'test("E2E-01: [passes] new", () => {});\n');
  write(b.dir, "src/a.ts", "export const a = 1;\n");
  const gb = factory(b, ["gate", "demo", "1"], { FIX_MECH: "FAIL", FIX_FAIL_LINES: RUN_FAIL.replace("old.spec", "demo.spec"), FIX_RUN_REPORT: report("E2E-01: [passes] new", "e2e/demo.spec.ts") });
  expect(gb.machine).toMatch(/^FACTORY: gate FAIL mech-fail/);
  expect(gb.text).toContain("not rerun: the Step's own test failed: E2E-01: [passes] new");
  // More than three failing tests is not a flake.
  const titles = ["E2E-00: [passes] a", "E2E-00: [passes] b", "E2E-00: [passes] c", "E2E-00: [passes] d"];
  const c = withEarlierTests(titles.map((t) => `test("${t}", () => {});`).join("\n") + "\n");
  const many = JSON.stringify({ suites: [{ file: "e2e/old.spec.ts", specs: titles.map((title, i) => ({ title, line: i + 1, tests: [{ status: "unexpected" }] })) }], errors: [] });
  const gc = factory(c, ["gate", "demo", "1"], { FIX_MECH: "FAIL", FIX_FAIL_LINES: RUN_FAIL, FIX_RUN_REPORT: many });
  expect(gc.machine).toMatch(/^FACTORY: gate FAIL mech-fail/);
  expect(gc.text).toContain("not rerun: 4 tests failed");
  // Another check failed beside the browser run: nothing is rerun.
  const d = withEarlierTests('test("E2E-00: [passes] old", () => {});\n');
  const gd = factory(d, ["gate", "demo", "1"], { FIX_MECH: "FAIL", FIX_FAIL_LINES: `${RUN_FAIL}|FAIL MANIFEST changed outside the Step's Files: src/x.ts`, FIX_RUN_REPORT: report("E2E-00: [passes] old") });
  expect(gd.machine).toBe("FACTORY: gate FAIL mech-fail tier=low RUN npx playwright test e2e/old.spec.ts, MANIFEST");
  expect(gd.text).not.toContain("rerunning once");
});

const BLOCKED_IMPLEMENT = { station: "implement", status: "BLOCKED", write: { "src/a.ts": "export const a = 0;\n" } };
const BLOCKED_REPORT = ".run-logs/demo/reports/implement-1-a1.json";
const MALFORMED = SPEC.replace("Do the thing.", "Do the thing. [auto: narrows the intent]");
const TAGGED = SPEC.replace("Do the thing.", "Do the thing. [auto: narrows story]");

test("E2E-163: revise sends a malformed decision tag back to the writer before it commits; one still malformed is undone and stops narrows-malformed", () => {
  const f = makeRepo();
  expect(factory(f, ["step", "demo", "1", "--no-push"], plan(TESTS_RED, BLOCKED_IMPLEMENT)).status).toBe(3);
  const r = factory(f, ["revise", "demo", "--brief", BLOCKED_REPORT, "--no-push"], plan({ station: "spec-revise", attempt: 1, write: { "docs/features/demo/spec.md": MALFORMED } }, { station: "spec-revise", attempt: 2, write: { "docs/features/demo/spec.md": TAGGED } }));
  expect(r.status, r.text).toBe(0);
  expect(r.text).toContain("the revision has 1 malformed decision tag(s)");
  const brief = fs.readFileSync(path.join(f.dir, ".run-logs/demo/briefs/spec-revise-a2.md"), "utf8");
  expect(brief).toContain("MALFORMED demo spec.md:");
  expect(brief).toContain("[auto: narrows the intent]");
  expect(subjects(f)[0]).toBe("docs(demo): revise the spec after a blocked task");
  expect(git(f.dir, "show", "HEAD:docs/features/demo/spec.md")).toContain("[auto: narrows story]");
  // The writer leaves it malformed: the revision is undone, nothing is committed, and the run stops.
  const g = makeRepo();
  expect(factory(g, ["step", "demo", "1", "--no-push"], plan(TESTS_RED, BLOCKED_IMPLEMENT)).status).toBe(3);
  const head = git(g.dir, "rev-parse", "HEAD");
  const s = factory(g, ["revise", "demo", "--brief", BLOCKED_REPORT, "--no-push"], plan({ station: "spec-revise", write: { "docs/features/demo/spec.md": MALFORMED } }));
  expect(s.machine).toBe("FACTORY: revise FAIL narrows-malformed");
  expect(git(g.dir, "rev-parse", "HEAD")).toBe(head);
  expect(fs.readFileSync(path.join(g.dir, "docs/features/demo/spec.md"), "utf8")).toBe(SPEC);
});

test("E2E-164: the after-action review reads why work was retried: red and fix briefs, superseded and blocked reports, stop details", () => {
  const f = makeRepo();
  for (const rel of ["briefs/red-1-a1.md", "briefs/fix-2-a2.md", "briefs/spec-revise-a1.md", "reports/superseded/implement-1-a1.r1.json", "reports/implement-1-a1.json", "blocked/thermos-t1/implement-3-a1.json", "stop-detail-2.md", "stop.md"]) {
    write(f.dir, `.run-logs/demo/${rel}`, "x\n");
  }
  const cwd = process.cwd();
  process.chdir(f.dir);
  try {
    expect(retryRecords("demo")).toEqual([
      ".run-logs/demo/briefs/fix-2-a2.md",
      ".run-logs/demo/briefs/red-1-a1.md",
      ".run-logs/demo/reports/superseded/implement-1-a1.r1.json",
      ".run-logs/demo/blocked/thermos-t1/implement-3-a1.json",
      ".run-logs/demo/stop-detail-2.md",
    ]);
  } finally {
    process.chdir(cwd);
  }
});
