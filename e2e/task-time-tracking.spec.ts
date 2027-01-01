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
const NOTES = "/api/admin/tasks/notes/";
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
    dbUnsetFlag("taskTimeUnreachable");
    dbUnsetFlag("taskTimeNow");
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
  options: { light?: boolean; timezoneId?: string } = {},
): Promise<{ context: BrowserContext; page: Page }> {
  const base = baseUrlOf();
  const context = await browser.newContext({
    baseURL: base,
    viewport: { width, height: 800 },
    colorScheme: options.light ? "light" : undefined,
    timezoneId: options.timezoneId,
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
const TIME = "/api/admin/tasks/time/";
const dbMarkTime = (): void => dbSetFlag("taskTimeUnreachable");
const dbUnmarkTime = (): void => dbUnsetFlag("taskTimeUnreachable");
function dbSetClock(iso: string): void {
  const content = readDbFile();
  content.taskTimeNow = iso;
  writeDbFile(content);
}
const dbClearClock = (): void => dbUnsetFlag("taskTimeNow");

type Entry = { id: string; taskId: string; minutes: number; date: string };
type Timer = { taskId: string; startedAt: string };
async function postEntry(
  request: APIRequestContext,
  owner: string,
  taskId: string,
  minutes: number,
  date: string,
): Promise<Entry> {
  const reply = await send(request, owner, "POST", TIME, { taskId, minutes, date });
  expect(reply.status).toBe(200);
  return (reply.json as { entry: Entry }).entry;
}
async function startTimer(request: APIRequestContext, owner: string, taskId: string): Promise<unknown> {
  const reply = await send(request, owner, "PUT", TIME + "?taskId=" + encodeURIComponent(taskId));
  expect(reply.status).toBe(200);
  return reply.json;
}
async function stopTimer(request: APIRequestContext, owner: string, taskId: string): Promise<Entry> {
  const reply = await send(request, owner, "DELETE", TIME + "?taskId=" + encodeURIComponent(taskId));
  expect(reply.status).toBe(200);
  return (reply.json as { entry: Entry }).entry;
}
const timeRead = (reply: Reply): { entries: Entry[]; timers: Timer[]; now: string } =>
  reply.json as { entries: Entry[]; timers: Timer[]; now: string };
const timeGroup = (page: Page, column: string): Locator =>
  detailsOf(page, column).getByRole("group", { name: "Time tracking", exact: true });
const totalOf = (group: Locator): Locator => group.getByText(/^Time spent: /);
const runningOf = (group: Locator): Locator => group.getByText(/^Timer running: /);
const entryList = (group: Locator): Locator => group.getByRole("list", { name: "Time entries newest first", exact: true });
const entryRows = (group: Locator): Locator => entryList(group).getByRole("listitem");
const entryTexts = (group: Locator): Promise<string[]> => entryList(group).locator("li > p").allTextContents();
const entryDates = (group: Locator): Promise<string[]> => entryList(group).locator("li time").allTextContents();
const minutesField = (group: Locator): Locator => group.getByRole("textbox", { name: "Minutes spent", exact: true });
const dateField = (group: Locator): Locator => group.getByLabel("Entry date", { exact: true });
const timeAlert = (group: Locator): Locator => group.getByRole("alert");
const timeConfirm = (group: Locator): Locator =>
  group.getByRole("group", { name: "Confirm time entry deletion", exact: true });

// Referenced so the fixtures stay available to the later steps' tests without lint noise.
void [
  GONE, otherCookie, columnIds, postTask, tasksOf, dbBreak, dbFix, dbMark, dbUnmark, newOwnerContext, openTasks, reopen,
  toTheme, pageWidth, contrastOf, listOf, tasksIn, cardsIn, cardButtons, detailsOf, confirmOf, statusOf, adminMenu,
  mainBar, sheetOf, btn, CHECK, COLUMNS, TAGS, API, PANEL, ownerCookie, send, dbReset, UUID, openCard, rightEdge, NOTES,
  TIME, dbMarkTime, dbUnmarkTime, dbSetClock, dbClearClock, postEntry, startTimer, stopTimer, timeRead, timeGroup,
  totalOf, runningOf, entryList, entryRows, entryTexts, entryDates, minutesField, dateField, timeAlert, timeConfirm,
];

test("E2E-06: the migration holds exactly the five statements and they match the first-use SQL", () => {
  const dir = path.join(process.cwd(), "supabase", "migrations");
  const files = fs.readdirSync(dir).filter((name) => /^\d{14}_task_time\.sql$/.test(name));
  expect(files).toHaveLength(1);
  expect(files[0] > "20261208050000_task_notes.sql").toBe(true);

  const raw = fs.readFileSync(path.join(dir, files[0]), "utf8");
  const collapse = (text: string): string => text.replace(/\s+/g, " ").trim();
  const lower = collapse(raw).toLowerCase();
  for (const phrase of [
    "create table if not exists task_time_entries",
    "create table if not exists task_timers",
    "check (minutes >= 0)",
    "task_id text primary key references tasks (id) on delete cascade",
    "create index if not exists task_time_entries_task_id",
  ]) {
    expect(lower, phrase).toContain(phrase);
  }
  expect(lower.split("enable row level security").length - 1).toBe(2);
  expect(lower.split("references tasks (id) on delete cascade").length - 1).toBe(2);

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
  expect(statements).toHaveLength(5);

  const sqlPath = path.join(process.cwd(), "src", "lib", "server", "taskTimeSql.ts");
  expect(fs.existsSync(sqlPath), "src/lib/server/taskTimeSql.ts exists").toBe(true);
  const sqlText = collapse(fs.readFileSync(sqlPath, "utf8"));
  for (const statement of statements) {
    expect(sqlText, statement).toContain(statement);
  }
});

// ---- Step 2: the time service, the cascade on the stand-in and the route ----

const T0 = "2026-12-08T04:00:00.000Z";
const withQuery = (query: string): string => TIME + query;
const idQuery = (taskId: string): string => TIME + "?taskId=" + encodeURIComponent(taskId);

test("E2E-01: a hand entry is checked in order, dated by the Singapore day and listed newest first", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  const A = await postTask(request, owner, ids.TODO, "Renew passport", "", "medium", null);
  dbSetClock(T0);

  const first = await send(request, owner, "GET", TIME);
  expect(first.status).toBe(200);
  expect(first.json).toEqual({ entries: [], timers: [], now: T0 });
  expect(first.headers["cache-control"]).toContain("no-store");

  const add = (body: unknown, raw?: string): Promise<Reply> => send(request, owner, "POST", TIME, body, raw);
  const base = { taskId: A.id, minutes: 30, date: "2026-12-08" };

  const r1 = await add({ taskId: A.id, minutes: 25, date: "2026-12-08" });
  const r2 = await add({ taskId: A.id, minutes: 25, date: "2026-12-08" });
  const r3 = await add({ taskId: A.id, minutes: 90, date: "2026-12-07" });
  const r4 = await add({ taskId: A.id, minutes: 1, date: "2026-12-08" });
  const r5 = await add({ taskId: A.id, minutes: 1440, date: "2026-12-08" });
  for (const r of [r1, r2, r3, r4, r5]) expect(r.status).toBe(200);
  const e1 = (r1.json as { entry: Entry }).entry;
  const e2 = (r2.json as { entry: Entry }).entry;
  expect(Object.keys(e1).sort()).toEqual(["date", "id", "minutes", "taskId"]);
  expect(e1.id).toMatch(UUID);
  expect({ taskId: e1.taskId, minutes: e1.minutes, date: e1.date }).toEqual({ taskId: A.id, minutes: 25, date: "2026-12-08" });
  expect(e2.minutes).toBe(25);
  expect(e2.date).toBe("2026-12-08");
  expect(e2.id).not.toBe(e1.id);

  const refusals: Array<[string, Reply["status"], string, unknown, string?]> = [
    ["null minutes", 400, "minutes-required", { ...base, minutes: null }],
    ["0", 400, "minutes-too-small", { ...base, minutes: 0 }],
    ["-5", 400, "minutes-too-small", { ...base, minutes: -5 }],
    ["0.5", 400, "minutes-not-whole", { ...base, minutes: 0.5 }],
    ["1.5", 400, "minutes-not-whole", { ...base, minutes: 1.5 }],
    ["1441", 400, "minutes-too-large", { ...base, minutes: 1441 }],
    ["1e400", 400, "minutes-too-large", undefined, `{"taskId":"${A.id}","minutes":1e400,"date":"2026-12-08"}`],
    ["string minutes", 400, "invalid", { ...base, minutes: "25" }],
    ["missing minutes", 400, "invalid", { taskId: A.id, date: "2026-12-08" }],
    ["extra key", 400, "invalid", { ...base, note: "x" }],
    ["empty date", 400, "date-required", { ...base, date: "" }],
    ["2026-02-30", 400, "date-invalid", { ...base, date: "2026-02-30" }],
    ["8 Dec 2026", 400, "date-invalid", { ...base, date: "8 Dec 2026" }],
    ["future day", 400, "date-in-future", { ...base, date: "2026-12-09" }],
    ["date 5", 400, "invalid", { ...base, date: 5 }],
    ["taskId 5", 400, "invalid", { ...base, taskId: 5 }],
    ["not-a-uuid", 400, "invalid", { ...base, taskId: "not-a-uuid" }],
    ["not json", 400, "invalid", undefined, "not json"],
    ["array", 400, "invalid", []],
    ["minutes before date", 400, "minutes-too-small", { ...base, minutes: 0, date: "2026-12-09" }],
  ];
  for (const [label, status, code, body, raw] of refusals) {
    const r = await add(body, raw);
    expect([label, r.status, r.json]).toEqual([label, status, { error: code }]);
    const read = await send(request, owner, "GET", TIME);
    expect([label, timeRead(read).entries.length]).toEqual([label, 5]);
  }

  const gone = await add({ taskId: GONE, minutes: 30, date: "2026-12-08" });
  expect([gone.status, gone.json]).toEqual([404, { error: "not-found" }]);

  dbSetClock("2026-12-08T15:59:59.000Z");
  const s1 = await add({ taskId: A.id, minutes: 2, date: "2026-12-09" });
  expect([s1.status, s1.json]).toEqual([400, { error: "date-in-future" }]);
  expect((await add({ taskId: A.id, minutes: 2, date: "2026-12-08" })).status).toBe(200);
  dbSetClock("2026-12-08T16:00:00.000Z");
  const s3 = await add({ taskId: A.id, minutes: 3, date: "2026-12-09" });
  expect(s3.status).toBe(200);
  expect((s3.json as { entry: Entry }).entry.date).toBe("2026-12-09");
  const s4 = await add({ taskId: A.id, minutes: 4, date: "2026-12-10" });
  expect([s4.status, s4.json]).toEqual([400, { error: "date-in-future" }]);

  const last = timeRead(await send(request, owner, "GET", TIME));
  expect(last.entries).toHaveLength(7);
  expect(last.entries.every((e) => e.taskId === A.id)).toBe(true);
  expect(last.entries.map((e) => e.minutes)).toEqual([3, 2, 1440, 1, 25, 25, 90]);
  expect(last.entries.map((e) => e.date)).toEqual([
    "2026-12-09", "2026-12-08", "2026-12-08", "2026-12-08", "2026-12-08", "2026-12-08", "2026-12-07",
  ]);
  expect(last.timers).toEqual([]);
});

test("E2E-02: a timer is started once per task, stopped into one entry dated by its start day", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  const A = await postTask(request, owner, ids.TODO, "Renew passport", "", "medium", null);
  const B = await postTask(request, owner, ids.TODO, "File taxes", "", "medium", null);

  dbSetClock(T0);
  const s1 = await send(request, owner, "PUT", idQuery(A.id));
  expect(s1.status).toBe(200);
  expect(s1.json).toEqual({ timer: { taskId: A.id, startedAt: T0 }, now: T0 });

  dbSetClock("2026-12-08T04:05:00.000Z");
  const again = await send(request, owner, "PUT", idQuery(A.id));
  expect([again.status, again.json]).toEqual([409, { error: "timer-running" }]);
  const sb = await send(request, owner, "PUT", idQuery(B.id));
  expect(sb.status).toBe(200);
  expect((sb.json as { timer: Timer }).timer.startedAt).toBe("2026-12-08T04:05:00.000Z");
  const g2 = timeRead(await send(request, owner, "GET", TIME));
  expect(g2.entries).toEqual([]);
  expect(g2.now).toBe("2026-12-08T04:05:00.000Z");
  expect(g2.timers).toEqual([
    { taskId: A.id, startedAt: T0 },
    { taskId: B.id, startedAt: "2026-12-08T04:05:00.000Z" },
  ]);

  const expectRefusal = async (method: string, url: string, status: number, code: string): Promise<void> => {
    const r = await send(request, owner, method, url);
    expect([method, url, r.status, r.json]).toEqual([method, url, status, { error: code }]);
  };
  await expectRefusal("PUT", TIME, 400, "invalid");
  await expectRefusal("PUT", withQuery("?taskId=not-a-uuid"), 400, "invalid");
  await expectRefusal("PUT", idQuery(GONE), 404, "not-found");
  await expectRefusal("DELETE", TIME, 400, "invalid");
  await expectRefusal("DELETE", withQuery("?taskId="), 400, "invalid");
  await expectRefusal("DELETE", withQuery(`?id=${GONE}&taskId=${A.id}`), 400, "invalid");
  await expectRefusal("DELETE", idQuery(GONE), 404, "not-found");
  await expectRefusal("DELETE", withQuery(`?id=${GONE}`), 404, "not-found");
  await expectRefusal("DELETE", withQuery("?id=not-a-uuid"), 400, "invalid");

  dbSetClock("2026-12-08T04:25:59.999Z");
  const stopA = await send(request, owner, "DELETE", idQuery(A.id));
  expect(stopA.status).toBe(200);
  const entryA = (stopA.json as { entry: Entry }).entry;
  expect(entryA.id).toMatch(UUID);
  expect({ taskId: entryA.taskId, minutes: entryA.minutes, date: entryA.date }).toEqual({
    taskId: A.id, minutes: 25, date: "2026-12-08",
  });
  const g4 = timeRead(await send(request, owner, "GET", TIME));
  expect(g4.timers).toEqual([{ taskId: B.id, startedAt: "2026-12-08T04:05:00.000Z" }]);
  expect(g4.entries).toEqual([entryA]);

  await expectRefusal("DELETE", idQuery(A.id), 404, "not-found");

  dbSetClock("2026-12-08T04:05:30.000Z");
  const stopB = await send(request, owner, "DELETE", idQuery(B.id));
  expect(stopB.status).toBe(200);
  const entryB = (stopB.json as { entry: Entry }).entry;
  expect([entryB.minutes, entryB.date]).toEqual([0, "2026-12-08"]);

  dbSetClock("2026-12-08T15:30:00.000Z");
  expect((await send(request, owner, "PUT", idQuery(A.id))).status).toBe(200);
  dbSetClock("2026-12-08T17:10:00.000Z");
  const stop7 = await send(request, owner, "DELETE", idQuery(A.id));
  expect(stop7.status).toBe(200);
  expect([(stop7.json as { entry: Entry }).entry.minutes, (stop7.json as { entry: Entry }).entry.date]).toEqual([
    100, "2026-12-08",
  ]);

  dbSetClock("2026-12-08T16:00:00.000Z");
  expect((await send(request, owner, "PUT", idQuery(B.id))).status).toBe(200);
  dbSetClock("2026-12-10T16:00:00.000Z");
  const stop8 = await send(request, owner, "DELETE", idQuery(B.id));
  expect(stop8.status).toBe(200);
  expect([(stop8.json as { entry: Entry }).entry.minutes, (stop8.json as { entry: Entry }).entry.date]).toEqual([
    2880, "2026-12-09",
  ]);

  dbSetClock("2026-12-09T04:00:00.000Z");
  expect((await send(request, owner, "PUT", idQuery(A.id))).status).toBe(200);
  dbSetClock("2026-12-09T03:00:00.000Z");
  const stop9 = await send(request, owner, "DELETE", idQuery(A.id));
  expect(stop9.status).toBe(200);
  expect([(stop9.json as { entry: Entry }).entry.minutes, (stop9.json as { entry: Entry }).entry.date]).toEqual([
    0, "2026-12-09",
  ]);
  const g9 = timeRead(await send(request, owner, "GET", TIME));
  expect(g9.entries.map((e) => e.minutes)).toEqual([0, 2880, 100, 0, 25]);
  expect(g9.entries.map((e) => e.taskId)).toEqual([A.id, B.id, A.id, B.id, A.id]);
  expect(g9.entries.map((e) => e.date)).toEqual(["2026-12-09", "2026-12-09", "2026-12-08", "2026-12-08", "2026-12-08"]);
  expect(g9.timers).toEqual([]);

  dbSetClock("not a date");
  const t0 = Date.now();
  const s10 = await send(request, owner, "PUT", idQuery(A.id));
  const t1 = Date.now();
  expect(s10.status).toBe(200);
  const started = Date.parse((s10.json as { timer: Timer }).timer.startedAt);
  const nowMs = Date.parse((s10.json as { now: string }).now);
  expect(started).toBeGreaterThanOrEqual(t0);
  expect(started).toBeLessThanOrEqual(t1);
  expect(nowMs).toBeGreaterThanOrEqual(t0);
  expect(nowMs).toBeLessThanOrEqual(t1);
  const stop10 = await send(request, owner, "DELETE", idQuery(A.id));
  expect(stop10.status).toBe(200);
  expect((stop10.json as { entry: Entry }).entry.minutes).toBe(0);
});

test("E2E-03: a task holds at most 500 entries and a refused stop keeps the timer", async ({ request }) => {
  test.setTimeout(240000);
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  const A = await postTask(request, owner, ids.TODO, "Renew passport", "", "medium", null);
  const B = await postTask(request, owner, ids.TODO, "File taxes", "", "medium", null);
  dbSetClock(T0);
  await startTimer(request, owner, A.id);

  const body = { taskId: A.id, minutes: 1, date: "2026-12-08" };
  for (let i = 0; i < 500; i += 1) {
    const r = await send(request, owner, "POST", TIME, body);
    if (r.status !== 200) expect([i, r.status]).toEqual([i, 200]);
  }
  const over = await send(request, owner, "POST", TIME, body);
  expect([over.status, over.json]).toEqual([409, { error: "too-many" }]);
  const g3 = timeRead(await send(request, owner, "GET", TIME));
  expect(g3.entries.filter((e) => e.taskId === A.id)).toHaveLength(500);
  expect(g3.timers).toEqual([{ taskId: A.id, startedAt: T0 }]);

  const small = await send(request, owner, "POST", TIME, { ...body, minutes: 0 });
  expect([small.status, small.json]).toEqual([400, { error: "minutes-too-small" }]);
  expect((await send(request, owner, "POST", TIME, { taskId: B.id, minutes: 7, date: "2026-12-08" })).status).toBe(200);

  dbSetClock("2026-12-08T04:30:00.000Z");
  const refused = await send(request, owner, "DELETE", idQuery(A.id));
  expect([refused.status, refused.json]).toEqual([409, { error: "too-many" }]);
  const g6 = timeRead(await send(request, owner, "GET", TIME));
  expect(g6.timers).toEqual([{ taskId: A.id, startedAt: T0 }]);
  expect(g6.entries.filter((e) => e.taskId === A.id)).toHaveLength(500);

  const firstId = g6.entries.filter((e) => e.taskId === A.id)[0].id;
  const anotherId = g6.entries.filter((e) => e.taskId === A.id)[1].id;
  expect((await send(request, owner, "DELETE", withQuery("?id=" + firstId))).status).toBe(200);
  expect((await send(request, owner, "POST", TIME, body)).status).toBe(200);
  const full = await send(request, owner, "POST", TIME, body);
  expect([full.status, full.json]).toEqual([409, { error: "too-many" }]);
  expect((await send(request, owner, "DELETE", withQuery("?id=" + anotherId))).status).toBe(200);
  const stop = await send(request, owner, "DELETE", idQuery(A.id));
  expect(stop.status).toBe(200);
  expect([(stop.json as { entry: Entry }).entry.minutes, (stop.json as { entry: Entry }).entry.date]).toEqual([
    30, "2026-12-08",
  ]);
  const g7 = timeRead(await send(request, owner, "GET", TIME));
  expect(g7.entries.filter((e) => e.taskId === A.id)).toHaveLength(500);
  expect(g7.timers).toEqual([]);
});

test("E2E-04: only the owner reaches the time route and every refusal comes before any read or write", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const other = await otherCookie();
  const ids = await columnIds(request, owner);
  const A = await postTask(request, owner, ids.TODO, "Renew passport", "", "medium", null);
  dbSetClock(T0);
  const e1 = await postEntry(request, owner, A.id, 25, "2026-12-08");
  await startTimer(request, owner, A.id);
  const before = fs.readFileSync(DB_FILE, "utf8");

  const calls = (): Array<[string, string, unknown?, string?]> => [
    ["GET", TIME],
    ["POST", TIME, { taskId: A.id, minutes: 30, date: "2026-12-08" }],
    ["PUT", idQuery(A.id)],
    ["DELETE", idQuery(A.id)],
    ["DELETE", withQuery("?id=" + e1.id)],
    ["POST", TIME, undefined, "not json"],
    ["PUT", TIME],
    ["DELETE", TIME],
  ];
  const leaks = ["minutes", "startedAt", "Renew passport", T0];
  for (const [cookie, status, code] of [
    [null, 401, "not-signed-in"],
    [other, 403, "not-allowed"],
  ] as Array<[string | null, number, string]>) {
    for (const [method, url, data, raw] of calls()) {
      const r = await send(request, cookie, method, url, data, raw);
      expect([method, url, r.status, r.json]).toEqual([method, url, status, { error: code }]);
      expect(r.headers["cache-control"]).toContain("no-store");
      for (const leak of leaks) expect(r.text).not.toContain(leak);
    }
  }
  expect(fs.readFileSync(DB_FILE, "utf8")).toBe(before);

  dbBreak();
  for (const [cookie, status, code] of [
    [null, 401, "not-signed-in"],
    [other, 403, "not-allowed"],
  ] as Array<[string | null, number, string]>) {
    const g = await send(request, cookie, "GET", TIME);
    expect([g.status, g.json]).toEqual([status, { error: code }]);
    const p = await send(request, cookie, "POST", TIME, { taskId: A.id, minutes: 30, date: "2026-12-08" });
    expect([p.status, p.json]).toEqual([status, { error: code }]);
  }
  dbFix();
  const read = timeRead(await send(request, owner, "GET", TIME));
  expect(read.entries).toEqual([e1]);
  expect(read.timers).toEqual([{ taskId: A.id, startedAt: T0 }]);

  const source = fs.readFileSync(path.join(process.cwd(), "src", "app", "api", "admin", "tasks", "time", "route.ts"), "utf8");
  const names = [...source.matchAll(/export (?:async function|const) (\w+)/g)].map((m) => m[1]).sort();
  expect(names).toEqual(["DELETE", "GET", "POST", "PUT", "dynamic"]);
  expect(source).toContain('export const dynamic = "force-dynamic"');
  for (const handler of ["GET", "POST", "PUT", "DELETE"]) {
    const start = source.indexOf(`export async function ${handler}(`);
    expect(start, handler).toBeGreaterThanOrEqual(0);
    const next = source.indexOf("\nexport ", start + 1);
    const body = source.slice(start, next === -1 ? undefined : next);
    const guard = body.indexOf("refusal()");
    expect(guard, handler + " calls refusal()").toBeGreaterThanOrEqual(0);
    for (const marker of ["request.json()", "readBody(", "service."]) {
      const at = body.indexOf(marker);
      if (at !== -1) expect(guard, `${handler}: refusal() before ${marker}`).toBeLessThan(at);
    }
  }
});

