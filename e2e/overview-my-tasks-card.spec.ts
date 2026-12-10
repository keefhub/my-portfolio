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
const statusOf = (page: Page, text: string): Locator => screenOf(page).getByText(text, { exact: true });
const TODO_COLUMN = "To do";
const columnsList = (page: Page): Locator => screenOf(page).getByRole("list", { name: "Columns" });
const itemOf = (page: Page, name: string): Locator =>
  columnsList(page).getByRole("listitem").filter({ has: page.getByRole("heading", { level: 3, name, exact: true }) });
const tasksIn = (page: Page, column: string): Locator => itemOf(page, column).getByRole("list", { name: `Tasks in ${column}` });
const cardButtons = (page: Page, column: string): Locator => tasksIn(page, column).getByRole("button");
const detailsOf = (page: Page, column: string): Locator => itemOf(page, column).getByRole("group", { name: "Task details" });
const openCard = (page: Page, title: string, column: string = TODO_COLUMN): Promise<void> =>
  cardButtons(page, column).filter({ hasText: title }).click();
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
  // Decide from the toggle itself, which says what its click does. The data-theme attribute is not set for the light theme
  // until the page has hydrated, and a click that lands before hydration is lost, so wait until the toggle is live.
  const toggle = page.getByRole("button", { name: /^Switch to (light|dark) mode$/ });
  await expect(toggle).toBeVisible();
  await expect.poll(() => toggle.evaluate((el) => Object.keys(el).some((k) => k.startsWith("__reactProps$")))).toBe(true);
  if ((await toggle.getAttribute("aria-label")) === `Switch to ${theme} mode`) await toggle.click();
  await expect(html).toHaveAttribute("data-theme", theme);
  await expect(page.getByRole("button", { name: `Switch to ${theme === "dark" ? "light" : "dark"} mode`, exact: true })).toBeVisible();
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

const OTHER = (): Claims => ({ sub: "other-1", email: "mallory@example.test", name: "Mallory Intruder", emailVerified: true });
const otherCookie = (): Promise<string> => cookieOf(OTHER());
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
const CLOCK_29_DEC = "2026-12-29T02:00:00.000Z"; // 10:00 on 29 Dec in Singapore

// The failure switches: tasksUnreachable fails the task routes only; unreachable fails every database read.
function dbSetFlag(key: string): void {
  const content = readDbFile();
  content[key] = true;
  writeDbFile(content);
}
const dbBreak = (): void => dbSetFlag("unreachable");
const dbFix = (): void => dbUnsetFlag("unreachable");
const dbMark = (): void => dbSetFlag("tasksUnreachable");
const dbUnmark = (): void => dbUnsetFlag("tasksUnreachable");
const moveTo = (request: APIRequestContext, owner: string, id: string, columnId: string): Promise<Reply> =>
  send(request, owner, "POST", MOVE, { id, columnId, index: null });

const TIME = "/api/admin/tasks/time/";
const PROJECTS = "/api/admin/projects/";
type Label = "Overdue" | "Due this week" | "In progress";
const overviewHeading = (page: Page): Locator => page.getByRole("heading", { level: 2, name: "Overview", exact: true });
const myCard = (page: Page): Locator => page.getByRole("group", { name: "My tasks", exact: true });
const myHeadings = (page: Page): Locator => myCard(page).getByRole("heading", { level: 4 });
const myList = (page: Page, label: Label): Locator => myCard(page).getByRole("list", { name: `${label} task titles`, exact: true });
const myTitles = (page: Page, label: Label): Locator => myList(page, label).getByRole("listitem");
const myOpen = (page: Page): Locator => btn(myCard(page), "Open Tasks");
const moreOf = (page: Page, text: string): Locator => myCard(page).getByText(text, { exact: true });
const sectionCards = (page: Page): Locator => page.getByRole("list", { name: "Section overview", exact: true }).getByRole("listitem");
const NOTHING = "Nothing needs you right now";
const FAILED = "Your tasks could not be loaded.";
const LOADING = "Loading your tasks";
async function openOverview(page: Page): Promise<void> {
  await page.goto(PANEL);
  await expect(overviewHeading(page)).toBeVisible();
  await expect(myCard(page)).toBeVisible();
}
async function failGet(page: Page, pattern: string): Promise<void> {
  await page.route(pattern, (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ status: 503, contentType: "application/json", body: '{"error":"unavailable"}' })
      : route.continue(),
  );
}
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
  };
}

