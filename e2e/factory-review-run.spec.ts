import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { calls, factory, ghCalls, git, makeRepo, plan, stations, subjects, withOrigin, write, type Fixture } from "./support/factory-fixtures";

// The conveyor's after-action review (`factory review-run <goal>`, scripts/factory/reviewRun.ts): the facts are counted from the
// run's own records, the reviewer's items must cite evidence, and the review is committed and added to the run's pull request.
// Node only: no browser, no Next server.

const GOAL = "demo-goal";
const INTENT = `docs/requirements/${GOAL}-intent.md`;
const DECOMP = `docs/requirements/${GOAL}.md`;
const REVIEW = `docs/factory/reviews/${GOAL}.md`;
const DECOMP_TEXT = `# Demo goal\n\n## Run order\n\n| # | Slug | Why here | Status |\n| --- | --- | --- | --- |\n| 1 | \`alpha-one\` | First | written |\n| 2 | \`beta-two\` | Second | written |\n| 3 | \`gamma-three\` | Third | BLOCKED: needs a service |\n`;

const event = (o: Record<string, unknown>): string =>
  JSON.stringify({ v: 1, ts: "2026-12-13T10:00:00Z", run: "r1", slug: "alpha-one", step: 1, station: null, attempt: 1, model: null, tokens: null, durationMs: null, session: null, detail: null, ...o }) + "\n";

/** A finished run: alpha-one had a failed red, a failed gate, a fault, a stop, a revision and a commit made by hand; beta-two ran clean. */
function makeRun(f: Fixture): void {
  write(f.dir, ".claude/agents/pipeline-after-action-reviewer.md", "---\nname: pipeline-after-action-reviewer\ndescription: stub\nmodel: sonnet\n---\n\nbody\n");
  write(f.dir, INTENT, "# Intent: demo goal\n\nStatus: ready\n");
  write(f.dir, DECOMP, DECOMP_TEXT);
  write(f.dir, "docs/features/alpha-one/log.md", "# alpha-one log\n");
  write(f.dir, "docs/features/beta-two/log.md", "# beta-two log\n");
  write(f.dir, `docs/requirements/${GOAL}-thermos.md`, "# Thermos record\n");
  write(f.dir, "docs/features/alpha-one/events.jsonl", [
    event({ type: "dispatch", station: "tests", outcome: "done" }),
    event({ type: "red", outcome: "fail", detail: "1 passing" }),
    event({ type: "gate", outcome: "fail", detail: "MECH FAIL lint" }),
    event({ type: "fault", station: "implement", outcome: "timeout", detail: "worker outlasted 30 min" }),
    event({ type: "stop", outcome: "task-failed-twice" }),
  ].join(""));
  git(f.dir, "add", ".claude", "docs");
  git(f.dir, "commit", "-q", "-m", "the run so far");
  git(f.dir, "commit", "-q", "--allow-empty", "-m", "docs(alpha-one): revise the spec after a blocked task\n\nFactory-Run: r1\nFactory-Stage: revise");
  git(f.dir, "commit", "-q", "--allow-empty", "-m", "chore(alpha-one): record the run events by hand");
  write(f.dir, `.run-logs/${GOAL}/lessons.md`, "- the step was driven by hand\n");
}

const REVIEWED = {
  station: "review-run",
  report: {
    summary: "Alpha stopped once on a timed-out worker; beta ran clean.",
    wentWrong: [
      { what: "Step 1 of alpha-one stopped task-failed-twice", cause: "the implementer timed out", evidence: ["docs/features/alpha-one/events.jsonl: fault implement timeout"] },
      { what: "A remembered problem with no record", cause: "memory", evidence: [] },
    ],
    wentRight: [{ what: "beta-two needed no retry", evidence: ["docs/features/beta-two/log.md"] }],
    doBetter: [{ what: "The spec could have named the lint rule", evidence: ["docs/features/alpha-one/events.jsonl: gate fail"] }],
    suggestions: [{ change: "Give the implementer a longer limit on a large Step", where: "scripts/factory/stations.ts", answers: "the timed-out worker", evidence: [".run-logs/demo-goal/lessons.md"] }],
  },
};

