import { spawnSync } from "node:child_process";
import path from "node:path";
import fs from "node:fs";
import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";
import { closeOpenTask } from "./taskModal";

const MOVED_BOARD_FILES = ["useTaskBoard.ts", "useBoardSprints.ts", "useTaskDetailData.ts", "useBoardFocus.ts", "useLockedAction.ts", "BoardColumn.tsx", "TaskPanel.tsx", "BoardConfirms.tsx", "NameForm.tsx", "boardTypes.ts", "bindNode.ts"].map((f) => "src/app/components/admin/" + f);

test.describe.configure({ mode: "default" });

// The tests of this file share one stand-in database file, so every test starts with dbReset().

const STAND_IN_PREFIX = "stand-in:";
const afterPrefix = (value: string): string => (value.startsWith(STAND_IN_PREFIX) ? value.slice(STAND_IN_PREFIX.length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");

const PANEL = "/bright-warm-greenhouse/";
const API = "/api/admin/tasks/";
const COLUMNS = "/api/admin/tasks/columns/";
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
    dbUnsetFlag("checklistUnreachable");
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

// New fixtures of this feature.
const CHECK = "/api/admin/tasks/checklist/";
const dbMarkCl = (): void => dbSetFlag("checklistUnreachable");
const dbUnmarkCl = (): void => dbUnsetFlag("checklistUnreachable");

type Item = { id: string; taskId: string; text: string; done: boolean };
async function postItem(request: APIRequestContext, owner: string, taskId: string, text: string): Promise<Item> {
  const reply = await send(request, owner, "POST", CHECK, { taskId, text });
  expect(reply.status).toBe(200);
  return (reply.json as { item: Item }).item;
}
async function tickItem(request: APIRequestContext, owner: string, id: string, done: boolean): Promise<void> {
  const reply = await send(request, owner, "PATCH", CHECK + "?id=" + encodeURIComponent(id), { done });
  expect(reply.status).toBe(200);
}
const itemsOf = (reply: Reply): Item[] => (reply.json as { items: Item[] }).items;
const checklistOf = (page: Page, column: string): Locator =>
  detailsOf(page, column).getByRole("group", { name: "Checklist", exact: true });
const rowTexts = (group: Locator): Promise<string[]> =>
  group.getByRole("list", { name: "Checklist items", exact: true }).locator("label").allTextContents();
const boxOf = (group: Locator, text: string): Locator => group.getByRole("checkbox", { name: text, exact: true });
const countOf = (group: Locator): Locator => group.getByText(/^\d+ of \d+ done$/);
const fieldOf = (group: Locator): Locator => group.getByRole("textbox", { name: "New checklist item", exact: true });
const addOf = (group: Locator): Locator => btn(group, "Add item");
const alertOf = (group: Locator): Locator => group.getByRole("alert");
const editFormOf = (group: Locator): Locator => group.getByRole("form", { name: "Change item", exact: true });
const confirmItemOf = (group: Locator): Locator => group.getByRole("group", { name: "Confirm item remove", exact: true });
const cardLine = (page: Page, column: string, n: number): Locator =>
  cardsIn(page, column).nth(n).getByText(/^\d+ of \d+ done$/);

// Referenced so the shared fixtures stay available to the later steps' tests without lint noise.
void [GONE, otherCookie, columnIds, postTask, tasksOf, dbBreak, dbFix, dbMark, dbUnmark, dbMarkCl, dbUnmarkCl, postItem, tickItem, itemsOf, checklistOf, rowTexts, boxOf, countOf, fieldOf, addOf, alertOf, editFormOf, confirmItemOf, cardLine, newOwnerContext, openTasks, reopen, toTheme, pageWidth, contrastOf, listOf, tasksIn, cardsIn, cardButtons, detailsOf, confirmOf, statusOf, adminMenu, mainBar, sheetOf, btn, CHECK, COLUMNS, API, PANEL, ownerCookie, send, dbReset];

test("E2E-06: the migration holds exactly the three statements and they match the first-use SQL", () => {
  const dir = path.join(process.cwd(), "supabase", "migrations");
  const files = fs.readdirSync(dir).filter((name) => /^\d{14}_task_checklist_items\.sql$/.test(name));
  expect(files).toHaveLength(1);
  expect(files[0] > "20261208030000_task_positions.sql").toBe(true);

  const raw = fs.readFileSync(path.join(dir, files[0]), "utf8");
  const collapse = (text: string): string => text.replace(/\s+/g, " ").trim();
  const lower = collapse(raw).toLowerCase();
  for (const phrase of [
    "create table if not exists task_checklist_items",
    "references tasks (id) on delete cascade",
    "check (char_length(text) between 1 and 200)",
    "create index if not exists task_checklist_items_task_id",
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

  const sqlPath = path.join(process.cwd(), "src", "lib", "server", "taskChecklistSql.ts");
  expect(fs.existsSync(sqlPath), "src/lib/server/taskChecklistSql.ts exists").toBe(true);
  const sqlText = collapse(fs.readFileSync(sqlPath, "utf8"));
  for (const statement of statements) {
    expect(sqlText, statement).toContain(statement);
  }
});

const TAGS = "/api/admin/tasks/tags/";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const byId = (id: string): string => CHECK + "?id=" + encodeURIComponent(id);
const shape = (item: Item): Item => ({ id: item.id, taskId: item.taskId, text: item.text, done: item.done });

test("E2E-01: the checklist route lists, adds and checks the text of an item", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  const A = await postTask(request, owner, ids.TODO, "Renew passport", "", "medium", null);

  const first = await send(request, owner, "GET", CHECK);
  expect(first.status).toBe(200);
  expect(first.json).toEqual({ items: [] });
  expect(first.headers["cache-control"] ?? "").toContain("no-store");

  const p1 = await send(request, owner, "POST", CHECK, { taskId: A.id, text: "  Book photo  " });
  expect(p1.status).toBe(200);
  const i1 = (p1.json as { item: Item }).item;
  expect(i1).toEqual({ id: expect.stringMatching(UUID), taskId: A.id, text: "Book photo", done: false });
  const p2 = await send(request, owner, "POST", CHECK, { taskId: A.id, text: "Fill in form" });
  expect(p2.status).toBe(200);
  expect((p2.json as { item: Item }).item.text).toBe("Fill in form");
  const p3 = await send(request, owner, "POST", CHECK, { taskId: A.id, text: "Book photo" });
  expect(p3.status).toBe(200);
  const i3 = (p3.json as { item: Item }).item;
  expect(i3.text).toBe("Book photo");
  expect(i3.id).not.toBe(i1.id);

  const a200 = "a".repeat(200);
  const e200 = "😀".repeat(200);
  const lenOk = await send(request, owner, "POST", CHECK, { taskId: A.id, text: a200 });
  expect(lenOk.status).toBe(200);
  const lenBad = await send(request, owner, "POST", CHECK, { taskId: A.id, text: "a".repeat(201) });
  expect([lenBad.status, lenBad.json]).toEqual([400, { error: "text-too-long" }]);
  const emOk = await send(request, owner, "POST", CHECK, { taskId: A.id, text: e200 });
  expect(emOk.status).toBe(200);
  const emBad = await send(request, owner, "POST", CHECK, { taskId: A.id, text: "😀".repeat(201) });
  expect([emBad.status, emBad.json]).toEqual([400, { error: "text-too-long" }]);

  const cases: Array<{ data?: unknown; raw?: string; expected: unknown }> = [
    { data: { taskId: A.id, text: "" }, expected: { error: "text-required" } },
    { data: { taskId: A.id, text: "   " }, expected: { error: "text-required" } },
    { data: { taskId: A.id, text: "Bad\u0000Item" }, expected: { error: "text-bad-character" } },
    { data: { taskId: A.id }, expected: { error: "invalid" } },
    { data: { taskId: A.id, text: "x", extra: 1 }, expected: { error: "invalid" } },
    { data: { taskId: A.id, text: 5 }, expected: { error: "invalid" } },
    { data: { taskId: 5, text: "x" }, expected: { error: "invalid" } },
    { data: { taskId: "not-a-uuid", text: "x" }, expected: { error: "invalid" } },
    { raw: "not json", expected: { error: "invalid" } },
    { data: [], expected: { error: "invalid" } },
  ];
  for (const c of cases) {
    const reply = await send(request, owner, "POST", CHECK, c.data, c.raw);
    expect([reply.status, reply.json], JSON.stringify(c)).toEqual([400, c.expected]);
    const list = await send(request, owner, "GET", CHECK);
    expect(itemsOf(list), JSON.stringify(c)).toHaveLength(5);
  }

  const gone = await send(request, owner, "POST", CHECK, { taskId: GONE, text: "Valid" });
  expect([gone.status, gone.json]).toEqual([404, { error: "not-found" }]);

  const last = itemsOf(await send(request, owner, "GET", CHECK));
  expect(last.map((i) => i.text)).toEqual(["Book photo", "Fill in form", "Book photo", a200, e200]);
  expect(last.every((i) => i.done === false)).toBe(true);
  expect(last.every((i) => i.taskId === A.id)).toBe(true);
});

test("E2E-02: the checklist route ticks, changes and removes an item", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  const A = await postTask(request, owner, ids.TODO, "Renew passport", "", "medium", null);
  const B = await postTask(request, owner, ids.TODO, "File taxes", "", "medium", null);
  const i1 = await postItem(request, owner, A.id, "Book photo");
  const i2 = await postItem(request, owner, A.id, "Fill in form");
  const i3 = await postItem(request, owner, B.id, "Other");
  const copyX = tasksOf(await send(request, owner, "GET", API));

  for (const done of [true, true, false]) {
    const r = await send(request, owner, "PATCH", byId(i1.id), { done });
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ item: { id: i1.id, taskId: A.id, text: "Book photo", done } });
  }
  const t2 = await send(request, owner, "PATCH", byId(i2.id), { done: true });
  expect(t2.status).toBe(200);
  expect((t2.json as { item: Item }).item.done).toBe(true);

  const c1 = await send(request, owner, "PUT", byId(i1.id), { text: "  Book photo at the post office  " });
  expect(c1.status).toBe(200);
  expect(c1.json).toEqual({ item: { id: i1.id, taskId: A.id, text: "Book photo at the post office", done: false } });
  const c2 = await send(request, owner, "PUT", byId(i2.id), { text: "Fill in form" });
  expect(c2.status).toBe(200);
  expect(c2.json).toEqual({ item: { id: i2.id, taskId: A.id, text: "Fill in form", done: true } });

  const expectedList = [
    { id: i1.id, taskId: A.id, text: "Book photo at the post office", done: false },
    { id: i2.id, taskId: A.id, text: "Fill in form", done: true },
    { id: i3.id, taskId: B.id, text: "Other", done: false },
  ];
  const long = "a".repeat(201);
  const cases: Array<{ method: string; url: string; data?: unknown; raw?: string; expected: unknown }> = [
    { method: "PATCH", url: byId(i1.id), data: { done: "yes" }, expected: { error: "invalid" } },
    { method: "PATCH", url: byId(i1.id), data: {}, expected: { error: "invalid" } },
    { method: "PATCH", url: byId(i1.id), data: { done: true, extra: 1 }, expected: { error: "invalid" } },
    { method: "PATCH", url: byId(i1.id), data: { done: 1 }, expected: { error: "invalid" } },
    { method: "PUT", url: byId(i1.id), data: { text: "" }, expected: { error: "text-required" } },
    { method: "PUT", url: byId(i1.id), data: { text: "   " }, expected: { error: "text-required" } },
    { method: "PUT", url: byId(i1.id), data: { text: long }, expected: { error: "text-too-long" } },
    { method: "PUT", url: byId(i1.id), data: { text: "x\u0000" }, expected: { error: "text-bad-character" } },
    { method: "PUT", url: byId(i1.id), data: {}, expected: { error: "invalid" } },
    { method: "PUT", url: CHECK, data: { text: "Valid" }, expected: { error: "invalid" } },
    { method: "PATCH", url: byId("not-a-uuid"), data: { done: true }, expected: { error: "invalid" } },
    { method: "DELETE", url: CHECK, expected: { error: "invalid" } },
    { method: "DELETE", url: CHECK + "?id=", expected: { error: "invalid" } },
    { method: "PATCH", url: byId(i1.id), raw: "not json", expected: { error: "invalid" } },
  ];
  for (const c of cases) {
    const reply = await send(request, owner, c.method, c.url, c.data, c.raw);
    expect([reply.status, reply.json], JSON.stringify(c)).toEqual([400, c.expected]);
    expect(itemsOf(await send(request, owner, "GET", CHECK)).map(shape), JSON.stringify(c)).toEqual(expectedList);
  }

  for (const [method, data] of [["PATCH", { done: true }], ["PUT", { text: "Valid" }], ["DELETE", undefined]] as const) {
    const reply = await send(request, owner, method, byId(GONE), data);
    expect([reply.status, reply.json], method).toEqual([404, { error: "not-found" }]);
  }

  const del = await send(request, owner, "DELETE", byId(i1.id));
  expect([del.status, del.json]).toEqual([200, { deleted: true }]);
  expect(itemsOf(await send(request, owner, "GET", CHECK)).map(shape)).toEqual([expectedList[1], expectedList[2]]);
  const again = await send(request, owner, "DELETE", byId(i1.id));
  expect([again.status, again.json]).toEqual([404, { error: "not-found" }]);

  expect(tasksOf(await send(request, owner, "GET", API))).toEqual(copyX);
});