test("E2E-05: a time storage failure reaches no other call and a broken tasks store does not stop time", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  const A = await postTask(request, owner, ids.TODO, "Renew passport", "", "medium", null);
  dbSetClock(T0);
  const e1 = await postEntry(request, owner, A.id, 25, "2026-12-08");

  dbMarkTime();
  const down: Array<[string, string, unknown?]> = [
    ["GET", TIME],
    ["POST", TIME, { taskId: A.id, minutes: 30, date: "2026-12-08" }],
    ["PUT", idQuery(A.id)],
    ["DELETE", idQuery(A.id)],
    ["DELETE", withQuery("?id=" + e1.id)],
  ];
  for (const [method, url, data] of down) {
    const r = await send(request, owner, method, url, data);
    expect([method, r.status, r.json]).toEqual([method, 503, { error: "unavailable" }]);
    expect(r.text).not.toContain("ECONNREFUSED");
    expect(r.text).not.toContain("password");
  }
  const tasks = await send(request, owner, "GET", API);
  expect(tasks.status).toBe(200);
  expect(tasksOf(tasks).map((t) => t.id)).toEqual([A.id]);
  expect((await send(request, owner, "GET", COLUMNS)).status).toBe(200);
  expect((await send(request, owner, "GET", TAGS)).status).toBe(200);
  const check = await send(request, owner, "GET", CHECK);
  expect([check.status, check.json]).toEqual([200, { items: [] }]);
  const notes = await send(request, owner, "GET", NOTES);
  expect([notes.status, notes.json]).toEqual([200, { notes: [] }]);
  const study = await send(request, owner, "GET", "/api/admin/study-notes/");
  expect([study.status, study.json]).toEqual([200, { notes: [] }]);
  dbUnmarkTime();

  dbMark();
  const g = await send(request, owner, "GET", TIME);
  expect(g.status).toBe(200);
  expect(timeRead(g).entries).toEqual([e1]);
  const p = await send(request, owner, "POST", TIME, { taskId: A.id, minutes: 30, date: "2026-12-08" });
  expect(p.status).toBe(200);
  expect((p.json as { entry: Entry }).entry.minutes).toBe(30);
  const t = await send(request, owner, "GET", API);
  expect([t.status, t.json]).toEqual([503, { error: "unavailable" }]);
  dbUnmark();

  dbBreak();
  const broken = await send(request, owner, "GET", TIME);
  expect([broken.status, broken.json]).toEqual([503, { error: "unavailable" }]);
  dbFix();
  const fixed = await send(request, owner, "GET", TIME);
  expect(fixed.status).toBe(200);
  expect(timeRead(fixed).entries).toHaveLength(2);
});

