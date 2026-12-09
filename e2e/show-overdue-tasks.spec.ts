import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";
import { closeOpenTask } from "./taskModal";

test.describe.configure({ mode: "default" });
// The tests of this file share one stand-in database file, so every test starts with dbReset().

const STAND_IN_PREFIX = "stand-in:";
const afterPrefix = (value: string): string => (value.startsWith(STAND_IN_PREFIX) ? value.slice(STAND_IN_PREFIX.length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");

const SESSION_COOKIE = "authjs.session-token";
type Claims = { sub: string; email: string; name: string; emailVerified: boolean };
const setting = (name: string): string => process.env[name] ?? "";
const OWNER = (): Claims => ({ sub: "owner-1", email: setting("ADMIN_EMAIL"), name: "Owner Test", emailVerified: true });

async function tokenOf(claims: Claims): Promise<string> {
  return encode({ token: { ...claims }, secret: setting("AUTH_SECRET"), salt: SESSION_COOKIE, maxAge: 3600 });
}
const cookieOf = async (claims: Claims): Promise<string> => SESSION_COOKIE + "=" + (await tokenOf(claims));
const ownerCookie = (): Promise<string> => cookieOf(OWNER());
function readDbFile(): Record<string, unknown> {
  if (DB_FILE === "" || !fs.existsSync(DB_FILE)) return {};
  const text = fs.readFileSync(DB_FILE, "utf8");
  return text === "" ? {} : (JSON.parse(text) as Record<string, unknown>);
}
function writeDbFile(content: Record<string, unknown>): void {
  fs.writeFileSync(DB_FILE, JSON.stringify(content));
}
const fileText = (): string => (fs.existsSync(DB_FILE) ? fs.readFileSync(DB_FILE, "utf8") : "");
function dbReset(): void {
  expect(DB_FILE, "the test run sets POSTGRES_URL to a stand-in").not.toBe("");
  fs.rmSync(DB_FILE, { force: true });
}
function dbUnsetFlag(key: string): void {
  const content = readDbFile();
  delete content[key];
  writeDbFile(content);
}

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

const REPO = process.cwd();
const readSource = (file: string): string => fs.readFileSync(path.join(REPO, file), "utf8");
function gitFiles(args: string[]): string[] {
  const res = spawnSync("git", ["grep", "--untracked", "-lF", ...args], { cwd: REPO, encoding: "utf8" });
  return res.stdout.split("\n").filter((line) => line !== "").sort();
}
function gitLines(args: string[]): string[] {
  const res = spawnSync("git", ["grep", "--untracked", "-nF", ...args], { cwd: REPO, encoding: "utf8" });
  return res.stdout.split("\n").filter((line) => line !== "");
}
const collapse = (text: string): string => text.replace(/\s+/g, " ").toLowerCase();
const listOf = (key: string): unknown[] => (readDbFile()[key] as unknown[] | undefined) ?? [];

const API = "/api/admin/tasks/";
const COLUMNS = "/api/admin/tasks/columns/";
const MOVE = "/api/admin/tasks/move/";
const DONE_API = "/api/admin/tasks/done-column/";

type Task = { id: string; columnId: string; title: string; description: string; priority: string; dueDate: string | null; points: number | null; finishedOn: string | null };
type Column = { id: string; name: string };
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
async function getDone(request: APIRequestContext, owner: string): Promise<string | null> {
  const reply = await send(request, owner, "GET", DONE_API);
  expect(reply.status).toBe(200);
  return (reply.json as { doneColumnId: string | null }).doneColumnId;
}
async function boardIds(request: APIRequestContext, owner: string): Promise<ColumnIds & { doneColumnId: string | null }> {
  const ids = await columnIds(request, owner);
  return { ...ids, doneColumnId: await getDone(request, owner) };
}
const taskBody = (columnId: string, title: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  columnId,
  title,
  description: "",
  priority: "medium",
  dueDate: null,
  ...extra,
});
async function postTaskIn(request: APIRequestContext, owner: string, columnId: string, title: string, extra: Record<string, unknown> = {}): Promise<Task> {
  const reply = await send(request, owner, "POST", API, taskBody(columnId, title, extra));
  expect(reply.status).toBe(200);
  return taskOf(reply);
}


const PANEL = "/bright-warm-greenhouse/";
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
const btn = (scope: Locator | Page, name: string): Locator => scope.getByRole("button", { name, exact: true });
const adminMenu = (page: Page): Locator => page.getByRole("navigation", { name: "Admin sections" });
const mainBar = (page: Page): Locator => page.getByRole("navigation", { name: "Main sections" });
const sheetOf = (page: Page): Locator => page.getByRole("dialog", { name: "All sections" });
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
// Works at 1000 px or wider only; at 375 px use openTasks(page, 375).
async function reopen(page: Page): Promise<void> {
  await page.reload();
  await btn(adminMenu(page), "Tasks").click();
  await expect(screenOf(page)).toBeVisible();
}

const TODO_COLUMN = "To do";
const columnsList = (page: Page): Locator => screenOf(page).getByRole("list", { name: "Columns" });
const itemOf = (page: Page, name: string): Locator =>
  columnsList(page).getByRole("listitem").filter({ has: page.getByRole("heading", { level: 3, name, exact: true }) });
const tasksIn = (page: Page, column: string): Locator => itemOf(page, column).getByRole("list", { name: `Tasks in ${column}` });
const cardButtons = (page: Page, column: string): Locator => tasksIn(page, column).getByRole("button");
const cardsIn = (page: Page, column: string): Locator => tasksIn(page, column).getByRole("listitem");
const cardOf = (page: Page, column: string, title: string): Locator => cardsIn(page, column).filter({ hasText: title });
const detailsOf = (page: Page, column: string): Locator => itemOf(page, column).getByRole("group", { name: "Task details" });
const openCard = async (page: Page, title: string, column: string = TODO_COLUMN): Promise<void> => {
  await closeOpenTask(page);
  await cardButtons(page, column).filter({ hasText: title }).click();
};
const moveGroupOf = (page: Page, column: string): Locator =>
  detailsOf(page, column).getByRole("group", { name: "Move task", exact: true });
const columnGroupOf = (page: Page, column: string): Locator =>
  detailsOf(page, column).getByRole("group", { name: "Move to column", exact: true });
async function moveVia(page: Page, column: string, title: string, target: string): Promise<void> {
  await openCard(page, title, column);
  await btn(moveGroupOf(page, column), "Move to").click();
  await btn(columnGroupOf(page, column), target).click();
}

async function toTheme(page: Page, theme: "light" | "dark"): Promise<void> {
  const html = page.locator("html");
  if ((await html.getAttribute("data-theme")) !== theme) {
    await btn(page, theme === "dark" ? "Switch to dark mode" : "Switch to light mode").click();
  }
  await expect(html).toHaveAttribute("data-theme", theme);
}
const pageWidth = (page: Page): Promise<number> => page.evaluate(() => document.documentElement.scrollWidth);
const rightEdge = (locator: Locator): Promise<number> => locator.first().evaluate((el) => el.getBoundingClientRect().right);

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
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const formOf = (page: Page, label: "New task" | "Change task"): Locator => screenOf(page).getByRole("form", { name: label });
const dateButtonOf = (form: Locator): Locator => form.getByRole("button", { name: /^Due date/ });
// Chooses a day through the date picker of a form: steps to its month, then presses the day.
async function chooseDate(page: Page, form: Locator, iso: string): Promise<void> {
  await dateButtonOf(form).click();
  const dialog = page.getByRole("dialog", { name: "Choose a date", exact: true });
  const title = ((await dialog.getByText(/^[A-Z][a-z]{2} \d{4}$/).textContent()) ?? "").trim();
  const shown = Number(title.slice(4)) * 12 + MONTHS.indexOf(title.slice(0, 3));
  const [y, m, d] = iso.split("-").map(Number);
  const diff = y * 12 + m - 1 - shown;
  const steps = Math.abs(diff);
  for (let i = 0; i < steps; i += 1) {
    await dialog.getByRole("button", { name: diff > 0 ? "Next month" : "Previous month", exact: true }).click();
  }
  await dialog.getByRole("button", { name: `${d} ${MONTHS[m - 1]} ${y}`, exact: true }).click();
}


const EIGHT_KEYS = ["columnId", "description", "dueDate", "finishedOn", "id", "points", "priority", "title"];
// The finish clock (taskFinishNow) and the time route's clock (taskTimeNow) are set together, so "today" and a finished day agree.
function dbSetClock(iso: string): void {
  const content = readDbFile();
  content.taskFinishNow = iso;
  content.taskTimeNow = iso;
  writeDbFile(content);
}
test.afterEach(() => {
  if (DB_FILE !== "" && fs.existsSync(DB_FILE)) {
    dbUnsetFlag("taskFinishNow");
    dbUnsetFlag("taskTimeNow");
    dbUnsetFlag("tasksUnreachable");
  }
});
const CLOCK_9_DEC = "2026-12-09T02:00:00.000Z"; // 10:00 on 9 Dec in Singapore
const CLOCK_9_DEC_EARLY = "2026-12-08T23:30:00.000Z"; // 07:30 on 9 Dec in Singapore, still 8 Dec in UTC
const CLOCK_9_DEC_LAST = "2026-12-09T15:59:59.000Z"; // 23:59:59 on 9 Dec in Singapore
const CLOCK_10_DEC = "2026-12-09T16:00:00.000Z"; // 00:00:00 on 10 Dec in Singapore
const CLOCK_1_DEC = "2026-12-01T02:00:00.000Z"; // 10:00 on 1 Dec in Singapore
type DueWant = "Overdue" | "Due today" | null;
// The card exists, then shows exactly the wanted label and not the other one (web-first: each count retries).
async function expectDue(page: Page, column: string, title: string, want: DueWant): Promise<void> {
  const card = cardOf(page, column, title);
  await expect(card).toHaveCount(1);
  await expect(card.getByText("Overdue", { exact: true })).toHaveCount(want === "Overdue" ? 1 : 0);
  await expect(card.getByText("Due today", { exact: true })).toHaveCount(want === "Due today" ? 1 : 0);
}
const boardCount = (page: Page, text: "Overdue" | "Due today"): Locator => screenOf(page).getByText(text, { exact: true });
const TASK_READS = [
  "/api/admin/tasks/tags/",
  "/api/admin/tasks/checklist/",
  "/api/admin/tasks/notes/",
  "/api/admin/tasks/time/",
  "/api/admin/tasks/repeats/",
  "/api/admin/tasks/sprints/",
  "/api/admin/tasks/links/",
];

test("E2E-01: overdue and due-today cards carry a label, others none, and the order is unchanged", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await boardIds(request, owner);
  const TODO = ids.TODO;
  const post = (title: string, dueDate: string | null): Promise<Task> => postTaskIn(request, owner, TODO, title, { dueDate });
  dbSetClock(CLOCK_9_DEC);
  await post("Renew domain", "2026-12-08");
  await post("Old invoice", "2026-11-30");
  await post("Pay hosting", "2026-12-09");
  await post("Read a book", null);
  await post("Plan holiday", "2026-12-10");
  await post("Year start", "2027-01-01");
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  try {
    await openTasks(page, 1280);
    const check = async (): Promise<void> => {
      await expectDue(page, TODO_COLUMN, "Renew domain", "Overdue");
      await expectDue(page, TODO_COLUMN, "Old invoice", "Overdue");
      await expectDue(page, TODO_COLUMN, "Pay hosting", "Due today");
      await expectDue(page, TODO_COLUMN, "Read a book", null);
      await expectDue(page, TODO_COLUMN, "Plan holiday", null);
      await expectDue(page, TODO_COLUMN, "Year start", null);
      await expect(cardButtons(page, TODO_COLUMN)).toHaveText(["Renew domain", "Old invoice", "Pay hosting", "Read a book", "Plan holiday", "Year start"]);
      await expect(boardCount(page, "Overdue")).toHaveCount(2);
      await expect(boardCount(page, "Due today")).toHaveCount(1);
      await expect(cardOf(page, TODO_COLUMN, "Renew domain")).toContainText("Due 8 Dec 2026");
    };
    await check();
    await reopen(page);
    await check();
  } finally {
    await context.close();
  }
});