test("E2E-03: a task holds at most 100 checklist items", async ({ request }) => {
  test.setTimeout(120000);
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  const A = await postTask(request, owner, ids.TODO, "Renew passport", "", "medium", null);
  const B = await postTask(request, owner, ids.TODO, "File taxes", "", "medium", null);

  const made: Item[] = [];
  for (let n = 1; n <= 100; n++) {
    const reply = await send(request, owner, "POST", CHECK, { taskId: A.id, text: "Item " + n });
    expect(reply.status, "Item " + n).toBe(200);
    made.push((reply.json as { item: Item }).item);
  }
  const over = await send(request, owner, "POST", CHECK, { taskId: A.id, text: "Item 101" });
  expect([over.status, over.json]).toEqual([409, { error: "too-many" }]);
  const list = itemsOf(await send(request, owner, "GET", CHECK));
  expect(list.filter((i) => i.taskId === A.id)).toHaveLength(100);
  expect(list.some((i) => i.text === "Item 101")).toBe(false);

  const empty = await send(request, owner, "POST", CHECK, { taskId: A.id, text: "" });
  expect([empty.status, empty.json]).toEqual([400, { error: "text-required" }]);

  const other = await send(request, owner, "POST", CHECK, { taskId: B.id, text: "First" });
  expect(other.status).toBe(200);

  expect((await send(request, owner, "PATCH", byId(made[0].id), { done: true })).status).toBe(200);
  expect((await send(request, owner, "PUT", byId(made[1].id), { text: "Changed" })).status).toBe(200);

  expect((await send(request, owner, "DELETE", byId(made[99].id))).status).toBe(200);
  expect((await send(request, owner, "POST", CHECK, { taskId: A.id, text: "Item 101" })).status).toBe(200);
  const full = await send(request, owner, "POST", CHECK, { taskId: A.id, text: "Item 102" });
  expect([full.status, full.json]).toEqual([409, { error: "too-many" }]);
  expect(itemsOf(await send(request, owner, "GET", CHECK)).filter((i) => i.taskId === A.id)).toHaveLength(100);
});