test("E2E-07: deleting a task on the stand-in drops its entries and timer and leaves other tasks alone", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  const A = await postTask(request, owner, ids.TODO, "Renew passport", "", "medium", null);
  const B = await postTask(request, owner, ids.TODO, "File taxes", "", "medium", null);
  const C = await postTask(request, owner, ids.TODO, "Plain task", "", "medium", null);
  dbSetClock(T0);
  await postEntry(request, owner, A.id, 25, "2026-12-08");
  await postEntry(request, owner, A.id, 90, "2026-12-08");
  await startTimer(request, owner, A.id);
  const b1 = await postEntry(request, owner, B.id, 10, "2026-12-08");
  await startTimer(request, owner, B.id);

  const del = await send(request, owner, "DELETE", API + "?id=" + A.id);
  expect(del.status).toBe(200);
  const read = timeRead(await send(request, owner, "GET", TIME));
  expect(read.entries).toEqual([b1]);
  expect(read.timers).toHaveLength(1);
  expect(read.timers[0].taskId).toBe(B.id);

  const listsOf = (): { entries: Array<{ taskId: string }>; timers: Array<{ taskId: string }> } => {
    const file = readDbFile();
    return {
      entries: (file["task_time_entries"] ?? []) as Array<{ taskId: string }>,
      timers: (file["task_timers"] ?? []) as Array<{ taskId: string }>,
    };
  };
  const afterA = listsOf();
  expect(afterA.entries.filter((e) => e.taskId === A.id)).toHaveLength(0);
  expect(afterA.timers.filter((e) => e.taskId === A.id)).toHaveLength(0);
  expect(afterA.entries.filter((e) => e.taskId === B.id)).toHaveLength(1);
  expect(afterA.timers.filter((e) => e.taskId === B.id)).toHaveLength(1);

  const put = await send(request, owner, "PUT", idQuery(A.id));
  expect([put.status, put.json]).toEqual([404, { error: "not-found" }]);
  const stop = await send(request, owner, "DELETE", idQuery(A.id));
  expect([stop.status, stop.json]).toEqual([404, { error: "not-found" }]);
  const gone = await send(request, owner, "DELETE", withQuery("?id=" + "00000000-0000-4000-8000-000000000000"));
  expect([gone.status, gone.json]).toEqual([404, { error: "not-found" }]);

  const copy = JSON.stringify(listsOf());
  const delC = await send(request, owner, "DELETE", API + "?id=" + C.id);
  expect(delC.status).toBe(200);
  expect(JSON.stringify(listsOf())).toBe(copy);
});

