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
const NOTES_API = "/api/admin/study-notes/";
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

test("E2E-09: a visitor or another account deletes nothing and learns nothing", async ({ request, browser, baseURL }) => {
  dbReset();
  const owner = await ownerCookie();
  const other = await otherCookie();
  const { TODO } = await columnIds(request, owner);
  const task = await postTask(request, owner, TODO, "Renew passport", "Book the **appointment** first", "high", "2026-12-20");
  const ID = task.id;
  const before = fs.readFileSync(DB_FILE, "utf8");

  const who: { label: string; cookie: string | null; status: number; error: string }[] = [
    { label: "none", cookie: null, status: 401, error: "not-signed-in" },
    { label: "other", cookie: other, status: 403, error: "not-allowed" },
  ];
  const leaks = (reply: Reply): void => {
    for (const secret of ["Renew passport", "appointment"]) expect(reply.text).not.toContain(secret);
    expect(reply.headers["cache-control"]).toBe("no-store");
  };
  const urls = [API + "?id=" + ID, API + "?id=" + GONE, API + "?id=not-a-uuid", API, API + "?id="];
  for (const w of who) {
    for (const url of urls) {
      const reply = await send(request, w.cookie, "DELETE", url);
      expect([w.label, url, reply.status, reply.json]).toEqual([w.label, url, w.status, { error: w.error }]);
      leaks(reply);
    }
  }
  expect(fs.readFileSync(DB_FILE, "utf8")).toBe(before);

  dbBreak();
  for (const w of who) {
    const reply = await send(request, w.cookie, "DELETE", API + "?id=" + ID);
    expect([w.label, reply.status, reply.json]).toEqual([w.label, w.status, { error: w.error }]);
    leaks(reply);
  }
  const broken = await send(request, owner, "DELETE", API + "?id=" + ID);
  expect([broken.status, broken.json]).toEqual([503, { error: "unavailable" }]);
  leaks(broken);
  dbFix();

  for (const [token, label] of [
    [null, "none"],
    [await tokenOf(OTHER()), "other"],
  ] as const) {
    const context = await browser.newContext({ baseURL });
    if (token !== null) await context.addCookies([{ name: SESSION_COOKIE, value: token, url: baseURL ?? "http://localhost:3100" }]);
    const page = await context.newPage();
    await page.goto(PANEL);
    await expect(page.locator("body")).toBeVisible();
    expect(await page.locator("body").innerText(), label).not.toContain("Renew passport");
    await context.close();
  }

  const final = await send(request, owner, "GET", API);
  const listed = tasksOf(final);
  expect(listed).toHaveLength(1);
  expect(listed[0].id).toBe(ID);
  expect(listed[0].title).toBe("Renew passport");
});