test("E2E-04: only the owner reaches the checklist route, and the check runs first", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const other = await otherCookie();
  const ids = await columnIds(request, owner);
  const A = await postTask(request, owner, ids.TODO, "Renew passport", "", "medium", null);
  const i1 = await postItem(request, owner, A.id, "Book photo");
  const before = fs.readFileSync(DB_FILE, "utf8");

  const calls = async (cookie: string | null, expected: unknown, status: number): Promise<void> => {
    const replies: Reply[] = [
      await send(request, cookie, "GET", CHECK),
      await send(request, cookie, "POST", CHECK, { taskId: A.id, text: "Zed" }),
      await send(request, cookie, "PUT", byId(i1.id), { text: "Zed" }),
      await send(request, cookie, "PATCH", byId(i1.id), { done: true }),
      await send(request, cookie, "DELETE", byId(i1.id)),
      await send(request, cookie, "POST", CHECK, undefined, "not json"),
      await send(request, cookie, "PATCH", byId(i1.id), undefined, "not json"),
      await send(request, cookie, "DELETE", CHECK),
    ];
    for (const r of replies) {
      expect([r.status, r.json]).toEqual([status, expected]);
      expect(r.headers["cache-control"] ?? "").toContain("no-store");
      for (const leak of ["Book photo", "Zed", "Renew passport"]) expect(r.text).not.toContain(leak);
    }
  };
  await calls(null, { error: "not-signed-in" }, 401);
  await calls(other, { error: "not-allowed" }, 403);
  expect(fs.readFileSync(DB_FILE, "utf8")).toBe(before);

  dbBreak();
  const asNull = [await send(request, null, "GET", CHECK), await send(request, null, "POST", CHECK, { taskId: A.id, text: "Zed" })];
  const asOther = [await send(request, other, "GET", CHECK), await send(request, other, "POST", CHECK, { taskId: A.id, text: "Zed" })];
  dbFix();
  for (const r of asNull) expect([r.status, r.json]).toEqual([401, { error: "not-signed-in" }]);
  for (const r of asOther) expect([r.status, r.json]).toEqual([403, { error: "not-allowed" }]);
  expect(readDbFile()).toEqual(JSON.parse(before));

  const own = await send(request, owner, "GET", CHECK);
  expect(own.status).toBe(200);
  expect(itemsOf(own).map((i) => [i.text, i.done])).toEqual([["Book photo", false]]);

  const source = fs.readFileSync(path.join(process.cwd(), "src", "app", "api", "admin", "tasks", "checklist", "route.ts"), "utf8");
  const names = [...source.matchAll(/export (?:async function|const) (\w+)/g)].map((m) => m[1]).sort();
  expect(names).toEqual(["DELETE", "GET", "PATCH", "POST", "PUT", "dynamic"]);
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

test("E2E-05: a checklist storage failure reaches no other call", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  const A = await postTask(request, owner, ids.TODO, "Renew passport", "", "medium", null);
  const i1 = await postItem(request, owner, A.id, "Book photo");

  dbMarkCl();
  const replies = [
    await send(request, owner, "GET", CHECK),
    await send(request, owner, "POST", CHECK, { taskId: A.id, text: "Zed" }),
    await send(request, owner, "PUT", byId(i1.id), { text: "Zed" }),
    await send(request, owner, "PATCH", byId(i1.id), { done: true }),
    await send(request, owner, "DELETE", byId(i1.id)),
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
  const notes = await send(request, owner, "GET", "/api/admin/study-notes/");
  expect([notes.status, notes.json]).toEqual([200, { notes: [] }]);
  dbUnmarkCl();

  dbMark();
  const read = await send(request, owner, "GET", CHECK);
  expect(read.status).toBe(200);
  expect(itemsOf(read).map((i) => i.text)).toEqual(["Book photo"]);
  const patch = await send(request, owner, "PATCH", byId(i1.id), { done: true });
  expect(patch.status).toBe(200);
  expect((patch.json as { item: Item }).item.done).toBe(true);
  const gone = await send(request, owner, "GET", API);
  expect([gone.status, gone.json]).toEqual([503, { error: "unavailable" }]);
  dbUnmark();

  dbBreak();
  const down = await send(request, owner, "GET", CHECK);
  expect([down.status, down.json]).toEqual([503, { error: "unavailable" }]);
  dbFix();
  const back = await send(request, owner, "GET", CHECK);
  expect(back.status).toBe(200);
  expect(itemsOf(back).map((i) => i.text)).toEqual(["Book photo"]);
});

// The screens (Step 4).
const TODO_COLUMN = "To do";
const openCard = async (page: Page, title: string, column: string = TODO_COLUMN): Promise<void> => {
  await closeOpenTask(page);
  await cardButtons(page, column).filter({ hasText: title }).click();
};
const rightEdge = (locator: Locator): Promise<number> =>
  locator.first().evaluate((el) => el.getBoundingClientRect().right);
const itemsList = async (request: APIRequestContext, owner: string): Promise<Item[]> =>
  itemsOf(await send(request, owner, "GET", CHECK));

test("E2E-07: deleting a task removes its items and leaves the other task's items", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  const A = await postTask(request, owner, ids.TODO, "Renew passport", "", "medium", null);
  const B = await postTask(request, owner, ids.TODO, "File taxes", "", "medium", null);
  const i1 = await postItem(request, owner, A.id, "Book photo");
  await postItem(request, owner, A.id, "Fill in form");
  await postItem(request, owner, B.id, "Other");
  const { context, page } = await newOwnerContext(browser, 1280);
  try {
    await openTasks(page, 1280);
    await openCard(page, "Renew passport");
    await btn(detailsOf(page, TODO_COLUMN), "Delete").click();
    await btn(confirmOf(page, TODO_COLUMN), "Confirm delete").click();
    await expect(screenOf(page).getByText("Task deleted", { exact: true })).toBeVisible();

    const list = await itemsList(request, owner);
    expect(list.map((i) => i.text)).toEqual(["Other"]);
    expect(list[0].taskId).toBe(B.id);
    const patch = await send(request, owner, "PATCH", byId(i1.id), { done: true });
    expect([patch.status, patch.json]).toEqual([404, { error: "not-found" }]);
    const stored = (readDbFile()["task_checklist_items"] ?? []) as Array<{ taskId: string }>;
    expect(stored.filter((row) => row.taskId === A.id)).toHaveLength(0);
    expect(stored.filter((row) => row.taskId === B.id)).toHaveLength(1);

    await reopen(page);
    await expect(cardsIn(page, TODO_COLUMN)).toHaveCount(1);
    await expect(cardButtons(page, TODO_COLUMN).filter({ hasText: "File taxes" })).toHaveCount(1);
    await expect(cardLine(page, TODO_COLUMN, 0)).toHaveText("0 of 1 done");
    await openCard(page, "File taxes");
    const group = checklistOf(page, TODO_COLUMN);
    await expect(countOf(group)).toHaveText("0 of 1 done");
    expect(await rowTexts(group)).toEqual(["Other"]);
  } finally {
    await context.close();
  }
});