// ---- Step 4: the board wiring (the screens) ----

const T0_ISO = "2026-12-08T04:00:00.000Z";
const DAY = "2026-12-08";
const getTime = async (request: APIRequestContext, owner: string): Promise<ReturnType<typeof timeRead>> =>
  timeRead(await send(request, owner, "GET", TIME));
const textOf = async (locator: Locator): Promise<string> => (await locator.textContent()) ?? "";
const moveGroupOf = (page: Page, column: string): Locator =>
  detailsOf(page, column).getByRole("group", { name: "Move task", exact: true });
const columnGroupOf = (page: Page, column: string): Locator =>
  detailsOf(page, column).getByRole("group", { name: "Move to column", exact: true });
const ALERT_SAVE = "The time could not be saved. Try again.";
const ALERT_DELETE = "The time entry could not be deleted. Try again.";

test("E2E-08: the owner starts and stops a timer, the entry is dated by the Singapore start day and the card shows the total", async ({
  browser,
  request,
}) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  const A = await postTask(request, owner, ids.TODO, "Renew passport", "", "medium", null);
  await postTask(request, owner, ids.TODO, "File taxes", "", "medium", null);
  dbSetClock(T0_ISO);
  const { context, page } = await newOwnerContext(browser, 1280, { timezoneId: "Pacific/Kiritimati" });
  try {
    await openTasks(page, 1280);
    const X0 = await textOf(cardsIn(page, "To do").nth(0));
    const X1 = await textOf(cardsIn(page, "To do").nth(1));

    await openCard(page, "Renew passport");
    const group = timeGroup(page, "To do");
    await expect(totalOf(group)).toHaveText("Time spent: 0 min");
    await expect(btn(group, "Start timer")).toHaveCount(1);
    await expect(btn(group, "Stop timer")).toHaveCount(0);
    await expect(runningOf(group)).toHaveCount(0);
    await expect(entryList(group)).toHaveCount(0);
    await expect(group.getByText("No time entries yet.", { exact: true })).toHaveCount(1);

    await btn(group, "Start timer").click();
    await expect(runningOf(group)).toHaveText("Timer running: 0 min");
    await expect(btn(group, "Start timer")).toHaveCount(0);
    await expect(btn(group, "Stop timer")).toHaveCount(1);
    const g2 = await getTime(request, owner);
    expect(g2.entries).toEqual([]);
    expect(g2.timers).toEqual([{ taskId: A.id, startedAt: T0_ISO }]);

    dbSetClock("2026-12-08T04:25:00.000Z");
    await btn(group, "Stop timer").click();
    await expect(totalOf(group)).toHaveText("Time spent: 25 min");
    await expect(runningOf(group)).toHaveCount(0);
    expect(await entryTexts(group)).toEqual(["25 min"]);
    expect(await entryDates(group)).toEqual(["8 Dec 2026"]);
    await expect(btn(group, "Start timer")).toHaveCount(1);
    await expect(btn(group, "Stop timer")).toHaveCount(0);
    const g3 = await getTime(request, owner);
    expect(g3.timers).toEqual([]);
    expect(g3.entries).toHaveLength(1);
    expect({ taskId: g3.entries[0].taskId, minutes: g3.entries[0].minutes, date: g3.entries[0].date }).toEqual({
      taskId: A.id, minutes: 25, date: DAY,
    });
    await expect(cardsIn(page, "To do").nth(0)).toContainText("25 min spent");
    await expect(cardsIn(page, "To do").nth(0)).not.toContainText("Time spent");
    expect(await textOf(cardsIn(page, "To do").nth(1))).toBe(X1);

    await reopen(page);
    await openCard(page, "Renew passport");
    await expect(totalOf(group)).toHaveText("Time spent: 25 min");
    expect(await entryTexts(group)).toEqual(["25 min"]);
    expect(await entryDates(group)).toEqual(["8 Dec 2026"]);
    await expect(cardsIn(page, "To do").nth(0)).toContainText("25 min spent");
    expect(X0).not.toContain("spent");

    dbSetClock("2026-12-08T05:00:00.000Z");
    await btn(group, "Start timer").click();
    await expect(btn(group, "Stop timer")).toHaveCount(1);
    dbSetClock("2026-12-08T05:00:30.000Z");
    await btn(group, "Stop timer").click();
    await expect.poll(() => entryTexts(group)).toEqual(["Less than 1 min", "25 min"]);
    await expect(totalOf(group)).toHaveText("Time spent: 25 min");
    expect(await entryDates(group)).toEqual(["8 Dec 2026", "8 Dec 2026"]);
    await expect(btn(group, "Delete time entry Less than 1 min")).toHaveCount(1);
  } finally {
    await context.close();
  }
});

test("E2E-09: a timer shows its true elapsed time after a reload and a second start is refused", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  const A = await postTask(request, owner, ids.TODO, "Renew passport", "", "medium", null);
  const B = await postTask(request, owner, ids.TODO, "File taxes", "", "medium", null);
  dbSetClock(T0_ISO);
  const { context, page } = await newOwnerContext(browser, 1280);
  try {
    await openTasks(page, 1280);
    const page2 = await context.newPage();
    await openTasks(page2, 1280);
    await openCard(page, "Renew passport");
    await openCard(page2, "Renew passport");
    const group = timeGroup(page, "To do");
    const group2 = timeGroup(page2, "To do");
    await expect(btn(group, "Start timer")).toHaveCount(1);
    await expect(btn(group2, "Start timer")).toHaveCount(1);

    await btn(group, "Start timer").click();
    await expect(btn(group, "Stop timer")).toHaveCount(1);

    dbSetClock("2026-12-08T04:12:02.000Z");
    await reopen(page);
    await openCard(page, "Renew passport");
    await expect(runningOf(group)).toHaveText("Timer running: 12 min");
    await expect(btn(group, "Stop timer")).toHaveCount(1);
    await expect(btn(group, "Start timer")).toHaveCount(0);
    await expect(totalOf(group)).toHaveText("Time spent: 0 min");

    await btn(group2, "Start timer").click();
    await expect(timeAlert(group2)).toHaveCount(1);
    await expect(timeAlert(group2)).toHaveText("A timer is already running on this task.");
    await expect(btn(group2, "Stop timer")).toHaveCount(1);
    await expect(btn(group2, "Start timer")).toHaveCount(0);
    await expect(runningOf(group2)).toHaveText("Timer running: 12 min");
    const g3 = await getTime(request, owner);
    expect(g3.timers).toEqual([{ taskId: A.id, startedAt: T0_ISO }]);

    await openCard(page2, "File taxes");
    await btn(group2, "Start timer").click();
    await expect(runningOf(group2)).toHaveText("Timer running: 0 min");
    const g4 = await getTime(request, owner);
    expect(g4.timers).toEqual([
      { taskId: A.id, startedAt: T0_ISO },
      { taskId: B.id, startedAt: "2026-12-08T04:12:02.000Z" },
    ]);
  } finally {
    await context.close();
  }
});