test("E2E-02: the day is the Singapore day of the server clock, fixed when the board loads", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await boardIds(request, owner);
  const TODO = ids.TODO;
  const post = (title: string, dueDate: string | null): Promise<Task> => postTaskIn(request, owner, TODO, title, { dueDate });
  dbSetClock(CLOCK_9_DEC_EARLY);
  await post("Send invoice", "2026-12-08");
  await post("Pay hosting", "2026-12-09");
  await post("Plan holiday", "2026-12-10");
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  try {
    await openTasks(page, 1280);
    const three = async (a: DueWant, b: DueWant, c: DueWant): Promise<void> => {
      await expectDue(page, TODO_COLUMN, "Send invoice", a);
      await expectDue(page, TODO_COLUMN, "Pay hosting", b);
      await expectDue(page, TODO_COLUMN, "Plan holiday", c);
    };
    await three("Overdue", "Due today", null);
    dbSetClock(CLOCK_10_DEC);
    await openCard(page, "Pay hosting");
    await btn(detailsOf(page, TODO_COLUMN), "Close").click();
    await three("Overdue", "Due today", null);
    await reopen(page);
    await three("Overdue", "Overdue", "Due today");
    dbSetClock(CLOCK_9_DEC_LAST);
    await reopen(page);
    await three("Overdue", "Due today", null);
  } finally {
    await context.close();
  }
});

