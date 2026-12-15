import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { checkAddedStep, chooseHost, fixStepOf, stepsOf } from "../scripts/factory/thermosFix";
import { stopTokenFor } from "../scripts/factory/stops";
import { calls, factory, git, makeRepo, plan, SPEC, stations, subjects, write, type Fixture } from "./support/factory-fixtures";

// The conveyor's thermos fix (`factory thermos-fix <goal> <id> --brief <file> --files <paths>`, scripts/factory/thermosFix.ts):
// refusals, the choice of the host slice, the code's check of the spec writer's one new Step (undone and stopped
// `thermos-fix-refused` when it is not), the commit that is neither a plan correction nor a rule revision, the build through
// `step`, the re-verification and the resume. Node only: no browser, no Next server.

const GOAL = "g";
const DECOMP = `docs/requirements/${GOAL}.md`;
const BRIEF = ".run-logs/g/briefs/thermos-1-B1.md";
const SHARED_SPEC = SPEC.replace("  - add `src/a.ts`\n", "  - add `src/a.ts`\n  - change `src/shared.ts`\n");
const OTHER_SPEC = SPEC.replace("Demo feature", "Other feature").replace("`src/b.ts`", "`src/d.ts`").replace("`src/a.ts`", "`src/c.ts`").replace("  - add `e2e/demo.spec.ts`\n", "  - change `src/shared.ts`\n  - add `e2e/other.spec.ts`\n");
const RUN_ORDER = `# G\n\n## Run order\n\n| # | Slug | Why here | Status |\n| --- | --- | --- | --- |\n| 1 | \`demo\` | First | written |\n| 2 | \`other\` | Second | written |\n| 3 | \`later\` | Third | BLOCKED: needs a service |\n`;