test("E2E-01: the card shows the three groups with counts and titles and Open Tasks opens the board", async ({ browser, request }) => {
  const s = await setup(request, CLOCK_9_DEC);
  await s.post("Renew domain", { dueDate: "2026-12-08" });
  await s.post("Book dentist", { dueDate: "2026-12-10" });
  await s.post("Pay rent", { dueDate: "2026-12-12" });
  await s.post("Plan holiday");
  await s.postIn(s.ids.PROG, "Write notes");
  await s.postIn(s.ids.PROG, "Fix navbar");
  await s.postIn(s.ids.PROG, "Plan trip");
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  try {
    await openOverview(page);
    await expect(myCard(page)).toBeVisible();
    await expect(myCard(page).getByRole("heading", { level: 3, name: "My tasks", exact: true })).toBeVisible();
    await expect(myHeadings(page)).toHaveText(["Overdue 1", "Due this week 2", "In progress 3"]);
    await expect(myTitles(page, "Overdue")).toHaveText(["Renew domain"]);
    await expect(myTitles(page, "Due this week")).toHaveText(["Book dentist", "Pay rent"]);
    await expect(myTitles(page, "In progress")).toHaveText(["Write notes", "Fix navbar", "Plan trip"]);
    await expect(myCard(page).getByText(/^and \d+ more$/)).toHaveCount(0);
    await expect(myCard(page).getByText("Plan holiday")).toHaveCount(0);

    await myOpen(page).click();
    await expect(screenOf(page)).toBeVisible();
    await expect(screenOf(page).getByRole("heading", { level: 2, name: "Tasks", exact: true })).toBeVisible();
    await expect(btn(adminMenu(page), "Tasks")).toHaveAttribute("aria-current", "page");
    await expect(myCard(page)).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("E2E-02: a due day is a Singapore day, not the UTC day", async ({ browser, request }) => {
  const s = await setup(request, CLOCK_9_DEC_EARLY);
  await s.post("Pay hosting", { dueDate: "2026-12-08" });
  await s.post("Call bank", { dueDate: "2026-12-09" });
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  try {
    await openOverview(page);
    await expect(myHeadings(page)).toHaveText(["Overdue 1", "Due this week 1", "In progress 0"]);
    await expect(myTitles(page, "Overdue")).toHaveText(["Pay hosting"]);
    await expect(myTitles(page, "Due this week")).toHaveText(["Call bank"]);
    await expect(myList(page, "Overdue").getByText("Call bank")).toHaveCount(0);
    await expect(myList(page, "Due this week").getByText("Pay hosting")).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("E2E-03: due this week is today through the sixth day after, overdue and in progress follow their rules", async ({ browser, request }) => {
  const s = await setup(request, CLOCK_9_DEC);
  const review = await send(request, s.owner, "POST", COLUMNS, { name: "Review" });
  expect(review.status).toBe(200);
  const reviewId = (review.json as { column: Column }).column.id;
  await s.post("Yesterday task", { dueDate: "2026-12-08" });
  await s.post("Due today task", { dueDate: "2026-12-09" });
  await s.post("Book flight", { dueDate: "2026-12-15" });
  await s.post("Plan trip", { dueDate: "2026-12-16" });
  await s.post("No date task");
  await s.post("Year end", { dueDate: "2027-01-04" });
  await s.post("New year", { dueDate: "2027-01-05" });
  await s.postIn(reviewId, "Review draft", { dueDate: "2026-12-07" });
  await s.postIn(s.ids.PROG, "Idle work");
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  try {
    await openOverview(page);
    await expect(myHeadings(page)).toHaveText(["Overdue 2", "Due this week 2", "In progress 2"]);
    await expect(myTitles(page, "Overdue")).toHaveText(["Yesterday task", "Review draft"]);
    await expect(myTitles(page, "Due this week")).toHaveText(["Due today task", "Book flight"]);
    await expect(myTitles(page, "In progress")).toHaveText(["Review draft", "Idle work"]);
    for (const title of ["Plan trip", "No date task", "Year end", "New year"]) {
      await expect(myCard(page).getByText(title)).toHaveCount(0);
    }

    dbSetClock(CLOCK_29_DEC);
    await openOverview(page);
    await expect(myHeadings(page)).toHaveText(["Overdue 5", "Due this week 1", "In progress 2"]);
    await expect(myTitles(page, "Due this week")).toHaveText(["Year end"]);
    await expect(myTitles(page, "Overdue")).toHaveText(["Yesterday task", "Due today task", "Book flight", "Plan trip", "Review draft"]);
    await expect(myCard(page).getByText("New year")).toHaveCount(0);
    await expect(myCard(page).getByText(/^and \d+ more$/)).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("E2E-04: finished tasks are in no group and a board of finished tasks shows zeros, not the empty line", async ({ browser, request }) => {
  const s = await setup(request, CLOCK_9_DEC);
  await s.postIn(s.ids.DONE, "Send invoice", { dueDate: "2026-12-08" });
  const ship = await s.postIn(s.ids.PROG, "Ship release", { dueDate: "2026-12-08" });
  const moved = await moveTo(request, s.owner, ship.id, s.ids.DONE);
  expect(moved.status).toBe(200);
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  try {
    await openOverview(page);
    await expect(myHeadings(page)).toHaveText(["Overdue 0", "Due this week 0", "In progress 0"]);
    await expect(myCard(page).getByRole("list")).toHaveCount(0);
    await expect(myCard(page).getByText("Send invoice")).toHaveCount(0);
    await expect(myCard(page).getByText("Ship release")).toHaveCount(0);
    await expect(moreOf(page, NOTHING)).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("E2E-05: an empty board shows the empty line and the Overview writes nothing; Open Tasks sets the board up", async ({ browser }) => {
  dbReset();
  dbSetClock(CLOCK_9_DEC);
  const before = readDbFile();
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  try {
    const urls: string[] = [];
    page.on("request", (r) => urls.push(r.url()));
    await openOverview(page);
    await expect(moreOf(page, NOTHING)).toBeVisible();
    await expect(myHeadings(page)).toHaveCount(0);
    await expect(myCard(page).getByText("Overdue 0")).toHaveCount(0);
    await expect(myCard(page).getByText(LOADING)).toHaveCount(0);
    await expect(myOpen(page)).toBeVisible();
    expect(readDbFile()).toEqual(before);
    expect(urls.filter((u) => u.includes("/api/admin/tasks/columns/") || u.includes("/api/admin/tasks/done-column/"))).toEqual([]);

    await myOpen(page).click();
    await expect(screenOf(page)).toBeVisible();
    for (const column of ["To do", "In progress", "Done"]) await expect(itemOf(page, column)).toHaveCount(1);
    await expect(screenOf(page).getByText("No tasks here", { exact: true })).toHaveCount(3);
    await expect.poll(() => readDbFile().task_board_seeded).toBe(true);
    await expect.poll(() => readDbFile().task_done_decided).toBe(true);
  } finally {
    await context.close();
  }
});

test("E2E-06: a failed read shows the one error line and the other cards are not affected", async ({ browser, request }) => {
  const s = await setup(request, CLOCK_9_DEC);
  await s.post("Renew domain", { dueDate: "2026-12-08" });
  const project = await send(request, s.owner, "POST", PROJECTS, {
    position: 0,
    content: { title: "Portfolio", shortDesc: "", description: [], tech: [], github: "", demo: "" },
  });
  expect(project.status).toBe(200);
  dbMark();
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  try {
    await openOverview(page);
    await expect(myCard(page).getByRole("alert")).toHaveText(FAILED);
    await expect(moreOf(page, FAILED)).toHaveCount(1);
    await expect(myHeadings(page)).toHaveCount(0);
    await expect(myCard(page).getByText("Overdue 0")).toHaveCount(0);
    await expect(myCard(page).getByText("Overdue 1")).toHaveCount(0);
    await expect(moreOf(page, LOADING)).toHaveCount(0);
    await expect(moreOf(page, NOTHING)).toHaveCount(0);
    await expect(myOpen(page)).toBeVisible();
    const cards = sectionCards(page);
    await expect(cards.nth(2).getByRole("heading", { level: 3 })).toHaveText("Projects");
    await expect(cards.nth(2)).toContainText("Entries: 1");
    await expect(page.getByRole("alert").filter({ hasText: "The counts could not be loaded." })).toHaveCount(0);

    dbUnmark();
    await openOverview(page);
    await expect(myHeadings(page)).toHaveText(["Overdue 1", "Due this week 0", "In progress 0"]);
    await expect(moreOf(page, FAILED)).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("E2E-07: each of the three reads failing alone shows the error line and nothing else of the body", async ({ browser, request }) => {
  await setup(request, CLOCK_9_DEC).then((s) => s.post("Renew domain", { dueDate: "2026-12-08" }));
  for (const pattern of ["**/api/admin/tasks/", "**/api/admin/tasks/columns/", "**/api/admin/tasks/time/"]) {
    const { context, page } = await newOwnerContext(browser, 1280, { light: true });
    try {
      await failGet(page, pattern);
      await openOverview(page);
      await expect(moreOf(page, FAILED), pattern).toHaveCount(1);
      await expect(myHeadings(page), pattern).toHaveCount(0);
      await expect(myCard(page).getByText(/^Overdue \d+$/), pattern).toHaveCount(0);
      await expect(moreOf(page, NOTHING), pattern).toHaveCount(0);
      await expect(myOpen(page), pattern).toBeVisible();
      await expect(sectionCards(page), pattern).toHaveCount(9);
    } finally {
      await context.close();
    }
  }
});

test("E2E-08: at 375 px in both themes long titles wrap, nothing scrolls sideways and the text is readable", async ({ browser, request }) => {
  const s = await setup(request, CLOCK_9_DEC);
  const bigTitle = "W".repeat(200);
  await s.post(bigTitle, { dueDate: "2026-12-01" });
  const rest: Array<[string, string]> = [
    ["Overdue two", "2026-12-02"],
    ["Overdue three", "2026-12-03"],
    ["Overdue four", "2026-12-04"],
    ["Overdue five", "2026-12-05"],
    ["Overdue six", "2026-12-06"],
    ["Overdue seven", "2026-12-07"],
    ["Overdue eight", "2026-12-08"],
  ];
  for (const [title, dueDate] of rest) await s.post(title, { dueDate });
  for (const theme of ["light", "dark"] as const) {
    const { context, page } = await newOwnerContext(browser, 375, { light: true });
    try {
      await openOverview(page);
      await toTheme(page, theme);
      await expect(myHeadings(page)).toHaveCount(3);
      await expect(myHeadings(page)).toHaveText(["Overdue 8", "Due this week 0", "In progress 0"]);
      await expect(myTitles(page, "Overdue")).toHaveText([bigTitle, "Overdue two", "Overdue three", "Overdue four", "Overdue five"]);
      await expect(myTitles(page, "Overdue")).toHaveCount(5);
      await expect(moreOf(page, "and 3 more")).toHaveCount(1);
      expect(await pageWidth(page), theme).toBeLessThanOrEqual(375);
      expect(await rightEdge(myCard(page)), theme).toBeLessThanOrEqual(375);
      const big = myTitles(page, "Overdue").first();
      const box = await big.boundingBox();
      expect(box, theme).not.toBeNull();
      expect(box!.x, theme).toBeGreaterThanOrEqual(0);
      expect(box!.height, theme).toBeGreaterThanOrEqual(60);
      expect(await rightEdge(big), theme).toBeLessThanOrEqual(375);
      expect(await rightEdge(moreOf(page, "and 3 more")), theme).toBeLessThanOrEqual(375);
      expect(await rightEdge(myOpen(page)), theme).toBeLessThanOrEqual(375);
      expect(await myCard(page).evaluate((el) => el.scrollWidth <= el.clientWidth), theme).toBe(true);
      const openBox = await myOpen(page).boundingBox();
      expect(openBox!.height, theme).toBeGreaterThanOrEqual(44);
      for (const target of [
        myCard(page).getByRole("heading", { level: 3 }),
        myHeadings(page).first(),
        myTitles(page, "Overdue").first(),
        moreOf(page, "and 3 more"),
        myOpen(page),
      ]) {
        expect(await contrastOf(target), theme).toBeGreaterThanOrEqual(4.5);
      }
    } finally {
      await context.close();
    }
  }
});

test("E2E-09: the card reads again each time the Overview is opened", async ({ browser, request }) => {
  const s = await setup(request, CLOCK_9_DEC);
  await s.post("Renew domain", { dueDate: "2026-12-08" });
  await s.post("Pay rent", { dueDate: "2026-12-05" });
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  try {
    await openOverview(page);
    await expect(myHeadings(page)).toHaveText(["Overdue 2", "Due this week 0", "In progress 0"]);
    await expect(myTitles(page, "Overdue")).toHaveText(["Renew domain", "Pay rent"]);

    await btn(adminMenu(page), "Tasks").click();
    await expect(screenOf(page)).toBeVisible();
    await moveVia(page, TODO_COLUMN, "Renew domain", "Done");
    await expect(statusOf(page, "Task moved")).toBeVisible();
    await closeOpenTask(page);
    await btn(adminMenu(page), "Overview").click();
    await expect(myHeadings(page)).toHaveText(["Overdue 1", "Due this week 0", "In progress 0"]);
    await expect(myTitles(page, "Overdue")).toHaveText(["Pay rent"]);

    await s.post("Late fee", { dueDate: "2026-12-01" });
    await btn(adminMenu(page), "Tasks").click();
    await expect(screenOf(page)).toBeVisible();
    await closeOpenTask(page);
    await btn(adminMenu(page), "Overview").click();
    await expect(myHeadings(page)).toHaveText(["Overdue 2", "Due this week 0", "In progress 0"]);
    await expect(myTitles(page, "Overdue")).toHaveText(["Pay rent", "Late fee"]);
  } finally {
    await context.close();
  }
});

test("E2E-10: the card sits between the greeting and the section list, outside it, and the nine cards are untouched", async ({ browser, request }) => {
  const s = await setup(request, CLOCK_9_DEC);
  await s.post("Renew domain", { dueDate: "2026-12-08" });
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  try {
    await openOverview(page);
    const cards = sectionCards(page);
    const list = page.getByRole("list", { name: "Section overview", exact: true });
    await expect(cards).toHaveCount(9);
    await expect(list.getByRole("heading", { level: 3 })).toHaveText([
      "Profile",
      "Experience",
      "Projects",
      "Certifications",
      "Tech stack",
      "Posts",
      "Images",
      "Knowledge base",
      "Tasks",
    ]);
    await expect(cards.last().getByRole("heading", { level: 3 })).toHaveText("Tasks");
    await expect(cards.last()).toContainText("Your to-dos on a board of columns.");
    await expect(cards.last()).not.toContainText("Entries:");
    await expect(list.getByRole("group", { name: "My tasks" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Open Tasks", exact: true })).toHaveCount(2);
    await expect(cards.last().getByRole("button", { name: "Open Tasks", exact: true })).toHaveCount(1);
    await expect(page.getByText("Welcome back. Pick a section to edit your site.")).toBeVisible();
    const heading = await overviewHeading(page).boundingBox();
    const card = await myCard(page).boundingBox();
    const listBox = await list.boundingBox();
    expect(heading).not.toBeNull();
    expect(card).not.toBeNull();
    expect(listBox).not.toBeNull();
    expect(heading!.y + heading!.height).toBeLessThanOrEqual(card!.y + 1);
    expect(card!.y + card!.height).toBeLessThanOrEqual(listBox!.y + 1);
    await btn(cards.last(), "Open Tasks").click();
    await expect(screenOf(page)).toBeVisible();
  } finally {
    await context.close();
  }
});

test("E2E-11: the card and its reads are owner-only", async ({ browser, request }) => {
  const s = await setup(request, CLOCK_9_DEC);
  await s.post("Renew domain", { dueDate: "2026-12-08" });
  const otherToken = await tokenOf(OTHER());
  for (const width of [1280, 375]) {
    for (const who of ["none", "other"] as const) {
      const base = baseUrlOf();
      const context = await browser.newContext({ baseURL: base, viewport: { width, height: 800 } });
      try {
        if (who === "other") await context.addCookies([{ name: SESSION_COOKIE, value: otherToken, url: base }]);
        const page = await context.newPage();
        const urls: string[] = [];
        page.on("request", (r) => urls.push(r.url()));
        await page.goto(PANEL);
        if (who === "none") await expect(page.getByText("Sign in with Google").first()).toBeVisible();
        else await expect(page.getByText("This account is not allowed to use the admin panel.").first()).toBeVisible();
        await expect(myCard(page)).toHaveCount(0);
        await expect(page.getByRole("button", { name: "Open Tasks" })).toHaveCount(0);
        const body = await page.locator("body").innerText();
        for (const word of ["My tasks", "Open Tasks", NOTHING, "Renew domain", "Overdue"]) expect(body).not.toContain(word);
        expect(urls.filter((u) => u.includes("/api/admin/"))).toEqual([]);
      } finally {
        await context.close();
      }
    }
  }
  const other = await otherCookie();
  const check = async (): Promise<void> => {
    for (const url of [API, COLUMNS, TIME]) {
      const none = await send(request, null, "GET", url);
      expect([none.status, none.json], url).toEqual([401, { error: "not-signed-in" }]);
      expect(none.text).not.toContain("Renew domain");
      expect(none.text).not.toContain('"now"');
      const intruder = await send(request, other, "GET", url);
      expect([intruder.status, intruder.json], url).toEqual([403, { error: "not-allowed" }]);
      expect(intruder.text).not.toContain("Renew domain");
      expect(intruder.text).not.toContain('"now"');
    }
  };
  await check();
  dbBreak();
  try {
    await check();
  } finally {
    dbFix();
  }
  for (const url of [API, COLUMNS, TIME]) {
    const reply = await send(request, s.owner, "GET", url);
    expect(reply.status, url).toBe(200);
  }
});

test("E2E-12: the exact-text constants of the two earlier specs carry the empty card", async () => {
  for (const file of ["e2e/owner-google-sign-in.spec.ts", "e2e/hosting-and-backend-migration-acceptance.spec.ts"]) {
    const match = /const T_OWNER =\s*"([^"]*)"/.exec(readSource(file));
    expect(match, file).not.toBeNull();
    const text = match![1];
    const words = " My tasks Nothing needs you right now Open Tasks";
    const joined = "Welcome back. Pick a section to edit your site." + words + " Profile Your name, photo, about text and links.";
    expect(text.split(joined).length - 1, file).toBe(1);
    expect(text.split("My tasks").length - 1, file).toBe(1);
    expect(text.startsWith("Admin Publish No changes waiting Not published since this update Overview Profile Experience 0 Projects 0 Certifications 0 Tech stack 0 Posts 0 Images 0 Knowledge base Tasks Sign out Overview Welcome back."), file).toBe(true);
    expect(text.endsWith("Tasks Your to-dos on a board of columns. Open Tasks"), file).toBe(true);
    expect(text.replace(words, ""), file).toContain("Pick a section to edit your site. Profile Your name");
  }
});

test("E2E-13: no public page, feed, script or the Publish status carries the card", async ({ browser, request }) => {
  const s = await setup(request, CLOCK_9_DEC);
  await s.post("Secret Overview Zeta", { dueDate: "2026-12-08" });
  const statusA = await send(request, s.owner, "GET", "/api/admin/publish/status/");
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  try {
    await openOverview(page);
    await expect(myCard(page).getByText(LOADING)).toHaveCount(0);
  } finally {
    await context.close();
  }
  const statusB = await send(request, s.owner, "GET", "/api/admin/publish/status/");
  expect(statusA.text).toBe(statusB.text);
  const bodies: string[] = [];
  const htmls: string[] = [];
  for (const url of ["/", "/blog/", "/rss.xml", "/sitemap.xml", "/robots.txt"]) {
    const reply = await send(request, null, "GET", url);
    expect(reply.status, url).toBe(200);
    bodies.push(reply.text);
    if (url === "/" || url === "/blog/") htmls.push(reply.text);
  }
  const scripts = new Set<string>();
  for (const html of htmls) for (const m of html.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)) scripts.add(m[1]);
  for (const src of scripts) {
    const reply = await send(request, null, "GET", src);
    expect(reply.status, src).toBe(200);
    bodies.push(reply.text);
  }
  for (const needle of ["Secret Overview Zeta", "My tasks", NOTHING, "Your tasks could not be loaded", "loadMyTasks", "taskOverview"]) {
    for (const body of bodies) expect(body.includes(needle), needle).toBe(false);
  }
  const paths = ["src/app/page.tsx", "src/app/blog", "src/app/rss.xml", "src/app/sitemap.ts", "src/app/robots.ts", "src/lib/site.ts", "src/lib/server", "src/app/api", "supabase"];
  for (const needle of ["My tasks", NOTHING, "Your tasks could not be loaded", "taskOverview", "MyTasksCard", "loadMyTasks", "summariseMyTasks"]) {
    expect(gitFiles([needle, "--", ...paths]), needle).toEqual([]);
  }
});

test("E2E-14: the card adds no importer, no clock, no request, no table and no route", async () => {
  const A = "src/app/components/admin/";
  const importers = (spec: string): string[] => gitFiles([spec, "--", "src"]);
  expect(importers('@/lib/admin/taskOverview"')).toEqual([A + "MyTasksCard.tsx", A + "Overview.tsx", "src/lib/admin/loadMyTasks.ts"]);
  expect(importers('./MyTasksCard"')).toEqual([A + "Overview.tsx"]);
  expect(importers('./TaskBoard"')).toEqual([A + "AdminPanel.tsx"]);
  expect(importers('@/lib/admin/taskDue"')).toEqual([A + "BoardColumn.tsx", A + "BoardDnd.tsx", A + "useTaskBoard.ts", "src/lib/admin/dailyReminder.ts", "src/lib/admin/loadMyTasks.ts"]);
  expect(importers('@/lib/admin/taskBurndown"')).toEqual([A + "BurndownChart.tsx", A + "BurndownPanel.tsx", A + "useBoardSprints.ts", A + "useTaskBoard.ts", "src/lib/admin/loadMyTasks.ts"]);
  const stores = "src/lib/admin/taskStores.ts";
  const clientImporters: Record<string, string[]> = {
    taskTimeClient: [A + "useTaskDetailData.ts", stores],
    taskDoneColumnClient: [stores],
    tasksClient: [A + "useTaskBoard.ts", stores],
    taskColumnsClient: [A + "useTaskBoard.ts", stores],
  };
  for (const [mod, files] of Object.entries(clientImporters)) {
    expect(importers(`@/lib/admin/${mod}"`), mod).toEqual(files);
  }
  const rulesFile = readSource("src/lib/admin/taskOverview.ts");
  const cardFile = readSource(A + "MyTasksCard.tsx");
  const loader = readSource("src/lib/admin/loadMyTasks.ts");
  const board = [loader, ...["useTaskBoard.ts", "useBoardSprints.ts"].map((f) => readSource(A + f))].join("\n");
  const forbidden = [
    "new Date(", "Date.now", "Date.UTC", "Intl", "toLocale", "getTimezoneOffset", "Asia/Singapore", "singaporeDay", "3600", "taskDue",
    "fetch(", "localStorage", "sessionStorage", "document.cookie", "console.", "process.env", "setTimeout", "setInterval",
    "rgb(", "hsl(", "oklch(", "lab(", "lch(", "dark:",
  ];
  for (const [name, text] of [["taskOverview.ts", rulesFile], ["MyTasksCard.tsx", cardFile]] as const) {
    for (const bad of forbidden) expect(text.includes(bad), `${name} holds ${bad}`).toBe(false);
    expect(/#[0-9a-fA-F]{3,8}/.test(text), `${name} holds a hex colour`).toBe(false);
  }
  const targetsOf = (text: string): string[] => [...text.matchAll(/from "([^"]+)"/g)].map((m) => m[1]).sort();
  expect(targetsOf(rulesFile)).toEqual(["@/lib/admin/calendar", "@/lib/admin/taskColumns", "@/lib/admin/tasks"]);
  expect(rulesFile).toContain("shiftDay(");
  expect(targetsOf(cardFile)).toEqual(["./panel.module.css", "@/lib/admin/taskOverview", "react"]);
  expect(cardFile.split('from "@/lib/admin/taskOverview"').length - 1).toBe(1);
  for (const t of ['role="alert"', 'role="group"', "useEffect("]) expect(cardFile).toContain(t);
  expect(board).toContain("export async function loadMyTasks(");
  expect(board).toContain("summariseMyTasks(");
  expect(board).not.toContain("singaporeDay");
  expect(board.split("burndownToday(timeData.now)").length - 1).toBeGreaterThanOrEqual(3);
  expect(readSource(A + "AdminPanel.tsx")).toContain("loadMyTasks");
  const overview = readSource(A + "Overview.tsx");
  expect(overview).toContain("loadMyTasks");
  expect(overview).toContain("MyTasksCard");
  const sg = gitLines(["8 * 3600", "--", "src"]);
  expect(sg).toHaveLength(1);
  expect(sg[0].startsWith("src/lib/admin/singaporeDay.ts:")).toBe(true);
  expect(gitFiles(['from "postgres"', "--", "src"])).toEqual(["src/lib/server/database.ts"]);
  const migrations = fs.readdirSync(path.join(REPO, "supabase/migrations")).sort();
  expect(migrations).toContain("20261208110000_task_links.sql");
  expect(fs.readdirSync(path.join(REPO, "src/app/api/admin/tasks")).sort()).toEqual([
    "checklist", "columns", "done-column", "links", "move", "notes", "repeats", "route.ts", "sprints", "tags", "time",
  ]);
  expect(gitFiles(["taskOverview", "--", "supabase"])).toEqual([]);
});

test("E2E-15: CLAUDE.md and Reference.md describe the card and keep the earlier lines", async () => {
  const claude = readSource("CLAUDE.md").split("\n");
  const ref = readSource("Reference.md").split("\n");
  const mine = claude.filter((l) => l.includes("The My tasks card"));
  expect(mine).toHaveLength(1);
  for (const t of ["Overview", "Open Tasks", "src/lib/admin/taskOverview.ts", "src/lib/admin/taskDue.ts", "src/lib/admin/calendar.ts", "stores nothing", "no timer", "never zero"]) {
    expect(mine[0], t).toContain(t);
  }
  expect(mine[0].indexOf("The My tasks card")).toBeGreaterThan(mine[0].indexOf("The task filters"));
  for (const route of ["tasks", "tasks/done-column", "tasks/repeats", "tasks/sprints", "tasks/links"]) {
    const addr = "`/api/admin/" + route + "/`";
    const file = "src/app/api/admin/" + route + "/route.ts";
    expect(claude.filter((l) => l.includes(addr) && l.includes(file)), route).toHaveLength(1);
  }
  const sentence = mine[0].slice(mine[0].indexOf("The My tasks card"));
  expect(sentence.includes("/api/")).toBe(false);
  expect(claude.filter((l) => l.startsWith("| `/api/") && l.includes("The My tasks card"))).toHaveLength(0);
  const story = claude.filter((l) => l.includes("(docs/features/overview-my-tasks-card/story.md)"));
  expect(story).toHaveLength(1);
  expect(story[0].startsWith("| 78 |")).toBe(true);
  const card = ref.filter((l) => l.startsWith("My tasks card: "));
  expect(card).toHaveLength(1);
  for (const t of ["MyTasksCard", "Overview", "AdminPanel", "loadMyTasks", "TaskBoard", "taskOverview", "summariseMyTasks", "dueState", "burndownToday", "shiftDay"]) {
    expect(card[0], t).toContain(t);
  }
  expect(card[0].includes("/api/")).toBe(false);
  expect(ref.indexOf(card[0])).toBeGreaterThan(ref.findIndex((l) => l.startsWith("Task filters: ")));
  const tree = ref.filter((l) => l.includes("MyTasksCard (src/app/components/admin/MyTasksCard.tsx): "));
  expect(tree).toHaveLength(1);
  expect(ref.indexOf(tree[0])).toBeGreaterThan(ref.findIndex((l) => l.includes("Overview (src/app/components/admin/Overview.tsx)")));
  const refText = ref.join("\n");
  for (const t of ["Task filters: ", "Task due labels: ", "TaskFilters (src/app/components/admin/TaskFilters.tsx): ", "Overview (src/app/components/admin/Overview.tsx)", "TaskBoard", "BoardDnd"]) {
    expect(refText, t).toContain(t);
  }
});