test("E2E-03: a finished task is never labelled, and moving it back brings the label back", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await boardIds(request, owner);
  const TODO = ids.TODO;
  const post = (title: string, dueDate: string | null): Promise<Task> => postTaskIn(request, owner, TODO, title, { dueDate });
  dbSetClock(CLOCK_9_DEC);
  await post("Renew domain", "2026-12-08");
  await post("Pay hosting", "2026-12-09");
  await post("Read a book", null);
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  try {
    await openTasks(page, 1280);
    await expectDue(page, TODO_COLUMN, "Renew domain", "Overdue");
    await expectDue(page, TODO_COLUMN, "Pay hosting", "Due today");
    await expectDue(page, TODO_COLUMN, "Read a book", null);

    await moveVia(page, TODO_COLUMN, "Renew domain", "Done");
    await expect(statusOf(page, "Task moved")).toBeVisible();
    await expectDue(page, "Done", "Renew domain", null);
    await expect(cardOf(page, "Done", "Renew domain")).toContainText("Finished 9 Dec 2026");

    await moveVia(page, TODO_COLUMN, "Pay hosting", "Done");
    await expect(statusOf(page, "Task moved")).toBeVisible();
    await expectDue(page, "Done", "Pay hosting", null);

    await reopen(page);
    await expectDue(page, "Done", "Renew domain", null);
    await expectDue(page, "Done", "Pay hosting", null);
    await expectDue(page, TODO_COLUMN, "Read a book", null);
    await expect(boardCount(page, "Overdue")).toHaveCount(0);
    await expect(boardCount(page, "Due today")).toHaveCount(0);

    await moveVia(page, "Done", "Renew domain", TODO_COLUMN);
    await expect(statusOf(page, "Task moved")).toBeVisible();
    await expectDue(page, TODO_COLUMN, "Renew domain", "Overdue");
    await expect(cardOf(page, TODO_COLUMN, "Renew domain")).not.toContainText("Finished");
    await reopen(page);
    await expectDue(page, TODO_COLUMN, "Renew domain", "Overdue");
    await expectDue(page, "Done", "Pay hosting", null);

    const reply = await send(request, owner, "GET", API);
    expect(reply.status).toBe(200);
    const tasks = (reply.json as { tasks: Task[] }).tasks;
    for (const t of tasks) expect(Object.keys(t).sort()).toEqual(EIGHT_KEYS);
    expect(tasks.find((t) => t.title === "Renew domain")!.finishedOn).toBeNull();
    expect(tasks.find((t) => t.title === "Pay hosting")!.finishedOn).toBe("2026-12-09");
  } finally {
    await context.close();
  }
});

