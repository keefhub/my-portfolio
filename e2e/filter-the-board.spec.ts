import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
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
const formOf = (page: Page, label: "New task" | "Change task"): Locator => screenOf(page).getByRole("form", { name: label });
const priorityOf = (form: Locator): Locator => form.getByLabel("Priority", { exact: true });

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
  }
});
const CLOCK_9_DEC = "2026-12-09T02:00:00.000Z"; // 10:00 on 9 Dec in Singapore
const CLOCK_9_DEC_EARLY = "2026-12-08T23:30:00.000Z"; // 07:30 on 9 Dec in Singapore, still 8 Dec in UTC

const TAGS = "/api/admin/tasks/tags/";
const SPRINTS = "/api/admin/tasks/sprints/";
type Tag = { id: string; name: string; colour: number };
type Sprint = { id: string; name: string; startDate: string; endDate: string };
async function postTag(request: APIRequestContext, owner: string, name: string, colour: number): Promise<Tag> {
  const reply = await send(request, owner, "POST", TAGS, { name, colour });
  expect(reply.status).toBe(200);
  return (reply.json as { tag: Tag }).tag;
}
async function linkTags(request: APIRequestContext, owner: string, taskId: string, tagIds: string[]): Promise<void> {
  const reply = await send(request, owner, "PATCH", TAGS + "?taskId=" + encodeURIComponent(taskId), { tagIds });
  expect(reply.status).toBe(200);
}
async function postSprint(request: APIRequestContext, owner: string, name: string, startDate: string, endDate: string): Promise<Sprint> {
  const reply = await send(request, owner, "POST", SPRINTS, { name, startDate, endDate });
  expect(reply.status).toBe(200);
  return (reply.json as { sprint: Sprint }).sprint;
}
const moveTo = (request: APIRequestContext, owner: string, id: string, columnId: string): Promise<Reply> =>
  send(request, owner, "POST", MOVE, { id, columnId, index: null });
const docTop = (locator: Locator): Promise<number> => locator.first().evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
const manageOf = (page: Page): Locator => screenOf(page).getByRole("group", { name: "Manage tags", exact: true });
const viewSelect = (page: Page): Locator => screenOf(page).getByLabel("Show sprint", { exact: true });
const sprintGroup = (page: Page): Locator => screenOf(page).getByRole("group", { name: "Sprint planning", exact: true });

const filtersOf = (page: Page): Locator => screenOf(page).getByRole("group", { name: "Task filters", exact: true });
const filterButton = (page: Page): Locator => btn(filtersOf(page), "Filters");
const choicesOf = (page: Page): Locator => filtersOf(page).getByRole("group", { name: "Filter choices", exact: true });
const tagSelect = (page: Page): Locator => choicesOf(page).getByLabel("Tag", { exact: true });
const prioritySelect = (page: Page): Locator => choicesOf(page).getByLabel("Priority", { exact: true });
const overdueBox = (page: Page): Locator => choicesOf(page).getByRole("checkbox", { name: "Overdue", exact: true });
const searchBox = (page: Page): Locator => choicesOf(page).getByRole("textbox", { name: "Search tasks", exact: true });
const countOf = (page: Page): Locator => filtersOf(page).getByRole("status");
const clearButton = (page: Page): Locator => btn(filtersOf(page), "Clear filters");
const NO_MATCH = "No tasks match these filters";
async function openFilters(page: Page): Promise<void> {
  await expect(filterButton(page)).toBeVisible();
  await closeOpenTask(page);
  if ((await filterButton(page).getAttribute("aria-expanded")) !== "true") await filterButton(page).click();
  await expect(choicesOf(page)).toBeVisible();
}
async function closeFilters(page: Page): Promise<void> {
  await expect(filterButton(page)).toBeVisible();
  if ((await filterButton(page).getAttribute("aria-expanded")) === "true") await filterButton(page).click();
  await expect(choicesOf(page)).toHaveCount(0);
}
const pick = (select: Locator, label: string): Promise<string[]> => select.selectOption({ label });
const titles = (page: Page, column: string): Locator => cardButtons(page, column);

// Resets the database, sets the clock and returns the row shorthands.
async function setup(request: APIRequestContext, clock: string) {
  dbReset();
  const owner = await ownerCookie();
  const ids = await boardIds(request, owner);
  dbSetClock(clock);
  return {
    owner,
    ids,
    post: (title: string, extra: Record<string, unknown> = {}): Promise<Task> => postTaskIn(request, owner, ids.TODO, title, extra),
    postIn: (column: string, title: string, extra: Record<string, unknown> = {}): Promise<Task> =>
      postTaskIn(request, owner, column, title, extra),
    tag: (name: string, colour: number): Promise<Tag> => postTag(request, owner, name, colour),
    link: (task: Task, tags: Tag[]): Promise<void> =>
      linkTags(request, owner, task.id, tags.map((t) => t.id)),
  };
}

