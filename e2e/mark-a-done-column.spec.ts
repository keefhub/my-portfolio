import { randomUUID } from "node:crypto";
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
    dbUnsetFlag("taskFinishNow");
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

type Task = { id: string; columnId: string; title: string; description: string; priority: string; dueDate: string | null; points: number | null; finishedOn: string | null };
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
const MOVE = "/api/admin/tasks/move/";
const STUDY = "/api/admin/study-notes/";
const TIME = "/api/admin/tasks/time/";
const DONE_API = "/api/admin/tasks/done-column/";
const EIGHT_KEYS = ["columnId", "description", "dueDate", "finishedOn", "id", "points", "priority", "title"];

function dbSetClock(iso: string): void {
  const content = readDbFile();
  content.taskFinishNow = iso;
  writeDbFile(content);
}
function dbUndecide(): void {
  const content = readDbFile();
  delete content.task_done_column;
  delete content.task_done_decided;
  writeDbFile(content);
}
function dbAddTask(columnId: string, title: string, finishedOn: string | null = null): string {
  const content = readDbFile();
  const id = randomUUID();
  const list = (content.tasks as unknown[] | undefined) ?? [];
  list.push({ id, columnId, title, description: "", priority: "medium", dueDate: null, points: null, finishedOn });
  content.tasks = list;
  writeDbFile(content);
  return id;
}
async function postColumn(request: APIRequestContext, owner: string, name: string): Promise<string> {
  const reply = await send(request, owner, "POST", COLUMNS, { name });
  expect(reply.status).toBe(200);
  return (reply.json as { column: Column }).column.id;
}
async function getDone(request: APIRequestContext, owner: string): Promise<string | null> {
  const reply = await send(request, owner, "GET", DONE_API);
  expect(reply.status).toBe(200);
  return (reply.json as { doneColumnId: string | null }).doneColumnId;
}
const putDone = (request: APIRequestContext, owner: string, columnId: string | null): Promise<Reply> =>
  send(request, owner, "PUT", DONE_API, { columnId });
async function boardIds(request: APIRequestContext, owner: string): Promise<ColumnIds & { doneColumnId: string | null }> {
  const ids = await columnIds(request, owner);
  return { ...ids, doneColumnId: await getDone(request, owner) };
}
const byTitle = (tasks: Task[]): Record<string, string | null> =>
  Object.fromEntries(tasks.map((t) => [t.title, t.finishedOn]));
const withoutFinish = (tasks: Task[]): Array<Omit<Task, "finishedOn">> =>
  tasks.map((t) => {
    const copy: Partial<Task> = { ...t };
    delete copy.finishedOn;
    return copy as Omit<Task, "finishedOn">;
  });

