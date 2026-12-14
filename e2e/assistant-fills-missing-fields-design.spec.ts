import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";

const REPO = process.cwd();
const A = "src/app/components/admin/";
const L = "src/lib/admin/";
const S = "src/lib/server/";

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
const SRC_CODE = SRC.filter((f) => /\.(ts|tsx|css|js|jsx)$/.test(f));
const holders = (re: RegExp, files = SRC_CODE): string[] => files.filter((f) => re.test(read(f))).sort();
const allowed = (found: string[], ok: string[]): void => {
  expect(found.filter((f) => !ok.includes(f))).toEqual([]);
};

const THREAD = L + "assistantThread.ts";
const QUESTION = L + "assistantQuestion.ts";
const SUGGEST = L + "assistantSuggest.ts";
const SUMMARY = S + "assistantTaskSummary.ts";

test("DESIGN-B1: api.anthropic.com and ANTHROPIC_API_KEY appear only in answer.ts, which imports no store, board, database or profile module", () => {
  expect(holders(/api\.anthropic\.com|ANTHROPIC_API_KEY/)).toEqual([S + "answer.ts"]);
  const imports = read(S + "answer.ts")
    .split("\n")
    .filter((l) => /^\s*import\b|\bfrom\s+["']/.test(l));
  for (const l of imports) {
    expect(/Store|assistantBoard|database|noteDatabase|\/profile/.test(l), l).toBe(false);
  }
});

test("DESIGN-B2: assistantTaskSummary.ts holds the limit, imports four task stores only and touches no other task data", () => {
  if (!exists(SUMMARY)) return;
  const t = read(SUMMARY);
  expect(t).toContain("TASK_SUMMARY_LIMIT = 30");
  const serverImports = [...t.matchAll(/from\s+["']@\/lib\/server\/([^"']+)["']/g)].map((m) => m[1]).sort();
  expect(serverImports).toEqual(["taskColumnStore", "taskSprintStore", "taskStore", "taskTagStore"]);
  for (const bad of ["description", "checklist", "Checklist", "taskNote", "taskTime", "taskLink", "taskRepeat"]) {
    expect(t.includes(bad), bad).toBe(false);
  }
});

test("DESIGN-B3: the assistant route is the only file of its folder, owner-checked first, dynamic and env-free", () => {
  expect(fs.readdirSync(path.join(REPO, "src/app/api/admin/assistant"))).toEqual(["route.ts"]);
  const t = read("src/app/api/admin/assistant/route.ts");
  const guard = t.indexOf("ownerRefusal(getPanelState)");
  expect(guard).toBeGreaterThanOrEqual(0);
  const post = t.indexOf("export async function POST");
  expect(post).toBeGreaterThan(guard);
  const m = /export async function POST[^{]*\{\s*/.exec(t);
  expect(m).not.toBeNull();
  expect(t.slice(m!.index + m![0].length).startsWith("const refused = await refusal();")).toBe(true);
  expect(t).toContain('export const dynamic = "force-dynamic"');
  expect(t).not.toContain("process.env");
  const serverImports = [...t.matchAll(/from\s+["']@\/lib\/server\/([^"']+)["']/g)].map((x) => x[1]).sort();
  expect(serverImports).toEqual(["adminRoute", "assistantStore"]);
});

test("DESIGN-B4: the assistant files use no console, localStorage, sessionStorage, indexedDB or document.cookie", () => {
  const files = [
    A + "AssistantChat.tsx",
    A + "AssistantCardParts.tsx",
    L + "assistantClient.ts",
    S + "assistantStore.ts",
    S + "answer.ts",
    "src/app/api/admin/assistant/route.ts",
    THREAD,
    QUESTION,
    SUGGEST,
    SUMMARY,
  ].filter(exists);
  for (const f of files) {
    const t = read(f);
    for (const bad of ["console.", "localStorage", "sessionStorage", "indexedDB", "document.cookie"]) {
      expect(t.includes(bad), f + " has " + bad).toBe(false);
    }
  }
});

test("DESIGN-B5: the assistant store, board and summary only read", () => {
  const files = [S + "assistantStore.ts", S + "assistantBoard.ts", SUMMARY].filter(exists);
  for (const f of files) {
    const t = read(f).toLowerCase();
    for (const bad of [".add(", ".update(", ".remove(", ".save(", ".move(", "revalidatetag", "insert into", "delete from"]) {
      expect(t.includes(bad), f + " has " + bad).toBe(false);
    }
  }
});

test("DESIGN-B6: the shared helpers are declared only in their one home", () => {
  const homes: [string, string[]][] = [
    [THREAD, ["ASSISTANT_TURN_LIMIT", "TURN_MAX_BYTES", "turnFits", "TURN_HEADER", "readAssistantRequest", "ownerWords", "encodeTurn", "decodeTurn"]],
    [QUESTION, ["QUESTION_REASONS", "pickFrom", "resolvePick", "missingQuestion", "askFamily"]],
    [SUGGEST, ["SUGGEST_FIELDS", "suggestedKeys", "missingFacts", "isSuggestedKeys"]],
    [SUMMARY, ["readTaskSummary", "TASK_SUMMARY_LIMIT"]],
  ];
  for (const [home, names] of homes) {
    for (const name of names) {
      const re = new RegExp("export\\s+(?:const|function|async\\s+function)\\s+" + name + "\\b");
      const found = SRC_CODE.filter((f) => re.test(read(f)));
      expect(found.filter((f) => f !== home), name).toEqual([]);
    }
  }
});

test("DESIGN-B7: x-assistant-turn lives only in assistantThread.ts and the assistant address only in assistantClient.ts", () => {
  allowed(holders(/x-assistant-turn/i), [THREAD]);
  allowed(holders(/\/api\/admin\/assistant\//), [L + "assistantClient.ts"]);
});

test("DESIGN-B8: the word Suggested appears in components only in the card parts and the panel stylesheet", () => {
  const files = walk("src/app/components").filter((f) => /\.(ts|tsx|css)$/.test(f));
  allowed(holders(/Suggested/, files), [A + "AssistantCardParts.tsx", A + "panel.module.css"]);
});

test("DESIGN-B9: the thread, question and suggest modules are client-safe", () => {
  for (const f of [THREAD, QUESTION, SUGGEST].filter(exists)) {
    const t = read(f);
    expect(/["']server-only["']/.test(t), f + " server-only").toBe(false);
    expect(/from\s+["']react["']/.test(t), f + " react").toBe(false);
    expect(/from\s+["']@\/lib\/server\//.test(t), f + " server import").toBe(false);
    expect(t.includes("fetch("), f + " fetch").toBe(false);
    expect(t.includes("process.env"), f + " env").toBe(false);
  }
});

test("DESIGN-B10: fact keys are never judgement or worded in the suggestion table", () => {
  if (!exists(SUGGEST)) return;
  const text = read(SUGGEST);
  const keys = ["link", "badge", "github", "demo", "email", "resumeLink", "socialLinks", "social", "price", "currency", "day", "month", "start", "end", "current", "company", "course"];
  for (const line of text.split("\n")) {
    const m = /^\s*(\w+)\s*:/.exec(line);
    if (m && keys.includes(m[1])) {
      expect(/"judgement"|"worded"/.test(line), line).toBe(false);
    }
  }
  const start = text.indexOf("certifications: {");
  if (start >= 0) {
    const end = text.indexOf("}", start);
    expect(/"judgement"|"worded"/.test(text.slice(start, end))).toBe(false);
  }
});

test("DESIGN-B11: no migration and no runtime SQL file names an assistant_ table", () => {
  const files = [...walk("supabase/migrations"), ...SRC.filter((f) => /^src\/lib\/server\/[^/]*Sql\.ts$/.test(f))];
  for (const f of files) expect(read(f).includes("assistant_"), f).toBe(false);
});
