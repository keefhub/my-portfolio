import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page, type Route } from "@playwright/test";
import { encode } from "next-auth/jwt";
import { askPanelSource } from "./support/askPanelSource";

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
  const runners = read("src/lib/server/taskRunners.ts");
  const startAt = runners.indexOf("export const runTaskSearch");
  expect(startAt, "export const runTaskSearch").toBeGreaterThanOrEqual(0);
  const afterStart = runners.slice(startAt + 1);
  const next = /\n(export|const)\b/.exec(afterStart);
  const runner = runners.slice(startAt, next ? startAt + 1 + next.index : runners.length);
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

// ---- Step 2: the three-arm read and the question flow (E2E-04 to E2E-19) ----

const TASKS_API = "/api/admin/tasks/";
const COLUMNS_API = "/api/admin/tasks/columns/";
const CHECK_API = "/api/admin/tasks/checklist/";
const TNOTES_API = "/api/admin/tasks/notes/";
const TAGS_API = "/api/admin/tasks/tags/";
const SPRINTS_API = "/api/admin/tasks/sprints/";
const LINKS_API = "/api/admin/tasks/links/";
const MOVE_API = "/api/admin/tasks/move/";
const DONE_API = "/api/admin/tasks/done-column/";
const NOTES_API = "/api/admin/study-notes/";
const SEARCH_API = "/api/admin/study-notes/searching/";
const STUDY_API = "/api/admin/study-notes/study/";
const SUMMARY_API = "/api/admin/study-notes/summary/";
const USAGE_API = "/api/admin/study-notes/usage/";
const POSTS_API = "/api/admin/blog-posts/";

const INSTRUCTION = "Given a question about the owner's study notes, retrieve the note passages that answer it";
const PREFIXED = (q: string): string => "Instruct: " + INSTRUCTION + "\nQuery:" + q;

const OTHER = (): Claims => ({ sub: "other-1", email: "mallory@example.test", name: "Mallory Intruder", emailVerified: true });
const otherCookie = (): Promise<string> => cookieOf(OTHER());

function readDbText(): string {
  if (DB_FILE === "" || !fs.existsSync(DB_FILE)) return "";
  return fs.readFileSync(DB_FILE, "utf8");
}
function readDbFile(): Record<string, unknown> {
  const text = readDbText();
  return text === "" ? {} : (JSON.parse(text) as Record<string, unknown>);
}
function writeDbFile(content: Record<string, unknown>): void {
  fs.writeFileSync(DB_FILE, JSON.stringify(content));
}
function dbSetFlag(key: string): void {
  const content = readDbFile();
  content[key] = true;
  writeDbFile(content);
}
function dbUnsetFlag(key: string): void {
  if (readDbText() === "") return;
  const content = readDbFile();
  delete content[key];
  writeDbFile(content);
}

// Leave no flag of the stand-in database behind.
test.afterEach(() => {
  for (const key of ["unreachable", "searchUnreachable", "taskSearchUnreachable", "taskNotesNow"]) dbUnsetFlag(key);
});

type TaskPart = { taskId: string; ordinal: number; content: string; headingPath: string; taskHash: string };
const taskParts = (): TaskPart[] => (readDbFile().task_search_parts ?? []) as TaskPart[];

type AnySource = { id: string; title: string; course?: string; status?: string; kind?: string };
type AnyAnswer = { status: string; answer: string; sources: AnySource[] };

const askBody = async (request: APIRequestContext, body: unknown): Promise<Reply> =>
  rawAsk(request, await ownerCookie(), JSON.stringify(body));
const askAll = (request: APIRequestContext, question: string): Promise<Reply> => askBody(request, { question });

/** The user message content of the last request that reached the answer service. */
function lastContent(): string {
  const lines = answerLines();
  expect(lines.length, "the answer service got a request").toBeGreaterThan(0);
  const messages = lines[lines.length - 1].body.messages as { role: string; content: string }[];
  return messages[messages.length - 1].content;
}

const sha256 = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex");
const hashOfTask = (title: string, description: string, items: string[], notes: string[]): string =>
  sha256(title + "\n" + description + "\n" + items.join("\n") + "\n" + notes.join("\n"));

async function columnIds(request: APIRequestContext): Promise<{ TODO: string; PROG: string; DONE: string }> {
  const reply = await ownerSend(request, "GET", COLUMNS_API);
  expect(reply.status).toBe(200);
  const columns = (reply.json as { columns: { id: string; name: string }[] }).columns;
  const id = (name: string): string => {
    const found = columns.find((column) => column.name === name);
    expect(found, name).toBeDefined();
    return (found as { id: string }).id;
  };
  return { TODO: id("To do"), PROG: id("In progress"), DONE: id("Done") };
}

async function makeTask(
  request: APIRequestContext,
  title: string,
  description = "",
  extra: Record<string, unknown> = {},
  columnId?: string,
): Promise<string> {
  const column = columnId ?? (await columnIds(request)).TODO;
  const reply = await ownerSend(request, "POST", TASKS_API, {
    columnId: column,
    title,
    description,
    priority: "medium",
    dueDate: null,
    ...extra,
  });
  expect(reply.status, "task save status").toBe(200);
  return (reply.json as { task: { id: string } }).task.id;
}

async function changeTask(request: APIRequestContext, id: string, title: string, description: string): Promise<void> {
  const reply = await ownerSend(request, "PUT", TASKS_API + "?id=" + encodeURIComponent(id), {
    title,
    description,
    priority: "medium",
    dueDate: null,
  });
  expect(reply.status, "task change status").toBe(200);
}

async function addItem(request: APIRequestContext, taskId: string, text: string): Promise<string> {
  const reply = await ownerSend(request, "POST", CHECK_API, { taskId, text });
  expect(reply.status, "checklist item status").toBe(200);
  return (reply.json as { item: { id: string } }).item.id;
}

async function addNote(request: APIRequestContext, taskId: string, text: string): Promise<string> {
  const reply = await ownerSend(request, "POST", TNOTES_API, { taskId, text });
  expect(reply.status, "task note status").toBe(200);
  return (reply.json as { note: { id: string } }).note.id;
}

/** The owner `POST` of one study note, then its set-up for searching; returns the note id. */
async function seedNote(request: APIRequestContext, note: { title: string; course: string; text: string }): Promise<string> {
  const saved = await ownerSend(request, "POST", NOTES_API, { note });
  expect(saved.status, "note save status").toBe(200);
  const id = (saved.json as { id: string }).id;
  const searching = await ownerSend(request, "POST", SEARCH_API + "?id=" + id);
  expect(searching.status, "set-up status").toBe(200);
  return id;
}

async function savePost(request: APIRequestContext, slug: string, title: string, body: string): Promise<void> {
  const content = {
    title,
    excerpt: "Excerpt",
    date: "2026-03-01",
    slug,
    tags: [],
    draft: false,
    featured: false,
    coverImage: "",
    coverAlt: "",
    body,
  };
  const saved = await ownerSend(request, "POST", POSTS_API, { content });
  expect(saved.status, "post save status").toBe(200);
}

const STORED_KEYS = [
  "tasks",
  "task_columns",
  "task_checklist_items",
  "task_notes",
  "task_tags",
  "task_tag_links",
  "task_links",
  "task_time_entries",
  "task_sprints",
  "entry_versions",
  "publish_state",
];
const snapshotOf = (keys: string[]): string => {
  const db = readDbFile();
  return JSON.stringify(keys.map((key) => [key, db[key] ?? null]));
};

const DESC_MARCH = "The registrar sends the invoice in March";
const Q_MARCH = "When does the registrar send the invoice?";

test("E2E-04: a task answers through its title, description, checklist item or dated note, listed once as a task, and nothing of the decoy leaves", async ({ request }) => {
  const variants: { where: string; text: string; question: string; make: (id: string) => Promise<void>; description: string }[] = [
    { where: "title", text: "Renew domain", question: "Which domain do I have to renew?", description: "", make: async () => {} },
    {
      where: "description",
      text: DESC_MARCH,
      question: Q_MARCH,
      description: DESC_MARCH,
      make: async () => {},
    },
    {
      where: "checklist item",
      text: "Pay the fee with the green card",
      question: "Which card pays the renewal fee?",
      description: "",
      make: async (id) => {
        await addItem(request, id, "Pay the fee with the green card");
      },
    },
    {
      where: "dated note",
      text: "The registrar offered a three year plan",
      question: "What plan did the registrar offer?",
      description: "",
      make: async (id) => {
        dbSetFlag("taskNotesNow");
        const content = readDbFile();
        content.taskNotesNow = "2026-12-01T09:00:00.000Z";
        writeDbFile(content);
        await addNote(request, id, "The registrar offered a three year plan");
        dbUnsetFlag("taskNotesNow");
      },
    },
  ];
  for (const variant of variants) {
    freshState();
    await makeTask(request, "Book dentist", "Call the clinic");
    const id = await makeTask(request, "Renew domain", variant.description);
    await variant.make(id);
    forget();

    const reply = await askAll(request, variant.question);
    expect(reply.status, variant.where).toBe(200);
    expect(reply.json, variant.where).toEqual({
      status: "answered",
      answer: "From your notes: " + variant.text,
      sources: [{ id, title: "Renew domain", kind: "task" }],
    });
    expect(lastContent(), variant.where).toBe("Question: " + variant.question + "\n\nNotes:\n\n[1] Renew domain\n" + variant.text);
    for (const line of answerLines()) {
      expect(JSON.stringify(line.body), variant.where).not.toContain("Call the clinic");
    }
    const embeds = embedLines();
    expect(embeds, variant.where).toHaveLength(3);
    expect(embeds[0].input, variant.where).toEqual(["Book dentist\n\nCall the clinic"]);
    expect(embeds[1].input, variant.where).toEqual(["Renew domain\n\n" + variant.text]);
    expect(embeds[2].input, variant.where).toEqual([PREFIXED(variant.question)]);
  }
});