test("E2E-10: a hand entry is added at the top of its date, totals are formatted and the card shows only a total above zero", async ({
  browser,
  request,
}) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  const A = await postTask(request, owner, ids.TODO, "Renew passport", "", "medium", null);
  await postTask(request, owner, ids.TODO, "File taxes", "", "medium", null);
  const C = await postTask(request, owner, ids.TODO, "Format check", "", "medium", null);
  dbSetClock(T0_ISO);
  await postEntry(request, owner, A.id, 25, DAY);
  await postEntry(request, owner, C.id, 59, DAY);
  const { context, page } = await newOwnerContext(browser, 1280);
  try {
    await openTasks(page, 1280);
    const X1 = await textOf(cardsIn(page, "To do").nth(1));
    await openCard(page, "Renew passport");
    const group = timeGroup(page, "To do");
    await expect(totalOf(group)).toHaveText("Time spent: 25 min");
    await expect(dateField(group)).toHaveValue(DAY);
    await expect(minutesField(group)).toHaveValue("");

    await minutesField(group).fill("90");
    await dateField(group).fill(DAY);
    await btn(group, "Add time").click();
    await expect(totalOf(group)).toHaveText("Time spent: 1 h 55 min");
    expect(await entryTexts(group)).toEqual(["1 h 30 min", "25 min"]);
    expect(await entryDates(group)).toEqual(["8 Dec 2026", "8 Dec 2026"]);
    await expect(minutesField(group)).toHaveValue("");
    await expect(dateField(group)).toHaveValue(DAY);
    expect((await getTime(request, owner)).entries.filter((e) => e.taskId === A.id).map((e) => e.minutes)).toEqual([90, 25]);
    await expect(cardsIn(page, "To do").nth(0)).toContainText("1 h 55 min spent");
    await expect(entryRows(group).nth(0).getByRole("button")).toHaveCount(1);

    await minutesField(group).fill("5");
    await dateField(group).fill("2026-12-07");
    await btn(group, "Add time").click();
    await expect.poll(() => entryTexts(group)).toEqual(["1 h 30 min", "25 min", "5 min"]);
    expect(await entryDates(group)).toEqual(["8 Dec 2026", "8 Dec 2026", "7 Dec 2026"]);
    await expect(minutesField(group)).toHaveValue("");
    await expect(dateField(group)).toHaveValue("2026-12-07");
    await expect(totalOf(group)).toHaveText("Time spent: 2 h 0 min");

    await reopen(page);
    await openCard(page, "Renew passport");
    await expect(totalOf(group)).toHaveText("Time spent: 2 h 0 min");
    expect(await entryTexts(group)).toEqual(["1 h 30 min", "25 min", "5 min"]);
    expect(await entryDates(group)).toEqual(["8 Dec 2026", "8 Dec 2026", "7 Dec 2026"]);
    await expect(cardsIn(page, "To do").nth(0)).toContainText("2 h 0 min spent");
    await openCard(page, "File taxes");
    await expect(totalOf(group)).toHaveText("Time spent: 0 min");
    await expect(entryList(group)).toHaveCount(0);
    await expect(group.getByText("No time entries yet.", { exact: true })).toHaveCount(1);
    expect(await textOf(cardsIn(page, "To do").nth(1))).toBe(X1);

    await openCard(page, "Format check");
    await expect(totalOf(group)).toHaveText("Time spent: 59 min");
    for (const [minutes, total] of [
      ["1", "Time spent: 1 h 0 min"],
      ["1380", "Time spent: 24 h 0 min"],
      ["1440", "Time spent: 48 h 0 min"],
    ]) {
      await minutesField(group).fill(minutes);
      await dateField(group).fill(DAY);
      await btn(group, "Add time").click();
      await expect(totalOf(group)).toHaveText(total);
    }
  } finally {
    await context.close();
  }
});

test("E2E-11: a bad hand entry is answered with the story's message and keeps what was typed", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  const A = await postTask(request, owner, ids.TODO, "Renew passport", "", "medium", null);
  dbSetClock(T0_ISO);
  await postEntry(request, owner, A.id, 25, DAY);
  const { context, page } = await newOwnerContext(browser, 1280);
  try {
    await openTasks(page, 1280);
    let posts = 0;
    await page.route(/\/api\/admin\/tasks\/time\/$/, async (route) => {
      if (route.request().method() === "POST") posts += 1;
      await route.continue();
    });
    await openCard(page, "Renew passport");
    const group = timeGroup(page, "To do");
    await expect(totalOf(group)).toHaveText("Time spent: 25 min");

    const triples: Array<[string, string, string]> = [
      ["", DAY, "Enter the minutes spent."],
      ["0", DAY, "Enter at least 1 minute."],
      ["1.5", DAY, "Enter whole minutes."],
      ["1441", DAY, "One entry can be at most 1440 minutes (24 hours)."],
      ["30", "", "Enter the date."],
    ];
    const check = async (minutes: string, date: string, message: string): Promise<void> => {
      await minutesField(group).fill(minutes);
      await dateField(group).fill(date);
      await btn(group, "Add time").click();
      await expect(timeAlert(group)).toHaveCount(1);
      await expect(timeAlert(group)).toHaveText(message);
      await expect(minutesField(group)).toHaveValue(minutes);
      await expect(dateField(group)).toHaveValue(date);
      await expect(totalOf(group)).toHaveText("Time spent: 25 min");
      expect(await entryTexts(group)).toEqual(["25 min"]);
      expect((await getTime(request, owner)).entries).toHaveLength(1);
    };
    for (const [minutes, date, message] of triples) await check(minutes, date, message);
    expect(posts).toBe(0);
    await check("30", "2026-12-09", "The date cannot be in the future.");
    expect(posts).toBe(1);

    await minutesField(group).fill("1");
    await dateField(group).fill(DAY);
    await btn(group, "Add time").click();
    await expect(totalOf(group)).toHaveText("Time spent: 26 min");
    await expect(timeAlert(group)).toHaveCount(0);
    expect(await entryTexts(group)).toEqual(["1 min", "25 min"]);
  } finally {
    await context.close();
  }
});

test("E2E-12: an entry is deleted only after a confirmation and a failed delete keeps the confirmation open", async ({
  browser,
  request,
}) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  const A = await postTask(request, owner, ids.TODO, "Renew passport", "", "medium", null);
  dbSetClock(T0_ISO);
  await postEntry(request, owner, A.id, 25, DAY);
  await postEntry(request, owner, A.id, 90, DAY);
  const { context, page } = await newOwnerContext(browser, 1280);
  try {
    await openTasks(page, 1280);
    await openCard(page, "Renew passport");
    const group = timeGroup(page, "To do");
    await expect(totalOf(group)).toHaveText("Time spent: 1 h 55 min");

    await btn(group, "Delete time entry 25 min").click();
    await expect(timeConfirm(group)).toContainText(
      'Delete the time entry "25 min on 8 Dec 2026" permanently? This cannot be undone.',
    );
    expect(await timeConfirm(group).getByRole("button").allTextContents()).toEqual(["Cancel", "Delete this entry"]);
    expect(await entryTexts(group)).toEqual(expect.arrayContaining(["1 h 30 min", "25 min"]));
    await btn(timeConfirm(group), "Cancel").click();
    await expect(timeConfirm(group)).toHaveCount(0);
    expect(await entryTexts(group)).toEqual(["1 h 30 min", "25 min"]);
    await expect(totalOf(group)).toHaveText("Time spent: 1 h 55 min");
    expect((await getTime(request, owner)).entries).toHaveLength(2);

    await btn(group, "Delete time entry 25 min").click();
    await expect(timeConfirm(group)).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(timeConfirm(group)).toHaveCount(0);
    expect(await entryTexts(group)).toEqual(["1 h 30 min", "25 min"]);

    await btn(group, "Delete time entry 25 min").click();
    await page.route(/\/api\/admin\/tasks\/time\/\?id=/, async (route) => {
      if (route.request().method() === "DELETE") await route.abort();
      else await route.continue();
    });
    await btn(timeConfirm(group), "Delete this entry").click();
    await expect(timeConfirm(group).getByRole("alert")).toHaveText(ALERT_DELETE);
    await expect(timeConfirm(group)).toHaveCount(1);
    await page.unroute(/\/api\/admin\/tasks\/time\/\?id=/);
    await btn(timeConfirm(group), "Delete this entry").click();
    await expect.poll(() => entryTexts(group)).toEqual(["1 h 30 min"]);
    await expect(totalOf(group)).toHaveText("Time spent: 1 h 30 min");
    expect((await getTime(request, owner)).entries).toHaveLength(1);

    await btn(group, "Delete time entry 1 h 30 min").click();
    await btn(timeConfirm(group), "Delete this entry").click();
    await expect(group.getByText("No time entries yet.", { exact: true })).toHaveCount(1);
    await expect(totalOf(group)).toHaveText("Time spent: 0 min");
    expect((await getTime(request, owner)).entries).toHaveLength(0);
    await reopen(page);
    await openCard(page, "Renew passport");
    await expect(group.getByText("No time entries yet.", { exact: true })).toHaveCount(1);
    await expect(totalOf(group)).toHaveText("Time spent: 0 min");
  } finally {
    await context.close();
  }
});

