import fs from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";

const MOVED_BOARD_FILES = ["useTaskBoard.ts", "useBoardSprints.ts", "useTaskDetailData.ts", "useBoardFocus.ts", "useLockedAction.ts", "BoardColumn.tsx", "TaskPanel.tsx", "BoardConfirms.tsx", "NameForm.tsx", "boardTypes.ts", "bindNode.ts"].map((f) => "src/app/components/admin/" + f);

test.describe.configure({ mode: "default" });

// The tests of this file share one stand-in database file, so every test starts with dbReset().

const STAND_IN_PREFIX = "stand-in:";
const afterPrefix = (value: string): string => (value.startsWith(STAND_IN_PREFIX) ? value.slice(STAND_IN_PREFIX.length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");

const PANEL = "/bright-warm-greenhouse/";
const API = "/api/admin/tasks/columns/";
const NOTES_API = "/api/admin/study-notes/";
const GONE = "99999999-9999-4999-8999-999999999999";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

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

type Column = { id: string; name: string };
const namesOf = (reply: Reply): string[] => ((reply.json as { columns: Column[] }).columns ?? []).map((c) => c.name);
const columnsOf = (reply: Reply): Column[] => (reply.json as { columns: Column[] }).columns ?? [];

test("E2E-13: the owner's column requests follow the wire table", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const all: Reply[] = [];
  const call = async (method: string, url: string, data?: unknown, raw?: string): Promise<Reply> => {
    const reply = await send(request, owner, method, url, data, raw);
    all.push(reply);
    return reply;
  };

  // (1)
  const first = await call("GET", API);
  expect(first.status).toBe(200);
  expect(namesOf(first)).toEqual(["To do", "In progress", "Done"]);
  for (const column of columnsOf(first)) expect(column.id).toMatch(UUID);
  const toDoId = columnsOf(first)[0].id;

  // (2)
  const added = await call("POST", API, { name: "  Waiting  " });
  expect(added.status).toBe(200);
  const waiting = (added.json as { column: Column }).column;
  expect(waiting.id).toMatch(UUID);
  expect(added.json).toEqual({ column: { id: waiting.id, name: "Waiting" } });

  // (3)
  const dup = await call("POST", API, { name: "waiting" });
  expect([dup.status, dup.json]).toEqual([409, { error: "duplicate" }]);
  const blank = await call("POST", API, { name: "   " });
  expect([blank.status, blank.json]).toEqual([400, { error: "name-required" }]);
  const tooLong = await call("POST", API, { name: "x".repeat(61) });
  expect([tooLong.status, tooLong.json]).toEqual([400, { error: "name-too-long" }]);
  const bad = await call("POST", API, { name: "a\u0000b" });
  expect([bad.status, bad.json]).toEqual([400, { error: "name-bad-character" }]);
  const sixty = "x".repeat(60);
  const limit = await call("POST", API, { name: sixty });
  expect(limit.status).toBe(200);
  for (const body of [{}, { name: "A", extra: 1 }, { name: 5 }]) {
    const reply = await call("POST", API, body);
    expect([reply.status, reply.json]).toEqual([400, { error: "invalid" }]);
  }
  const notJson = await call("POST", API, undefined, "not json");
  expect([notJson.status, notJson.json]).toEqual([400, { error: "invalid" }]);

  // (4)
  const renamed = await call("PUT", API + "?id=" + waiting.id, { name: "Doing" });
  expect([renamed.status, renamed.json]).toEqual([200, { column: { id: waiting.id, name: "Doing" } }]);
  const renameDup = await call("PUT", API + "?id=" + waiting.id, { name: "to do" });
  expect([renameDup.status, renameDup.json]).toEqual([409, { error: "duplicate" }]);
  for (let i = 0; i < 2; i++) {
    const same = await call("PUT", API + "?id=" + toDoId, { name: "TO DO" });
    expect(same.status).toBe(200);
    expect((same.json as { column: Column }).column.name).toBe("TO DO");
  }
  const missing = await call("PUT", API + "?id=" + GONE, { name: "Zed" });
  expect([missing.status, missing.json]).toEqual([404, { error: "not-found" }]);
  const noId = await call("PUT", API, { name: "Zed" });
  expect([noId.status, noId.json]).toEqual([400, { error: "invalid" }]);
  const badId = await call("PUT", API + "?id=not-a-uuid", { name: "Zed" });
  expect([badId.status, badId.json]).toEqual([400, { error: "invalid" }]);

  // (5)
  const deleted = await call("DELETE", API + "?id=" + waiting.id);
  expect([deleted.status, deleted.json]).toEqual([200, { deleted: true }]);
  const again = await call("DELETE", API + "?id=" + waiting.id);
  expect([again.status, again.json]).toEqual([404, { error: "not-found" }]);
  const delNoId = await call("DELETE", API);
  expect([delNoId.status, delNoId.json]).toEqual([400, { error: "invalid" }]);
  const delEmpty = await call("DELETE", API + "?id=");
  expect([delEmpty.status, delEmpty.json]).toEqual([400, { error: "invalid" }]);

  // (6)
  const patch = await send(request, owner, "PATCH", API);
  expect(patch.status).toBe(405);

  // (7)
  const last = await call("GET", API);
  expect(namesOf(last)).toEqual(["TO DO", "In progress", "Done", sixty]);

  for (const reply of all) expect(reply.headers["cache-control"]).toBe("no-store");
});

test("E2E-14: a visitor or another account gets nothing and changes nothing", async ({ request, browser, baseURL }) => {
  dbReset();
  const owner = await ownerCookie();
  const other = await otherCookie();
  const created = await send(request, owner, "POST", API, { name: "Secret Column Alpha" });
  expect(created.status).toBe(200);
  const secretId = (created.json as { column: Column }).column.id;
  const before = readDbFile();
  const beforeColumns = JSON.stringify(before.task_columns);
  const beforeSeeded = JSON.stringify(before.task_board_seeded);

  const who: { label: string; cookie: string | null; status: number; error: string }[] = [
    { label: "none", cookie: null, status: 401, error: "not-signed-in" },
    { label: "other", cookie: other, status: 403, error: "not-allowed" },
  ];
  const leaks = (reply: Reply): void => {
    for (const secret of ["Secret Column Alpha", "To do", secretId]) expect(reply.text).not.toContain(secret);
    expect(reply.headers["cache-control"]).toBe("no-store");
  };
  for (const w of who) {
    const requests: Promise<Reply>[] = [
      send(request, w.cookie, "GET", API),
      send(request, w.cookie, "POST", API, { name: "Intruder" }),
      send(request, w.cookie, "PUT", API + "?id=" + secretId, { name: "Hacked" }),
      send(request, w.cookie, "DELETE", API + "?id=" + secretId),
      send(request, w.cookie, "POST", API, undefined, "{not json"),
    ];
    for (const reply of await Promise.all(requests)) {
      expect([w.label, reply.status, reply.json]).toEqual([w.label, w.status, { error: w.error }]);
      leaks(reply);
    }
  }

  dbBreak();
  for (const w of who) {
    const reply = await send(request, w.cookie, "GET", API);
    expect([w.label, reply.status, reply.json]).toEqual([w.label, w.status, { error: w.error }]);
    leaks(reply);
  }
  const broken = await send(request, owner, "GET", API);
  expect([broken.status, broken.json]).toEqual([503, { error: "unavailable" }]);
  leaks(broken);
  dbFix();

  const after = readDbFile();
  expect(JSON.stringify(after.task_columns)).toBe(beforeColumns);
  expect(JSON.stringify(after.task_board_seeded)).toBe(beforeSeeded);

  const noneContext = await browser.newContext({ baseURL });
  const nonePage = await noneContext.newPage();
  await nonePage.goto(PANEL);
  await expect(nonePage.getByText("Sign in with Google").first()).toBeVisible();
  expect(await nonePage.locator("body").innerText()).not.toContain("Secret Column Alpha");
  await noneContext.close();

  const otherContext = await browser.newContext({ baseURL });
  await otherContext.addCookies([{ name: SESSION_COOKIE, value: await tokenOf(OTHER()), url: baseURL ?? "http://localhost:3100" }]);
  const otherPage = await otherContext.newPage();
  await otherPage.goto(PANEL);
  await expect(otherPage.getByText("This account is not allowed to use the admin panel.").first()).toBeVisible();
  expect(await otherPage.locator("body").innerText()).not.toContain("Secret Column Alpha");
  await otherContext.close();
});

test("E2E-17: a failure in the task storage reaches no other route", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  dbMark();
  const tasks = await send(request, owner, "GET", API);
  expect([tasks.status, tasks.json]).toEqual([503, { error: "unavailable" }]);
  const notes = await send(request, owner, "GET", NOTES_API);
  expect([notes.status, notes.json]).toEqual([200, { notes: [] }]);
  const none = await send(request, null, "GET", API);
  expect(none.status).toBe(401);
  dbUnmark();
  const fixed = await send(request, owner, "GET", API);
  expect(fixed.status).toBe(200);
  expect(namesOf(fixed)).toEqual(["To do", "In progress", "Done"]);
});

