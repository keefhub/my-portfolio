import { spawnSync } from "node:child_process";
import path from "node:path";
import fs from "node:fs";
import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";
import { closeOpenTask } from "./taskModal";
import { toTheme as sharedToTheme } from "./support/theme";

const MOVED_BOARD_FILES = ["useTaskBoard.ts", "useBoardSprints.ts", "useTaskDetailData.ts", "useBoardFocus.ts", "useLockedAction.ts", "BoardColumn.tsx", "TaskPanel.tsx", "BoardConfirms.tsx", "NameForm.tsx", "boardTypes.ts", "bindNode.ts"].map((f) => "src/app/components/admin/" + f);

test.describe.configure({ mode: "default" });

// The tests of this file share one stand-in database file, so every test starts with dbReset().

const STAND_IN_PREFIX = "stand-in:";
const afterPrefix = (value: string): string => (value.startsWith(STAND_IN_PREFIX) ? value.slice(STAND_IN_PREFIX.length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");

const PANEL = "/bright-warm-greenhouse/";
const API = "/api/admin/tasks/";
const COLUMNS = "/api/admin/tasks/columns/";
const CHECK = "/api/admin/tasks/checklist/";
const TAGS = "/api/admin/tasks/tags/";
const GONE = "99999999-9999-4999-8999-999999999999";

const SESSION_COOKIE = "authjs.session-token";
type Claims = { sub: string; email: string; name: string; emailVerified: boolean };
const setting = (name: string): string => process.env[name] ?? "";
const OWNER = (): Claims => ({ sub: "owner-1", email: setting("ADMIN_EMAIL"), name: "Owner Test", emailVerified: true });
const OTHER = (): Claims => ({ sub: "other-1", email: "mallory@example.test", name: "Mallory Intruder", emailVerified: true });

async function tokenOf(claims: Claims): Promise<string> {
  return encode({ token: { ...claims }, secret: setting("AUTH_SECRET"), salt: SESSION_COOKIE, maxAge: 3600 });
}
const cookieOf = async (claims: Claims): Promise<string> => SESSION_COOKIE + "=" + (await tokenOf(claims));
const ownerCookie = (): Promise<string> => cookieOf(OWNER());
const otherCookie = (): Promise<string> => cookieOf(OTHER());

function readDbFile(): Record<string, unknown> {
  if (DB_FILE === "" || !fs.existsSync(DB_FILE)) return {};
  const text = fs.readFileSync(DB_FILE, "utf8");
  return text === "" ? {} : (JSON.parse(text) as Record<string, unknown>);
}
function writeDbFile(content: Record<string, unknown>): void {
  fs.writeFileSync(DB_FILE, JSON.stringify(content));
}
function dbReset(): void {
  expect(DB_FILE, "the test run sets POSTGRES_URL to a stand-in").not.toBe("");
  fs.rmSync(DB_FILE, { force: true });
}
function dbSetFlag(key: string): void {
  const content = readDbFile();
  content[key] = true;
  writeDbFile(content);
}
function dbUnsetFlag(key: string): void {
  const content = readDbFile();
  delete content[key];
  writeDbFile(content);
}
const dbBreak = (): void => dbSetFlag("unreachable");
const dbFix = (): void => dbUnsetFlag("unreachable");
const dbMark = (): void => dbSetFlag("tasksUnreachable");
const dbUnmark = (): void => dbUnsetFlag("tasksUnreachable");

// Leave no switch behind.
test.afterEach(() => {
  if (DB_FILE !== "" && fs.existsSync(DB_FILE)) {
    dbUnsetFlag("unreachable");
    dbUnsetFlag("tasksUnreachable");
    dbUnsetFlag("taskNotesUnreachable");
    dbUnsetFlag("taskNotesNow");
  }
});

type Reply = { status: number; text: string; json: unknown; headers: Record<string, string> };

async function send(
  request: APIRequestContext,
  cookie: string | null,
  method: string,
  url: string,
  data?: unknown,
  raw?: string,
): Promise<Reply> {
  const headers: Record<string, string> = {};
  if (cookie !== null) headers.cookie = cookie;
  let body: string | undefined;
  if (raw !== undefined) {
    body = raw;
    headers["content-type"] = "application/json";
  } else if (data !== undefined) {
    body = JSON.stringify(data);
    headers["content-type"] = "application/json";
  }
  const res = await request.fetch(url, { method, headers, data: body, maxRedirects: 0 });
  const text = await res.text();
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status(), text, json, headers: res.headers() };
}

type Task = { id: string; columnId: string; title: string; description: string; priority: string; dueDate: string | null };
type Column = { id: string; name: string };
const tasksOf = (reply: Reply): Task[] => (reply.json as { tasks: Task[] } | null)?.tasks ?? [];
const taskOf = (reply: Reply): Task => (reply.json as { task: Task }).task;

type ColumnIds = { TODO: string; PROG: string; DONE: string };
async function columnIds(request: APIRequestContext, owner: string): Promise<ColumnIds> {
  const reply = await send(request, owner, "GET", COLUMNS);
  expect(reply.status).toBe(200);
  const columns = (reply.json as { columns: Column[] }).columns;
  const id = (name: string): string => {
    const found = columns.find((c) => c.name === name);
    expect(found, name).toBeDefined();
    return found!.id;
  };
  return { TODO: id("To do"), PROG: id("In progress"), DONE: id("Done") };
}

async function postTask(
  request: APIRequestContext,
  owner: string,
  columnId: string,
  title: string,
  description: string,
  priority: string,
  dueDate: string | null,
): Promise<Task> {
  const reply = await send(request, owner, "POST", API, { columnId, title, description, priority, dueDate });
  expect(reply.status).toBe(200);
  return taskOf(reply);
}

const baseUrlOf = (): string => String(test.info().project.use.baseURL ?? "http://localhost:3100");

async function newOwnerContext(
  browser: Browser,
  width: number,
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
  return { context, page };
}

const screenOf = (page: Page): Locator => page.locator('section[aria-label="Tasks board"]');
const listOf = (page: Page): Locator => screenOf(page).getByRole("list", { name: "Columns" });
const itemOf = (page: Page, name: string): Locator =>
  listOf(page).getByRole("listitem").filter({ has: page.getByRole("heading", { level: 3, name, exact: true }) });
const btn = (scope: Locator | Page, name: string): Locator => scope.getByRole("button", { name, exact: true });
const adminMenu = (page: Page): Locator => page.getByRole("navigation", { name: "Admin sections" });
const mainBar = (page: Page): Locator => page.getByRole("navigation", { name: "Main sections" });
const sheetOf = (page: Page): Locator => page.getByRole("dialog", { name: "All sections" });
const tasksIn = (page: Page, column: string): Locator => itemOf(page, column).getByRole("list", { name: `Tasks in ${column}` });
const cardButtons = (page: Page, column: string): Locator => tasksIn(page, column).getByRole("button");
const cardsIn = (page: Page, column: string): Locator => tasksIn(page, column).getByRole("listitem");
const detailsOf = (page: Page, column: string): Locator => itemOf(page, column).getByRole("group", { name: "Task details" });
const confirmOf = (page: Page, column: string): Locator =>
  itemOf(page, column).getByRole("group", { name: "Confirm delete", exact: true });
const statusOf = (page: Page, text: string): Locator => screenOf(page).getByText(text, { exact: true });

async function openTasks(page: Page, width: number): Promise<void> {
  await page.goto(PANEL);
  if (width >= 1000) {
    await btn(adminMenu(page), "Tasks").click();
  } else {
    await btn(mainBar(page), "Menu").click();
    await btn(sheetOf(page), "Tasks").click();
  }
  await expect(screenOf(page)).toBeVisible();
}
async function reopen(page: Page): Promise<void> {
  await page.reload();
  await btn(adminMenu(page), "Tasks").click();
  await expect(screenOf(page)).toBeVisible();
}
async function toTheme(page: Page, theme: "light" | "dark"): Promise<void> {
  // An open task is a modal over the toggle: close it only when the toggle will really switch.
  if ((await page.getByRole("button", { name: `Switch to ${theme} mode`, exact: true }).count()) > 0) await closeOpenTask(page);
  await sharedToTheme(page, theme);
}
const pageWidth = (page: Page): Promise<number> => page.evaluate(() => document.documentElement.scrollWidth);

// A copy of `contrastOf` in e2e/add-tasks-to-board.spec.ts (it is not exported there).
async function contrastOf(locator: Locator): Promise<number> {
  return await locator.first().evaluate((el): number => {
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    const ctx = canvas.getContext("2d", { willReadFrequently: true }) as CanvasRenderingContext2D;
    const rgba = (c: string): [number, number, number, number] => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = "#000";
      ctx.fillStyle = c;
      ctx.fillRect(0, 0, 1, 1);
      const d = ctx.getImageData(0, 0, 1, 1).data;
      return [d[0], d[1], d[2], d[3] / 255];
    };
    const over = (top: number[], bottom: number[]): [number, number, number, number] => {
      const a = top[3] + bottom[3] * (1 - top[3]);
      if (a === 0) return [0, 0, 0, 0];
      return [0, 1, 2].map((i) => (top[i] * top[3] + bottom[i] * bottom[3] * (1 - top[3])) / a).concat([a]) as [
        number,
        number,
        number,
        number,
      ];
    };
    const chain: Element[] = [];
    for (let n: Element | null = el; n; n = n.parentElement) chain.push(n);
    let bg: [number, number, number, number] = [255, 255, 255, 1];
    for (const node of chain.reverse()) bg = over(rgba(getComputedStyle(node).backgroundColor), bg);
    const fg = over(rgba(getComputedStyle(el).color), bg);
    const lum = (c: number[]): number => {
      const [r, g, b] = c.slice(0, 3).map((v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const l1 = lum(fg);
    const l2 = lum(bg);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  });
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const TODO_COLUMN = "To do";
const openCard = async (page: Page, title: string, column: string = TODO_COLUMN): Promise<void> => {
  await closeOpenTask(page);
  await cardButtons(page, column).filter({ hasText: title }).click();
};
const rightEdge = (locator: Locator): Promise<number> =>
  locator.first().evaluate((el) => el.getBoundingClientRect().right);

// New fixtures of this feature.
const NOTES = "/api/admin/tasks/notes/";
const dbMarkNotes = (): void => dbSetFlag("taskNotesUnreachable");
const dbUnmarkNotes = (): void => dbUnsetFlag("taskNotesUnreachable");
function dbSetClock(iso: string): void {
  const content = readDbFile();
  content.taskNotesNow = iso;
  writeDbFile(content);
}
const dbClearClock = (): void => dbUnsetFlag("taskNotesNow");

type Note = { id: string; taskId: string; text: string; date: string; edited: boolean };
async function postNote(request: APIRequestContext, owner: string, taskId: string, text: string): Promise<Note> {
  const reply = await send(request, owner, "POST", NOTES, { taskId, text });
  expect(reply.status).toBe(200);
  return (reply.json as { note: Note }).note;
}
const notesOf = (reply: Reply): Note[] => (reply.json as { notes: Note[] }).notes;
const notesGroup = (page: Page, column: string): Locator =>
  detailsOf(page, column).getByRole("group", { name: "Dated notes", exact: true });
const noteList = (group: Locator): Locator => group.getByRole("list", { name: "Notes newest first", exact: true });
const noteRows = (group: Locator): Locator => noteList(group).getByRole("listitem");
const noteTexts = (group: Locator): Promise<string[]> => noteList(group).locator("li > p").allTextContents();
const noteDates = (group: Locator): Promise<string[]> => noteList(group).locator("li time").allTextContents();
const noteField = (group: Locator): Locator => group.getByRole("textbox", { name: "New note", exact: true });
const noteAlert = (group: Locator): Locator => group.getByRole("alert");
const noteEditForm = (group: Locator): Locator => group.getByRole("form", { name: "Change note", exact: true });
const noteConfirm = (group: Locator): Locator => group.getByRole("group", { name: "Confirm note deletion", exact: true });

// Referenced so the shared fixtures stay available to the later steps' tests without lint noise.
void [
  GONE, otherCookie, columnIds, postTask, tasksOf, dbBreak, dbFix, dbMark, dbUnmark, newOwnerContext, openTasks, reopen,
  toTheme, pageWidth, contrastOf, listOf, tasksIn, cardsIn, cardButtons, detailsOf, confirmOf, statusOf, adminMenu,
  mainBar, sheetOf, btn, CHECK, COLUMNS, TAGS, API, PANEL, ownerCookie, send, dbReset, UUID, openCard, rightEdge, NOTES,
  dbMarkNotes, dbUnmarkNotes, dbSetClock, dbClearClock, postNote, notesOf, notesGroup, noteList, noteRows, noteTexts,
  noteDates, noteField, noteAlert, noteEditForm, noteConfirm,
];

test("E2E-06: the migration holds exactly the three statements and they match the first-use SQL", () => {
  const dir = path.join(process.cwd(), "supabase", "migrations");
  const files = fs.readdirSync(dir).filter((name) => /^\d{14}_task_notes\.sql$/.test(name));
  expect(files).toHaveLength(1);
  expect(files[0] > "20261208040000_task_checklist_items.sql").toBe(true);

  const raw = fs.readFileSync(path.join(dir, files[0]), "utf8");
  const collapse = (text: string): string => text.replace(/\s+/g, " ").trim();
  const lower = collapse(raw).toLowerCase();
  for (const phrase of [
    "create table if not exists task_notes",
    "references tasks (id) on delete cascade",
    "check (char_length(body) between 1 and 5000)",
    "create index if not exists task_notes_task_id",
  ]) {
    expect(lower, phrase).toContain(phrase);
  }
  expect(lower.split("enable row level security").length - 1).toBe(1);

  const code = raw
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("--"))
    .join("\n");
  const codeCollapsed = collapse(code);
  const withoutCascade = codeCollapsed.toLowerCase().replace(/on delete cascade/g, "");
  for (const word of ["drop ", "delete ", "truncate", "insert ", "create extension"]) {
    expect(withoutCascade, word).not.toContain(word);
  }
  const statements = codeCollapsed
    .split(";")
    .map((s) => s.trim())
    .filter((s) => s !== "");
  expect(statements).toHaveLength(3);

  const sqlPath = path.join(process.cwd(), "src", "lib", "server", "taskNoteSql.ts");
  expect(fs.existsSync(sqlPath), "src/lib/server/taskNoteSql.ts exists").toBe(true);
  const sqlText = collapse(fs.readFileSync(sqlPath, "utf8"));
  for (const statement of statements) {
    expect(sqlText, statement).toContain(statement);
  }
});

const byNote = (id: string): string => NOTES + "?id=" + encodeURIComponent(id);
const listNotes = async (request: APIRequestContext, owner: string): Promise<Note[]> => {
  const reply = await send(request, owner, "GET", NOTES);
  expect(reply.status).toBe(200);
  return notesOf(reply);
};
const shape = (note: Note): unknown[] => [note.text, note.taskId, note.date, note.edited];

test("E2E-01: the notes route lists, adds and checks the text of a note", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  const A = await postTask(request, owner, ids.TODO, "Renew passport", "", "medium", null);

  const first = await send(request, owner, "GET", NOTES);
  expect(first.status).toBe(200);
  expect(first.json).toEqual({ notes: [] });
  expect(first.headers["cache-control"] ?? "").toContain("no-store");

  dbSetClock("2026-12-08T04:00:00.000Z");
  const p1 = await send(request, owner, "POST", NOTES, { taskId: A.id, text: "  Office closes at 5pm  " });
  expect(p1.status).toBe(200);
  const n1 = (p1.json as { note: Note }).note;
  expect(n1).toEqual({ id: expect.stringMatching(UUID), taskId: A.id, text: "Office closes at 5pm", date: "2026-12-08", edited: false });
  expect(Object.keys(n1).sort()).toEqual(["date", "edited", "id", "taskId", "text"]);
  const p2 = await send(request, owner, "POST", NOTES, { taskId: A.id, text: "Office closes at 5pm" });
  expect(p2.status).toBe(200);
  const n2 = (p2.json as { note: Note }).note;
  expect(n2.text).toBe("Office closes at 5pm");
  expect(n2.id).not.toBe(n1.id);
  const p3 = await send(request, owner, "POST", NOTES, { taskId: A.id, text: "\n  Line one\nLine two\n\n  Line four  \n" });
  expect(p3.status).toBe(200);
  const n3 = (p3.json as { note: Note }).note;
  expect(n3.text).toBe("Line one\nLine two\n\n  Line four");

  const a5000 = await send(request, owner, "POST", NOTES, { taskId: A.id, text: "a".repeat(5000) });
  expect(a5000.status).toBe(200);
  const aBad = await send(request, owner, "POST", NOTES, { taskId: A.id, text: "a".repeat(5001) });
  expect([aBad.status, aBad.json]).toEqual([400, { error: "text-too-long" }]);
  const e5000 = await send(request, owner, "POST", NOTES, { taskId: A.id, text: "😀".repeat(5000) });
  expect(e5000.status).toBe(200);
  const eBad = await send(request, owner, "POST", NOTES, { taskId: A.id, text: "😀".repeat(5001) });
  expect([eBad.status, eBad.json]).toEqual([400, { error: "text-too-long" }]);

  const cases: Array<{ data?: unknown; raw?: string; expected: unknown }> = [
    { data: { taskId: A.id, text: "" }, expected: { error: "text-required" } },
    { data: { taskId: A.id, text: "   \n  " }, expected: { error: "text-required" } },
    { data: { taskId: A.id, text: "Bad\u0000Note" }, expected: { error: "text-bad-character" } },
    { data: { taskId: A.id }, expected: { error: "invalid" } },
    { data: { taskId: A.id, text: "x", date: "2020-01-01" }, expected: { error: "invalid" } },
    { data: { taskId: A.id, text: 5 }, expected: { error: "invalid" } },
    { data: { taskId: 5, text: "x" }, expected: { error: "invalid" } },
    { data: { taskId: "not-a-uuid", text: "x" }, expected: { error: "invalid" } },
    { raw: "not json", expected: { error: "invalid" } },
    { data: [], expected: { error: "invalid" } },
  ];
  for (const c of cases) {
    const reply = await send(request, owner, "POST", NOTES, c.data, c.raw);
    expect([reply.status, reply.json], JSON.stringify(c)).toEqual([400, c.expected]);
    expect(await listNotes(request, owner), JSON.stringify(c)).toHaveLength(5);
  }

  const gone = await send(request, owner, "POST", NOTES, { taskId: GONE, text: "Valid" });
  expect([gone.status, gone.json]).toEqual([404, { error: "not-found" }]);

  const last = await listNotes(request, owner);
  expect(last).toHaveLength(5);
  expect(last.every((n) => n.taskId === A.id && n.date === "2026-12-08" && n.edited === false)).toBe(true);
  expect(last.map((n) => n.id)).toEqual([
    (e5000.json as { note: Note }).note.id,
    (a5000.json as { note: Note }).note.id,
    n3.id,
    n2.id,
    n1.id,
  ]);
});

test("E2E-02: the notes route changes and deletes a note and never changes a task", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  const A = await postTask(request, owner, ids.TODO, "Renew passport", "", "medium", null);
  const B = await postTask(request, owner, ids.TODO, "File taxes", "", "medium", null);
  dbSetClock("2026-12-08T04:00:00.000Z");
  const n1 = await postNote(request, owner, A.id, "Office closes at 5pm");
  dbSetClock("2026-12-09T04:00:00.000Z");
  const n2 = await postNote(request, owner, A.id, "Bring the old passport");
  const n3 = await postNote(request, owner, B.id, "Other");
  const copyX = await send(request, owner, "GET", API);
  expect(copyX.status).toBe(200);

  const c1 = await send(request, owner, "PUT", byNote(n1.id), { text: "  Office closes at 4pm on Fridays  " });
  expect([c1.status, c1.json]).toEqual([
    200,
    { note: { id: n1.id, taskId: A.id, text: "Office closes at 4pm on Fridays", date: "2026-12-08", edited: true } },
  ]);
  const c2 = await send(request, owner, "PUT", byNote(n1.id), { text: "Office closes at 4pm on Fridays" });
  expect([c2.status, c2.json]).toEqual([
    200,
    { note: { id: n1.id, taskId: A.id, text: "Office closes at 4pm on Fridays", date: "2026-12-08", edited: true } },
  ]);
  const c3 = await send(request, owner, "PUT", byNote(n2.id), { text: "Bring the old passport" });
  expect([c3.status, c3.json]).toEqual([
    200,
    { note: { id: n2.id, taskId: A.id, text: "Bring the old passport", date: "2026-12-09", edited: false } },
  ]);

  const expectedList = [
    shape(n3),
    ["Bring the old passport", A.id, "2026-12-09", false],
    ["Office closes at 4pm on Fridays", A.id, "2026-12-08", true],
  ];
  const refusals: Array<{ method: string; url: string; data?: unknown; raw?: string; expected: unknown }> = [
    { method: "PUT", url: byNote(n1.id), data: { text: "" }, expected: { error: "text-required" } },
    { method: "PUT", url: byNote(n1.id), data: { text: "   " }, expected: { error: "text-required" } },
    { method: "PUT", url: byNote(n1.id), data: { text: "a".repeat(5001) }, expected: { error: "text-too-long" } },
    { method: "PUT", url: byNote(n1.id), data: { text: "x\u0000" }, expected: { error: "text-bad-character" } },
    { method: "PUT", url: byNote(n1.id), data: {}, expected: { error: "invalid" } },
    { method: "PUT", url: byNote(n1.id), data: { text: "x", date: "2020-01-01" }, expected: { error: "invalid" } },
    { method: "PUT", url: byNote(n1.id), data: { text: 5 }, expected: { error: "invalid" } },
    { method: "PUT", url: NOTES, data: { text: "x" }, expected: { error: "invalid" } },
    { method: "PUT", url: byNote("not-a-uuid"), data: { text: "x" }, expected: { error: "invalid" } },
    { method: "DELETE", url: NOTES, expected: { error: "invalid" } },
    { method: "DELETE", url: NOTES + "?id=", expected: { error: "invalid" } },
    { method: "PUT", url: byNote(n1.id), raw: "not json", expected: { error: "invalid" } },
  ];
  for (const r of refusals) {
    const reply = await send(request, owner, r.method, r.url, r.data, r.raw);
    expect([reply.status, reply.json], JSON.stringify(r)).toEqual([400, r.expected]);
    const list = await listNotes(request, owner);
    expect(list.map(shape), JSON.stringify(r)).toEqual(expectedList);
    expect(list.map((n) => n.id), JSON.stringify(r)).toEqual([n3.id, n2.id, n1.id]);
  }

  const putGone = await send(request, owner, "PUT", byNote(GONE), { text: "Valid" });
  expect([putGone.status, putGone.json]).toEqual([404, { error: "not-found" }]);
  const delGone = await send(request, owner, "DELETE", byNote(GONE));
  expect([delGone.status, delGone.json]).toEqual([404, { error: "not-found" }]);

  const del = await send(request, owner, "DELETE", byNote(n2.id));
  expect([del.status, del.json]).toEqual([200, { deleted: true }]);
  expect((await listNotes(request, owner)).map((n) => n.id)).toEqual([n3.id, n1.id]);
  const again = await send(request, owner, "DELETE", byNote(n2.id));
  expect([again.status, again.json]).toEqual([404, { error: "not-found" }]);

  const after = await send(request, owner, "GET", API);
  expect(after.json).toEqual(copyX.json);
});

test("E2E-03: a task holds at most 200 notes", async ({ request }) => {
  test.setTimeout(120000);
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  const A = await postTask(request, owner, ids.TODO, "Renew passport", "", "medium", null);
  const B = await postTask(request, owner, ids.TODO, "File taxes", "", "medium", null);

  const made: Note[] = [];
  for (let n = 1; n <= 200; n++) made.push(await postNote(request, owner, A.id, "Note " + n));

  const over = await send(request, owner, "POST", NOTES, { taskId: A.id, text: "Note 201" });
  expect([over.status, over.json]).toEqual([409, { error: "too-many" }]);
  const list = await listNotes(request, owner);
  expect(list.filter((n) => n.taskId === A.id)).toHaveLength(200);
  expect(list.some((n) => n.text === "Note 201")).toBe(false);

  const empty = await send(request, owner, "POST", NOTES, { taskId: A.id, text: "" });
  expect([empty.status, empty.json]).toEqual([400, { error: "text-required" }]);

  const other = await send(request, owner, "POST", NOTES, { taskId: B.id, text: "First" });
  expect(other.status).toBe(200);
  const changed = await send(request, owner, "PUT", byNote(made[0].id), { text: "Changed" });
  expect(changed.status).toBe(200);

  const del = await send(request, owner, "DELETE", byNote(made[199].id));
  expect(del.status).toBe(200);
  const p201 = await send(request, owner, "POST", NOTES, { taskId: A.id, text: "Note 201" });
  expect(p201.status).toBe(200);
  const p202 = await send(request, owner, "POST", NOTES, { taskId: A.id, text: "Note 202" });
  expect([p202.status, p202.json]).toEqual([409, { error: "too-many" }]);
  expect((await listNotes(request, owner)).filter((n) => n.taskId === A.id)).toHaveLength(200);
});

test("E2E-04: only the owner reaches the notes route, and the check runs first", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const other = await otherCookie();
  const ids = await columnIds(request, owner);
  const A = await postTask(request, owner, ids.TODO, "Renew passport", "", "medium", null);
  const n1 = await postNote(request, owner, A.id, "Office closes at 5pm");
  const before = fs.readFileSync(DB_FILE, "utf8");

  const calls = async (cookie: string | null, expected: unknown, status: number): Promise<void> => {
    const replies: Reply[] = [
      await send(request, cookie, "GET", NOTES),
      await send(request, cookie, "POST", NOTES, { taskId: A.id, text: "Zed" }),
      await send(request, cookie, "PUT", byNote(n1.id), { text: "Zed" }),
      await send(request, cookie, "DELETE", byNote(n1.id)),
      await send(request, cookie, "POST", NOTES, undefined, "not json"),
      await send(request, cookie, "PUT", byNote(n1.id), undefined, "not json"),
      await send(request, cookie, "DELETE", NOTES),
    ];
    for (const r of replies) {
      expect([r.status, r.json]).toEqual([status, expected]);
      expect(r.headers["cache-control"] ?? "").toContain("no-store");
      for (const leak of ["Office closes at 5pm", "Zed", "Renew passport"]) expect(r.text).not.toContain(leak);
    }
  };
  await calls(null, { error: "not-signed-in" }, 401);
  await calls(other, { error: "not-allowed" }, 403);
  expect(fs.readFileSync(DB_FILE, "utf8")).toBe(before);

  dbBreak();
  const asNull = [await send(request, null, "GET", NOTES), await send(request, null, "POST", NOTES, { taskId: A.id, text: "Zed" })];
  const asOther = [await send(request, other, "GET", NOTES), await send(request, other, "POST", NOTES, { taskId: A.id, text: "Zed" })];
  dbFix();
  for (const r of asNull) expect([r.status, r.json]).toEqual([401, { error: "not-signed-in" }]);
  for (const r of asOther) expect([r.status, r.json]).toEqual([403, { error: "not-allowed" }]);
  expect(readDbFile()).toEqual(JSON.parse(before));

  const own = await send(request, owner, "GET", NOTES);
  expect(own.status).toBe(200);
  expect(notesOf(own).map((n) => n.text)).toEqual(["Office closes at 5pm"]);

  const routePath = path.join(process.cwd(), "src", "app", "api", "admin", "tasks", "notes", "route.ts");
  expect(fs.existsSync(routePath), "the notes route file exists").toBe(true);
  const source = fs.readFileSync(routePath, "utf8");
  const names = [...source.matchAll(/export (?:async function|const) (\w+)/g)].map((m) => m[1]).sort();
  expect(names).toEqual(["DELETE", "GET", "POST", "PUT", "dynamic"]);
  expect(source).toContain('export const dynamic = "force-dynamic"');
  const starts = [...source.matchAll(/export async function (\w+)/g)].map((m) => ({ name: m[1], at: m.index ?? 0 }));
  for (let n = 0; n < starts.length; n++) {
    const end = n + 1 < starts.length ? starts[n + 1].at : source.length;
    const body = source.slice(starts[n].at, end);
    const guard = body.indexOf("refusal()");
    expect(guard, starts[n].name).toBeGreaterThanOrEqual(0);
    for (const later of ["request.json()", "readBody(", "service."]) {
      const at = body.indexOf(later);
      if (at >= 0) expect(guard, starts[n].name + " " + later).toBeLessThan(at);
    }
    expect(body.indexOf("service."), starts[n].name).toBeGreaterThan(guard);
  }
});

