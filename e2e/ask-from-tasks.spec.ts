import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "default" });

// Shared fixtures. The tests of this file share one stand-in database file, one stand-in search directory and one
// stand-in answer directory, so every test that uses them starts with freshState(). Never run this file in the same
// command as another Ask spec, which shares the same stand-in state.

const STAND_IN_PREFIX = "stand-in:";
const afterPrefix = (value: string): string => (value.startsWith(STAND_IN_PREFIX) ? value.slice(STAND_IN_PREFIX.length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");
const EMBED_DIR = afterPrefix(process.env.DEEPINFRA_API_KEY ?? "");
const ANSWER_DIR = afterPrefix(process.env.ANTHROPIC_API_KEY ?? "");

const ASK_API = "/api/admin/study-notes/ask/";

const SESSION_COOKIE = "authjs.session-token";
type Claims = { sub: string; email: string; name: string; emailVerified: boolean };
const setting = (name: string): string => process.env[name] ?? "";
const OWNER = (): Claims => ({ sub: "owner-1", email: setting("ADMIN_EMAIL"), name: "Owner Test", emailVerified: true });

async function cookieOf(claims: Claims): Promise<string> {
  const token = await encode({
    token: { ...claims },
    secret: setting("AUTH_SECRET"),
    salt: SESSION_COOKIE,
    maxAge: 3600,
  });
  return SESSION_COOKIE + "=" + token;
}
const ownerCookie = (): Promise<string> => cookieOf(OWNER());

function dbReset(): void {
  if (DB_FILE !== "" && fs.existsSync(DB_FILE)) fs.rmSync(DB_FILE, { force: true });
  if (DB_FILE !== "") fs.rmSync(DB_FILE + ".usage.json", { force: true });
}

// Empties and recreates the search and answer stand-in directories.
function resetDirs(): void {
  expect(EMBED_DIR, "the test run sets DEEPINFRA_API_KEY to a stand-in").not.toBe("");
  expect(ANSWER_DIR, "the test run sets ANTHROPIC_API_KEY to a stand-in").not.toBe("");
  for (const dir of [EMBED_DIR, ANSWER_DIR]) {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
  }
}

function freshState(): void {
  dbReset();
  resetDirs();
}

function mark(dir: string, name: string, content = ""): void {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, name), content);
}

function unmark(dir: string, name: string): void {
  fs.rmSync(path.join(dir, name), { force: true });
}

function linesOf(file: string): unknown[] {
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, "utf8")
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as unknown);
}
const embedLines = (): { input: string[] }[] => linesOf(path.join(EMBED_DIR, "received.jsonl")) as { input: string[] }[];
const answerLines = (): { body: Record<string, unknown> }[] =>
  linesOf(path.join(ANSWER_DIR, "received.jsonl")) as { body: Record<string, unknown> }[];

function forget(): void {
  for (const dir of [EMBED_DIR, ANSWER_DIR]) fs.rmSync(path.join(dir, "received.jsonl"), { force: true });
}

// Leave no switch behind: the markers of both stand-in directories.
test.afterEach(() => {
  for (const dir of [EMBED_DIR, ANSWER_DIR]) {
    if (dir === "") continue;
    for (const name of ["unset", "down", "delay-ms", "reply-text", "stop-reason", "refuse-text"]) unmark(dir, name);
  }
});

type Reply = { status: number; text: string; json: unknown };

async function ownerSend(request: APIRequestContext, method: string, url: string, data?: unknown): Promise<Reply> {
  const res = await request.fetch(url, {
    method,
    headers: { cookie: await ownerCookie(), ...(data === undefined ? {} : { "content-type": "application/json" }) },
    data: data === undefined ? undefined : JSON.stringify(data),
    maxRedirects: 0,
  });
  const text = await res.text();
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status(), text, json };
}

/** One request to the ask route with a raw body; `cookie` null sends none. */
async function rawAsk(request: APIRequestContext, cookie: string | null, raw: string): Promise<Reply> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (cookie !== null) headers.cookie = cookie;
  const res = await request.fetch(ASK_API, { method: "POST", headers, data: raw, maxRedirects: 0 });
  const text = await res.text();
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status(), text, json };
}

// The helpers above are shared by the rows of later steps; keep them referenced so the file stays lint-clean.
void [freshState, forget, mark, embedLines, answerLines, ownerSend, rawAsk];

function gitGrep(args: string[]): string[] {
  const result = spawnSync("git", ["grep", "--untracked", ...args], { cwd: process.cwd(), encoding: "utf8" });
  return result.stdout
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "")
    .sort();
}

const read = (file: string): string => fs.readFileSync(path.join(process.cwd(), file), "utf8");
const collapse = (text: string): string => text.replace(/\s+/g, " ").trim();

