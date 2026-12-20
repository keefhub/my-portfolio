import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { needsServer } from "../scripts/needs-server";
import { STATIONS } from "../scripts/factory/stations";
import { STOP_TOKENS, isKnownStop } from "../scripts/factory/stops";
import { EVENT_SCHEMA, ROOT, calls, factory, git, makeRepo, plan, stations, write, type Fixture } from "./support/factory-fixtures";
import { validate } from "../scripts/factory/schema";

// The design stage of the conveyor (docs/factory/design-stage.md): `factory design <goal>`, `design-lint`, the three goal-level
// stations and where a design bites in a slice (spec writer, check:spec, gate). Node only: no browser, no Next server.
// Throwaway repositories and stub workers of e2e/support/factory-fixtures.ts; the stub designer, reviewer and test author
// write their files through STUB_PLAN rules.

const GOAL = "demo-goal";
const INTENT = `docs/requirements/${GOAL}-intent.md`;
const DECOMP = `docs/requirements/${GOAL}.md`;
const DESIGN = `docs/requirements/${GOAL}-design.md`;
const MAP = "docs/factory/extension-points.md";
const DSPEC = `e2e/${GOAL}-design.spec.ts`;
const GOAL_EVENTS = `docs/requirements/${GOAL}-events.jsonl`;
const STOP_FILE = `.run-logs/${GOAL}/stop.md`;

// ---- sample files ------------------------------------------------------------------------------------------------------

const INTENT_TEXT = `# Intent: demo goal\n\nStatus: ready\n\nThe owner wants a demo goal.\n`;
const DECOMP_TEXT = `# Demo goal\n\n## Run order\n\nDependency order, earliest first. Status is one of \`pending\`, \`written\`, \`BLOCKED: <what it needs>\`.\n\n| # | Slug | Why here | Status |\n| --- | --- | --- | --- |\n| 1 | \`alpha-one\` | First | written |\n| 2 | \`beta-two\` | Second | written |\n| 3 | \`gamma-three\` | Third | BLOCKED: needs a service |\n`;
const MAP_EMPTY = `# Extension points\n\nThe app's extension points across goals.\n\n| Point | Where | How a feature extends it | Recorded by |\n| --- | --- | --- | --- |\n`;
const MAP_ROW = `| thing registry | \`src/lib/registry.ts\` | add a row to the table | ${GOAL} |\n`;

const HEADER = `# Design: ${GOAL}\n\nStatus: draft\nIntent: ${INTENT}\nDecomposition: ${DECOMP}\n\n`;
const S_MODULES = `## Modules\n- \`src/lib/alpha.ts\`: the alpha logic. May import: \`src/lib/shared.ts\`. Must not import: \`src/app/**\`.\n\n`;
const S_HELPERS = `## Shared helpers\n- \`formatThing\` in \`src/lib/shared.ts\`: formats a thing. Used by: \`alpha-one\`, \`beta-two\`.\n\n`;
const S_POINTS = `## Extension points\n- thing registry: \`src/lib/registry.ts\`. A slice extends it by adding a row. Used by: \`alpha-one\`, \`beta-two\`.\n\n`;
const S_BOUNDS = `## Boundaries\n- B1: no file under \`src/app/\` imports \`src/lib/alpha.ts\` directly.\n- B2: \`src/lib/shared.ts\` imports nothing from \`src/app/\`.\n\n`;
const SLICE_ALPHA = `### alpha-one\nAdds:\n- \`src/lib/alpha.ts\`\n- \`src/lib/shared.ts\`\nChanges:\n- \`src/b.ts\`\nUses: formatThing, thing registry\n\n`;
const SLICE_BETA = `### beta-two\nAdds:\n- \`src/lib/beta.ts\`\nChanges:\n- \`src/lib/alpha.ts\`\nUses: formatThing\n`;
const S_SLICES = `## Slices\n${SLICE_ALPHA}${SLICE_BETA}`;

const GOOD = HEADER + S_MODULES + S_HELPERS + S_POINTS + S_BOUNDS + S_SLICES;
/** B2 renamed B3: the numbering has a gap (DL-6). */
const BROKEN = GOOD.replace("- B2:", "- B3:");

/** A design whose only slice is `slice`, adding `adds`. Every section is present. */
const sliceDesign = (slice: string, adds: string[]): string =>
  HEADER + S_MODULES + S_HELPERS + S_POINTS + S_BOUNDS + `## Slices\n### ${slice}\nAdds:\n${adds.map((a) => `- \`${a}\`\n`).join("")}Changes:\nUses: formatThing\n`;

const specText = (ids: string[]): string => ids.map((id) => `test("DESIGN-${id}: a rule", () => {});\n`).join("");

const DESIGNER_OK = { station: "design", write: { [DESIGN]: GOOD, [MAP]: MAP_EMPTY + MAP_ROW } };
const DESIGNER_BROKEN = { station: "design", write: { [DESIGN]: BROKEN, [MAP]: MAP_EMPTY + MAP_ROW } };
const DTESTS_OK = { station: "design-tests", write: { [DSPEC]: specText(["B1", "B2"]) } };
const REVIEW_FAILS = {
  station: "design-review",
  status: "FAIL",
  report: { summary: "REVIEW-SUMMARY-QQ1", findings: [{ file: DESIGN, line: 3, severity: "blocking", summary: "REVIEW-FINDING-QQ2" }] },
};

/** A throwaway repository with the three stage agent files, an intent, a decomposition (two slices and one BLOCKED), their stories and an empty map. No design yet. */
function makeDesignRepo(branch = "work"): Fixture {
  const f = makeRepo(branch);
  write(f.dir, ".claude/agents/pipeline-designer.md", `---\nname: pipeline-designer\ndescription: stub\nmodel: opus\n---\n\nbody\n`);
  write(f.dir, ".claude/agents/design-reviewer.md", `---\nname: design-reviewer\ndescription: stub\nmodel: sonnet\n---\n\nbody\n`);
  write(f.dir, INTENT, INTENT_TEXT);
  write(f.dir, DECOMP, DECOMP_TEXT);
  write(f.dir, MAP, MAP_EMPTY);
  for (const s of ["alpha-one", "beta-two"]) write(f.dir, `docs/features/${s}/story.md`, `# ${s}\n\nScenario: a thing\n`);
  git(f.dir, "add", ".claude", "docs");
  git(f.dir, "commit", "-q", "-m", "design fixture");
  return f;
}

const commitCount = (f: Fixture): number => Number(git(f.dir, "rev-list", "--count", "HEAD").trim());
const designCommits = (f: Fixture): string => git(f.dir, "log", "--format=%H", "--grep=Factory-Stage: design").trim();
const goalEvents = (f: Fixture): Record<string, unknown>[] => {
  const file = path.join(f.dir, GOAL_EVENTS);
  return fs.existsSync(file) ? fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as Record<string, unknown>) : [];
};
const prompt = (f: Fixture, n: number): string => calls(f)[n]![1]!;
const briefText = (f: Fixture, n: number): string => {
  const m = /^Brief: (.*)$/m.exec(prompt(f, n));
  expect(m, `call ${n} was given a brief`).not.toBeNull();
  return fs.readFileSync(path.resolve(f.dir, m![1]!.trim()), "utf8");
};
const verifyCalls = (f: Fixture): string[][] => {
  const file = path.join(f.stubDir, "verify.jsonl");
  return fs.existsSync(file) ? fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as string[]) : [];
};
const DESIGN_RUN = ["design", GOAL, "--no-push"];

// ---- E2E-01 .. E2E-02: the stations -------------------------------------------------------------------------------------