type FullTask = { id: string };
async function seedFullTask(request: APIRequestContext, withText: boolean): Promise<FullTask> {
  const ids = await columnIds(request);
  const tag = await ownerSend(request, "POST", TAGS_API, { name: "admin", colour: 1 });
  expect(tag.status).toBe(200);
  const tagId = (tag.json as { tag: { id: string } }).tag.id;
  const sprint = await ownerSend(request, "POST", SPRINTS_API, { name: "Sprint 1", startDate: "2026-12-01", endDate: "2026-12-14" });
  expect(sprint.status).toBe(200);
  const sprintId = (sprint.json as { sprint: { id: string } }).sprint.id;
  // The linked note is saved but never set up for searching, so no piece of it can reach either service.
  const savedNote = await ownerSend(request, "POST", NOTES_API, { note: { title: "Registrar contract", course: "Admin", text: "Contract clauses" } });
  expect(savedNote.status).toBe(200);
  const linked = (savedNote.json as { id: string }).id;
  const id = await makeTask(
    request,
    "Renew domain",
    withText ? DESC_MARCH : "",
    { priority: "urgent", dueDate: "2026-12-20", points: 3, sprintId },
    ids.PROG,
  );
  const tagged = await ownerSend(request, "PATCH", TAGS_API + "?taskId=" + encodeURIComponent(id), { tagIds: [tagId] });
  expect(tagged.status).toBe(200);
  const link = await ownerSend(request, "POST", LINKS_API, { taskId: id, kind: "note", targetId: linked });
  expect(link.status).toBe(200);
  if (withText) {
    await addItem(request, id, "Pay the fee with the green card");
    const printed = await addItem(request, id, "Print the receipt");
    const ticked = await ownerSend(request, "PATCH", CHECK_API + "?id=" + encodeURIComponent(printed), { done: true });
    expect(ticked.status).toBe(200);
    const content = readDbFile();
    content.taskNotesNow = "2026-12-01T09:00:00.000Z";
    writeDbFile(content);
    await addNote(request, id, "The registrar offered a three year plan");
    dbUnsetFlag("taskNotesNow");
    await addNote(request, id, "Call back on Friday");
  }
  return { id };
}

test("E2E-05: only a task's title, description, checklist items and notes leave, in one composition, with its fingerprint", async ({ request }) => {
  freshState();
  const { id } = await seedFullTask(request, true);
  forget();

  const reply = await askAll(request, "What did the registrar offer?");
  expect(reply.status).toBe(200);
  expect((reply.json as AnyAnswer).status).toBe("answered");

  const body = [
    DESC_MARCH,
    "Pay the fee with the green card",
    "Print the receipt",
    "The registrar offered a three year plan",
    "Call back on Friday",
  ].join("\n");
  const taskInputs = embedLines()
    .flatMap((line) => line.input)
    .filter((input) => input.startsWith("Renew domain\n\n"));
  expect(taskInputs).toEqual(["Renew domain\n\n" + body]);

  const mine = taskParts().filter((part) => part.taskId === id);
  expect(mine.length).toBeGreaterThan(0);
  expect(mine[0].taskHash).toBe(sha256("Renew domain\n" + body));

  const wires: string[] = [];
  for (const line of embedLines()) wires.push(...line.input);
  for (const line of answerLines()) wires.push(JSON.stringify(line.body));
  expect(wires.length).toBeGreaterThan(0);
  for (const wire of wires) {
    for (const forbidden of ["admin", "Urgent", "urgent", "2026-12-20", "2026-12-01", "In progress", "Sprint 1", "Registrar contract"]) {
      expect(wire, "no outside request holds " + forbidden).not.toContain(forbidden);
    }
  }
});

test("E2E-06: a question about only a task's tag, priority, due date or sprint is not covered and sends nothing to the answer service", async ({ request }) => {
  freshState();
  await seedFullTask(request, false);
  forget();

  const reply = await askAll(request, "Which urgent admin task is due on 20 December?");
  expect(reply.status).toBe(200);
  expect(reply.json).toEqual({ status: "not-covered" });
  expect(reply.text).not.toContain("sources");
  expect(answerLines()).toHaveLength(0);
});

test("E2E-07: a question with a course, and every study or summary request, reads and sends no task", async ({ request }) => {
  freshState();
  await seedNote(request, { title: "Contract law", course: "Law", text: "Statutes bind the parties" });
  await makeTask(request, "Renew domain", DESC_MARCH);
  mark(ANSWER_DIR, "reply-text", "NOT_COVERED");
  forget();

  for (const courses of [["Law"], ["Law", "Databases"]]) {
    forget();
    const reply = await askBody(request, { question: "How do zebra stripes work?", courses });
    expect(reply.status, courses.join(",")).toBe(200);
    expect(reply.json, courses.join(",")).toEqual({ status: "not-covered" });
    expect(reply.text).not.toContain("sources");
    const embeds = embedLines();
    expect(embeds, courses.join(",")).toHaveLength(1);
    expect(embeds[0].input).toEqual([PREFIXED("How do zebra stripes work?")]);
    for (const line of answerLines()) {
      expect(JSON.stringify(line.body)).not.toContain("registrar");
      expect(JSON.stringify(line.body)).not.toContain("Renew domain");
    }
    expect(taskParts()).toHaveLength(0);
  }

  forget();
  const quiz = await ownerSend(request, "POST", STUDY_API, { kind: "quiz", course: "Law", topic: "registrar" });
  const cards = await ownerSend(request, "POST", STUDY_API, { kind: "flashcards", course: "Law", topic: "registrar" });
  const summary = await ownerSend(request, "POST", SUMMARY_API, { topic: "registrar" });
  expect([quiz.status, cards.status, summary.status].every((status) => status < 500 || status === 503)).toBe(true);
  const wires: string[] = [];
  for (const line of embedLines()) wires.push(...line.input);
  for (const line of answerLines()) wires.push(JSON.stringify(line.body));
  for (const wire of wires) {
    for (const forbidden of ["Renew domain", "March", "invoice"]) expect(wire, "study sends no " + forbidden).not.toContain(forbidden);
  }
  expect(taskParts()).toHaveLength(0);
});

