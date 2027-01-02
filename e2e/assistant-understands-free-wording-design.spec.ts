import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";

const REPO = process.cwd();
const L = "src/lib/admin/";
const S = "src/lib/server/";
const A = "src/app/components/admin/";
const DESIGN = "docs/requirements/assistant-understands-free-wording-design.md";

const TARGET = L + "assistantTarget.ts";
const WORKED = L + "assistantWorkedOut.ts";
const QUESTIONS = L + "assistantTaskQuestions.ts";

const exists = (f: string): boolean => fs.existsSync(path.join(REPO, f));
const read = (f: string): string => fs.readFileSync(path.join(REPO, f), "utf8");
const walk = (dir: string): string[] => {
  const abs = path.join(REPO, dir);
  if (!fs.existsSync(abs)) return [];
  const out: string[] = [];
  for (const e of fs.readdirSync(abs, { withFileTypes: true })) {
    const rel = dir + "/" + e.name;
    if (e.isDirectory()) out.push(...walk(rel));
    else out.push(rel);
  }
  return out;
};
const SRC = walk("src");
const SRC_CODE = SRC.filter((f) => /\.(ts|tsx|js|jsx)$/.test(f));

const holders = (re: RegExp, files: string[] = SRC_CODE): string[] => files.filter((f) => re.test(read(f))).sort();
const only = (found: string[], ok: string[], label: string): void => {
  expect(
    found.filter((f) => !ok.includes(f)),
    label,
  ).toEqual([]);
};

/** Every module path a file imports or re-exports from: static, side-effect and dynamic. */
const specifiers = (text: string): string[] =>
  [...text.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*)["']([^"']+)["']/g)].map((m) => m[1]);
const moduleName = (spec: string): string => (spec.split("/").pop() ?? "").replace(/\.(ts|tsx|js)$/, "");

/** The names a file imports or re-exports in braces (type-only statements included). */
const importedNames = (text: string): string[] =>
  [...text.matchAll(/\bimport\s+(?:type\s+)?(?:[\w$]+\s*,\s*)?\{([^}]*)\}\s*from\b/g)].flatMap((m) =>
    m[1]
      .split(",")
      .map((s) => s.trim().replace(/^type\s+/, "").split(/\s+as\s+/)[0])
      .filter(Boolean),
  );

/** The names a file exports: declarations and `export { … }` lists. */
const exportedNames = (text: string): string[] => {
  const declared = [...text.matchAll(/^\s*export\s+(?:declare\s+)?(?:async\s+)?(?:function\*?|const|let|var|class)\s+([\w$]+)/gm)].map((m) => m[1]);
  const listedNames = [...text.matchAll(/^\s*export\s*\{([^}]*)\}/gm)].flatMap((m) =>
    m[1]
      .split(",")
      .map((s) => s.trim().split(/\s+as\s+/).pop() ?? "")
      .filter(Boolean),
  );
  return [...declared, ...listedNames];
};