test("E2E-01: dispatch design runs pipeline-designer with --model opus; a designer file saying sonnet is refused model-mismatch, and so is any other agent file saying opus", () => {
  // the table
  expect(STATIONS.design, "station design").toMatchObject({ agent: "pipeline-designer", tier: "opus", report: "spec-report" });
  expect(STATIONS["design-review"], "station design-review").toMatchObject({ agent: "design-reviewer", tier: "sonnet", report: "review-report" });
  expect(STATIONS["design-tests"], "station design-tests").toMatchObject({ agent: "pipeline-test-author", tier: "sonnet", report: "test-report" });
  // the real agent files agree with the table
  for (const [agent, model] of [["pipeline-designer", "opus"], ["design-reviewer", "sonnet"]]) {
    const file = path.join(ROOT, ".claude", "agents", `${agent}.md`);
    expect(fs.existsSync(file), `${file} exists`).toBe(true);
    expect(/^---\n[\s\S]*?^model:\s*(\S+)\s*$/m.exec(fs.readFileSync(file, "utf8"))?.[1], agent).toBe(model);
  }
  // a dispatch
  const f = makeDesignRepo();
  const ok = factory(f, ["dispatch", "design", GOAL]);
  expect(ok.status, ok.text).toBe(0);
  const argv = calls(f)[0];
  expect(argv[argv.indexOf("--agent") + 1]).toBe("pipeline-designer");
  expect(argv[argv.indexOf("--model") + 1]).toBe("opus");
  // the designer's file says sonnet
  write(f.dir, ".claude/agents/pipeline-designer.md", `---\nname: pipeline-designer\ndescription: stub\nmodel: sonnet\n---\n\nbody\n`);
  const wrong = factory(f, ["dispatch", "design", GOAL]);
  expect(wrong.status).toBe(2);
  expect(wrong.machine).toBe("FACTORY: dispatch REFUSED model-mismatch pipeline-designer says sonnet, table says opus");
  expect(calls(f)).toHaveLength(1);
  // any other agent saying opus
  write(f.dir, ".claude/agents/design-reviewer.md", `---\nname: design-reviewer\ndescription: stub\nmodel: opus\n---\n\nbody\n`);
  const review = factory(f, ["dispatch", "design-review", GOAL]);
  expect(review.status).toBe(2);
  expect(review.machine).toBe("FACTORY: dispatch REFUSED model-mismatch design-reviewer says opus, table says sonnet");
  write(f.dir, ".claude/agents/pipeline-implementer.md", `---\nname: pipeline-implementer\ndescription: stub\nmodel: opus\n---\n\nbody\n`);
  const impl = factory(f, ["dispatch", "implement", "demo", "1"]);
  expect(impl.status).toBe(2);
  expect(impl.machine).toBe("FACTORY: dispatch REFUSED model-mismatch pipeline-implementer says opus, table says sonnet");
  expect(calls(f)).toHaveLength(1);
});

test("E2E-02: a goal-level dispatch prompt names the goal and the intent, decomposition, design and map paths, and no feature directory; its event lands in docs/requirements/<goal>-events.jsonl and validates", () => {
  const f = makeDesignRepo();
  for (const station of ["design", "design-review", "design-tests"]) {
    const r = factory(f, ["dispatch", station, GOAL]);
    expect(r.status, `${station}: ${r.text}`).toBe(0);
  }
  expect(calls(f)).toHaveLength(3);
  for (let i = 0; i < 3; i++) {
    const p = prompt(f, i);
    expect(p, `call ${i}`).toContain(GOAL);
    for (const want of [INTENT, DECOMP, DESIGN, MAP]) expect(p, `call ${i} names ${want}`).toContain(want);
    expect(p, `call ${i}`).not.toContain("Feature directory");
    expect(p, `call ${i}`).not.toContain("docs/features/");
  }
  expect(stations(f)).toEqual(["design", "design-review", "design-tests"]);
  const list = goalEvents(f);
  expect(list.map((e) => `${e.type}:${e.station}`)).toEqual(["dispatch:design", "dispatch:design-review", "dispatch:design-tests"]);
  for (const e of list) {
    expect(e.slug).toBe(GOAL);
    expect(validate(e, EVENT_SCHEMA), JSON.stringify(e)).toEqual([]);
  }
  expect(fs.existsSync(path.join(f.dir, "docs/features", GOAL, "events.jsonl"))).toBe(false);
});

// ---- E2E-03: refusals ----------------------------------------------------------------------------------------------------

test("E2E-03: design is refused with nothing run when the intent or the decomposition is missing, or on a protected branch", () => {
  const nothingRan = (f: Fixture, before: number): void => {
    expect(calls(f)).toHaveLength(0);
    expect(commitCount(f)).toBe(before);
    expect(fs.existsSync(path.join(f.dir, GOAL_EVENTS))).toBe(false);
    expect(fs.existsSync(path.join(f.dir, DESIGN))).toBe(false);
  };
  const noIntent = makeDesignRepo();
  fs.rmSync(path.join(noIntent.dir, INTENT));
  const a = factory(noIntent, DESIGN_RUN);
  expect(a.status, a.text).toBe(2);
  expect(a.machine).toBe("FACTORY: design REFUSED intent-missing");
  nothingRan(noIntent, 2);

  const noDecomp = makeDesignRepo();
  fs.rmSync(path.join(noDecomp.dir, DECOMP));
  const b = factory(noDecomp, DESIGN_RUN);
  expect(b.status, b.text).toBe(2);
  expect(b.machine).toBe("FACTORY: design REFUSED decomposition-missing");
  nothingRan(noDecomp, 2);

  for (const branch of ["develop", "main"]) {
    const prot = makeDesignRepo(branch);
    const c = factory(prot, DESIGN_RUN);
    expect(c.status, c.text).toBe(2);
    expect(c.machine).toBe(`FACTORY: design REFUSED protected-branch-${branch}`);
    nothingRan(prot, 2);
  }

  const detached = makeDesignRepo();
  git(detached.dir, "checkout", "-q", "--detach");
  const d = factory(detached, DESIGN_RUN);
  expect(d.machine).toBe("FACTORY: design REFUSED detached-head");
  nothingRan(detached, 2);

  const bad = makeDesignRepo();
  const e = factory(bad, ["design", "Bad_Goal", "--no-push"]);
  expect(e.status).toBe(2);
  expect(e.machine).toBe("FACTORY: design REFUSED bad-slug");
  nothingRan(bad, 2);
});

// ---- E2E-04: design-lint -------------------------------------------------------------------------------------------------

test("E2E-04: design-lint passes a well-formed design and fails each of DL-1 … DL-6 broken one at a time, naming the rule", () => {
  test.setTimeout(180_000);
  const f = makeDesignRepo();
  const lint = (text: string): ReturnType<typeof factory> => {
    write(f.dir, DESIGN, text);
    return factory(f, ["design-lint", GOAL]);
  };
  const good = lint(GOOD);
  expect(good.status, good.text).toBe(0);
  expect(good.machine).toMatch(/^FACTORY: design-lint OK/);

  const swap = (a: string, b: string): string => HEADER + [S_MODULES, S_HELPERS, S_POINTS, S_BOUNDS, S_SLICES].map((s) => (s === a ? b : s === b ? a : s)).join("");
  const broken: Record<string, string> = {
    "DL-1 a section missing": GOOD.replace(S_MODULES, ""),
    "DL-1 a section twice": GOOD.replace(S_HELPERS, S_HELPERS + S_HELPERS),
    "DL-1 sections out of order": swap(S_MODULES, S_HELPERS),
    "DL-2 status is neither draft nor reviewed": GOOD.replace("Status: draft", "Status: wip"),
    "DL-2 status missing": GOOD.replace("Status: draft\n", ""),
    "DL-2 intent names a file that does not exist": GOOD.replace(INTENT, "docs/requirements/nowhere-intent.md"),
    "DL-2 decomposition line missing": GOOD.replace(`Decomposition: ${DECOMP}\n`, ""),
    "DL-3 a slice of the run order is missing": GOOD.replace(SLICE_BETA, ""),
    "DL-3 a BLOCKED slice is designed": GOOD + "\n### gamma-three\nAdds:\n- `src/lib/gamma.ts`\nChanges:\nUses: formatThing\n",
    "DL-3 slices out of order": GOOD.replace(S_SLICES, `## Slices\n${SLICE_BETA.replace("Changes:\n- `src/lib/alpha.ts`\n", "Changes:\n")}\n${SLICE_ALPHA.trimEnd()}\n`),
    "DL-3 an extra ### heading": GOOD + "\n### notes\nAdds:\nChanges:\nUses: nothing\n",
    "DL-4 an Adds entry without backticks": GOOD.replace("- `src/lib/beta.ts`", "- src/lib/beta.ts"),
    "DL-4 a path added by two slices": GOOD.replace("- `src/lib/beta.ts`", "- `src/lib/alpha.ts`"),
    "DL-4 a Changes path that exists nowhere": GOOD.replace("- `src/b.ts`", "- `src/does-not-exist.ts`"),
    "DL-4 a Changes path only a later slice adds": GOOD.replace("Changes:\n- `src/b.ts`", "Changes:\n- `src/lib/beta.ts`"),
    "DL-5 Used by names an unknown slice": GOOD.replace("Used by: `alpha-one`, `beta-two`.", "Used by: `alpha-one`, `ghost-slice`."),
    "DL-6 a gap in the numbering": GOOD.replace("- B2:", "- B3:"),
    "DL-6 a repeated number": GOOD.replace("- B2:", "- B1:"),
    "DL-6 a line without a number": GOOD.replace("- B2:", "- "),
    "DL-6 no boundary at all": GOOD.replace(S_BOUNDS, "## Boundaries\n\n"),
  };
  for (const [name, text] of Object.entries(broken)) {
    expect(text, `${name}: the variant differs from the good design`).not.toBe(GOOD);
    const rule = /^DL-\d/.exec(name)![0];
    const r = lint(text);
    expect(r.status, `${name}: ${r.text}`).toBe(1);
    expect(r.machine, name).toBe(`FACTORY: design-lint FAIL ${rule}`);
    expect(r.text, `${name} names ${rule}`).toContain(rule);
  }
});