test("E2E-01: a task carries a finish date that is null until the server sets one, and a request cannot set it", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);

  // (1)
  const A = await postTask(request, owner, ids.TODO, "Write the Ask chapter", "", "medium", null);
  expect(Object.keys(A).sort()).toEqual(EIGHT_KEYS);
  expect(A.finishedOn).toBeNull();
  expect(A.id).toMatch(UUID);
  const g1 = await send(request, owner, "GET", API);
  expect(g1.status).toBe(200);
  expect(tasksOf(g1).map((t) => t.title)).toEqual(["Write the Ask chapter"]);
  for (const t of tasksOf(g1)) expect(Object.keys(t).sort()).toEqual(EIGHT_KEYS);

  // (2)
  const OLD = "11111111-1111-4111-8111-111111111111";
  const DATED = "22222222-2222-4222-8222-222222222222";
  const BAD = "33333333-3333-4333-8333-333333333333";
  const NUM = "44444444-4444-4444-8444-444444444444";
  const base = { columnId: ids.TODO, description: "", priority: "medium", dueDate: null };
  const content = readDbFile();
  const list = (content.tasks as unknown[] | undefined) ?? [];
  list.push(
    { id: OLD, title: "Old row", ...base },
    { id: DATED, title: "Dated row", ...base, points: 3, finishedOn: "2026-12-08" },
    { id: BAD, title: "Bad day row", ...base, finishedOn: "2026-02-31" },
    { id: NUM, title: "Number row", ...base, finishedOn: 5 },
  );
  content.tasks = list;
  writeDbFile(content);
  const g2 = await send(request, owner, "GET", API);
  expect(g2.status).toBe(200);
  expect(tasksOf(g2)).toHaveLength(5);
  for (const t of tasksOf(g2)) expect(Object.keys(t).sort()).toEqual(EIGHT_KEYS);
  expect(byTitle(tasksOf(g2))).toEqual({
    "Write the Ask chapter": null,
    "Old row": null,
    "Dated row": "2026-12-08",
    "Bad day row": null,
    "Number row": null,
  });

  // (3)
  const put = await send(request, owner, "PUT", API + "?id=" + DATED, {
    title: "Dated row edited",
    description: "",
    priority: "high",
    dueDate: null,
  });
  expect(put.status).toBe(200);
  expect(taskOf(put).title).toBe("Dated row edited");
  expect(taskOf(put).finishedOn).toBe("2026-12-08");
  expect(taskOf(put).points).toBe(3);
  const g3 = await send(request, owner, "GET", API);
  const after3 = tasksOf(g3);
  const edited = after3.find((t) => t.id === DATED);
  expect(edited?.title).toBe("Dated row edited");
  expect(edited?.finishedOn).toBe("2026-12-08");
  expect(edited?.points).toBe(3);

  // (4)
  const extra = await send(request, owner, "POST", API, {
    columnId: ids.TODO,
    title: "Extra",
    description: "",
    priority: "medium",
    dueDate: null,
    finishedOn: "2026-12-08",
  });
  expect([extra.status, extra.json]).toEqual([400, { error: "invalid" }]);
  const g4a = await send(request, owner, "GET", API);
  expect(tasksOf(g4a)).toEqual(after3);
  const clear = await send(request, owner, "PUT", API + "?id=" + A.id, {
    title: "Write the Ask chapter",
    description: "",
    priority: "medium",
    dueDate: null,
    finishedOn: null,
  });
  expect([clear.status, clear.json]).toEqual([400, { error: "invalid" }]);
  const g4b = await send(request, owner, "GET", API);
  expect(tasksOf(g4b)).toEqual(after3);

  // (5)
  const moved = await send(request, owner, "POST", MOVE, { id: OLD, columnId: ids.PROG, index: null });
  expect(moved.status).toBe(200);
  const movedTasks = tasksOf(moved);
  expect(movedTasks).toHaveLength(5);
  for (const t of movedTasks) expect(Object.keys(t).sort()).toEqual(EIGHT_KEYS);
  expect(byTitle(movedTasks)).toEqual({
    "Write the Ask chapter": null,
    "Old row": null,
    "Dated row edited": "2026-12-08",
    "Bad day row": null,
    "Number row": null,
  });
  expect(movedTasks.find((t) => t.id === OLD)?.columnId).toBe(ids.PROG);
});