test("E2E-05: a notes storage failure reaches no other call", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  const A = await postTask(request, owner, ids.TODO, "Renew passport", "", "medium", null);
  const n1 = await postNote(request, owner, A.id, "Office closes at 5pm");

  dbMarkNotes();
  const replies = [
    await send(request, owner, "GET", NOTES),
    await send(request, owner, "POST", NOTES, { taskId: A.id, text: "Zed" }),
    await send(request, owner, "PUT", byNote(n1.id), { text: "Zed" }),
    await send(request, owner, "DELETE", byNote(n1.id)),
  ];
  for (const r of replies) {
    expect([r.status, r.json]).toEqual([503, { error: "unavailable" }]);
    expect(r.text).not.toContain("ECONNREFUSED");
    expect(r.text).not.toContain("password");
  }
  const tasks = await send(request, owner, "GET", API);
  expect(tasks.status).toBe(200);
  expect(tasksOf(tasks).map((t) => t.title)).toEqual(["Renew passport"]);
  expect((await send(request, owner, "GET", COLUMNS)).status).toBe(200);
  expect((await send(request, owner, "GET", TAGS)).status).toBe(200);
  const check = await send(request, owner, "GET", CHECK);
  expect([check.status, check.json]).toEqual([200, { items: [] }]);
  const study = await send(request, owner, "GET", "/api/admin/study-notes/");
  expect([study.status, study.json]).toEqual([200, { notes: [] }]);
  dbUnmarkNotes();

  dbMark();
  const read = await send(request, owner, "GET", NOTES);
  expect(read.status).toBe(200);
  expect(notesOf(read).map((n) => n.text)).toEqual(["Office closes at 5pm"]);
  const put = await send(request, owner, "PUT", byNote(n1.id), { text: "Changed" });
  expect(put.status).toBe(200);
  expect((put.json as { note: Note }).note.text).toBe("Changed");
  const goneTasks = await send(request, owner, "GET", API);
  expect([goneTasks.status, goneTasks.json]).toEqual([503, { error: "unavailable" }]);
  dbUnmark();

  dbBreak();
  const down = await send(request, owner, "GET", NOTES);
  expect([down.status, down.json]).toEqual([503, { error: "unavailable" }]);
  dbFix();
  const back = await send(request, owner, "GET", NOTES);
  expect(back.status).toBe(200);
  expect(notesOf(back).map((n) => n.text)).toEqual(["Changed"]);
});