test("E2E-10: the owner's delete names one task and follows the wire table", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const { TODO, DONE } = await columnIds(request, owner);
  const A = await postTask(request, owner, TODO, "Renew passport", "", "medium", null);
  const B = await postTask(request, owner, TODO, "Book dentist", "", "medium", null);
  const C = await postTask(request, owner, TODO, "Pay rent", "", "medium", null);
  const D = await postTask(request, owner, DONE, "Old errand", "", "medium", null);
  const guarded: Reply[] = [];
  const call = async (method: string, url: string): Promise<Reply> => {
    const reply = await send(request, owner, method, url);
    guarded.push(reply);
    return reply;
  };
  const shape = (reply: Reply): [number, unknown] => [reply.status, reply.json];

  // (1)
  expect(shape(await call("DELETE", API + "?id=" + B.id))).toEqual([200, { deleted: true }]);
  expect(tasksOf(await call("GET", API))).toEqual([A, C, D]);

  // (2)
  expect(shape(await call("DELETE", API + "?id=" + B.id))).toEqual([404, { error: "not-found" }]);
  expect(shape(await call("DELETE", API + "?id=" + GONE))).toEqual([404, { error: "not-found" }]);

  // (3)
  for (const url of [API + "?id=not-a-uuid", API + "?id=", API]) {
    expect(shape(await call("DELETE", url))).toEqual([400, { error: "invalid" }]);
  }

  // (4) the framework's own 405: its headers are not asserted (D-17)
  const patched = await send(request, owner, "PATCH", API + "?id=" + A.id);
  expect(patched.status).toBe(405);
  expect(tasksOf(await send(request, owner, "GET", API))).toEqual([A, C, D]);

  // (5)
  expect(shape(await call("DELETE", API + "?id=" + D.id))).toEqual([200, { deleted: true }]);
  expect(shape(await call("DELETE", COLUMNS + "?id=" + DONE))).toEqual([200, { deleted: true }]);
  expect(shape(await call("DELETE", COLUMNS + "?id=" + TODO))).toEqual([409, { error: "has-tasks" }]);
  const columns = await call("GET", COLUMNS);
  expect((columns.json as { columns: Column[] }).columns.map((c) => c.name)).toEqual(["To do", "In progress"]);

  // (6)
  dbMark();
  expect(shape(await call("DELETE", API + "?id=" + A.id))).toEqual([503, { error: "unavailable" }]);
  expect(shape(await call("GET", NOTES_API))).toEqual([200, { notes: [] }]);
  const none = await send(request, null, "DELETE", API + "?id=" + A.id);
  expect(none.status).toBe(401);
  dbUnmark();
  expect(tasksOf(await call("GET", API))).toEqual([A, C]);

  for (const reply of guarded) expect(reply.headers["cache-control"]).toBe("no-store");
});

// ---- Browser rows (Step 2) ----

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
const headingsOf = (page: Page): Locator => listOf(page).getByRole("heading", { level: 3 });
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

async function openDelete(page: Page, column: string, title: string): Promise<void> {
  await btn(tasksIn(page, column), title).click();
  await btn(detailsOf(page, column), "Delete").click();
  await expect(confirmOf(page, column)).toBeVisible();
}

const DELETE_URL = /\/api\/admin\/tasks\/\?id=/;
const countDeletes = async (page: Page): Promise<{ count: () => number }> => {
  let n = 0;
  await page.route(DELETE_URL, async (route) => {
    if (route.request().method() === "DELETE") n += 1;
    await route.continue();
  });
  return { count: () => n };
};

test("E2E-01: the owner confirms and the task is deleted for good", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const { TODO } = await columnIds(request, owner);
  await postTask(request, owner, TODO, "Renew passport", "Book the **appointment** first", "high", "2026-12-20");
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  await openTasks(page, 1280);
  await openDelete(page, "To do", "Renew passport");
  const confirm = confirmOf(page, "To do");
  await expect(confirm).toContainText('Delete the task "Renew passport" permanently? This cannot be undone.');
  await expect(confirm.getByRole("button")).toHaveText(["Cancel", "Confirm delete"]);
  await expect(btn(confirm, "Cancel")).toBeFocused();
  const copyA = tasksOf(await send(request, owner, "GET", API));
  expect(copyA).toHaveLength(1);
  expect(copyA[0].title).toBe("Renew passport");
  await expect(btn(tasksIn(page, "To do"), "Renew passport")).toBeVisible();
  await btn(confirm, "Confirm delete").click();
  await expect(statusOf(page, "Task deleted")).toBeVisible();
  await expect(confirmOf(page, "To do")).toHaveCount(0);
  await expect(detailsOf(page, "To do")).toHaveCount(0);
  for (const column of ["To do", "In progress", "Done"]) await expect(tasksIn(page, column)).toHaveCount(0);
  await expect(screenOf(page)).not.toContainText("Renew passport");
  await expect(headingsOf(page)).toHaveText(["To do", "In progress", "Done"]);
  await reopen(page);
  await expect(screenOf(page).getByRole("list", { name: /^Tasks in / })).toHaveCount(0);
  const copyB = await send(request, owner, "GET", API);
  expect((copyB.json as { tasks: Task[] }).tasks).toEqual([]);
  const columns = (await send(request, owner, "GET", COLUMNS)).json as { columns: Column[] };
  expect(columns.columns.map((c) => c.name)).toEqual(["To do", "In progress", "Done"]);
  await context.close();
});