const FIX_STEP = (heading = "thermos fix (B1): fix b", risk = "high", n = 3): string => `
### Step ${n} — ${heading}

- **Satisfies:** B1
- **Files:**
  - change \`src/b.ts\`
  - add \`e2e/g-thermos-b1.spec.ts\`
- **Risk:** ${risk} — thermos.
- **Verify:**
  - \`npm run typecheck\`
  - \`npx playwright test e2e/g-thermos-b1.spec.ts\` → 0 failed
- **Stop-if:** the finding's file is gone.
`;
const withStep = (spec = SHARED_SPEC, step = FIX_STEP()): string => spec + step;
const writer = (spec: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({ station: "spec-revise", ...extra, write: { "docs/features/demo/spec.md": spec } });
const TESTS = { station: "tests", write: { "e2e/g-thermos-b1.spec.ts": 'test("E2E-90: b", () => {});\n' } };
const IMPL = { station: "implement", write: { "src/b.ts": "export const b = 2;\n" } };

function makeGoal(branch = "work"): Fixture {
  const f = makeRepo(branch);
  write(f.dir, "docs/features/demo/spec.md", SHARED_SPEC);
  write(f.dir, "docs/features/other/spec.md", OTHER_SPEC);
  write(f.dir, DECOMP, RUN_ORDER);
  write(f.dir, "src/shared.ts", "export const s = 1;\n");
  write(f.dir, BRIEF, "Finding B1: b is wrong.\n");
  git(f.dir, "add", "docs", "src");
  git(f.dir, "commit", "-q", "-m", "the goal");
  // The slices' own two Steps are committed and complete, as they are when thermos runs.
  for (const slice of ["demo", "other"]) for (const n of [1, 2]) git(f.dir, "commit", "-q", "--allow-empty", "-m", `feat(${slice}): step ${n}`, "-m", `Factory-Step: ${slice}/${n}`);
  return f;
}
const fix = (f: Fixture, extra: string[] = [], env: Record<string, string> = {}, files = "src/b.ts", id = "B1") =>
  factory(f, ["thermos-fix", GOAL, id, "--kind", "bug", "--brief", BRIEF, "--files", files, "--no-push", ...extra], env);
const stopText = (f: Fixture, slice: string): string => {
  const dir = path.join(f.dir, ".run-logs", slice);
  return [path.join(dir, "stop.md"), ...fs.readdirSync(dir).filter((n) => n.startsWith("stop-detail")).map((n) => path.join(dir, n))].filter((x) => fs.existsSync(x)).map((x) => fs.readFileSync(x, "utf8")).join("\n");
};
const grepCount = (f: Fixture, re: string): number => git(f.dir, "log", "--format=%H", "-E", `--grep=${re}`).split("\n").filter(Boolean).length;

test("E2E-120: thermos-fix refuses a bad finding id, a missing or unreadable brief or files, a missing decomposition, an empty Run order, a protected branch and a dirty tree, and does nothing", () => {
  const f = makeGoal();
  const refused = (r: { machine: string }, why: string): void => expect(r.machine).toBe(`FACTORY: thermos-fix REFUSED ${why}`);
  refused(factory(f, ["thermos-fix", GOAL, "b1", "--brief", BRIEF, "--files", "src/b.ts"]), "bad-finding-id");
  refused(factory(f, ["thermos-fix", GOAL, "B", "--brief", BRIEF, "--files", "src/b.ts"]), "bad-finding-id");
  refused(factory(f, ["thermos-fix", GOAL, "--brief", BRIEF, "--files", "src/b.ts"]), "bad-finding-id");
  refused(factory(f, ["thermos-fix", GOAL, "B1", "--files", "src/b.ts"]), "missing-brief");
  refused(factory(f, ["thermos-fix", GOAL, "B1", "--brief", "nope.md", "--files", "src/b.ts"]), "brief-missing");
  refused(factory(f, ["thermos-fix", GOAL, "B1", "--brief", BRIEF]), "missing-files");
  refused(factory(f, ["thermos-fix", GOAL, "B1", "--brief", BRIEF, "--files", "../x.ts"]), "bad-files");
  refused(factory(f, ["thermos-fix", "Bad Goal", "B1", "--brief", BRIEF, "--files", "src/b.ts"]), "bad-slug");
  refused(factory(f, ["thermos-fix", "nogoal", "B1", "--brief", BRIEF, "--files", "src/b.ts"]), "decomposition-missing");
  write(f.dir, "docs/requirements/empty.md", "# Empty\n\n## Run order\n\nnone\n");
  refused(factory(f, ["thermos-fix", "empty", "B1", "--brief", BRIEF, "--files", "src/b.ts"]), "no-slices-in-run-order");
  refused(factory(makeGoal("main"), ["thermos-fix", GOAL, "B1", "--brief", BRIEF, "--files", "src/b.ts"]), "protected-branch-main");
  refused(factory(f, ["thermos-fix", GOAL, "B1", "--brief", BRIEF, "--files", "src/b.ts"]), "missing-kind");
  refused(factory(f, ["thermos-fix", GOAL, "B1", "--kind", "nit", "--brief", BRIEF, "--files", "src/b.ts"]), "bad-kind");
  write(f.dir, "src/stray.ts", "export const x = 1;\n");
  refused(fix(f), "dirty-tree");
  expect(calls(f)).toHaveLength(0);
  expect(factory(f, ["thermos-fix", GOAL, "B1", "--kind", "bug", "--brief", BRIEF, "--files", "src/b.ts", "--bogus"]).machine).toBe("FACTORY: thermos-fix REFUSED unknown-flag-bogus");
});

test("E2E-121: the host slice is the last slice in Run order whose Steps list a file of the finding, else the last slice with a spec; a BLOCKED slice or one with no spec is never the host", () => {
  const slices = [{ slug: "demo", spec: SHARED_SPEC }, { slug: "other", spec: OTHER_SPEC }, { slug: "later", spec: null }];
  expect(chooseHost(["src/a.ts"], slices)?.slug).toBe("demo");
  expect(chooseHost(["src/c.ts"], slices)?.slug).toBe("other");
  expect(chooseHost(["src/a.ts", "src/c.ts"], slices)?.slug).toBe("other");
  expect(chooseHost(["src/shared.ts"], slices)?.slug).toBe("other");
  expect(chooseHost(["src/unlisted.ts"], slices)?.slug).toBe("other");
  expect(chooseHost(["src/a.ts"], [{ slug: "demo", spec: SHARED_SPEC }, { slug: "none", spec: null }])?.slug).toBe("demo");
  expect(chooseHost(["src/a.ts"], [{ slug: "none", spec: null }])).toBeNull();
  // Through the command (the writer is refused, so only the choice and its printout are looked at).
  const f = makeGoal();
  const a = fix(f, [], plan(writer(SHARED_SPEC + "\nextra rule line\n")), "src/a.ts");
  const g = makeGoal();
  expect(a.text).toContain("host slice: demo (the last slice in Run order whose Steps list one of the finding's files)");
  const s = fix(g, [], plan(writer(SHARED_SPEC)), "src/shared.ts");
  expect(s.text).toContain("host slice: other");
  expect(s.machine).toMatch(/^FACTORY: thermos-fix FAIL thermos-fix-refused/);
  const u = fix(makeGoal(), [], plan(writer(SHARED_SPEC)), "src/unlisted.ts");
  expect(u.text).toContain("host slice: other (no slice lists the finding's files: the last slice in Run order)");
});

test("E2E-122: the Step check: exactly one new last Step named for the finding, Risk high, no rule changed", () => {
  expect(stepsOf(SHARED_SPEC).map((s) => s.number)).toEqual([1, 2]);
  expect(checkAddedStep(SHARED_SPEC, withStep(), "B1")).toEqual([]);
  expect(fixStepOf(withStep(), "B1")?.number).toBe(3);
  expect(fixStepOf(withStep(), "B2")).toBeNull();
  expect(checkAddedStep(SHARED_SPEC, SHARED_SPEC, "B1").join(" ")).toContain("expected exactly one new Step");
  expect(checkAddedStep(SHARED_SPEC, withStep(withStep(), FIX_STEP("thermos fix (B1): again", "high", 4)), "B1").join(" ")).toContain("found 4 Step(s)");
  expect(checkAddedStep(SHARED_SPEC, withStep(SHARED_SPEC, FIX_STEP("fix b")), "B1").join(" ")).toContain('"thermos fix (B1)"');
  expect(checkAddedStep(SHARED_SPEC, withStep(SHARED_SPEC, FIX_STEP("thermos fix (B2): other")), "B1").join(" ")).toContain('"thermos fix (B1)"');
  expect(checkAddedStep(SHARED_SPEC, withStep(SHARED_SPEC, FIX_STEP(undefined, "low")), "B1").join(" ")).toContain("Risk line");
  expect(checkAddedStep(SHARED_SPEC, withStep(SHARED_SPEC, FIX_STEP(undefined, "high", 5)), "B1").join(" ")).toContain("expected 3");
  expect(checkAddedStep(SHARED_SPEC, withStep(SHARED_SPEC.replace("Do the thing.", "Do another thing.")), "B1").join(" ")).toContain("a rule of the spec");
  // The text before the new Step is byte-identical: an edit to an earlier Step is refused (a rule-free edit inside Section 8).
  expect(checkAddedStep(SHARED_SPEC, withStep(SHARED_SPEC.replace("`src/b.ts`", "`src/zz.ts`")), "B1").join(" ")).toContain("before the new Step was changed");
  // A locked e2e file is never changed, deleted or removed by a thermos fix; only the one new file is added (a bug), none (structure).
  const GOAL_OPT = { goal: GOAL, kind: "bug" as const };
  expect(checkAddedStep(SHARED_SPEC, withStep(), "B1", GOAL_OPT)).toEqual([]);
  for (const verb of ["change", "delete", "remove"]) {
    const step = FIX_STEP().replace("  - add `e2e/g-thermos-b1.spec.ts`", `  - ${verb} \`e2e/demo.spec.ts\`\n  - add \`e2e/g-thermos-b1.spec.ts\``);
    expect(checkAddedStep(SHARED_SPEC, withStep(SHARED_SPEC, step), "B1", GOAL_OPT).join(" "), verb).toContain(`would ${verb} e2e/demo.spec.ts`);
  }
  expect(checkAddedStep(SHARED_SPEC, withStep(SHARED_SPEC, FIX_STEP().replace("g-thermos-b1", "g-other")), "B1", GOAL_OPT).join(" ")).toContain("not e2e/g-thermos-b1.spec.ts");
  // N3: a bug adds its test file; a structure fix adds none and names an e2e command in Verify.
  const noTest = FIX_STEP().replace("  - add `e2e/g-thermos-b1.spec.ts`\n", "").replace("  - `npx playwright test e2e/g-thermos-b1.spec.ts` → 0 failed\n", "");
  expect(checkAddedStep(SHARED_SPEC, withStep(SHARED_SPEC, noTest), "B1", GOAL_OPT).join(" ")).toContain("must add e2e/g-thermos-b1.spec.ts");
  expect(checkAddedStep(SHARED_SPEC, withStep(SHARED_SPEC, noTest), "B1", { goal: GOAL, kind: "structure" }).join(" ")).toContain("Verify must name");
  const structural = noTest.replace("npm run typecheck`\n", "npm run typecheck`\n  - `npx playwright test e2e/demo.spec.ts` → 0 failed\n");
  expect(checkAddedStep(SHARED_SPEC, withStep(SHARED_SPEC, structural), "B1", { goal: GOAL, kind: "structure" })).toEqual([]);
  expect(checkAddedStep(SHARED_SPEC, withStep(), "B1", { goal: GOAL, kind: "structure" }).join(" ")).toContain("adds no e2e file");
  // A Version history row after Section 8 is the plan, not a rule.
  expect(checkAddedStep(SHARED_SPEC, withStep() + "\n## Version history\n\n| Version | Note |\n| --- | --- |\n| 2 | thermos fix B1 |\n", "B1")).toEqual([]);
});

test("E2E-123: a writer that changes a rule, adds two Steps, names the wrong finding, says Risk low or reports BLOCKED is undone and stopped thermos-fix-refused, with nothing committed", () => {
  const cases: [string, Record<string, unknown>][] = [
    ["rule", writer(withStep(SHARED_SPEC.replace("Do the thing.", "Do another thing.")))],
    ["two steps", writer(withStep(withStep(), FIX_STEP("thermos fix (B1): again", "high", 4)))],
    ["wrong id", writer(withStep(SHARED_SPEC, FIX_STEP("thermos fix (B9): other")))],
    ["risk low", writer(withStep(SHARED_SPEC, FIX_STEP(undefined, "low")))],
    ["no step", writer(SHARED_SPEC)],
    ["blocked", writer(SHARED_SPEC, { status: "BLOCKED", report: { summary: "STUB-NEEDS-A-RULE" } })],
  ];
  for (const [name, rule] of cases) {
    const f = makeGoal();
    const head = git(f.dir, "rev-parse", "HEAD");
    const r = fix(f, [], plan(rule));
    expect(r.status, name).toBe(1);
    expect(r.machine, name).toMatch(/^FACTORY: thermos-fix FAIL thermos-fix-refused/);
    expect(git(f.dir, "rev-parse", "HEAD"), name).toBe(head);
    expect(fs.readFileSync(path.join(f.dir, "docs/features/demo/spec.md"), "utf8"), name).toBe(SHARED_SPEC);
    expect(git(f.dir, "status", "--porcelain", "--", "docs/features/demo/spec.md", "docs/features/demo/impact.md")).toBe("");
    expect(stations(f), name).toEqual(["spec-revise"]);
    const stop = fs.readFileSync(path.join(f.dir, ".run-logs/demo/stop.md"), "utf8");
    expect(stop, name).toContain("thermos-fix-refused");
  }
  expect(stopTokenFor("thermos-fix-refused")).toBe("thermos-fix-refused");
});

test("E2E-124: a good writer's Step is committed as 'add a thermos fix step (B1)' (not a plan correction or a rule revision), built through step, the slice re-verified, recorded; a rerun is already-done", () => {
  const f = makeGoal();
  const r = fix(f, [], plan(writer(withStep()), TESTS, IMPL));
  expect(r.status, r.text).toBe(0);
  expect(r.machine).toMatch(/^FACTORY: thermos-fix OK thermos fix B1: step 3 of demo committed [0-9a-f]+, slice re-verified$/);
  const brief = fs.readFileSync(path.join(f.dir, ".run-logs/demo/briefs/thermos-fix-B1.md"), "utf8");
  expect(brief).toContain(BRIEF);
  expect(brief).toContain("### Step 3 — thermos fix (B1)");
  expect(brief).toContain("e2e/g-thermos-b1.spec.ts");
  expect(brief).toContain("Risk: high");
  expect(brief).toContain("npm run lint:new");
  const log = subjects(f);
  const at = log.indexOf("docs(demo): add a thermos fix step (B1)");
  expect(at).toBeGreaterThan(-1);
  expect(log.some((s) => s.startsWith("feat(demo):") || s.startsWith("fix(demo):"))).toBe(true);
  const body = git(f.dir, "log", "--format=%B", "--grep=add a thermos fix step", "-1");
  expect(body).toContain("Factory-Stage: thermos-fix");
  expect(git(f.dir, "show", "--name-only", "--format=", git(f.dir, "log", "-1", "--format=%H", "--grep=add a thermos fix step").trim()).trim()).toBe("docs/features/demo/spec.md");
  expect(grepCount(f, "^docs\\(demo\\): (correct the plan|revise the spec) after a blocked task")).toBe(0);
  expect(log).toContain("docs(demo): mark implementation complete");
  expect(stations(f).filter((s) => s === "spec-revise")).toHaveLength(1);
  const goalEvents = fs.readFileSync(path.join(f.dir, "docs/requirements/g-events.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as Record<string, unknown>);
  const ev = goalEvents.find((e) => e.outcome === "thermos-fix");
  expect(ev?.type).toBe("completion");
  expect(String(ev?.detail)).toMatch(/^B1 step=3 sha=[0-9a-f]+$/);
  expect(fs.existsSync(path.join(f.dir, ".run-logs/demo/completion.md"))).toBe(true);
  const before = calls(f).length;
  const again = fix(f, [], plan(writer(withStep()), TESTS, IMPL));
  expect(again.machine).toBe("FACTORY: thermos-fix OK already-done");
  expect(calls(f)).toHaveLength(before);
});

test("E2E-125: resume after the spec commit does not dispatch the writer again; a BLOCKED Step is thermos-fix-refused", () => {
  const f = makeGoal();
  // The Step is written and committed, then the build stops (the implementer is BLOCKED).
  const first = fix(f, [], plan(writer(withStep()), TESTS, { station: "implement", status: "BLOCKED" }));
  expect(first.status).toBe(1);
  expect(first.machine).toMatch(/^FACTORY: thermos-fix FAIL thermos-fix-refused/);
  expect(subjects(f)[0]).toBe("docs(demo): add a thermos fix step (B1)");
  expect(stations(f)).toEqual(["spec-revise", "tests", "implement"]);
  expect(grepCount(f, "^docs\\(demo\\): (correct the plan|revise the spec) after a blocked task")).toBe(0);
  // The blocked step's partial work was discarded; the same command goes on from the Step, with no second writer.
  const second = fix(f, [], plan(writer(withStep() + "\nDO-NOT-WRITE\n"), TESTS, IMPL));
  expect(second.status, second.text).toBe(0);
  expect(second.text).toContain("resuming: the Step for B1 is step 3 of demo");
  expect(stations(f).filter((s) => s === "spec-revise")).toHaveLength(1);
  expect(fs.readFileSync(path.join(f.dir, "docs/features/demo/spec.md"), "utf8")).not.toContain("DO-NOT-WRITE");
});

test("E2E-126: a writer dispatch fault after the writer edited the spec leaves a clean spec, and the same command runs again", () => {
  const f = makeGoal();
  const head = git(f.dir, "rev-parse", "HEAD");
  const first = fix(f, [], { ...plan(writer(withStep())), STUB_MODE: "error" });
  expect(first.machine).toMatch(/^FACTORY: thermos-fix FAIL station-fault/);
  expect(git(f.dir, "rev-parse", "HEAD")).toBe(head);
  expect(fs.readFileSync(path.join(f.dir, "docs/features/demo/spec.md"), "utf8")).toBe(SHARED_SPEC);
  expect(git(f.dir, "status", "--porcelain", "--", "docs/features/demo/spec.md", "docs/features/demo/impact.md")).toBe("");
  const second = fix(f, [], plan(writer(withStep()), TESTS, IMPL));
  expect(second.status, second.text).toBe(0);
  expect(second.machine).toMatch(/^FACTORY: thermos-fix OK thermos fix B1: step 3 of demo/);
});

test("E2E-127: a new Step that also edits an earlier Step is refused and undone", () => {
  const f = makeGoal();
  const edited = withStep(SHARED_SPEC.replace("`src/b.ts`", "`src/zz.ts`"));
  const r = fix(f, [], plan(writer(edited)));
  expect(r.machine).toMatch(/^FACTORY: thermos-fix FAIL thermos-fix-refused/);
  expect(stopText(f, "demo")).toContain("before the new Step was changed");
  expect(fs.readFileSync(path.join(f.dir, "docs/features/demo/spec.md"), "utf8")).toBe(SHARED_SPEC);
  expect(subjects(f)).not.toContain("docs(demo): add a thermos fix step (B1)");
});

test("E2E-128: a new Step that changes an existing e2e file, or adds one other than the finding's own, is refused", () => {
  for (const [name, step] of [
    ["change", FIX_STEP().replace("  - add `e2e/g-thermos-b1.spec.ts`", "  - change `e2e/demo.spec.ts`\n  - add `e2e/g-thermos-b1.spec.ts`")],
    ["other file", FIX_STEP().replace("  - add `e2e/g-thermos-b1.spec.ts`", "  - add `e2e/g-thermos-b1.spec.ts`\n  - add `e2e/g-extra.spec.ts`")],
  ] as const) {
    const f = makeGoal();
    const r = fix(f, [], plan(writer(withStep(SHARED_SPEC, step))));
    expect(r.machine, name).toMatch(/^FACTORY: thermos-fix FAIL thermos-fix-refused/);
    expect(fs.readFileSync(path.join(f.dir, "docs/features/demo/spec.md"), "utf8"), name).toBe(SHARED_SPEC);
  }
});

test("E2E-129: --kind bug without the finding's test file in the Step is refused; --kind structure with no e2e file and an e2e Verify is built", () => {
  const noTest = FIX_STEP().replace("  - add `e2e/g-thermos-b1.spec.ts`\n", "").replace("  - `npx playwright test e2e/g-thermos-b1.spec.ts` → 0 failed\n", "  - `npx playwright test e2e/demo.spec.ts` → 0 failed\n");
  const bug = makeGoal();
  const refused = fix(bug, [], plan(writer(withStep(SHARED_SPEC, noTest))));
  expect(refused.machine).toMatch(/^FACTORY: thermos-fix FAIL thermos-fix-refused/);
  expect(stopText(bug, "demo")).toContain("must add e2e/g-thermos-b1.spec.ts");
  expect(fs.readFileSync(path.join(bug.dir, "docs/features/demo/spec.md"), "utf8")).toBe(SHARED_SPEC);
  const structure = makeGoal();
  const ok = fix(structure, ["--kind", "structure"], plan(writer(withStep(SHARED_SPEC, noTest)), IMPL));
  expect(ok.status, ok.text).toBe(0);
  expect(subjects(structure)).toContain("docs(demo): add a thermos fix step (B1)");
});

test("E2E-135: a BLOCKED host slice is never chosen, even when its spec lists the finding's file", () => {
  const f = makeGoal();
  write(f.dir, "docs/features/later/spec.md", SPEC.replace("`src/a.ts`", "`src/z.ts`"));
  git(f.dir, "add", "docs");
  git(f.dir, "commit", "-q", "-m", "the blocked slice's spec");
  const r = fix(f, [], plan(writer(SHARED_SPEC)), "src/z.ts");
  expect(r.text).toContain("host slice: other (no slice lists the finding's files: the last slice in Run order)");
});

test("E2E-136: a BLOCKED Step's partial work is discarded; a rerun that finds the work done still records the thermos-fix event once", () => {
  const f = makeGoal();
  const first = fix(f, [], plan(writer(withStep()), TESTS, { station: "implement", status: "BLOCKED", write: { "src/b.ts": "export const partial = 1;\n" } }));
  expect(first.machine).toMatch(/^FACTORY: thermos-fix FAIL thermos-fix-refused/);
  expect(fs.existsSync(path.join(f.dir, "e2e/g-thermos-b1.spec.ts"))).toBe(false);
  expect(git(f.dir, "status", "--porcelain", "--", "src", "e2e")).toBe("");
  const second = fix(f, [], plan(writer(withStep()), TESTS, IMPL));
  expect(second.status, second.text).toBe(0);
  const events = path.join(f.dir, "docs/requirements/g-events.jsonl");
  const count = (): number => fs.readFileSync(events, "utf8").split("\n").filter((l) => l.includes('"thermos-fix"')).length;
  expect(count()).toBe(1);
  // The event lost (a crash between the commit and the record): the rerun answers already-done and writes it back, once.
  fs.writeFileSync(events, fs.readFileSync(events, "utf8").split("\n").filter((l) => !l.includes('"thermos-fix"')).join("\n"));
  expect(fix(f, [], plan(writer(withStep()))).machine).toBe("FACTORY: thermos-fix OK already-done");
  expect(count()).toBe(1);
  expect(fix(f, [], plan(writer(withStep()))).machine).toBe("FACTORY: thermos-fix OK already-done");
  expect(count()).toBe(1);
});

test("E2E-154: a BLOCKED Step's reason survives the discard: the worker's report is kept under blocked/ and its summary is in the stop", () => {
  const f = makeGoal();
  const r = fix(f, [], plan(writer(withStep()), TESTS, { station: "implement", status: "BLOCKED", report: { summary: "STUB-WHY-BLOCKED" } }));
  expect(r.machine).toMatch(/^FACTORY: thermos-fix FAIL thermos-fix-refused/);
  expect(stopText(f, "demo")).toContain("reason: STUB-WHY-BLOCKED");
  const kept = path.join(f.dir, ".run-logs/demo/blocked/thermos-b1");
  expect(fs.readdirSync(kept).some((n) => /^implement-3-a\d+\.json$/.test(n))).toBe(true);
});