test("E2E-07: a note's date is the Singapore day of the server's clock, read once", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  const A = await postTask(request, owner, ids.TODO, "Renew passport", "", "medium", null);
  const B = await postTask(request, owner, ids.TODO, "File taxes", "", "medium", null);

  dbSetClock("2026-12-08T15:59:59.000Z");
  expect((await postNote(request, owner, A.id, "Before midnight")).date).toBe("2026-12-08");
  dbSetClock("2026-12-08T16:00:00.000Z");
  expect((await postNote(request, owner, A.id, "After midnight")).date).toBe("2026-12-09");
  dbSetClock("2026-12-31T16:00:00.000Z");
  expect((await postNote(request, owner, A.id, "New year")).date).toBe("2027-01-01");
  dbSetClock("2026-12-08T04:00:00.000Z");
  expect((await postNote(request, owner, A.id, "Back in time")).date).toBe("2026-12-08");
  expect((await postNote(request, owner, B.id, "Other task")).date).toBe("2026-12-08");

  const list = await listNotes(request, owner);
  const ofA = list.filter((n) => n.taskId === A.id);
  expect(ofA.map((n) => n.text)).toEqual(["New year", "After midnight", "Back in time", "Before midnight"]);
  expect(ofA.map((n) => n.date)).toEqual(["2027-01-01", "2026-12-09", "2026-12-08", "2026-12-08"]);
  expect(list.filter((n) => n.taskId === B.id).map((n) => n.text)).toEqual(["Other task"]);

  const sg = (t: number): string => new Date(t + 8 * 3600 * 1000).toISOString().slice(0, 10);
  dbSetClock("not a date");
  const t0 = Date.now();
  const real = await postNote(request, owner, A.id, "Real clock");
  const t1 = Date.now();
  expect([sg(t0), sg(t1)]).toContain(real.date);
  dbClearClock();
  const t2 = Date.now();
  const real2 = await postNote(request, owner, A.id, "Real clock two");
  const t3 = Date.now();
  expect([sg(t2), sg(t3)]).toContain(real2.date);
});