test("E2E-13: a failed save keeps what was typed, a stale button is corrected by a re-read and a failed load shows only the board message", async ({
  browser,
  request,
}) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  const A = await postTask(request, owner, ids.TODO, "Renew passport", "", "medium", null);
  dbSetClock(T0_ISO);
  const e1 = await postEntry(request, owner, A.id, 25, DAY);
  const { context, page } = await newOwnerContext(browser, 1280);
  try {
    await openTasks(page, 1280);
    await openCard(page, "Renew passport");
    const group = timeGroup(page, "To do");
    await expect(totalOf(group)).toHaveText("Time spent: 25 min");

    // (1) a failed add
    await minutesField(group).fill("90");
    await dateField(group).fill(DAY);
    dbMarkTime();
    await btn(group, "Add time").click();
    await expect(timeAlert(group)).toHaveText(ALERT_SAVE);
    await expect(minutesField(group)).toHaveValue("90");
    await expect(dateField(group)).toHaveValue(DAY);
    await expect(totalOf(group)).toHaveText("Time spent: 25 min");
    expect(await entryTexts(group)).toEqual(["25 min"]);
    dbUnmarkTime();
    expect((await getTime(request, owner)).entries).toHaveLength(1);
    await btn(group, "Add time").click();
    await expect(totalOf(group)).toHaveText("Time spent: 1 h 55 min");
    await expect(minutesField(group)).toHaveValue("");

    // (2) a failed start
    dbMarkTime();
    await btn(group, "Start timer").click();
    await expect(timeAlert(group)).toHaveText(ALERT_SAVE);
    await expect(btn(group, "Start timer")).toHaveCount(1);
    await expect(runningOf(group)).toHaveCount(0);
    dbUnmarkTime();
    expect((await getTime(request, owner)).timers).toEqual([]);
    await btn(group, "Start timer").click();
    await expect(runningOf(group)).toHaveText("Timer running: 0 min");

    // (3) a failed stop
    dbMarkTime();
    await btn(group, "Stop timer").click();
    await expect(timeAlert(group)).toHaveText(ALERT_SAVE);
    await expect(btn(group, "Stop timer")).toHaveCount(1);
    await expect(runningOf(group)).toHaveText("Timer running: 0 min");
    expect(await entryTexts(group)).toEqual(["1 h 30 min", "25 min"]);
    dbUnmarkTime();

    // (4) a stop that found no timer
    await stopTimer(request, owner, A.id);
    await btn(group, "Stop timer").click();
    await expect(btn(group, "Start timer")).toHaveCount(1);
    await expect(btn(group, "Stop timer")).toHaveCount(0);
    await expect(runningOf(group)).toHaveCount(0);
    await expect(timeAlert(group)).toHaveText(ALERT_SAVE);
    await expect.poll(() => entryTexts(group)).toEqual(["Less than 1 min", "1 h 30 min", "25 min"]);
    expect((await getTime(request, owner)).entries).toHaveLength(3);

    // (5) a delete of an entry that is already gone
    expect((await send(request, owner, "DELETE", TIME + "?id=" + e1.id)).status).toBe(200);
    await btn(group, "Delete time entry 25 min").click();
    await btn(timeConfirm(group), "Delete this entry").click();
    await expect(timeConfirm(group).getByRole("alert")).toHaveText(ALERT_DELETE);
    await expect(timeConfirm(group)).toHaveCount(1);
    await btn(timeConfirm(group), "Cancel").click();
    await expect(timeConfirm(group)).toHaveCount(0);

    // (6) the task is gone
    expect((await send(request, owner, "DELETE", API + "?id=" + A.id)).status).toBe(200);
    await minutesField(group).fill("5");
    await dateField(group).fill(DAY);
    await btn(group, "Add time").click();
    await expect(timeAlert(group)).toHaveText(ALERT_SAVE);
    await expect(minutesField(group)).toHaveValue("5");
    const last = await getTime(request, owner);
    expect(last.entries).toEqual([]);
    expect(last.timers).toEqual([]);
    expect(typeof last.now).toBe("string");

    // (7) the board cannot load the time
    dbMarkTime();
    await reopen(page);
    await expect(screenOf(page).getByText("The board could not be loaded.")).toBeVisible();
    dbUnmarkTime();
  } finally {
    await context.close();
  }
});

test("E2E-14: deleting a task in the panel removes its time and leaves other tasks alone", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  const A = await postTask(request, owner, ids.TODO, "Renew passport", "", "medium", null);
  const B = await postTask(request, owner, ids.TODO, "File taxes", "", "medium", null);
  dbSetClock(T0_ISO);
  await postEntry(request, owner, A.id, 25, DAY);
  await postEntry(request, owner, A.id, 90, DAY);
  await startTimer(request, owner, A.id);
  await postEntry(request, owner, B.id, 10, DAY);
  const { context, page } = await newOwnerContext(browser, 1280);
  try {
    await openTasks(page, 1280);
    await openCard(page, "Renew passport");
    await btn(detailsOf(page, "To do"), "Delete").click();
    await btn(confirmOf(page, "To do"), "Confirm delete").click();
    await expect(statusOf(page, "Task deleted")).toBeVisible();
    const read = await getTime(request, owner);
    expect(read.entries).toHaveLength(1);
    expect(read.entries[0].taskId).toBe(B.id);
    expect(read.entries[0].minutes).toBe(10);
    expect(read.timers).toEqual([]);
    const put = await send(request, owner, "PUT", TIME + "?taskId=" + encodeURIComponent(A.id));
    expect([put.status, put.json]).toEqual([404, { error: "not-found" }]);
    const file = readDbFile();
    const entries = (file["task_time_entries"] ?? []) as Array<{ taskId: string }>;
    const timers = (file["task_timers"] ?? []) as Array<{ taskId: string }>;
    expect(entries.filter((e) => e.taskId === A.id)).toHaveLength(0);
    expect(timers.filter((e) => e.taskId === A.id)).toHaveLength(0);
    expect(entries.filter((e) => e.taskId === B.id)).toHaveLength(1);

    await reopen(page);
    await expect(cardsIn(page, "To do")).toHaveCount(1);
    await expect(cardsIn(page, "To do").nth(0)).toContainText("File taxes");
    await openCard(page, "File taxes");
    expect(await entryTexts(timeGroup(page, "To do"))).toEqual(["10 min"]);
  } finally {
    await context.close();
  }
});

test("E2E-15: a double click or a submit while a request runs sends one request", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  await postTask(request, owner, ids.TODO, "Renew passport", "", "medium", null);
  dbSetClock(T0_ISO);
  const { context, page } = await newOwnerContext(browser, 1280);
  let release: () => void = () => undefined;
  try {
    await openTasks(page, 1280);
    const counts: Record<string, number> = { PUT: 0, DELETE: 0, POST: 0 };
    let gateOn = false;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(/\/api\/admin\/tasks\/time\//, async (route) => {
      const method = route.request().method();
      if (method in counts) counts[method] += 1;
      if (gateOn) await gate;
      await route.continue();
    });
    await openCard(page, "Renew passport");
    const group = timeGroup(page, "To do");

    await btn(group, "Start timer").click({ clickCount: 2 });
    await expect(runningOf(group)).toBeVisible();
    expect(counts.PUT).toBe(1);
    expect((await getTime(request, owner)).timers).toHaveLength(1);

    dbSetClock("2026-12-08T04:10:00.000Z");
    await btn(group, "Stop timer").click({ clickCount: 2 });
    await expect.poll(() => entryTexts(group)).toHaveLength(1);
    expect(counts.DELETE).toBe(1);
    const g2 = await getTime(request, owner);
    expect(g2.entries).toHaveLength(1);
    expect(g2.entries[0].minutes).toBe(10);

    await minutesField(group).fill("20");
    await dateField(group).fill(DAY);
    await btn(group, "Add time").click({ clickCount: 2 });
    await expect.poll(() => entryTexts(group)).toHaveLength(2);
    expect(counts.POST).toBe(1);
    expect(await entryTexts(group)).toEqual(["20 min", "10 min"]);
    expect((await getTime(request, owner)).entries).toHaveLength(2);

    gateOn = true;
    await btn(group, "Start timer").click();
    await minutesField(group).fill("7");
    await minutesField(group).press("Enter");
    expect(counts.POST).toBe(1);
    await expect(timeAlert(group)).toHaveCount(0);
    await expect(minutesField(group)).toHaveValue("7");
    release();
    await expect(runningOf(group)).toBeVisible();
    await expect(minutesField(group)).toHaveValue("7");
    const g4 = await getTime(request, owner);
    expect(g4.entries).toHaveLength(2);
    expect(g4.timers).toHaveLength(1);
  } finally {
    release();
    await context.close();
  }

});