test("E2E-04: a stored due text that is not a day shows no label and the board still opens", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await boardIds(request, owner);
  const TODO = ids.TODO;
  const post = (title: string, dueDate: string | null): Promise<Task> => postTaskIn(request, owner, TODO, title, { dueDate });
  dbSetClock(CLOCK_9_DEC);
  const odd = await post("Odd date", "2026-12-08");
  const word = await post("Word date", "2026-12-08");
  await post("Fine task", "2026-12-08");
  const content = readDbFile();
  const rows = content.tasks as Array<Record<string, unknown>>;
  rows.find((r) => r.id === odd.id)!.dueDate = "2026-02-31";
  rows.find((r) => r.id === word.id)!.dueDate = "tomorrow";
  writeDbFile(content);
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  try {
    await openTasks(page, 1280);
    await expect(cardButtons(page, TODO_COLUMN)).toHaveText(["Odd date", "Word date", "Fine task"]);
    await expectDue(page, TODO_COLUMN, "Odd date", null);
    await expectDue(page, TODO_COLUMN, "Word date", null);
    await expectDue(page, TODO_COLUMN, "Fine task", "Overdue");
    await expect(screenOf(page).getByRole("alert")).toHaveCount(0);
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
});

test("E2E-05: changing a due date in the form changes the label at once", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await boardIds(request, owner);
  const TODO = ids.TODO;
  const post = (title: string, dueDate: string | null): Promise<Task> => postTaskIn(request, owner, TODO, title, { dueDate });
  dbSetClock(CLOCK_9_DEC);
  await post("Renew domain", "2026-12-08");
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  try {
    await openTasks(page, 1280);
    await expectDue(page, TODO_COLUMN, "Renew domain", "Overdue");
    await openCard(page, "Renew domain");
    await btn(detailsOf(page, TODO_COLUMN), "Edit task").click();
    const form = formOf(page, "Change task");
    await chooseDate(page, form, "2026-12-09");
    await btn(form, "Save").click();
    await expect(formOf(page, "Change task")).toHaveCount(0);
    await expect(statusOf(page, "Task saved")).toBeVisible();
    await expectDue(page, TODO_COLUMN, "Renew domain", "Due today");
    await reopen(page);
    await expectDue(page, TODO_COLUMN, "Renew domain", "Due today");

    await openCard(page, "Renew domain");
    await btn(detailsOf(page, TODO_COLUMN), "Edit task").click();
    await chooseDate(page, formOf(page, "Change task"), "2026-12-12");
    await btn(formOf(page, "Change task"), "Save").click();
    await expectDue(page, TODO_COLUMN, "Renew domain", null);

    await btn(detailsOf(page, TODO_COLUMN), "Edit task").click();
    await chooseDate(page, formOf(page, "Change task"), "2026-12-07");
    await btn(formOf(page, "Change task"), "Save").click();
    await expectDue(page, TODO_COLUMN, "Renew domain", "Overdue");
    const reply = await send(request, owner, "GET", API);
    const tasks = (reply.json as { tasks: Task[] }).tasks;
    expect(tasks.find((t) => t.title === "Renew domain")!.dueDate).toBe("2026-12-07");
  } finally {
    await context.close();
  }
});