test("E2E-01: the board shows the Filters button and nothing else new while no filter is chosen", async ({ browser, request }) => {
  const s = await setup(request, CLOCK_9_DEC);
  const study = await s.tag("Study", 1);
  const renew = await s.post("Renew domain", { priority: "high", dueDate: "2026-12-08" });
  await s.post("Plan holiday");
  await s.postIn(s.ids.PROG, "Write notes");
  await s.link(renew, [study]);
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  try {
    await openTasks(page, 1280);
    const lists = async (): Promise<void> => {
      await expect(titles(page, TODO_COLUMN)).toHaveText(["Renew domain", "Plan holiday"]);
      await expect(titles(page, "In progress")).toHaveText(["Write notes"]);
      await expect(titles(page, "Done")).toHaveCount(0);
    };
    await expect(filtersOf(page)).toBeVisible();
    await expect(filterButton(page)).toHaveText("Filters");
    await expect(filterButton(page)).toHaveAttribute("aria-expanded", "false");
    await expect(choicesOf(page)).toHaveCount(0);
    await expect(countOf(page)).toHaveCount(1);
    await expect(countOf(page)).toHaveText("");
    await expect(clearButton(page)).toHaveCount(0);
    await lists();
    await expect(cardOf(page, TODO_COLUMN, "Renew domain").getByText("Overdue", { exact: true })).toHaveCount(1);
    await expect(screenOf(page).getByText("Overdue", { exact: true })).toHaveCount(1);

    await filterButton(page).click();
    await expect(filterButton(page)).toHaveAttribute("aria-expanded", "true");
    await expect(choicesOf(page)).toBeVisible();
    await expect(tagSelect(page)).toHaveValue("");
    await expect(tagSelect(page).getByRole("option")).toHaveText(["All tags", "Study"]);
    await expect(prioritySelect(page)).toHaveValue("");
    await expect(prioritySelect(page).getByRole("option")).toHaveText(["All priorities", "Low", "Medium", "High", "Urgent"]);
    await expect(overdueBox(page)).not.toBeChecked();
    await expect(searchBox(page)).toHaveValue("");
    await expect(countOf(page)).toHaveText("");
    await expect(clearButton(page)).toHaveCount(0);
    await lists();

    await filterButton(page).click();
    await expect(choicesOf(page)).toHaveCount(0);
    await expect(filterButton(page)).toHaveAttribute("aria-expanded", "false");
  } finally {
    await context.close();
  }
});