// ---- Step 4: the screens ----

const getNotes = async (request: APIRequestContext, owner: string): Promise<Note[]> =>
  notesOf(await send(request, owner, "GET", NOTES));
const DAY8 = "2026-12-08T04:00:00.000Z";
const DAY9 = "2026-12-09T04:00:00.000Z";

test("E2E-08: deleting a task removes its notes and leaves the other task's notes", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  const A = await postTask(request, owner, ids.TODO, "Renew passport", "", "medium", null);
  const B = await postTask(request, owner, ids.TODO, "File taxes", "", "medium", null);
  const n1 = await postNote(request, owner, A.id, "Office closes at 5pm");
  await postNote(request, owner, A.id, "Bring the old passport");
  await postNote(request, owner, B.id, "Other");

  const { context, page } = await newOwnerContext(browser, 1280);
  try {
    await openTasks(page, 1280);
    await openCard(page, "Renew passport");
    await btn(detailsOf(page, "To do"), "Delete").click();
    await btn(confirmOf(page, "To do"), "Confirm delete").click();
    await expect(statusOf(page, "Task deleted")).toBeVisible();

    const list = await getNotes(request, owner);
    expect(list.map((n) => n.text)).toEqual(["Other"]);
    expect(list[0].taskId).toBe(B.id);
    const put = await send(request, owner, "PUT", NOTES + "?id=" + encodeURIComponent(n1.id), { text: "Zed" });
    expect([put.status, put.json]).toEqual([404, { error: "not-found" }]);
    const rows = (readDbFile().task_notes ?? []) as { taskId: string }[];
    expect(rows.filter((r) => r.taskId === A.id)).toHaveLength(0);
    expect(rows.filter((r) => r.taskId === B.id)).toHaveLength(1);

    await reopen(page);
    await expect(cardsIn(page, "To do")).toHaveCount(1);
    await openCard(page, "File taxes");
    await expect.poll(() => noteTexts(notesGroup(page, "To do"))).toEqual(["Other"]);
  } finally {
    await context.close();
  }
});