for (const theme of ["light", "dark"] as const) {
  test(`E2E-06: at 375 px the labels fit and are readable in the ${theme} theme`, async ({ browser, request }) => {
    dbReset();
    const owner = await ownerCookie();
    const ids = await boardIds(request, owner);
    const TODO = ids.TODO;
    const post = (title: string, dueDate: string | null): Promise<Task> => postTaskIn(request, owner, TODO, title, { dueDate });
    dbSetClock(CLOCK_9_DEC);
    await post("Renew domain", "2026-12-08");
    await post("Pay hosting", "2026-12-09");
    const long = "W".repeat(100);
    await post(long, "2026-12-08");
    const { context, page } = await newOwnerContext(browser, 375, { light: true });
    try {
      await openTasks(page, 375);
      await toTheme(page, theme);
      expect(await pageWidth(page)).toBeLessThanOrEqual(375);
      const cases: Array<[string, "Overdue" | "Due today"]> = [
        ["Renew domain", "Overdue"],
        ["Pay hosting", "Due today"],
        [long, "Overdue"],
      ];
      for (const [title, label] of cases) {
        await expectDue(page, TODO_COLUMN, title, label);
        const mark = cardOf(page, TODO_COLUMN, title).getByText(label, { exact: true });
        await expect(mark).toBeVisible();
        expect(await mark.textContent()).toBe(label);
        expect(await rightEdge(mark)).toBeLessThanOrEqual(375);
        expect(await contrastOf(mark)).toBeGreaterThanOrEqual(4.5);
        expect((await mark.boundingBox())?.height ?? 999).toBeLessThanOrEqual(32);
      }
      expect(await rightEdge(btn(cardOf(page, TODO_COLUMN, long), long))).toBeLessThanOrEqual(375);
      expect(await pageWidth(page)).toBeLessThanOrEqual(375);
    } finally {
      await context.close();
    }
  });
}