test("E2E-96: review-run counts the run's facts from its records, keeps only items with evidence, and commits the review once", () => {
  const f = makeRepo();
  makeRun(f);
  const r = factory(f, ["review-run", GOAL, "--no-push"], plan(REVIEWED));
  expect(r.status, r.text).toBe(0);
  expect(r.machine).toMatch(/^FACTORY: review-run OK committed [0-9a-f]+ \(not pushed\): docs\/factory\/reviews\/demo-goal\.md$/);
  expect(stations(f)).toEqual(["review-run"]);
  // The brief carries the counted facts and names each record of the run that exists.
  const brief = fs.readFileSync(path.join(f.dir, `.run-logs/${GOAL}/briefs/review-run-input.md`), "utf8");
  for (const rec of [`docs/requirements/${GOAL}-thermos.md`, `.run-logs/${GOAL}/lessons.md`, "docs/features/alpha-one/log.md", "docs/features/beta-two/log.md"]) expect(brief).toContain(`Record: ${rec}`);
  expect(brief).not.toContain(`Record: docs/requirements/${GOAL}-acceptance.md`);
  expect(brief).toContain("Failed red checks: 1");
  expect(brief).toContain("chore(alpha-one): record the run events by hand");
  // The review: the conveyor's numbers, then the reviewer's items that cite evidence.
  const review = fs.readFileSync(path.join(f.dir, REVIEW), "utf8");
  expect(review).toContain("| alpha-one | 0/- | 1 | 1 | 1 | 1 | 0 | 1 | 0 | 1 | 1 |");
  expect(review).toContain("| beta-two | 0/- | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |");
  for (const h of ["## What went wrong", "## What went right", "## What could have been done better", "## Suggested factory improvements"]) expect(review).toContain(h);
  expect(review).toContain("**Step 1 of alpha-one stopped task-failed-twice** Cause: the implementer timed out");
  expect(review).toContain("**Give the implementer a longer limit on a large Step** (in `scripts/factory/stations.ts`)");
  expect(review).not.toContain("A remembered problem with no record");
  expect(review).toContain("1 item(s) the reviewer gave without evidence were left out.");
  expect(subjects(f)[0]).toBe(`docs(${GOAL}): after-action review`);
  const body = git(f.dir, "log", "-1", "--format=%B");
  expect(body).toContain("Factory-Stage: review-run");
  expect(body).toContain(`Factory-Goal: ${GOAL}`);
  expect(git(f.dir, "status", "--porcelain", "--", REVIEW).trim()).toBe("");
  // Once committed, it is done.
  expect(factory(f, ["review-run", GOAL, "--no-push"], plan(REVIEWED)).machine).toBe("FACTORY: review-run OK already-done");
  expect(calls(f)).toHaveLength(1);
});

test("E2E-97: a reviewer that did not read every record is not a review (FAIL review-incomplete, nothing committed, no stop); one that names them by their brief lines did", () => {
  const f = makeRepo();
  makeRun(f);
  const before = subjects(f)[0];
  const r = factory(f, ["review-run", GOAL, "--no-push"], { ...plan(REVIEWED), STUB_NOREAD: "1" });
  expect(r.status).toBe(1);
  expect(r.machine).toMatch(/^FACTORY: review-run FAIL station-fault/);
  expect(r.text).toContain("review-incomplete");
  expect(subjects(f)[0]).toBe(before);
  expect(fs.existsSync(path.join(f.dir, REVIEW))).toBe(false);
  expect(fs.existsSync(path.join(f.dir, `.run-logs/${GOAL}/stop.md`))).toBe(false);
  // A reviewer that lists the brief's own lines (`Brief: <path>`, `Record: <path>`) did read them: the label is not part of the path.
  const labelled = { ...REVIEWED, report: { ...REVIEWED.report, read: [`Brief: .run-logs/${GOAL}/briefs/review-run-input.md`, ...["docs/requirements/demo-goal-events.jsonl", "docs/requirements/demo-goal-thermos.md", ".run-logs/demo-goal/lessons.md", "docs/features/alpha-one/log.md", "docs/features/beta-two/log.md"].map((r) => `Record: ${r}`)] } };
  const ok = factory(f, ["review-run", GOAL, "--no-push"], plan(labelled));
  expect(ok.status, ok.text).toBe(0);
  // Without the goal's files there is nothing to review.
  const g = makeRepo();
  expect(factory(g, ["review-run", GOAL]).machine).toBe("FACTORY: review-run REFUSED intent-missing");
});