/** Files listed under `Adds:` of the design's Slices section. */
const added = (): string[] => {
  const slices = read(DESIGN).split(/^## Slices\s*$/m)[1]?.split(/^## /m)[0] ?? "";
  const out: string[] = [];
  let on = false;
  for (const line of slices.split("\n")) {
    const head = /^(Adds|Changes|Uses):/.exec(line);
    if (head) on = head[1] === "Adds";
    else if (/^### /.test(line)) on = false;
    else if (on) {
      const m = /^- `([^`]+)`/.exec(line);
      if (m) out.push(m[1]);
    }
  }
  return out;
};

test("DESIGN-B1: the new admin modules are client-safe, with no server, react, client-store, fetch, env or console use", () => {
  const files = [
    "assistantNumbers",
    "assistantDay",
    "assistantWordFit",
    "assistantWorkedOut",
    "assistantTarget",
    "assistantDraft",
    "assistantApproved",
    "assistantMove",
    "assistantTaskQuestions",
  ]
    .map((n) => L + n + ".ts")
    .filter(exists);
  for (const f of files) {
    const t = read(f);
    const bad = specifiers(t).filter(
      (s) => s === "server-only" || s === "react" || s.startsWith("react/") || s.startsWith("@/lib/server/") || /(^|\/)server\//.test(s) || moduleName(s).endsWith("Client"),
    );
    expect(bad, f).toEqual([]);
    for (const text of ["fetch(", "process.env", "console."]) expect(t.includes(text), f + " " + text).toBe(false);
  }
});

test("DESIGN-B2: each shared name is exported by at most one file under src, the home the design gives it", () => {
  const homes: Record<string, string> = {
    readNumber: L + "assistantNumbers.ts",
    dayOfWords: L + "assistantDay.ts",
    monthOfWords: L + "assistantMonth.ts",
    wordFit: L + "assistantWordFit.ts",
    backsName: L + "assistantWordFit.ts",
    readFacts: WORKED,
    FACT_READERS: WORKED,
    isReplyMarks: WORKED,
    factQuestion: L + "assistantQuestion.ts",
    locateTarget: TARGET,
    findTarget: L + "assistantReader.ts",
    checkDraftedText: L + "assistantDraft.ts",
    packTurn: L + "assistantThread.ts",
    unpackTurn: L + "assistantThread.ts",
    APPROVED_TARGET: L + "assistantApproved.ts",
    buildMove: L + "assistantMove.ts",
    approveTaskMove: L + "assistantMoveApprove.ts",
    TASK_QUESTIONS: QUESTIONS,
    ANSWER_TEXT_LIMIT: L + "assistantText.ts",
  };
  const exports = SRC_CODE.map((f) => ({ f, names: exportedNames(read(f)) }));
  for (const [name, home] of Object.entries(homes)) {
    only(
      exports.filter((e) => e.names.includes(name)).map((e) => e.f),
      [home],
      name + " exporters",
    );
  }
});

test("DESIGN-B3: the text 'Worked out from' appears only in assistantWorkedOut.ts", () => {
  only(holders(/Worked out from/, SRC), [WORKED], "'Worked out from' holders");
});

test("DESIGN-B4: once assistantTarget.ts exists, the old typed-in checks are named only in assistantText.ts and assistantWorkedOut.ts", () => {
  if (!exists(TARGET)) return;
  only(holders(/\b(typedChecks|typedInLenient|typedExactly|numberTokens|CURRENT_WORDS|FieldRole)\b/), [L + "assistantText.ts", WORKED], "typed-in check names");
});

test("DESIGN-B5: once the experience drafting spec exists, findTarget stays in the reader and the locator, and the find options are gone", () => {
  if (!exists("e2e/assistant-drafts-experience-from-points.spec.ts")) return;
  only(holders(/\bfindTarget\b/), [L + "assistantReader.ts", TARGET], "findTarget holders");
  expect(holders(/containsOnly|blankFindsNothing/)).toEqual([]);
});

test("DESIGN-B6: answer.ts imports no approved, target, task-state, move, question, money-data or board module", () => {
  const banned = ["assistantApproved", "assistantTarget", "assistantTaskState", "assistantMove", "assistantTaskQuestions", "assistantMoneyData", "assistantBoard"];
  const imports = specifiers(read(S + "answer.ts"));
  expect(imports.length).toBeGreaterThan(0);
  expect(imports.filter((s) => banned.includes(moduleName(s)))).toEqual([]);
});

test("DESIGN-B7: among the assistant files only assistantMoveApprove.ts moves a task", () => {
  const files = SRC.filter((f) => /^[Aa]ssistant/.test(path.basename(f)));
  expect(files.length).toBeGreaterThan(0);
  only(holders(/moveStore|taskMoveClient|\/api\/admin\/tasks\/move\//, files), [L + "assistantMoveApprove.ts"], "task move users");
});

test("DESIGN-B8: the task questions take their counts from taskOverview and taskDue by relative path", () => {
  if (!exists(QUESTIONS)) return;
  const t = read(QUESTIONS);
  for (const [name, from] of [
    ["summariseMyTasks", "./taskOverview"],
    ["dueState", "./taskDue"],
  ]) {
    expect(t, name).toMatch(new RegExp("import\\s*\\{[^}]*\\b" + name + "\\b[^}]*\\}\\s*from\\s*[\"']" + from.replace(/[./]/g, "\\$&") + "[\"']"));
    expect(importedNames(t), name).toContain(name);
  }
  expect(t).not.toContain("shiftDay");
  expect(t).not.toContain("weekEnd");
});

test("DESIGN-B9: the assistant folder holds only route.ts and no migration is named for this goal", () => {
  expect(fs.readdirSync(path.join(REPO, "src/app/api/admin/assistant"))).toEqual(["route.ts"]);
  const migrations = fs.readdirSync(path.join(REPO, "supabase/migrations"));
  expect(migrations.length).toBeGreaterThan(0);
  expect(migrations.filter((n) => /assistant|wording|draft/.test(n))).toEqual([]);
});

test("DESIGN-B10: no component other than AssistantCardParts.tsx imports workedText", () => {
  const files = SRC_CODE.filter((f) => f.startsWith("src/app/components/") && path.basename(f) !== "AssistantCardParts.tsx");
  expect(files.length).toBeGreaterThan(0);
  expect(files).not.toContain(A + "AssistantCardParts.tsx");
  expect(files.filter((f) => importedNames(read(f)).includes("workedText"))).toEqual([]);
});

test("DESIGN-B11: no file under src that the design adds mentions spending, repayment or subscriptionTag", () => {
  const listedFiles = added().filter((f) => f.startsWith("src/"));
  expect(listedFiles).toContain(TARGET);
  const bad = listedFiles.filter(exists).filter((f) => /spending|repayment|subscriptionTag/i.test(read(f)));
  expect(bad).toEqual([]);
});

test("DESIGN-B12: assistantBoard.ts never calls a .get( read", () => {
  expect(read(S + "assistantBoard.ts")).not.toContain(".get(");
});

test("DESIGN-B13: once assistantTarget.ts exists, only assistantDraft.ts checks links and the old prose checks are gone", () => {
  if (!exists(TARGET)) return;
  const files = SRC.filter((f) => path.basename(f).startsWith("assistant"));
  only(holders(/https\?:/, files), [L + "assistantDraft.ts"], "link pattern holders");
  expect(holders(/\b(proseSafe|proseTyped|figuresTyped|newTextTyped)\b/)).toEqual([]);
});