test("E2E-02: cancelling, Escape and a press outside delete nothing", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const { TODO } = await columnIds(request, owner);
  await postTask(request, owner, TODO, "Renew passport", "Book the **appointment** first", "high", "2026-12-20");
  const copyA = tasksOf(await send(request, owner, "GET", API));
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  const deletes = await countDeletes(page);
  await openTasks(page, 1280);
  const settled = async (): Promise<void> => {
    await expect(confirmOf(page, "To do")).toHaveCount(0);
    const details = detailsOf(page, "To do");
    await expect(details).toBeVisible();
    await expect(details).toContainText("Priority: High");
    await expect(details).toContainText("Due: 20 Dec 2026");
    const card = cardsIn(page, "To do");
    await expect(btn(card, "Renew passport")).toBeVisible();
    await expect(card).toContainText("High");
    await expect(card).toContainText("Due 20 Dec 2026");
  };
  await openDelete(page, "To do", "Renew passport");
  await btn(confirmOf(page, "To do"), "Cancel").click();
  await settled();
  await btn(detailsOf(page, "To do"), "Delete").click();
  await expect(confirmOf(page, "To do")).toBeVisible();
  await page.keyboard.press("Escape");
  await settled();
  await btn(detailsOf(page, "To do"), "Delete").click();
  await expect(confirmOf(page, "To do")).toBeVisible();
  // The open task is a modal: a press outside it lands on its scrim, which drops the confirmation but not the task.
  await itemOf(page, "To do").locator("[data-task-scrim]").click({ position: { x: 4, y: 4 } });
  await settled();
  expect(deletes.count()).toBe(0);
  expect(tasksOf(await send(request, owner, "GET", API))).toEqual(copyA);
  await reopen(page);
  await expect(btn(tasksIn(page, "To do"), "Renew passport")).toBeVisible();
  expect(tasksOf(await send(request, owner, "GET", API))).toEqual(copyA);
  await context.close();
});

test("E2E-03: only the chosen task goes and the others keep their place", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const { TODO, PROG } = await columnIds(request, owner);
  await postTask(request, owner, TODO, "Renew passport", "", "medium", null);
  await postTask(request, owner, TODO, "Book dentist", "", "medium", null);
  await postTask(request, owner, TODO, "Pay rent", "", "medium", null);
  await postTask(request, owner, PROG, "Call the bank", "Ask about **fees**", "low", "2027-03-01");
  const copyA = tasksOf(await send(request, owner, "GET", API));
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  await openTasks(page, 1280);
  await openDelete(page, "To do", "Book dentist");
  await btn(confirmOf(page, "To do"), "Confirm delete").click();
  await expect(statusOf(page, "Task deleted")).toBeVisible();
  await expect(cardButtons(page, "To do")).toHaveText(["Renew passport", "Pay rent"]);
  await expect(cardButtons(page, "In progress")).toHaveText(["Call the bank"]);
  await expect(tasksIn(page, "Done")).toHaveCount(0);
  await expect(headingsOf(page)).toHaveText(["To do", "In progress", "Done"]);
  const expected = copyA.filter((t) => t.title !== "Book dentist");
  expect(expected).toHaveLength(3);
  const copyB = tasksOf(await send(request, owner, "GET", API));
  expect(copyB).toEqual(expected);
  await reopen(page);
  await expect(cardButtons(page, "To do")).toHaveText(["Renew passport", "Pay rent"]);
  await expect(cardButtons(page, "In progress")).toHaveText(["Call the bank"]);
  expect(tasksOf(await send(request, owner, "GET", API))).toEqual(copyB);
  await context.close();
});