test("E2E-08: an edit to a task's text is used at once and the old text never again", async ({ request }) => {
  type Setup = { items: string[]; notes: string[] };
  type Case = {
    name: string;
    before: Setup;
    title?: string;
    description?: string;
    items: string[];
    notes: string[];
    old: string;
    fresh: string;
    mutate: (ids: { task: string; item: string[]; note: string[] }) => Promise<void>;
  };
  const cases: Case[] = [
    {
      name: "description",
      before: { items: [], notes: [] },
      description: "The registrar sends the invoice in April",
      items: [],
      notes: [],
      old: "March",
      fresh: "April",
      mutate: async (ids) => changeTask(request, ids.task, "Renew domain", "The registrar sends the invoice in April"),
    },
    {
      name: "title",
      before: { items: [], notes: [] },
      title: "Renew hosting",
      items: [],
      notes: [],
      old: "domain",
      fresh: "hosting",
      mutate: async (ids) => changeTask(request, ids.task, "Renew hosting", DESC_MARCH),
    },
    {
      name: "added item",
      before: { items: [], notes: [] },
      items: ["Pay the fee in cash"],
      notes: [],
      old: "zzzz",
      fresh: "cash",
      mutate: async (ids) => {
        await addItem(request, ids.task, "Pay the fee in cash");
      },
    },
    {
      name: "edited item",
      before: { items: ["Pay the fee in cash"], notes: [] },
      items: ["Pay the fee by card"],
      notes: [],
      old: "cash",
      fresh: "card",
      mutate: async (ids) => {
        const reply = await ownerSend(request, "PUT", CHECK_API + "?id=" + encodeURIComponent(ids.item[0]), { text: "Pay the fee by card" });
        expect(reply.status).toBe(200);
      },
    },
    {
      name: "removed item",
      before: { items: ["Pay the fee in cash"], notes: [] },
      items: [],
      notes: [],
      old: "cash",
      fresh: "invoice",
      mutate: async (ids) => {
        const reply = await ownerSend(request, "DELETE", CHECK_API + "?id=" + encodeURIComponent(ids.item[0]));
        expect(reply.status).toBe(200);
      },
    },
    {
      name: "added note",
      before: { items: [], notes: [] },
      items: [],
      notes: ["Call back on Friday"],
      old: "zzzz",
      fresh: "Friday",
      mutate: async (ids) => {
        await addNote(request, ids.task, "Call back on Friday");
      },
    },
    {
      name: "edited note",
      before: { items: [], notes: ["Call back on Friday"] },
      items: [],
      notes: ["Call back on Monday"],
      old: "Friday",
      fresh: "Monday",
      mutate: async (ids) => {
        const reply = await ownerSend(request, "PUT", TNOTES_API + "?id=" + encodeURIComponent(ids.note[0]), { text: "Call back on Monday" });
        expect(reply.status).toBe(200);
      },
    },
    {
      name: "removed note",
      before: { items: [], notes: ["Call back on Friday"] },
      items: [],
      notes: [],
      old: "Friday",
      fresh: "invoice",
      mutate: async (ids) => {
        const reply = await ownerSend(request, "DELETE", TNOTES_API + "?id=" + encodeURIComponent(ids.note[0]));
        expect(reply.status).toBe(200);
      },
    },
  ];

  for (const one of cases) {
    freshState();
    const task = await makeTask(request, "Renew domain", DESC_MARCH);
    const item: string[] = [];
    const note: string[] = [];
    for (const text of one.before.items) item.push(await addItem(request, task, text));
    for (const text of one.before.notes) note.push(await addNote(request, task, text));

    const first = await askAll(request, Q_MARCH);
    expect(first.status, one.name).toBe(200);
    expect((first.json as AnyAnswer).status, one.name).toBe("answered");
    const firstHash = taskParts().find((part) => part.taskId === task)?.taskHash;

    await one.mutate({ task, item, note });
    forget();
    const second = await askAll(request, Q_MARCH);
    expect(second.status, one.name).toBe(200);
    const json = second.json as AnyAnswer;
    expect(json.status, one.name).toBe("answered");
    if (one.name === "description") {
      expect(json.answer).toBe("From your notes: The registrar sends the invoice in April");
    }
    const description = one.description ?? DESC_MARCH;
    const title = one.title ?? "Renew domain";
    const expected = hashOfTask(title, description, one.items, one.notes);
    const mine = taskParts().filter((part) => part.taskId === task);
    expect(mine.length, one.name).toBeGreaterThan(0);
    expect([...new Set(mine.map((part) => part.taskHash))], one.name).toEqual([expected]);
    expect(expected, one.name).not.toBe(firstHash);
    const embeds = embedLines();
    expect(embeds, one.name).toHaveLength(2);
    expect(embeds[0].input[0].startsWith(title + "\n\n"), one.name).toBe(true);
    expect(embeds[1].input, one.name).toEqual([PREFIXED(Q_MARCH)]);
    const content = lastContent();
    expect(content, one.name).toContain(one.fresh);
    expect(content, one.name).not.toContain(one.old);
    expect(second.text, one.name).not.toContain(one.old);
  }
});

test("E2E-09: a deleted task is never used, named or kept", async ({ request }) => {
  freshState();
  const id = await makeTask(request, "Renew domain", DESC_MARCH);
  const first = await askAll(request, Q_MARCH);
  expect((first.json as AnyAnswer).status).toBe("answered");
  expect(taskParts().some((part) => part.taskId === id)).toBe(true);

  const removed = await ownerSend(request, "DELETE", TASKS_API + "?id=" + encodeURIComponent(id));
  expect(removed.status).toBe(200);
  forget();

  const second = await askAll(request, Q_MARCH);
  expect(second.status).toBe(200);
  expect(second.json).toEqual({ status: "not-covered" });
  expect(second.text).not.toContain("sources");
  expect(answerLines()).toHaveLength(0);
  expect(taskParts().filter((part) => part.taskId === id)).toHaveLength(0);
});

test("E2E-10: a task that cannot be set up makes the question unavailable and changes nothing", async ({ request }) => {
  const causes: { name: string; set: () => void; clear: () => void }[] = [
    { name: "down", set: () => mark(EMBED_DIR, "down", ""), clear: () => unmark(EMBED_DIR, "down") },
    { name: "unset", set: () => mark(EMBED_DIR, "unset", ""), clear: () => unmark(EMBED_DIR, "unset") },
    { name: "refuse-text", set: () => mark(EMBED_DIR, "refuse-text", "March"), clear: () => unmark(EMBED_DIR, "refuse-text") },
  ];
  for (const cause of causes) {
    freshState();
    const id = await makeTask(request, "Renew domain", DESC_MARCH);
    await addItem(request, id, "Pay the fee with the green card");
    await addNote(request, id, "Call back on Friday");
    forget();
    const keys = ["tasks", "task_checklist_items", "task_notes"];
    const before = snapshotOf(keys);

    cause.set();
    const failed = await askAll(request, Q_MARCH);
    expect(failed.status, cause.name).toBe(503);
    expect(failed.json, cause.name).toEqual({ error: "unavailable" });
    for (const word of ["answered", "not-covered", "From your notes", "sources"]) {
      expect(failed.text, `no ${word} (${cause.name})`).not.toContain(word);
    }
    expect(answerLines(), cause.name).toHaveLength(0);
    expect(taskParts(), cause.name).toHaveLength(0);
    expect(snapshotOf(keys), cause.name).toBe(before);

    cause.clear();
    const again = await askAll(request, Q_MARCH);
    expect(again.status, cause.name).toBe(200);
    expect((again.json as AnyAnswer).sources, cause.name).toEqual([{ id, title: "Renew domain", kind: "task" }]);
  }

  freshState();
  const alpha = await makeTask(request, "Alpha task", "Alpha covers caching layers");
  const beta = await makeTask(request, "Beta task", "Beta covers caching tiers REFUSEME");
  mark(EMBED_DIR, "refuse-text", "REFUSEME");
  forget();
  const failed = await askAll(request, "What covers caching?");
  expect(failed.status).toBe(503);
  expect(failed.json).toEqual({ error: "unavailable" });
  const stored = taskParts().map((part) => part.taskId);
  expect(stored).toContain(alpha);
  expect(stored).not.toContain(beta);
});

test("E2E-11: with no task, or with every task already set up, a question sends only itself", async ({ request }) => {
  freshState();
  forget();
  const empty = await askAll(request, Q_MARCH);
  expect(empty.status).toBe(200);
  const embeds = embedLines();
  expect(embeds).toHaveLength(1);
  expect(embeds[0].input).toEqual([PREFIXED(Q_MARCH)]);
  expect(readDbFile()).not.toHaveProperty("task_search_parts");

  freshState();
  await makeTask(request, "Renew domain", DESC_MARCH);
  await makeTask(request, "Book dentist", "Call the clinic");
  const first = await askAll(request, Q_MARCH);
  expect(first.status).toBe(200);
  const stored = JSON.stringify(taskParts());
  forget();
  const second = await askAll(request, Q_MARCH);
  expect(second.status).toBe(200);
  const again = embedLines();
  expect(again).toHaveLength(1);
  expect(again[0].input).toEqual([PREFIXED(Q_MARCH)]);
  expect(JSON.stringify(taskParts())).toBe(stored);
});