test("E2E-20: the migration is safe and matches the first-use statements", async () => {
  const dir = path.join(process.cwd(), "supabase", "migrations");
  const files = fs.readdirSync(dir).filter((name) => /^\d{14}_task_columns\.sql$/.test(name));
  expect(files).toHaveLength(1);
  expect(files[0] > "20261206030000_ask_chats.sql").toBe(true);

  const text = fs.readFileSync(path.join(dir, files[0]), "utf8");
  const lower = text.toLowerCase();
  expect(lower).toContain("create table if not exists task_columns");
  expect(lower).toContain("create table if not exists task_board");
  expect(lower).toContain("create unique index if not exists task_columns_name_key");
  expect(lower.split("enable row level security")).toHaveLength(3);

  const code = text
    .split("\n")
    .filter((line) => !line.trim().startsWith("--"))
    .join("\n")
    .toLowerCase();
  for (const word of ["drop ", "delete ", "truncate", "references", "insert ", "create extension"]) {
    expect(code, word).not.toContain(word);
  }

  const collapse = (value: string): string => value.replace(/\s+/g, " ").trim();
  const source = collapse(fs.readFileSync(path.join(process.cwd(), "src", "lib", "server", "taskSql.ts"), "utf8"));
  const statements = code
    .split(";")
    .map((s) => collapse(s))
    .filter((s) => s !== "");
  expect(statements).toHaveLength(5);
  const original = collapse(
    text
      .split("\n")
      .filter((line) => !line.trim().startsWith("--"))
      .join("\n"),
  )
    .split(";")
    .map((s) => s.trim())
    .filter((s) => s !== "");
  for (const statement of original) expect(source).toContain(statement);
});