test("E2E-09: the owner adds dated notes, newest first, kept after a reload", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  await postTask(request, owner, ids.TODO, "Renew passport", "", "medium", null);
  await postTask(request, owner, ids.TODO, "File taxes", "", "medium", null);

  const { context, page } = await newOwnerContext(browser, 1280);
  try {
    await openTasks(page, 1280);
    const X0 = await cardsIn(page, "To do").nth(0).innerText();
    const X1 = await cardsIn(page, "To do").nth(1).innerText();
    await openCard(page, "Renew passport");
    const group = notesGroup(page, "To do");
    await expect(group.getByText("No notes yet.", { exact: true })).toHaveCount(1);
    await expect(noteList(group)).toHaveCount(0);

    dbSetClock(DAY8);
    await noteField(group).fill("Office closes at 5pm");
    await btn(group, "Add note").click();
    await expect.poll(() => noteTexts(group)).toEqual(["Office closes at 5pm"]);
    expect(await noteDates(group)).toEqual(["8 Dec 2026"]);

    dbSetClock(DAY9);
    await noteField(group).fill("Bring the old passport");
    await btn(group, "Add note").click();
    await expect.poll(() => noteTexts(group)).toEqual(["Bring the old passport", "Office closes at 5pm"]);
    expect(await noteDates(group)).toEqual(["9 Dec 2026", "8 Dec 2026"]);
    await expect(noteField(group)).toHaveValue("");
    await expect(group.getByText("No notes yet.", { exact: true })).toHaveCount(0);
    const list = await getNotes(request, owner);
    expect(list.map((n) => n.text)).toEqual(["Bring the old passport", "Office closes at 5pm"]);
    expect(list.map((n) => n.date)).toEqual(["2026-12-09", "2026-12-08"]);
    expect(list.map((n) => n.edited)).toEqual([false, false]);
    expect(await cardsIn(page, "To do").nth(0).innerText()).toBe(X0);
    expect(await cardsIn(page, "To do").nth(1).innerText()).toBe(X1);

    await noteField(group).fill("Take two photos");
    await btn(group, "Add note").click();
    await expect.poll(() => noteTexts(group)).toEqual(["Take two photos", "Bring the old passport", "Office closes at 5pm"]);
    expect(await noteDates(group)).toEqual(["9 Dec 2026", "9 Dec 2026", "8 Dec 2026"]);

    await reopen(page);
    await openCard(page, "Renew passport");
    await expect.poll(() => noteTexts(notesGroup(page, "To do"))).toEqual([
      "Take two photos",
      "Bring the old passport",
      "Office closes at 5pm",
    ]);
    expect(await noteDates(notesGroup(page, "To do"))).toEqual(["9 Dec 2026", "9 Dec 2026", "8 Dec 2026"]);
    const again = await getNotes(request, owner);
    expect(again.map((n) => n.text)).toEqual(["Take two photos", "Bring the old passport", "Office closes at 5pm"]);
    expect(await cardsIn(page, "To do").nth(0).innerText()).toBe(X0);
    expect(await cardsIn(page, "To do").nth(1).innerText()).toBe(X1);
    await openCard(page, "File taxes");
    const other = notesGroup(page, "To do");
    await expect(other.getByText("No notes yet.", { exact: true })).toHaveCount(1);
    await expect(noteList(other)).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("E2E-10: a note's text is changed, marked Edited, and keeps its date and place", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  const A = await postTask(request, owner, ids.TODO, "Renew passport", "", "medium", null);
  dbSetClock(DAY8);
  const n1 = await postNote(request, owner, A.id, "Office closes at 5pm");
  dbSetClock(DAY9);
  const n2 = await postNote(request, owner, A.id, "Bring the old passport");

  const { context, page } = await newOwnerContext(browser, 1280);
  try {
    await openTasks(page, 1280);
    await openCard(page, "Renew passport");
    const group = notesGroup(page, "To do");
    const before = await getNotes(request, owner);
    expect(before.map((n) => n.id)).toEqual([n2.id, n1.id]);

    await btn(group, "Edit note Office closes at 5pm").click();
    const field = noteEditForm(group).getByRole("textbox", { name: "Note text", exact: true });
    await expect(field).toHaveValue("Office closes at 5pm");
    await expect(field).toBeFocused();
    await field.fill("Office closes at 4pm on Fridays");
    await btn(group, "Save note").click();
    await expect.poll(() => noteTexts(group)).toEqual(["Bring the old passport", "Office closes at 4pm on Fridays"]);
    expect(await noteDates(group)).toEqual(["9 Dec 2026", "8 Dec 2026"]);
    await expect(noteRows(group).nth(0).getByText("Edited", { exact: true })).toHaveCount(0);
    await expect(noteRows(group).nth(1).getByText("Edited", { exact: true })).toHaveCount(1);
    await expect(noteEditForm(group)).toHaveCount(0);
    const after = await getNotes(request, owner);
    expect(after.map((n) => n.id)).toEqual([n2.id, n1.id]);
    expect(after[1].date).toBe("2026-12-08");
    expect(after[1].edited).toBe(true);
    expect(after[0].edited).toBe(false);

    await btn(group, "Edit note Bring the old passport").click();
    await btn(group, "Save note").click();
    await expect(noteEditForm(group)).toHaveCount(0);
    expect(await noteTexts(group)).toEqual(["Bring the old passport", "Office closes at 4pm on Fridays"]);
    await expect(noteList(group).getByText("Edited", { exact: true })).toHaveCount(1);
    expect((await getNotes(request, owner))[0].edited).toBe(false);

    await btn(group, "Edit note Bring the old passport").click();
    await noteEditForm(group).getByRole("textbox", { name: "Note text", exact: true }).fill("Changed");
    await btn(noteEditForm(group), "Cancel").click();
    await expect(noteEditForm(group)).toHaveCount(0);
    expect(await noteTexts(group)).toEqual(["Bring the old passport", "Office closes at 4pm on Fridays"]);

    await btn(group, "Edit note Office closes at 4pm on Fridays").click();
    const blank = noteEditForm(group).getByRole("textbox", { name: "Note text", exact: true });
    await blank.fill("   ");
    await btn(group, "Save note").click();
    await expect(noteAlert(group)).toHaveText("Write something for the note.");
    await expect(noteEditForm(group)).toHaveCount(1);
    await expect(blank).toHaveValue("   ");
    await btn(noteEditForm(group), "Cancel").click();
    await expect(noteEditForm(group)).toHaveCount(0);

    await btn(group, "Edit note Office closes at 4pm on Fridays").click();
    await noteEditForm(group).getByRole("textbox", { name: "Note text", exact: true }).fill("Office closes at 3pm");
    await btn(group, "Save note").click();
    await expect.poll(() => noteTexts(group)).toEqual(["Bring the old passport", "Office closes at 3pm"]);
    await expect(noteList(group).getByText("Edited", { exact: true })).toHaveCount(1);

    await reopen(page);
    await openCard(page, "Renew passport");
    const g2 = notesGroup(page, "To do");
    await expect.poll(() => noteTexts(g2)).toEqual(["Bring the old passport", "Office closes at 3pm"]);
    expect(await noteDates(g2)).toEqual(["9 Dec 2026", "8 Dec 2026"]);
    await expect(noteRows(g2).nth(0).getByText("Edited", { exact: true })).toHaveCount(0);
    await expect(noteRows(g2).nth(1).getByText("Edited", { exact: true })).toHaveCount(1);
  } finally {
    await context.close();
  }
});

test("E2E-11: a note with no text or too long a text is refused and what was typed stays", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  const A = await postTask(request, owner, ids.TODO, "Renew passport", "", "medium", null);
  dbSetClock(DAY8);
  await postNote(request, owner, A.id, "Office closes at 5pm");

  const { context, page } = await newOwnerContext(browser, 1280);
  try {
    await openTasks(page, 1280);
    await openCard(page, "Renew passport");
    const group = notesGroup(page, "To do");
    const pairs: [string, string][] = [
      ["", "Write something for the note."],
      ["   ", "Write something for the note."],
      ["a".repeat(5001), "A note can be at most 5000 characters long."],
    ];
    for (const [text, message] of pairs) {
      await noteField(group).fill(text);
      await btn(group, "Add note").click();
      await expect(noteAlert(group)).toHaveCount(1);
      await expect(noteAlert(group)).toHaveText(message);
      await expect(noteField(group)).toHaveValue(text);
      expect(await noteTexts(group)).toEqual(["Office closes at 5pm"]);
      expect(await getNotes(request, owner)).toHaveLength(1);
    }

    await noteField(group).fill("a".repeat(5000));
    await btn(group, "Add note").click();
    await expect(noteField(group)).toHaveValue("");
    await expect(noteAlert(group)).toHaveCount(0);
    await expect.poll(async () => (await noteTexts(group)).length).toBe(2);
    expect((await noteTexts(group))[0]).toBe("a".repeat(5000));
    expect(await getNotes(request, owner)).toHaveLength(2);

    await noteField(group).fill("First line\nSecond line");
    await btn(group, "Add note").click();
    await expect.poll(async () => (await noteTexts(group))[0]).toBe("First line\nSecond line");
    const whiteSpace = await noteList(group)
      .locator("li > p")
      .first()
      .evaluate((el) => getComputedStyle(el).whiteSpace);
    expect(whiteSpace).toBe("pre-wrap");
    expect((await getNotes(request, owner))[0].text).toBe("First line\nSecond line");

    await noteField(group).fill("");
    await btn(group, "Add note").click();
    await expect(noteAlert(group)).toHaveCount(1);
    await noteField(group).fill("Third note");
    await btn(group, "Add note").click();
    await expect.poll(async () => (await noteTexts(group))[0]).toBe("Third note");
    await expect(noteAlert(group)).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("E2E-12: a note is deleted only after a confirmation", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  const A = await postTask(request, owner, ids.TODO, "Renew passport", "", "medium", null);
  dbSetClock(DAY8);
  await postNote(request, owner, A.id, "Office closes at 5pm");
  dbSetClock(DAY9);
  await postNote(request, owner, A.id, "Bring the old passport");

  const { context, page } = await newOwnerContext(browser, 1280);
  try {
    await openTasks(page, 1280);
    await openCard(page, "Renew passport");
    const group = notesGroup(page, "To do");

    await btn(group, "Delete note Bring the old passport").click();
    await expect(noteConfirm(group)).toContainText(
      'Delete the note "Bring the old passport" permanently? This cannot be undone.',
    );
    expect(await noteConfirm(group).getByRole("button").allTextContents()).toEqual(["Cancel", "Delete this note"]);
    expect(await noteTexts(group)).toEqual(["Bring the old passport", "Office closes at 5pm"]);
    await btn(noteConfirm(group), "Cancel").click();
    await expect(noteConfirm(group)).toHaveCount(0);
    expect(await noteTexts(group)).toEqual(["Bring the old passport", "Office closes at 5pm"]);
    expect(await getNotes(request, owner)).toHaveLength(2);

    await btn(group, "Delete note Bring the old passport").click();
    await expect(noteConfirm(group)).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(noteConfirm(group)).toHaveCount(0);
    expect(await noteTexts(group)).toEqual(["Bring the old passport", "Office closes at 5pm"]);

    await btn(group, "Delete note Bring the old passport").click();
    await page.route(/\/api\/admin\/tasks\/notes\/\?id=/, (route) =>
      route.request().method() === "DELETE" ? route.abort() : route.continue(),
    );
    await btn(group, "Delete this note").click();
    await expect(noteAlert(noteConfirm(group))).toHaveText("The note could not be deleted. Try again.");
    await expect(noteConfirm(group)).toHaveCount(1);
    await page.unroute(/\/api\/admin\/tasks\/notes\/\?id=/);
    await btn(group, "Delete this note").click();
    await expect.poll(() => noteTexts(group)).toEqual(["Office closes at 5pm"]);
    expect(await getNotes(request, owner)).toHaveLength(1);

    await btn(group, "Delete note Office closes at 5pm").click();
    await btn(group, "Delete this note").click();
    await expect(group.getByText("No notes yet.", { exact: true })).toHaveCount(1);
    expect(await getNotes(request, owner)).toHaveLength(0);
    await reopen(page);
    await openCard(page, "Renew passport");
    await expect(notesGroup(page, "To do").getByText("No notes yet.", { exact: true })).toHaveCount(1);

    await postNote(request, owner, A.id, "W".repeat(100));
    await reopen(page);
    await openCard(page, "Renew passport");
    const g2 = notesGroup(page, "To do");
    await btn(g2, "Delete note " + "W".repeat(40) + "…").click();
    await expect(noteConfirm(g2).locator("p").first()).toHaveText(
      'Delete the note "' + "W".repeat(60) + '…" permanently? This cannot be undone.',
    );
    await btn(noteConfirm(g2), "Cancel").click();
    expect(await noteTexts(g2)).toEqual(["W".repeat(100)]);
  } finally {
    await context.close();
  }
});

test("E2E-13: a failed save keeps what was typed and says so", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  const A = await postTask(request, owner, ids.TODO, "Renew passport", "", "medium", null);
  const n1 = await postNote(request, owner, A.id, "Office closes at 5pm");
  const SAVE_FAILED = "The note could not be saved. Try again.";

  const { context, page } = await newOwnerContext(browser, 1280);
  try {
    await openTasks(page, 1280);
    await openCard(page, "Renew passport");
    const group = notesGroup(page, "To do");

    await noteField(group).fill("Bring the old passport");
    dbMarkNotes();
    await btn(group, "Add note").click();
    await expect(noteAlert(group)).toHaveCount(1);
    await expect(noteAlert(group)).toHaveText(SAVE_FAILED);
    await expect(noteField(group)).toHaveValue("Bring the old passport");
    expect(await noteTexts(group)).toEqual(["Office closes at 5pm"]);
    dbUnmarkNotes();
    expect(await getNotes(request, owner)).toHaveLength(1);
    await btn(group, "Add note").click();
    await expect.poll(() => noteTexts(group)).toEqual(["Bring the old passport", "Office closes at 5pm"]);
    await expect(noteField(group)).toHaveValue("");

    dbMarkNotes();
    await btn(group, "Edit note Bring the old passport").click();
    const field = noteEditForm(group).getByRole("textbox", { name: "Note text", exact: true });
    await field.fill("Changed");
    await btn(group, "Save note").click();
    await expect(noteAlert(group)).toHaveText(SAVE_FAILED);
    await expect(noteEditForm(group)).toHaveCount(1);
    await expect(field).toHaveValue("Changed");
    // The row being edited shows its form instead of its text (D-15), so only the other row's text is listed.
    await expect(noteRows(group)).toHaveCount(2);
    expect(await noteTexts(group)).toEqual(["Office closes at 5pm"]);
    dbUnmarkNotes();
    await btn(noteEditForm(group), "Cancel").click();
    await expect(noteEditForm(group)).toHaveCount(0);
    expect(await noteTexts(group)).toEqual(["Bring the old passport", "Office closes at 5pm"]);

    const del = await send(request, owner, "DELETE", NOTES + "?id=" + encodeURIComponent(n1.id));
    expect(del.status).toBe(200);
    await btn(group, "Edit note Office closes at 5pm").click();
    await noteEditForm(group).getByRole("textbox", { name: "Note text", exact: true }).fill("Zed");
    await btn(group, "Save note").click();
    await expect(noteAlert(group)).toHaveText(SAVE_FAILED);
    await expect(noteEditForm(group)).toHaveCount(1);
    await btn(noteEditForm(group), "Cancel").click();
    await expect(noteEditForm(group)).toHaveCount(0);
    expect((await getNotes(request, owner)).map((n) => n.text)).toEqual(["Bring the old passport"]);

    const gone = await send(request, owner, "DELETE", API + "?id=" + encodeURIComponent(A.id));
    expect(gone.status).toBe(200);
    await noteField(group).fill("Late");
    await btn(group, "Add note").click();
    await expect(noteAlert(group)).toHaveText(SAVE_FAILED);
    await expect(noteField(group)).toHaveValue("Late");
    expect((await send(request, owner, "GET", NOTES)).json).toEqual({ notes: [] });

    dbMarkNotes();
    await reopen(page);
    await expect(screenOf(page).getByText("The board could not be loaded.")).toBeVisible();
    dbUnmarkNotes();
  } finally {
    await context.close();
  }
});

test("E2E-14: a double click on Add note sends one request", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  await postTask(request, owner, ids.TODO, "Renew passport", "", "medium", null);

  const { context, page } = await newOwnerContext(browser, 1280);
  try {
    await openTasks(page, 1280);
    let posts = 0;
    await page.route(/\/api\/admin\/tasks\/notes\/$/, (route) => {
      if (route.request().method() === "POST") posts += 1;
      return route.continue();
    });
    await openCard(page, "Renew passport");
    const group = notesGroup(page, "To do");
    await noteField(group).fill("Office closes at 5pm");
    await btn(group, "Add note").click({ clickCount: 2 });
    await expect.poll(async () => (await noteTexts(group)).length).toBe(1);
    expect(posts).toBe(1);
    expect(await noteTexts(group)).toEqual(["Office closes at 5pm"]);
    expect(await getNotes(request, owner)).toHaveLength(1);
  } finally {
    await context.close();
  }
});