test("E2E-07: the label adds one line to its own card and moves nothing else", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await boardIds(request, owner);
  const TODO = ids.TODO;
  const post = (title: string, dueDate: string | null): Promise<Task> => postTaskIn(request, owner, TODO, title, { dueDate });
  dbSetClock(CLOCK_1_DEC);
  await post("Plain", null);
  await post("Late", "2026-12-08");
  await post("Fine", "2026-12-20");
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  try {
    await openTasks(page, 1280);
    const heights = async (): Promise<{ y: number; late: number; plain: number; fine: number }> => ({
      y: (await columnsList(page).boundingBox())!.y,
      late: (await cardOf(page, TODO_COLUMN, "Late").boundingBox())!.height,
      plain: (await cardOf(page, TODO_COLUMN, "Plain").boundingBox())!.height,
      fine: (await cardOf(page, TODO_COLUMN, "Fine").boundingBox())!.height,
    });
    await expectDue(page, TODO_COLUMN, "Late", null);
    const a = await heights();
    dbSetClock(CLOCK_9_DEC);
    await reopen(page);
    await expectDue(page, TODO_COLUMN, "Late", "Overdue");
    const b = await heights();
    const mark = (await cardOf(page, TODO_COLUMN, "Late").getByText("Overdue", { exact: true }).boundingBox())!;
    const card = (await cardOf(page, TODO_COLUMN, "Late").boundingBox())!;
    expect(Math.abs(b.y - a.y)).toBeLessThanOrEqual(1);
    expect(b.late - a.late).toBeGreaterThan(0);
    expect(b.late - a.late).toBeLessThanOrEqual(40);
    expect(b.plain).toBe(a.plain);
    expect(b.fine).toBe(a.fine);
    expect(mark.y).toBeGreaterThanOrEqual(card.y);
    expect(mark.y + mark.height).toBeLessThanOrEqual(card.y + card.height);
    await expect(screenOf(page).getByText("Overdue", { exact: true })).toHaveCount(1);
    await expect(tasksIn(page, TODO_COLUMN).getByText("Overdue", { exact: true })).toHaveCount(1);
  } finally {
    await context.close();
  }
});

test("E2E-08: the label stores and sends nothing, opening and reloading change no stored byte", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await boardIds(request, owner);
  const TODO = ids.TODO;
  const post = (title: string, dueDate: string | null): Promise<Task> => postTaskIn(request, owner, TODO, title, { dueDate });
  dbSetClock(CLOCK_9_DEC);
  await post("Renew domain", "2026-12-08");
  await post("Pay hosting", "2026-12-09");
  await post("Read a book", null);
  const first = await send(request, owner, "GET", API);
  expect(first.status).toBe(200);
  for (const t of (first.json as { tasks: Task[] }).tasks) expect(Object.keys(t).sort()).toEqual(EIGHT_KEYS);
  expect(first.text).not.toContain("Overdue");
  expect(first.text).not.toContain("Due today");
  expect(first.text).not.toContain("due-today");
  for (const url of [COLUMNS, DONE_API, ...TASK_READS]) {
    const reply = await send(request, owner, "GET", url);
    expect(reply.status, url).toBe(200);
    if (url === "/api/admin/tasks/time/") expect((reply.json as { now: string }).now).toBe(CLOCK_9_DEC);
  }
  const before = fileText();
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  try {
    await openTasks(page, 1280);
    const check = async (): Promise<void> => {
      await expectDue(page, TODO_COLUMN, "Renew domain", "Overdue");
      await expectDue(page, TODO_COLUMN, "Pay hosting", "Due today");
      await expectDue(page, TODO_COLUMN, "Read a book", null);
    };
    await check();
    await reopen(page);
    await check();
  } finally {
    await context.close();
  }
  expect(fileText()).toBe(before);
});