// ---- E2E-05 .. E2E-11: the chain -----------------------------------------------------------------------------------------

/** The happy path, run once: returns the repository after `design` committed. */
function happy(extra: Record<string, string> = {}, ...rules: Record<string, unknown>[]): { f: Fixture; r: ReturnType<typeof factory> } {
  const f = makeDesignRepo();
  const r = factory(f, DESIGN_RUN, { ...plan(DESIGNER_OK, DTESTS_OK, ...rules), ...extra });
  return { f, r };
}

test("E2E-05: the happy path: design, lint, review PASS, Status: reviewed set by the conveyor, design tests pass, one commit docs(<goal>): design holding exactly the design, the map, the design spec and the goal's events file, with both trailers", () => {
  const { f, r } = happy();
  expect(r.status, r.text).toBe(0);
  expect(r.machine).toMatch(/^FACTORY: design OK /);
  expect(stations(f)).toEqual(["design", "design-review", "design-tests"]);
  expect(commitCount(f)).toBe(3); // the fixture's two commits and the design commit
  expect(git(f.dir, "log", "-1", "--format=%s").trim()).toBe(`docs(${GOAL}): design`);
  expect(git(f.dir, "show", "--name-only", "--format=", "HEAD").trim().split("\n").sort()).toEqual([DESIGN, DSPEC, MAP, GOAL_EVENTS].sort());
  const message = git(f.dir, "log", "-1", "--format=%B");
  expect(message).toContain("Factory-Stage: design");
  expect(message).toContain(`Factory-Goal: ${GOAL}`);
  const committed = git(f.dir, "show", `HEAD:${DESIGN}`);
  expect(committed).toContain("Status: reviewed");
  expect(committed).not.toContain("Status: draft");
  expect(git(f.dir, "show", `HEAD:${MAP}`)).toContain("thing registry");
  // the design spec ran through verify, once, and the stub designer had written `draft`
  const v = verifyCalls(f);
  expect(v).toHaveLength(1);
  expect(v[0].join(" ")).toContain(`npx playwright test ${DSPEC}`);
  // the review was briefed with every input
  const brief = briefText(f, 1);
  for (const p of [INTENT, DECOMP, "docs/features/alpha-one/story.md", "docs/features/beta-two/story.md", DESIGN, MAP]) expect(brief, `the review brief names ${p}`).toContain(p);
  // events: goal level, valid
  const list = goalEvents(f);
  expect(list.filter((e) => e.type === "dispatch").map((e) => e.station)).toEqual(["design", "design-review", "design-tests"]);
  for (const e of list) {
    expect(e.slug).toBe(GOAL);
    expect(validate(e, EVENT_SCHEMA), JSON.stringify(e)).toEqual([]);
  }
});

test("E2E-06: a failed lint gets one more design attempt with the lint output as its brief; a second failure is stop design-failed and nothing is committed", () => {
  // the second attempt repairs it
  const fixed = makeDesignRepo();
  const ok = factory(fixed, DESIGN_RUN, plan({ ...DESIGNER_BROKEN, attempt: 1 }, { ...DESIGNER_OK, attempt: 2 }, DTESTS_OK));
  expect(ok.status, ok.text).toBe(0);
  expect(stations(fixed)).toEqual(["design", "design", "design-review", "design-tests"]);
  expect(prompt(fixed, 1)).toContain("Attempt: 2.");
  expect(briefText(fixed, 1)).toContain("DL-6");
  expect(designCommits(fixed)).not.toBe("");

  // a second failure
  const f = makeDesignRepo();
  const r = factory(f, DESIGN_RUN, plan(DESIGNER_BROKEN, DTESTS_OK));
  expect(r.status, r.text).toBe(1);
  expect(r.machine).toMatch(/^FACTORY: design FAIL design-failed/);
  expect(stations(f)).toEqual(["design", "design"]);
  expect(prompt(f, 1)).toContain("Attempt: 2.");
  expect(briefText(f, 1)).toContain("DL-6");
  expect(fs.readFileSync(path.join(f.dir, STOP_FILE), "utf8")).toContain("design-failed");
  expect(goalEvents(f).filter((e) => e.type === "stop").at(-1)).toMatchObject({ outcome: "design-failed", slug: GOAL });
  expect(commitCount(f)).toBe(2);
  expect(designCommits(f)).toBe("");
});

test("E2E-07: a FAIL review gets one more design attempt with the review report as its brief, then lint and review again; a second FAIL is stop design-failed", () => {
  // the first review fails, the second passes
  const f = makeDesignRepo();
  const ok = factory(f, DESIGN_RUN, plan({ ...REVIEW_FAILS, attempt: 1 }, DESIGNER_OK, DTESTS_OK));
  expect(ok.status, ok.text).toBe(0);
  expect(stations(f)).toEqual(["design", "design-review", "design", "design-review", "design-tests"]);
  expect(prompt(f, 2)).toContain("Attempt: 2.");
  const brief = briefText(f, 2);
  expect(brief).toContain("REVIEW-FINDING-QQ2");
  expect(designCommits(f)).not.toBe("");

  // both fail
  const g = makeDesignRepo();
  const r = factory(g, DESIGN_RUN, plan(DESIGNER_OK, REVIEW_FAILS, DTESTS_OK));
  expect(r.status, r.text).toBe(1);
  expect(r.machine).toMatch(/^FACTORY: design FAIL design-failed/);
  expect(stations(g)).toEqual(["design", "design-review", "design", "design-review"]);
  expect(fs.readFileSync(path.join(g.dir, STOP_FILE), "utf8")).toContain("design-failed");
  expect(commitCount(g)).toBe(2);
  expect(designCommits(g)).toBe("");
});

test("E2E-08: a lint failure then a review failure use up the two attempts: stop design-failed, no third design dispatch", () => {
  const f = makeDesignRepo();
  const r = factory(f, DESIGN_RUN, plan({ ...DESIGNER_BROKEN, attempt: 1 }, { ...DESIGNER_OK, attempt: 2 }, REVIEW_FAILS, DTESTS_OK));
  expect(r.status, r.text).toBe(1);
  expect(r.machine).toMatch(/^FACTORY: design FAIL design-failed/);
  expect(stations(f)).toEqual(["design", "design", "design-review"]);
  expect(designCommits(f)).toBe("");

  // and the other way round: a review failure, then a design whose lint fails
  const g = makeDesignRepo();
  const s = factory(g, DESIGN_RUN, plan({ ...DESIGNER_OK, attempt: 1 }, { ...DESIGNER_BROKEN, attempt: 2 }, { ...REVIEW_FAILS, attempt: 1 }, DTESTS_OK));
  expect(s.status, s.text).toBe(1);
  expect(s.machine).toMatch(/^FACTORY: design FAIL design-failed/);
  expect(stations(g)).toEqual(["design", "design-review", "design"]);
  expect(designCommits(g)).toBe("");
});

test("E2E-09: design tests that fail on the current tree get one more try; failing again is stop design-failed; a test file missing a DESIGN-B<n> test for a rule is the same failure", () => {
  // fail once, then pass
  const once = happy({ VERIFY_PLAN: "[1,0]" });
  expect(once.r.status, once.r.text).toBe(0);
  expect(stations(once.f)).toEqual(["design", "design-review", "design-tests", "design-tests"]);
  expect(prompt(once.f, 3)).toContain("Attempt: 2.");
  expect(briefText(once.f, 3)).toContain("VERIFY-DIGEST-LINE-5");
  expect(verifyCalls(once.f)).toHaveLength(2);
  expect(designCommits(once.f)).not.toBe("");

  // fail twice
  const twice = happy({ VERIFY_PLAN: "[1,1]" });
  expect(twice.r.status, twice.r.text).toBe(1);
  expect(twice.r.machine).toMatch(/^FACTORY: design FAIL design-failed/);
  expect(stations(twice.f)).toEqual(["design", "design-review", "design-tests", "design-tests"]);
  expect(designCommits(twice.f)).toBe("");
  expect(commitCount(twice.f)).toBe(2);

  // a rule without its test (B2 missing), twice
  const missing = { station: "design-tests", write: { [DSPEC]: specText(["B1"]) } };
  const m = makeDesignRepo();
  const mr = factory(m, DESIGN_RUN, plan(DESIGNER_OK, missing));
  expect(mr.status, mr.text).toBe(1);
  expect(mr.machine).toMatch(/^FACTORY: design FAIL design-failed/);
  expect(stations(m)).toEqual(["design", "design-review", "design-tests", "design-tests"]);
  expect(designCommits(m)).toBe("");

  // a rule without its test, then the second attempt writes both
  const m2 = makeDesignRepo();
  const mr2 = factory(m2, DESIGN_RUN, plan(DESIGNER_OK, { ...missing, attempt: 1 }, { ...DTESTS_OK, attempt: 2 }));
  expect(mr2.status, mr2.text).toBe(0);
  expect(stations(m2)).toEqual(["design", "design-review", "design-tests", "design-tests"]);
  expect(designCommits(m2)).not.toBe("");

  // two tests for one rule are not "exactly one"
  const dup = { station: "design-tests", write: { [DSPEC]: specText(["B1", "B1", "B2"]) } };
  const d = makeDesignRepo();
  const dr = factory(d, DESIGN_RUN, plan(DESIGNER_OK, dup));
  expect(dr.status, dr.text).toBe(1);
  expect(dr.machine).toMatch(/^FACTORY: design FAIL design-failed/);
  expect(designCommits(d)).toBe("");
});