test("E2E-04: a column that held only the deleted task can then be removed", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const { DONE } = await columnIds(request, owner);
  await postTask(request, owner, DONE, "Old errand", "", "medium", null);
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  await openTasks(page, 1280);
  await openDelete(page, "Done", "Old errand");
  await btn(confirmOf(page, "Done"), "Confirm delete").click();
  await expect(itemOf(page, "Done").getByRole("heading", { level: 3, name: "Done", exact: true })).toBeVisible();
  await expect(tasksIn(page, "Done")).toHaveCount(0);
  await expect(statusOf(page, "Task deleted")).toBeVisible();
  await btn(itemOf(page, "Done"), "Remove").click();
  await btn(page, "Confirm remove").click();
  await expect(statusOf(page, "Column removed")).toBeVisible();
  await expect(headingsOf(page)).toHaveText(["To do", "In progress"]);
  const columns = (await send(request, owner, "GET", COLUMNS)).json as { columns: Column[] };
  expect(columns.columns.map((c) => c.name)).toEqual(["To do", "In progress"]);
  await context.close();
});

test("E2E-05: a failed delete keeps the task and the confirmation, and a retry works", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const { TODO } = await columnIds(request, owner);
  await postTask(request, owner, TODO, "Renew passport", "", "medium", null);
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  await openTasks(page, 1280);
  await openDelete(page, "To do", "Renew passport");
  const failed = async (): Promise<void> => {
    const confirm = confirmOf(page, "To do");
    await expect(confirm.getByRole("alert").filter({ hasText: "The task could not be deleted. Try again." })).toBeVisible();
    await expect(confirm).toBeVisible();
    await expect(btn(tasksIn(page, "To do"), "Renew passport")).toBeVisible();
    await expect(btn(confirm, "Cancel")).toBeEnabled();
    await expect(btn(confirm, "Confirm delete")).toBeEnabled();
  };
  await page.route(DELETE_URL, async (route) => {
    if (route.request().method() === "DELETE") await route.abort();
    else await route.continue();
  });
  await btn(confirmOf(page, "To do"), "Confirm delete").click();
  await failed();
  await page.unroute(DELETE_URL);
  dbBreak();
  await btn(confirmOf(page, "To do"), "Confirm delete").click();
  await failed();
  dbFix();
  await btn(confirmOf(page, "To do"), "Confirm delete").click();
  await expect(statusOf(page, "Task deleted")).toBeVisible();
  await expect(confirmOf(page, "To do")).toHaveCount(0);
  await expect(tasksIn(page, "To do")).toHaveCount(0);
  await expect(screenOf(page).getByRole("alert")).toHaveCount(0);
  await reopen(page);
  await expect(screenOf(page).getByRole("list", { name: /^Tasks in / })).toHaveCount(0);
  expect(tasksOf(await send(request, owner, "GET", API))).toEqual([]);
  await context.close();
});

test("E2E-06: a double click on Confirm delete sends one request", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const { TODO } = await columnIds(request, owner);
  await postTask(request, owner, TODO, "Renew passport", "", "medium", null);
  await postTask(request, owner, TODO, "Book dentist", "", "medium", null);
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  const deletes = await countDeletes(page);
  await openTasks(page, 1280);
  await openDelete(page, "To do", "Renew passport");
  await btn(confirmOf(page, "To do"), "Confirm delete").click({ clickCount: 2 });
  await expect(statusOf(page, "Task deleted")).toBeVisible();
  await expect(screenOf(page).getByRole("alert")).toHaveCount(0);
  await expect(cardButtons(page, "To do")).toHaveText(["Book dentist"]);
  expect(deletes.count()).toBe(1);
  const listed = tasksOf(await send(request, owner, "GET", API));
  expect(listed.map((t) => t.title)).toEqual(["Book dentist"]);
  await context.close();
});