test("E2E-02: marking, moving and clearing the done column keeps the finish dates in step and refuses a bad body", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await boardIds(request, owner);
  const S = await postColumn(request, owner, "Shipped");
  dbSetClock("2026-12-07T23:30:00.000Z");
  dbAddTask(ids.TODO, "Renew passport");
  dbAddTask(ids.DONE, "Archive receipts", "2026-12-01");
  dbAddTask(S, "Pay rent");
  dbAddTask(S, "Book dentist");
  const before = withoutFinish(tasksOf(await send(request, owner, "GET", API)));

  // (1)
  const g1 = await send(request, owner, "GET", DONE_API);
  expect(g1.status).toBe(200);
  expect(g1.json).toEqual({ doneColumnId: ids.DONE });

  // (2)
  const p2 = await putDone(request, owner, S);
  expect(p2.status).toBe(200);
  expect(Object.keys(p2.json as object).sort()).toEqual(["doneColumnId", "tasks"]);
  expect((p2.json as { doneColumnId: string }).doneColumnId).toBe(S);
  expect(tasksOf(p2).map((t) => t.title)).toEqual(["Renew passport", "Archive receipts", "Pay rent", "Book dentist"]);
  for (const t of tasksOf(p2)) expect(Object.keys(t).sort()).toEqual(EIGHT_KEYS);
  expect(byTitle(tasksOf(p2))).toEqual({
    "Renew passport": null,
    "Archive receipts": null,
    "Pay rent": "2026-12-08",
    "Book dentist": "2026-12-08",
  });
  const g2 = await send(request, owner, "GET", API);
  expect(tasksOf(g2)).toEqual(tasksOf(p2));

  // (3)
  dbSetClock("2026-12-09T04:00:00.000Z");
  const p3 = await putDone(request, owner, S);
  expect(p3.status).toBe(200);
  expect((p3.json as { doneColumnId: string }).doneColumnId).toBe(S);
  expect(byTitle(tasksOf(p3))["Pay rent"]).toBe("2026-12-08");
  expect(byTitle(tasksOf(p3))["Book dentist"]).toBe("2026-12-08");
  const g3 = await send(request, owner, "GET", DONE_API);
  expect(g3.json).toEqual({ doneColumnId: S });

  // (4)
  const p4 = await putDone(request, owner, ids.DONE);
  expect(p4.status).toBe(200);
  expect((p4.json as { doneColumnId: string }).doneColumnId).toBe(ids.DONE);
  expect(byTitle(tasksOf(p4))).toEqual({
    "Renew passport": null,
    "Archive receipts": "2026-12-09",
    "Pay rent": null,
    "Book dentist": null,
  });

  // (5)
  const p5a = await putDone(request, owner, null);
  const p5b = await putDone(request, owner, null);
  for (const p of [p5a, p5b]) {
    expect(p.status).toBe(200);
    expect((p.json as { doneColumnId: string | null }).doneColumnId).toBeNull();
    expect(tasksOf(p).length).toBe(4);
    for (const t of tasksOf(p)) expect(t.finishedOn).toBeNull();
  }
  const g5 = await send(request, owner, "GET", DONE_API);
  expect(g5.json).toEqual({ doneColumnId: null });

  // (6)
  const bad: Array<{ data?: unknown; raw?: string; expected: [number, unknown] }> = [
    { data: {}, expected: [400, { error: "invalid" }] },
    { data: { columnId: 5 }, expected: [400, { error: "invalid" }] },
    { data: { columnId: "not-an-id" }, expected: [400, { error: "invalid" }] },
    { data: { columnId: S, extra: 1 }, expected: [400, { error: "invalid" }] },
    { data: [], expected: [400, { error: "invalid" }] },
    { raw: "not json", expected: [400, { error: "invalid" }] },
    { data: { columnId: GONE }, expected: [404, { error: "column-not-found" }] },
  ];
  for (const b of bad) {
    const r = await send(request, owner, "PUT", DONE_API, b.data, b.raw);
    expect([r.status, r.json]).toEqual(b.expected);
    const g = await send(request, owner, "GET", DONE_API);
    expect(g.json).toEqual({ doneColumnId: null });
  }

  // (7)
  const g7 = await send(request, owner, "GET", API);
  expect(withoutFinish(tasksOf(g7))).toEqual(before);
});

