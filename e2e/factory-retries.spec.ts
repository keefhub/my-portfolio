import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { SPEC, ROOT, factory, git, makeRepo, write, writeFactoryConfig } from "./support/factory-fixtures";
import { cleanEnv } from "../scripts/factory/env";
import { sh } from "../scripts/factory/lib";
import { readAllGuards } from "../scripts/factory/guards";

// Fewer failed gates and red checks: a tagged test title is not a missing id, the conveyor cleans NODE_OPTIONS itself, a stale guard
// is not judged, and a fix Step may carry `[regression]` tests. Node only: no browser, no Next server.

const FIX_SPEC = SPEC.replace("### Step 1 — Add the thing", "### Step 1 — thermos fix (F1): Add the thing");

test("E2E-130: the gate's E2E id check accepts `E2E-NN [tag]:` and `E2E-NN: [tag]` titles, and still names a missing id", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "factory-ids-"));
  const spec = [
    "# Ids", "", "## 8. Implementation plan", "", "## Phase A — One", "", "### Step 1 — Tests", "",
    "- **Files:**", "  - add `e2e/ids.spec.ts`", "- **Change:**", "  - `e2e/ids.spec.ts` covers E2E-01, E2E-02, E2E-03 and E2E-04.", "- **Risk:** low — small.", "",
  ].join("\n");
  write(dir, "docs/features/ids/spec.md", spec);
  git(dir, "init", "-q", "-b", "work");
  git(dir, "config", "user.email", "factory@example.test");
  git(dir, "config", "user.name", "Factory Test");
  writeFactoryConfig(dir);
  git(dir, "add", "docs", "factory.config.json");
  git(dir, "commit", "-q", "-m", "spec");
  const run = (titles: string[]): string => {
    write(dir, "e2e/ids.spec.ts", titles.map((t) => `test("${t}", () => {});`).join("\n") + "\n");
    const r = spawnSync("bash", [path.join(ROOT, "scripts/check-task.sh"), "ids", "1"], { cwd: dir, encoding: "utf8", env: { ...process.env, CHECK_SKIP_RUN: "1" } });
    return (r.stdout ?? "") + (r.stderr ?? "");
  };
  const ok = run(["E2E-01: plain", "E2E-02 [guard]: canonical", "E2E-03: [guard] also accepted", "E2E-04 [regression]: a fix Step's test"]);
  expect(ok).toMatch(/^PASS E2E /m);
  expect(ok).not.toMatch(/^FAIL E2E /m);
  const missing = run(["E2E-01: plain", "E2E-02 [guard]: canonical", "E2E-03: [guard] also accepted"]);
  expect(missing).toMatch(/^FAIL E2E E2E-04 is named by the Step but no test titled/m);
  const unnamed = run(["E2E-01: plain", "E2E-02 [guard]: canonical", "E2E-03: x", "E2E-04: y", "E2E-09 [guard]: not named"]);
  expect(unnamed).toMatch(/^FAIL E2E added title in e2e\/ids.spec.ts carries E2E-09/m);
});

test("E2E-131: NODE_OPTIONS loses --use-openssl-ca for a command the conveyor spawns, and keeps the other flags", () => {
  expect(cleanEnv({ NODE_OPTIONS: "--use-openssl-ca --max-old-space-size=8192", A: "1" })).toEqual({ NODE_OPTIONS: "--max-old-space-size=8192", A: "1" });
  expect(cleanEnv({ NODE_OPTIONS: "--max-old-space-size=8192 --use-openssl-ca" }).NODE_OPTIONS).toBe("--max-old-space-size=8192");
  expect("NODE_OPTIONS" in cleanEnv({ NODE_OPTIONS: "--use-openssl-ca" })).toBe(false);
  expect("NODE_OPTIONS" in cleanEnv({ A: "1" })).toBe(false);
  const show = (opts: string): string => sh(process.execPath, ["-e", "process.stdout.write(String(process.env.NODE_OPTIONS))"], { env: { ...process.env, NODE_OPTIONS: opts } }).stdout;
  expect(show("--use-openssl-ca --max-old-space-size=4096")).toBe("--max-old-space-size=4096");
  expect(show("--use-openssl-ca")).toBe("undefined");
});

