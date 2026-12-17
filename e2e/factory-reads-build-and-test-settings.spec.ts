import fs from "node:fs";
import path from "node:path";
import { test, expect } from "@playwright/test";
import { ROOT, REPO_SETTINGS, IMPLEMENT, events, TESTS_RED, makeRepo, factory, git, write, calls, plan, stepOneChange, writeFactoryConfig, type Fixture } from "./support/factory-fixtures";

// Slice 1 of factory-reads-build-and-test-settings: the settings file, its load on every command and the owner-only rule.
// Node only, no browser: every test builds a throwaway repository with the stub claude / npx (e2e/support/factory-fixtures.ts).

const FILE = "factory.config.json";
const LITERAL = {
  commands: { build: "npm run build", featureTest: "npx playwright test e2e/{slug}.spec.ts", singleTest: "npx playwright test" },
  testDir: "e2e",
  testFileTemplate: "{slug}.spec.ts",
  protectedBranches: ["develop", "main", "master"],
  prBase: "develop",
  docFiles: ["CLAUDE.md", "Reference.md", ".claude/repo-profile.md"],
};
const THREE: Array<[string, string[]]> = [
  ["log", ["log", "demo"]],
  ["gate", ["gate", "demo", "1"]],
  ["complete", ["complete", "demo", "--verify"]],
];

function commitFile(f: Fixture, text: string | null): void {
  if (text === null) {
    fs.rmSync(path.join(f.dir, FILE), { force: true });
    git(f.dir, "rm", "-q", "-f", "--ignore-unmatch", FILE);
  } else {
    write(f.dir, FILE, text);
    git(f.dir, "add", FILE);
  }
  git(f.dir, "commit", "-q", "--allow-empty", "-m", "settings file for the test");
}
function withSettings(mutate: (s: Record<string, any>) => void): string {
  const s = JSON.parse(JSON.stringify(LITERAL)) as Record<string, any>;
  mutate(s);
  return JSON.stringify(s, null, 2) + "\n";
}
function expectNoWork(f: Fixture): void {
  expect(calls(f)).toEqual([]);
  expect(fs.existsSync(path.join(f.dir, ".next"))).toBe(false);
  expect(fs.existsSync(path.join(f.stubDir, "build.jsonl"))).toBe(false);
  expect(fs.existsSync(path.join(f.stubDir, "verify.jsonl"))).toBe(false);
}

test("E2E-01: the repository's own factory.config.json holds the repo values, eight keys", () => {
  const parsed = JSON.parse(fs.readFileSync(path.join(ROOT, FILE), "utf8"));
  expect(parsed).toEqual(LITERAL);
  expect(parsed).toEqual(REPO_SETTINGS);
  expect(Object.keys(parsed.commands).length + Object.keys(parsed).length - 1).toBe(8);
});

test("E2E-02: factory config prints each setting, a list one item per line", () => {
  const f = makeRepo();
  const want: Array<[string, string]> = [
    ["commands.build", "npm run build"],
    ["commands.featureTest", "npx playwright test e2e/{slug}.spec.ts"],
    ["commands.singleTest", "npx playwright test"],
    ["testDir", "e2e"],
    ["testFileTemplate", "{slug}.spec.ts"],
    ["protectedBranches", "develop\nmain\nmaster"],
  ];
  for (const [key, out] of want) {
    const r = factory(f, ["config", key]);
    expect(r.status, `${key}: ${r.text}`).toBe(0);
    const lines = r.text.split("\n").filter((l) => l !== "" && !l.startsWith("FACTORY: "));
    expect(lines.join("\n"), key).toBe(out);
  }
});

test("E2E-10: a missing settings file ends log, gate and complete with exit 2 and no work", () => {
  for (const [cmd, args] of THREE) {
    const f = makeRepo();
    commitFile(f, null);
    const r = factory(f, args);
    expect(r.status, `${cmd}: ${r.text}`).toBe(2);
    expect(r.text).toContain("factory.config.json is missing");
    expect(r.text).toContain("settings-missing factory.config.json");
    expect(r.machine).toBe(`FACTORY: ${cmd} REFUSED settings-missing factory.config.json`);
    expect(r.text.split("\n").some((l) => /\bOK\b/.test(l))).toBe(false);
    expectNoWork(f);
  }
});