test("E2E-03: the starting default runs once at the first read, and a removed or renamed column keeps the mark honest", async ({ request }) => {
  const owner = await ownerCookie();

  // (a)
  dbReset();
  const a = await columnIds(request, owner);
  expect(readDbFile()).not.toHaveProperty("task_done_decided");
  const ga = await send(request, owner, "GET", DONE_API);
  expect(ga.json).toEqual({ doneColumnId: a.DONE });
  expect(readDbFile().task_done_decided).toBe(true);

  // (b)
  dbReset();
  const b = await columnIds(request, owner);
  await postColumn(request, owner, "Shipped");
  dbSetClock("2026-12-07T23:30:00.000Z");
  dbAddTask(b.DONE, "Old finished");
  dbAddTask(b.TODO, "Old open");
  dbUndecide();
  const gb = await send(request, owner, "GET", DONE_API);
  expect(gb.json).toEqual({ doneColumnId: b.DONE });
  const listB = await send(request, owner, "GET", API);
  expect(byTitle(tasksOf(listB))).toEqual({ "Old finished": "2026-12-08", "Old open": null });
  expect(readDbFile().task_done_decided).toBe(true);

  // (c)
  dbReset();
  const c = await columnIds(request, owner);
  const renamed = await send(request, owner, "PUT", COLUMNS + "?id=" + c.DONE, { name: "Finished" });
  expect(renamed.status).toBe(200);
  dbAddTask(c.DONE, "Old finished");
  dbUndecide();
  const gc1 = await send(request, owner, "GET", DONE_API);
  expect(gc1.json).toEqual({ doneColumnId: null });
  const back = await send(request, owner, "PUT", COLUMNS + "?id=" + c.DONE, { name: "Done" });
  expect(back.status).toBe(200);
  const gc2 = await send(request, owner, "GET", DONE_API);
  expect(gc2.json).toEqual({ doneColumnId: null });
  const listC = await send(request, owner, "GET", API);
  for (const t of tasksOf(listC)) expect(t.finishedOn).toBeNull();

  // (d)
  dbReset();
  await boardIds(request, owner);
  const clearD = await putDone(request, owner, null);
  expect(clearD.status).toBe(200);
  expect(await getDone(request, owner)).toBeNull();
  const Sd = await postColumn(request, owner, "Shipped");
  const setD = await putDone(request, owner, Sd);
  expect(setD.status).toBe(200);
  expect(await getDone(request, owner)).toBe(Sd);

  // (e)
  dbReset();
  const e = await boardIds(request, owner);
  const Se = await postColumn(request, owner, "Shipped");
  expect((await putDone(request, owner, Se)).status).toBe(200);
  const delS = await send(request, owner, "DELETE", COLUMNS + "?id=" + Se);
  expect([delS.status, delS.json]).toEqual([200, { deleted: true }]);
  expect(await getDone(request, owner)).toBeNull();
  const again = await putDone(request, owner, Se);
  expect([again.status, again.json]).toEqual([404, { error: "column-not-found" }]);
  expect((await putDone(request, owner, e.DONE)).status).toBe(200);
  dbAddTask(e.DONE, "Archive receipts");
  const delD = await send(request, owner, "DELETE", COLUMNS + "?id=" + e.DONE);
  expect([delD.status, delD.json]).toEqual([409, { error: "has-tasks" }]);
  expect(await getDone(request, owner)).toBe(e.DONE);
  const ren = await send(request, owner, "PUT", COLUMNS + "?id=" + e.DONE, { name: "Shipped it" });
  expect(ren.status).toBe(200);
  expect(await getDone(request, owner)).toBe(e.DONE);

  // (f)
  dbReset();
  const gf1 = await send(request, owner, "GET", DONE_API);
  expect(gf1.json).toEqual({ doneColumnId: null });
  expect(readDbFile()).not.toHaveProperty("task_done_decided");
  const f = await columnIds(request, owner);
  const gf2 = await send(request, owner, "GET", DONE_API);
  expect(gf2.json).toEqual({ doneColumnId: f.DONE });
});