test("E2E-02: choosing a tag shows only the tasks with that tag and All tags restores the board", async ({ browser, request }) => {
  const s = await setup(request, CLOCK_9_DEC);
  const study = await s.tag("Study", 1);
  const site = await s.tag("Site", 2);
  const a = await s.post("Read chapter");
  const b = await s.post("Fix navbar");
  await s.link(a, [study]);
  await s.link(b, [site]);
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  try {
    await openTasks(page, 1280);
    await openFilters(page);
    await pick(tagSelect(page), "Study");
    await expect(titles(page, TODO_COLUMN)).toHaveText(["Read chapter"]);
    await expect(cardOf(page, TODO_COLUMN, "Fix navbar")).toHaveCount(0);
    await expect(countOf(page)).toHaveText("1 of 2 tasks");
    await expect(clearButton(page)).toHaveCount(1);
    for (const column of ["To do", "In progress", "Done"]) await expect(itemOf(page, column)).toHaveCount(1);
    await pick(tagSelect(page), "Site");
    await expect(titles(page, TODO_COLUMN)).toHaveText(["Fix navbar"]);
    await expect(countOf(page)).toHaveText("1 of 2 tasks");
    await pick(tagSelect(page), "All tags");
    await expect(titles(page, TODO_COLUMN)).toHaveText(["Read chapter", "Fix navbar"]);
    await expect(countOf(page)).toHaveText("");
    await expect(clearButton(page)).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("E2E-03: tag, priority and overdue combine as AND", async ({ browser, request }) => {
  const s = await setup(request, CLOCK_9_DEC);
  const study = await s.tag("Study", 1);
  const a = await s.post("Renew domain", { priority: "high", dueDate: "2026-12-08" });
  const b = await s.post("Old invoice", { priority: "low", dueDate: "2026-12-01" });
  const c = await s.post("Plan exam", { priority: "high", dueDate: "2026-12-20" });
  for (const t of [a, b, c]) await s.link(t, [study]);
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  try {
    await openTasks(page, 1280);
    await openFilters(page);
    await pick(tagSelect(page), "Study");
    await expect(countOf(page)).toHaveText("3 of 3 tasks");
    await expect(titles(page, TODO_COLUMN)).toHaveText(["Renew domain", "Old invoice", "Plan exam"]);
    await pick(prioritySelect(page), "High");
    await expect(countOf(page)).toHaveText("2 of 3 tasks");
    await expect(titles(page, TODO_COLUMN)).toHaveText(["Renew domain", "Plan exam"]);
    await overdueBox(page).check();
    await expect(countOf(page)).toHaveText("1 of 3 tasks");
    await expect(titles(page, TODO_COLUMN)).toHaveText(["Renew domain"]);
    await expect(cardOf(page, TODO_COLUMN, "Old invoice")).toHaveCount(0);
    await expect(cardOf(page, TODO_COLUMN, "Plan exam")).toHaveCount(0);
    await overdueBox(page).uncheck();
    await pick(prioritySelect(page), "Low");
    await expect(countOf(page)).toHaveText("1 of 3 tasks");
    await expect(titles(page, TODO_COLUMN)).toHaveText(["Old invoice"]);
  } finally {
    await context.close();
  }
});

test("E2E-04: Overdue uses the Singapore day and never shows a finished task", async ({ browser, request }) => {
  const s = await setup(request, CLOCK_9_DEC_EARLY);
  await s.post("Late task", { dueDate: "2026-12-08" });
  await s.post("Older task", { dueDate: "2026-11-30" });
  await s.post("Today task", { dueDate: "2026-12-09" });
  await s.post("Future task", { dueDate: "2026-12-10" });
  await s.post("No date task");
  const late = await s.post("Done late", { dueDate: "2026-12-01" });
  expect((await moveTo(request, s.owner, late.id, s.ids.DONE)).status).toBe(200);
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  try {
    await openTasks(page, 1280);
    await openFilters(page);
    await overdueBox(page).check();
    await expect(titles(page, TODO_COLUMN)).toHaveText(["Late task", "Older task"]);
    await expect(titles(page, "Done")).toHaveCount(0);
    await expect(countOf(page)).toHaveText("2 of 6 tasks");
    for (const title of ["Today task", "Future task", "No date task"]) await expect(cardOf(page, TODO_COLUMN, title)).toHaveCount(0);
    await overdueBox(page).uncheck();
    await expect(titles(page, TODO_COLUMN)).toHaveText(["Late task", "Older task", "Today task", "Future task", "No date task"]);
    await expect(titles(page, "Done")).toHaveText(["Done late"]);
    await expect(countOf(page)).toHaveText("");
    expect((await moveTo(request, s.owner, late.id, s.ids.TODO)).status).toBe(200);
    await reopen(page);
    await openFilters(page);
    await overdueBox(page).check();
    await expect(titles(page, TODO_COLUMN)).toHaveText(["Late task", "Older task", "Done late"]);
    await expect(countOf(page)).toHaveText("3 of 6 tasks");
  } finally {
    await context.close();
  }
});

test("E2E-05: the search matches title and description, ignoring case and outer spaces, and nothing else", async ({ browser, request }) => {
  const s = await setup(request, CLOCK_9_DEC);
  const pass = await s.tag("passport", 4);
  await s.post("Renew passport");
  await s.post("Write blog post", { description: "Needs PASSPORT photos for the author page" });
  await s.post("Plan trip", { description: "Book hotel" });
  const flights = await s.post("Book flights");
  await s.link(flights, [pass]);
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  try {
    await openTasks(page, 1280);
    await openFilters(page);
    for (const text of ["passport", "PASSPORT", "  Passport  "]) {
      await searchBox(page).fill(text);
      await expect(titles(page, TODO_COLUMN)).toHaveText(["Renew passport", "Write blog post"]);
      await expect(cardOf(page, TODO_COLUMN, "Book flights")).toHaveCount(0);
      await expect(countOf(page)).toHaveText("2 of 4 tasks");
    }
    await searchBox(page).fill("passport photos");
    await expect(titles(page, TODO_COLUMN)).toHaveText(["Write blog post"]);
    await expect(countOf(page)).toHaveText("1 of 4 tasks");
    await searchBox(page).fill("   ");
    await expect(titles(page, TODO_COLUMN)).toHaveText(["Renew passport", "Write blog post", "Plan trip", "Book flights"]);
    await expect(countOf(page)).toHaveText("");
    await expect(clearButton(page)).toHaveCount(0);
    await searchBox(page).fill("zzz");
    await expect(titles(page, TODO_COLUMN)).toHaveCount(0);
    await expect(filtersOf(page).getByText(NO_MATCH, { exact: true })).toHaveCount(1);
  } finally {
    await context.close();
  }
});

test("E2E-06: no match shows a message, keeps every column, changes nothing stored and clears back", async ({ browser, request }) => {
  const s = await setup(request, CLOCK_9_DEC);
  const study = await s.tag("Study", 1);
  await s.tag("Health", 3);
  const a = await s.post("Read chapter");
  await s.post("Fix navbar");
  await s.postIn(s.ids.PROG, "Write notes");
  await s.link(a, [study]);
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  try {
    await openTasks(page, 1280);
    const before = fileText();
    const listBefore = (await send(request, s.owner, "GET", API)).text;
    await openFilters(page);
    await pick(tagSelect(page), "Health");
    await expect(filtersOf(page).getByText(NO_MATCH, { exact: true })).toHaveCount(1);
    await expect(filtersOf(page).getByText(NO_MATCH, { exact: true })).toBeVisible();
    await expect(countOf(page)).toContainText("0 of 3 tasks");
    await expect(clearButton(page)).toHaveCount(1);
    for (const column of ["To do", "In progress", "Done"]) {
      await expect(titles(page, column)).toHaveCount(0);
      await expect(itemOf(page, column)).toHaveCount(1);
    }
    await expect(screenOf(page).getByText("No tasks here", { exact: true })).toHaveCount(3);
    expect(fileText()).toBe(before);
    expect((await send(request, s.owner, "GET", API)).text).toBe(listBefore);
    await clearButton(page).click();
    await expect(titles(page, TODO_COLUMN)).toHaveText(["Read chapter", "Fix navbar"]);
    await expect(titles(page, "In progress")).toHaveText(["Write notes"]);
    await expect(filtersOf(page).getByText(NO_MATCH, { exact: true })).toHaveCount(0);
    await expect(clearButton(page)).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("E2E-07: Clear filters resets every filter, focuses Filters, and a reload starts unfiltered", async ({ browser, request }) => {
  const s = await setup(request, CLOCK_9_DEC);
  const study = await s.tag("Study", 1);
  const site = await s.tag("Site", 2);
  const a = await s.post("Renew domain", { priority: "high", dueDate: "2026-12-08", description: "domain renewal" });
  const b = await s.post("Old invoice", { priority: "low", dueDate: "2026-12-01" });
  await s.post("Write post");
  const d = await s.postIn(s.ids.PROG, "Fix navbar", { priority: "high" });
  await s.link(a, [study]);
  await s.link(b, [study]);
  await s.link(d, [site]);
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  try {
    await openTasks(page, 1280);
    await openFilters(page);
    await pick(tagSelect(page), "Study");
    await pick(prioritySelect(page), "High");
    await overdueBox(page).check();
    await searchBox(page).fill("domain");
    await expect(titles(page, TODO_COLUMN)).toHaveText(["Renew domain"]);
    await expect(titles(page, "In progress")).toHaveCount(0);
    await expect(countOf(page)).toHaveText("1 of 4 tasks");
    await clearButton(page).click();
    await expect(titles(page, TODO_COLUMN)).toHaveText(["Renew domain", "Old invoice", "Write post"]);
    await expect(titles(page, "In progress")).toHaveText(["Fix navbar"]);
    await expect(tagSelect(page)).toHaveValue("");
    await expect(prioritySelect(page)).toHaveValue("");
    await expect(overdueBox(page)).not.toBeChecked();
    await expect(searchBox(page)).toHaveValue("");
    await expect(countOf(page)).toHaveText("");
    await expect(clearButton(page)).toHaveCount(0);
    await expect(filterButton(page)).toBeFocused();
    const stored = (await send(request, s.owner, "GET", API)).json as { tasks: Task[] };
    expect(stored.tasks.filter((t) => t.columnId === s.ids.TODO).map((t) => t.title)).toEqual(["Renew domain", "Old invoice", "Write post"]);
    expect(stored.tasks.filter((t) => t.columnId === s.ids.PROG).map((t) => t.title)).toEqual(["Fix navbar"]);

    await pick(tagSelect(page), "Study");
    await filterButton(page).click();
    await reopen(page);
    await expect(titles(page, TODO_COLUMN)).toHaveText(["Renew domain", "Old invoice", "Write post"]);
    await expect(titles(page, "In progress")).toHaveText(["Fix navbar"]);
    await expect(filterButton(page)).toHaveAttribute("aria-expanded", "false");
    await expect(countOf(page)).toHaveText("");
    await expect(clearButton(page)).toHaveCount(0);
    await openFilters(page);
    await expect(tagSelect(page)).toHaveValue("");
  } finally {
    await context.close();
  }
});

test("E2E-08: the filters fit at 375 px in both themes with readable text and 44 px controls", async ({ browser, request }) => {
  for (const theme of ["light", "dark"] as const) {
    const s = await setup(request, CLOCK_9_DEC);
    const study = await s.tag("Study", 1);
    const long = await s.tag("T".repeat(30), 2);
    const a = await s.post("Read chapter");
    const bigTitle = "W".repeat(100);
    const b = await s.post(bigTitle);
    await s.post("Fix navbar");
    await s.link(a, [study]);
    await s.link(b, [study, long]);
    const { context, page } = await newOwnerContext(browser, 375, { light: true });
    try {
      await openTasks(page, 375);
      await toTheme(page, theme);
      await openFilters(page);
      const widths: number[] = [await pageWidth(page)];
      const edges: number[] = [];
      const xs: number[] = [];
      for (const loc of [filterButton(page), choicesOf(page), tagSelect(page), prioritySelect(page), overdueBox(page), searchBox(page)]) {
        const box = await loc.boundingBox();
        expect(box, theme).not.toBeNull();
        xs.push(box!.x);
        edges.push(await rightEdge(loc));
      }
      for (const loc of [filterButton(page), tagSelect(page), prioritySelect(page), searchBox(page)]) {
        const box = await loc.boundingBox();
        expect(box!.height, theme).toBeGreaterThanOrEqual(44);
      }

      await pick(tagSelect(page), "Study");
      await expect(countOf(page)).toHaveText("2 of 3 tasks");
      edges.push(await rightEdge(countOf(page)), await rightEdge(clearButton(page)));
      edges.push(await rightEdge(cardButtons(page, TODO_COLUMN).filter({ hasText: bigTitle })));
      expect(await contrastOf(countOf(page)), theme).toBeGreaterThanOrEqual(4.5);
      expect(await contrastOf(choicesOf(page).getByText("Tag", { exact: true })), theme).toBeGreaterThanOrEqual(4.5);
      expect(await contrastOf(clearButton(page)), theme).toBeGreaterThanOrEqual(4.5);
      widths.push(await pageWidth(page));

      await pick(tagSelect(page), "T".repeat(30));
      await expect(countOf(page)).toHaveText("1 of 3 tasks");
      edges.push(await rightEdge(tagSelect(page)));
      widths.push(await pageWidth(page));

      await searchBox(page).fill("x".repeat(300));
      edges.push(await rightEdge(searchBox(page)), await rightEdge(countOf(page)));
      widths.push(await pageWidth(page));

      for (const w of widths) expect(w, theme).toBeLessThanOrEqual(375);
      for (const x of xs) expect(x, theme).toBeGreaterThanOrEqual(0);
      for (const e of edges) expect(e, theme).toBeLessThanOrEqual(375);
    } finally {
      await context.close();
    }
  }
});

test("E2E-09: the filters work inside a sprint view and the sprint note does not change", async ({ browser, request }) => {
  const s = await setup(request, CLOCK_9_DEC);
  const study = await s.tag("Study", 1);
  const sprint = await postSprint(request, s.owner, "Sprint 12", "2026-12-07", "2026-12-11");
  const a = await s.post("Read chapter", { sprintId: sprint.id });
  await s.post("Draft notes", { sprintId: sprint.id });
  const c = await s.post("Study plan");
  await s.link(a, [study]);
  await s.link(c, [study]);
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  try {
    await openTasks(page, 1280);
    await openFilters(page);
    await pick(tagSelect(page), "Study");
    await expect(countOf(page)).toHaveText("2 of 3 tasks");
    await expect(titles(page, TODO_COLUMN)).toHaveText(["Read chapter", "Study plan"]);
    await closeFilters(page);
    await pick(viewSelect(page), "Sprint 12");
    await expect(titles(page, TODO_COLUMN)).toHaveText(["Read chapter"]);
    await expect(countOf(page)).toHaveText("1 of 2 tasks");
    await openFilters(page);
    await pick(prioritySelect(page), "Urgent");
    await expect(titles(page, TODO_COLUMN)).toHaveCount(0);
    await expect(countOf(page)).toContainText("0 of 2 tasks");
    await expect(screenOf(page).getByText("Showing Sprint 12", { exact: true })).toHaveCount(1);
    await expect(screenOf(page).getByText("No tasks in this sprint.", { exact: true })).toHaveCount(0);
    await closeFilters(page);
    await pick(viewSelect(page), "All tasks");
    await expect(countOf(page)).toContainText("0 of 3 tasks");
    await openFilters(page);
    await pick(prioritySelect(page), "All priorities");
    await expect(countOf(page)).toHaveText("2 of 3 tasks");
    await expect(titles(page, TODO_COLUMN)).toHaveText(["Read chapter", "Study plan"]);
  } finally {
    await context.close();
  }
});

test("E2E-10: deleting the chosen tag drops that filter and keeps the others", async ({ browser, request }) => {
  const s = await setup(request, CLOCK_9_DEC);
  const study = await s.tag("Study", 1);
  const site = await s.tag("Site", 2);
  const a = await s.post("Renew domain", { priority: "high" });
  const b = await s.post("Old invoice", { priority: "low" });
  const c = await s.post("Fix navbar", { priority: "high" });
  await s.link(a, [study]);
  await s.link(b, [study]);
  await s.link(c, [site]);
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  try {
    await openTasks(page, 1280);
    await openFilters(page);
    await pick(tagSelect(page), "Study");
    await pick(prioritySelect(page), "High");
    await expect(titles(page, TODO_COLUMN)).toHaveText(["Renew domain"]);
    await expect(countOf(page)).toHaveText("1 of 3 tasks");
    await closeFilters(page);
    await btn(screenOf(page), "Manage tags").click();
    await btn(manageOf(page), "Delete tag Study").click();
    await btn(manageOf(page).getByRole("group", { name: "Confirm tag delete", exact: true }), "Confirm delete tag").click();
    await openFilters(page);
    await expect(tagSelect(page)).toHaveValue("");
    await expect(tagSelect(page).getByRole("option")).toHaveText(["All tags", "Site"]);
    await expect(prioritySelect(page)).toHaveValue("High");
    await expect(titles(page, TODO_COLUMN)).toHaveText(["Renew domain", "Fix navbar"]);
    await expect(countOf(page)).toHaveText("2 of 3 tasks");
    await expect(clearButton(page)).toHaveCount(1);
  } finally {
    await context.close();
  }
});

test("E2E-11: a move on a filtered board keeps the hidden tasks in their column and order", async ({ browser, request }) => {
  const s = await setup(request, CLOCK_9_DEC);
  const study = await s.tag("Study", 1);
  const site = await s.tag("Site", 2);
  const alpha = await s.post("Alpha");
  const beta = await s.post("Beta");
  const gamma = await s.post("Gamma");
  const pending = await s.postIn(s.ids.PROG, "Pending");
  await s.link(alpha, [study]);
  await s.link(beta, [site]);
  await s.link(gamma, [study]);
  await s.link(pending, [site]);
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  try {
    await openTasks(page, 1280);
    await openFilters(page);
    await pick(tagSelect(page), "Study");
    await closeFilters(page);
    await openCard(page, "Gamma");
    await btn(moveGroupOf(page, TODO_COLUMN), "Move up").click();
    await expect(statusOf(page, "Task moved")).toBeVisible();
    await expect(titles(page, TODO_COLUMN)).toHaveText(["Gamma", "Alpha"]);
    await moveVia(page, TODO_COLUMN, "Alpha", "In progress");
    await expect(titles(page, TODO_COLUMN)).toHaveText(["Gamma"]);
    await expect(titles(page, "In progress")).toHaveText(["Alpha"]);
    await expect(countOf(page)).toHaveText("2 of 4 tasks");
    const reply = await send(request, s.owner, "GET", API);
    expect(reply.status).toBe(200);
    const tasks = (reply.json as { tasks: Task[] }).tasks;
    expect(tasks.filter((t) => t.columnId === s.ids.TODO).map((t) => t.title)).toEqual(["Gamma", "Beta"]);
    expect(tasks.filter((t) => t.columnId === s.ids.PROG).map((t) => t.title)).toEqual(["Pending", "Alpha"]);
    await openFilters(page);
    await clearButton(page).click();
    await expect(titles(page, TODO_COLUMN)).toHaveText(["Gamma", "Beta"]);
    await expect(titles(page, "In progress")).toHaveText(["Pending", "Alpha"]);
  } finally {
    await context.close();
  }
});

test("E2E-12: a filter change closes an opened task and a saved change that stops matching hides the card", async ({ browser, request }) => {
  const s = await setup(request, CLOCK_9_DEC);
  await s.post("Renew domain", { priority: "high" });
  await s.post("Old invoice", { priority: "low" });
  await s.post("Write post", { priority: "high" });
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  try {
    await openTasks(page, 1280);
    await openCard(page, "Write post");
    await expect(detailsOf(page, TODO_COLUMN)).toBeVisible();
    await openFilters(page);
    await pick(prioritySelect(page), "High");
    await expect(detailsOf(page, TODO_COLUMN)).toHaveCount(0);
    await expect(cardButtons(page, TODO_COLUMN).filter({ hasText: "Write post" })).toHaveAttribute("aria-expanded", "false");
    await closeFilters(page);
    await openCard(page, "Renew domain");
    await btn(detailsOf(page, TODO_COLUMN), "Edit task").click();
    const form = formOf(page, "Change task");
    await priorityOf(form).selectOption({ label: "Low" });
    await btn(form, "Save").click();
    await expect(formOf(page, "Change task")).toHaveCount(0);
    await expect(statusOf(page, "Task saved")).toBeVisible();
    await expect(titles(page, TODO_COLUMN)).toHaveText(["Write post"]);
    await expect(countOf(page)).toHaveText("1 of 3 tasks");
    const stored = (await send(request, s.owner, "GET", API)).json as { tasks: Task[] };
    expect(stored.tasks.find((t) => t.title === "Renew domain")?.priority).toBe("low");
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
});

test("E2E-13: the filters work by keyboard and Escape returns the focus to Filters", async ({ browser, request }) => {
  const s = await setup(request, CLOCK_9_DEC);
  await s.post("Read chapter");
  await s.post("Fix navbar");
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  try {
    await openTasks(page, 1280);
    await filterButton(page).focus();
    await page.keyboard.press("Enter");
    await expect(filterButton(page)).toHaveAttribute("aria-expanded", "true");
    await expect(choicesOf(page)).toBeVisible();
    for (const next of [tagSelect(page), prioritySelect(page), overdueBox(page), searchBox(page)]) {
      await page.keyboard.press("Tab");
      await expect(next).toBeFocused();
    }
    await overdueBox(page).focus();
    await page.keyboard.press("Space");
    await expect(overdueBox(page)).toBeChecked();
    await expect(countOf(page)).toContainText("0 of 2 tasks");
    await page.keyboard.press("Space");
    await expect(overdueBox(page)).not.toBeChecked();
    await expect(countOf(page)).toHaveText("");
    await searchBox(page).focus();
    await page.keyboard.type("chapter");
    await expect(countOf(page)).toHaveText("1 of 2 tasks");
    await page.keyboard.press("Escape");
    await expect(choicesOf(page)).toHaveCount(0);
    await expect(filterButton(page)).toHaveAttribute("aria-expanded", "false");
    await expect(filterButton(page)).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(clearButton(page)).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(countOf(page)).toHaveText("");
    await expect(titles(page, TODO_COLUMN)).toHaveText(["Read chapter", "Fix navbar"]);
    await expect(filterButton(page)).toBeFocused();
  } finally {
    await context.close();
  }
});

test("E2E-14: the filter group sits on the Add column row and the columns never move", async ({ browser, request }) => {
  const s = await setup(request, CLOCK_9_DEC);
  const study = await s.tag("Study", 1);
  const sprint = await postSprint(request, s.owner, "Sprint 12", "2026-12-07", "2026-12-11");
  const a = await s.post("Read chapter", { sprintId: sprint.id });
  await s.post("Fix navbar");
  await s.post("Plan trip");
  await s.link(a, [study]);
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  try {
    await openTasks(page, 1280);
    const top0 = await docTop(columnsList(page));
    const addY = (await btn(screenOf(page), "Add column").boundingBox())!.y;
    const filterY = (await filterButton(page).boundingBox())!.y;
    expect(Math.abs(filterY - addY)).toBeLessThanOrEqual(1);

    await openFilters(page);
    expect(await docTop(columnsList(page))).toBe(top0);
    const buttonBox = (await filterButton(page).boundingBox())!;
    const panel = (await choicesOf(page).boundingBox())!;
    expect(panel.y).toBeGreaterThanOrEqual(buttonBox.y + buttonBox.height);
    expect(panel.x).toBeGreaterThanOrEqual(0);
    expect(panel.x + panel.width).toBeLessThanOrEqual(1280);
    expect(panel.y + panel.height).toBeLessThanOrEqual(800);

    await pick(tagSelect(page), "Study");
    expect(await docTop(columnsList(page))).toBe(top0);
    await searchBox(page).fill("zzz");
    await expect(filtersOf(page).getByText(NO_MATCH, { exact: true })).toHaveCount(1);
    expect(await docTop(columnsList(page))).toBe(top0);
    const group = (await filtersOf(page).boundingBox())!;
    expect(group.height).toBeLessThanOrEqual(60);
    expect(Math.abs(group.y - filterY)).toBeLessThanOrEqual(1);

    await closeFilters(page);
    expect(await docTop(columnsList(page))).toBe(top0);
    await clearButton(page).click();
    await expect(clearButton(page)).toHaveCount(0);
    expect(await docTop(columnsList(page))).toBe(top0);

    const sprintBefore = (await sprintGroup(page).boundingBox())!.y;
    await pick(viewSelect(page), "Sprint 12");
    await expect(titles(page, TODO_COLUMN)).toHaveText(["Read chapter"]);
    expect(await docTop(columnsList(page))).toBe(top0);
    expect((await sprintGroup(page).boundingBox())!.y).toBe(sprintBefore);
  } finally {
    await context.close();
  }
});

test("E2E-15: filtering sends no request, stores nothing and leaves every task as it was", async ({ browser, request }) => {
  const s = await setup(request, CLOCK_9_DEC);
  const study = await s.tag("Study", 1);
  const a = await s.post("Renew domain", { priority: "high", dueDate: "2026-12-08" });
  await s.post("Write post");
  await s.link(a, [study]);
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  try {
    await openTasks(page, 1280);
    const before = fileText();
    const listBefore = (await send(request, s.owner, "GET", API)).text;
    const tagsBefore = (await send(request, s.owner, "GET", TAGS)).text;
    const readStorage = (): Promise<string> =>
      page.evaluate(() => JSON.stringify([Object.entries(localStorage).sort(), Object.entries(sessionStorage).sort()]));
    const storageBefore = await readStorage();
    const url0 = page.url();
    const seen: string[] = [];
    page.on("request", (r) => {
      const p = new URL(r.url()).pathname;
      if (p.startsWith("/api/admin/")) seen.push(r.method() + " " + p);
    });
    await openFilters(page);
    await pick(tagSelect(page), "Study");
    await pick(prioritySelect(page), "High");
    await overdueBox(page).check();
    await searchBox(page).fill("renew");
    await expect(titles(page, TODO_COLUMN)).toHaveText(["Renew domain"]);
    await closeFilters(page);
    await openFilters(page);
    await clearButton(page).click();
    await expect(titles(page, TODO_COLUMN)).toHaveText(["Renew domain", "Write post"]);
    expect(seen).toEqual([]);
    expect(fileText()).toBe(before);
    expect((await send(request, s.owner, "GET", API)).text).toBe(listBefore);
    expect((await send(request, s.owner, "GET", TAGS)).text).toBe(tagsBefore);
    expect(await readStorage()).toBe(storageBefore);
    expect(page.url()).toBe(url0);
    const tasks = ((await send(request, s.owner, "GET", API)).json as { tasks: Array<Record<string, unknown>> }).tasks;
    for (const task of tasks) expect(Object.keys(task).sort()).toEqual(EIGHT_KEYS);
  } finally {
    await context.close();
  }
});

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

test("E2E-16: the filter code is reached only by the board, and nothing public, stored or published holds it", async ({ request }) => {
  const s = await setup(request, CLOCK_9_DEC);
  await s.post("Secret Filter Zeta", { dueDate: "2026-12-08" });
  // The Publish-status comparison is taken after the fixture task exists.
  const statusA = await send(request, s.owner, "GET", "/api/admin/publish/status/");
  expect(statusA.status).toBe(200);
  expect((await send(request, s.owner, "GET", API)).status).toBe(200);
  const statusB = await send(request, s.owner, "GET", "/api/admin/publish/status/");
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
    expect(body).not.toContain("Secret Filter Zeta");
    expect(body).not.toContain("Clear filters");
    expect(body).not.toContain("taskFilter");
  }

  expect(gitFiles(['@/lib/admin/taskFilter"', "--", "src"])).toEqual([
    "src/app/components/admin/TaskBoard.tsx",
    "src/app/components/admin/TaskFilters.tsx",
    "src/app/components/admin/useTaskBoard.ts",
  ]);
  expect(gitFiles(['./TaskFilters"', "--", "src"])).toEqual(["src/app/components/admin/TaskBoard.tsx"]);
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
  for (const needle of ["taskFilter", "TaskFilters", "filterTasks", "effectiveFilters", "Clear filters", "No tasks match these filters"]) {
    expect(gitFiles([needle, "--", ...publicPaths]), needle).toEqual([]);
  }

  const rules = readSource("src/lib/admin/taskFilter.ts");
  const panel = readSource("src/app/components/admin/TaskFilters.tsx");
  const board = readSource("src/app/components/admin/TaskBoard.tsx") + readSource("src/app/components/admin/useTaskBoard.ts");
  expect(rules.length).toBeGreaterThan(0);
  expect(panel.length).toBeGreaterThan(0);
  expect(board.length).toBeGreaterThan(0);
  const forbidden = [
    "new Date(", "Date.now", "Date.UTC", "Intl", "toLocale", "getTimezoneOffset", "Asia/Singapore", "singaporeDay", "3600",
    "taskDue", "fetch(", "localStorage", "sessionStorage", "document.cookie", "console.", "process.env", "rgb(", "hsl(",
    "oklch(", "lab(", "lch(", "dark:",
  ];
  for (const [name, text] of [["taskFilter.ts", rules], ["TaskFilters.tsx", panel]] as const) {
    for (const bad of forbidden) expect(text, name + " " + bad).not.toContain(bad);
    expect(text, name).not.toMatch(/#[0-9a-fA-F]{3,8}/);
  }
  const froms = [...rules.matchAll(/from "([^"]+)"/g)].map((m) => m[1]).sort();
  expect(froms).toEqual(["@/lib/admin/taskTags", "@/lib/admin/tasks"]);
  expect(panel).toContain("@/lib/admin/taskFilter");
  expect(panel).toContain('role="status"');
  for (const need of ["filterTasks(", "effectiveFilters(", "./TaskFilters", "translateMove(tasks, shownTasks"]) {
    expect(board, need).toContain(need);
  }
  for (const bad of ["localStorage", "sessionStorage", "singaporeDay"]) expect(board, bad).not.toContain(bad);

  const hours = gitLines(["8 * 3600", "--", "src"]);
  expect(hours).toHaveLength(1);
  expect(hours[0].startsWith("src/lib/admin/singaporeDay.ts:")).toBe(true);
  expect(gitFiles(['from "postgres"', "--", "src"])).toEqual(["src/lib/server/database.ts"]);

  const migrations = fs.readdirSync(path.join(REPO, "supabase/migrations"));
  expect(migrations.length).toBeGreaterThan(0);
  expect(migrations.filter((n) => n.includes("filter"))).toEqual([]);
  const routeEntries = fs.readdirSync(path.join(REPO, "src/app/api/admin/tasks"));
  expect(routeEntries).toContain("route.ts");
  expect(routeEntries.filter((n) => n.includes("filter"))).toEqual([]);
  expect(gitFiles(["task_filter", "--", "supabase"])).toEqual([]);
  expect(gitFiles(["taskFilter", "--", "supabase"])).toEqual([]);
});

test("E2E-17: the docs gain one sentence and two lines, and nothing else changes", () => {
  const claude = readSource("CLAUDE.md").split("\n");
  const reference = readSource("Reference.md").split("\n");
  expect(claude.length).toBeGreaterThan(10);
  expect(reference.length).toBeGreaterThan(10);
  const holding = (lines: string[], ...needles: string[]): string[] => lines.filter((l) => needles.every((n) => l.includes(n)));

  const filterLines = holding(claude, "The task filters");
  expect(filterLines).toHaveLength(1);
  const line = filterLines[0];
  for (const needle of ["Filters", "Clear filters", "src/lib/admin/taskFilter.ts", "src/lib/admin/taskDue.ts", "store nothing", "lost on a reload"]) {
    expect(line, needle).toContain(needle);
  }
  expect(line.indexOf("The task due labels")).toBeGreaterThanOrEqual(0);
  expect(line.indexOf("The task filters")).toBeGreaterThan(line.indexOf("The task due labels"));

  const routes: Array<[string, string]> = [
    ["`/api/admin/tasks/`", "src/app/api/admin/tasks/route.ts"],
    ["`/api/admin/tasks/done-column/`", "src/app/api/admin/tasks/done-column/route.ts"],
    ["`/api/admin/tasks/repeats/`", "src/app/api/admin/tasks/repeats/route.ts"],
    ["`/api/admin/tasks/sprints/`", "src/app/api/admin/tasks/sprints/route.ts"],
    ["`/api/admin/tasks/links/`", "src/app/api/admin/tasks/links/route.ts"],
  ];
  for (const [url, file] of routes) expect(holding(claude, url, file), url).toHaveLength(1);
  expect(claude.filter((l) => l.startsWith("| `/api/") && l.includes("The task filters"))).toEqual([]);
  // The implementation-order row that names the story path is kept, not counted as docs.
  const storyRows = claude.filter((l) => l.includes("(docs/features/filter-the-board/story.md)"));
  expect(storyRows).toHaveLength(1);
  expect(storyRows[0].startsWith("| 77 |")).toBe(true);

  const filterRefs = reference.filter((l) => l.startsWith("Task filters: "));
  expect(filterRefs).toHaveLength(1);
  for (const needle of ["TaskFilters", "TaskBoard", "taskFilter", "filterTasks", "effectiveFilters", "dueState", "translateMove", "Filters"]) {
    expect(filterRefs[0], needle).toContain(needle);
  }
  const dueAt = reference.findIndex((l) => l.startsWith("Task due labels: "));
  expect(dueAt).toBeGreaterThanOrEqual(0);
  expect(reference.indexOf(filterRefs[0])).toBeGreaterThan(dueAt);

  const treeLines = holding(reference, "TaskFilters (src/app/components/admin/TaskFilters.tsx): ");
  expect(treeLines).toHaveLength(1);
  const linksTreeAt = reference.findIndex((l) => l.includes("TaskLinks (src/app/components/admin/TaskLinks.tsx): "));
  expect(linksTreeAt).toBeGreaterThanOrEqual(0);
  expect(reference.indexOf(treeLines[0])).toBeGreaterThan(linksTreeAt);

  const refText = reference.join("\n");
  for (const keep of ["Task due labels: ", "Task links: ", "Task sprints: ", "Sprint burndown: ", "Task repeats: ", "TaskLinks (src/app/components/admin/TaskLinks.tsx): ", "TaskDetails", "TaskBoard", "BoardDnd"]) {
    expect(refText, keep).toContain(keep);
  }
});