test("E2E-10: a designer BLOCKED is stop design-failed at once", () => {
  const f = makeDesignRepo();
  const r = factory(f, DESIGN_RUN, plan({ station: "design", status: "BLOCKED", report: { summary: "DESIGNER-BLOCKED-TEXT-9" } }, DESIGNER_OK, DTESTS_OK));
  expect(r.status, r.text).toBe(1);
  expect(r.machine).toMatch(/^FACTORY: design FAIL design-failed/);
  expect(stations(f)).toEqual(["design"]);
  const stop = fs.readFileSync(path.join(f.dir, STOP_FILE), "utf8");
  expect(stop).toContain("design-failed");
  expect(stop).toContain("DESIGNER-BLOCKED-TEXT-9");
  expect(goalEvents(f).filter((e) => e.type === "stop").at(-1)).toMatchObject({ outcome: "design-failed" });
  expect(commitCount(f)).toBe(2);
  expect(fs.existsSync(path.join(f.dir, DESIGN))).toBe(false);
});

test("E2E-11: running design again after its commit is OK already-done with no dispatch", () => {
  const { f, r } = happy();
  expect(r.status, r.text).toBe(0);
  const calling = calls(f).length;
  const head = git(f.dir, "rev-parse", "HEAD").trim();
  const again = factory(f, DESIGN_RUN, plan(DESIGNER_OK, DTESTS_OK));
  expect(again.status, again.text).toBe(0);
  expect(again.machine).toBe("FACTORY: design OK already-done");
  expect(calls(f)).toHaveLength(calling);
  expect(git(f.dir, "rev-parse", "HEAD").trim()).toBe(head);
  expect(verifyCalls(f)).toHaveLength(1);
});

// ---- E2E-12 .. E2E-16: where the design bites ------------------------------------------------------------------------------

test("E2E-12: the spec writer's prompt names the design when one names the slice, and does not when none does", () => {
  const f = makeDesignRepo();
  write(f.dir, DESIGN, GOOD);
  const line = new RegExp(`^Design: ${DESIGN.replace(/[.]/g, "\\.")}$`, "m");
  for (const station of ["spec-write", "spec-revise"]) {
    const why = station === "spec-revise" ? ["--reason", "review"] : [];
    const named = factory(f, ["dispatch", station, "alpha-one", ...why]);
    expect(named.status, `${station}: ${named.text}`).toBe(0);
    const other = factory(f, ["dispatch", station, "demo", ...why]);
    expect(other.status, `${station} demo: ${other.text}`).toBe(0);
  }
  const all = calls(f).map((a) => a[1]);
  expect(all).toHaveLength(4);
  expect(all[0]).toMatch(line);
  expect(all[1]).not.toContain("Design:");
  expect(all[2]).toMatch(line);
  expect(all[3]).not.toContain("Design:");
  // no design at all
  const plain = makeRepo();
  expect(factory(plain, ["dispatch", "spec-write", "demo"]).status).toBe(0);
  expect(prompt(plain, 0)).not.toContain("Design:");
});

/** Runs scripts/check-spec.sh of this repository in the fixture; returns its lines. */
function checkSpec(f: Fixture, slug: string): string {
  const r = spawnSync("bash", [path.join(ROOT, "scripts", "check-spec.sh"), slug], { cwd: f.dir, encoding: "utf8", timeout: 60_000 });
  return (r.stdout ?? "") + (r.stderr ?? "");
}

test("E2E-13: check:spec DESIGN fails a spec that adds a non-test file the slice's Adds lacks, passes when all are listed, and SKIPs when no design names the slice", () => {
  const f = makeDesignRepo();
  // the demo spec adds src/a.ts and two test files, and changes src/b.ts
  write(f.dir, DESIGN, sliceDesign("demo", ["src/other.ts"]));
  const lacking = checkSpec(f, "demo");
  expect(lacking).toMatch(/^FAIL DESIGN /m);
  expect(lacking).toMatch(/^FAIL DESIGN .*src\/a\.ts/m);
  expect(lacking).not.toMatch(/^FAIL DESIGN .*e2e\/demo/m); // test files are excepted

  write(f.dir, DESIGN, sliceDesign("demo", ["src/a.ts"]));
  const listed = checkSpec(f, "demo");
  expect(listed).toMatch(/^PASS DESIGN /m);
  expect(listed).not.toMatch(/^FAIL DESIGN /m);

  write(f.dir, DESIGN, GOOD); // names alpha-one and beta-two only
  const none = checkSpec(f, "demo");
  expect(none).toMatch(/^SKIP DESIGN /m);
  expect(none).not.toMatch(/^FAIL DESIGN /m);

  fs.rmSync(path.join(f.dir, DESIGN));
  expect(checkSpec(f, "demo")).toMatch(/^SKIP DESIGN /m);
});

/** A repository where a design names the slice `demo` and a stub `verify` records its command and fails with DESIGN_VERIFY_EXIT. */
function gateRepo(design: string): Fixture {
  const f = makeDesignRepo();
  write(f.dir, DESIGN, design);
  write(f.dir, DSPEC, specText(["B1", "B2"]));
  write(
    f.dir,
    "tools/verify.js",
    `const fs = require("fs"), path = require("path");
fs.appendFileSync(path.join(process.env.STUB_DIR, "verify.jsonl"), JSON.stringify(process.argv.slice(2)) + "\\n");
const code = Number(process.env.DESIGN_VERIFY_EXIT || 0);
// A Playwright-style report: each test of the spec in the command passed, except DESIGN-B2 (the failing rule) when the run fails.
if (process.env.VERIFY_PLAYWRIGHT_JSON) {
  const suites = [];
  for (const file of new Set(process.argv.slice(2).join(" ").match(/e2e\\/\\S+\\.spec\\.ts/g) || [])) {
    if (!fs.existsSync(file)) continue;
    const specs = [];
    fs.readFileSync(file, "utf8").split("\\n").forEach((l, i) => {
      const t = /test(?:\\.\\w+)?\\("([^"]+)"/.exec(l);
      if (t) specs.push({ title: t[1], line: i + 1, tests: [{ status: t[1].includes("[runtime-skip]") || /test\\.(skip|fixme)/.test(l) ? "skipped" : code && t[1].startsWith("DESIGN-B2:") ? "unexpected" : "expected" }] });
    });
    suites.push({ file, specs });
  }
  fs.mkdirSync(path.dirname(process.env.VERIFY_PLAYWRIGHT_JSON), { recursive: true });
  fs.writeFileSync(process.env.VERIFY_PLAYWRIGHT_JSON, JSON.stringify({ suites, errors: [] }));
}
if (code) { console.log("[playwright] 1 failed"); console.log("FAIL ${DSPEC}:7 DESIGN-B2: shared imports nothing from app"); } else console.log("[playwright] 2 passed");
process.exit(code);
`,
  );
  git(f.dir, "add", "docs", "e2e", "tools");
  git(f.dir, "commit", "-q", "-m", "design and gate fixture");
  return f;
}

test("E2E-14: the gate runs the design spec for a slice a design names and turns its failure into mech-fail; for a slice no design names it runs nothing extra", () => {
  const named = sliceDesign("demo", ["src/a.ts"]);
  // passes
  const ok = gateRepo(named);
  const g = factory(ok, ["gate", "demo", "1"]);
  expect(g.status, g.text).toBe(0);
  const v = verifyCalls(ok);
  expect(v).toHaveLength(1);
  expect(v[0].join(" ")).toContain(DSPEC);
  expect(JSON.parse(fs.readFileSync(path.join(ok.dir, ".run-logs/demo/gate-1.json"), "utf8"))).toMatchObject({ mech: "PASS" });

  // the design spec fails: mech-fail naming the rule
  const bad = gateRepo(named);
  const b = factory(bad, ["gate", "demo", "1"], { DESIGN_VERIFY_EXIT: "1" });
  expect(b.status, b.text).toBe(1);
  expect(b.machine).toMatch(/^FACTORY: gate FAIL mech-fail/);
  expect(b.text).toContain("DESIGN-B2");
  expect(JSON.parse(fs.readFileSync(path.join(bad.dir, ".run-logs/demo/gate-1.json"), "utf8"))).toMatchObject({ mech: "FAIL" });
  expect(verifyCalls(bad)).toHaveLength(1);

  // check:task itself failed: the design spec is not run on top of it
  const mech = gateRepo(named);
  const m = factory(mech, ["gate", "demo", "1"], { FIX_MECH: "FAIL", DESIGN_VERIFY_EXIT: "1" });
  expect(m.machine).toMatch(/^FACTORY: gate FAIL mech-fail/);
  expect(verifyCalls(mech)).toHaveLength(0);

  // no design names the slice
  const other = gateRepo(GOOD);
  const o = factory(other, ["gate", "demo", "1"], { DESIGN_VERIFY_EXIT: "1" });
  expect(o.status, o.text).toBe(0);
  expect(verifyCalls(other)).toHaveLength(0);
});