test("E2E-04: only the owner reaches the done column, and a refused or failed request changes nothing", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await boardIds(request, owner);
  const S = await postColumn(request, owner, "Shipped");
  dbAddTask(S, "Pay rent");
  const copy = fs.readFileSync(DB_FILE, "utf8");

  const cases: Array<[string | null, number, string]> = [
    [null, 401, "not-signed-in"],
    [await otherCookie(), 403, "not-allowed"],
  ];
  for (const [cookie, status, error] of cases) {
    const replies = [
      await send(request, cookie, "GET", DONE_API),
      await send(request, cookie, "PUT", DONE_API, { columnId: S }),
      await send(request, cookie, "PUT", DONE_API, undefined, "not json"),
    ];
    for (const r of replies) {
      expect(r.status).toBe(status);
      expect(r.text).toBe(JSON.stringify({ error }));
      expect(r.headers["cache-control"] ?? "").toContain("no-store");
      expect(r.text).not.toContain("doneColumnId");
      expect(r.text).not.toContain("Pay rent");
      expect(r.text).not.toContain(S);
    }
  }
  expect(fs.readFileSync(DB_FILE, "utf8")).toBe(copy);

  dbMark();
  const put = await putDone(request, owner, S);
  expect([put.status, put.json]).toEqual([503, { error: "unavailable" }]);
  expect(put.text).toBe('{"error":"unavailable"}');
  const get = await send(request, owner, "GET", DONE_API);
  expect([get.status, get.json]).toEqual([503, { error: "unavailable" }]);
  expect(get.text).toBe('{"error":"unavailable"}');
  expect((await send(request, owner, "GET", COLUMNS)).status).toBe(503);
  const chk = await send(request, owner, "GET", CHECK);
  expect([chk.status, chk.json]).toEqual([200, { items: [] }]);
  const nts = await send(request, owner, "GET", NOTES);
  expect([nts.status, nts.json]).toEqual([200, { notes: [] }]);
  expect((await send(request, owner, "GET", TAGS)).status).toBe(200);
  const stu = await send(request, owner, "GET", STUDY);
  expect([stu.status, stu.json]).toEqual([200, { notes: [] }]);
  dbUnmark();

  const last = await send(request, owner, "GET", DONE_API);
  expect(last.json).toEqual({ doneColumnId: ids.DONE });
  const list = await send(request, owner, "GET", API);
  expect(tasksOf(list).find((t) => t.title === "Pay rent")?.finishedOn).toBeNull();
});

