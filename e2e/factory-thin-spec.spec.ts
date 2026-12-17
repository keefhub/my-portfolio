// Node only: the thin spec (docs/factory/overhaul.md, Phase 1). check-spec.sh reads a spec of five parts (Scenarios,
// Decisions, Contract, Test rows, Steps), keeps it within a word budget and fails a Step that copies a test row;
// step-packet.sh hands a worker the Decisions, the Contract and only the rows its Step names. Old specs keep the old
// checks.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { ROOT, git, makeRepo, write, type Fixture } from "./support/factory-fixtures";
import { ruleText } from "../scripts/factory/planCorrection";

const THIN = `# Demo feature — Feature Specification

> Story: [story.md](story.md). Date: 2026-12-17.

## 1. Scenarios

| Scenario (story.md) | Test rows |
| --- | --- |
| The owner saves a thing | E2E-01 |
| A blank name is refused | E2E-02 |

## 2. Decisions

- D1 — A blank name is refused with "Give the thing a name." [auto]
- D2 — Things are not published. [human]

## 3. Contract

- \`src/a.ts\` exports \`saveThing(name: string): Thing\`; \`Thing\` is \`{ id: string; name: string }\`.
- Visible text: "Give the thing a name."
- Must not add a route.

## 4. Test rows

| ID | Scenario | Method | Start | Action | Expected |
| --- | --- | --- | --- | --- | --- |
| E2E-01 | The owner saves a thing | e2e | an empty store | save the name Lamp | the list shows exactly one thing named Lamp |
| E2E-02 | A blank name is refused | e2e | an empty store | save a name of three spaces | the message reads Give the thing a name and the list stays empty |

## 8. Steps

### Step 1 — the thing is saved

- **Tests:** E2E-01
- **Depends on:** none
- **Files:**
  - add \`src/a.ts\`
  - add \`e2e/demo.spec.ts\`
- **Risk:** low — a new module
- **Verify:**
  - \`npx playwright test e2e/demo.spec.ts -g "E2E-01"\` → 1 passed
- **Stop-if:** none

### Step 2 — a blank name is refused

- **Tests:** E2E-02
- **Depends on:** Step 1
- **Files:**
  - change \`src/b.ts\`
  - change \`e2e/demo.spec.ts\`
- **Risk:** low — validation only
- **Verify:**
  - \`npx playwright test e2e/demo.spec.ts -g "E2E-02"\` → 1 passed
- **Stop-if:** \`src/b.ts\` does not exist
`;

function run(f: Fixture, script: string, ...args: string[]): { status: number | null; out: string } {
  const r = spawnSync("bash", [path.join(ROOT, "scripts", script), ...args], { cwd: f.dir, encoding: "utf8", timeout: 60_000 });
  return { status: r.status, out: (r.stdout ?? "") + (r.stderr ?? "") };
}
function thinRepo(spec = THIN): Fixture {
  const f = makeRepo();
  write(f.dir, "docs/features/demo/spec.md", spec);
  git(f.dir, "add", "docs");
  git(f.dir, "commit", "-q", "-m", "thin spec");
  return f;
}
const filler = (words: number): string => `\nNote: ${Array.from({ length: words }, (_, i) => `w${i}`).join(" ")}\n`;

test("E2E-160: a thin spec of five parts passes the spec lint, with the old TS and Phase checks left out", () => {
  const f = thinRepo();
  const r = run(f, "check-spec.sh", "demo");
  expect(r.out).toMatch(/^PASS SHAPE thin spec: /m);
  expect(r.out).toMatch(/^PASS BUDGET \d+ words/m);
  expect(r.out).toMatch(/^PASS COPIED /m);
  expect(r.out).toMatch(/^PASS E2E /m);
  expect(r.out).not.toMatch(/ TS | PHASE /);
  expect(r.out).toMatch(/^SPEC-LINT: PASS/m);
  expect(r.status, r.out).toBe(0);
});