test("E2E-15: two designs naming one slice: design-ambiguous", () => {
  const f = gateRepo(sliceDesign("demo", ["src/a.ts"]));
  write(f.dir, "docs/requirements/second-goal-design.md", sliceDesign("demo", ["src/a.ts"]));
  git(f.dir, "add", "docs");
  git(f.dir, "commit", "-q", "-m", "a second design");
  const w = factory(f, ["dispatch", "spec-write", "demo"]);
  expect(w.status, w.text).toBe(2);
  expect(w.machine).toMatch(/^FACTORY: dispatch REFUSED design-ambiguous/);
  expect(calls(f)).toHaveLength(0);
  const g = factory(f, ["gate", "demo", "1"]);
  expect(g.status, g.text).toBe(2);
  expect(g.machine).toMatch(/^FACTORY: gate REFUSED design-ambiguous/);
  expect(verifyCalls(f)).toHaveLength(0);
});

test("E2E-16: design --check-complete passes when every added path exists and the spec passes, and is stop design-incomplete otherwise", () => {
  const added = ["src/lib/alpha.ts", "src/lib/shared.ts", "src/lib/beta.ts"];
  const repo = (create: string[]): Fixture => {
    const f = gateRepo(GOOD.replace("Status: draft", "Status: reviewed"));
    for (const p of create) write(f.dir, p, "export const x = 1;\n");
    git(f.dir, "add", "src");
    git(f.dir, "commit", "-q", "-m", "paths", "--allow-empty");
    return f;
  };
  const check = (f: Fixture, env: Record<string, string> = {}): ReturnType<typeof factory> => factory(f, ["design", GOAL, "--check-complete", "--no-push"], env);

  // complete
  const ok = repo(added);
  const r = check(ok);
  expect(r.status, r.text).toBe(0);
  expect(r.machine).toMatch(/^FACTORY: design OK /);
  expect(verifyCalls(ok).join(" ")).toContain(DSPEC);
  expect(fs.existsSync(path.join(ok.dir, STOP_FILE))).toBe(false);

  // a path is missing
  const miss = repo(added.slice(0, 2));
  const m = check(miss);
  expect(m.status, m.text).toBe(1);
  expect(m.machine).toMatch(/^FACTORY: design FAIL design-incomplete/);
  expect(m.text).toContain("src/lib/beta.ts");
  expect(fs.readFileSync(path.join(miss.dir, STOP_FILE), "utf8")).toContain("design-incomplete");
  expect(goalEvents(miss).filter((e) => e.type === "stop").at(-1)).toMatchObject({ outcome: "design-incomplete" });

  // every path exists and the design spec fails
  const red = repo(added);
  const x = check(red, { DESIGN_VERIFY_EXIT: "1" });
  expect(x.status, x.text).toBe(1);
  expect(x.machine).toMatch(/^FACTORY: design FAIL design-incomplete/);
  expect(x.text).toContain("DESIGN-B2");
  expect(fs.readFileSync(path.join(red.dir, STOP_FILE), "utf8")).toContain("design-incomplete");
  expect(verifyCalls(red).join(" ")).toContain(DSPEC);
});

// ---- E2E-17: the stop tokens ---------------------------------------------------------------------------------------------