test("E2E-05: a task that enters the done column is finished, and one that leaves it is not", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await boardIds(request, owner);
  const S = await postColumn(request, owner, "Shipped");
  const move = (id: string, columnId: string, index: number | null): Promise<Reply> =>
    send(request, owner, "POST", MOVE, { id, columnId, index });
  const addBody = (title: string): Record<string, unknown> => ({
    columnId: ids.DONE,
    title,
    description: "",
    priority: "medium",
    dueDate: null,
  });

  // (1)
  dbSetClock("2026-12-07T23:30:00.000Z");
  const addR = await send(request, owner, "POST", API, addBody("Renew passport"));
  expect(addR.status).toBe(200);
  const R = taskOf(addR);
  expect(R.finishedOn).toBe("2026-12-08");
  const P = await postTask(request, owner, ids.TODO, "Pay rent", "", "medium", null);
  expect(P.finishedOn).toBeNull();
  const g1 = await send(request, owner, "GET", API);
  expect(g1.status).toBe(200);
  expect(byTitle(tasksOf(g1))).toEqual({ "Renew passport": "2026-12-08", "Pay rent": null });

  // (2)
  dbSetClock("2026-12-09T04:00:00.000Z");
  const m2 = await move(P.id, ids.DONE, null);
  expect(m2.status).toBe(200);
  expect(byTitle(tasksOf(m2))).toEqual({ "Renew passport": "2026-12-08", "Pay rent": "2026-12-09" });
  for (const t of tasksOf(m2)) expect(Object.keys(t).sort()).toEqual(EIGHT_KEYS);

  // (3)
  dbSetClock("2026-12-10T04:00:00.000Z");
  const m3 = await move(P.id, ids.DONE, 0);
  expect(m3.status).toBe(200);
  expect(byTitle(tasksOf(m3))).toEqual({ "Renew passport": "2026-12-08", "Pay rent": "2026-12-09" });

  // (4)
  const m4 = await move(R.id, ids.PROG, null);
  expect(m4.status).toBe(200);
  expect(byTitle(tasksOf(m4))).toEqual({ "Renew passport": null, "Pay rent": "2026-12-09" });

  // (5)
  dbSetClock("2026-12-11T04:00:00.000Z");
  const m5 = await move(R.id, ids.DONE, null);
  expect(m5.status).toBe(200);
  expect(byTitle(tasksOf(m5))).toEqual({ "Renew passport": "2026-12-11", "Pay rent": "2026-12-09" });

  // (6)
  const m6a = await move(R.id, S, null);
  expect(m6a.status).toBe(200);
  expect(byTitle(tasksOf(m6a))["Renew passport"]).toBeNull();
  expect(byTitle(tasksOf(m6a))["Pay rent"]).toBe("2026-12-09");
  const m6b = await move(R.id, ids.TODO, null);
  expect(m6b.status).toBe(200);
  expect(byTitle(tasksOf(m6b))["Renew passport"]).toBeNull();
  expect(byTitle(tasksOf(m6b))["Pay rent"]).toBe("2026-12-09");

  // (7)
  const put7 = await send(request, owner, "PUT", API + "?id=" + P.id, {
    title: "Pay rent 2",
    description: "",
    priority: "high",
    dueDate: null,
  });
  expect(put7.status).toBe(200);
  expect(taskOf(put7).finishedOn).toBe("2026-12-09");
  expect(taskOf(put7).title).toBe("Pay rent 2");
  expect(taskOf(put7).priority).toBe("high");
  const g7 = await send(request, owner, "GET", API);
  const listed7 = tasksOf(g7).find((t) => t.id === P.id);
  expect(listed7?.finishedOn).toBe("2026-12-09");
  expect(listed7?.title).toBe("Pay rent 2");
  expect(listed7?.priority).toBe("high");

  // (8)
  dbSetClock("2026-12-07T15:59:59.000Z");
  const before = await send(request, owner, "POST", API, addBody("Before midnight"));
  expect(before.status).toBe(200);
  dbSetClock("2026-12-07T16:00:00.000Z");
  const after = await send(request, owner, "POST", API, addBody("After midnight"));
  expect(after.status).toBe(200);
  expect(taskOf(before).finishedOn).toBe("2026-12-07");
  expect(taskOf(after).finishedOn).toBe("2026-12-08");

  // (9)
  expect((await putDone(request, owner, null)).status).toBe(200);
  const noMark = await send(request, owner, "POST", API, addBody("No mark"));
  expect(noMark.status).toBe(200);
  expect(taskOf(noMark).finishedOn).toBeNull();
  expect((await move(P.id, ids.TODO, null)).status).toBe(200);
  const m9 = await move(P.id, ids.DONE, null);
  expect(m9.status).toBe(200);
  const g9 = await send(request, owner, "GET", API);
  expect(g9.status).toBe(200);
  for (const t of tasksOf(g9)) expect(t.finishedOn).toBeNull();
  const movedBack = tasksOf(m9).find((t) => t.id === P.id);
  expect(movedBack?.title).toBe("Pay rent 2");
  expect(movedBack?.columnId).toBe(ids.DONE);
  expect(movedBack?.finishedOn).toBeNull();
});

// Referenced so the fixtures stay available to the later steps' tests without lint noise.
void [
  TIME, dbBreak, dbFix, newOwnerContext, openTasks, reopen, toTheme, pageWidth,
  contrastOf, listOf, tasksIn, cardsIn, cardButtons, detailsOf, confirmOf, statusOf, adminMenu, mainBar, sheetOf, btn,
  PANEL, openCard, rightEdge, dbSetFlag, dbUnsetFlag,
];