test("E2E-12: duplicates, finished tasks, long tasks, mixed kinds and a title-only task are each handled", async ({ request }) => {
  freshState();
  const a = await makeTask(request, "Renew domain", DESC_MARCH);
  const b = await makeTask(request, "Renew domain", "The registrar sends the receipt in May");
  const two = await askAll(request, "What does the registrar send?");
  expect(two.status).toBe(200);
  const twoSources = (two.json as AnyAnswer).sources;
  expect(twoSources).toHaveLength(2);
  expect(twoSources.map((source) => source.id).sort()).toEqual([a, b].sort());
  for (const source of twoSources) expect(source).toEqual({ id: source.id, title: "Renew domain", kind: "task" });

  freshState();
  const ids = await columnIds(request);
  const done = await makeTask(request, "Renew domain", DESC_MARCH);
  const marked = await ownerSend(request, "PUT", DONE_API, { columnId: ids.DONE });
  expect(marked.status).toBe(200);
  const moved = await ownerSend(request, "POST", MOVE_API, { id: done, columnId: ids.DONE, index: null });
  expect(moved.status).toBe(200);
  const finished = await askAll(request, Q_MARCH);
  expect(finished.status).toBe(200);
  expect((finished.json as AnyAnswer).sources).toEqual([{ id: done, title: "Renew domain", kind: "task" }]);

  freshState();
  const paragraph = (n: number): string => "Paragraph " + n + " registrar " + "filler ".repeat(210).trim();
  const long = await makeTask(request, "Renew domain", [1, 2, 3].map(paragraph).join("\n\n"));
  const longReply = await askAll(request, "What does the registrar do?");
  expect(longReply.status).toBe(200);
  expect((longReply.json as AnyAnswer).sources).toEqual([{ id: long, title: "Renew domain", kind: "task" }]);

  freshState();
  const noteId = await seedNote(request, { title: "Renew domain", course: "Admin", text: "Renew the domain name" });
  await savePost(request, "renew-domain-post", "Renew domain", "Renew the domain every year");
  const taskId = await makeTask(request, "Renew domain", "Renew the domain in March");
  const mixed = await askAll(request, "Renew the domain?");
  expect(mixed.status).toBe(200);
  const mixedSources = (mixed.json as AnyAnswer).sources;
  expect(mixedSources).toHaveLength(3);
  expect(mixedSources).toEqual(
    expect.arrayContaining([
      { id: noteId, title: "Renew domain", course: "Admin" },
      { id: "renew-domain-post", title: "Renew domain", status: "Published" },
      { id: taskId, title: "Renew domain", kind: "task" },
    ]),
  );

  freshState();
  const bare = await makeTask(request, "Renew domain");
  forget();
  const bareReply = await askAll(request, "Which domain do I have to renew?");
  expect(bareReply.status).toBe(200);
  expect((bareReply.json as AnyAnswer).sources).toEqual([{ id: bare, title: "Renew domain", kind: "task" }]);
  expect(embedLines()[0].input).toEqual(["Renew domain\n\nRenew domain"]);
});

test("E2E-13: a very long task is cut to 32 pieces, sent in one request in text order", async ({ request }) => {
  test.setTimeout(120000);
  freshState();
  const id = await makeTask(request, "Big task");
  let word = 0;
  for (let n = 0; n < 20; n += 1) {
    const words: string[] = [];
    for (let k = 0; k < 500; k += 1) {
      word = (word % 4000) + 1;
      words.push("alpha" + String(word).padStart(4, "0"));
    }
    await addNote(request, id, words.join(" "));
  }
  forget();

  const reply = await askAll(request, "What is alpha0001?");
  expect(reply.status).toBe(200);
  const mine = taskParts().filter((part) => part.taskId === id);
  expect(mine).toHaveLength(32);
  expect(mine.map((part) => part.ordinal).sort((x, y) => x - y)).toEqual(Array.from({ length: 32 }, (_, index) => index));
  const taskRequests = embedLines().filter((line) => line.input.length > 1);
  expect(taskRequests).toHaveLength(1);
  const inputs = taskRequests[0].input;
  expect(inputs).toHaveLength(32);
  for (const input of inputs) {
    expect(input.startsWith("Big task\n\n")).toBe(true);
    expect(Array.from(input).length).toBeLessThanOrEqual(2000 + "Big task".length + 2);
  }
  const ordered = [...mine].sort((x, y) => x.ordinal - y.ordinal).map((part) => "Big task\n\n" + part.content);
  expect(inputs).toEqual(ordered);
});

test("E2E-14: a slow search service ends a question that needs a task set up in a few seconds as unavailable", async ({ request }) => {
  test.setTimeout(60000);
  freshState();
  await makeTask(request, "Renew domain", DESC_MARCH);
  mark(EMBED_DIR, "delay-ms", "20000");
  forget();

  const started = Date.now();
  const slow = await askAll(request, Q_MARCH);
  const elapsed = Date.now() - started;
  expect(slow.status).toBe(503);
  expect(slow.json).toEqual({ error: "unavailable" });
  expect(elapsed, "the question waited for the set-up budget").toBeGreaterThanOrEqual(3000);
  expect(elapsed, "the question did not wait for the whole delay").toBeLessThanOrEqual(9500);
  expect(answerLines()).toHaveLength(0);

  unmark(EMBED_DIR, "delay-ms");
  const fast = await askAll(request, Q_MARCH);
  expect(fast.status).toBe(200);
  expect((fast.json as AnyAnswer).status).toBe("answered");
});

test("E2E-15: a failure of the task search step reaches only questions that read tasks", async ({ request }) => {
  freshState();
  await seedNote(request, { title: "Contract law", course: "Law", text: "Statutes bind the parties" });
  await makeTask(request, "Renew domain", DESC_MARCH);
  dbSetFlag("taskSearchUnreachable");

  const broken = await askAll(request, Q_MARCH);
  expect(broken.status).toBe(503);
  expect(broken.json).toEqual({ error: "unavailable" });

  const scoped = await askBody(request, { question: "What do statutes do to the parties?", courses: ["Law"] });
  expect(scoped.status).toBe(200);
  expect((scoped.json as AnyAnswer).status).toBe("answered");
  expect((scoped.json as AnyAnswer).sources.map((source) => source.title)).toEqual(["Contract law"]);

  for (const url of [TASKS_API, CHECK_API, SEARCH_API, USAGE_API]) {
    const got = await ownerSend(request, "GET", url);
    expect(got.status, url).toBe(200);
  }
  const quiz = await ownerSend(request, "POST", STUDY_API, { kind: "quiz", course: "Law" });
  expect(quiz.status).toBe(200);

  dbUnsetFlag("taskSearchUnreachable");
  const fixed = await askAll(request, Q_MARCH);
  expect(fixed.status).toBe(200);
  expect((fixed.json as AnyAnswer).status).toBe("answered");
});

test("E2E-16: a visitor or a signed-in stranger is refused before any read, and nothing is sent or changed", async ({ request }) => {
  freshState();
  await makeTask(request, "Renew domain", DESC_MARCH);
  forget();
  const before = readDbText();
  const body = JSON.stringify({ question: Q_MARCH });

  const visitor = await rawAsk(request, null, body);
  expect(visitor.status).toBe(401);
  expect(visitor.json).toEqual({ error: "not-signed-in" });
  const stranger = await rawAsk(request, await otherCookie(), body);
  expect(stranger.status).toBe(403);
  expect(stranger.json).toEqual({ error: "not-allowed" });
  const broken = await rawAsk(request, null, "not json{");
  expect(broken.status).toBe(401);

  for (const reply of [visitor, stranger, broken]) {
    expect(reply.text).not.toContain("registrar");
    expect(reply.text).not.toContain("March");
  }
  expect(embedLines()).toHaveLength(0);
  expect(answerLines()).toHaveLength(0);
  expect(readDbText()).toBe(before);
});

test("E2E-17: asking changes no task, version, publish record or public page and counts one question", async ({ request }) => {
  freshState();
  await seedFullTask(request, true);
  const before = snapshotOf(STORED_KEYS);
  const usageFile = DB_FILE + ".usage.json";
  const questions = (): number => {
    if (!fs.existsSync(usageFile)) return 0;
    const parsed = JSON.parse(fs.readFileSync(usageFile, "utf8")) as { usage_counts?: { kind: string; uses: number }[] };
    return (parsed.usage_counts ?? []).filter((row) => row.kind === "question").reduce((sum, row) => sum + row.uses, 0);
  };
  const usedBefore = questions();

  const reply = await askAll(request, "What did the registrar offer?");
  expect(reply.status).toBe(200);
  expect((reply.json as AnyAnswer).status).toBe("answered");

  expect(snapshotOf(STORED_KEYS)).toBe(before);
  expect(questions()).toBe(usedBefore + 1);
  for (const url of ["/", "/blog/", "/rss.xml", "/sitemap.xml", "/api/admin/blog-posts/published/"]) {
    const res = await request.get(url);
    const text = await res.text();
    expect(text, url).not.toContain("Renew domain");
    expect(text, url).not.toContain("registrar");
  }
});