test("E2E-16: the time part fits 375 px, scrolls its list and keeps its text readable in both themes", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  const title = "A task with a rather long title that has to wrap onto several lines at three hundred seventy five pixels";
  const A = await postTask(request, owner, ids.TODO, title, "", "medium", null);
  dbSetClock(T0_ISO);
  await postEntry(request, owner, A.id, 90, DAY);
  for (let i = 1; i <= 30; i += 1) await postEntry(request, owner, A.id, i, DAY);
  await startTimer(request, owner, A.id);
  dbSetClock("2026-12-08T04:03:02.000Z");
  const { context, page } = await newOwnerContext(browser, 375, { light: true });
  try {
    await openTasks(page, 375);
    for (const theme of ["light", "dark"] as const) {
      await toTheme(page, theme);
      expect(await pageWidth(page), theme + " closed").toBeLessThanOrEqual(375);
      await openCard(page, "A task with a rather long title");
      const group = timeGroup(page, "To do");
      await expect(totalOf(group)).toHaveText("Time spent: 9 h 15 min");
      await expect(runningOf(group)).toHaveText("Timer running: 3 min");
      expect(await pageWidth(page), theme + " open").toBeLessThanOrEqual(375);

      const readable: Array<[string, Locator]> = [
        ["total", totalOf(group)],
        ["running", runningOf(group)],
        ["stop button", btn(group, "Stop timer")],
        ["add button", btn(group, "Add time")],
        ["minutes label", group.getByText("Minutes spent", { exact: true })],
        ["first duration", entryList(group).locator("li > p").first()],
        ["first date", entryList(group).locator("li time").first()],
        ["delete button", btn(group, "Delete time entry 1 h 30 min")],
      ];
      for (const [label, locator] of readable) {
        expect(await rightEdge(locator), `${theme} ${label} edge`).toBeLessThanOrEqual(375);
        expect(await contrastOf(locator), `${theme} ${label} contrast`).toBeGreaterThanOrEqual(4.5);
      }
      for (const [label, locator] of [
        ["minutes field", minutesField(group)],
        ["date field", dateField(group)],
        ["entry list", entryList(group)],
      ] as Array<[string, Locator]>) {
        expect(await rightEdge(locator), `${theme} ${label} edge`).toBeLessThanOrEqual(375);
      }
      const scroll = await entryList(group).evaluate((el) => ({
        taller: el.scrollHeight > el.clientHeight,
        overflowY: getComputedStyle(el).overflowY,
      }));
      expect(scroll.taller, theme + " list scrolls").toBe(true);
      expect(["auto", "scroll"], theme + " overflow").toContain(scroll.overflowY);

      await minutesField(group).fill("0");
      await dateField(group).fill(DAY);
      await btn(group, "Add time").click();
      await expect(timeAlert(group)).toHaveText("Enter at least 1 minute.");
      expect(await rightEdge(timeAlert(group)), theme + " alert edge").toBeLessThanOrEqual(375);
      expect(await contrastOf(timeAlert(group)), theme + " alert contrast").toBeGreaterThanOrEqual(4.5);

      await btn(group, "Delete time entry 1 h 30 min").click();
      const question = timeConfirm(group).locator("p").first();
      await expect(question).toBeVisible();
      for (const [label, locator] of [
        ["question", question],
        ["delete this entry", btn(timeConfirm(group), "Delete this entry")],
      ] as Array<[string, Locator]>) {
        expect(await rightEdge(locator), `${theme} ${label} edge`).toBeLessThanOrEqual(375);
        expect(await contrastOf(locator), `${theme} ${label} contrast`).toBeGreaterThanOrEqual(4.5);
      }
      dbMarkTime();
      await btn(timeConfirm(group), "Delete this entry").click();
      const confirmAlert = timeConfirm(group).getByRole("alert");
      await expect(confirmAlert).toHaveText(ALERT_DELETE);
      expect(await rightEdge(confirmAlert), theme + " confirm alert edge").toBeLessThanOrEqual(375);
      expect(await contrastOf(confirmAlert), theme + " confirm alert contrast").toBeGreaterThanOrEqual(4.5);
      dbUnmarkTime();
      await btn(timeConfirm(group), "Cancel").click();
      expect(await pageWidth(page), theme + " end").toBeLessThanOrEqual(375);
      await openCard(page, "A task with a rather long title");
    }
  } finally {
    await context.close();
  }
});

test("E2E-17: the time part works from the keyboard and returns focus after each action", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  const A = await postTask(request, owner, ids.TODO, "Renew passport", "", "medium", null);
  dbSetClock(T0_ISO);
  await postEntry(request, owner, A.id, 25, DAY);
  const { context, page } = await newOwnerContext(browser, 1280);
  try {
    await openTasks(page, 1280);
    await openCard(page, "Renew passport");
    const group = timeGroup(page, "To do");
    await expect(totalOf(group)).toHaveText("Time spent: 25 min");

    await btn(group, "Start timer").focus();
    await page.keyboard.press("Enter");
    await expect(runningOf(group)).toBeVisible();
    await expect(btn(group, "Stop timer")).toBeFocused();

    dbSetClock("2026-12-08T04:10:00.000Z");
    await page.keyboard.press("Space");
    await expect.poll(() => entryTexts(group)).toEqual(["10 min", "25 min"]);
    await expect(btn(group, "Start timer")).toBeFocused();

    await minutesField(group).focus();
    await page.keyboard.type("15");
    await page.keyboard.press("Enter");
    await expect.poll(() => entryTexts(group)).toEqual(["15 min", "10 min", "25 min"]);
    await expect(minutesField(group)).toBeFocused();
    await expect(minutesField(group)).toHaveValue("");

    await btn(group, "Delete time entry 15 min").focus();
    await page.keyboard.press("Enter");
    await expect(btn(timeConfirm(group), "Cancel")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(timeConfirm(group)).toHaveCount(0);
    await expect(btn(group, "Delete time entry 15 min")).toBeFocused();

    await page.keyboard.press("Enter");
    await page.keyboard.press("Tab");
    await expect(btn(timeConfirm(group), "Delete this entry")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect.poll(() => entryTexts(group)).toEqual(["10 min", "25 min"]);
    await expect(minutesField(group)).toBeFocused();

    dbMarkTime();
    await btn(group, "Start timer").focus();
    await page.keyboard.press("Enter");
    await expect(timeAlert(group)).toHaveText(ALERT_SAVE);
    await expect(btn(group, "Start timer")).toBeFocused();
    dbUnmarkTime();

    await minutesField(group).focus();
    await page.keyboard.type("5");
    dbMarkTime();
    await page.keyboard.press("Enter");
    await expect(timeAlert(group)).toHaveText(ALERT_SAVE);
    await expect(minutesField(group)).toBeFocused();
    await expect(minutesField(group)).toHaveValue("5");
    dbUnmarkTime();
  } finally {
    await context.close();
  }
});

test("E2E-18: a move keeps the timer, closing a task drops a draft and time on a finished task is still allowed", async ({
  browser,
  request,
}) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  const A = await postTask(request, owner, ids.TODO, "Renew passport", "", "medium", null);
  await postTask(request, owner, ids.TODO, "File taxes", "", "medium", null);
  const F = await postTask(request, owner, ids.DONE, "Finish report", "", "medium", null);
  dbSetClock(T0_ISO);
  await postEntry(request, owner, F.id, 25, DAY);
  const { context, page } = await newOwnerContext(browser, 1280);
  try {
    await openTasks(page, 1280);

    // (1) start, then move to Done
    await openCard(page, "Renew passport");
    await btn(timeGroup(page, "To do"), "Start timer").click();
    await expect(runningOf(timeGroup(page, "To do"))).toBeVisible();
    dbSetClock("2026-12-08T04:20:00.000Z");
    await btn(moveGroupOf(page, "To do"), "Move to").click();
    await btn(columnGroupOf(page, "To do"), "Done").click();
    const doneGroup = timeGroup(page, "Done");
    await expect(runningOf(doneGroup)).toHaveText("Timer running: 0 min");
    await expect(btn(doneGroup, "Stop timer")).toHaveCount(1);
    expect((await getTime(request, owner)).timers).toEqual([{ taskId: A.id, startedAt: T0_ISO }]);

    // (2) close, reload, reopen
    await closeOpenTask(page);
    await expect(detailsOf(page, "Done")).toHaveCount(0);
    await reopen(page);
    await openCard(page, "Renew passport", "Done");
    await expect(runningOf(timeGroup(page, "Done"))).toHaveText("Timer running: 20 min");
    expect((await getTime(request, owner)).timers).toEqual([{ taskId: A.id, startedAt: T0_ISO }]);

    // (3) another task opens with an empty draft
    await openCard(page, "File taxes");
    const group = timeGroup(page, "To do");
    await expect(group).toBeVisible();
    await expect(runningOf(group)).toHaveCount(0);
    await minutesField(group).fill("15");
    await openCard(page, "Renew passport", "Done");
    await expect(timeGroup(page, "Done")).toBeVisible();
    await openCard(page, "File taxes");
    await expect(minutesField(group)).toHaveValue("");
    await expect(dateField(group)).toHaveValue(DAY);

    // (4) close and open again
    await minutesField(group).fill("15");
    await closeOpenTask(page);
    await expect(detailsOf(page, "To do")).toHaveCount(0);
    await openCard(page, "File taxes");
    await expect(minutesField(group)).toHaveValue("");

    // (5) reload
    await minutesField(group).fill("15");
    await reopen(page);
    await openCard(page, "File taxes");
    await expect(minutesField(group)).toHaveValue("");
    const entries = (await getTime(request, owner)).entries;
    expect(entries).toHaveLength(1);
    expect(entries[0].taskId).toBe(F.id);

    // (6) time on a finished task
    await openCard(page, "Finish report", "Done");
    const doneTime = timeGroup(page, "Done");
    await expect(totalOf(doneTime)).toHaveText("Time spent: 25 min");
    expect(await entryTexts(doneTime)).toEqual(["25 min"]);
    await minutesField(doneTime).fill("10");
    await dateField(doneTime).fill(DAY);
    await btn(doneTime, "Add time").click();
    await expect(totalOf(doneTime)).toHaveText("Time spent: 35 min");
    await expect(cardsIn(page, "Done")).toHaveCount(2);
    await expect(cardsIn(page, "Done").filter({ hasText: "Finish report" })).toContainText("35 min spent");
    await expect(cardsIn(page, "Done").filter({ hasText: "Renew passport" })).toHaveCount(1);
  } finally {
    await context.close();
  }
});

