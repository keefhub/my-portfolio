import { spawnSync } from "node:child_process";
import path from "node:path";
import fs from "node:fs";
import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";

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
  const html = page.locator("html");
  if ((await html.getAttribute("data-theme")) !== theme) {
    await btn(page, theme === "dark" ? "Switch to dark mode" : "Switch to light mode").click();
  }
  await expect(html).toHaveAttribute("data-theme", theme);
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
const openCard = (page: Page, title: string, column: string = TODO_COLUMN): Promise<void> =>
  cardButtons(page, column).filter({ hasText: title }).click();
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