test("E2E-18: the question flow, the three-arm statement and the stand-in read sit where the step says", () => {
  const ask = read("src/lib/server/askStore.ts");
  for (const needed of ["readyTaskSearch(", "includeTasks", 'kind: "task"', "readyPostSearch("]) {
    expect(ask, needed).toContain(needed);
  }
  const posts = ask.indexOf("await readyPostSearch(");
  const tasks = ask.indexOf("await readyTaskSearch(");
  const embed = ask.indexOf("await embedQuestion(");
  const summaries = ask.indexOf("await readNoteSummaries(");
  expect(posts).toBeGreaterThanOrEqual(0);
  expect(tasks).toBeGreaterThanOrEqual(0);
  expect(posts).toBeLessThan(embed);
  expect(tasks).toBeLessThan(embed);
  expect(summaries).toBeGreaterThanOrEqual(0);
  expect(summaries).toBeLessThan(embed);
  for (const forbidden of ["fetch(", "process.env", "console.", "Anthropic"]) expect(ask, forbidden).not.toContain(forbidden);

  const sql = read("src/lib/server/noteSearchSql.ts");
  for (const needed of [
    "export const NOTE_TASK_MATCHES_SQL",
    "$9::boolean",
    "task_search_parts",
    "${TASK_HASH_SQL}",
    "$8::boolean",
    "union all",
    "post_search_parts",
    "limit $6",
  ]) {
    expect(sql, needed).toContain(needed);
  }
  const pin = "$7::text is null or n.id in (select jsonb_array_elements_text($7::text::jsonb))";
  expect(sql.indexOf(pin), "the note filter pin").toBeGreaterThanOrEqual(0);
  expect(sql.indexOf(pin)).toBeLessThan(sql.indexOf("p.note_hash = encode("));
  for (const forbidden of ["task_notes", "task_checklist_items"]) expect(sql, forbidden).not.toContain(forbidden);

  const database = read("src/lib/server/noteDatabase.ts");
  for (const needed of ["NOTE_TASK_MATCHES_SQL", "includeTasks", "@/lib/server/taskSearchDatabase"]) {
    expect(database, needed).toContain(needed);
  }
  for (const forbidden of ["task_notes", "task_checklist_items", "taskNote", "TaskNote", "taskLink", "task_links"]) {
    expect(database, forbidden).not.toContain(forbidden);
  }

  expect(read("src/app/api/admin/study-notes/ask/route.ts")).not.toContain("task");
  for (const file of ["src/lib/server/studyStore.ts", "src/lib/server/summaryStore.ts"]) {
    expect(read(file), file).not.toContain("includeTasks");
  }
});

test("E2E-19: a follow-up in a chat that began with a task answer reads the second task and carries the earlier turn", async ({ request }) => {
  freshState();
  const first = await makeTask(request, "Renew domain", DESC_MARCH);
  const started = await askAll(request, Q_MARCH);
  expect(started.status).toBe(200);
  const startedJson = started.json as AnyAnswer;
  expect(startedJson.status).toBe("answered");
  expect(startedJson.sources).toEqual([{ id: first, title: "Renew domain", kind: "task" }]);

  // The first task goes away so that only the second one can match the follow-up (the search text holds the earlier question).
  const removed = await ownerSend(request, "DELETE", TASKS_API + "?id=" + encodeURIComponent(first));
  expect(removed.status).toBe(200);
  const second = await makeTask(request, "Book dentist", "The clinic opens at nine");
  forget();

  const followUp = "When does the clinic open?";
  const reply = await askBody(request, { question: followUp, turns: [{ question: Q_MARCH, answer: startedJson.answer }] });
  expect(reply.status).toBe(200);
  const json = reply.json as AnyAnswer;
  expect(json.status).toBe("answered");
  expect(json.sources.filter((source) => source.kind === "task")).toEqual([{ id: second, title: "Book dentist", kind: "task" }]);
  expect(json.sources).toHaveLength(1);

  const embeds = embedLines();
  expect(embeds).toHaveLength(2);
  expect(embeds[0].input).toEqual(["Book dentist\n\nThe clinic opens at nine"]);
  expect(embeds[1].input).toEqual([PREFIXED(Q_MARCH + "\n" + followUp)]);
  const answers = answerLines();
  expect(answers).toHaveLength(1);
  expect(answers[0].body.messages).toEqual([
    { role: "user", content: Q_MARCH },
    { role: "assistant", content: startedJson.answer },
    { role: "user", content: "Question: " + followUp + "\n\nNotes:\n\n[1] Book dentist\nThe clinic opens at nine" },
  ]);
});

// ---- Step 3: saved chats keep and check the task source (E2E-20) ----

const CHATS_API = "/api/admin/study-notes/chats/";

test("E2E-20: a saved chat keeps a task source, shows it available only while the task exists, and refuses every other shape", async ({ request }) => {
  freshState();
  const taskSource = (id: string) => ({ id, title: "Renew domain", kind: "task" });
  const turnOf = (sources: unknown[]) => ({
    question: "When is the renewal?",
    courses: [] as string[],
    status: "answered",
    answer: "From your notes: renew in May",
    sources,
  });
  const openedSources = async (chatId: string): Promise<unknown> => {
    const opened = await ownerSend(request, "GET", CHATS_API + "?id=" + encodeURIComponent(chatId));
    expect(opened.status).toBe(200);
    return (opened.json as { chat: { turns: { sources: unknown[] }[] } }).chat.turns[0].sources;
  };

  // No task t1 exists: saved, listed as unavailable.
  const saved = await ownerSend(request, "POST", CHATS_API, { turn: turnOf([taskSource("t1")]) });
  expect(saved.status).toBe(200);
  const missingChat = (saved.json as { id: string }).id;
  expect(await openedSources(missingChat)).toEqual([{ id: "t1", title: "Renew domain", kind: "task", available: false }]);

  // A real task: available, then unavailable after its deletion.
  const taskId = await makeTask(request, "Renew domain", "Renew in May");
  const savedReal = await ownerSend(request, "POST", CHATS_API, { turn: turnOf([taskSource(taskId)]) });
  expect(savedReal.status).toBe(200);
  const realChat = (savedReal.json as { id: string }).id;
  expect(await openedSources(realChat)).toEqual([{ id: taskId, title: "Renew domain", kind: "task", available: true }]);
  const removed = await ownerSend(request, "DELETE", TASKS_API + "?id=" + encodeURIComponent(taskId));
  expect(removed.status).toBe(200);
  expect(await openedSources(realChat)).toEqual([{ id: taskId, title: "Renew domain", kind: "task", available: false }]);

  // Every other shape is refused with 400.
  const refused: unknown[] = [
    { id: "t1", title: "Renew domain", kind: "task", status: "Draft" },
    { id: "t1", title: "Renew domain", kind: "note" },
    { id: "t1", title: "Renew domain", kind: "task", course: "C" },
    { id: "t1", title: "Renew domain" },
  ];
  for (const source of refused) {
    const reply = await ownerSend(request, "POST", CHATS_API, { turn: turnOf([source]) });
    expect(reply.status, JSON.stringify(source)).toBe(400);
  }
});

// ---- Step 4: the task chip and the Tasks section opened on one task (E2E-21 to E2E-28) ----

const PANEL = "/bright-warm-greenhouse/";
const UNAVAILABLE = "Answers are not available right now. Your notes are saved.";
const ASK_ROUTE_PATTERN = "**/api/admin/study-notes/ask/";

const button = (scope: Page | Locator, name: string): Locator => scope.getByRole("button", { name, exact: true });
const askScreen = (page: Page): Locator => page.locator('section[aria-label="Ask your notes"]');
const questionBox = (page: Page): Locator => askScreen(page).getByRole("textbox", { name: "Your question", exact: true });
const askButton = (page: Page): Locator => button(askScreen(page), "Ask");
const answerRegion = (page: Page): Locator => askScreen(page).getByRole("region", { name: "Answer", exact: true }).last();
const sourcesList = (page: Page): Locator => askScreen(page).getByRole("list", { name: "Sources", exact: true }).last();
const sourceItems = (page: Page): Locator => sourcesList(page).getByRole("listitem");
const screenAlert = (page: Page): Locator => askScreen(page).getByRole("alert");
const sectionsNav = (page: Page): Locator => page.getByRole("navigation", { name: "Admin sections" });
const areasGroup = (page: Page): Locator => page.getByRole("group", { name: "Knowledge base areas", exact: true });
const chatList = (page: Page): Locator => askScreen(page).getByRole("list", { name: "Chat", exact: true });
const chatItems = (page: Page): Locator => chatList(page).locator(":scope > li");
const sourcesListIn = (scope: Locator): Locator => scope.getByRole("list", { name: "Sources", exact: true });
const pastButton = (page: Page): Locator => button(askScreen(page), "Past chats");
const pastList = (page: Page): Locator => askScreen(page).getByRole("list", { name: "Past chats", exact: true });
const columnsList = (page: Page): Locator => page.getByRole("list", { name: "Columns", exact: true });
const taskDetails = (page: Page): Locator => page.getByRole("group", { name: "Task details", exact: true });

const baseUrlOf = (): string => String(test.info().project.use.baseURL ?? "http://localhost:3100");

async function ownerPage(
  browser: Browser,
  width = 1280,
  options: { light?: boolean } = {},
): Promise<{ context: BrowserContext; page: Page }> {
  const base = baseUrlOf();
  const context = await browser.newContext({
    baseURL: base,
    viewport: { width, height: 800 },
    colorScheme: options.light ? "light" : undefined,
  });
  const [name, ...rest] = (await ownerCookie()).split("=");
  await context.addCookies([{ name, value: rest.join("="), url: base }]);
  const page = await context.newPage();
  if (options.light) {
    await page.emulateMedia({ colorScheme: "light" });
    await page.addInitScript(() => {
      try {
        localStorage.removeItem("theme");
      } catch {
        /* none */
      }
    });
  }
  await page.goto(PANEL);
  return { context, page };
}