test("E2E-11: an unreadable settings file (not JSON, or not an object) ends the same three commands with exit 2", () => {
  for (const text of ["{ not json", "[]"]) {
    for (const [cmd, args] of THREE) {
      const f = makeRepo();
      commitFile(f, text);
      const r = factory(f, args);
      expect(r.status, `${text} ${cmd}: ${r.text}`).toBe(2);
      expect(r.text).toContain("factory.config.json is not readable as settings");
      expect(r.machine).toBe(`FACTORY: ${cmd} REFUSED settings-unreadable factory.config.json`);
      expectNoWork(f);
    }
  }
});

test("E2E-12: a wrong value is refused with its key and problem, and no build runs", () => {
  const cases: Array<[string, (s: Record<string, any>) => void, string, string]> = [
    ["commands.build", (s) => (s.commands.build = ""), "commands.build", "must not be empty"],
    ["commands.featureTest", (s) => (s.commands.featureTest = "npx playwright test e2e/demo.spec.ts"), "commands.featureTest", "must contain {slug}"],
    ["commands.singleTest", (s) => (s.commands.singleTest = ""), "commands.singleTest", "must not be empty"],
    ["testDir /e2e", (s) => (s.testDir = "/e2e"), "testDir", "must be a relative folder name"],
    ["testDir ../e2e", (s) => (s.testDir = "../e2e"), "testDir", "must be a relative folder name"],
    ["testDir e2e/", (s) => (s.testDir = "e2e/"), "testDir", "must be a relative folder name"],
    ["testDir e\\x", (s) => (s.testDir = "e\\x"), "testDir", "must be a relative folder name"],
    ["testDir a/../b", (s) => (s.testDir = "a/../b"), "testDir", "must be a relative folder name"],
    ["template demo.spec.ts", (s) => (s.testFileTemplate = "demo.spec.ts"), "testFileTemplate", "must contain {slug} and no /"],
    ["template a/{slug}.spec.ts", (s) => (s.testFileTemplate = "a/{slug}.spec.ts"), "testFileTemplate", "must contain {slug} and no /"],
  ];
  for (const [label, mutate, key, problem] of cases) {
    const f = makeRepo();
    commitFile(f, withSettings(mutate));
    const r = factory(f, ["complete", "demo", "--verify"]);
    expect(r.status, `${label}: ${r.text}`).toBe(2);
    expect(r.text).toContain(`factory.config.json: ${key} ${problem}`);
    expect(r.machine, label).toBe(`FACTORY: complete REFUSED settings-bad-value factory.config.json ${key}: ${problem}`);
    expectNoWork(f);
  }
});

test("E2E-13: a worker dispatch is refused the settings file with --disallowedTools", () => {
  const f = makeRepo();
  const r = factory(f, ["dispatch", "implement", "demo", "1"], plan({ station: "implement" }));
  expect(r.status, r.text).toBe(0);
  const args = calls(f)[0];
  const i = args.indexOf("--disallowedTools");
  expect(i, JSON.stringify(args)).toBeGreaterThanOrEqual(0);
  expect(args[i + 1]).toBe("Edit(factory.config.json),Write(factory.config.json)");
});

test("E2E-14: a worker's change to the settings file fails the gate and is refused by the commit", () => {
  const f = makeRepo();
  const before = git(f.dir, "show", `HEAD:${FILE}`);
  const changed = withSettings((s) => (s.testDir = "other"));
  const d = factory(f, ["dispatch", "implement", "demo", "1"], plan({ station: "implement", write: { [FILE]: changed } }));
  expect(d.status, d.text).toBe(0);
  stepOneChange(f);
  const gate = factory(f, ["gate", "demo", "1"]);
  expect(gate.text.split("\n").some((l) => /FAIL/.test(l) && l.includes(FILE)), gate.text).toBe(true);
  const commit = factory(f, ["commit", "demo", "1"]);
  expect(commit.machine, commit.text).toContain("REFUSED settings-file-is-the-owners");
  expect(commit.status).not.toBe(0);
  expect(git(f.dir, "show", `HEAD:${FILE}`)).toBe(before);
});