// ---- Browser rows (Step 2) ----

const baseUrlOf = (): string => String(test.info().project.use.baseURL ?? "http://localhost:3100");
const DEFAULT_NAMES = ["To do", "In progress", "Done"];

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
const fieldOf = (page: Page): Locator => screenOf(page).getByLabel("Column name");

async function openTasks(page: Page, width: number): Promise<void> {
  if (width >= 1000) {
    await page.goto(PANEL);
    await btn(adminMenu(page), "Tasks").click();
  } else {
    await page.goto(PANEL);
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
async function seeNames(page: Page, names: string[]): Promise<void> {
  await expect(headingsOf(page)).toHaveText(names);
}
async function addColumn(page: Page, name: string): Promise<void> {
  await btn(screenOf(page), "Add column").click();
  await fieldOf(page).fill(name);
  await btn(screenOf(page), "Save").click();
  await expect(screenOf(page).getByText("Column added")).toBeVisible();
}
async function toTheme(page: Page, theme: "light" | "dark"): Promise<void> {
  const html = page.locator("html");
  if ((await html.getAttribute("data-theme")) !== theme) {
    await btn(page, theme === "dark" ? "Switch to dark mode" : "Switch to light mode").click();
  }
  await expect(html).toHaveAttribute("data-theme", theme);
}
const pageWidth = (page: Page): Promise<number> => page.evaluate(() => document.documentElement.scrollWidth);
const getNames = async (request: APIRequestContext): Promise<string[]> => namesOf(await send(request, await ownerCookie(), "GET", API));

// A copy of `contrastOf` in e2e/study-notes-by-course.spec.ts (it is not exported there).
async function contrastOf(locator: Locator): Promise<number> {
  const result = await locator.first().evaluate((el): number => {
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
  return result;
}

test("E2E-01: the owner sees the three starting columns at 1280 in the light theme", async ({ browser }) => {
  dbReset();
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  await openTasks(page, 1280);
  await expect(page.getByRole("heading", { level: 2, name: "Tasks", exact: true })).toBeVisible();
  await seeNames(page, DEFAULT_NAMES);
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  expect(await pageWidth(page)).toBeLessThanOrEqual(1280);
  const headings = headingsOf(page);
  for (let i = 0; i < 3; i++) expect(await contrastOf(headings.nth(i))).toBeGreaterThanOrEqual(4.5);
  expect(await contrastOf(btn(screenOf(page), "Add column"))).toBeGreaterThanOrEqual(4.5);
  await expect(btn(adminMenu(page), "Tasks")).toHaveAttribute("aria-current", "page");
  await context.close();
});

test("E2E-02: the owner sees the starting columns at 375 in the dark theme", async ({ browser }) => {
  dbReset();
  const { context, page } = await newOwnerContext(browser, 375);
  await openTasks(page, 375);
  await toTheme(page, "dark");
  await expect(sheetOf(page)).toBeHidden();
  await seeNames(page, DEFAULT_NAMES);
  expect(await pageWidth(page)).toBeLessThanOrEqual(375);
  const headings = headingsOf(page);
  for (let i = 0; i < 3; i++) expect(await contrastOf(headings.nth(i))).toBeGreaterThanOrEqual(4.5);
  expect(await contrastOf(btn(screenOf(page), "Add column"))).toBeGreaterThanOrEqual(4.5);
  const toDo = itemOf(page, "To do");
  expect(await contrastOf(btn(toDo, "Rename"))).toBeGreaterThanOrEqual(4.5);
  expect(await contrastOf(btn(toDo, "Remove"))).toBeGreaterThanOrEqual(4.5);
  await context.close();
});

test("E2E-03: the owner removes all three starting columns and they do not come back", async ({ browser, request }) => {
  dbReset();
  const first = await send(request, await ownerCookie(), "GET", API);
  expect(first.status).toBe(200);
  expect(namesOf(first)).toEqual(DEFAULT_NAMES);
  for (const column of columnsOf(first)) expect(column.id).toMatch(UUID);
  const { context, page } = await newOwnerContext(browser, 1280);
  await openTasks(page, 1280);
  for (let i = 0; i < 3; i++) {
    await btn(listOf(page).getByRole("listitem").first(), "Remove").click();
    await btn(page, "Confirm remove").click();
    await expect(headingsOf(page)).toHaveCount(2 - i);
  }
  await expect(screenOf(page).getByText("No columns yet")).toBeVisible();
  await expect(btn(screenOf(page), "Add column")).toBeVisible();
  await expect(listOf(page).getByRole("listitem")).toHaveCount(0);
  await reopen(page);
  await expect(screenOf(page).getByText("No columns yet")).toBeVisible();
  await expect(btn(screenOf(page), "Add column")).toBeVisible();
  for (const name of DEFAULT_NAMES) await expect(page.getByRole("heading", { name, exact: true })).toHaveCount(0);
  const last = await send(request, await ownerCookie(), "GET", API);
  expect([last.status, last.json]).toEqual([200, { columns: [] }]);
  await context.close();
});

test("E2E-04: the owner adds a column and it is still there after a reload", async ({ browser, request }) => {
  dbReset();
  const { context, page } = await newOwnerContext(browser, 1280);
  await openTasks(page, 1280);
  await btn(screenOf(page), "Add column").click();
  await fieldOf(page).fill("Waiting");
  await btn(screenOf(page), "Save").click();
  await expect(screenOf(page).getByText("Column added")).toBeVisible();
  await expect(fieldOf(page)).toHaveCount(0);
  await expect(btn(screenOf(page), "Save")).toHaveCount(0);
  await seeNames(page, [...DEFAULT_NAMES, "Waiting"]);
  await reopen(page);
  await seeNames(page, [...DEFAULT_NAMES, "Waiting"]);
  expect(await getNames(request)).toEqual([...DEFAULT_NAMES, "Waiting"]);
  await context.close();
});

test("E2E-05: the owner renames a column and its place stays", async ({ browser, request }) => {
  dbReset();
  const before = await send(request, await ownerCookie(), "GET", API);
  const id = columnsOf(before)[1].id;
  const { context, page } = await newOwnerContext(browser, 1280);
  await openTasks(page, 1280);
  await btn(itemOf(page, "In progress"), "Rename").click();
  await expect(fieldOf(page)).toHaveValue("In progress");
  await fieldOf(page).fill("Doing");
  await btn(screenOf(page), "Save").click();
  await expect(screenOf(page).getByText("Column renamed")).toBeVisible();
  await seeNames(page, ["To do", "Doing", "Done"]);
  await expect(page.getByRole("heading", { level: 3, name: "In progress", exact: true })).toHaveCount(0);
  await reopen(page);
  await seeNames(page, ["To do", "Doing", "Done"]);
  const after = await send(request, await ownerCookie(), "GET", API);
  expect(columnsOf(after)[1]).toEqual({ id, name: "Doing" });
  await context.close();
});

test("E2E-06: the owner removes a column after confirming", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  expect((await send(request, owner, "POST", API, { name: "Waiting" })).status).toBe(200);
  const { context, page } = await newOwnerContext(browser, 1280);
  await openTasks(page, 1280);
  const item = itemOf(page, "Waiting");
  await btn(item, "Remove").click();
  const group = item.getByRole("group", { name: "Confirm remove" });
  await expect(group).toBeVisible();
  await expect(group).toContainText('Remove the column "Waiting"?');
  await expect(btn(group, "Confirm remove")).toBeVisible();
  await expect(btn(group, "Cancel")).toBeVisible();
  await expect(headingsOf(page)).toHaveCount(4);
  expect(await getNames(request)).toHaveLength(4);
  await btn(group, "Confirm remove").click();
  await expect(screenOf(page).getByText("Column removed")).toBeVisible();
  await seeNames(page, DEFAULT_NAMES);
  await reopen(page);
  await seeNames(page, DEFAULT_NAMES);
  expect(await getNames(request)).toHaveLength(3);
  await context.close();
});

test("E2E-07: cancelling the removal keeps the column", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  expect((await send(request, owner, "POST", API, { name: "Waiting" })).status).toBe(200);
  const { context, page } = await newOwnerContext(browser, 1280);
  await openTasks(page, 1280);
  const item = itemOf(page, "Waiting");
  await btn(item, "Remove").click();
  await btn(item, "Cancel").click();
  await expect(page.getByRole("group", { name: "Confirm remove" })).toBeHidden();
  await seeNames(page, [...DEFAULT_NAMES, "Waiting"]);
  await reopen(page);
  await seeNames(page, [...DEFAULT_NAMES, "Waiting"]);
  const names = await getNames(request);
  expect(names).toHaveLength(4);
  expect(names[3]).toBe("Waiting");
  await expect(screenOf(page).getByText("Column removed")).toHaveCount(0);
  await context.close();
});

test("E2E-08: a blank, repeated or too long name is refused and nothing is stored", async ({ browser }) => {
  dbReset();
  const { context, page } = await newOwnerContext(browser, 1280);
  await openTasks(page, 1280);
  const cases: { typed: string; alert: string }[] = [
    { typed: "   ", alert: "A column needs a name." },
    { typed: "to DO", alert: "A column with this name already exists." },
    { typed: "x".repeat(61), alert: "A column name can have at most 60 characters." },
  ];
  for (const c of cases) {
    await btn(screenOf(page), "Add column").click();
    await fieldOf(page).fill(c.typed);
    await btn(screenOf(page), "Save").click();
    await expect(screenOf(page).getByRole("alert").filter({ hasText: c.alert })).toBeVisible();
    await expect(fieldOf(page)).toHaveValue(c.typed);
    await seeNames(page, DEFAULT_NAMES);
    await btn(screenOf(page), "Cancel").click();
  }
  await reopen(page);
  await seeNames(page, DEFAULT_NAMES);
  await context.close();
});

test("E2E-09: names are trimmed, any length up to 60 is allowed and capitals count as the same name", async ({ browser, request }) => {
  dbReset();
  const sixty = "a".repeat(60);
  const { context, page } = await newOwnerContext(browser, 1280);
  await openTasks(page, 1280);
  await addColumn(page, sixty);
  await addColumn(page, "  Waiting  ");
  await seeNames(page, [...DEFAULT_NAMES, sixty, "Waiting"]);
  await btn(itemOf(page, "Done"), "Rename").click();
  await fieldOf(page).fill("DONE");
  await btn(screenOf(page), "Save").click();
  await expect(screenOf(page).getByText("Column renamed")).toBeVisible();
  await expect(headingsOf(page).nth(2)).toHaveText("DONE");
  await btn(itemOf(page, "DONE"), "Rename").click();
  await fieldOf(page).fill(" to do ");
  await btn(screenOf(page), "Save").click();
  await expect(screenOf(page).getByRole("alert").filter({ hasText: "A column with this name already exists." })).toBeVisible();
  await expect(headingsOf(page).nth(2)).toHaveText("DONE");
  expect(await getNames(request)).toEqual(["To do", "In progress", "DONE", sixty, "Waiting"]);
  await context.close();
});

test("E2E-10: a failed add keeps the typed name and can be tried again", async ({ browser }) => {
  dbReset();
  const { context, page } = await newOwnerContext(browser, 1280);
  await openTasks(page, 1280);
  dbBreak();
  await btn(screenOf(page), "Add column").click();
  await fieldOf(page).fill("Waiting");
  await btn(screenOf(page), "Save").click();
  await expect(screenOf(page).getByRole("alert").filter({ hasText: "The column could not be saved. Try again." })).toBeVisible();
  await expect(fieldOf(page)).toHaveValue("Waiting");
  await expect(btn(screenOf(page), "Save")).toBeVisible();
  await seeNames(page, DEFAULT_NAMES);
  dbFix();
  await btn(screenOf(page), "Save").click();
  await expect(screenOf(page).getByText("Column added")).toBeVisible();
  await expect(headingsOf(page)).toHaveCount(4);
  await reopen(page);
  await expect(page.getByRole("heading", { level: 3, name: "Waiting", exact: true })).toHaveCount(1);
  await context.close();
});

test("E2E-11: a failed rename or remove changes nothing", async ({ browser }) => {
  dbReset();
  const { context, page } = await newOwnerContext(browser, 1280);
  await openTasks(page, 1280);
  dbBreak();
  await btn(itemOf(page, "Done"), "Rename").click();
  await fieldOf(page).fill("Finished");
  await btn(screenOf(page), "Save").click();
  await expect(screenOf(page).getByRole("alert").filter({ hasText: "The column could not be saved. Try again." })).toBeVisible();
  await expect(fieldOf(page)).toHaveValue("Finished");
  await btn(screenOf(page), "Cancel").click();
  await btn(itemOf(page, "Done"), "Remove").click();
  await btn(page, "Confirm remove").click();
  await expect(screenOf(page).getByRole("alert").filter({ hasText: "The column could not be removed. Try again." })).toBeVisible();
  await seeNames(page, DEFAULT_NAMES);
  dbFix();
  await reopen(page);
  await seeNames(page, DEFAULT_NAMES);
  await context.close();
});

test("E2E-12: a double click on Save adds the column once", async ({ browser, request }) => {
  dbReset();
  const { context, page } = await newOwnerContext(browser, 1280);
  await openTasks(page, 1280);
  await btn(screenOf(page), "Add column").click();
  await fieldOf(page).fill("Waiting");
  await btn(screenOf(page), "Save").click({ clickCount: 2 });
  await expect(headingsOf(page).filter({ hasText: "Waiting" })).toHaveCount(1);
  const names = await getNames(request);
  expect(names).toHaveLength(4);
  expect(names.filter((n) => n === "Waiting")).toHaveLength(1);
  await reopen(page);
  await expect(headingsOf(page)).toHaveCount(4);
  await context.close();
});

test("E2E-16: a board that cannot be loaded shows only the failure and the panel stays usable", async ({ browser }) => {
  dbReset();
  const { context, page } = await newOwnerContext(browser, 1280);
  await page.goto(PANEL);
  dbBreak();
  await btn(adminMenu(page), "Tasks").click();
  await expect(page.getByRole("alert").filter({ hasText: "The board could not be loaded." })).toBeVisible();
  await expect(btn(screenOf(page), "Add column")).toHaveCount(0);
  await expect(screenOf(page).getByText("No columns yet")).toHaveCount(0);
  await expect(listOf(page).getByRole("listitem")).toHaveCount(0);
  await expect(btn(page, "Sign out")).toBeVisible();
  await expect(adminMenu(page).getByRole("button")).toHaveCount(10);
  dbFix();
  await btn(adminMenu(page), "Overview").click();
  await btn(adminMenu(page), "Tasks").click();
  await seeNames(page, DEFAULT_NAMES);
  await context.close();
});

test("E2E-18: Tasks is the last menu item and the last Overview card, on a wide and a narrow screen", async ({ browser }) => {
  dbReset();
  const { context, page } = await newOwnerContext(browser, 1280);
  await page.goto(PANEL);
  await expect(adminMenu(page).getByRole("button")).toHaveText([
    "Overview",
    "Profile",
    "Experience",
    "Projects",
    "Certifications",
    "Tech stack",
    "Posts",
    "Images",
    "Knowledge base",
    "Tasks",
  ].map((label) => new RegExp("^" + label)));
  const cards = page.getByRole("list", { name: "Section overview" }).getByRole("listitem");
  await expect(cards).toHaveCount(9);
  const last = cards.last();
  await expect(last.getByRole("heading", { level: 3, name: "Tasks", exact: true })).toBeVisible();
  await expect(last).toContainText("Your to-dos on a board of columns.");
  await expect(last).not.toContainText("Entries:");
  await btn(last, "Open Tasks").click();
  await expect(screenOf(page)).toBeVisible();
  await expect(screenOf(page).getByRole("heading", { level: 2, name: "Tasks", exact: true })).toBeVisible();
  await context.close();

  const narrow = await newOwnerContext(browser, 375);
  const phone = narrow.page;
  await phone.goto(PANEL);
  await expect(mainBar(phone).getByRole("button")).toHaveText(["Overview", "Profile", "Posts", "Images", "Menu"]);
  await btn(mainBar(phone), "Menu").click();
  const sheetButtons = sheetOf(phone).getByRole("navigation", { name: "Admin sections" }).getByRole("button");
  await expect(sheetButtons).toHaveCount(10);
  await expect(sheetButtons.last()).toHaveText(/^Tasks/);
  await btn(sheetOf(phone), "Tasks").click();
  await expect(sheetOf(phone)).toBeHidden();
  await expect(screenOf(phone)).toBeVisible();
  await narrow.context.close();
});

test("E2E-19: a 60 character name stays inside the screen at 375 in both themes", async ({ browser }) => {
  dbReset();
  const long = "W".repeat(60);
  const { context, page } = await newOwnerContext(browser, 375);
  await openTasks(page, 375);
  await addColumn(page, long);
  for (const theme of ["light", "dark"] as const) {
    await toTheme(page, theme);
    const heading = page.getByRole("heading", { level: 3, name: long, exact: true });
    await expect(heading).toBeVisible();
    expect(await pageWidth(page), theme + ": page width").toBeLessThanOrEqual(375);
    const box = await heading.evaluate((el) => ({ w: el.scrollWidth, cw: el.clientWidth, right: el.getBoundingClientRect().right }));
    expect(box.w, theme + ": heading scrollWidth").toBeLessThanOrEqual(box.cw);
    expect(box.right, theme + ": heading right edge").toBeLessThanOrEqual(375);
    expect(await contrastOf(heading), theme + ": contrast").toBeGreaterThanOrEqual(4.5);
    await btn(itemOf(page, long), "Rename").click();
    await expect(fieldOf(page)).toBeVisible();
    expect(await pageWidth(page), theme + ": page width with rename open").toBeLessThanOrEqual(375);
    await btn(screenOf(page), "Cancel").click();
  }
  await context.close();
});

test("E2E-15: no public page or script carries a column or the Tasks screen", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const created = await send(request, owner, "POST", API, { name: "Secret Column Beta" });
  expect(created.status).toBe(200);

  const pages: Record<string, Reply> = {};
  for (const url of ["/", "/blog/", "/rss.xml", "/sitemap.xml", "/robots.txt"]) {
    pages[url] = await send(request, null, "GET", url);
    expect([url, pages[url].status]).toEqual([url, 200]);
    expect([url, pages[url].text.includes("Secret Column Beta")]).toEqual([url, false]);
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
      for (const forbidden of ["/api/admin/tasks/", "Tasks board", "Add column"]) {
        expect([src, forbidden, script.text.includes(forbidden)]).toEqual([src, forbidden, false]);
      }
    }
  }
});