test("E2E-15: the 201st note is refused with the limit message", async ({ browser, request }) => {
  test.setTimeout(120000);
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  const A = await postTask(request, owner, ids.TODO, "Renew passport", "", "medium", null);
  for (let i = 1; i <= 200; i += 1) await postNote(request, owner, A.id, "Note " + i);

  const { context, page } = await newOwnerContext(browser, 1280);
  try {
    await openTasks(page, 1280);
    await openCard(page, "Renew passport");
    const group = notesGroup(page, "To do");
    await noteField(group).fill("Note 201");
    await btn(group, "Add note").click();
    await expect(noteAlert(group)).toHaveText("A task can hold at most 200 notes.");
    await expect(noteField(group)).toHaveValue("Note 201");
    await expect(noteRows(group)).toHaveCount(200);
    expect(await getNotes(request, owner)).toHaveLength(200);
  } finally {
    await context.close();
  }
});

test("E2E-16: the notes fit 375 px and read clearly in both themes", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  const A = await postTask(request, owner, ids.TODO, "Renew passport", "", "medium", null);
  dbSetClock(DAY8);
  await postNote(request, owner, A.id, "W".repeat(400));
  dbSetClock(DAY9);
  const n2 = await postNote(request, owner, A.id, "Short note");
  const put = await send(request, owner, "PUT", NOTES + "?id=" + encodeURIComponent(n2.id), { text: "Short note edited" });
  expect(put.status).toBe(200);

  const { context, page } = await newOwnerContext(browser, 375, { light: true });
  try {
    await openTasks(page, 375);
    for (const theme of ["light", "dark"] as const) {
      await toTheme(page, theme);
      expect(await pageWidth(page), theme).toBeLessThanOrEqual(375);
      await openCard(page, "Renew passport");
      const group = notesGroup(page, "To do");
      await expect(noteRows(group)).toHaveCount(2);
      expect(await pageWidth(page), theme).toBeLessThanOrEqual(375);
      const check = async (label: string, locator: Locator): Promise<void> => {
        expect(await rightEdge(locator), `${theme} ${label} edge`).toBeLessThanOrEqual(375);
        expect(await contrastOf(locator), `${theme} ${label} contrast`).toBeGreaterThanOrEqual(4.5);
      };
      for (let i = 0; i < 2; i += 1) {
        await check("time " + i, noteRows(group).nth(i).locator("time"));
        await check("text " + i, noteRows(group).nth(i).locator("p"));
      }
      await check("Edited", noteList(group).getByText("Edited", { exact: true }));
      await check("Add note", btn(group, "Add note"));
      await check("Edit", btn(group, "Edit note Short note edited"));
      await check("Delete", btn(group, "Delete note Short note edited"));
      expect(await noteRows(group).nth(1).locator("p").innerText()).toBe("W".repeat(400));
      expect(await pageWidth(page), theme).toBeLessThanOrEqual(375);

      await noteField(group).fill("a".repeat(5001));
      await btn(group, "Add note").click();
      await expect(noteAlert(group)).toHaveCount(1);
      await check("alert", noteAlert(group));
      expect(await pageWidth(page), theme).toBeLessThanOrEqual(375);
      await noteField(group).fill("");

      await btn(group, "Delete note Short note edited").click();
      await check("question", noteConfirm(group).locator("p").first());
      await check("Delete this note", btn(group, "Delete this note"));
      expect(await pageWidth(page), theme).toBeLessThanOrEqual(375);
      dbMarkNotes();
      await btn(group, "Delete this note").click();
      await expect(noteAlert(noteConfirm(group))).toHaveCount(1);
      await check("confirm alert", noteAlert(noteConfirm(group)));
      expect(await pageWidth(page), theme).toBeLessThanOrEqual(375);
      dbUnmarkNotes();
      await btn(noteConfirm(group), "Cancel").click();
      await openCard(page, "Renew passport");
    }
  } finally {
    await context.close();
  }
});