test("E2E-09: the label code is reached only by the board, and nothing public, stored or published holds it", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await boardIds(request, owner);
  const TODO = ids.TODO;
  const post = (title: string, dueDate: string | null): Promise<Task> => postTaskIn(request, owner, TODO, title, { dueDate });
  dbSetClock(CLOCK_9_DEC);
  await post("Secret Overdue Zeta", "2026-12-08");
  // The Publish-status comparison is taken after the fixture task exists.
  const statusA = await send(request, owner, "GET", "/api/admin/publish/status/");
  expect(statusA.status).toBe(200);
  expect((await send(request, owner, "GET", API)).status).toBe(200);
  expect((await send(request, owner, "GET", "/api/admin/tasks/time/")).status).toBe(200);
  const statusB = await send(request, owner, "GET", "/api/admin/publish/status/");
  expect(statusB.status).toBe(200);
  expect(statusA.text).toBe(statusB.text);
  expect(statusA.text.length).toBeGreaterThan(2);

  const bodies: string[] = [];
  const pages: Record<string, string> = {};
  for (const url of ["/", "/blog/", "/rss.xml", "/sitemap.xml", "/robots.txt"]) {
    const reply = await send(request, null, "GET", url);
    expect(reply.status, url).toBe(200);
    expect(reply.text.length, url).toBeGreaterThan(0);
    pages[url] = reply.text;
    bodies.push(reply.text);
  }
  const scripts = new Set<string>();
  for (const url of ["/", "/blog/"]) {
    for (const m of pages[url].matchAll(/<script[^>]*\ssrc="([^"]+)"/g)) scripts.add(m[1]);
  }
  expect(scripts.size).toBeGreaterThan(0);
  for (const src of scripts) {
    const reply = await send(request, null, "GET", src);
    expect(reply.status, src).toBe(200);
    expect(reply.text.length, src).toBeGreaterThan(0);
    bodies.push(reply.text);
  }
  for (const body of bodies) {
    expect(body).not.toContain("Secret Overdue Zeta");
    expect(body).not.toContain("Due today");
    expect(body).not.toContain("dueState");
  }

  expect(gitFiles(['@/lib/admin/taskDue"', "--", "src"])).toEqual([
    "src/app/components/admin/BoardColumn.tsx",
    "src/app/components/admin/BoardDnd.tsx",
    "src/app/components/admin/useTaskBoard.ts",
    "src/lib/admin/dailyReminder.ts",
    "src/lib/admin/loadMyTasks.ts",
  ]);
  const publicPaths = [
    "src/app/page.tsx",
    "src/app/blog",
    "src/app/rss.xml",
    "src/app/sitemap.ts",
    "src/app/robots.ts",
    "src/lib/site.ts",
    "src/lib/server",
    "src/app/api",
  ];
  for (const needle of ["taskDue", "dueState", "dueLabel", "DUE_LABELS", "Due today", "Overdue"]) {
    expect(gitFiles([needle, "--", ...publicPaths]), needle).toEqual([]);
  }

  const due = readSource("src/lib/admin/taskDue.ts");
  expect(due.length).toBeGreaterThan(0);
  for (const bad of ["new Date(", "Date.now", "Date.UTC", "Intl", "toLocale", "getTimezoneOffset", "Asia/Singapore", "singaporeDay", "3600", "console.", "process.env", "rgb(", "hsl(", "dark:"]) {
    expect(due, bad).not.toContain(bad);
  }
  expect(due).not.toMatch(/#[0-9a-fA-F]{3,8}/);
  const froms = [...due.matchAll(/from "([^"]+)"/g)].map((m) => m[1]).sort();
  expect(froms).toEqual(["@/lib/admin/calendar", "@/lib/admin/tasks"]);

  const dnd = readSource("src/app/components/admin/BoardDnd.tsx");
  const board = ["TaskBoard.tsx", "useTaskBoard.ts", "useBoardSprints.ts"].map((f) => readSource("src/app/components/admin/" + f)).join("\n");
  expect(dnd).not.toContain("singaporeDay");
  expect(board).not.toContain("singaporeDay");
  expect(dnd).toContain("@/lib/admin/taskDue");
  expect(dnd).toContain("fontWeight: 700");
  expect(board).toContain("dueToday");
  expect(board.split("burndownToday(timeData.now)").length - 1).toBeGreaterThanOrEqual(2);

  const hours = gitLines(["8 * 3600", "--", "src"]);
  expect(hours).toHaveLength(1);
  expect(hours[0].startsWith("src/lib/admin/singaporeDay.ts:")).toBe(true);
  expect(gitFiles(['from "postgres"', "--", "src"])).toEqual(["src/lib/server/database.ts"]);

  const migrations = fs.readdirSync(path.join(REPO, "supabase/migrations")).sort();
  expect(migrations.length).toBeGreaterThan(0);
  expect(migrations).toContain("20261208110000_task_links.sql");
  expect(fs.readdirSync(path.join(REPO, "src/app/api/admin/tasks")).sort()).toEqual([
    "checklist", "columns", "done-column", "links", "move", "notes", "repeats", "route.ts", "sprints", "tags", "time",
  ]);
  expect(gitFiles(["-i", "overdue", "--", "supabase"])).toEqual([]);
});