test("E2E-98: with --pr the review is pushed and added to the end of the run's open pull request", () => {
  const f = withOrigin();
  makeRun(f);
  fs.writeFileSync(path.join(f.stubDir, "gh-open.json"), JSON.stringify([{ number: 9, body: "The run's own body." }]));
  const r = factory(f, ["review-run", GOAL, "--pr"], plan(REVIEWED));
  expect(r.status, r.text).toBe(0);
  expect(r.machine).toMatch(/added to pull request #9$/);
  const patch = ghCalls(f).find((a) => a.includes("PATCH"));
  expect(patch).toBeDefined();
  const body = (patch ?? []).find((a) => a.startsWith("body=")) ?? "";
  expect(body.startsWith("body=The run's own body.")).toBe(true);
  expect(body).toContain("## After-action review");
  expect(body).toContain("### Suggested factory improvements");
  expect(body).toContain(`Full review: \`${REVIEW}\``);
  expect(git(f.dir, "rev-parse", "HEAD").trim()).toBe(git(f.dir, "--git-dir", f.bare, "rev-parse", "refs/heads/work").trim());
});

test("E2E-159: review-run counts tokens per station and every spec revision's reason, in the brief and in the committed review", () => {
  const f = makeRepo();
  makeRun(f);
  const tok = (i: number, o: number): Record<string, number> => ({ in: 10, out: o, cacheRead: i, cacheWrite: 0 });
  fs.appendFileSync(path.join(f.dir, "docs/features/alpha-one/events.jsonl"), [
    event({ type: "dispatch", station: "spec-revise", step: null, outcome: "done", tokens: tok(1000, 50), detail: "reason=review" }),
    event({ type: "dispatch", station: "spec-revise", step: null, outcome: "done", tokens: tok(2000, 70), detail: "reason=blocked:2" }),
    event({ type: "dispatch", station: "spec-revise", step: null, outcome: "done", tokens: tok(500, 10), detail: null }),
    event({ type: "dispatch", station: "implement", outcome: "done", tokens: tok(4000, 300) }),
  ].join(""));
  write(f.dir, "docs/features/beta-two/events.jsonl", event({ slug: "beta-two", type: "dispatch", station: "implement", outcome: "done", tokens: tok(6000, 200) }));
  git(f.dir, "add", "docs");
  git(f.dir, "commit", "-q", "-m", "more events");
  const r = factory(f, ["review-run", GOAL, "--no-push"], plan(REVIEWED));
  expect(r.status, r.text).toBe(0);
  const brief = fs.readFileSync(path.join(f.dir, `.run-logs/${GOAL}/briefs/review-run-input.md`), "utf8");
  expect(brief).toContain("Spec revision reasons: review, blocked:2, none recorded");
  const review = fs.readFileSync(path.join(f.dir, REVIEW), "utf8");
  expect(review).toContain("## Cost by station");
  expect(review).toContain("| implement | 2 | 10,020 | 500 |");
  expect(review).toContain("| spec-revise | 3 | 3,530 | 130 |");
  expect(review.indexOf("| implement |")).toBeLessThan(review.indexOf("| spec-revise |"));
  expect(review).toContain("## Why the specs were revised");
  expect(review).toContain("| alpha-one | review: 1, blocked: 1, none recorded: 1 |");
});

test("E2E-178: review-run lists a blocked worker with the reason its dispatch event kept", () => {
  const f = makeRepo();
  makeRun(f);
  fs.appendFileSync(path.join(f.dir, "docs/features/alpha-one/events.jsonl"), [
    event({ type: "dispatch", station: "implement", step: 2, outcome: "blocked", detail: "why=The spec does not say which module decides the rule" }),
    event({ type: "dispatch", station: "tests", step: 3, outcome: "blocked", detail: null }),
  ].join(""));
  git(f.dir, "add", "docs");
  git(f.dir, "commit", "-q", "-m", "blocked events");
  const r = factory(f, ["review-run", GOAL, "--no-push"], plan(REVIEWED));
  expect(r.status, r.text).toBe(0);
  const brief = fs.readFileSync(path.join(f.dir, `.run-logs/${GOAL}/briefs/review-run-input.md`), "utf8");
  expect(brief).toContain("  - step 2: implement: The spec does not say which module decides the rule");
  expect(brief).toContain("  - step 3: tests\n");
});