/** The first-column tokens of the table under the `## Stops` heading of a markdown file. */
function stopTable(file: string): string[] {
  const text = fs.readFileSync(path.join(ROOT, file), "utf8");
  const at = text.indexOf("\n## Stops");
  expect(at, `${file} has a ## Stops section`).toBeGreaterThan(-1);
  const rest = text.slice(at + 1).split("\n").slice(1);
  const end = rest.findIndex((l) => l.startsWith("## "));
  const section = (end === -1 ? rest : rest.slice(0, end)).join("\n");
  return [...section.matchAll(/^\| `([^`]+)` \|/gm)].map((m) => m[1]!).sort();
}

test("E2E-17: the new tokens are in stops.ts, and conveyor.md § Stops and factory-orchestrator.md § Stops name exactly the tokens of stops.ts", () => {
  for (const token of ["design-failed", "design-incomplete"]) {
    expect(STOP_TOKENS, token).toContain(token);
    expect(isKnownStop(token), token).toBe(true);
  }
  const expected = [...STOP_TOKENS, "refused-<token>"].sort();
  expect(stopTable("docs/factory/conveyor.md")).toEqual(expected);
  expect(stopTable(".claude/agents/factory-orchestrator.md")).toEqual(expected);
});

// ---- E2E-18, E2E-19: resume and the goal's stop event -----------------------------------------------------------------------

test("E2E-18: resume: after a stop following a DONE design report whose lint passed at the current file hash, running design again dispatches no designer and goes straight to the review", () => {
  const f = makeDesignRepo();
  const first = factory(f, DESIGN_RUN, plan(DESIGNER_OK, REVIEW_FAILS, DTESTS_OK));
  expect(first.status, first.text).toBe(1);
  expect(first.machine).toMatch(/^FACTORY: design FAIL design-failed/);
  expect(stations(f)).toEqual(["design", "design-review", "design", "design-review"]);
  const had = calls(f).length;
  const lintedDesign = fs.readFileSync(path.join(f.dir, DESIGN), "utf8");

  // the same command again, the review now passing
  const again = factory(f, DESIGN_RUN, plan(DESIGNER_BROKEN, DTESTS_OK));
  expect(again.status, again.text).toBe(0);
  expect(stations(f).slice(had)).toEqual(["design-review", "design-tests"]);
  expect(stations(f).slice(had)).not.toContain("design");
  expect(fs.readFileSync(path.join(f.dir, DESIGN), "utf8").replace("Status: reviewed", "Status: draft")).toBe(lintedDesign);
  expect(git(f.dir, "log", "-1", "--format=%s").trim()).toBe(`docs(${GOAL}): design`);
});

test("E2E-19: a goal's stop writes its event to docs/requirements/<goal>-events.jsonl, not under docs/features/", () => {
  const f = makeDesignRepo();
  const s = factory(f, ["stop", GOAL, "design-failed"]);
  expect(s.status, s.text).toBe(0);
  expect(fs.readFileSync(path.join(f.dir, STOP_FILE), "utf8")).toContain("design-failed");
  const list = goalEvents(f);
  expect(list.map((e) => `${e.type}:${e.outcome}`)).toEqual(["stop:design-failed"]);
  expect(validate(list[0]!, EVENT_SCHEMA)).toEqual([]);
  expect(fs.existsSync(path.join(f.dir, "docs/features", GOAL, "events.jsonl"))).toBe(false);
  expect(factory(f, ["stop", GOAL, "design-incomplete"]).status).toBe(0);
  expect(goalEvents(f).map((e) => e.outcome)).toEqual(["design-failed", "design-incomplete"]);
});

// ---- E2E-20 .. E2E-27: the hardening (docs/factory/design-stage.md § Hardening) -----------------------------------------------

test("E2E-20: a designer that also edits the decomposition, and a design-tests worker that also edits another spec, are each stop design-failed naming the stray path; nothing is committed", () => {
  // the designer touches the decomposition
  const f = makeDesignRepo();
  const stray = { station: "design", write: { [DESIGN]: GOOD, [MAP]: MAP_EMPTY + MAP_ROW, [DECOMP]: DECOMP_TEXT + "\nEdited by the designer.\n" } };
  const r = factory(f, DESIGN_RUN, plan(stray, DTESTS_OK));
  expect(r.status, r.text).toBe(1);
  expect(r.machine).toMatch(/^FACTORY: design FAIL design-failed/);
  expect(stations(f)).toEqual(["design"]);
  const stop = fs.readFileSync(path.join(f.dir, STOP_FILE), "utf8");
  expect(stop).toContain("design-failed");
  expect(stop).toContain(DECOMP);
  expect(commitCount(f)).toBe(2);
  expect(designCommits(f)).toBe("");

  // the design-tests worker writes a second spec
  const g = makeDesignRepo();
  const other = { station: "design-tests", write: { [DSPEC]: specText(["B1", "B2"]), "e2e/other.spec.ts": 'test("E2E-01: other", () => {});\n' } };
  const s = factory(g, DESIGN_RUN, plan(DESIGNER_OK, other));
  expect(s.status, s.text).toBe(1);
  expect(s.machine).toMatch(/^FACTORY: design FAIL design-failed/);
  expect(stations(g)).toEqual(["design", "design-review", "design-tests"]);
  expect(fs.readFileSync(path.join(g.dir, STOP_FILE), "utf8")).toContain("e2e/other.spec.ts");
  expect(commitCount(g)).toBe(2);
  expect(designCommits(g)).toBe("");
});

/** A verify stub that, like Playwright's JSON reporter, reports each `test(` of the spec it is asked to run: passed, or skipped when its title says `[runtime-skip]`. It always exits 0. */
const JSON_VERIFY = `const fs = require("fs");
const m = /e2e\\/\\S+\\.spec\\.ts/.exec(process.argv.slice(2).join(" "));
const out = process.env.VERIFY_PLAYWRIGHT_JSON || process.env.PLAYWRIGHT_JSON_OUTPUT_NAME;
if (m && out && fs.existsSync(m[0])) {
  const specs = [];
  fs.readFileSync(m[0], "utf8").split("\\n").forEach((l, i) => {
    const t = /test(?:\\.\\w+)?\\("([^"]+)"/.exec(l);
    if (t) specs.push({ title: t[1], line: i + 1, tests: [{ status: t[1].includes("[runtime-skip]") || /test\\.(skip|fixme)/.test(l) ? "skipped" : "expected" }] });
  });
  fs.writeFileSync(out, JSON.stringify({ suites: [{ file: m[0], specs }], errors: [] }));
}
console.log("[playwright] done");
process.exit(0);
`;

test("E2E-21: a design spec with a .skip test, or with fewer passing DESIGN-B<n> tests than rules, is a failing attempt; failing twice is stop design-failed", () => {
  const skipped = { station: "design-tests", write: { [DSPEC]: `${"test." + "skip("}"DESIGN-B1: a rule", () => {});\ntest("DESIGN-B2: a rule", () => {});\n` } };
  // a .skip, then a good second attempt: the first was a failing attempt
  const a = makeDesignRepo();
  const ra = factory(a, DESIGN_RUN, plan(DESIGNER_OK, { ...skipped, attempt: 1 }, { ...DTESTS_OK, attempt: 2 }));
  expect(ra.status, ra.text).toBe(0);
  expect(stations(a)).toEqual(["design", "design-review", "design-tests", "design-tests"]);
  expect(git(a.dir, "show", `HEAD:${DSPEC}`)).not.toContain(".skip");
  // a .skip twice
  const b = makeDesignRepo();
  const rb = factory(b, DESIGN_RUN, plan(DESIGNER_OK, skipped));
  expect(rb.status, rb.text).toBe(1);
  expect(rb.machine).toMatch(/^FACTORY: design FAIL design-failed/);
  expect(stations(b)).toEqual(["design", "design-review", "design-tests", "design-tests"]);
  expect(designCommits(b)).toBe("");
  expect(commitCount(b)).toBe(2);
  // both rules have a test, but one is skipped when the spec runs (the JSON report counts one passing test for two rules)
  const runtime = { station: "design-tests", write: { [DSPEC]: `test("DESIGN-B1: a rule", () => {});\ntest("DESIGN-B2: a rule [runtime-skip]", () => {});\n` } };
  const c = makeDesignRepo();
  write(c.dir, "tools/verify.js", JSON_VERIFY);
  git(c.dir, "add", "tools");
  git(c.dir, "commit", "-q", "-m", "json verify stub");
  const rc = factory(c, DESIGN_RUN, plan(DESIGNER_OK, runtime));
  expect(rc.status, rc.text).toBe(1);
  expect(rc.machine).toMatch(/^FACTORY: design FAIL design-failed/);
  expect(stations(c)).toEqual(["design", "design-review", "design-tests", "design-tests"]);
  expect(designCommits(c)).toBe("");
});

test("E2E-22: a review PASS carrying a blocking finding is treated as FAIL; a review whose read misses the brief is a station fault", () => {
  const passButBlocking = {
    station: "design-review",
    status: "PASS",
    report: { summary: "PASS-WITH-BLOCKER", findings: [{ file: DESIGN, line: 3, severity: "blocking", summary: "BLOCKING-IN-PASS-7" }] },
  };
  const f = makeDesignRepo();
  const r = factory(f, DESIGN_RUN, plan({ ...passButBlocking, attempt: 1 }, DESIGNER_OK, DTESTS_OK));
  expect(r.status, r.text).toBe(0);
  expect(stations(f)).toEqual(["design", "design-review", "design", "design-review", "design-tests"]);
  expect(briefText(f, 2)).toContain("BLOCKING-IN-PASS-7");
  // twice: stop
  const g = makeDesignRepo();
  const s = factory(g, DESIGN_RUN, plan(DESIGNER_OK, passButBlocking, DTESTS_OK));
  expect(s.status, s.text).toBe(1);
  expect(s.machine).toMatch(/^FACTORY: design FAIL design-failed/);
  expect(stations(g)).toEqual(["design", "design-review", "design", "design-review"]);
  expect(designCommits(g)).toBe("");

  // a review that lists nothing it read
  const h = makeDesignRepo();
  const t = factory(h, DESIGN_RUN, plan(DESIGNER_OK, { station: "design-review", report: { read: [] } }, DTESTS_OK));
  expect(t.status, t.text).toBe(1);
  expect(t.machine).toMatch(/^FACTORY: design FAIL (station-fault|review-incomplete)/);
  expect(stations(h).filter((x) => x === "design-review")).toHaveLength(2); // the fault is retried once, like any station's
  expect(stations(h)).not.toContain("design-tests");
  expect(designCommits(h)).toBe("");
});

test("E2E-23: two design attempts already on disk: a resumed design dispatches no third designer and stops design-failed if the review fails again", () => {
  const f = makeDesignRepo();
  const first = factory(f, DESIGN_RUN, plan(DESIGNER_OK, REVIEW_FAILS, DTESTS_OK));
  expect(first.status, first.text).toBe(1);
  expect(stations(f)).toEqual(["design", "design-review", "design", "design-review"]);
  const had = calls(f).length;
  const again = factory(f, DESIGN_RUN, plan(DESIGNER_OK, REVIEW_FAILS, DTESTS_OK));
  expect(again.status, again.text).toBe(1);
  expect(again.machine).toMatch(/^FACTORY: design FAIL design-failed/);
  expect(stations(f).slice(had)).not.toContain("design");
  expect(designCommits(f)).toBe("");

  // the same when the lint record is gone: the attempts are counted from the reports on disk
  const g = makeDesignRepo();
  expect(factory(g, DESIGN_RUN, plan(DESIGNER_OK, REVIEW_FAILS, DTESTS_OK)).status).toBe(1);
  const hadG = calls(g).length;
  fs.rmSync(path.join(g.dir, ".run-logs", GOAL, "design-lint.json"), { force: true });
  const second = factory(g, DESIGN_RUN, plan(DESIGNER_OK, REVIEW_FAILS, DTESTS_OK));
  expect(second.status, second.text).toBe(1);
  expect(second.machine).toMatch(/^FACTORY: design FAIL design-failed/);
  expect(stations(g).slice(hadG)).not.toContain("design");
  expect(designCommits(g)).toBe("");
});

test("E2E-24: a design whose ### <slice> and ## Slices headings carry trailing blanks or \\r is read the same by the lint, dispatch, the gate and check:spec (DESIGN does not SKIP); design-adds prints its paths", () => {
  const decomp = DECOMP_TEXT.replace("| 2 | `beta-two` | Second | written |", "| 2 | `demo` | Second | written |").replace(/\| 3 \|.*\n/, "");
  const messy =
    HEADER +
    S_MODULES +
    S_HELPERS.replace("`beta-two`", "`demo`") +
    S_POINTS.replace("`beta-two`", "`demo`") +
    S_BOUNDS +
    "## Slices \r\n### alpha-one \t\nAdds:\n- `src/lib/alpha.ts`\n- `src/lib/shared.ts`\nChanges:\n- `src/b.ts`\nUses: formatThing, thing registry\n\n### demo\r\nAdds:\n- `src/a.ts`\nChanges:\nUses: formatThing\n";
  const f = gateRepo(messy);
  write(f.dir, DECOMP, decomp);
  git(f.dir, "add", "docs");
  git(f.dir, "commit", "-q", "-m", "a decomposition with demo");

  // check:spec: the demo spec adds src/a.ts, which the design lists
  const spec = checkSpec(f, "demo");
  expect(spec).not.toMatch(/^SKIP DESIGN /m);
  expect(spec).toMatch(/^PASS DESIGN /m);
  // design-adds
  const adds = factory(f, ["design-adds", "demo"]);
  expect(adds.status, adds.text).toBe(0);
  const printed = adds.text.split("\n").map((l) => l.trim());
  expect(printed).toContain(DESIGN);
  expect(printed).toContain("src/a.ts");
  expect(printed).not.toContain("src/lib/alpha.ts"); // another slice's path
  // the lint
  const lint = factory(f, ["design-lint", GOAL]);
  expect(lint.status, lint.text).toBe(0);
  // dispatch
  expect(factory(f, ["dispatch", "spec-write", "demo"]).status).toBe(0);
  expect(prompt(f, 0)).toMatch(new RegExp(`^Design: ${DESIGN.replace(/[.]/g, "\\.")}$`, "m"));
  // the gate
  const gate = factory(f, ["gate", "demo", "1"]);
  expect(gate.status, gate.text).toBe(0);
  expect(verifyCalls(f).join(" ")).toContain(DSPEC);
});

test("E2E-25: design is refused goal-slug-is-a-feature when docs/features/<goal>/ exists", () => {
  const f = makeDesignRepo();
  write(f.dir, `docs/features/${GOAL}/story.md`, "# a feature that has the goal's name\n");
  git(f.dir, "add", "docs");
  git(f.dir, "commit", "-q", "-m", "a feature named like the goal");
  const r = factory(f, DESIGN_RUN, plan(DESIGNER_OK, DTESTS_OK));
  expect(r.status, r.text).toBe(2);
  expect(r.machine).toBe("FACTORY: design REFUSED goal-slug-is-a-feature");
  expect(calls(f)).toHaveLength(0);
  expect(fs.existsSync(path.join(f.dir, DESIGN))).toBe(false);
  expect(fs.existsSync(path.join(f.dir, GOAL_EVENTS))).toBe(false);
});

test("E2E-177: a BLOCKED worker's own reason is kept in its dispatch event as why=, and a secret-shaped reason is left out", () => {
  const f = makeDesignRepo();
  factory(f, DESIGN_RUN, plan({ station: "design", status: "BLOCKED", report: { summary: "Needs a ruling on where the tag rule lives\nsecond line" } }, DESIGNER_OK, DTESTS_OK));
  const blockedEvent = goalEvents(f).filter((e) => e.type === "dispatch" && e.station === "design").at(-1);
  expect(blockedEvent).toMatchObject({ outcome: "blocked", detail: "why=Needs a ruling on where the tag rule lives" });
  const g = makeDesignRepo();
  factory(g, DESIGN_RUN, plan({ station: "design", status: "BLOCKED", report: { summary: "API_TOKEN=abcdef is missing" } }, DESIGNER_OK, DTESTS_OK));
  const quiet = goalEvents(g).filter((e) => e.type === "dispatch" && e.station === "design").at(-1);
  expect(quiet).toMatchObject({ outcome: "blocked", detail: null });
});

test("E2E-26: design-tests BLOCKED gets a second attempt; a design commit on another branch does not make design answer already-done", () => {
  // another branch holds the design commit; this one does not
  const f = makeDesignRepo();
  git(f.dir, "checkout", "-q", "-b", "other");
  expect(factory(f, DESIGN_RUN, plan(DESIGNER_OK, DTESTS_OK)).status).toBe(0);
  expect(designCommits(f)).not.toBe("");
  git(f.dir, "checkout", "-q", "work");
  expect(designCommits(f)).toBe("");
  const had = calls(f).length;
  const r = factory(f, DESIGN_RUN, plan(DESIGNER_OK, DTESTS_OK));
  expect(r.status, r.text).toBe(0);
  expect(r.machine).not.toBe("FACTORY: design OK already-done");
  expect(calls(f).length).toBeGreaterThan(had);
  expect(designCommits(f)).not.toBe("");

  // design-tests BLOCKED once
  const g = makeDesignRepo();
  const blocked = { station: "design-tests", attempt: 1, status: "BLOCKED", report: { summary: "TESTS-BLOCKED-TEXT-4" } };
  const s = factory(g, DESIGN_RUN, plan(DESIGNER_OK, blocked, { ...DTESTS_OK, attempt: 2 }));
  expect(s.status, s.text).toBe(0);
  expect(stations(g)).toEqual(["design", "design-review", "design-tests", "design-tests"]);
  expect(prompt(g, 3)).toContain("Attempt: 2.");
  expect(designCommits(g)).not.toBe("");
  // BLOCKED twice: stop
  const h = makeDesignRepo();
  const t = factory(h, DESIGN_RUN, plan(DESIGNER_OK, { station: "design-tests", status: "BLOCKED", report: { summary: "TESTS-BLOCKED-TEXT-4" } }));
  expect(t.status, t.text).toBe(1);
  expect(t.machine).toMatch(/^FACTORY: design FAIL design-failed/);
  expect(stations(h)).toEqual(["design", "design-review", "design-tests", "design-tests"]);
  expect(designCommits(h)).toBe("");
});

test("E2E-27: --check-complete fails design-incomplete when the design's Status is not reviewed", () => {
  const added = ["src/lib/alpha.ts", "src/lib/shared.ts", "src/lib/beta.ts"];
  const check = (f: Fixture): ReturnType<typeof factory> => factory(f, ["design", GOAL, "--check-complete", "--no-push"]);
  const addPaths = (f: Fixture): void => {
    for (const p of added) write(f.dir, p, "export const x = 1;\n");
    git(f.dir, "add", "src");
    git(f.dir, "commit", "-q", "-m", "the added paths");
  };

  // the design stage ran: complete
  const ok = makeDesignRepo();
  expect(factory(ok, DESIGN_RUN, plan(DESIGNER_OK, DTESTS_OK)).status).toBe(0);
  addPaths(ok);
  const pass = check(ok);
  expect(pass.status, pass.text).toBe(0);
  expect(pass.machine).toMatch(/^FACTORY: design OK /);

  // the Status is not reviewed
  const draft = makeDesignRepo();
  expect(factory(draft, DESIGN_RUN, plan(DESIGNER_OK, DTESTS_OK)).status).toBe(0);
  addPaths(draft);
  write(draft.dir, DESIGN, fs.readFileSync(path.join(draft.dir, DESIGN), "utf8").replace("Status: reviewed", "Status: draft"));
  const d = check(draft);
  expect(d.status, d.text).toBe(1);
  expect(d.machine).toMatch(/^FACTORY: design FAIL design-incomplete/);
  expect(fs.readFileSync(path.join(draft.dir, STOP_FILE), "utf8")).toContain("design-incomplete");
});

test("E2E-28: a design-tests run that leaves no JSON report is a failing attempt; failing twice is stop design-failed", () => {
  const f = makeDesignRepo();
  const r = factory(f, DESIGN_RUN, { ...plan(DESIGNER_OK, DTESTS_OK), VERIFY_NO_REPORT: "1" });
  expect(r.status, r.text).toBe(1);
  expect(r.machine).toMatch(/^FACTORY: design FAIL design-failed/);
  expect(stations(f)).toEqual(["design", "design-review", "design-tests", "design-tests"]);
  expect(verifyCalls(f).length).toBeGreaterThanOrEqual(1);
  expect(fs.readFileSync(path.join(f.dir, STOP_FILE), "utf8")).toContain("design-failed");
  expect(designCommits(f)).toBe("");
  expect(commitCount(f)).toBe(2);
});

// ---- E2E-29 .. E2E-36: the hardening, round 2 ---------------------------------------------------------------------------------

test("E2E-29: needsServer is false for e2e/<goal>-design.spec.ts and e2e/factory-design.spec.ts, and still true for a feature's spec", () => {
  const run = (...a: string[]): boolean => needsServer(["node", "playwright", "test", ...a]);
  expect(run(DSPEC)).toBe(false);
  expect(run("e2e/another-goal-design.spec.ts")).toBe(false);
  expect(run("e2e/factory-design.spec.ts")).toBe(false);
  expect(run(DSPEC, "e2e/factory-design.spec.ts")).toBe(false);
  // a feature's spec, and any mix with one, still needs the server
  expect(run("e2e/owner-edits-profile.spec.ts")).toBe(true);
  expect(run(DSPEC, "e2e/owner-edits-profile.spec.ts")).toBe(true);
  expect(run("e2e/design.spec.ts")).toBe(true);
  expect(run()).toBe(true);
});

test("E2E-30: the gate and --check-complete fail a design spec that gained a silenced test or lost a rule's test after the design commit", () => {
  const f = makeDesignRepo();
  expect(factory(f, DESIGN_RUN, plan(DESIGNER_OK, DTESTS_OK)).status).toBe(0);
  for (const p of ["src/lib/alpha.ts", "src/lib/shared.ts", "src/lib/beta.ts"]) write(f.dir, p, "export const x = 1;\n");
  git(f.dir, "add", "src");
  git(f.dir, "commit", "-q", "-m", "the added paths");
  const gate = (): ReturnType<typeof factory> => factory(f, ["gate", "alpha-one", "1"]);
  const complete = (): ReturnType<typeof factory> => factory(f, ["design", GOAL, "--check-complete", "--no-push"]);
  // controls: the spec as committed
  expect(gate().status, "gate on the design spec as committed").toBe(0);
  expect(complete().status, "check-complete on the design spec as committed").toBe(0);

  const silenced = "test." + "skip(";
  const tampered: Record<string, string> = {
    "a silenced test": specText(["B1", "B2"]) + `${silenced}"DESIGN-B1: one more", () => {});\n`,
    "a skipped rule": `${silenced}"DESIGN-B1: a rule", () => {});\ntest("DESIGN-B2: a rule", () => {});\n`,
    "a rule's test lost": specText(["B1"]),
  };
  for (const [name, text] of Object.entries(tampered)) {
    write(f.dir, DSPEC, text);
    const g = gate();
    expect(g.status, `${name}: gate ${g.text}`).toBe(1);
    expect(g.machine, `${name}: gate`).toMatch(/^FACTORY: gate FAIL mech-fail/);
    const c = complete();
    expect(c.status, `${name}: check-complete ${c.text}`).toBe(1);
    expect(c.machine, `${name}: check-complete`).toMatch(/^FACTORY: design FAIL design-incomplete/);
    git(f.dir, "checkout", "--", DSPEC);
  }
});

test("E2E-31: after a stop in the boundary tests the design file still says Status: draft", () => {
  const f = makeDesignRepo();
  const r = factory(f, DESIGN_RUN, { ...plan(DESIGNER_OK, DTESTS_OK), VERIFY_PLAN: "[1,1]" });
  expect(r.status, r.text).toBe(1);
  expect(r.machine).toMatch(/^FACTORY: design FAIL design-failed/);
  expect(stations(f)).toEqual(["design", "design-review", "design-tests", "design-tests"]);
  const text = fs.readFileSync(path.join(f.dir, DESIGN), "utf8");
  expect(text).toContain("Status: draft");
  expect(text).not.toContain("Status: reviewed");
});

test("E2E-32: check:spec DESIGN is unaffected by text design-adds prints on standard error", () => {
  const f = makeDesignRepo();
  // the design lists src/other.ts only, so the demo spec's `add src/a.ts` is a FAIL; the noise on stderr spells that very path
  write(f.dir, DESIGN, sliceDesign("demo", ["src/other.ts"]));
  const noise = path.join(f.stubDir, "noise.js");
  fs.writeFileSync(noise, 'process.stderr.write("src/a.ts\\nsrc/a.ts\\n");\n');
  const run = (env: Record<string, string>): string => {
    const r = spawnSync("bash", [path.join(ROOT, "scripts", "check-spec.sh"), "demo"], { cwd: f.dir, encoding: "utf8", timeout: 60_000, env: { ...process.env, ...env } });
    return (r.stdout ?? "") + (r.stderr ?? "");
  };
  expect(run({})).toMatch(/^FAIL DESIGN .*src\/a\.ts/m);
  const noisy = run({ NODE_OPTIONS: `--require ${noise}` });
  expect(noisy).toMatch(/^FAIL DESIGN .*src\/a\.ts/m);
  expect(noisy).not.toMatch(/^PASS DESIGN /m);
  // and a design that does list it still passes with the noise
  write(f.dir, DESIGN, sliceDesign("demo", ["src/a.ts"]));
  expect(run({ NODE_OPTIONS: `--require ${noise}` })).toMatch(/^PASS DESIGN /m);
});

test("E2E-33: DL-7: a design whose slice has the goal's slug fails the lint naming DL-7", () => {
  const f = makeDesignRepo();
  write(f.dir, DECOMP, DECOMP_TEXT.replace("`beta-two`", `\`${GOAL}\``));
  const same = GOOD.replaceAll("beta-two", GOAL);
  write(f.dir, DESIGN, same);
  const r = factory(f, ["design-lint", GOAL]);
  expect(r.status, r.text).toBe(1);
  expect(r.machine).toBe("FACTORY: design-lint FAIL DL-7");
  // the same design with another slice name is clean
  write(f.dir, DECOMP, DECOMP_TEXT);
  write(f.dir, DESIGN, GOOD);
  expect(factory(f, ["design-lint", GOAL]).status).toBe(0);
});