test("E2E-15: while HEAD lacks the file (the Step that creates it) nothing blocks it", () => {
  const f = makeRepo();
  const text = fs.readFileSync(path.join(f.dir, FILE), "utf8");
  commitFile(f, null);
  write(f.dir, FILE, text);
  const cfg = factory(f, ["config", "testDir"]);
  expect(cfg.status, cfg.text).toBe(0);
  expect(cfg.text.split("\n").filter((l) => l !== "" && !l.startsWith("FACTORY: ") && !l.startsWith("(") && !l.includes("Warning")).join("\n")).toBe("e2e");
  const d =factory(f, ["dispatch", "implement", "demo", "1"], plan({ station: "implement" }));
  expect(d.status, d.text).toBe(0);
  expect(calls(f)[0]).not.toContain("--disallowedTools");
  stepOneChange(f);
  const gate = factory(f, ["gate", "demo", "1"]);
  expect(gate.text.split("\n").some((l) => /FAIL/.test(l) && l.includes(FILE)), gate.text).toBe(false);
});

test("E2E-16 [guard]: the settings file holds no secret and the dependencies are all approved", () => {
  const raw = fs.readFileSync(path.join(ROOT, FILE), "utf8");
  const parsed = JSON.parse(raw);
  const strings: string[] = [];
  const walk = (v: unknown): void => {
    if (typeof v === "string") strings.push(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  walk(parsed);
  expect(strings.length).toBeGreaterThan(0);
  for (const s of strings) expect(/[A-Za-z0-9_-]{24,}/.test(s), s).toBe(false);
  const shapes: RegExp[] = [
    new RegExp("sk" + "-ant-"),
    new RegExp("-----" + "BEGIN [A-Z ]*PRIVATE KEY"),
    /AKIA[0-9A-Z]{16}/,
    new RegExp("GOCSP" + "X-"),
    /eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\./,
  ];
  for (const p of shapes) expect(p.test(raw), String(p)).toBe(false);
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  const approved = JSON.parse(fs.readFileSync(path.join(ROOT, "docs/approved-dependencies.json"), "utf8"));
  for (const g of ["dependencies", "devDependencies"]) {
    const listed = Object.keys(approved[g] ?? {});
    for (const name of Object.keys(pkg[g] ?? {})) expect(listed, `${g}: ${name}`).toContain(name);
  }
});

// Step 2: the build and feature-test commands of `factory complete --verify` come from the settings.
function committedRepo(overrides: Record<string, unknown> = {}): Fixture {
  const f = makeRepo();
  expect(factory(f, ["step", "demo", "1", "--no-push"], plan(TESTS_RED, IMPLEMENT)).status).toBe(0);
  const two = factory(f, ["step", "demo", "2", "--no-push"], plan({ station: "tests", write: { "e2e/demo2.spec.ts": 'test("second step test", () => {});\n' } }, { station: "implement", write: { "src/b.ts": "export const b = 2;\n" } }));
  expect(two.status, two.text).toBe(0);
  writeFactoryConfig(f.dir, overrides);
  git(f.dir, "add", FILE);
  git(f.dir, "commit", "-q", "--allow-empty", "-m", "settings for the test");
  return f;
}
function recordedVerify(f: Fixture): string[] {
  const file = path.join(f.stubDir, "verify.jsonl");
  const lines = fs.existsSync(file) ? fs.readFileSync(file, "utf8").split("\n").filter(Boolean) : [];
  return lines.map((l) => (JSON.parse(l) as string[]).slice(-1)[0]);
}

test("E2E-03 [guard]: complete --verify runs the build and the feature spec exactly as before", () => {
  const f = committedRepo();
  const r = factory(f, ["complete", "demo", "--verify", "--no-push"]);
  expect(r.status, r.text).toBe(0);
  expect(recordedVerify(f)[0]).toBe("npm run build && npx playwright test e2e/demo.spec.ts");
});

test("E2E-04: a changed build command is the one complete --verify runs", () => {
  const f = committedRepo({ commands: { ...REPO_SETTINGS.commands, build: "node tools/alt-build.js" } });
  const r = factory(f, ["complete", "demo", "--verify", "--no-push"]);
  expect(r.status, r.text).toBe(0);
  const cmds = recordedVerify(f);
  expect(cmds.length).toBeGreaterThan(0);
  expect(cmds[0].startsWith("node tools/alt-build.js && "), cmds[0]).toBe(true);
  for (const c of cmds) expect(c).not.toContain("npm run build");
});

test("E2E-05: a changed feature-test command is the one complete --verify runs", () => {
  const f = committedRepo({ commands: { ...REPO_SETTINGS.commands, featureTest: "node tools/other-test.js {slug}" } });
  const r = factory(f, ["complete", "demo", "--verify", "--no-push"]);
  expect(r.status, r.text).toBe(0);
  const cmds = recordedVerify(f);
  expect(cmds[0]).toBe("npm run build && node tools/other-test.js demo");
  for (const c of cmds) expect(c).not.toContain("npx playwright test");
});

// Step 3: the test folder and the test file names come from the settings.
const TESTS_SETTINGS = { testDir: "tests", testFileTemplate: "{slug}.test.ts" };
function allowedOf(f: Fixture, i: number): string[] {
  const args = calls(f)[i];
  return args[args.indexOf("--allowedTools") + 1].split(",");
}
function stubAgent(f: Fixture, name: string, model: string): void {
  write(f.dir, `.claude/agents/${name}.md`, `---\nname: ${name}\ndescription: stub\nmodel: ${model}\n---\n\nbody\n`);
}

test("E2E-06: a changed test folder and file name reach the allowed tools of tests, design-tests and accept-write", () => {
  const f = makeRepo();
  writeFactoryConfig(f.dir, TESTS_SETTINGS);
  const goal = "demo";
  stubAgent(f, "pipeline-designer", "opus");
  stubAgent(f, "design-reviewer", "sonnet");
  stubAgent(f, "pipeline-acceptance-author", "sonnet");
  write(f.dir, `docs/requirements/${goal}-intent.md`, "# Intent: demo goal\n\nStatus: ready\n\nThe owner wants a demo goal.\n");
  write(f.dir, `docs/requirements/${goal}.md`, "# Demo goal\n\n## Run order\n\n| # | Slug | Why here | Status |\n| --- | --- | --- | --- |\n| 1 | `demo` | First | written |\n");
  write(f.dir, "docs/factory/extension-points.md", "# Extension points\n\n| Point | Where | How a feature extends it | Recorded by |\n| --- | --- | --- | --- |\n");
  git(f.dir, "add", "factory.config.json", ".claude", "docs");
  git(f.dir, "commit", "-q", "-m", "tests settings");

  const t = factory(f, ["dispatch", "tests", "demo", "1"], plan({ station: "tests" }));
  expect(t.status, t.text).toBe(0);
  const d = factory(f, ["dispatch", "design-tests", goal], plan({ station: "design-tests" }));
  expect(d.status, d.text).toBe(0);
  const a = factory(f, ["dispatch", "accept-write", goal], plan({ station: "accept-write" }));
  expect(a.status, a.text).toBe(0);

  const tests = allowedOf(f, 0);
  expect(tests).toContain("Edit(tests/**)");
  expect(tests).toContain("Write(tests/**)");
  expect(tests.some((x) => x.includes("e2e/"))).toBe(false);
  const design = allowedOf(f, 1);
  expect(design).toContain("Edit(tests/demo-design.test.ts)");
  expect(design.some((x) => x.includes("e2e/"))).toBe(false);
  const accept = allowedOf(f, 2);
  expect(accept).toContain("Edit(tests/demo-acceptance.test.ts)");
  expect(accept.some((x) => x.includes("e2e/"))).toBe(false);
});

test("E2E-07: a Step whose Files add a file in the changed test folder gets a tests station and a red check; one that lists only e2e/ does not", () => {
  const f = makeRepo();
  const spec = fs
    .readFileSync(path.join(f.dir, "docs/features/demo/spec.md"), "utf8")
    .replace("add `e2e/demo.spec.ts`", "add `tests/demo.test.ts`")
    .replace("add `e2e/demo2.spec.ts`", "add `e2e/old.spec.ts`");
  write(f.dir, "docs/features/demo/spec.md", spec);
  writeFactoryConfig(f.dir, TESTS_SETTINGS);
  git(f.dir, "add", "factory.config.json", "docs");
  git(f.dir, "commit", "-q", "-m", "tests settings and spec");

  const one = factory(f, ["step", "demo", "1", "--no-push"], plan({ station: "tests", write: { "tests/demo.test.ts": TESTS_RED.write["e2e/demo.spec.ts"] } }, IMPLEMENT));
  expect(events(f).map((e) => `${e.type}:${e.station ?? ""}`), one.text).toContain("dispatch:tests");
  expect(events(f).some((e) => e.type === "red")).toBe(true);

  const before = events(f).length;
  factory(f, ["step", "demo", "2", "--no-push"], plan({ station: "implement", write: { "src/b.ts": "export const b = 2;\n" } }));
  const second = events(f).slice(before);
  expect(second.some((e) => e.type === "dispatch" && e.station === "tests")).toBe(false);
});
