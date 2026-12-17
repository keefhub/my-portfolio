// Node only: autonomy inside the contract (docs/factory/overhaul.md, Phase 2). The real gate (scripts/check-task.sh,
// with CHECK_SKIP_RUN so no build runs) lets the implementer change how a locked test runs, never what it asserts, and
// sends such a change to review; a large diff is a note for the feature review, not an escalation; check:spec warns
// about a large Step instead of failing it.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { ROOT, git, write, writeFactoryConfig } from "./support/factory-fixtures";

const SPEC = (files: string[]): string => `# Demo — Feature Specification

## 1. Scenarios

| Scenario (story.md) | Test rows |
| --- | --- |
| The thing shows Lamp | E2E-01 |

## 2. Decisions

- D1 — The heading reads Lamp. [auto]

## 3. Contract

- \`src/a.ts\` exports \`a\`.

## 4. Test rows

| ID | Scenario | Method | Start | Action | Expected |
| --- | --- | --- | --- | --- | --- |
| E2E-01 | The thing shows Lamp | e2e | the home page | open it | the heading reads Lamp |

## 8. Steps

### Step 1 — the thing

- **Tests:** E2E-01
- **Depends on:** none
- **Files:**
${files.map((f) => `  - add \`${f}\``).join("\n")}
  - add \`e2e/demo.spec.ts\`
- **Risk:** low — small
- **Verify:**
  - \`npx playwright test e2e/demo.spec.ts -g "E2E-01"\` → 1 passed
- **Stop-if:** none
`;

const LOCKED = `import { expect, test } from "@playwright/test";
test("E2E-01: the thing shows Lamp", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading")).toHaveText("Lamp");
  expect(await page.title()).toBe("Home");
});
`;

/** A repository with the spec committed, the Step's test written and staged (locked), and src/a.ts written. */
function lockedRepo(files = ["src/a.ts"]): string {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "factory-autonomy-")), "repo");
  fs.mkdirSync(dir);
  git(dir, "init", "-q", "-b", "work");
  git(dir, "config", "user.email", "factory@example.test");
  git(dir, "config", "user.name", "Factory Test");
  write(dir, "docs/features/demo/spec.md", SPEC(files));
  write(dir, "README.md", "fixture\n");
  writeFactoryConfig(dir);
  git(dir, "add", "docs", "README.md", "factory.config.json");
  git(dir, "commit", "-q", "-m", "spec");
  write(dir, "e2e/demo.spec.ts", LOCKED);
  git(dir, "add", "e2e/demo.spec.ts");
  for (const f of files) write(dir, f, "export const a = 1;\n");
  return dir;
}
function gate(dir: string): { status: number | null; out: string } {
  const r = spawnSync("bash", [path.join(ROOT, "scripts", "check-task.sh"), "demo", "1"], { cwd: dir, encoding: "utf8", timeout: 120_000, env: { ...process.env, CHECK_SKIP_RUN: "1" } });
  return { status: r.status, out: (r.stdout ?? "") + (r.stderr ?? "") };
}
const last = (out: string, key: string): string => [...out.matchAll(new RegExp(`^${key}: (.*)$`, "gm"))].pop()?.[1] ?? "";

test("E2E-167: a locked test changed only in how it runs (a wait, a selector) passes the gate and is sent to review", () => {
  const dir = lockedRepo();
  write(dir, "e2e/demo.spec.ts", LOCKED.replace('page.goto("/");', 'page.goto("/");\n  await page.waitForLoadState("networkidle");').replace('getByRole("heading")', 'getByRole("heading", { level: 1 })'));
  const r = gate(dir);
  expect(r.out).toMatch(/^WARN LOCKED e2e\/demo\.spec\.ts changed how it runs; its titles and assertions are unchanged/m);
  expect(last(r.out, "MECH")).toBe("PASS");
  expect(last(r.out, "ESCALATE")).toContain("locked-test-edited");
  expect(last(r.out, "TIER")).toBe("high");
});

test("E2E-168: a locked test whose expected value, assertion or title changed, or that lost a test, fails LOCKED", () => {
  const cases: Record<string, string> = {
    "an expected value": LOCKED.replace('toHaveText("Lamp")', 'toHaveText("Desk")'),
    "a matcher": LOCKED.replace('toBe("Home")', 'toContain("Home")'),
    "a title": LOCKED.replace("the thing shows Lamp", "the thing shows something"),
    "a removed assertion": LOCKED.replace('  expect(await page.title()).toBe("Home");\n', ""),
  };
  for (const [what, text] of Object.entries(cases)) {
    const dir = lockedRepo();
    write(dir, "e2e/demo.spec.ts", text);
    const r = gate(dir);
    expect(r.out, what).toMatch(/^FAIL LOCKED e2e\/demo\.spec\.ts /m);
    expect(last(r.out, "MECH"), what).toBe("FAIL");
  }
});

test("E2E-169: an unedited locked test passes LOCKED with no escalation", () => {
  const r = gate(lockedRepo());
  expect(r.out).toMatch(/^PASS LOCKED /m);
  expect(last(r.out, "ESCALATE")).toBe("none");
  expect(last(r.out, "TIER")).toBe("low");
});

test("E2E-170: a diff of more than 150 non-test lines is a note for the feature review, not an escalation", () => {
  const dir = lockedRepo();
  write(dir, "src/a.ts", Array.from({ length: 200 }, (_, i) => `export const a${i} = ${i};`).join("\n") + "\n");
  const r = gate(dir);
  expect(last(r.out, "MECH")).toBe("PASS");
  expect(last(r.out, "ESCALATE")).toBe("none");
  expect(last(r.out, "TIER")).toBe("low");
  expect(r.out).toMatch(/^TIER-REASONS .*large diff \(200 non-test lines\)/m);
});

test("E2E-171: check:spec warns, and does not fail, about a Step of more than six non-test files", () => {
  const files = ["src/a.ts", "src/b.ts", "src/c.ts", "src/d.ts", "src/e.ts", "src/f.ts", "src/g.ts"];
  const dir = lockedRepo();
  write(dir, "docs/features/demo/spec.md", SPEC(files));
  const r = spawnSync("bash", [path.join(ROOT, "scripts", "check-spec.sh"), "demo"], { cwd: dir, encoding: "utf8", timeout: 60_000 });
  const out = (r.stdout ?? "") + (r.stderr ?? "");
  expect(out).toMatch(/^WARN FILES Step 1 lists 7 non-test files/m);
  expect(out).not.toMatch(/^FAIL FILES/m);
});
