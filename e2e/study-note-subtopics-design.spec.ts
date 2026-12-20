import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";

const REPO = process.cwd();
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
const SRC = walk("src").filter((f) => /\.(ts|tsx|css|js|jsx)$/.test(f));
const usersOf = (needle: string): string[] => SRC.filter((f) => read(f).includes(needle)).sort();

const TOPICS = "src/lib/admin/noteTopics.ts";
const NOTES_ROUTE = "src/app/api/admin/study-notes/route.ts";
const MIGRATION = "supabase/migrations/20261220010000_study_note_parent.sql";
const NOTE_SQL = "src/lib/server/noteSql.ts";
const HISTORY_SQL = "src/lib/server/historySql.ts";
const NOTE_DB = "src/lib/server/noteDatabase.ts";

test("DESIGN-B1: the search, ask, study, summary and chat modules and the other study-notes routes never name parentId or parent_id", () => {
  const files = [
    "src/lib/server/answer.ts",
    "src/lib/server/embedding.ts",
    "src/lib/server/noteParts.ts",
    "src/lib/server/noteSearchStore.ts",
    "src/lib/server/noteSearchSql.ts",
    "src/lib/server/askStore.ts",
    "src/lib/server/studyStore.ts",
    "src/lib/server/summaryStore.ts",
    "src/lib/server/recentPassages.ts",
    "src/lib/server/chatStore.ts",
    ...walk("src/app/api/admin/study-notes").filter((f) => f.endsWith("route.ts") && f !== NOTES_ROUTE),
  ];
  for (const f of files) {
    if (!exists(f)) continue;
    const text = read(f);
    expect(text.includes("parentId"), `${f} names parentId`).toBe(false);
    expect(text.includes("parent_id"), `${f} names parent_id`).toBe(false);
  }
});

test("DESIGN-B2: under src the text parent_id appears only in noteSql, historySql and noteDatabase", () => {
  expect(usersOf("parent_id").filter((f) => ![NOTE_SQL, HISTORY_SQL, NOTE_DB].includes(f))).toEqual([]);
});

test("DESIGN-B3: no jsonb_build_object argument list in historySql contains parent", () => {
  const text = read(HISTORY_SQL);
  let from = 0;
  for (;;) {
    const at = text.indexOf("jsonb_build_object(", from);
    if (at < 0) break;
    let depth = 0;
    let end = at + "jsonb_build_object".length;
    for (; end < text.length; end++) {
      if (text[end] === "(") depth++;
      else if (text[end] === ")" && --depth === 0) break;
    }
    const call = text.slice(at, end + 1);
    expect(call.toLowerCase().includes("parent"), call).toBe(false);
    from = end;
  }
});

test("DESIGN-B4: the two-level rule texts and SUB_TOPIC_LIMIT = appear only in noteTopics.ts", () => {
  for (const needle of [
    "at most 50 sub topics",
    "cannot be a sub topic itself",
    "That main topic no longer exists",
    "SUB_TOPIC_LIMIT =",
  ]) {
    expect(usersOf(needle).filter((f) => f !== TOPICS), needle).toEqual([]);
  }
});

test("DESIGN-B5: noteTopics.ts imports only notes and list, and only admin, server and admin-component files import it", () => {
  if (exists(TOPICS)) {
    const libs = [...read(TOPICS).matchAll(/from\s+["']([^"']*)["']/g)].map((m) => m[1]);
    const allowed = ["./notes", "./list", "@/lib/admin/notes", "@/lib/admin/list"];
    expect(libs.filter((l) => !allowed.includes(l))).toEqual([]);
  }
  const importers = SRC.filter((f) => /from\s+["'][^"']*\/noteTopics["']/.test(read(f)));
  const ok = (f: string): boolean =>
    f.startsWith("src/lib/admin/") || f.startsWith("src/lib/server/") || f.startsWith("src/app/components/admin/");
  expect(importers.filter((f) => !ok(f))).toEqual([]);
});

test("DESIGN-B6: the first statement of every exported handler of the notes route awaits the owner refusal", () => {
  const text = read(NOTES_ROUTE);
  const handlers = [...text.matchAll(/export\s+async\s+function\s+(\w+)\s*\([^)]*\)[^{]*\{\s*([^;]*;)/g)];
  expect(handlers.length).toBeGreaterThan(0);
  for (const h of handlers) {
    expect(h[2], `${h[1]} first statement`).toContain("await refusal()");
  }
});

test("DESIGN-B7: the study-notes folder holds exactly the seven existing route files", () => {
  const prefix = "src/app/api/admin/study-notes/";
  const files = walk("src/app/api/admin/study-notes").map((f) => f.slice(prefix.length));
  expect(files.filter((f) => /(^|\/)route\.(ts|tsx|js)$/.test(f)).sort()).toEqual(
    [
      "route.ts",
      "ask/route.ts",
      "chats/route.ts",
      "searching/route.ts",
      "study/route.ts",
      "summary/route.ts",
      "usage/route.ts",
    ].sort(),
  );
});

test("DESIGN-B8: only the study_note_parent migration contains parent_id, and where it exists it and noteSql add the column", () => {
  const hits = walk("supabase/migrations").filter((f) => read(f).includes("parent_id"));
  expect(hits.filter((f) => f !== MIGRATION)).toEqual([]);
  if (exists(MIGRATION)) {
    expect(read(MIGRATION)).toContain("add column if not exists parent_id");
    expect(read(NOTE_SQL)).toContain("add column if not exists parent_id");
  }
});