test("E2E-132: a guard whose title is no longer in its spec file is dropped when guards are read, and the file is not rewritten", () => {
  const f = makeRepo();
  write(f.dir, "e2e/demo.spec.ts", 'test("E2E-01: first", () => {});\ntest("E2E-02 [guard]: old name [passes]", () => {});\ntest(`E2E-03 [guard]: outline (${"x"}) [passes]`, () => {});\n');
  const red = factory(f, ["red", "demo", "1"]);
  expect(red.status, red.text).toBe(0);
  const file = path.join(f.dir, ".run-logs/demo/briefs/guards-1.md");
  const before = fs.readFileSync(file, "utf8");
  expect(before).toContain("E2E-02 [guard]: old name [passes]");
  // A later attempt renames the guard; the outline's template-literal title is still declared.
  write(f.dir, "e2e/demo.spec.ts", 'test("E2E-01: first", () => {});\ntest("E2E-02 [guard]: new name [passes]", () => {});\ntest(`E2E-03 [guard]: outline (${label}) [passes]`, () => {});\n');
  const cwd = process.cwd();
  const printed: string[] = [];
  const write0 = process.stderr.write.bind(process.stderr);
  const write1 = process.stdout.write.bind(process.stdout);
  process.chdir(f.dir);
  try {
    process.stderr.write = ((s: string) => (printed.push(String(s)), true)) as typeof process.stderr.write;
    process.stdout.write = ((s: string) => (printed.push(String(s)), true)) as typeof process.stdout.write;
    const titles = readAllGuards("demo").map((g) => g.title);
    expect(titles).toEqual(["E2E-03 [guard]: outline (alpha) [passes]"]);
  } finally {
    process.stderr.write = write0;
    process.stdout.write = write1;
    process.chdir(cwd);
  }
  expect(printed.join("")).toContain("dropped stale guard");
  expect(printed.join("")).toContain("old name");
  expect(fs.readFileSync(file, "utf8")).toBe(before);
});

test("E2E-133: `[regression]` is accepted by red in a fix Step, recorded as such, and refused in an ordinary Step", () => {
  const tests = 'test("E2E-01: first", () => {});\ntest("E2E-02 [regression]: already built [passes]", () => {});\n';
  const fix = makeRepo();
  write(fix.dir, "docs/features/demo/spec.md", FIX_SPEC);
  write(fix.dir, "e2e/demo.spec.ts", tests);
  const ok = factory(fix, ["red", "demo", "1"]);
  expect(ok.status, ok.text).toBe(0);
  expect(ok.machine).toMatch(/^FACTORY: red OK/);
  expect(ok.text).toContain("guard (already true): ");
  const recorded = fs.readFileSync(path.join(fix.dir, ".run-logs/demo/briefs/guards-1.md"), "utf8");
  expect(recorded).toContain('"title":"E2E-02 [regression]: already built [passes]"');
  expect(recorded).toContain('"kind":"regression"');
  // A completion fix Step is a fix Step too; every new test a `[regression]` one is OK (nothing new proves a change).
  write(fix.dir, "docs/features/demo/spec.md", SPEC.replace("### Step 1 — Add the thing", "### Step 1 — completion fix: Add the thing"));
  write(fix.dir, "e2e/demo.spec.ts", 'test("E2E-01 [regression]: a [passes]", () => {});\ntest("E2E-02 [guard]: b [passes]", () => {});\n');
  const only = factory(fix, ["red", "demo", "1"]);
  expect(only.status, only.text).toBe(0);
  expect(only.text).toContain("every new test is a guard; nothing proves the change");

  const plain = makeRepo();
  write(plain.dir, "e2e/demo.spec.ts", tests);
  const bad = factory(plain, ["red", "demo", "1"]);
  expect(bad.status).toBe(1);
  expect(bad.machine).toMatch(/^FACTORY: red FAIL regression-tag-misused .*E2E-02 \[regression\]: already built/);
  // Even a [regression] test that fails is refused outside a fix Step.
  write(plain.dir, "e2e/demo.spec.ts", 'test("E2E-01: first", () => {});\ntest("E2E-02 [regression]: fails", () => {});\n');
  expect(factory(plain, ["red", "demo", "1"]).machine).toMatch(/^FACTORY: red FAIL regression-tag-misused/);
});

test("E2E-134: a fix Step whose new tests all pass at red still fails when one of them is not tagged", () => {
  const f = makeRepo();
  write(f.dir, "docs/features/demo/spec.md", FIX_SPEC);
  write(f.dir, "e2e/demo.spec.ts", 'test("E2E-01 [regression]: a [passes]", () => {});\ntest("E2E-02: untagged [passes]", () => {});\n');
  const bad = factory(f, ["red", "demo", "1"]);
  expect(bad.status).toBe(1);
  expect(bad.machine).toMatch(/^FACTORY: red FAIL tests-pass-before-code .*E2E-02: untagged \[passes\]/);
  expect(bad.machine).not.toContain("E2E-01");
});