test("E2E-10: the docs gain one sentence and one line, and nothing else changes", () => {
  const claude = readSource("CLAUDE.md").split("\n");
  const reference = readSource("Reference.md").split("\n");
  expect(claude.length).toBeGreaterThan(10);
  const holding = (lines: string[], ...needles: string[]): string[] => lines.filter((l) => needles.every((n) => l.includes(n)));

  const labelLines = holding(claude, "The task due labels");
  expect(labelLines).toHaveLength(1);
  const line = labelLines[0];
  for (const needle of ["Overdue", "Due today", "src/lib/admin/taskDue.ts", "src/lib/admin/singaporeDay.ts", "store nothing", "until it is reloaded"]) {
    expect(line, needle).toContain(needle);
  }
  expect(line.indexOf("The task due labels")).toBeGreaterThan(line.indexOf("The task links are stored"));
  expect(line.indexOf("The task links are stored")).toBeGreaterThanOrEqual(0);

  const routes: Array<[string, string]> = [
    ["`/api/admin/tasks/`", "src/app/api/admin/tasks/route.ts"],
    ["`/api/admin/tasks/done-column/`", "src/app/api/admin/tasks/done-column/route.ts"],
    ["`/api/admin/tasks/repeats/`", "src/app/api/admin/tasks/repeats/route.ts"],
    ["`/api/admin/tasks/sprints/`", "src/app/api/admin/tasks/sprints/route.ts"],
    ["`/api/admin/tasks/links/`", "src/app/api/admin/tasks/links/route.ts"],
  ];
  for (const [url, file] of routes) expect(holding(claude, url, file), url).toHaveLength(1);
  expect(claude.filter((l) => l.startsWith("| `/api/") && l.includes("The task due labels"))).toEqual([]);
  const storyRows = claude.filter((l) => l.includes("(docs/features/show-overdue-tasks/story.md)"));
  expect(storyRows).toHaveLength(1);
  expect(storyRows[0].startsWith("| 76 |")).toBe(true);

  const dueLines = reference.filter((l) => l.startsWith("Task due labels: "));
  expect(dueLines).toHaveLength(1);
  for (const needle of ["BoardDnd", "TaskBoard", "taskDue", "dueState", "burndownToday", "singaporeDay", "Overdue", "Due today"]) {
    expect(dueLines[0], needle).toContain(needle);
  }
  const linksAt = reference.findIndex((l) => l.startsWith("Task links: "));
  expect(linksAt).toBeGreaterThanOrEqual(0);
  expect(reference.indexOf(dueLines[0])).toBeGreaterThan(linksAt);
  const refText = reference.join("\n");
  for (const keep of ["Task links: ", "Task sprints: ", "Sprint burndown: ", "Task repeats: ", "TaskLinks (src/app/components/admin/TaskLinks.tsx): ", "TaskDetails", "TaskBoard", "BoardDnd"]) {
    expect(refText, keep).toContain(keep);
  }
  void collapse;
});
