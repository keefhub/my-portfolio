import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { failLines } from "../scripts/factory/stop";
import { REFUSED_PREFIX, STOP_TOKENS, isKnownStop, stopTokenFor } from "../scripts/factory/stops";
import { IMPLEMENT, ROOT, briefParts, TESTS_RED, calls, events, expectValidEvents, factory, ghCalls, git, makeRepo, plan, remoteHead, stations, stepOneChange, subjects, withOrigin, write, type Fixture } from "./support/factory-fixtures";

// The conveyor CLI (scripts/factory/), part 3: `stop` and the draft pull request, `log`, `close`, `complete`, the stop tokens.
// Node only: no browser, no Next server.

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
  expect(factory(f, ["stop", "demo", "tests-not-red", "--pr"]).status).toBe(0);
  write(f.stubDir, "gh-open.json", JSON.stringify([{ number: 7, body: "OLD-BODY-START " + "x".repeat(80_000) }]));
  const r = factory(f, ["stop", "demo", "station-fault", "--pr"]);
  expect(r.status, r.text).toBe(0);
  const patch = ghCalls(f).find((a) => a.includes("PATCH")) ?? [];
  const body = patch.find((a) => a.startsWith("body=")) ?? "";
  expect(body.length).toBeLessThan(61_000);
  expect(body).toContain("OLD-BODY-START");
  expect(body).toContain("(cut)");
  expect(body).toContain("## Factory stop: station-fault");
  expect(body.trimEnd().endsWith("```")).toBe(true); // the newest section's closing fence is there
});

// ---- stop tokens: the list is in code (scripts/factory/stops.ts) and the docs name exactly it --------------------------