test("E2E-21: the task code stays in its own files and follows the route and style rules", async () => {
  const root = process.cwd();
  const grep = (pattern: string): string[] => {
    const run = spawnSync("git", ["grep", "-l", pattern, "--", "src"], { cwd: root, encoding: "utf8" });
    return run.stdout.split("\n").filter((line) => line !== "").sort();
  };
  expect(grep("@/lib/server/taskColumnStore")).toEqual(["src/app/api/admin/tasks/columns/route.ts"]);
  expect(grep("@/lib/admin/taskColumnsClient")).toEqual(["src/app/components/admin/useTaskBoard.ts", "src/lib/admin/taskStores.ts"]);
  expect(grep("components/admin/TaskBoard\\|./TaskBoard")).toEqual(["src/app/components/admin/AdminPanel.tsx"]);
  expect(grep('from "postgres"')).toEqual(["src/lib/server/database.ts"]);

  const files = [
    "src/lib/admin/taskColumns.ts",
    "src/lib/server/taskSql.ts",
    "src/lib/server/taskColumnStore.ts",
    "src/app/api/admin/tasks/columns/route.ts",
    "src/lib/admin/taskColumnsClient.ts",
    "src/app/components/admin/TaskBoard.tsx",
    ...MOVED_BOARD_FILES,
    "src/app/components/admin/taskBoard.module.css",
  ];
  for (const file of files) {
    const text = fs.readFileSync(path.join(root, file), "utf8");
    expect([file, "console.", text.includes("console.")]).toEqual([file, "console.", false]);
    expect([file, "process.env", text.includes("process.env")]).toEqual([file, "process.env", false]);
    expect([file, "dark:", text.includes("dark:")]).toEqual([file, "dark:", false]);
    expect([file, "hex", /#[0-9a-fA-F]{3,8}\b/.test(text)]).toEqual([file, "hex", false]);
    expect([file, "rgb(", text.includes("rgb(")]).toEqual([file, "rgb(", false]);
    expect([file, "hsl(", text.includes("hsl(")]).toEqual([file, "hsl(", false]);
  }

  const route = fs.readFileSync(path.join(root, "src/app/api/admin/tasks/columns/route.ts"), "utf8");
  const exported: string[] = [];
  const starts: { name: string; index: number }[] = [];
  const pattern = /^export (?:async function (\w+)|const (\w+))/gm;
  for (let m = pattern.exec(route); m !== null; m = pattern.exec(route)) {
    const name = m[1] ?? m[2];
    exported.push(name);
    starts.push({ name, index: m.index });
  }
  expect([...exported].sort()).toEqual(["DELETE", "GET", "POST", "PUT", "dynamic"]);
  expect(route).toMatch(/export const dynamic = "force-dynamic"/);
  starts.forEach((start, i) => {
    if (start.name === "dynamic") return;
    const end = i + 1 < starts.length ? starts[i + 1].index : route.length;
    const body = route.slice(start.index, end);
    const refusalAt = body.indexOf("refusal()");
    expect([start.name, refusalAt >= 0]).toEqual([start.name, true]);
    const json = body.indexOf("request.json()");
    if (json >= 0) expect([start.name, refusalAt < json]).toEqual([start.name, true]);
    const svc = body.indexOf("service.");
    if (svc >= 0) expect([start.name, refusalAt < svc]).toEqual([start.name, true]);
  });
});

test("E2E-22: the docs name the route, the tables and the screen", async () => {
  const root = process.cwd();
  const claude = fs.readFileSync(path.join(root, "CLAUDE.md"), "utf8");
  const reference = fs.readFileSync(path.join(root, "Reference.md"), "utf8");
  const line = claude.split("\n").find((l) => l.includes("/api/admin/tasks/columns/") && l.includes("src/app/api/admin/tasks/columns/route.ts"));
  expect(line, "a CLAUDE.md line names the route and its file").toBeDefined();
  expect(claude).toContain("task_columns");
  expect(claude).toContain("task_board");
  expect(reference).toContain("TaskBoard");
  expect(reference).toContain("taskColumnStore");
});