// From the loaded panel open "Knowledge base" (the side menu on a desktop, the Menu sheet on a phone), then "Ask".
async function openAsk(page: Page, width = 1280): Promise<void> {
  await expect(page.getByRole("heading", { level: 2, name: "Overview", exact: true })).toBeVisible();
  if (width >= 768) {
    await button(sectionsNav(page), "Knowledge base").click();
  } else {
    await button(page.getByRole("navigation", { name: "Main sections" }), "Menu").click();
    await button(page.getByRole("dialog", { name: "All sections" }), "Knowledge base").click();
  }
  await button(areasGroup(page), "Ask").click();
  await expect(askScreen(page)).toBeVisible();
}

async function typeAndAsk(page: Page, question: string): Promise<void> {
  await questionBox(page).fill(question);
  await askButton(page).click();
}

async function setTheme(page: Page, theme: "light" | "dark"): Promise<void> {
  const html = page.locator("html");
  if ((await html.getAttribute("data-theme")) !== theme) {
    await button(page, theme === "dark" ? "Switch to dark mode" : "Switch to light mode").click();
  }
  if (theme === "dark") await expect(html).toHaveAttribute("data-theme", "dark");
  else await expect.poll(async () => (await html.getAttribute("data-theme")) ?? "light").toBe("light");
}

/** Feeds every ask request of the page one fixed answer holding the given sources. */
async function feedSources(page: Page, sources: unknown[]): Promise<void> {
  await page.route(ASK_ROUTE_PATTERN, async (route: Route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ status: "answered", answer: "From your notes: a fixed answer", sources }),
    });
  });
}

test("E2E-21: the browser accepts a task, a note and a post source and refuses every other shape as unavailable", async ({ browser }) => {
  freshState();
  const cases: { name: string; source: Record<string, unknown>; ok: boolean; title?: string; text?: string }[] = [
    { name: "task", source: { id: "t1", title: "Renew domain", kind: "task" }, ok: true, title: "Renew domain", text: "Task" },
    { name: "note", source: { id: "n1", title: "A note", course: "Physics 101" }, ok: true, title: "A note", text: "Physics 101" },
    { name: "post", source: { id: "p1", title: "A post", status: "Published" }, ok: true, title: "A post", text: "Post: Published" },
    { name: "kind note", source: { id: "t1", title: "Renew domain", kind: "note" }, ok: false },
    { name: "kind other", source: { id: "t1", title: "Renew domain", kind: "other" }, ok: false },
    { name: "kind and course", source: { id: "t1", title: "Renew domain", kind: "task", course: "C" }, ok: false },
    { name: "kind and status", source: { id: "t1", title: "Renew domain", kind: "task", status: "Draft" }, ok: false },
    { name: "extra key", source: { id: "t1", title: "Renew domain", kind: "task", extra: 1 }, ok: false },
    { name: "capital Task", source: { id: "t1", title: "Renew domain", kind: "Task" }, ok: false },
  ];
  for (const one of cases) {
    const { context, page } = await ownerPage(browser);
    await feedSources(page, [one.source]);
    await openAsk(page);
    await typeAndAsk(page, "A question");

    if (one.ok) {
      await expect(answerRegion(page), `answer (${one.name})`).toBeVisible({ timeout: 5000 });
      await expect(sourceItems(page), `one source (${one.name})`).toHaveCount(1);
      await expect(button(sourcesList(page), one.title as string), `the title button (${one.name})`).toBeVisible();
      await expect(sourceItems(page).first(), `the text (${one.name})`).toContainText(one.text as string);
    } else {
      await expect(screenAlert(page), `the alert (${one.name})`).toHaveText(UNAVAILABLE, { timeout: 5000 });
      await expect(answerRegion(page), `no answer (${one.name})`).toHaveCount(0);
    }
    await context.close();
  }
});

test("E2E-22: a task source is an item with a title button and the text Task outside it, and sources of other kinds keep their text", async ({ browser }) => {
  freshState();
  const { context, page } = await ownerPage(browser);
  await feedSources(page, [
    { id: "x1", title: "Renew domain", kind: "task" },
    { id: "x1", title: "Same id note", course: "Physics 101" },
    { id: "x1", title: "Same id post", status: "Published" },
    { id: "p2", title: "Draft post", status: "Draft" },
  ]);
  await openAsk(page);
  await typeAndAsk(page, "A question");
  await expect(answerRegion(page)).toBeVisible({ timeout: 5000 });
  await expect(sourceItems(page)).toHaveCount(4);

  const taskItem = sourceItems(page).filter({ has: button(page, "Renew domain") });
  await expect(taskItem).toHaveCount(1);
  await expect(button(taskItem, "Renew domain")).toHaveText("Renew domain");
  const label = taskItem.getByText("Task", { exact: true });
  await expect(label).toHaveCount(1);
  expect(await label.evaluate((el) => el.closest("button") === null), "Task is outside the button").toBe(true);
  await expect(taskItem).not.toContainText("Post:");
  await expect(taskItem).not.toContainText("Physics 101");

  const noteItem = sourceItems(page).filter({ has: button(page, "Same id note") });
  await expect(noteItem).toContainText("Physics 101");
  await expect(noteItem).not.toContainText("Post:");
  await expect(noteItem.getByText("Task", { exact: true })).toHaveCount(0);
  const postItem = sourceItems(page).filter({ has: button(page, "Same id post") });
  await expect(postItem).toContainText("Post: Published");
  await expect(postItem.getByText("Task", { exact: true })).toHaveCount(0);
  const draftItem = sourceItems(page).filter({ has: button(page, "Draft post") });
  await expect(draftItem).toContainText("Post: Draft");
  await context.close();
});