test("E2E-34: a goal stop written after the design commit does not make check-tree report dirty-tree", () => {
  const f = makeDesignRepo();
  expect(factory(f, DESIGN_RUN, plan(DESIGNER_OK, DTESTS_OK)).status).toBe(0);
  expect(git(f.dir, "status", "--porcelain").trim()).toBe("");
  // the added paths are missing: a goal stop, written into the committed events file
  const c = factory(f, ["design", GOAL, "--check-complete", "--no-push"]);
  expect(c.machine).toMatch(/^FACTORY: design FAIL design-incomplete/);
  expect(git(f.dir, "status", "--porcelain").trim()).toBe(`M ${GOAL_EVENTS}`);
  const t = factory(f, ["check-tree", GOAL]);
  expect(t.status, t.text).toBe(0);
  expect(t.machine).toMatch(/^FACTORY: check-tree OK /);
  // anything else dirty is still dirty
  write(f.dir, "src/b.ts", "export const b = 99;\n");
  const d = factory(f, ["check-tree", GOAL]);
  expect(d.machine).toBe("FACTORY: check-tree REFUSED dirty-tree");
});

test("E2E-35: dispatch of a feature station with a goal's slug is refused goal-slug-for-feature-station", () => {
  const f = makeDesignRepo();
  for (const args of [["spec-write", GOAL], ["spec-revise", GOAL], ["implement", GOAL, "1"], ["tests", GOAL, "1"], ["feature-review", GOAL]]) {
    const r = factory(f, ["dispatch", ...args]);
    expect(r.status, `${args.join(" ")}: ${r.text}`).toBe(2);
    expect(r.machine, args.join(" ")).toBe("FACTORY: dispatch REFUSED goal-slug-for-feature-station");
  }
  expect(calls(f)).toHaveLength(0);
  // controls: a feature slug, and a goal station with the goal's slug
  expect(factory(f, ["dispatch", "spec-write", "demo"]).status).toBe(0);
  expect(factory(f, ["dispatch", "design", GOAL]).status).toBe(0);
});