/** The first-column tokens of the table under the `## Stops` heading of a markdown file. */
function stopTable(file: string): string[] {
  const text = fs.readFileSync(path.join(ROOT, file), "utf8");
  const at = text.indexOf("\n## Stops");
  expect(at, `${file} has a ## Stops section`).toBeGreaterThan(-1);
  const rest = text.slice(at + 1).split("\n").slice(1);
  const end = rest.findIndex((l) => l.startsWith("## "));
  const section = (end === -1 ? rest : rest.slice(0, end)).join("\n");
  return [...section.matchAll(/^\| `([^`]+)` \|/gm)].map((m) => m[1]).sort();
}

test("E2E-69: stop refuses a token that stops.ts does not list; docs/factory/conveyor.md and the orchestrator agent name exactly the listed tokens", () => {
  const f = makeRepo();
  expect(factory(f, ["stop", "demo", "made-up-reason"]).machine).toBe("FACTORY: stop REFUSED unknown-stop-token");
  expect(factory(f, ["stop", "demo", "Bad Token"]).machine).toBe("FACTORY: stop REFUSED bad-reason");
  expect(fs.existsSync(path.join(f.dir, ".run-logs/demo/stop.md"))).toBe(false);
  expect(factory(f, ["stop", "demo", "refused-path-outside-the-step"]).status).toBe(0);
  expect(factory(f, ["stop", "demo", "refused-"]).machine).toBe("FACTORY: stop REFUSED unknown-stop-token");
  expect(isKnownStop("dirty-tree")).toBe(true);
  expect(isKnownStop("refused-anything-at-all")).toBe(true);
  for (const inherited of ["constructor", "tostring", "hasownproperty", "valueof"]) expect(isKnownStop(inherited), inherited).toBe(false);
  expect(isKnownStop("__proto__")).toBe(false);
  expect(stopTokenFor("mech-fail tier=high")).toBe("mech-fail");
  expect(stopTokenFor("a-reason-nobody-listed with words")).toBe("step-failed");
  expect(stopTokenFor("refused-path-outside-the-step src/x.ts")).toBe("refused-path-outside-the-step");
  expect(stopTokenFor("")).toBe("step-failed");
  const expected = [...STOP_TOKENS, `${REFUSED_PREFIX}<token>`].sort();
  expect(stopTable("docs/factory/conveyor.md")).toEqual(expected);
  expect(stopTable(".claude/agents/factory-orchestrator.md")).toEqual(expected);
});

test("E2E-70: every stop token a conveyor module writes by name is in stops.ts", () => {
  const dir = path.join(ROOT, "scripts", "factory");
  const named = new Set<string>();
  for (const file of fs.readdirSync(dir).filter((n) => n.endsWith(".ts") && n !== "stops.ts")) {
    const text = fs.readFileSync(path.join(dir, file), "utf8");
    for (const m of text.matchAll(/\b(?:stop|stopAndFail)\("([a-z0-9-]+)"/g)) named.add(m[1]);
    for (const m of text.matchAll(/failWithStop\(slug, "([a-z0-9-]+)"/g)) named.add(m[1]);
    for (const m of text.matchAll(/gateFailToken = "([a-z0-9-]+)"/g)) named.add(m[1]);
  }
  expect(named.size).toBeGreaterThan(12);
  expect([...named].filter((t) => !isKnownStop(t))).toEqual([]);
});

// ---- complete: the build and the feature's own spec, the feature review, one fix each, then the closing commit --------

const verifyCalls = (f: Fixture): string[][] => {
  const file = path.join(f.stubDir, "verify.jsonl");
  return fs.existsSync(file) ? fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as string[]) : [];
};
const completion = (f: Fixture): string[] => events(f).filter((e) => e.type === "completion").map((e) => String(e.outcome));
const BRIEFS = ".run-logs/demo/briefs";
const FIX_B = { station: "fix", write: { "src/b.ts": "export const b = 3;\n" } };
const REVIEW_FAILS = { station: "feature-review", status: "FAIL", report: { summary: "the card is wrong", findings: [{ file: "src/b.ts", line: 3, severity: "blocking", summary: "wrong column" }] } };

/** Both Steps of the demo spec, committed. */
function allStepsDone(f: Fixture): void {
  expect(factory(f, ["step", "demo", "1", "--no-push"], plan(TESTS_RED, IMPLEMENT)).status).toBe(0);
  const two = factory(f, ["step", "demo", "2", "--no-push"], plan({ station: "tests", write: { "e2e/demo2.spec.ts": 'test("E2E-02: b", () => {});\n' } }, { station: "implement", write: { "src/b.ts": "export const b = 2;\n" } }));
  expect(two.status, two.text).toBe(0);
}

/** Both Steps committed and the e2e run and feature review passed (what `--finish` needs). */
function verified(f: Fixture): void {
  allStepsDone(f);
  const r = factory(f, ["complete", "demo", "--verify", "--no-push"]);
  expect(r.status, r.text).toBe(0);
}

test("E2E-71: complete --verify runs the build and the feature's own spec once, then the feature review with that output as its brief", () => {
  const f = makeRepo();
  allStepsDone(f);
  write(f.dir, "scripts/factory/only-the-conveyor.ts", "export const factoryOnly = 1;\n");
  git(f.dir, "add", "scripts/factory/only-the-conveyor.ts");
  git(f.dir, "commit", "-q", "-m", "fix(factory): a conveyor-only change");
  const before = calls(f).length;
  const r = factory(f, ["complete", "demo", "--verify", "--no-push"]);
  expect(r.status, r.text).toBe(0);
  expect(r.machine).toMatch(/^FACTORY: complete OK the e2e spec and the feature review pass; write /);
  expect(verifyCalls(f)).toEqual([["--log", ".run-logs/demo/completion-raw.log", "npm run build && npx playwright test e2e/demo.spec.ts"]]);
  expect(fs.readFileSync(path.join(f.dir, BRIEFS, "completion.txt"), "utf8")).toContain("VERIFY-DIGEST-LINE-5");
  expect(stations(f).slice(before)).toEqual(["feature-review"]);
  expect(calls(f).at(-1)?.[1]).toContain(`Brief: ${BRIEFS}/feature-review-input.md`);
  expect(calls(f).at(-1)?.[1]).toContain("Do not try to run git");
  const brief = briefParts(f, `${BRIEFS}/feature-review-input.md`);
  const input = brief.all;
  expect(brief.parts).toHaveLength(1); // a small diff is still one part
  expect(brief.index).toContain(`${BRIEFS}/completion.txt`);
  expect(brief.index).toContain("src/a.ts");
  expect(input).toContain("+export const b = 2;");
  expect(input).not.toContain("diff --git a/docs/features/demo/events.jsonl");
  expect(input).not.toContain("scripts/factory/only-the-conveyor.ts"); // a (a) conveyor-only commit is not the slice's business
  expect((calls(f).at(-1) as string[])[1]).toContain("part files it lists");
  expect(completion(f)).toEqual(["e2e-pass", "review-pass"]);
  expect(fs.readFileSync(path.join(f.dir, "docs/features/demo/log.md"), "utf8")).toContain("## Events"); // rendered for the reviewer
  expectValidEvents(f);
});

test("E2E-71b: complete: a diff over 60 KB is split into several part files of at most 60 KB each, and the index lists them all", () => {
  const f = makeRepo();
  allStepsDone(f);
  const lines = Array.from({ length: 6000 }, (_, i) => `export const v${i} = ${i};`).join("\n") + "\n";
  write(f.dir, "src/big.ts", lines);
  write(f.dir, "src/other.ts", "export const other = 1;\n");
  git(f.dir, "add", "src/big.ts", "src/other.ts");
  git(f.dir, "commit", "-q", "-m", "feat(demo): a big file");
  const r = factory(f, ["complete", "demo", "--verify", "--no-push"]);
  expect(r.status, r.text).toBe(0);
  const brief = briefParts(f, `${BRIEFS}/feature-review-input.md`);
  expect(brief.parts.length).toBeGreaterThanOrEqual(3);
  for (const p of brief.parts) expect(p.bytes).toBeLessThanOrEqual(60_000);
  expect(brief.parts.some((p) => p.text.includes("piece 2 of"))).toBe(true);
  expect(brief.all).toContain("+export const v5999 = 5999;");
  expect(brief.all).toContain("+export const other = 1;");
  expect(fs.statSync(path.join(f.dir, `${BRIEFS}/feature-review-input.md`)).size).toBeLessThan(60_000);
});

test("E2E-72: complete: a failing e2e run gets one completion fix of the last Step and a second run; the review then reads the second run", () => {
  const f = makeRepo();
  allStepsDone(f);
  const r = factory(f, ["complete", "demo", "--verify", "--no-push"], { ...plan(FIX_B), VERIFY_PLAN: "[1,0]" });
  expect(r.status, r.text).toBe(0);
  expect(stations(f).slice(-2)).toEqual(["fix", "feature-review"]);
  const fix = (calls(f).at(-2) as string[])[1];
  expect(fix).toContain("Step: 2.");
  expect(fix).toContain(`Brief: ${BRIEFS}/completion.txt`);
  expect(subjects(f)[0]).toBe("fix(demo): step 2 completion fix");
  expect(verifyCalls(f)).toHaveLength(2);
  expect((calls(f).at(-1) as string[])[1]).toContain(`Brief: ${BRIEFS}/feature-review-input.md`);
  expect(fs.readFileSync(path.join(f.dir, BRIEFS, "feature-review-input.md"), "utf8")).toContain(`${BRIEFS}/completion-2.txt`);
  expect(completion(f)).toEqual(["e2e-fix", "e2e-pass", "review-pass"]);
});

test("E2E-73: complete: an e2e run that still fails after the fix is stop completion-e2e-failed with a draft pull request, and a repeated run makes no second fix", () => {
  const f = withOrigin();
  allStepsDone(f);
  const r = factory(f, ["complete", "demo", "--verify", "--pr"], { ...plan(FIX_B), VERIFY_PLAN: "[1,1,1,1]" });
  expect(r.status, r.text).toBe(1);
  expect(r.machine).toMatch(/^FACTORY: complete FAIL completion-e2e-failed \(opened draft pull request /);
  expect(stations(f).filter((s) => s === "fix")).toHaveLength(1);
  expect(stations(f)).not.toContain("feature-review");
  expect(fs.readFileSync(path.join(f.dir, ".run-logs/demo/stop.md"), "utf8")).toContain("Reason: completion-e2e-failed");
  const body = (ghCalls(f).find((a) => a.includes("POST")) ?? []).find((a) => a.startsWith("body=")) ?? "";
  expect(body).toContain("completion-e2e-failed");
  expect(body).toContain("- Step: 2");
  expect(body).not.toContain("VERIFY-DIGEST-LINE-5"); // no raw run output in a pull request
  // Run again: the one fix of this phase is spent. The failing run is a stop at once.
  const again = factory(f, ["complete", "demo", "--verify", "--no-push"], { ...plan(FIX_B), VERIFY_PLAN: "[1,1,1,1]" });
  expect(again.machine).toBe("FACTORY: complete FAIL completion-e2e-failed");
  expect(stations(f).filter((s) => s === "fix")).toHaveLength(1);
  expect(completion(f).filter((o) => o === "e2e-fix")).toHaveLength(1);
});

test("E2E-74b: complete: a feature review whose read lacks the input brief is retried once, then stops review-incomplete; one that lists it passes", () => {
  const f = makeRepo();
  allStepsDone(f);
  const before = calls(f).length;
  const bad = factory(f, ["complete", "demo", "--verify", "--no-push"], { STUB_NOREAD: "1" });
  expect(bad.status, bad.text).toBe(1);
  expect(bad.machine).toBe("FACTORY: complete FAIL review-incomplete");
  expect(stations(f).slice(before)).toEqual(["feature-review", "feature-review"]); // retried once like a station fault
  expect(fs.existsSync(path.join(f.dir, ".run-logs/demo/reports/feature-review-feature-a1.json"))).toBe(false);
  expect(fs.readFileSync(path.join(f.dir, ".run-logs/demo/stop.md"), "utf8")).toContain("Reason: review-incomplete");
  expect(completion(f)).not.toContain("review-pass");
  // A read that has the index but misses one part is incomplete too, and the fault says how many parts were missing.
  const part = factory(f, ["complete", "demo", "--verify", "--no-push"], { STUB_SKIPPART: "1" });
  expect(part.machine).toBe("FACTORY: complete FAIL review-incomplete");
  expect(JSON.stringify(events(f))).toContain("1 of 1 part files");
  // A review that names another file only is no better; a proper one passes.
  const other = factory(f, ["complete", "demo", "--verify", "--no-push"], plan({ station: "feature-review", report: { read: ["docs/features/demo/spec.md"] } }));
  expect(other.machine).toBe("FACTORY: complete FAIL review-incomplete");
  const ok = factory(f, ["complete", "demo", "--verify", "--no-push"]);
  expect(ok.status, ok.text).toBe(0);
  expect(completion(f)).toContain("review-pass");
});

test("E2E-74: complete: a failing feature review gets one completion fix and one more review; a second FAIL is stop feature-review-failed, and a repeated run makes no second fix", () => {
  const f = makeRepo();
  allStepsDone(f);
  const ok = factory(f, ["complete", "demo", "--verify", "--no-push"], plan({ ...REVIEW_FAILS, attempt: 1 }, FIX_B));
  expect(ok.status, ok.text).toBe(0);
  expect(stations(f).slice(-3)).toEqual(["feature-review", "fix", "feature-review"]);
  expect((calls(f).at(-2) as string[])[1]).toContain("Brief: .run-logs/demo/reports/feature-review-feature-a1.json");
  expect((calls(f).at(-1) as string[])[1]).toContain("Attempt: 2.");
  expect(completion(f)).toEqual(["e2e-pass", "review-fix", "review-pass"]);

  const g = withOrigin();
  allStepsDone(g);
  const bad = factory(g, ["complete", "demo", "--verify", "--pr"], plan(REVIEW_FAILS, FIX_B));
  expect(bad.status, bad.text).toBe(1);
  expect(bad.machine).toMatch(/^FACTORY: complete FAIL feature-review-failed \(opened draft pull request /);
  expect(stations(g).filter((s) => s === "fix")).toHaveLength(1);
  expect(stations(g).filter((s) => s === "feature-review")).toHaveLength(2);
  const body = (ghCalls(g).find((a) => a.includes("POST")) ?? []).find((a) => a.startsWith("body=")) ?? "";
  expect(body).toContain("FAIL blocking src/b.ts:3 wrong column"); // the failing lines, nothing else of the report
  expect(body).not.toContain("the card is wrong");
  const again = factory(g, ["complete", "demo", "--verify", "--no-push"], plan(REVIEW_FAILS, FIX_B));
  expect(again.machine).toBe("FACTORY: complete FAIL feature-review-failed");
  expect(stations(g).filter((s) => s === "fix")).toHaveLength(1);
});

test("E2E-75: complete: a blocked or failing completion fix stops with completion-fix-failed; the preconditions are refused", () => {
  const f = makeRepo();
  allStepsDone(f);
  const blocked = factory(f, ["complete", "demo", "--verify", "--no-push"], { ...plan({ station: "fix", status: "BLOCKED" }), VERIFY_PLAN: "[1]" });
  expect(blocked.machine).toBe("FACTORY: complete FAIL completion-fix-failed");
  expect(fs.readFileSync(path.join(f.dir, ".run-logs/demo/stop.md"), "utf8")).toContain("Reason: completion-fix-failed");
  const g = makeRepo();
  allStepsDone(g);
  const gate = factory(g, ["complete", "demo", "--verify", "--no-push"], { ...plan(FIX_B), VERIFY_PLAN: "[1]", FIX_MECH: "FAIL" });
  expect(gate.machine).toBe("FACTORY: complete FAIL completion-fix-failed");
  expect(verifyCalls(g)).toHaveLength(1); // no second run after a fix that did not pass
  // Preconditions.
  const h = makeRepo();
  expect(factory(h, ["complete", "demo", "--verify"]).machine).toBe("FACTORY: complete REFUSED steps-not-committed 1,2");
  allStepsDone(h);
  expect(factory(h, ["complete", "demo"]).machine).toBe("FACTORY: complete REFUSED need-exactly-one-of---verify-and---finish");
  expect(factory(h, ["complete", "demo", "--verify", "--finish"]).machine).toBe("FACTORY: complete REFUSED need-exactly-one-of---verify-and---finish");
  expect(verifyCalls(h)).toEqual([]);
  const main = makeRepo("main");
  expect(factory(main, ["complete", "demo", "--verify"]).machine).toMatch(/^FACTORY: complete REFUSED steps-not-committed/);
});

test("E2E-76: complete --finish needs completion.md, commits the log with the events as `mark implementation complete` and pushes; a rejected push is stop push-rejected", () => {
  const f = withOrigin();
  verified(f);
  expect(factory(f, ["complete", "demo", "--finish"]).machine).toBe("FACTORY: complete REFUSED completion-summary-missing");
  write(f.dir, ".run-logs/demo/completion.md", "## Summary\n\nAll steps done.\n");
  write(f.dir, ".run-logs/demo/stop.md", "an old stop\n");
  const r = factory(f, ["complete", "demo", "--finish"]);
  expect(r.status, r.text).toBe(0);
  expect(r.machine).toMatch(/^FACTORY: complete OK committed [0-9a-f]+ and pushed$/);
  expect(subjects(f)[0]).toBe("docs(demo): mark implementation complete");
  expect(git(f.dir, "show", "--name-only", "--format=", "HEAD").trim().split("\n").sort()).toEqual(["docs/features/demo/events.jsonl", "docs/features/demo/log.md"]);
  expect(git(f.dir, "log", "-1", "--format=%B")).toContain("Factory-Stage: complete");
  expect(fs.readFileSync(path.join(f.dir, "docs/features/demo/log.md"), "utf8")).toContain("### Summary");
  expect(fs.existsSync(path.join(f.dir, ".run-logs/demo/stop.md"))).toBe(false);
  expect(git(f.dir, "status", "--porcelain").trim()).toBe("");
  expect(remoteHead(f)).toBe(git(f.dir, "rev-parse", "HEAD").trim());
  // Run again: the commit is not made twice.
  expect(factory(f, ["complete", "demo", "--finish"]).machine).toBe("FACTORY: complete OK already committed and pushed");
  expect(git(f.dir, "log", "--format=%s", "--grep=mark implementation complete").trim().split("\n")).toHaveLength(1);

  const g = makeRepo();
  verified(g);
  write(g.dir, ".run-logs/demo/completion.md", "## Summary\n\nDone.\n");
  expect(factory(g, ["complete", "demo", "--finish", "--no-push"]).machine).toMatch(/^FACTORY: complete OK committed [0-9a-f]+ \(not pushed\)$/);

  const h = makeRepo();
  git(h.dir, "remote", "add", "origin", path.join(path.dirname(h.dir), "no-such-remote.git"));
  verified(h);
  write(h.dir, ".run-logs/demo/completion.md", "## Summary\n\nDone.\n");
  const rejected = factory(h, ["complete", "demo", "--finish"]);
  expect(rejected.status).toBe(1);
  expect(rejected.machine).toBe("FACTORY: complete FAIL push-rejected");
  expect(subjects(h)[0]).toBe("docs(demo): mark implementation complete");
  expect(fs.readFileSync(path.join(h.dir, ".run-logs/demo/stop.md"), "utf8")).toContain("Reason: push-rejected");
});

test("E2E-77: complete --finish is refused `completion-not-verified` (stop.md kept) unless a feature review passed the code as it is; after a pass it commits", () => {
  const f = makeRepo();
  allStepsDone(f);
  write(f.dir, ".run-logs/demo/completion.md", "## Summary\n\nDone.\n");
  // Never verified.
  expect(factory(f, ["complete", "demo", "--finish", "--no-push"]).machine).toBe("FACTORY: complete REFUSED completion-not-verified");
  // The feature review failed twice: a stop, and --finish does not clear it.
  const bad = factory(f, ["complete", "demo", "--verify", "--no-push"], plan(REVIEW_FAILS, FIX_B));
  expect(bad.machine).toBe("FACTORY: complete FAIL feature-review-failed");
  const refused = factory(f, ["complete", "demo", "--finish", "--no-push"]);
  expect(refused.machine).toBe("FACTORY: complete REFUSED completion-not-verified");
  expect(fs.readFileSync(path.join(f.dir, ".run-logs/demo/stop.md"), "utf8")).toContain("Reason: feature-review-failed");
  expect(subjects(f)[0]).not.toBe("docs(demo): mark implementation complete");

  // A review that passed, then code that changed after it: refused again; verified again: committed.
  const g = makeRepo();
  verified(g);
  write(g.dir, ".run-logs/demo/completion.md", "## Summary\n\nDone.\n");
  git(g.dir, "commit", "-q", "--allow-empty", "-m", "fix(demo): step 2 completion fix");
  expect(factory(g, ["complete", "demo", "--finish", "--no-push"]).machine).toBe("FACTORY: complete REFUSED completion-not-verified");
  expect(factory(g, ["complete", "demo", "--verify", "--no-push"]).status).toBe(0);
  expect(factory(g, ["complete", "demo", "--finish", "--no-push"]).machine).toMatch(/^FACTORY: complete OK committed [0-9a-f]+ \(not pushed\)$/);
  expect(subjects(g)[0]).toBe("docs(demo): mark implementation complete");
});

test("E2E-78: complete: after a review fix the build and the feature's spec run again before the second review; a failing run is stop completion-e2e-failed", () => {
  const f = makeRepo();
  allStepsDone(f);
  const ok = factory(f, ["complete", "demo", "--verify", "--no-push"], plan({ ...REVIEW_FAILS, attempt: 1 }, FIX_B));
  expect(ok.status, ok.text).toBe(0);
  expect(stations(f).slice(-3)).toEqual(["feature-review", "fix", "feature-review"]);
  expect(verifyCalls(f)).toHaveLength(2); // the first run, and the one after the fix
  expect((calls(f).at(-1) as string[])[1]).toContain(`Brief: ${BRIEFS}/feature-review-input.md`);
  expect(fs.readFileSync(path.join(f.dir, BRIEFS, "feature-review-input.md"), "utf8")).toContain(`${BRIEFS}/completion-2.txt`);
  const reviewPass = events(f).filter((e) => e.type === "completion" && e.outcome === "review-pass");
  expect(reviewPass).toHaveLength(1);
  expect(reviewPass[0].detail).toBe(git(f.dir, "rev-parse", "HEAD").trim());

  const g = makeRepo();
  allStepsDone(g);
  const bad = factory(g, ["complete", "demo", "--verify", "--no-push"], { ...plan({ ...REVIEW_FAILS, attempt: 1 }, FIX_B), VERIFY_PLAN: "[0,1]" });
  expect(bad.machine).toBe("FACTORY: complete FAIL completion-e2e-failed");
  expect(stations(g).filter((s) => s === "feature-review")).toHaveLength(1); // no second review of code that does not build
  expect(completion(g)).toEqual(["e2e-pass", "review-fix"]);
});

test("E2E-79: complete --finish renews the log in a new commit when a completion fix came after the mark commit", () => {
  const f = makeRepo();
  verified(f);
  write(f.dir, ".run-logs/demo/completion.md", "## Summary\n\nDone.\n");
  expect(factory(f, ["complete", "demo", "--finish", "--no-push"]).status).toBe(0);
  // Verify again after a new fix of the last Step: the fix commit follows the mark commit.
  write(f.dir, "src/b.ts", "export const b = 7;\n");
  git(f.dir, "commit", "-q", "-m", "fix(demo): step 2 completion fix", "--", "src/b.ts");
  expect(factory(f, ["complete", "demo", "--finish", "--no-push"]).machine).toBe("FACTORY: complete REFUSED completion-not-verified");
  expect(factory(f, ["complete", "demo", "--verify", "--no-push"]).status).toBe(0);
  const r = factory(f, ["complete", "demo", "--finish", "--no-push"]);
  expect(r.machine).toMatch(/^FACTORY: complete OK committed [0-9a-f]+ \(log renewed after a completion fix\) \(not pushed\)$/);
  expect(subjects(f)[0]).toBe("chore(demo): factory log after a completion fix");
  expect(git(f.dir, "status", "--porcelain").trim()).toBe("");
  // And once only.
  expect(factory(f, ["complete", "demo", "--finish", "--no-push"]).machine).toBe("FACTORY: complete OK already committed (not pushed)");
});

test("E2E-80: complete: a blocked completion fix has its dirty files discarded (the reports stay for the stop)", () => {
  const f = makeRepo();
  allStepsDone(f);
  const blocked = factory(f, ["complete", "demo", "--verify", "--no-push"], { ...plan({ station: "fix", status: "BLOCKED", write: { "src/b.ts": "export const b = 99;\n" } }), VERIFY_PLAN: "[1]" });
  expect(blocked.machine).toBe("FACTORY: complete FAIL completion-fix-failed");
  expect(fs.readFileSync(path.join(f.dir, "src/b.ts"), "utf8")).toBe("export const b = 2;\n");
  expect(git(f.dir, "status", "--porcelain").trim()).toBe("M docs/features/demo/events.jsonl");
  expect(fs.readdirSync(path.join(f.dir, ".run-logs/demo/reports")).some((n) => n.startsWith("fix-2-"))).toBe(true);
});

test("E2E-81: a pull request body drops failing lines that carry a token-like run or a quoted secret", () => {
  const text = [
    "FAIL blocking src/b.ts:3 wrong column",
    `FAIL blocking src/b.ts:4 key ${"Zq9".repeat(9)} leaked`,
    'FAIL api_key: "hunter2" in the config',
    'FAIL {"clientSecret": "abc"} in the answer',
    "FAIL Authorization: Bearer abcdefgh12345678 sent",
    "FAIL ordinary line about a column",
  ];
  expect(failLines(text.join("\n"))).toEqual(["FAIL blocking src/b.ts:3 wrong column", "FAIL ordinary line about a column"]);
});

test("E2E-74c: complete: the feature review's index lists every guard of the slice; absence verdicts pass, a vacuous one fails the review with a synthesized finding and stops feature-review-failed", () => {
  const title = "E2E-03: [guard] [passes] nothing forbidden is imported";
  const guarded = (f: Fixture): void => {
    expect(factory(f, ["step", "demo", "1", "--no-push"], plan(TESTS_RED, IMPLEMENT)).status).toBe(0);
    const two = factory(f, ["step", "demo", "2", "--no-push"], plan({ station: "tests", write: { "e2e/demo2.spec.ts": `test("E2E-02: b", () => {});\ntest("${title}", () => {});\n` } }, { station: "implement", write: { "src/b.ts": "export const b = 2;\n" } }));
    expect(two.status, two.text).toBe(0);
  };
  const f = makeRepo();
  guarded(f);
  const ok = factory(f, ["complete", "demo", "--verify", "--no-push"]);
  expect(ok.status, ok.text).toBe(0);
  const index = fs.readFileSync(path.join(f.dir, ".run-logs/demo/briefs/feature-review-input.md"), "utf8");
  expect(index).toContain("## Guard tests to judge");
  expect(index).toContain(`GUARD: ${title}`);
  expect(completion(f)).toContain("review-pass");
  const g = makeRepo();
  guarded(g);
  const bad = factory(g, ["complete", "demo", "--verify", "--no-push"], { STUB_GUARDS: "vacuous" });
  expect(bad.status, bad.text).toBe(1);
  expect(bad.machine).toBe("FACTORY: complete FAIL feature-review-failed");
  const report = JSON.parse(fs.readFileSync(path.join(g.dir, ".run-logs/demo/reports/feature-review-feature-a1.json"), "utf8")) as { status: string; findings: { summary: string }[] };
  expect(report.status).toBe("FAIL");
  expect(report.findings.map((x) => x.summary)).toContain(`vacuous-test "${title}": STUB-WHY-${title.length}`);
  expect(completion(g)).not.toContain("review-pass");
  // A review that leaves out the guards is incomplete.
  const h = makeRepo();
  guarded(h);
  expect(factory(h, ["complete", "demo", "--verify", "--no-push"], plan({ station: "feature-review", report: { guards: [] } })).machine).toBe("FACTORY: complete FAIL review-incomplete");
});

test("E2E-155: the one completion fix per phase is counted per last Step: a fix used while an earlier Step was last leaves a new last Step its own", () => {
  const f = makeRepo();
  allStepsDone(f);
  // A review fix was used when Step 1 was the last Step (before Step 2 was added, as a thermos fix Step is).
  const file = path.join(f.dir, "docs/features/demo/events.jsonl");
  fs.appendFileSync(file, JSON.stringify({ v: 1, ts: new Date().toISOString(), run: "r-old", type: "completion", slug: "demo", step: 1, station: null, attempt: null, outcome: "review-fix", model: null, tokens: null, durationMs: null, session: null, detail: null }) + "\n");
  const ok = factory(f, ["complete", "demo", "--verify", "--no-push"], plan({ ...REVIEW_FAILS, attempt: 1 }, FIX_B));
  expect(ok.status, ok.text).toBe(0);
  expect(stations(f).slice(-3)).toEqual(["feature-review", "fix", "feature-review"]);
  // Step 2's own fix is now used: another failing review is a stop at once, with no second fix.
  const before = stations(f).filter((s) => s === "fix").length;
  const bad = factory(f, ["complete", "demo", "--verify", "--no-push"], plan(REVIEW_FAILS, FIX_B));
  expect(bad.machine).toBe("FACTORY: complete FAIL feature-review-failed");
  expect(stations(f).filter((s) => s === "fix")).toHaveLength(before);
});