test("E2E-08: the owner adds items to the checklist and sees the count on the card", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  await postTask(request, owner, ids.TODO, "Renew passport", "", "medium", null);
  await postTask(request, owner, ids.TODO, "File taxes", "", "medium", null);
  const { context, page } = await newOwnerContext(browser, 1280);
  try {
    await openTasks(page, 1280);
    await expect(cardsIn(page, TODO_COLUMN)).toHaveCount(2);
    await expect(cardLine(page, TODO_COLUMN, 0)).toHaveCount(0);
    await expect(cardLine(page, TODO_COLUMN, 1)).toHaveCount(0);

    await openCard(page, "Renew passport");
    const group = checklistOf(page, TODO_COLUMN);
    await expect(group.getByText("No checklist items yet", { exact: true })).toHaveCount(1);
    await expect(group.getByRole("list", { name: "Checklist items", exact: true })).toHaveCount(0);
    await expect(countOf(group)).toHaveCount(0);

    await fieldOf(group).fill("Book photo");
    await addOf(group).click();
    await expect(countOf(group)).toHaveText("0 of 1 done");
    expect(await rowTexts(group)).toEqual(["Book photo"]);
    await fieldOf(group).fill("Fill in form");
    await addOf(group).click();
    await expect(countOf(group)).toHaveText("0 of 2 done");
    expect(await rowTexts(group)).toEqual(["Book photo", "Fill in form"]);
    await expect(group.getByText("No checklist items yet", { exact: true })).toHaveCount(0);
    await expect(fieldOf(group)).toHaveValue("");
    await expect(cardLine(page, TODO_COLUMN, 0)).toHaveText("0 of 2 done");
    await expect(cardLine(page, TODO_COLUMN, 1)).toHaveCount(0);
    const listed = await itemsList(request, owner);
    expect(listed.map((i) => i.text)).toEqual(["Book photo", "Fill in form"]);
    expect(listed.every((i) => i.done === false)).toBe(true);

    await fieldOf(group).fill("Book photo");
    await addOf(group).click();
    await expect(countOf(group)).toHaveText("0 of 3 done");
    expect(await rowTexts(group)).toEqual(["Book photo", "Fill in form", "Book photo"]);

    await reopen(page);
    await openCard(page, "Renew passport");
    const again = checklistOf(page, TODO_COLUMN);
    await expect(countOf(again)).toHaveText("0 of 3 done");
    expect(await rowTexts(again)).toEqual(["Book photo", "Fill in form", "Book photo"]);
    await expect(cardLine(page, TODO_COLUMN, 0)).toHaveText("0 of 3 done");
    await expect(cardLine(page, TODO_COLUMN, 1)).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("E2E-09: ticking and unticking an item updates the counts without a reload or any change to the task", async ({
  browser,
  request,
}) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  const A = await postTask(request, owner, ids.TODO, "Renew passport", "", "medium", null);
  await postTask(request, owner, ids.TODO, "File taxes", "", "medium", null);
  await postItem(request, owner, A.id, "Book photo");
  await postItem(request, owner, A.id, "Fill in form");
  const copyX = await send(request, owner, "GET", API);
  const { context, page } = await newOwnerContext(browser, 1280);
  try {
    await openTasks(page, 1280);
    await openCard(page, "Renew passport");
    const group = checklistOf(page, TODO_COLUMN);
    await page.evaluate(() => {
      (window as unknown as { __marker: number }).__marker = 1;
    });

    await boxOf(group, "Book photo").click();
    await expect(boxOf(group, "Book photo")).toBeChecked();
    await expect(countOf(group)).toHaveText("1 of 2 done");
    await expect(cardLine(page, TODO_COLUMN, 0)).toHaveText("1 of 2 done");

    await boxOf(group, "Book photo").click();
    await expect(boxOf(group, "Book photo")).not.toBeChecked();
    await expect(countOf(group)).toHaveText("0 of 2 done");
    await expect(cardLine(page, TODO_COLUMN, 0)).toHaveText("0 of 2 done");

    await boxOf(group, "Fill in form").click();
    await expect(boxOf(group, "Fill in form")).toBeChecked();
    await expect(countOf(group)).toHaveText("1 of 2 done");
    expect(await countOf(group).getAttribute("aria-live")).toBe("polite");
    expect(await countOf(group).getAttribute("role")).toBeNull();
    expect(await page.evaluate(() => (window as unknown as { __marker?: number }).__marker)).toBe(1);

    expect((await itemsList(request, owner)).map((i) => i.done)).toEqual([false, true]);
    const after = await send(request, owner, "GET", API);
    expect(after.json).toEqual(copyX.json);

    await reopen(page);
    await openCard(page, "Renew passport");
    const again = checklistOf(page, TODO_COLUMN);
    await expect(boxOf(again, "Book photo")).not.toBeChecked();
    await expect(boxOf(again, "Fill in form")).toBeChecked();
    await expect(countOf(again)).toHaveText("1 of 2 done");
    await expect(cardLine(page, TODO_COLUMN, 0)).toHaveText("1 of 2 done");
    await expect(cardLine(page, TODO_COLUMN, 1)).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("E2E-10: the owner changes the text of an item and keeps its tick", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  const A = await postTask(request, owner, ids.TODO, "Renew passport", "", "medium", null);
  const i1 = await postItem(request, owner, A.id, "Book photo");
  const i2 = await postItem(request, owner, A.id, "Fill in form");
  await tickItem(request, owner, i1.id, true);
  const { context, page } = await newOwnerContext(browser, 1280);
  try {
    await openTasks(page, 1280);
    await openCard(page, "Renew passport");
    const group = checklistOf(page, TODO_COLUMN);

    await btn(group, "Edit item Book photo").click();
    const itemField = editFormOf(group).getByRole("textbox", { name: "Item text", exact: true });
    await expect(itemField).toHaveValue("Book photo");
    await expect(itemField).toBeFocused();
    await itemField.fill("Book photo at the post office");
    await btn(editFormOf(group), "Save item").click();
    await expect(editFormOf(group)).toHaveCount(0);
    expect(await rowTexts(group)).toEqual(["Book photo at the post office", "Fill in form"]);
    await expect(boxOf(group, "Book photo at the post office")).toBeChecked();
    await expect(countOf(group)).toHaveText("1 of 2 done");
    const listed = await itemsList(request, owner);
    expect(listed.map((i) => [i.id, i.text, i.done])).toEqual([
      [i1.id, "Book photo at the post office", true],
      [i2.id, "Fill in form", false],
    ]);

    await btn(group, "Edit item Fill in form").click();
    await editFormOf(group).getByRole("textbox", { name: "Item text", exact: true }).fill("");
    await btn(editFormOf(group), "Save item").click();
    await expect(alertOf(group)).toHaveText("Write something for the item.");
    await expect(editFormOf(group)).toHaveCount(1);
    await expect(editFormOf(group).getByRole("textbox", { name: "Item text", exact: true })).toHaveValue("");
    expect((await itemsList(request, owner)).map((i) => i.text)).toEqual(["Book photo at the post office", "Fill in form"]);
    await btn(editFormOf(group), "Cancel").click();
    await expect(editFormOf(group)).toHaveCount(0);
    expect(await rowTexts(group)).toEqual(["Book photo at the post office", "Fill in form"]);

    await btn(group, "Edit item Fill in form").click();
    await btn(editFormOf(group), "Save item").click();
    await expect(editFormOf(group)).toHaveCount(0);
    expect(await rowTexts(group)).toEqual(["Book photo at the post office", "Fill in form"]);

    await reopen(page);
    await openCard(page, "Renew passport");
    const again = checklistOf(page, TODO_COLUMN);
    expect(await rowTexts(again)).toEqual(["Book photo at the post office", "Fill in form"]);
    await expect(boxOf(again, "Book photo at the post office")).toBeChecked();
    await expect(boxOf(again, "Fill in form")).not.toBeChecked();
    await expect(countOf(again)).toHaveText("1 of 2 done");
  } finally {
    await context.close();
  }
});

test("E2E-11: an empty, blank or too long item is refused with its message and the text is kept", async ({
  browser,
  request,
}) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  const A = await postTask(request, owner, ids.TODO, "Renew passport", "", "medium", null);
  await postItem(request, owner, A.id, "Book photo");
  const { context, page } = await newOwnerContext(browser, 1280);
  try {
    await openTasks(page, 1280);
    await openCard(page, "Renew passport");
    const group = checklistOf(page, TODO_COLUMN);
    const pairs: Array<[string, string]> = [
      ["", "Write something for the item."],
      ["   ", "Write something for the item."],
      ["a".repeat(201), "An item can be at most 200 characters long."],
    ];
    for (const [text, message] of pairs) {
      await fieldOf(group).fill(text);
      await addOf(group).click();
      await expect(alertOf(group)).toHaveCount(1);
      await expect(alertOf(group)).toHaveText(message);
      await expect(fieldOf(group)).toHaveValue(text);
      expect(await rowTexts(group)).toEqual(["Book photo"]);
      await expect(countOf(group)).toHaveText("0 of 1 done");
      expect(await itemsList(request, owner)).toHaveLength(1);
    }

    const ok = "a".repeat(200);
    await fieldOf(group).fill(ok);
    await addOf(group).click();
    await expect(countOf(group)).toHaveText("0 of 2 done");
    await expect(alertOf(group)).toHaveCount(0);
    await expect(fieldOf(group)).toHaveValue("");
    const texts = await rowTexts(group);
    expect(texts).toHaveLength(2);
    expect(texts[1]).toBe(ok);
    expect(await itemsList(request, owner)).toHaveLength(2);

    await fieldOf(group).fill("");
    await addOf(group).click();
    await expect(alertOf(group)).toHaveCount(1);
    await boxOf(group, "Book photo").click();
    await expect(boxOf(group, "Book photo")).toBeChecked();
    await expect(alertOf(group)).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("E2E-12: removing an item asks first, can be cancelled, can fail and is kept for good", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  const A = await postTask(request, owner, ids.TODO, "Renew passport", "", "medium", null);
  await postItem(request, owner, A.id, "Book photo");
  await postItem(request, owner, A.id, "Fill in form");
  const { context, page } = await newOwnerContext(browser, 1280);
  try {
    await openTasks(page, 1280);
    await openCard(page, "Renew passport");
    const group = checklistOf(page, TODO_COLUMN);

    await btn(group, "Remove item Book photo").click();
    const confirm = confirmItemOf(group);
    await expect(confirm).toHaveCount(1);
    expect(await confirm.textContent()).toContain('Remove the item "Book photo" permanently? This cannot be undone.');
    expect(await confirm.getByRole("button").allTextContents()).toEqual(["Cancel", "Confirm remove item"]);
    expect(await rowTexts(group)).toEqual(["Book photo", "Fill in form"]);
    await btn(confirm, "Cancel").click();
    await expect(confirmItemOf(group)).toHaveCount(0);
    expect(await rowTexts(group)).toEqual(["Book photo", "Fill in form"]);
    await expect(countOf(group)).toHaveText("0 of 2 done");
    expect(await itemsList(request, owner)).toHaveLength(2);

    await btn(group, "Remove item Book photo").click();
    await expect(confirmItemOf(group)).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(confirmItemOf(group)).toHaveCount(0);
    expect(await rowTexts(group)).toEqual(["Book photo", "Fill in form"]);

    await btn(group, "Remove item Book photo").click();
    const aborter = async (route: import("@playwright/test").Route): Promise<void> => {
      if (route.request().method() === "DELETE") await route.abort();
      else await route.continue();
    };
    await page.route(/\/api\/admin\/tasks\/checklist\/\?id=/, aborter);
    await btn(confirmItemOf(group), "Confirm remove item").click();
    await expect(alertOf(confirmItemOf(group))).toHaveText("The item could not be removed. Try again.");
    await expect(confirmItemOf(group)).toHaveCount(1);
    await page.unroute(/\/api\/admin\/tasks\/checklist\/\?id=/, aborter);
    await btn(confirmItemOf(group), "Confirm remove item").click();
    await expect(confirmItemOf(group)).toHaveCount(0);
    expect(await rowTexts(group)).toEqual(["Fill in form"]);
    await expect(countOf(group)).toHaveText("0 of 1 done");
    await expect(cardLine(page, TODO_COLUMN, 0)).toHaveText("0 of 1 done");
    expect(await itemsList(request, owner)).toHaveLength(1);

    await btn(group, "Remove item Fill in form").click();
    await btn(confirmItemOf(group), "Confirm remove item").click();
    await expect(group.getByText("No checklist items yet", { exact: true })).toBeVisible();
    await expect(countOf(group)).toHaveCount(0);
    await expect(cardLine(page, TODO_COLUMN, 0)).toHaveCount(0);
    expect(await itemsList(request, owner)).toHaveLength(0);

    await reopen(page);
    await openCard(page, "Renew passport");
    const again = checklistOf(page, TODO_COLUMN);
    await expect(again.getByText("No checklist items yet", { exact: true })).toBeVisible();
    await expect(countOf(again)).toHaveCount(0);
    await expect(cardLine(page, TODO_COLUMN, 0)).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("E2E-13: a failed save says so and keeps what the owner typed or the tick as it was", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  const A = await postTask(request, owner, ids.TODO, "Renew passport", "", "medium", null);
  const i1 = await postItem(request, owner, A.id, "Book photo");
  const saveFailed = "The item could not be saved. Try again.";
  const { context, page } = await newOwnerContext(browser, 1280);
  try {
    await openTasks(page, 1280);
    await openCard(page, "Renew passport");
    const group = checklistOf(page, TODO_COLUMN);

    await fieldOf(group).fill("Fill in form");
    dbMarkCl();
    await addOf(group).click();
    await expect(alertOf(group)).toHaveCount(1);
    await expect(alertOf(group)).toHaveText(saveFailed);
    await expect(fieldOf(group)).toHaveValue("Fill in form");
    expect(await rowTexts(group)).toEqual(["Book photo"]);
    await expect(countOf(group)).toHaveText("0 of 1 done");
    dbUnmarkCl();
    expect(await itemsList(request, owner)).toHaveLength(1);
    await addOf(group).click();
    await expect(countOf(group)).toHaveText("0 of 2 done");
    expect(await rowTexts(group)).toEqual(["Book photo", "Fill in form"]);
    await expect(fieldOf(group)).toHaveValue("");

    dbMarkCl();
    await boxOf(group, "Book photo").click();
    await expect(alertOf(group)).toHaveText(saveFailed);
    await expect(boxOf(group, "Book photo")).not.toBeChecked();
    await expect(countOf(group)).toHaveText("0 of 2 done");
    dbUnmarkCl();

    dbMarkCl();
    await btn(group, "Edit item Book photo").click();
    await editFormOf(group).getByRole("textbox", { name: "Item text", exact: true }).fill("Changed");
    await btn(editFormOf(group), "Save item").click();
    await expect(alertOf(group)).toHaveText(saveFailed);
    await expect(editFormOf(group)).toHaveCount(1);
    await expect(editFormOf(group).getByRole("textbox", { name: "Item text", exact: true })).toHaveValue("Changed");
    dbUnmarkCl();
    await btn(editFormOf(group), "Cancel").click();
    await expect(editFormOf(group)).toHaveCount(0);
    expect((await rowTexts(group))[0]).toBe("Book photo");

    const gone = await send(request, owner, "DELETE", byId(i1.id));
    expect(gone.status).toBe(200);
    await boxOf(group, "Book photo").click();
    await expect(alertOf(group)).toHaveText(saveFailed);
    expect((await itemsList(request, owner)).map((i) => i.text)).toEqual(["Fill in form"]);

    dbMarkCl();
    await reopen(page);
    await expect(screenOf(page).getByText("The board could not be loaded.")).toBeVisible();
    dbUnmarkCl();
  } finally {
    await context.close();
  }
});

test("E2E-14: a double click on Add item sends one request and adds one item", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  await postTask(request, owner, ids.TODO, "Renew passport", "", "medium", null);
  const { context, page } = await newOwnerContext(browser, 1280);
  try {
    await openTasks(page, 1280);
    let posts = 0;
    await page.route(/\/api\/admin\/tasks\/checklist\/$/, async (route) => {
      if (route.request().method() === "POST") posts += 1;
      await route.continue();
    });
    await openCard(page, "Renew passport");
    const group = checklistOf(page, TODO_COLUMN);
    await fieldOf(group).fill("Book photo");
    await addOf(group).click({ clickCount: 2 });
    await expect.poll(async () => (await rowTexts(group)).length).toBe(1);
    expect(posts).toBe(1);
    expect(await rowTexts(group)).toEqual(["Book photo"]);
    expect(await itemsList(request, owner)).toHaveLength(1);
  } finally {
    await context.close();
  }
});

test("E2E-15: the 101st item is refused with its message and the text is kept", async ({ browser, request }) => {
  test.setTimeout(120000);
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  const A = await postTask(request, owner, ids.TODO, "Renew passport", "", "medium", null);
  for (let n = 1; n <= 100; n++) await postItem(request, owner, A.id, "Item " + n);
  const { context, page } = await newOwnerContext(browser, 1280);
  try {
    await openTasks(page, 1280);
    await expect(cardLine(page, TODO_COLUMN, 0)).toHaveText("0 of 100 done");
    await openCard(page, "Renew passport");
    const group = checklistOf(page, TODO_COLUMN);
    await expect(countOf(group)).toHaveText("0 of 100 done");
    await fieldOf(group).fill("Item 101");
    await addOf(group).click();
    await expect(alertOf(group)).toHaveText("A task can hold at most 100 checklist items.");
    await expect(fieldOf(group)).toHaveValue("Item 101");
    await expect(group.getByRole("list", { name: "Checklist items", exact: true }).getByRole("listitem")).toHaveCount(100);
    expect(await itemsList(request, owner)).toHaveLength(100);
  } finally {
    await context.close();
  }
});

test("E2E-16: at 375 px in both themes the checklist fits and is readable", async ({ browser, request }) => {
  test.setTimeout(120000);
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  const A = await postTask(request, owner, ids.TODO, "Renew passport", "", "medium", null);
  const i1 = await postItem(request, owner, A.id, "Book photo");
  await tickItem(request, owner, i1.id, true);
  const long = "W".repeat(200);
  await postItem(request, owner, A.id, long);
  const { context, page } = await newOwnerContext(browser, 375);
  const fits = async (locator: Locator, label: string): Promise<void> => {
    expect(await rightEdge(locator), label + " right edge").toBeLessThanOrEqual(375);
    expect(await contrastOf(locator), label + " contrast").toBeGreaterThanOrEqual(4.5);
  };
  try {
    await openTasks(page, 375);
    for (const theme of ["light", "dark"] as const) {
      await toTheme(page, theme);
      expect(await pageWidth(page)).toBeLessThanOrEqual(375);
      await fits(cardLine(page, TODO_COLUMN, 0), theme + " card line");
      await openCard(page, "Renew passport");
      const group = checklistOf(page, TODO_COLUMN);
      await expect(countOf(group)).toBeVisible();
      expect(await pageWidth(page)).toBeLessThanOrEqual(375);
      await fits(countOf(group), theme + " count");
      const labels = group.getByRole("list", { name: "Checklist items", exact: true }).locator("label");
      await expect(labels).toHaveCount(2);
      for (let n = 0; n < 2; n++) await fits(labels.nth(n), theme + " label " + n);
      expect(await labels.nth(1).textContent()).toBe(long);
      await fits(addOf(group), theme + " add");
      await fits(btn(group, "Edit item Book photo"), theme + " edit");
      await fits(btn(group, "Remove item Book photo"), theme + " remove");

      await fieldOf(group).fill("a".repeat(201));
      await addOf(group).click();
      await expect(alertOf(group)).toBeVisible();
      await fits(alertOf(group), theme + " alert");

      await btn(group, "Remove item Book photo").click();
      const confirm = confirmItemOf(group);
      await expect(confirm).toBeVisible();
      await fits(confirm.locator("p").first(), theme + " question");
      await fits(btn(confirm, "Confirm remove item"), theme + " confirm");
      expect(await pageWidth(page)).toBeLessThanOrEqual(375);
      dbMarkCl();
      await btn(confirm, "Confirm remove item").click();
      await expect(alertOf(confirm)).toBeVisible();
      await fits(alertOf(confirm), theme + " confirm alert");
      dbUnmarkCl();
      await btn(confirm, "Cancel").click();
      await expect(confirmItemOf(group)).toHaveCount(0);
      expect(await pageWidth(page)).toBeLessThanOrEqual(375);
      await closeOpenTask(page);
      await expect(detailsOf(page, TODO_COLUMN)).toHaveCount(0);
    }
  } finally {
    await context.close();
  }
});

test("E2E-17: the checklist works from the keyboard and focus returns to where the owner was", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  const A = await postTask(request, owner, ids.TODO, "Renew passport", "", "medium", null);
  await postItem(request, owner, A.id, "Book photo");
  const { context, page } = await newOwnerContext(browser, 1280);
  try {
    await openTasks(page, 1280);
    await openCard(page, "Renew passport");
    const group = checklistOf(page, TODO_COLUMN);

    await fieldOf(group).focus();
    await page.keyboard.type("Fill in form");
    await page.keyboard.press("Enter");
    await expect(countOf(group)).toHaveText("0 of 2 done");
    expect(await rowTexts(group)).toEqual(["Book photo", "Fill in form"]);
    await expect(fieldOf(group)).toBeFocused();
    await expect(fieldOf(group)).toHaveValue("");

    await boxOf(group, "Book photo").focus();
    await page.keyboard.press("Space");
    await expect(boxOf(group, "Book photo")).toBeChecked();
    await expect(boxOf(group, "Book photo")).toBeFocused();

    await btn(group, "Edit item Book photo").focus();
    await page.keyboard.press("Enter");
    const itemField = editFormOf(group).getByRole("textbox", { name: "Item text", exact: true });
    await expect(itemField).toBeFocused();
    await expect(itemField).toHaveValue("Book photo");
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.type("Photo booked");
    await page.keyboard.press("Enter");
    await expect(editFormOf(group)).toHaveCount(0);
    expect(await rowTexts(group)).toEqual(["Photo booked", "Fill in form"]);
    await expect(btn(group, "Edit item Photo booked")).toBeFocused();

    await btn(group, "Remove item Photo booked").focus();
    await page.keyboard.press("Enter");
    await expect(btn(confirmItemOf(group), "Cancel")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(confirmItemOf(group)).toHaveCount(0);
    await expect(btn(group, "Remove item Photo booked")).toBeFocused();

    await page.keyboard.press("Enter");
    await expect(confirmItemOf(group)).toHaveCount(1);
    await btn(confirmItemOf(group), "Confirm remove item").focus();
    await page.keyboard.press("Enter");
    await expect(confirmItemOf(group)).toHaveCount(0);
    expect(await rowTexts(group)).toEqual(["Fill in form"]);
    await expect(fieldOf(group)).toBeFocused();
  } finally {
    await context.close();
  }
});

test("E2E-18: unsaved text is dropped, and a checklist works in the Done column without moving the task", async ({
  browser,
  request,
}) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  const A = await postTask(request, owner, ids.TODO, "Renew passport", "", "medium", null);
  const D = await postTask(request, owner, ids.DONE, "Finished thing", "", "medium", null);
  await postItem(request, owner, A.id, "Book photo");
  await postItem(request, owner, D.id, "Last step");
  const copyX = tasksOf(await send(request, owner, "GET", API)).map((t) => ({ ...t, finishedOn: undefined }));
  const { context, page } = await newOwnerContext(browser, 1280);
  try {
    await openTasks(page, 1280);
    await openCard(page, "Renew passport");
    await fieldOf(checklistOf(page, TODO_COLUMN)).fill("Draft item");
    await reopen(page);
    await openCard(page, "Renew passport");
    const group = checklistOf(page, TODO_COLUMN);
    await expect(fieldOf(group)).toHaveValue("");
    expect(await rowTexts(group)).toEqual(["Book photo"]);
    expect(await itemsList(request, owner)).toHaveLength(2);

    await fieldOf(group).fill("Draft item");
    await closeOpenTask(page);
    await expect(detailsOf(page, TODO_COLUMN)).toHaveCount(0);
    await openCard(page, "Renew passport");
    await expect(fieldOf(checklistOf(page, TODO_COLUMN))).toHaveValue("");

    await openCard(page, "Finished thing", "Done");
    const done = checklistOf(page, "Done");
    await boxOf(done, "Last step").click();
    await expect(boxOf(done, "Last step")).toBeChecked();
    await fieldOf(done).fill("Another");
    await addOf(done).click();
    await expect(countOf(done)).toHaveText("1 of 2 done");
    expect(await rowTexts(done)).toEqual(["Last step", "Another"]);
    await expect(boxOf(done, "Last step")).toBeChecked();
    await expect(cardLine(page, "Done", 0)).toHaveText("1 of 2 done");
    await expect(cardsIn(page, "Done")).toHaveCount(1);
    await expect(cardsIn(page, TODO_COLUMN)).toHaveCount(1);
    const after = await send(request, owner, "GET", API);
    expect(tasksOf(after).map((t) => ({ ...t, finishedOn: undefined }))).toEqual(copyX);
  } finally {
    await context.close();
  }
});

test("E2E-19: no public page or script carries a checklist, and the checklist code stays in its own files", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const { TODO } = await columnIds(request, owner);
  const statusA = await send(request, owner, "GET", "/api/admin/publish/status/");
  const secretTask = await postTask(request, owner, TODO, "Secret Task Omega", "", "medium", null);
  await postItem(request, owner, secretTask.id, "Secret Checklist Omega");
  const statusB = await send(request, owner, "GET", "/api/admin/publish/status/");
  expect([statusA.status, statusB.status]).toEqual([200, 200]);
  expect(statusB.text).toBe(statusA.text);

  const forbiddenOnPublic = [
    "Secret Task Omega",
    "Secret Checklist Omega",
    "/api/admin/tasks/checklist/",
    "No checklist items yet",
    "Checklist items",
    "Add checklist item",
  ];
  const pages: Record<string, Reply> = {};
  for (const url of ["/", "/blog/", "/rss.xml", "/sitemap.xml", "/robots.txt"]) {
    pages[url] = await send(request, null, "GET", url);
    expect([url, pages[url].status]).toEqual([url, 200]);
    for (const secret of forbiddenOnPublic) {
      expect([url, secret, pages[url].text.includes(secret)]).toEqual([url, secret, false]);
    }
  }
  const scriptsOf = (html: string): string[] => {
    const found: string[] = [];
    for (const tag of html.match(/<script\b[^>]*>/g) ?? []) {
      const src = /\ssrc="([^"]+)"/.exec(tag)?.[1];
      if (src !== undefined && (src.endsWith(".js") || src.includes(".js?"))) found.push(src.replace(/&amp;/g, "&"));
    }
    return found;
  };
  for (const url of ["/", "/blog/"]) {
    const scripts = scriptsOf(pages[url].text);
    expect([url, scripts.length > 0]).toEqual([url, true]);
    for (const src of scripts) {
      const script = await send(request, null, "GET", src);
      expect([src, script.status]).toEqual([src, 200]);
      for (const secret of forbiddenOnPublic) {
        expect([src, secret, script.text.includes(secret)]).toEqual([src, secret, false]);
      }
    }
  }

  const root = process.cwd();
  const grep = (pattern: string, ...where: string[]): string[] => {
    const run = spawnSync("git", ["grep", "-l", pattern, "--", ...(where.length > 0 ? where : ["src"])], {
      cwd: root,
      encoding: "utf8",
    });
    return run.stdout.split("\n").filter((line) => line !== "").sort();
  };
  expect(grep("@/lib/server/taskChecklistStore")).toEqual(["src/app/api/admin/tasks/checklist/route.ts"]);
  expect(grep("@/lib/admin/taskChecklistClient")).toEqual(["src/app/components/admin/useTaskDetailData.ts", "src/lib/admin/taskStores.ts"]);
  expect(grep("\\./TaskChecklist")).toEqual(["src/app/components/admin/TaskDetails.tsx"]);
  expect(
    grep(
      "taskChecklist\\|TaskChecklist\\|task_checklist\\|tasks/checklist",
      "src/app/page.tsx",
      "src/app/blog",
      "src/app/rss.xml",
      "src/app/sitemap.ts",
      "src/app/robots.ts",
      "src/lib/server/keptRead.ts",
      "src/app/api/admin/publish",
      "src/lib/server/embedding.ts",
      "src/lib/server/answer.ts",
      "src/lib/server/noteDatabase.ts",
      "src/lib/server/noteParts.ts",
    ),
  ).toEqual([]);

  const newFiles = [
    "src/lib/admin/taskChecklist.ts",
    "src/lib/server/taskChecklistSql.ts",
    "src/lib/server/taskChecklistStore.ts",
    "src/lib/admin/taskChecklistClient.ts",
    "src/app/api/admin/tasks/checklist/route.ts",
    "src/app/components/admin/TaskChecklist.tsx",
  ];
  const files = [
    ...newFiles,
    "src/app/components/admin/TaskDetails.tsx",
    "src/app/components/admin/TaskBoard.tsx",
    ...MOVED_BOARD_FILES,
    "src/app/components/admin/BoardDnd.tsx",
    "src/app/components/admin/taskBoard.module.css",
    "src/lib/server/taskStore.ts",
  ];
  for (const file of files) {
    const text = fs.readFileSync(path.join(root, file), "utf8");
    for (const bad of ["console.", "process.env", "dark:", "rgb(", "hsl(", "oklch(", "lab(", "lch("]) {
      expect([file, bad, text.includes(bad)]).toEqual([file, bad, false]);
    }
    expect([file, "hex", /#[0-9a-fA-F]{3,8}\b/.test(text)]).toEqual([file, "hex", false]);
  }
  for (const file of newFiles) {
    const text = fs.readFileSync(path.join(root, file), "utf8");
    for (const word of ["TaskBoard", "TaskForm", "TaskDetails"]) {
      expect([file, word, text.includes(word)]).toEqual([file, word, false]);
    }
  }
});

test("E2E-20: CLAUDE.md and Reference.md name the checklist route, table and components", () => {
  const root = process.cwd();
  const claude = fs.readFileSync(path.join(root, "CLAUDE.md"), "utf8");
  const reference = fs.readFileSync(path.join(root, "Reference.md"), "utf8");
  const lines = claude.split("\n");
  const routeLines = lines.filter(
    (line) => line.includes("`/api/admin/tasks/checklist/`") && line.includes("src/app/api/admin/tasks/checklist/route.ts") && line.includes("PATCH"),
  );
  expect(routeLines.length).toBeGreaterThanOrEqual(1);
  const tasksLines = lines.filter((line) => line.includes("`/api/admin/tasks/`") && line.includes("src/app/api/admin/tasks/route.ts"));
  expect(tasksLines).toHaveLength(1);
  expect(tasksLines[0]).toContain("DELETE?id=");
  expect(claude).toContain("task_checklist_items");
  expect(claude).toContain("the `tasks` table");
  for (const word of ["TaskChecklist", "taskChecklistStore", "taskChecklistClient"]) {
    expect([word, reference.includes(word)]).toEqual([word, true]);
  }
  for (const word of ["TaskForm", "TaskDetails", "taskStore", "TagManager", "BoardDnd"]) {
    expect([word, reference.includes(word)]).toEqual([word, true]);
  }
});