test("E2E-23: pressing a task source opens the Tasks section on that task, with nothing above the columns", async ({ browser, request }) => {
  freshState();
  const ids = await columnIds(request);
  const tag = await ownerSend(request, "POST", TAGS_API, { name: "admin", colour: 1 });
  expect(tag.status).toBe(200);
  const tagId = (tag.json as { tag: { id: string } }).tag.id;
  const id = await makeTask(request, "Renew domain", DESC_MARCH, { priority: "urgent", dueDate: "2026-12-20", points: 3 }, ids.PROG);
  const tagged = await ownerSend(request, "PATCH", TAGS_API + "?taskId=" + encodeURIComponent(id), { tagIds: [tagId] });
  expect(tagged.status).toBe(200);
  await makeTask(request, "Book dentist", "Call the clinic");
  forget();

  const { context, page } = await ownerPage(browser);
  await openAsk(page);
  await typeAndAsk(page, Q_MARCH);
  await expect(sourcesList(page)).toBeVisible({ timeout: 5000 });
  await button(sourcesList(page), "Renew domain").click();

  await expect(button(sectionsNav(page), "Tasks")).toHaveAttribute("aria-current", "page");
  await expect(askScreen(page)).toBeHidden();
  const details = taskDetails(page);
  await expect(details).toHaveCount(1);
  await expect(details).toBeVisible();
  await expect(details.getByRole("heading", { level: 4, name: "Renew domain", exact: true })).toBeVisible();
  await expect(details).toContainText("Priority: Urgent");
  await expect(details).toContainText("Due: 20 Dec 2026");
  await expect(details).toContainText("Points: 3");
  await expect(details).toContainText("admin");
  await expect(details.getByRole("region", { name: "Description", exact: true })).toContainText(DESC_MARCH);
  const column = columnsList(page).locator(":scope > li").filter({ has: page.getByRole("heading", { level: 3, name: "In progress", exact: true }) });
  await expect(column.getByRole("group", { name: "Task details", exact: true })).toHaveCount(1);
  // Shown opened, not being edited, and the other task stays closed.
  await expect(button(details, "Edit task")).toBeVisible();
  await expect(page.getByText("Change task", { exact: true })).toHaveCount(0);
  // No error text on the Tasks screen, and nothing above the board's columns (live regions are not asserted).
  for (const text of ["could not be", "unavailable", "No longer available"]) {
    await expect(page.getByText(text, { exact: false })).toHaveCount(0);
  }
  const above = await columnsList(page).evaluate((list) => {
    const isLive = (el: Element): boolean =>
      el.matches('[aria-live], [role="status"], [role="alert"], [id^="DndLiveRegion"], [id^="DndDescribedBy"], next-route-announcer') ||
      el.querySelector('[aria-live], [role="status"], [role="alert"]') !== null;
    const found: string[] = [];
    for (let node: Element | null = list; node !== null && node.tagName !== "MAIN"; node = node.parentElement) {
      for (let sib = node.previousElementSibling; sib !== null; sib = sib.previousElementSibling) {
        if (!isLive(sib) && !sib.matches("h1, h2, h3, header") && (sib.textContent ?? "").trim() !== "" && sib.querySelector("[data-task-toolbar], button") === null) found.push((sib.textContent ?? "").trim().slice(0, 60));
      }
    }
    return found;
  });
  expect(above, "no message above the board's columns").toEqual([]);
  // The leave guard: onOpenTask of AdminPanel.tsx goes through guard.confirmLeave( (D-19).
  const adminSource = read("src/app/components/admin/AdminPanel.tsx");
  const start = adminSource.indexOf("onOpenTask");
  expect(start, "onOpenTask is in AdminPanel.tsx").toBeGreaterThanOrEqual(0);
  const defIndex = adminSource.search(/(const|function)\s+(onOpenTask|openTask)\b|onOpenTask\s*[=:(]/);
  const body = adminSource.slice(defIndex >= 0 ? defIndex : start, (defIndex >= 0 ? defIndex : start) + 600);
  expect(body, "onOpenTask calls guard.confirmLeave(").toContain("guard.confirmLeave(");
  await expect(columnsList(page)).toBeVisible();
  await context.close();
});

const saveTaskChat = async (request: APIRequestContext, question: string, sources: unknown[]): Promise<string> => {
  const saved = await ownerSend(request, "POST", CHATS_API, {
    turn: { question, courses: [] as string[], status: "answered", answer: "From your notes: renew in May", sources },
  });
  expect(saved.status, "chat save status").toBe(200);
  return (saved.json as { id: string }).id;
};

test("E2E-24: a reopened chat shows its task source with a button while the task exists and as gone after it is deleted", async ({ browser, request }) => {
  freshState();
  const taskId = await makeTask(request, "Renew domain", "Renew in May");
  const question = "When is the renewal due?";
  await saveTaskChat(request, question, [{ id: taskId, title: "Renew domain", kind: "task" }]);

  const reopen = async (): Promise<{ context: BrowserContext; page: Page }> => {
    const opened = await ownerPage(browser);
    await openAsk(opened.page);
    await pastButton(opened.page).click();
    await button(pastList(opened.page), question).click();
    await expect(chatItems(opened.page)).toHaveCount(1);
    return opened;
  };

  const live = await reopen();
  const liveSources = sourcesListIn(chatItems(live.page).first());
  await expect(liveSources.getByRole("listitem")).toHaveCount(1);
  await expect(button(liveSources, "Renew domain")).toBeVisible();
  await expect(liveSources).toContainText("Task");
  await expect(liveSources).not.toContainText("No longer available");
  await live.context.close();

  const removed = await ownerSend(request, "DELETE", TASKS_API + "?id=" + encodeURIComponent(taskId));
  expect(removed.status).toBe(200);

  const gone = await reopen();
  const goneSources = sourcesListIn(chatItems(gone.page).first());
  await expect(goneSources.getByRole("listitem")).toHaveCount(1);
  await expect(goneSources).toContainText("Renew domain");
  await expect(goneSources).toContainText("Task");
  await expect(goneSources).toContainText("No longer available");
  await expect(goneSources.getByRole("button")).toHaveCount(0);
  await gone.context.close();
});

test("E2E-25: with the search service down a changed task shows the unavailable alert, keeps the question and answers once it is back", async ({ browser, request }) => {
  freshState();
  await makeTask(request, "Renew domain", DESC_MARCH);
  forget();
  const { context, page } = await ownerPage(browser);
  await openAsk(page);

  await questionBox(page).fill(Q_MARCH);
  mark(EMBED_DIR, "down", "");
  await askButton(page).click();
  await expect(screenAlert(page)).toHaveText(UNAVAILABLE, { timeout: 5000 });
  await expect(answerRegion(page)).toHaveCount(0);
  await expect(questionBox(page)).toHaveValue(Q_MARCH);
  await expect(askButton(page)).toBeEnabled();

  unmark(EMBED_DIR, "down");
  await askButton(page).click();
  await expect(answerRegion(page)).toContainText(DESC_MARCH, { timeout: 5000 });
  await expect(button(sourcesList(page), "Renew domain")).toBeVisible();
  await expect(sourcesList(page)).toContainText("Task");
  await context.close();
});

test("E2E-26: a 200 character task title wraps inside a 375 px screen and Task is readable, in both themes", async ({ browser }) => {
  freshState();
  const title = ("Renew the domain registration for the portfolio site and check the invoice " + "from the registrar before ".repeat(6)).slice(0, 199) + "z";
  expect(title).toHaveLength(200);
  for (const theme of ["light", "dark"] as const) {
    const { context, page } = await ownerPage(browser, 375, { light: true });
    await feedSources(page, [{ id: "t1", title, kind: "task" }]);
    await openAsk(page, 375);
    await setTheme(page, theme);
    await typeAndAsk(page, "A question");

    const row = sourceItems(page).first();
    const titleButton = row.getByRole("button");
    const label = row.getByText("Task", { exact: true });
    await expect(row, `row (${theme})`).toBeVisible({ timeout: 5000 });
    await expect(titleButton, `button (${theme})`).toBeVisible();
    await expect(label, `label (${theme})`).toBeVisible();
    expect(await label.evaluate((el) => el.closest("button") === null), `Task is outside the button (${theme})`).toBe(true);

    expect(await page.evaluate(() => document.documentElement.scrollWidth), `page width (${theme})`).toBeLessThanOrEqual(375);
    const box = await row.boundingBox();
    expect(box, `row has a box (${theme})`).not.toBeNull();
    const b = box as { x: number; width: number };
    expect(b.x, `row left edge (${theme})`).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width, `row right edge (${theme})`).toBeLessThanOrEqual(375);
    const widths = await row.evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth }));
    expect(widths.scroll, `the row does not overflow its box (${theme})`).toBeLessThanOrEqual(widths.client);

    const wrap = await titleButton.evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      const style = getComputedStyle(el);
      const fontSize = parseFloat(style.fontSize);
      const lineHeight = style.lineHeight === "normal" ? fontSize * 1.5 : parseFloat(style.lineHeight);
      return { rects: range.getClientRects().length, height: range.getBoundingClientRect().height, lineHeight, text: el.textContent ?? "" };
    });
    expect(wrap.text, `the whole title is in the button (${theme})`).toBe(title);
    expect(wrap.rects >= 2 || wrap.height > 1.8 * wrap.lineHeight, `the title wraps over at least two lines (${theme})`).toBe(true);

    const measured = await label.evaluate((el) => {
      const style = getComputedStyle(el);
      const toRgb = (css: string): [number, number, number] => {
        const canvas = document.createElement("canvas");
        canvas.width = 1;
        canvas.height = 1;
        const ctx = canvas.getContext("2d");
        if (ctx === null) return [0, 0, 0];
        ctx.fillStyle = css;
        ctx.fillRect(0, 0, 1, 1);
        const d = ctx.getImageData(0, 0, 1, 1).data;
        return [d[0], d[1], d[2]];
      };
      const luminance = ([r, g, bl]: [number, number, number]): number => {
        const lin = (v: number): number => {
          const c = v / 255;
          return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
        };
        return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(bl);
      };
      let background = "rgb(255, 255, 255)";
      for (let node: Element | null = el.parentElement; node !== null; node = node.parentElement) {
        const value = getComputedStyle(node).backgroundColor;
        if (value !== "rgba(0, 0, 0, 0)" && value !== "transparent") {
          background = value;
          break;
        }
      }
      const a = luminance(toRgb(style.color));
      const c = luminance(toRgb(background));
      return { ratio: (Math.max(a, c) + 0.05) / (Math.min(a, c) + 0.05) };
    });
    expect(measured.ratio, `Task contrast ratio (${theme})`).toBeGreaterThanOrEqual(4.5);
    expect((await page.locator("html").getAttribute("data-theme")) ?? "light", `theme (${theme})`).toBe(theme);
    await context.close();
  }
});

