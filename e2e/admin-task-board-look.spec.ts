import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";
import { closeOpenTask } from "./taskModal";
import { toTheme } from "./support/theme";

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

const pageWidth = (page: Page): Promise<number> => page.evaluate(() => document.documentElement.scrollWidth);
const rightEdge = (locator: Locator): Promise<number> => locator.first().evaluate((el) => el.getBoundingClientRect().right);

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const formOf = (page: Page, label: "New task" | "Change task"): Locator =>
  label === "New task" ? page.getByRole("dialog", { name: "Add task", exact: true }) : screenOf(page).getByRole("form", { name: label });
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

async function resolved(page: Page, token: string): Promise<string> {
  return page.evaluate((t) => {
    const probe = document.createElement("span");
    probe.style.color = `var(${t})`;
    document.body.appendChild(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  }, token);
}
const top = (l: Locator): Promise<number> => l.first().evaluate((el) => el.getBoundingClientRect().top);

async function seedAndOpen(browser: Browser, request: APIRequestContext, title: string, due: string | null, extra: Record<string, unknown> = {}) {
  dbReset();
  const owner = await ownerCookie();
  const ids = await boardIds(request, owner);
  dbSetClock(CLOCK_9_DEC);
  await postTaskIn(request, owner, ids.TODO, title, { dueDate: due, ...extra });
  const session = await newOwnerContext(browser, 1280, { light: true });
  await openTasks(session.page, 1280);
  const card = cardOf(session.page, TODO_COLUMN, title);
  await expect(card).toHaveCount(1);
  return { ...session, card };
}

async function labelCheck(browser: Browser, request: APIRequestContext, title: string, due: string, text: string, tone: string, token: string): Promise<void> {
  const { context, page, card } = await seedAndOpen(browser, request, title, due);
  try {
    await expect(card.getByText(text, { exact: true })).toHaveCount(1);
    const holder = card.locator(`[data-tone="${tone}"]`).filter({ hasText: text });
    await expect(holder).toHaveCount(1);
    await expect(holder.locator("svg").first()).toBeVisible();
    expect(await holder.evaluate((el) => getComputedStyle(el).color)).toBe(await resolved(page, token));
    expect(await top(holder)).toBeLessThan(await top(card.getByRole("button", { name: title })));
    if (text === "Due today") await expect(card.getByText("Overdue", { exact: true })).toHaveCount(0);
  } finally {
    await context.close();
  }
}

test("E2E-01: lanes are tinted, heads sit on one line and Add task closes each lane", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await boardIds(request, owner);
  dbSetClock(CLOCK_9_DEC);
  await postTaskIn(request, owner, ids.TODO, "Write report");
  await postTaskIn(request, owner, ids.TODO, "Send invoice");
  await postTaskIn(request, owner, ids.PROG, "Review draft");
  await postTaskIn(request, owner, ids.DONE, "File taxes");
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  try {
    await openTasks(page, 1280);
    await expect(cardsIn(page, TODO_COLUMN)).toHaveCount(2);
    await expect(cardsIn(page, "In progress")).toHaveCount(1);
    await expect(cardsIn(page, "Done")).toHaveCount(1);
    const surface = await resolved(page, "--surface");
    const centre = (l: Locator): Promise<number> =>
      l.first().evaluate((el) => {
        const r = el.getBoundingClientRect();
        return r.top + r.height / 2;
      });
    for (const name of [TODO_COLUMN, "In progress", "Done"]) {
      const laneEl = itemOf(page, name);
      const heading = laneEl.getByRole("heading", { level: 3, name, exact: true });
      const points = laneEl.getByRole("group", { name: `Points in ${name}` });
      expect(Math.abs((await centre(heading)) - (await centre(points))), `${name} head on one line`).toBeLessThanOrEqual(6);
      const bg = await laneEl.evaluate((el) => getComputedStyle(el).backgroundColor);
      expect(bg, `${name} tint`).not.toBe(surface);
    }
    const lane = itemOf(page, TODO_COLUMN);
    const add = btn(lane, "Add task");
    const addBox = (await add.boundingBox())!;
    const laneBox = (await lane.boundingBox())!;
    const lastBox = (await cardsIn(page, TODO_COLUMN).last().boundingBox())!;
    expect(addBox.y).toBeGreaterThanOrEqual(lastBox.y + lastBox.height - 1);
    expect(addBox.width).toBeGreaterThanOrEqual(laneBox.width * 0.9);
    expect(await add.evaluate((el) => getComputedStyle(el).borderTopStyle)).toBe("dashed");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(columnsList(page).locator("form")).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("E2E-02: column actions read as quiet text actions", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await boardIds(request, owner);
  dbSetClock(CLOCK_9_DEC);
  await postTaskIn(request, owner, ids.TODO, "Write report");
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  try {
    await openTasks(page, 1280);
    const lane = itemOf(page, TODO_COLUMN);
    await expect(cardsIn(page, TODO_COLUMN)).toHaveCount(1);
    const firstCardTop = await top(cardsIn(page, TODO_COLUMN));
    for (const name of ["Rename", "Delete", "Mark as done column"]) {
      const b = btn(lane, name);
      await expect(b).toHaveCount(1);
      const look = await b.evaluate((el) => {
        const cs = getComputedStyle(el);
        return {
          bg: cs.backgroundColor,
          border: parseFloat(cs.borderTopWidth) + parseFloat(cs.borderBottomWidth) + parseFloat(cs.borderLeftWidth) + parseFloat(cs.borderRightWidth),
          h: el.getBoundingClientRect().height,
        };
      });
      expect(["rgba(0, 0, 0, 0)", "transparent"], `${name} background`).toContain(look.bg);
      expect(look.border, `${name} border`).toBe(0);
      expect(look.h, `${name} height`).toBeGreaterThanOrEqual(44);
      const bBox = (await b.boundingBox())!;
      expect(bBox.y + bBox.height, `${name} above the first card`).toBeLessThanOrEqual(firstCardTop + 1);
    }
    const addBox = (await btn(lane, "Add task").boundingBox())!;
    expect(addBox.y, "Add task is not in the action row").toBeGreaterThan(firstCardTop);
    await btn(lane, "Rename").click();
    await expect(page.getByRole("dialog", { name: "Rename column" })).toBeVisible();
  } finally {
    await context.close();
  }
});

test("E2E-03: overdue task card leads with a red Overdue label and an alert icon", async ({ browser, request }) => {
  await labelCheck(browser, request, "Renew passport", "2026-12-08", "Overdue", "danger", "--status-danger");
});

test("E2E-04: due-today task card leads with an orange Due today label", async ({ browser, request }) => {
  await labelCheck(browser, request, "Pay rent", "2026-12-09", "Due today", "warning", "--status-warning");
});

test("E2E-05: priority and due date show as chips on a plain card", async ({ browser, request }) => {
  const { context, card } = await seedAndOpen(browser, request, "Write report", "2027-01-15", { priority: "high" });
  try {
    const prio = card.getByText("High", { exact: true });
    const due = card.getByText("Due 15 Jan 2027", { exact: true });
    await expect(prio).toHaveCount(1);
    await expect(due).toHaveCount(1);
    const geo = async (l: Locator) =>
      l.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return { top: r.top, h: r.height, radius: parseFloat(getComputedStyle(el).borderTopLeftRadius), text: el.textContent ?? "" };
      });
    const p = await geo(prio);
    const d = await geo(due);
    expect(p.radius).toBeGreaterThanOrEqual(p.h / 2);
    expect(d.radius).toBeGreaterThanOrEqual(d.h / 2);
    expect(Math.abs(p.top - d.top)).toBeLessThanOrEqual(4);
    expect(p.text).not.toContain("Due");
    expect(d.text).not.toContain("High");
    await expect(card.getByText("Overdue", { exact: true })).toHaveCount(0);
    await expect(card.getByText("Due today", { exact: true })).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("E2E-06 [guard]: finished task never shows an Overdue or Due today label", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await boardIds(request, owner);
  dbSetClock(CLOCK_9_DEC);
  expect((await send(request, owner, "PUT", DONE_API, { columnId: ids.DONE })).status).toBe(200);
  await postTaskIn(request, owner, ids.DONE, "Send invoice", { dueDate: "2026-12-02" });
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  try {
    await openTasks(page, 1280);
    const card = cardOf(page, "Done", "Send invoice");
    await expect(card).toHaveCount(1);
    await expect(card.getByText("Overdue", { exact: true })).toHaveCount(0);
    await expect(card.getByText("Due today", { exact: true })).toHaveCount(0);
    await expect(itemOf(page, "Done").locator("[data-tone]")).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("E2E-07: board on a phone keeps every lane and action reachable without sideways page scroll", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await boardIds(request, owner);
  dbSetClock(CLOCK_9_DEC);
  const longTitle = "W".repeat(100);
  await postTaskIn(request, owner, ids.TODO, longTitle);
  for (let i = 1; i <= 14; i += 1) await postTaskIn(request, owner, ids.TODO, `Other task ${i}`);
  const { context, page } = await newOwnerContext(browser, 375, { light: true });
  try {
    await openTasks(page, 375);
    const list = tasksIn(page, TODO_COLUMN);
    await expect(cardsIn(page, TODO_COLUMN)).toHaveCount(15);
    await list.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    expect(await pageWidth(page)).toBeLessThanOrEqual(375);
    const longButton = cardButtons(page, TODO_COLUMN).filter({ hasText: longTitle });
    expect(await rightEdge(longButton)).toBeLessThanOrEqual(375);
    const fit = await longButton.first().evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth }));
    expect(fit.sw).toBeLessThanOrEqual(fit.cw);
    const box = await list.evaluate((el) => ({
      overflowY: getComputedStyle(el).overflowY,
      sh: el.scrollHeight,
      ch: el.clientHeight,
    }));
    expect(box.overflowY).toBe("auto");
    expect(box.sh).toBeGreaterThan(box.ch);
    expect(box.ch).toBeLessThanOrEqual(540);
  } finally {
    await context.close();
  }
});

test("E2E-08 [guard]: phone lane actions stay visible, 44 px and inside the page", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await boardIds(request, owner);
  dbSetClock(CLOCK_9_DEC);
  await postTaskIn(request, owner, ids.TODO, "Write report");
  const { context, page } = await newOwnerContext(browser, 375, { light: true });
  try {
    await openTasks(page, 375);
    const lane = itemOf(page, TODO_COLUMN);
    await expect(cardsIn(page, TODO_COLUMN)).toHaveCount(1);
    for (const name of ["Add task", "Rename", "Delete", "Mark as done column"]) {
      const b = btn(lane, name);
      await expect(b, name).toBeVisible();
      const box = (await b.boundingBox())!;
      expect(box.height, `${name} height`).toBeGreaterThanOrEqual(44);
      expect(box.width, `${name} width`).toBeGreaterThanOrEqual(44);
      expect(box.x + box.width, `${name} right edge`).toBeLessThanOrEqual(375);
    }
    expect(await pageWidth(page)).toBeLessThanOrEqual(375);
  } finally {
    await context.close();
  }
});