test("E2E-07: a task already deleted in another tab is treated as gone", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const { TODO } = await columnIds(request, owner);
  await postTask(request, owner, TODO, "Renew passport", "", "medium", null);
  await postTask(request, owner, TODO, "Book dentist", "", "medium", null);
  const { context, page: first } = await newOwnerContext(browser, 1280, { light: true });
  const second = await context.newPage();
  await openTasks(first, 1280);
  await openTasks(second, 1280);
  await expect(cardButtons(first, "To do")).toHaveText(["Renew passport", "Book dentist"]);
  await expect(cardButtons(second, "To do")).toHaveText(["Renew passport", "Book dentist"]);
  await openDelete(first, "To do", "Renew passport");
  await btn(confirmOf(first, "To do"), "Confirm delete").click();
  await expect(statusOf(first, "Task deleted")).toBeVisible();
  await openDelete(second, "To do", "Renew passport");
  await btn(confirmOf(second, "To do"), "Confirm delete").click();
  await expect(statusOf(second, "Task deleted")).toBeVisible();
  await expect(screenOf(second).getByRole("alert")).toHaveCount(0);
  await expect(cardButtons(second, "To do")).toHaveText(["Book dentist"]);
  await expect(confirmOf(second, "To do")).toHaveCount(0);
  await reopen(first);
  await expect(cardButtons(first, "To do")).toHaveText(["Book dentist"]);
  const listed = tasksOf(await send(request, owner, "GET", API));
  expect(listed.map((t) => t.title)).toEqual(["Book dentist"]);
  await context.close();
});

test("E2E-08: a reload or a section switch drops an open confirmation and deletes nothing", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const { TODO } = await columnIds(request, owner);
  await postTask(request, owner, TODO, "Renew passport", "", "medium", null);
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  await openTasks(page, 1280);
  await openDelete(page, "To do", "Renew passport");
  await reopen(page);
  await expect(confirmOf(page, "To do")).toHaveCount(0);
  await expect(btn(tasksIn(page, "To do"), "Renew passport")).toBeVisible();
  await openDelete(page, "To do", "Renew passport");
  // The modal covers the menu, so the owner closes the task first; the confirmation never outlives it.
  await page.keyboard.press("Escape");
  await expect(confirmOf(page, "To do")).toHaveCount(0);
  await btn(detailsOf(page, "To do"), "Close").click();
  await expect(detailsOf(page, "To do")).toHaveCount(0);
  await btn(adminMenu(page), "Overview").click();
  await btn(adminMenu(page), "Tasks").click();
  await expect(screenOf(page)).toBeVisible();
  await expect(confirmOf(page, "To do")).toHaveCount(0);
  await expect(btn(tasksIn(page, "To do"), "Renew passport")).toBeVisible();
  await expect(statusOf(page, "Task deleted")).toHaveCount(0);
  const listed = tasksOf(await send(request, owner, "GET", API));
  expect(listed.map((t) => t.title)).toEqual(["Renew passport"]);
  await context.close();
});