test("E2E-161: a thin spec missing a part fails SHAPE and names the part", () => {
  const f = thinRepo(THIN.replace("## 3. Contract", "## 3. Notes"));
  const r = run(f, "check-spec.sh", "demo");
  expect(r.out).toMatch(/^FAIL SHAPE .*## 3\. Contract/m);
  expect(r.status).toBe(1);
});

test("E2E-162: the word budget warns above 5,000 words and fails above 7,500", () => {
  const warned = run(thinRepo(THIN.replace("## 3. Contract\n", `## 3. Contract\n${filler(5200)}`)), "check-spec.sh", "demo");
  expect(warned.out).toMatch(/^WARN BUDGET /m);
  expect(warned.out).toMatch(/^SPEC-LINT: PASS/m);
  const failed = run(thinRepo(THIN.replace("## 3. Contract\n", `## 3. Contract\n${filler(7600)}`)), "check-spec.sh", "demo");
  expect(failed.out).toMatch(/^FAIL BUDGET /m);
  expect(failed.status).toBe(1);
});

test("E2E-163: a Step that copies a test row, as a table row or as its expected text, fails COPIED", () => {
  const asRow = THIN.replace("- **Tests:** E2E-01\n", "- **Tests:** E2E-01\n\n| E2E-01 | The owner saves a thing | e2e | an empty store | save the name Lamp | the list shows exactly one thing named Lamp |\n\n");
  const row = run(thinRepo(asRow), "check-spec.sh", "demo");
  expect(row.out).toMatch(/^FAIL COPIED Step 1 .*E2E-01/m);
  const asText = THIN.replace("- **Stop-if:** none", "- **Stop-if:** none\n- **Notes:** check that the list shows exactly one thing named Lamp");
  const text = run(thinRepo(asText), "check-spec.sh", "demo");
  expect(text.out).toMatch(/^FAIL COPIED Step 1 .*E2E-01/m);
  expect(text.status).toBe(1);
});

test("E2E-164: a test row no Step names fails E2E; a scenario with no test row fails SCENARIOS", () => {
  const unnamed = run(thinRepo(THIN.replace("- **Tests:** E2E-02", "- **Tests:** none")), "check-spec.sh", "demo");
  expect(unnamed.out).toMatch(/^FAIL E2E E2E-02 /m);
  const bare = run(thinRepo(THIN.replace("| A blank name is refused | E2E-02 |", "| A blank name is refused | |")), "check-spec.sh", "demo");
  expect(bare.out).toMatch(/^FAIL SCENARIOS .*A blank name is refused/m);
});

test("E2E-165: the packet of a thin spec's Step holds the Decisions, the Contract and only the test rows the Step names", () => {
  const f = thinRepo();
  const r = run(f, "step-packet.sh", "demo", "2");
  expect(r.out).toMatch(/^PACKET: \.run-logs\/demo\/step-2\.md \(\d+ lines, E2E rows: 1\)$/m);
  const packet = fs.readFileSync(path.join(f.dir, ".run-logs/demo/step-2.md"), "utf8");
  expect(packet).toContain("## 2. Decisions");
  expect(packet).toContain("D1 — A blank name is refused");
  expect(packet).toContain("## 3. Contract");
  expect(packet).toContain("Must not add a route.");
  expect(packet).toContain("### Step 2 — a blank name is refused");
  expect(packet).toContain("| E2E-02 |");
  expect(packet).not.toContain("| E2E-01 |");
  expect(packet).not.toContain("### Step 1");
  expect(packet).not.toContain("## 1. Scenarios");
});

test("E2E-166: a thin spec's rules are everything before Steps without the Version line: bumping the version or editing a Step is a plan change, editing a test row is not", () => {
  const bumped = THIN.replace("Date: 2026-12-17.", "Date: 2026-12-17.\n> Version 2 · 2026-12-18").replace("- **Stop-if:** none", "- **Stop-if:** `src/b.ts` is missing");
  const versioned = THIN.replace("Date: 2026-12-17.", "Date: 2026-12-17.\n> Version 1 · 2026-12-17");
  expect(ruleText(bumped)).toBe(ruleText(versioned));
  expect(ruleText(THIN.replace("save the name Lamp", "save the name Desk"))).not.toBe(ruleText(THIN));
});