test("E2E-17: the notes work from the keyboard and focus returns where expected", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  await postTask(request, owner, ids.TODO, "Renew passport", "", "medium", null);

  const { context, page } = await newOwnerContext(browser, 1280);
  try {
    await openTasks(page, 1280);
    await openCard(page, "Renew passport");
    const group = notesGroup(page, "To do");

    await noteField(group).focus();
    await page.keyboard.type("Office closes at 5pm");
    await btn(group, "Add note").focus();
    await page.keyboard.press("Enter");
    await expect.poll(() => noteTexts(group)).toEqual(["Office closes at 5pm"]);
    await expect(noteField(group)).toBeFocused();
    await expect(noteField(group)).toHaveValue("");

    await btn(group, "Edit note Office closes at 5pm").focus();
    await page.keyboard.press("Enter");
    const editField = noteEditForm(group).getByRole("textbox", { name: "Note text", exact: true });
    await expect(editField).toBeFocused();
    await expect(editField).toHaveValue("Office closes at 5pm");
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.type("Office closes at 4pm");
    await btn(group, "Save note").focus();
    await page.keyboard.press("Enter");
    await expect.poll(() => noteTexts(group)).toEqual(["Office closes at 4pm"]);
    await expect(btn(group, "Edit note Office closes at 4pm")).toBeFocused();

    await btn(group, "Delete note Office closes at 4pm").focus();
    await page.keyboard.press("Enter");
    await expect(btn(noteConfirm(group), "Cancel")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(noteConfirm(group)).toHaveCount(0);
    await expect(btn(group, "Delete note Office closes at 4pm")).toBeFocused();

    await page.keyboard.press("Enter");
    await expect(noteConfirm(group)).toHaveCount(1);
    await btn(group, "Delete this note").focus();
    await page.keyboard.press("Enter");
    await expect(group.getByText("No notes yet.", { exact: true })).toHaveCount(1);
    await expect(noteField(group)).toBeFocused();
  } finally {
    await context.close();
  }
});