const REPO = process.cwd();
function gitFiles(args: string[]): string[] {
  const res = spawnSync("git", ["grep", "-lF", ...args], { cwd: REPO, encoding: "utf8" });
  return res.stdout.split("\n").filter((line) => line !== "").sort();
}
const readSource = (file: string): string => fs.readFileSync(path.join(REPO, file), "utf8");

test("E2E-19: time is on no public page and its code stays in the admin layers", async ({ request }) => {
  test.setTimeout(120000);
  dbReset();
  const owner = await ownerCookie();
  const before = await send(request, owner, "GET", "/api/admin/publish/status/");
  const { TODO } = await columnIds(request, owner);
  const S = await postTask(request, owner, TODO, "Secret Task Sigma", "", "medium", null);
  await postEntry(request, owner, S.id, 45, "2026-12-08");
  await startTimer(request, owner, S.id);
  const after = await send(request, owner, "GET", "/api/admin/publish/status/");
  expect(after.text).toBe(before.text);

  const forbidden = ["Secret Task Sigma", "/api/admin/tasks/time/", "Time spent", "Timer running", "Start timer", "Time tracking"];
  const pages: Record<string, Reply> = {};
  for (const url of ["/", "/blog/", "/rss.xml", "/sitemap.xml", "/robots.txt"]) pages[url] = await send(request, null, "GET", url);
  const scripts = new Set<string>();
  for (const url of ["/", "/blog/"]) {
    for (const m of pages[url].text.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)) scripts.add(m[1]);
  }
  const bodies: Array<[string, string]> = Object.entries(pages).map(([u, r]) => [u, r.text]);
  for (const src of scripts) {
    const r = await send(request, null, "GET", src);
    bodies.push([src, r.text]);
  }
  for (const [name, text] of bodies) for (const word of forbidden) expect(text.includes(word), `${name} holds ${word}`).toBe(false);

  expect(gitFiles(["@/lib/server/taskTimeStore", "--", "src"])).toEqual(["src/app/api/admin/tasks/time/route.ts", "src/lib/server/assistantStore.ts"]);
  expect(gitFiles(["@/lib/admin/taskTimeClient", "--", "src"])).toEqual(["src/app/components/admin/useTaskDetailData.ts", "src/lib/admin/taskStores.ts"]);
  expect(gitFiles(["./TaskTime", "--", "src"])).toEqual(["src/app/components/admin/TaskDetails.tsx"]);
  const sgImporters = gitFiles(['/singaporeDay"', "--", "src"]);
  expect(sgImporters).toContain("src/lib/admin/taskTime.ts");
  expect(sgImporters).toContain("src/lib/admin/taskNotes.ts");
  for (const f of sgImporters) {
    expect(
      ["src/lib/admin/", "src/lib/server/", "src/app/components/admin/", "src/app/api/admin/"].some((p) => f.startsWith(p)),
      f,
    ).toBe(true);
  }
  expect(
    gitFiles([
      "-e", "taskTime", "-e", "TaskTime", "-e", "task_time_entries", "-e", "task_timers", "-e", "tasks/time", "--",
      "src/app/page.tsx", "src/app/blog", "src/app/rss.xml", "src/app/sitemap.ts", "src/app/robots.ts",
      "src/lib/server/keptRead.ts", "src/app/api/admin/publish", "src/lib/server/embedding.ts",
      "src/lib/server/answer.ts", "src/lib/server/noteDatabase.ts", "src/lib/server/noteParts.ts",
    ]),
  ).toEqual([]);
  expect(gitFiles(["8 * 3600", "--", "src"])).toEqual(["src/lib/admin/singaporeDay.ts"]);

  // runTaskTime statement only
  const dbText = readSource("src/lib/server/taskRunners.ts").split("\n");
  const start = dbText.findIndex((l) => l.startsWith("export const runTaskTime"));
  expect(start).toBeGreaterThanOrEqual(0);
  let end = dbText.length;
  for (let i = start + 1; i < dbText.length; i++) {
    if (dbText[i].startsWith("export")) {
      end = i;
      break;
    }
  }
  const runner = dbText.slice(start, end).join("\n");
  expect(runner).toContain("taskTimeUnreachable");
  expect(runner).toContain("TASK_TIME_SCHEMA_STATEMENTS");
  expect(runner).not.toContain("console.");
  expect(runner).not.toContain("process.env");

  const read = [
    "src/lib/admin/taskTime.ts", "src/lib/server/taskTimeSql.ts", "src/lib/server/taskTimeStore.ts",
    "src/lib/admin/taskTimeClient.ts", "src/app/api/admin/tasks/time/route.ts", "src/app/components/admin/TaskTime.tsx",
    "src/app/components/admin/TaskDetails.tsx", "src/app/components/admin/TaskBoard.tsx", ...MOVED_BOARD_FILES,
    "src/app/components/admin/BoardDnd.tsx", "src/app/components/admin/taskBoard.module.css", "src/lib/server/taskStore.ts",
  ];
  const fresh = read.slice(0, 6);
  for (const f of read) {
    const text = readSource(f);
    for (const bad of ["console.", "process.env", "dark:", "rgb(", "hsl(", "oklch(", "lab(", "lch("]) {
      expect(text.includes(bad), `${f} holds ${bad}`).toBe(false);
    }
    expect(/#[0-9a-fA-F]{3,8}\b/.test(text), `${f} holds a hex colour`).toBe(false);
  }
  for (const f of [...fresh, "src/app/components/admin/BoardDnd.tsx"]) {
    const text = readSource(f);
    for (const word of ["TaskBoard", "TaskForm", "TaskDetails"]) expect(text.includes(word), `${f} holds ${word}`).toBe(false);
  }
  for (const f of ["src/lib/admin/taskTime.ts", "src/app/components/admin/TaskTime.tsx"]) {
    const text = readSource(f);
    expect(/from\s+["'][^"']*(taskNote|taskChecklist|taskTag|TagParts|TaskNotes|TaskChecklist|TaskTagsEditor)[^"']*["']/.test(text), f).toBe(false);
  }
});

test("E2E-20: CLAUDE.md and Reference.md name the time part", () => {
  const claude = readSource("CLAUDE.md");
  const lines = claude.split("\n");
  expect(
    lines.some((l) => l.includes("`/api/admin/tasks/time/`") && l.includes("src/app/api/admin/tasks/time/route.ts") && l.includes("DELETE?taskId=")),
  ).toBe(true);
  const both = lines.filter((l) => l.includes("`/api/admin/tasks/`") && l.includes("src/app/api/admin/tasks/route.ts"));
  expect(both).toHaveLength(1);
  expect(both[0]).toContain("DELETE?id=");
  for (const s of ["task_time_entries", "task_timers", "the `tasks` table"]) expect(claude).toContain(s);
  const reference = readSource("Reference.md");
  for (const s of ["TaskTime", "taskTimeStore", "taskTimeClient", "TaskNotes", "TaskChecklist", "TaskForm", "TaskDetails", "taskStore", "TagManager", "BoardDnd"]) {
    expect(reference, s).toContain(s);
  }
});
