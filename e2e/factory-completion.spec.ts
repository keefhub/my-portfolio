import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { IMPLEMENT, ROOT, TESTS_RED, briefParts, factory, git, makeRepo, plan, write, type Fixture } from "./support/factory-fixtures";

// The conveyor CLI (scripts/factory/), completion: the review index's read checklist, the reviewers' structure lens and
// the scope of a completion fix. Node only: no browser, no Next server.

const BRIEFS = ".run-logs/demo/briefs";

/** Both Steps of the demo spec, committed. */
function allStepsDone(f: Fixture): void {
  expect(factory(f, ["step", "demo", "1", "--no-push"], plan(TESTS_RED, IMPLEMENT)).status).toBe(0);
  const two = factory(f, ["step", "demo", "2", "--no-push"], plan({ station: "tests", write: { "e2e/demo2.spec.ts": 'test("E2E-02: b", () => {});\n' } }, { station: "implement", write: { "src/b.ts": "export const b = 2;\n" } }));
  expect(two.status, two.text).toBe(0);
}

test("E2E-150: the feature review index starts with a numbered read checklist whose count matches the files", () => {
  const f = makeRepo();
  allStepsDone(f);
  const lines = Array.from({ length: 6000 }, (_, i) => `export const v${i} = ${i};`).join("\n") + "\n";
  write(f.dir, "src/big.ts", lines);
  git(f.dir, "add", "src/big.ts");
  git(f.dir, "commit", "-q", "-m", "feat(demo): a big file");
  const r = factory(f, ["complete", "demo", "--verify", "--no-push"]);
  expect(r.status, r.text).toBe(0);
  const { index, parts } = briefParts(f, `${BRIEFS}/feature-review-input.md`);
  expect(parts.length).toBeGreaterThanOrEqual(2);
  const head = index.split("\n");
  expect(head[0]).toBe("# Feature review input: demo (index)");
  const m = /^## Read all (\d+) of these and list each one in `read`$/.exec(head[2] ?? "");
  expect(m, index).not.toBeNull();
  const count = Number(m![1]);
  const numbered = head.slice(4).filter((l, i, a) => /^\d+\. /.test(l) && a.slice(0, i).every((x) => x === "" || /^\d+\. /.test(x)));
  expect(numbered).toHaveLength(count);
  expect(numbered[0]).toContain("feature-review-input.md");
  for (const p of parts) expect(numbered.some((l) => l.endsWith(p.path))).toBe(true);
  expect(numbered.some((l) => l.endsWith(`${BRIEFS}/completion.txt`))).toBe(true);
  expect(count).toBe(1 + parts.length + 1); // the index, each part, the digest (no guards in this slice)
  expect(index.indexOf("## Read all")).toBeLessThan(index.indexOf("## Parts"));
});

test("E2E-151: the risk review index starts with the same checklist (index, parts, packet, gate)", () => {
  const f = makeRepo();
  expect(factory(f, ["step", "demo", "1", "--no-push"], plan(TESTS_RED, IMPLEMENT)).status).toBe(0);
  const two = factory(f, ["step", "demo", "2", "--no-push"], { ...plan({ station: "tests", write: { "e2e/demo2.spec.ts": 'test("E2E-02: b", () => {});\n' } }, { station: "implement", write: { "src/b.ts": "export const b = 2;\n" } }), FIX_TIER: "high" });
  expect(two.status, two.text).toBe(0); // a high-tier Step: its review index was written
  const { index, parts } = briefParts(f, `${BRIEFS}/risk-review-2-input.md`);
  const m = /^## Read all (\d+) of these and list each one in `read`$/m.exec(index);
  expect(m, index).not.toBeNull();
  expect(Number(m![1])).toBe(1 + parts.length + 2); // the index, each part, the packet, the gate verdict
  expect(index.indexOf("## Read all")).toBeLessThan(index.indexOf("## Parts"));
  expect(index).toContain("step-2.md");
  expect(index).toContain("gate-2");
});

test("E2E-152: the feature reviewer and the risk reviewer carry the structure lens as blocking findings", () => {
  const feature = fs.readFileSync(path.join(ROOT, ".claude/agents/pipeline-feature-reviewer.md"), "utf8");
  const risk = fs.readFileSync(path.join(ROOT, ".claude/agents/pipeline-risk-reviewer.md"), "utf8");
  for (const doc of [feature, risk]) {
    expect(doc).toMatch(/declared twice/);
    expect(doc).toMatch(/60 lines/);
    expect(doc).toMatch(/mutable out-parameter/);
    expect(doc).toMatch(/two exported names meaning different things|two exported names that mean different things/);
    expect(doc).toMatch(/copy of a helper that already exists/);
    expect(doc).toMatch(/`structure`/);
    expect(doc).toMatch(/`blocking`/);
  }
  expect(feature).toMatch(/not a style linter/);
});

test("E2E-153: a completion fix may change an earlier Step's file of the slice, never a file no Step lists (needs the gates.ts and step.ts edit)", () => {
  const f = makeRepo();
  allStepsDone(f);
  write(f.dir, `${BRIEFS}/completion.txt`, "the review found a defect in step 1's file\n");
  const earlier = factory(f, ["step", "demo", "2", "--fix", `${BRIEFS}/completion.txt`, "--no-push"], plan({ station: "fix", write: { "src/a.ts": "export const a = 7;\n" } }));
  expect(earlier.status, earlier.text).toBe(0);
  expect(earlier.machine).toMatch(/^FACTORY: step OK committed /);
  expect(git(f.dir, "log", "-1", "--format=%s")).toContain("fix(demo): step 2 completion fix");
  expect(git(f.dir, "show", "HEAD:src/a.ts")).toContain("a = 7");

  const g = makeRepo();
  allStepsDone(g);
  write(g.dir, `${BRIEFS}/completion.txt`, "failed\n");
  const outside = factory(g, ["step", "demo", "2", "--fix", `${BRIEFS}/completion.txt`, "--no-push"], plan({ station: "fix", write: { "src/other.ts": "export const o = 1;\n" } }));
  expect(outside.status).not.toBe(0);
  expect(outside.machine).toMatch(/path-outside-the-step/);
  expect(git(g.dir, "log", "-1", "--format=%s")).not.toContain("completion fix");
});

test("E2E-156: the feature review index names the commits of other slices that changed the slice's files, so the reviewer does not blame this slice for them", () => {
  const f = makeRepo();
  allStepsDone(f);
  write(f.dir, "src/b.ts", "export const b = 9;\n");
  git(f.dir, "add", "src/b.ts");
  git(f.dir, "commit", "-q", "-m", "feat(other): step 5 thermos fix (T1): retry");
  const r = factory(f, ["complete", "demo", "--verify", "--no-push"]);
  expect(r.status, r.text).toBe(0);
  const { index } = briefParts(f, `${BRIEFS}/feature-review-input.md`);
  expect(index).toContain("## Changes made by other slices");
  expect(index).toMatch(/- [0-9a-f]+ feat\(other\): step 5 thermos fix \(T1\): retry: src\/b\.ts/);
  expect(index).not.toMatch(/- [0-9a-f]+ feat\(demo\)/);
});

test("E2E-157: with no other slice's commit on its files, the index has no such section", () => {
  const f = makeRepo();
  allStepsDone(f);
  expect(factory(f, ["complete", "demo", "--verify", "--no-push"]).status).toBe(0);
  expect(briefParts(f, `${BRIEFS}/feature-review-input.md`).index).not.toContain("## Changes made by other slices");
});