test("E2E-11: the delete works from the keyboard and focus goes where the owner expects", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const { TODO } = await columnIds(request, owner);
  await postTask(request, owner, TODO, "Renew passport", "", "medium", null);
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  await openTasks(page, 1280);
  await btn(tasksIn(page, "To do"), "Renew passport").click();
  const del = (): Locator => btn(detailsOf(page, "To do"), "Delete");
  await del().focus();
  await page.keyboard.press("Enter");
  await expect(btn(confirmOf(page, "To do"), "Cancel")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(confirmOf(page, "To do")).toHaveCount(0);
  await expect(btn(tasksIn(page, "To do"), "Renew passport")).toBeVisible();
  await expect(del()).toBeFocused();
  await expect(statusOf(page, "Task deleted")).toHaveCount(0);
  await del().focus();
  await page.keyboard.press("Enter");
  await expect(confirmOf(page, "To do")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(confirmOf(page, "To do")).toHaveCount(0);
  await expect(del()).toBeFocused();
  await del().focus();
  await page.keyboard.press("Enter");
  await expect(btn(confirmOf(page, "To do"), "Cancel")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(btn(confirmOf(page, "To do"), "Confirm delete")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(statusOf(page, "Task deleted")).toBeVisible();
  await expect(tasksIn(page, "To do")).toHaveCount(0);
  await expect(btn(itemOf(page, "To do"), "Add task")).toBeFocused();
  expect(tasksOf(await send(request, owner, "GET", API))).toEqual([]);
  await context.close();
});

test("E2E-12: the confirmation fits at 375 and is readable in both themes", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const { TODO } = await columnIds(request, owner);
  const { context, page } = await newOwnerContext(browser, 375);
  const title = "W".repeat(200);
  for (const theme of ["light", "dark"] as const) {
    await postTask(request, owner, TODO, title, "", "medium", null);
    await openTasks(page, 375);
    await toTheme(page, theme);
    await btn(tasksIn(page, "To do"), title).click();
    expect(await pageWidth(page)).toBeLessThanOrEqual(375);
    const del = btn(detailsOf(page, "To do"), "Delete");
    const delBox = await del.boundingBox();
    expect(delBox).not.toBeNull();
    expect(delBox!.x).toBeGreaterThanOrEqual(0);
    expect(delBox!.x + delBox!.width).toBeLessThanOrEqual(375);
    await del.click();
    const confirm = confirmOf(page, "To do");
    await expect(confirm).toBeVisible();
    const paragraph = confirm.locator("p").first();
    expect(await pageWidth(page)).toBeLessThanOrEqual(375);
    const confirmBox = await confirm.boundingBox();
    const paragraphBox = await paragraph.boundingBox();
    expect(confirmBox).not.toBeNull();
    expect(paragraphBox).not.toBeNull();
    expect(confirmBox!.x + confirmBox!.width).toBeLessThanOrEqual(375);
    expect(paragraphBox!.x + paragraphBox!.width).toBeLessThanOrEqual(375);
    expect(await contrastOf(paragraph), theme).toBeGreaterThanOrEqual(4.5);
    expect(await contrastOf(btn(confirm, "Cancel")), theme).toBeGreaterThanOrEqual(4.5);
    expect(await contrastOf(btn(confirm, "Confirm delete")), theme).toBeGreaterThanOrEqual(4.5);
    expect(await contrastOf(del), theme).toBeGreaterThanOrEqual(4.5);
    dbBreak();
    await btn(confirm, "Confirm delete").click();
    const alert = confirm.getByRole("alert");
    await expect(alert).toBeVisible();
    expect(await pageWidth(page)).toBeLessThanOrEqual(375);
    const alertBox = await alert.boundingBox();
    expect(alertBox).not.toBeNull();
    expect(alertBox!.x + alertBox!.width).toBeLessThanOrEqual(375);
    expect(await contrastOf(alert), theme).toBeGreaterThanOrEqual(4.5);
    dbFix();
    await btn(confirm, "Confirm delete").click();
    await expect(statusOf(page, "Task deleted")).toBeVisible();
    await expect(tasksIn(page, "To do")).toHaveCount(0);
    expect(await pageWidth(page)).toBeLessThanOrEqual(375);
  }
  await context.close();
});

test("E2E-15: with equal titles the chosen card is the one deleted", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const { TODO } = await columnIds(request, owner);
  const W1 = await postTask(request, owner, TODO, "Water the pothos", "", "medium", null);
  const R = await postTask(request, owner, TODO, "Renew passport", "", "medium", null);
  await postTask(request, owner, TODO, "Water the pothos", "", "medium", null);
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  await openTasks(page, 1280);
  await cardButtons(page, "To do").nth(2).click();
  await btn(detailsOf(page, "To do"), "Delete").click();
  await btn(confirmOf(page, "To do"), "Confirm delete").click();
  await expect(cardButtons(page, "To do")).toHaveText(["Water the pothos", "Renew passport"]);
  const listed = tasksOf(await send(request, owner, "GET", API));
  expect(listed.map((t) => t.id)).toEqual([W1.id, R.id]);
  await reopen(page);
  await expect(cardButtons(page, "To do")).toHaveText(["Water the pothos", "Renew passport"]);
  await context.close();
});

// ---- Public-site and docs rows (Step 3) ----

test("E2E-13: no public page or script carries a task or the delete, and the route keeps its order", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const { TODO } = await columnIds(request, owner);
  const statusA = await send(request, owner, "GET", "/api/admin/publish/status/");
  const S = await postTask(request, owner, TODO, "Secret Task Gamma", "Hidden Delta", "high", "2026-12-20");
  const urls = ["/", "/blog/", "/rss.xml", "/sitemap.xml", "/robots.txt"];
  const fetchPages = async (): Promise<Record<string, Reply>> => {
    const pages: Record<string, Reply> = {};
    for (const url of urls) {
      pages[url] = await send(request, null, "GET", url);
      expect([url, pages[url].status]).toEqual([url, 200]);
      for (const secret of ["Secret Task Gamma", "Hidden Delta"]) {
        expect([url, secret, pages[url].text.includes(secret)]).toEqual([url, secret, false]);
      }
    }
    return pages;
  };
  await fetchPages();
  expect((await send(request, owner, "DELETE", API + "?id=" + S.id)).status).toBe(200);
  const statusB = await send(request, owner, "GET", "/api/admin/publish/status/");
  expect([statusA.status, statusB.status]).toEqual([200, 200]);
  expect(statusB.text).toBe(statusA.text);
  const pages = await fetchPages();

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
      for (const forbidden of ["/api/admin/tasks/", "Tasks board", "Confirm delete", "Task details"]) {
        expect([src, forbidden, script.text.includes(forbidden)]).toEqual([src, forbidden, false]);
      }
    }
  }

  const root = process.cwd();
  const grep = (args: string[]): string[] =>
    spawnSync("git", ["grep", ...args], { cwd: root, encoding: "utf8" })
      .stdout.split("\n")
      .filter((line) => line !== "")
      .sort();
  expect(
    grep([
      "-il",
      "taskStore\\|tasksClient\\|/api/admin/tasks",
      "--",
      "src/app/page.tsx",
      "src/app/blog",
      "src/app/rss.xml",
      "src/app/sitemap.ts",
      "src/app/robots.ts",
      "src/app/api/admin/publish",
    ]),
  ).toEqual([]);
  expect(grep(["-l", "@/lib/server/taskStore", "--", "src"])).toEqual(["src/app/api/admin/tasks/route.ts", "src/lib/server/dailyReminderStore.ts"]);

  const route = fs.readFileSync(path.join(root, "src/app/api/admin/tasks/route.ts"), "utf8");
  const exported = [...route.matchAll(/^export\s+(?:async\s+function|function|const)\s+(\w+)/gm)].map((m) => m[1]).sort();
  expect(exported).toEqual(["DELETE", "GET", "POST", "PUT", "dynamic"]);
  const start = route.indexOf("export async function DELETE");
  expect(start).toBeGreaterThanOrEqual(0);
  const rest = route.slice(start + 10);
  const next = rest.search(/\nexport\s/);
  const body = next === -1 ? route.slice(start) : route.slice(start, start + 10 + next);
  expect(body.includes("request.json()")).toBe(false);
  const refusalAt = body.indexOf("refusal()");
  const serviceAt = body.indexOf("service.");
  expect(refusalAt).toBeGreaterThanOrEqual(0);
  expect(serviceAt).toBeGreaterThanOrEqual(0);
  expect(refusalAt).toBeLessThan(serviceAt);

  const sql = fs.readFileSync(path.join(root, "src/lib/server/taskSql.ts"), "utf8");
  expect(sql.includes("delete from tasks where id = $1")).toBe(true);
});

test("E2E-14: the docs name the delete", async () => {
  const root = process.cwd();
  const claude = fs.readFileSync(path.join(root, "CLAUDE.md"), "utf8");
  const reference = fs.readFileSync(path.join(root, "Reference.md"), "utf8");
  const row = claude.split("\n").filter((line) => line.includes("`/api/admin/tasks/`") && line.includes("src/app/api/admin/tasks/route.ts"));
  expect(row.length).toBe(1);
  expect(row[0].includes("DELETE?id=")).toBe(true);
  expect(row[0].includes("no delete")).toBe(false);
  expect(claude.includes("the `tasks` table")).toBe(true);
  expect(reference.includes("a task is deleted after a confirmation")).toBe(true);
  for (const word of ["TaskForm", "TaskDetails", "taskStore"]) expect([word, reference.includes(word)]).toEqual([word, true]);
});