test("E2E-18: a draft is dropped, and a note is added to a task in another column", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  dbSetClock(DAY9);
  const A = await postTask(request, owner, ids.TODO, "Renew passport", "", "medium", null);
  await postNote(request, owner, A.id, "Office closes at 5pm");
  await postTask(request, owner, ids.TODO, "File taxes", "", "medium", null);
  const D = await postTask(request, owner, ids.DONE, "Finished thing", "", "medium", null);
  await postNote(request, owner, D.id, "Last step");
  const copyX = tasksOf(await send(request, owner, "GET", API)).map((t) => ({ ...t, finishedOn: undefined }));

  const { context, page } = await newOwnerContext(browser, 1280);
  try {
    await openTasks(page, 1280);
    await openCard(page, "Renew passport");
    await noteField(notesGroup(page, "To do")).fill("Draft note");
    await reopen(page);
    await openCard(page, "Renew passport");
    const group = notesGroup(page, "To do");
    await expect(noteField(group)).toHaveValue("");
    expect(await noteTexts(group)).toEqual(["Office closes at 5pm"]);
    expect(await getNotes(request, owner)).toHaveLength(2);

    await noteField(group).fill("Draft note");
    await openCard(page, "File taxes");
    await expect(noteField(notesGroup(page, "To do"))).toHaveValue("");
    await openCard(page, "Renew passport");
    await expect(noteField(notesGroup(page, "To do"))).toHaveValue("");

    await openCard(page, "Renew passport");
    await openCard(page, "Renew passport");
    await expect(noteField(notesGroup(page, "To do"))).toHaveValue("");

    await openCard(page, "Finished thing", "Done");
    const done = notesGroup(page, "Done");
    await noteField(done).fill("Another");
    await btn(done, "Add note").click();
    await expect.poll(() => noteTexts(done)).toEqual(["Another", "Last step"]);
    await expect(cardsIn(page, "Done")).toHaveCount(1);
    await expect(cardsIn(page, "To do")).toHaveCount(2);
    expect(tasksOf(await send(request, owner, "GET", API)).map((t) => ({ ...t, finishedOn: undefined }))).toEqual(copyX);
  } finally {
    await context.close();
  }
});

function grepFiles(patterns: string[], paths: string[]): string[] {
  const args = ["grep", "-lF", "--untracked"];
  for (const pattern of patterns) args.push("-e", pattern);
  args.push("--", ...paths);
  const result = spawnSync("git", args, { cwd: process.cwd(), encoding: "utf8" });
  expect(result.status === 0 || result.status === 1, result.stderr).toBe(true);
  return result.stdout.split("\n").filter((line) => line !== "").sort();
}

test("E2E-19: the public site and the outside services know nothing of the notes, and the source stays clean", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const statusA = await send(request, owner, "GET", "/api/admin/publish/status/");
  const ids = await columnIds(request, owner);
  const secret = await postTask(request, owner, ids.TODO, "Secret Task Omega", "", "medium", null);
  await postNote(request, owner, secret.id, "Secret Note Omega");
  const statusB = await send(request, owner, "GET", "/api/admin/publish/status/");
  expect(statusB.text).toBe(statusA.text);

  const forbidden = [
    "Secret Task Omega", "Secret Note Omega", "/api/admin/tasks/notes/", "No notes yet.", "Dated notes", "Add dated note",
  ];
  const bodies: Record<string, string> = {};
  const scripts = new Set<string>();
  for (const url of ["/", "/blog/", "/rss.xml", "/sitemap.xml", "/robots.txt"]) {
    const reply = await send(request, null, "GET", url);
    bodies[url] = reply.text;
    if (url === "/" || url === "/blog/") {
      for (const match of reply.text.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)) scripts.add(match[1]);
    }
  }
  expect(scripts.size).toBeGreaterThan(0);
  for (const src of scripts) {
    const reply = await send(request, null, "GET", new URL(src, "http://localhost").pathname + new URL(src, "http://localhost").search);
    bodies[src] = reply.text;
  }
  for (const [where, text] of Object.entries(bodies)) {
    for (const word of forbidden) expect(text.includes(word), `${where} holds ${word}`).toBe(false);
  }

  expect(grepFiles(["@/lib/server/taskNoteStore"], ["src"])).toEqual(["src/app/api/admin/tasks/notes/route.ts"]);
  expect(grepFiles(["@/lib/admin/taskNotesClient"], ["src"])).toEqual(["src/app/components/admin/useTaskDetailData.ts", "src/lib/admin/taskStores.ts"]);
  expect(grepFiles(["./TaskNotes"], ["src"])).toEqual(["src/app/components/admin/TaskDetails.tsx"]);
  const dayImporters = grepFiles(["./singaporeDay"], ["src"]);
  expect(dayImporters).toContain("src/lib/admin/taskNotes.ts");
  for (const file of dayImporters) {
    expect(/^src\/(lib\/admin|lib\/server|app\/components\/admin|app\/api\/admin)\//.test(file), file).toBe(true);
  }

  const publicFiles = [
    "src/app/page.tsx", "src/app/blog", "src/app/rss.xml", "src/app/sitemap.ts", "src/app/robots.ts",
    "src/lib/server/keptRead.ts", "src/app/api/admin/publish", "src/lib/server/embedding.ts", "src/lib/server/answer.ts",
    "src/lib/server/noteDatabase.ts", "src/lib/server/noteParts.ts",
  ];
  expect(grepFiles(["taskNote", "TaskNote", "task_notes", "tasks/notes"], publicFiles)).toEqual([]);

  const root = process.cwd();
  const newFiles = [
    "src/lib/admin/taskNotes.ts", "src/lib/admin/singaporeDay.ts", "src/lib/server/taskNoteSql.ts",
    "src/lib/server/taskNoteStore.ts", "src/lib/admin/taskNotesClient.ts", "src/app/api/admin/tasks/notes/route.ts",
    "src/app/components/admin/TaskNotes.tsx",
  ];
  const changedFiles = [
    "src/app/components/admin/TaskDetails.tsx", "src/app/components/admin/TaskBoard.tsx", ...MOVED_BOARD_FILES,
    "src/app/components/admin/taskBoard.module.css", "src/lib/server/taskStore.ts",
  ];
  const source = (file: string): string => fs.readFileSync(path.join(root, file), "utf8");
  for (const file of [...newFiles, ...changedFiles]) {
    const text = source(file);
    for (const word of ["console.", "process.env", "dark:", "rgb(", "hsl(", "oklch(", "lab(", "lch("]) {
      expect(text.includes(word), `${file} holds ${word}`).toBe(false);
    }
    expect(/#[0-9a-fA-F]{3,8}\b/.test(text), `${file} holds a hex colour`).toBe(false);
  }
  for (const file of newFiles) {
    const text = source(file);
    for (const word of ["TaskBoard", "TaskForm", "TaskDetails"]) {
      expect(text.includes(word), `${file} holds ${word}`).toBe(false);
    }
  }
  const day = source("src/lib/admin/singaporeDay.ts");
  expect(day.split("\n").some((line) => line.startsWith("import "))).toBe(false);
  expect(/export\s+(function|const)\s+singaporeDay\b/.test(day)).toBe(true);
});

test("E2E-20: CLAUDE.md and Reference.md name the notes and keep their earlier lines", () => {
  const claude = fs.readFileSync(path.join(process.cwd(), "CLAUDE.md"), "utf8");
  const reference = fs.readFileSync(path.join(process.cwd(), "Reference.md"), "utf8");
  const lines = claude.split("\n");
  const notesLine = lines.filter(
    (line) =>
      line.includes("`/api/admin/tasks/notes/`") &&
      line.includes("src/app/api/admin/tasks/notes/route.ts") &&
      line.includes("PUT?id="),
  );
  expect(notesLine.length).toBeGreaterThan(0);
  const tasksLines = lines.filter((line) => line.includes("`/api/admin/tasks/`") && line.includes("src/app/api/admin/tasks/route.ts"));
  expect(tasksLines).toHaveLength(1);
  expect(tasksLines[0]).toContain("DELETE?id=");
  expect(claude).toContain("task_notes");
  expect(claude).toContain("the `tasks` table");
  for (const word of ["TaskNotes", "taskNoteStore", "taskNotesClient", "TaskChecklist", "TaskForm", "TaskDetails", "taskStore", "TagManager", "BoardDnd"]) {
    expect(reference.includes(word), word).toBe(true);
  }
});