test("E2E-27: opening the Ask area and then Tasks from a source adds no ask or search request, the same task requests as the menu, and no write", async ({ browser, request }) => {
  freshState();
  await makeTask(request, "Renew domain", DESC_MARCH);
  // Apply the existing done-column default once, so the snapshot below is taken after its single write.
  const doneRead = await ownerSend(request, "GET", DONE_API);
  expect(doneRead.status).toBe(200);
  forget();

  const watch = (page: Page): string[] => {
    const seen: string[] = [];
    page.on("request", (req) => {
      const url = new URL(req.url());
      if (url.pathname.startsWith("/api/")) seen.push(req.method() + " " + url.pathname + url.search);
    });
    return seen;
  };
  const settle = async (page: Page): Promise<void> => {
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(600);
    await page.waitForLoadState("networkidle");
  };
  const isTaskSearch = (entry: string): boolean => entry.includes("/api/admin/tasks") && entry.includes("search");
  // The notes list and its searching status are read by the Knowledge base itself; only the ask route and a task-search address are barred.
  const isAskOrSearch = (entry: string): boolean => entry.includes("/api/admin/study-notes/ask/") || isTaskSearch(entry);
  const taskRequests = (entries: string[]): string[] =>
    Array.from(new Set(entries.filter((entry) => entry.includes("/api/admin/tasks")))).sort();

  // From a source.
  const a = await ownerPage(browser);
  const seenA = watch(a.page);
  await openAsk(a.page);
  await settle(a.page);
  expect(seenA.filter(isAskOrSearch), "opening Ask makes no ask or search request").toEqual([]);
  await typeAndAsk(a.page, Q_MARCH);
  await expect(sourcesList(a.page)).toBeVisible({ timeout: 5000 });
  await settle(a.page);
  const dbBefore = readDbText();
  const mark1 = seenA.length;
  await button(sourcesList(a.page), "Renew domain").click();
  await expect(taskDetails(a.page)).toBeVisible();
  await settle(a.page);
  const afterPress = seenA.slice(mark1);
  expect(afterPress.filter(isAskOrSearch), "pressing the source makes no ask or search request").toEqual([]);
  expect(readDbText(), "the stand-in database file is unchanged").toBe(dbBefore);
  const fromSource = taskRequests(afterPress);
  await a.context.close();

  // From the side menu.
  const b = await ownerPage(browser);
  const seenB = watch(b.page);
  await expect(b.page.getByRole("heading", { level: 2, name: "Overview", exact: true })).toBeVisible();
  await settle(b.page);
  const mark2 = seenB.length;
  await button(sectionsNav(b.page), "Tasks").click();
  await expect(columnsList(b.page)).toBeVisible();
  await settle(b.page);
  const afterMenu = seenB.slice(mark2);
  expect(afterMenu.filter(isAskOrSearch)).toEqual([]);
  const fromMenu = taskRequests(afterMenu);
  expect(readDbText(), "the menu path writes nothing either").toBe(dbBefore);
  await b.context.close();

  expect(fromMenu.length, "Tasks reads its tasks").toBeGreaterThan(0);
  expect(fromSource).toEqual(fromMenu);
});

test("E2E-28: the browser files hold the task names and none of the forbidden ones", async () => {
  const ask = read("src/lib/admin/ask.ts");
  const client = read("src/lib/admin/askClient.ts");
  const panel = askPanelSource();
  const knowledge = read("src/app/components/admin/KnowledgeBase.tsx");
  const admin = read("src/app/components/admin/AdminPanel.tsx");
  const board = read("src/app/components/admin/TaskBoard.tsx");
  const thread = read("src/app/components/admin/ChatThread.tsx");

  const has = (name: string, text: string, needed: string[]): void => {
    for (const item of needed) expect(text, `${name} holds ${item}`).toContain(item);
  };
  const lacks = (name: string, text: string, forbidden: string[]): void => {
    for (const item of forbidden) expect(text, `${name} holds no ${item}`).not.toContain(item);
  };

  has("ask.ts", ask, ["isTaskSource", "TASK_SOURCE_LABEL", '"Task"']);
  has("askClient.ts", client, ["fetch("]);
  has("the Ask panel files", panel, ["onOpenTask", "TASK_SOURCE_LABEL"]);
  has("ChatThread.tsx", thread, ["onOpenTask", "TASK_SOURCE_LABEL", "isTaskSource"]);
  has("KnowledgeBase.tsx", knowledge, ["onOpenTask"]);
  has("AdminPanel.tsx", admin, ["onOpenTask", "taskRequest"]);
  lacks("AdminPanel.tsx", admin, ["lib/server", "lib/auth", "next-auth", "postgres", "server-only"]);
  has("TaskBoard.tsx", board, ["openTaskId"]);

  const files: [string, string][] = [
    ["ask.ts", ask],
    ["askClient.ts", client],
    ["the Ask panel files", panel],
    ["KnowledgeBase.tsx", knowledge],
  ];
  for (const [name, text] of files) {
    if (name !== "askClient.ts") lacks(name, text, ["fetch("]);
    lacks(name, text, [
      "localStorage",
      "sessionStorage",
      "indexedDB",
      "document.cookie",
      "console.",
      "lib/server",
      "server-only",
      "https://",
      "rgb(",
      "hsl(",
      "dark:",
      "maxLength",
      "dangerouslySetInnerHTML",
      "<select",
    ]);
    expect(text, `${name} holds no hex colour`).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    lacks(name, text.toLowerCase(), ["anthropic", "deepinfra"]);
  }
});

// ---- Step 5: the standing documents (E2E-29; E2E-30 is manual and has no test) ----

test("E2E-29: the standing documents state the new storage and the amended rule", async () => {
  const claude = read("CLAUDE.md");
  const reference = read("Reference.md");
  const overview = read("docs/features/OVERVIEW.md");
  const lines = claude.split("\n");

  const route = lines.filter((line) => line.includes("/api/admin/study-notes/ask/") && line.includes("src/app/api/admin/study-notes/ask/route.ts"));
  expect(route.length, "one Routes row of the ask route").toBe(1);
  for (const word of ["optional course", "never stored", "blog posts", "drafts", "tasks"]) expect(route[0], `the ask row holds ${word}`).toContain(word);

  const storage = lines.filter((line) => line.startsWith("**Content storage.**"));
  expect(storage.length, "one Content storage line").toBe(1);
  const paragraph = storage[0];
  expect(paragraph.split("task_search_parts").length - 1, "task_search_parts once").toBe(1);
  const myTasks = paragraph.indexOf("The My tasks card");
  const sentence = paragraph.indexOf("task_search_parts");
  const push = paragraph.indexOf("The push subscriptions are stored in Supabase");
  expect(myTasks, "The My tasks card is there").toBeGreaterThan(-1);
  expect(sentence, "the new sentence follows The My tasks card").toBeGreaterThan(myTasks);
  expect(push, "the push sentence follows the new sentence").toBeGreaterThan(sentence);
  expect(paragraph.slice(myTasks), "no /api/ from The My tasks card to the end").not.toContain("/api/");
  expect(claude).toContain("The site reads twelve settings by name");
  expect(paragraph.split("except for Ask, as set out above").length - 1, "three amended sentences").toBe(3);
  expect(paragraph).not.toContain("not sent to any outside service in this slice");

  const starts = [
    "The task points estimate",
    "The task finish date",
    "A task's Repeats choice",
    "The task sprints are stored",
    "The task links are stored",
  ];
  for (const start of starts) {
    const from = paragraph.indexOf(start);
    expect(from, `${start} is there`).toBeGreaterThan(-1);
    const next = paragraph.slice(from + start.length).search(/\. (The |A task's )/);
    const body = next === -1 ? paragraph.slice(from) : paragraph.slice(from, from + start.length + next);
    expect(body, `${start} sentence is not amended`).not.toContain("except for Ask");
    expect(body, `${start} sentence still says not sent`).toContain("not sent to any outside service");
  }

  for (const word of ["taskSearchStore.ts", "readyTaskSearch", "includeTasks", "task_search_parts", "onOpenTask", "openTaskId"]) {
    expect(reference, `Reference.md holds ${word}`).toContain(word);
  }
  const refLines = reference.split("\n");
  const post = refLines.findIndex((line) => line.startsWith("| Post search parts |"));
  expect(post, "the Post search parts row").toBeGreaterThan(-1);
  expect(refLines[post + 1].startsWith("| Task search parts |"), "Task search parts directly after Post search parts").toBe(true);
  expect(refLines.filter((line) => line.startsWith("Ask from tasks: ")).length, "one Ask from tasks line").toBe(1);

  const item = overview.split("\n").find((line) => line.startsWith("10. Owner ruling"));
  expect(item, "OVERVIEW item 10").toBeDefined();
  expect(item).toContain("task");
  expect(item).toContain("[human: intent §4]");

  for (const [name, text] of [["CLAUDE.md", claude], ["Reference.md", reference], ["OVERVIEW.md", overview]] as const) {
    for (const bad of ["prerendered", "at build time", "content/blog", "five settings"]) expect(text, `${name} holds no ${bad}`).not.toContain(bad);
    expect(text, `${name} holds no setting written with a value`).not.toMatch(/\b(AUTH_SECRET|AUTH_GOOGLE_ID|AUTH_GOOGLE_SECRET|ADMIN_EMAIL|POSTGRES_URL|SUPABASE_URL|SUPABASE_SERVICE_ROLE_KEY|DEEPINFRA_API_KEY|ANTHROPIC_API_KEY|VAPID_PUBLIC_KEY)=/);
  }
});

// E2E-30 is manual (on SIT, real services); see spec Section 4. It has no test.