test("E2E-01: the migration adds task_search_parts with no foreign key and matches the first-use table statement", () => {
  const dir = path.join(process.cwd(), "supabase/migrations");
  const names = fs.readdirSync(dir);
  const matching = names.filter((name) => /^\d{14}_task_search_parts\.sql$/.test(name));
  expect(matching).toHaveLength(1);
  expect(matching[0] > "20261209020000_reminder_runs.sql").toBe(true);
  expect(names.filter((name) => name.endsWith("_task_search_parts.sql"))).toHaveLength(1);

  const text = fs.readFileSync(path.join(dir, matching[0]), "utf8");
  const lower = text.toLowerCase();
  for (const needed of ["create extension if not exists vector", "create table if not exists task_search_parts (", "enable row level security"]) {
    expect(lower, needed).toContain(needed);
  }
  const code = text
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("--"))
    .join("\n")
    .toLowerCase();
  for (const forbidden of ["references", "foreign key", "drop ", "delete ", "create index", "alter table tasks"]) {
    expect(code, forbidden).not.toContain(forbidden);
  }

  const start = collapse(text).toLowerCase().indexOf("create table if not exists task_search_parts");
  expect(start).toBeGreaterThanOrEqual(0);
  const fromTable = collapse(text).slice(start);
  const migrationStatement = collapse(fromTable.slice(0, fromTable.indexOf(";")));

  const sql = read("src/lib/server/taskSearchSql.ts");
  const found = /["'`](create table if not exists task_search_parts[^"'`]*)["'`]/.exec(sql);
  expect(found, "TASK_SEARCH_SCHEMA_STATEMENTS holds the table statement").not.toBeNull();
  expect(migrationStatement).toBe(collapse(found ? found[1] : ""));
});

test("E2E-02: the four task search files keep to their modules and nothing else names the task parts", () => {
  const files = [
    "src/lib/server/taskSearchSql.ts",
    "src/lib/server/taskSearchText.ts",
    "src/lib/server/taskSearchDatabase.ts",
    "src/lib/server/taskSearchStore.ts",
  ];
  for (const file of files) {
    expect(fs.existsSync(path.join(process.cwd(), file)), file).toBe(true);
    const text = read(file);
    expect(text.trimStart().startsWith('import "server-only";'), file).toBe(true);
    for (const forbidden of ["fetch(", "process.env", "console.", 'from "postgres"', "maxDuration", "http://", "https://"]) {
      expect(text, file + " holds " + forbidden).not.toContain(forbidden);
    }
    expect(text.toLowerCase(), file).not.toContain("anthropic");
    expect(text.toLowerCase(), file).not.toContain("deepinfra");
  }

  const store = read("src/lib/server/taskSearchStore.ts");
  for (const needed of ["export async function readyTaskSearch", "partInput", "embedTexts(", "@/lib/server/embedding"]) {
    expect(store, needed).toContain(needed);
  }
  expect(store.includes("splitNote(") || store.includes("taskPartsOf("), "splitNote( or taskPartsOf(").toBe(true);

  const textFile = read("src/lib/server/taskSearchText.ts");
  for (const needed of ["taskTextOf", "taskHashOf", "taskPartsOf", "noteHashOf(", "TASK_PIECE_CAP"]) {
    expect(textFile, needed).toContain(needed);
  }

  expect(gitGrep(["-l", "post_search_parts", "--", "src"])).toEqual(["src/lib/server/database.ts", "src/lib/server/noteSearchSql.ts"]);
  expect(gitGrep(["-l", 'from "postgres"', "--", "src"])).toEqual(["src/lib/server/database.ts"]);

  for (const file of ["src/lib/server/noteParts.ts", "src/lib/server/embedding.ts", "src/lib/server/answer.ts"]) {
    const text = read(file);
    for (const forbidden of ["task_search_parts", "task_notes", "task_checklist_items", "taskSearch", "TaskSearch"]) {
      expect(text, file + " holds " + forbidden).not.toContain(forbidden);
    }
  }
});

test("E2E-03: runTaskSearch is its own first-use step, ensureSchema stays clean and the schema has three statements", () => {
  const database = read("src/lib/server/database.ts");
  const startAt = database.indexOf("export const runTaskSearch");
  expect(startAt, "export const runTaskSearch").toBeGreaterThanOrEqual(0);
  const afterStart = database.slice(startAt + 1);
  const next = /\n(export|const)\b/.exec(afterStart);
  const runner = database.slice(startAt, next ? startAt + 1 + next.index : database.length);
  for (const needed of ["taskSearchUnreachable", "TASK_SEARCH", "TASK_SEARCH_SCHEMA_STATEMENTS"]) {
    expect(runner, needed).toContain(needed);
  }

  const ensureStart = database.indexOf("async function ensureSchema");
  const ensureEnd = database.indexOf("async function run<T>");
  expect(ensureStart).toBeGreaterThanOrEqual(0);
  expect(ensureEnd).toBeGreaterThan(ensureStart);
  const ensure = database.slice(ensureStart, ensureEnd);
  for (const forbidden of ["TASK_SEARCH", "task_search_parts", "NOTE_SEARCH", "POST_SEARCH"]) {
    expect(ensure, "ensureSchema holds " + forbidden).not.toContain(forbidden);
  }

  expect(database).toContain("includeTasks");
  expect(database).toContain('export const TASK_PARTS_KEY = "task_search_parts"');

  const sql = read("src/lib/server/taskSearchSql.ts");
  const declared = /TASK_SEARCH_SCHEMA_STATEMENTS[^=]*=\s*\[([\s\S]*?)\]\s*;/.exec(sql);
  expect(declared, "TASK_SEARCH_SCHEMA_STATEMENTS is a list").not.toBeNull();
  const literals = (declared ? declared[1] : "").match(/"[^"]*"|`[^`]*`/g) ?? [];
  expect(literals).toHaveLength(3);
  expect(literals[0]).toContain("create extension if not exists vector");
  expect(literals[1]).toContain("create table if not exists task_search_parts");
  expect(literals[2]).toContain("alter table task_search_parts enable row level security");
});