test("E2E-36: [guard] the write-scope check also catches a deleted file, a renamed file and a file already changed before the worker ran", () => {
  const stopNames = (f: Fixture, what: RegExp, label: string): void => {
    expect(fs.readFileSync(path.join(f.dir, STOP_FILE), "utf8"), label).toMatch(what);
    expect(commitCount(f), label).toBe(2);
    expect(designCommits(f), label).toBe("");
  };
  const design = (rule: Record<string, unknown>) => ({ ...DESIGNER_OK, ...rule });
  const tests = (rule: Record<string, unknown>) => ({ ...DTESTS_OK, ...rule });
  const cases: [string, Record<string, unknown>[], RegExp, string[], (f: Fixture) => void][] = [
    ["a deleted tracked file (designer)", [design({ remove: ["src/b.ts"] }), DTESTS_OK], /src\/b\.ts/, ["design"], () => {}],
    ["a renamed file (designer)", [design({ rename: { "src/b.ts": "src/c.ts" } }), DTESTS_OK], /src\/[bc]\.ts/, ["design"], () => {}],
    ["a deleted tracked file (design-tests)", [DESIGNER_OK, tests({ remove: ["src/b.ts"] })], /src\/b\.ts/, ["design", "design-review", "design-tests"], () => {}],
    ["a renamed file (design-tests)", [DESIGNER_OK, tests({ rename: { "src/b.ts": "src/c.ts" } })], /src\/[bc]\.ts/, ["design", "design-review", "design-tests"], () => {}],
    [
      "a file modified before the worker ran and changed again (designer)",
      [design({ write: { ...DESIGNER_OK.write, "README.md": "the worker's text\n" } }), DTESTS_OK],
      /README\.md/,
      ["design"],
      (f) => write(f.dir, "README.md", "the owner's unsaved edit\n"),
    ],
    [
      "a file modified before the worker ran and put back (designer)",
      [design({ write: { ...DESIGNER_OK.write, "README.md": "fixture\n" } }), DTESTS_OK],
      /README\.md/,
      ["design"],
      (f) => write(f.dir, "README.md", "the owner's unsaved edit\n"),
    ],
  ];
  for (const [label, rules, what, seen, before] of cases) {
    const f = makeDesignRepo();
    before(f);
    const r = factory(f, DESIGN_RUN, plan(...rules));
    expect(r.status, `${label}: ${r.text}`).toBe(1);
    expect(r.machine, label).toMatch(/^FACTORY: design FAIL design-failed/);
    expect(stations(f), label).toEqual(seen);
    stopNames(f, what, label);
  }
  // control: a file the owner changed before the run and the worker never touched is not a stray
  const ok = makeDesignRepo();
  write(ok.dir, "README.md", "the owner's unsaved edit\n");
  const r = factory(ok, DESIGN_RUN, plan(DESIGNER_OK, DTESTS_OK));
  expect(r.status, r.text).toBe(0);
  expect(fs.readFileSync(path.join(ok.dir, "README.md"), "utf8")).toBe("the owner's unsaved edit\n");
});
