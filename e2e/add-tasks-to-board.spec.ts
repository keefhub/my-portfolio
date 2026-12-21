import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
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

test("E2E-08: the owner's task requests follow the wire table", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const all: Reply[] = [];
  const call = async (method: string, url: string, data?: unknown, raw?: string): Promise<Reply> => {
    const reply = await send(request, owner, method, url, data, raw);
    all.push(reply);
    return reply;
  };

  // (1)
  const { TODO, PROG } = await columnIds(request, owner);
  const empty = await call("GET", API);
  expect([empty.status, empty.json]).toEqual([200, { tasks: [] }]);

  // (2)
  const first = await call("POST", API, {
    columnId: TODO,
    title: "  Renew passport  ",
    description: "Book the **appointment** first",
    priority: "high",
    dueDate: "2026-12-20",
  });
  expect(first.status).toBe(200);
  const firstTask = taskOf(first);
  expect(firstTask.title).toBe("Renew passport");
  expect(firstTask.description).toBe("Book the **appointment** first");
  expect(firstTask.priority).toBe("high");
  expect(firstTask.dueDate).toBe("2026-12-20");
  expect(firstTask.columnId).toBe(TODO);
  expect(firstTask.id).toMatch(UUID);

  // (3)
  const second = await call("POST", API, {
    columnId: PROG,
    title: "Water the pothos",
    description: "",
    priority: "medium",
    dueDate: null,
  });
  expect(second.status).toBe(200);
  expect(taskOf(second).dueDate).toBeNull();
  const secondTask = taskOf(second);

  // (4)
  const valid = { columnId: TODO, title: "Valid", description: "", priority: "medium", dueDate: null as string | null };
  const refusals: { body?: unknown; raw?: string; error: string }[] = [
    { body: { ...valid, title: "   " }, error: "title-required" },
    { body: { ...valid, title: "x".repeat(201) }, error: "title-too-long" },
    { body: { ...valid, description: "d".repeat(10001) }, error: "description-too-long" },
    { body: { ...valid, dueDate: "2026-02-31" }, error: "due-invalid" },
    { body: { ...valid, dueDate: "31 Feb 2026" }, error: "due-invalid" },
    { body: { ...valid, dueDate: "" }, error: "due-invalid" },
    { body: { ...valid, title: "a\u0000b" }, error: "bad-character" },
    { body: { ...valid, description: "a\u0000b" }, error: "bad-character" },
    { body: { ...valid, priority: "critical" }, error: "invalid" },
    { body: (({ dueDate, ...rest }) => (void dueDate, rest))(valid), error: "invalid" },
    { body: { ...valid, tag: "x" }, error: "invalid" },
    { body: { ...valid, columnId: "not-a-uuid" }, error: "invalid" },
    { body: { ...valid, title: 5 }, error: "invalid" },
    { raw: "not json", error: "invalid" },
  ];
  for (const refusal of refusals) {
    const reply = await call("POST", API, refusal.body, refusal.raw);
    expect([reply.status, reply.json]).toEqual([400, { error: refusal.error }]);
  }
  const afterRefusals = await call("GET", API);
  expect(tasksOf(afterRefusals)).toEqual([firstTask, secondTask]);

  // (5)
  const big = await call("POST", API, {
    columnId: TODO,
    title: "x".repeat(200),
    description: "d".repeat(10000),
    priority: "low",
    dueDate: "2027-02-28",
  });
  expect(big.status).toBe(200);
  expect(Array.from(taskOf(big).title).length).toBe(200);
  expect(taskOf(big).description.length).toBe(10000);
  const emoji = await call("POST", API, { ...valid, title: "😀".repeat(200) });
  expect(emoji.status).toBe(200);
  expect(Array.from(taskOf(emoji).title).length).toBe(200);
  const dup = await call("POST", API, { ...valid, title: "Renew passport", description: "   " });
  expect(dup.status).toBe(200);
  expect(taskOf(dup).description).toBe("");
  const lost = await call("POST", API, { ...valid, columnId: GONE });
  expect([lost.status, lost.json]).toEqual([404, { error: "column-not-found" }]);
  const listed = await call("GET", API);
  const listedTasks = tasksOf(listed);
  expect(listedTasks.map((t) => t.id)).toEqual([
    firstTask.id,
    secondTask.id,
    taskOf(big).id,
    taskOf(emoji).id,
    taskOf(dup).id,
  ]);
  const renewals = listedTasks.filter((t) => t.title === "Renew passport");
  expect(renewals).toHaveLength(2);
  expect(renewals[0].id).not.toBe(renewals[1].id);

  // (6)
  const change = { title: "Renew passport and visa", description: "Bring the *old* passport", priority: "urgent", dueDate: "2027-01-05" };
  for (let i = 0; i < 2; i++) {
    const put = await call("PUT", API + "?id=" + firstTask.id, change);
    expect(put.status).toBe(200);
    expect(taskOf(put).id).toBe(firstTask.id);
    expect(taskOf(put).columnId).toBe(TODO);
    expect(taskOf(put)).toEqual({ ...change, id: firstTask.id, columnId: TODO, points: null, finishedOn: null });
  }
  const afterChange = tasksOf(await call("GET", API));
  expect(afterChange[0].id).toBe(firstTask.id);
  expect(afterChange.slice(1)).toEqual(listedTasks.slice(1));

  // (7)
  const clear = { title: "Renew passport and visa", description: "", priority: "urgent", dueDate: null };
  const cleared = await call("PUT", API + "?id=" + firstTask.id, clear);
  expect(cleared.status).toBe(200);
  expect(taskOf(cleared).description).toBe("");
  expect(taskOf(cleared).dueDate).toBeNull();
  const afterClear = tasksOf(await call("GET", API));
  const goneId = await call("PUT", API + "?id=" + GONE, clear);
  expect([goneId.status, goneId.json]).toEqual([404, { error: "not-found" }]);
  const noId = await call("PUT", API, clear);
  expect([noId.status, noId.json]).toEqual([400, { error: "invalid" }]);
  const badId = await call("PUT", API + "?id=not-a-uuid", clear);
  expect([badId.status, badId.json]).toEqual([400, { error: "invalid" }]);
  const extra = await call("PUT", API + "?id=" + firstTask.id, { ...clear, columnId: PROG });
  expect([extra.status, extra.json]).toEqual([400, { error: "invalid" }]);
  const blank = await call("PUT", API + "?id=" + firstTask.id, { ...clear, title: "   " });
  expect([blank.status, blank.json]).toEqual([400, { error: "title-required" }]);
  expect(tasksOf(await call("GET", API))).toEqual(afterClear);

  // (8)
  const removed = await send(request, owner, "PATCH", API + "?id=" + firstTask.id);
  expect(removed.status).toBe(405);
  expect(tasksOf(await call("GET", API))).toEqual(afterClear);

  for (const reply of all) expect(reply.headers["cache-control"]).toBe("no-store");
});

test("E2E-14: a visitor or another account gets nothing and changes nothing", async ({ request, browser, baseURL }) => {
  dbReset();
  const owner = await ownerCookie();
  const other = await otherCookie();
  const { TODO } = await columnIds(request, owner);
  const task = await postTask(request, owner, TODO, "Renew passport", "Book the **appointment** first", "high", "2026-12-20");
  const before = JSON.stringify(readDbFile().tasks);

  const who: { label: string; cookie: string | null; status: number; error: string }[] = [
    { label: "none", cookie: null, status: 401, error: "not-signed-in" },
    { label: "other", cookie: other, status: 403, error: "not-allowed" },
  ];
  const leaks = (reply: Reply): void => {
    for (const secret of ["Renew passport", "appointment", task.id]) expect(reply.text).not.toContain(secret);
    expect(reply.headers["cache-control"]).toBe("no-store");
  };
  const changeBody = { title: "Hacked", description: "", priority: "low", dueDate: null };
  for (const w of who) {
    const requests: Promise<Reply>[] = [
      send(request, w.cookie, "GET", API),
      send(request, w.cookie, "POST", API, { columnId: TODO, title: "Intruder", description: "", priority: "medium", dueDate: null }),
      send(request, w.cookie, "PUT", API + "?id=" + task.id, changeBody),
      send(request, w.cookie, "PUT", API + "?id=" + GONE, changeBody),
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

  expect(JSON.stringify(readDbFile().tasks)).toBe(before);

  await expectPanelRefusal(browser, baseURL, null, "Sign in with Google");
  await expectPanelRefusal(browser, baseURL, await tokenOf(OTHER()), "This account is not allowed to use the admin panel.");
});

async function expectPanelRefusal(browser: Browser, baseURL: string | undefined, token: string | null, message: string): Promise<void> {
  const context = await browser.newContext({ baseURL });
  if (token !== null) await context.addCookies([{ name: SESSION_COOKIE, value: token, url: baseURL ?? "http://localhost:3100" }]);
  const page = await context.newPage();
  await page.goto(PANEL);
  await expect(page.getByText(message).first()).toBeVisible();
  expect(await page.locator("body").innerText()).not.toContain("Renew passport");
  await context.close();
}

test("E2E-18: the migration is safe and matches the first-use statements", async () => {
  const dir = path.join(process.cwd(), "supabase", "migrations");
  const files = fs.readdirSync(dir).filter((name) => /^\d{14}_tasks\.sql$/.test(name));
  expect(files).toHaveLength(1);
  expect(files[0] > "20261208000000_task_columns.sql").toBe(true);

  const text = fs.readFileSync(path.join(dir, files[0]), "utf8");
  const lower = text.toLowerCase();
  expect(lower).toContain("create table if not exists tasks");
  expect(lower).toContain("references task_columns (id) on delete restrict");
  expect(lower).toContain("create index if not exists tasks_column_id");
  expect(lower.split("enable row level security")).toHaveLength(2);

  const code = text
    .split("\n")
    .filter((line) => !line.trim().startsWith("--"))
    .join("\n")
    .toLowerCase()
    .split("on delete restrict")
    .join("");
  for (const word of ["drop ", "delete ", "truncate", "insert ", "create extension", "cascade"]) {
    expect(code, word).not.toContain(word);
  }

  const collapse = (value: string): string => value.replace(/\s+/g, " ").trim();
  const source = collapse(fs.readFileSync(path.join(process.cwd(), "src", "lib", "server", "taskSql.ts"), "utf8"));
  const statements = collapse(
    text
      .split("\n")
      .filter((line) => !line.trim().startsWith("--"))
      .join("\n"),
  )
    .split(";")
    .map((s) => s.trim())
    .filter((s) => s !== "");
  expect(statements).toHaveLength(3);
  for (const statement of statements) expect(source, statement).toContain(statement);

  const columnsMigration = collapse(
    fs
      .readFileSync(path.join(dir, "20261208000000_task_columns.sql"), "utf8")
      .split("\n")
      .filter((line) => !line.trim().startsWith("--"))
      .join("\n"),
  )
    .split(";")
    .map((s) => s.trim())
    .filter((s) => s !== "");
  expect(columnsMigration).toHaveLength(5);
  for (const statement of columnsMigration) expect(source, statement).toContain(statement);
});

test("E2E-21: a failure in the task storage reaches no other route", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const { TODO } = await columnIds(request, owner);
  dbMark();
  const get = await send(request, owner, "GET", API);
  expect([get.status, get.json]).toEqual([503, { error: "unavailable" }]);
  const post = await send(request, owner, "POST", API, { columnId: TODO, title: "Renew passport", description: "", priority: "medium", dueDate: null });
  expect([post.status, post.json]).toEqual([503, { error: "unavailable" }]);
  const notes = await send(request, owner, "GET", NOTES_API);
  expect([notes.status, notes.json]).toEqual([200, { notes: [] }]);
  const none = await send(request, null, "GET", API);
  expect(none.status).toBe(401);
  dbUnmark();
  const fixed = await send(request, owner, "GET", API);
  expect([fixed.status, fixed.json]).toEqual([200, { tasks: [] }]);
});

test("E2E-12: a column that holds tasks cannot be removed", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const { TODO, PROG, DONE } = await columnIds(request, owner);
  const first = await postTask(request, owner, TODO, "Renew passport", "", "medium", null);
  const second = await postTask(request, owner, TODO, "Water the pothos", "", "medium", null);
  const namesOf = (reply: Reply): string[] => (reply.json as { columns: Column[] }).columns.map((c) => c.name);

  const del1 = await send(request, owner, "DELETE", COLUMNS + "?id=" + TODO);
  const del2 = await send(request, owner, "DELETE", COLUMNS + "?id=" + TODO);
  expect([del1.status, del1.json]).toEqual([409, { error: "has-tasks" }]);
  expect([del2.status, del2.json]).toEqual([409, { error: "has-tasks" }]);

  const afterRefusal = await send(request, owner, "GET", COLUMNS);
  expect(namesOf(afterRefusal)).toEqual(["To do", "In progress", "Done"]);
  const list = await send(request, owner, "GET", API);
  expect(tasksOf(list).map((t) => t.id)).toEqual([first.id, second.id]);

  const delDone = await send(request, owner, "DELETE", COLUMNS + "?id=" + DONE);
  expect([delDone.status, delDone.json]).toEqual([200, { deleted: true }]);
  const delGone = await send(request, owner, "DELETE", COLUMNS + "?id=" + GONE);
  expect([delGone.status, delGone.json]).toEqual([404, { error: "not-found" }]);
  const afterDone = await send(request, owner, "GET", COLUMNS);
  expect(namesOf(afterDone)).toEqual(["To do", "In progress"]);

  const anon = await send(request, null, "DELETE", COLUMNS + "?id=" + PROG);
  expect([anon.status, anon.json]).toEqual([401, { error: "not-signed-in" }]);
  const last = await send(request, owner, "GET", COLUMNS);
  expect(namesOf(last)).toHaveLength(2);
});


// ---- Browser rows (Step 3) ----

const baseUrlOf = (): string => String(test.info().project.use.baseURL ?? "http://localhost:3100");
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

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
const formOf = (page: Page, label: "New task" | "Change task"): Locator =>
  label === "New task" ? page.getByRole("dialog", { name: "Add task", exact: true }) : screenOf(page).getByRole("form", { name: label });
const titleOf = (form: Locator): Locator => form.getByLabel("Title", { exact: true });
const descriptionOf = (form: Locator): Locator => form.getByLabel("Description", { exact: true });
const priorityOf = (form: Locator): Locator => form.getByLabel("Priority", { exact: true });
const dateButtonOf = (form: Locator): Locator => form.getByRole("button", { name: /^Due date/ });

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

// A copy of `contrastOf` in e2e/task-board-columns.spec.ts (it is not exported there).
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

async function openAddForm(page: Page, column: string): Promise<Locator> {
  await closeOpenTask(page);
  await btn(itemOf(page, column), "Add task").click();
  const form = formOf(page, "New task");
  await expect(form).toBeVisible();
  return form;
}
async function openChangeForm(page: Page, column: string, title: string): Promise<Locator> {
  await btn(tasksIn(page, column), title).click();
  await btn(detailsOf(page, column), "Edit task").click();
  const form = formOf(page, "Change task");
  await expect(form).toBeVisible();
  return form;
}

test("E2E-01: the owner adds a task with every field and it is kept", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const { TODO } = await columnIds(request, owner);
  await postTask(request, owner, TODO, "Buy milk", "", "medium", null);
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  await openTasks(page, 1280);
  const form = await openAddForm(page, "To do");
  await titleOf(form).fill("Renew passport");
  await descriptionOf(form).fill("Book the **appointment** first");
  await priorityOf(form).selectOption({ label: "High" });
  await chooseDate(page, form, "2026-12-20");
  await btn(form, "Save task").click();
  await expect(screenOf(page).getByText("Task added")).toBeVisible();
  await expect(formOf(page, "New task")).toHaveCount(0);
  await expect(cardButtons(page, "To do")).toHaveText(["Buy milk", "Renew passport"]);
  const cards = cardsIn(page, "To do");
  await expect(cards.nth(1)).toContainText("High");
  await expect(cards.nth(1)).toContainText("Due 20 Dec 2026");
  await expect(cards.nth(0)).toContainText("Medium");
  await expect(cards.nth(0)).not.toContainText("Due");
  await expect(tasksIn(page, "In progress")).toHaveCount(0);
  await expect(tasksIn(page, "Done")).toHaveCount(0);
  await reopen(page);
  await expect(cardButtons(page, "To do")).toHaveText(["Buy milk", "Renew passport"]);
  await btn(tasksIn(page, "To do"), "Renew passport").click();
  const group = detailsOf(page, "To do");
  await expect(group.getByRole("heading", { level: 4, name: "Renew passport", exact: true })).toBeVisible();
  await expect(group.getByText("Priority: High", { exact: true })).toBeVisible();
  await expect(group.getByText("Due: 20 Dec 2026", { exact: true })).toBeVisible();
  await expect(group.getByRole("region", { name: "Description" }).locator("strong")).toHaveText("appointment");
  const listed = tasksOf(await send(request, owner, "GET", API));
  expect(listed).toHaveLength(2);
  expect(listed[1]).toEqual({
    id: expect.stringMatching(UUID),
    columnId: TODO,
    title: "Renew passport",
    description: "Book the **appointment** first",
    priority: "high",
    dueDate: "2026-12-20",
    points: null,
    finishedOn: null,
  });
  await context.close();
});

test("E2E-02: a task added with only a title gets the defaults", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const { PROG } = await columnIds(request, owner);
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  await openTasks(page, 1280);
  const form = await openAddForm(page, "In progress");
  await titleOf(form).fill("Water the pothos");
  await btn(form, "Save task").click();
  await expect(cardButtons(page, "In progress")).toHaveText(["Water the pothos"]);
  await expect(cardsIn(page, "In progress").first()).toContainText("Medium");
  await expect(cardsIn(page, "In progress").first()).not.toContainText("Due");
  await expect(tasksIn(page, "To do")).toHaveCount(0);
  await expect(tasksIn(page, "Done")).toHaveCount(0);
  await reopen(page);
  await expect(cardButtons(page, "In progress")).toHaveText(["Water the pothos"]);
  await expect(tasksIn(page, "To do")).toHaveCount(0);
  await expect(tasksIn(page, "Done")).toHaveCount(0);
  await btn(tasksIn(page, "In progress"), "Water the pothos").click();
  const group = detailsOf(page, "In progress");
  await expect(group.getByText("Priority: Medium", { exact: true })).toBeVisible();
  await expect(group.getByText("No due date", { exact: true })).toBeVisible();
  await expect(group.getByRole("region", { name: "Description" })).toContainText("No description");
  const listed = tasksOf(await send(request, owner, "GET", API));
  expect(listed).toHaveLength(1);
  expect(listed[0].columnId).toBe(PROG);
  expect(listed[0].priority).toBe("medium");
  expect(listed[0].description).toBe("");
  expect(listed[0].dueDate).toBeNull();
  await context.close();
});

test("E2E-03: the owner changes a task and it keeps its place", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const { TODO, PROG } = await columnIds(request, owner);
  await postTask(request, owner, TODO, "Renew passport", "Book the **appointment** first", "high", "2026-12-20");
  await postTask(request, owner, TODO, "Water the pothos", "", "medium", null);
  await postTask(request, owner, PROG, "Call the bank", "Ask about **fees**", "low", "2027-03-01");
  const copyA = tasksOf(await send(request, owner, "GET", API));
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  await openTasks(page, 1280);
  await btn(tasksIn(page, "To do"), "Renew passport").click();
  await btn(detailsOf(page, "To do"), "Edit task").click();
  const form = formOf(page, "Change task");
  await expect(titleOf(form)).toHaveValue("Renew passport");
  await expect(descriptionOf(form)).toHaveValue("Book the **appointment** first");
  await expect(priorityOf(form)).toHaveValue("high");
  await expect(dateButtonOf(form)).toContainText("20 Dec 2026");
  await titleOf(form).fill("Renew passport and visa");
  await descriptionOf(form).fill("Bring the *old* passport");
  await priorityOf(form).selectOption({ label: "Urgent" });
  await chooseDate(page, form, "2027-01-05");
  await btn(form, "Save task").click();
  await expect(screenOf(page).getByText("Task saved")).toBeVisible();
  await expect(formOf(page, "Change task")).toHaveCount(0);
  await expect(detailsOf(page, "To do").getByRole("heading", { level: 4, name: "Renew passport and visa", exact: true })).toBeVisible();
  await expect(cardButtons(page, "To do")).toHaveText(["Renew passport and visa", "Water the pothos"]);
  await expect(cardsIn(page, "To do").first()).toContainText("Urgent");
  await expect(cardsIn(page, "To do").first()).toContainText("Due 5 Jan 2027");
  await reopen(page);
  await expect(cardButtons(page, "To do")).toHaveText(["Renew passport and visa", "Water the pothos"]);
  await btn(tasksIn(page, "To do"), "Renew passport and visa").click();
  const group = detailsOf(page, "To do");
  await expect(group.getByText("Priority: Urgent", { exact: true })).toBeVisible();
  await expect(group.getByText("Due: 5 Jan 2027", { exact: true })).toBeVisible();
  await expect(group.getByRole("region", { name: "Description" }).locator("em")).toHaveText("old");
  const copyB = tasksOf(await send(request, owner, "GET", API));
  expect(copyB[0].id).toBe(copyA[0].id);
  expect(copyB[0].columnId).toBe(copyA[0].columnId);
  expect(copyB[0].title).toBe("Renew passport and visa");
  expect(copyB[0].description).toBe("Bring the *old* passport");
  expect(copyB[0].priority).toBe("urgent");
  expect(copyB[0].dueDate).toBe("2027-01-05");
  expect(copyB[1]).toEqual(copyA[1]);
  expect(copyB[2]).toEqual(copyA[2]);
  await context.close();
});

test("E2E-04: the owner clears a due date and a description", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const { TODO } = await columnIds(request, owner);
  await postTask(request, owner, TODO, "Renew passport", "Book the **appointment** first", "high", "2026-12-20");
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  await openTasks(page, 1280);
  const form = await openChangeForm(page, "To do", "Renew passport");
  await btn(form, "Clear due date").click();
  await expect(btn(form, "Clear due date")).toHaveCount(0);
  await expect(dateButtonOf(form)).toContainText("Choose a date");
  await descriptionOf(form).fill("");
  await btn(form, "Save task").click();
  await expect(screenOf(page).getByText("Task saved")).toBeVisible();
  const group = detailsOf(page, "To do");
  await expect(group.getByText("No due date", { exact: true })).toBeVisible();
  await expect(group.getByRole("region", { name: "Description" })).toContainText("No description");
  await expect(cardsIn(page, "To do").first()).not.toContainText("Due");
  await reopen(page);
  await btn(tasksIn(page, "To do"), "Renew passport").click();
  await expect(detailsOf(page, "To do").getByText("No due date", { exact: true })).toBeVisible();
  await expect(detailsOf(page, "To do").getByRole("region", { name: "Description" })).toContainText("No description");
  await expect(cardsIn(page, "To do").first()).not.toContainText("Due");
  const addForm = await openAddForm(page, "To do");
  await expect(btn(addForm, "Clear due date")).toHaveCount(0);
  const listed = tasksOf(await send(request, owner, "GET", API));
  expect(listed[0].description).toBe("");
  expect(listed[0].dueDate).toBeNull();
  await context.close();
});

test("E2E-05: a refused new task keeps what was typed and stores nothing", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const { TODO } = await columnIds(request, owner);
  await postTask(request, owner, TODO, "Renew passport", "", "medium", null);
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  await openTasks(page, 1280);
  const form = await openAddForm(page, "To do");
  await titleOf(form).fill("   ");
  await btn(form, "Save task").click();
  await expect(form.getByRole("alert")).toHaveText("A task needs a title.");
  await expect(form).toBeVisible();
  await expect(titleOf(form)).toHaveValue("   ");
  await expect(cardButtons(page, "To do")).toHaveText(["Renew passport"]);
  const long = "x".repeat(201);
  await titleOf(form).fill(long);
  await btn(form, "Save task").click();
  await expect(form.getByRole("alert")).toHaveText("A task title can have at most 200 characters.");
  await expect(form).toBeVisible();
  await expect(titleOf(form)).toHaveValue(long);
  await expect(cardButtons(page, "To do")).toHaveText(["Renew passport"]);
  const bigText = "d".repeat(10001);
  await titleOf(form).fill("Valid title");
  await descriptionOf(form).fill(bigText);
  await priorityOf(form).selectOption({ label: "High" });
  await btn(form, "Save task").click();
  await expect(form.getByRole("alert")).toHaveText("A description can have at most 10000 characters.");
  await expect(form).toBeVisible();
  await expect(titleOf(form)).toHaveValue("Valid title");
  await expect(descriptionOf(form)).toHaveValue(bigText);
  await expect(priorityOf(form)).toHaveValue("high");
  await expect(cardButtons(page, "To do")).toHaveText(["Renew passport"]);
  await btn(form, "Cancel").click();
  await reopen(page);
  await expect(cardButtons(page, "To do")).toHaveText(["Renew passport"]);
  expect(tasksOf(await send(request, owner, "GET", API))).toHaveLength(1);
  await context.close();
});

test("E2E-06: a refused change keeps what was typed and changes nothing", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const { TODO } = await columnIds(request, owner);
  await postTask(request, owner, TODO, "Renew passport", "Book the **appointment** first", "high", "2026-12-20");
  const copyA = tasksOf(await send(request, owner, "GET", API));
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  await openTasks(page, 1280);
  const form = await openChangeForm(page, "To do", "Renew passport");
  await titleOf(form).fill("   ");
  await btn(form, "Save task").click();
  await expect(form.getByRole("alert")).toHaveText("A task needs a title.");
  await expect(form).toBeVisible();
  await expect(titleOf(form)).toHaveValue("   ");
  const long = "x".repeat(201);
  await titleOf(form).fill(long);
  await btn(form, "Save task").click();
  await expect(form.getByRole("alert")).toHaveText("A task title can have at most 200 characters.");
  await expect(form).toBeVisible();
  await expect(titleOf(form)).toHaveValue(long);
  const bigText = "d".repeat(10001);
  await titleOf(form).fill("Renew passport");
  await descriptionOf(form).fill(bigText);
  await btn(form, "Save task").click();
  await expect(form.getByRole("alert")).toHaveText("A description can have at most 10000 characters.");
  await expect(form).toBeVisible();
  await expect(titleOf(form)).toHaveValue("Renew passport");
  await expect(descriptionOf(form)).toHaveValue(bigText);
  await btn(form, "Cancel").click();
  await expect(btn(tasksIn(page, "To do"), "Renew passport")).toBeVisible();
  await expect(cardsIn(page, "To do").first()).toContainText("High");
  await expect(cardsIn(page, "To do").first()).toContainText("Due 20 Dec 2026");
  await reopen(page);
  const copyB = tasksOf(await send(request, owner, "GET", API));
  expect(copyB).toEqual(copyA);
  await context.close();
});

test("E2E-07: a due date the server refuses is shown next to the date and nothing changes", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const { TODO } = await columnIds(request, owner);
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  await openTasks(page, 1280);
  const refuse = async (route: import("@playwright/test").Route): Promise<void> => {
    const method = route.request().method();
    if (method === "POST" || method === "PUT") {
      await route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: "due-invalid" }) });
    } else {
      await route.fallback();
    }
  };
  const pattern = /\/api\/admin\/tasks\/(\?.*)?$/;
  await page.route(pattern, refuse);
  const form = await openAddForm(page, "To do");
  await titleOf(form).fill("Renew passport");
  await chooseDate(page, form, "2026-12-20");
  await btn(form, "Save task").click();
  await expect(form.getByRole("alert").filter({ hasText: "Choose a real date for the due date." })).toBeVisible();
  await expect(form).toBeVisible();
  await expect(titleOf(form)).toHaveValue("Renew passport");
  await expect(dateButtonOf(form)).toContainText("20 Dec 2026");
  await btn(form, "Cancel").click();
  await page.unroute(pattern, refuse);

  await postTask(request, owner, TODO, "Renew passport", "", "medium", null);
  await reopen(page);
  await page.route(pattern, refuse);
  const change = await openChangeForm(page, "To do", "Renew passport");
  await titleOf(change).fill("Renew passport and visa");
  await btn(change, "Save task").click();
  await expect(change.getByRole("alert").filter({ hasText: "Choose a real date for the due date." })).toBeVisible();
  await expect(change).toBeVisible();
  await expect(titleOf(change)).toHaveValue("Renew passport and visa");
  await page.unroute(pattern, refuse);
  const listed = tasksOf(await send(request, owner, "GET", API));
  expect(listed.map((t) => t.title)).toEqual(["Renew passport"]);
  await context.close();
});

test("E2E-09: a failed add keeps the form and a retry works", async ({ browser, request }) => {
  dbReset();
  void request;
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  await openTasks(page, 1280);
  const form = await openAddForm(page, "To do");
  await titleOf(form).fill("Renew passport");
  await descriptionOf(form).fill("Book the **appointment** first");
  await priorityOf(form).selectOption({ label: "High" });
  await chooseDate(page, form, "2026-12-20");
  dbBreak();
  await btn(form, "Save task").click();
  await expect(form.getByRole("alert").filter({ hasText: "The task could not be saved. Try again." })).toBeVisible();
  await expect(form).toBeVisible();
  await expect(titleOf(form)).toHaveValue("Renew passport");
  await expect(descriptionOf(form)).toHaveValue("Book the **appointment** first");
  await expect(priorityOf(form)).toHaveValue("high");
  await expect(dateButtonOf(form)).toContainText("20 Dec 2026");
  await expect(tasksIn(page, "To do")).toHaveCount(0);
  dbFix();
  await btn(form, "Save task").click();
  await expect(screenOf(page).getByText("Task added")).toBeVisible();
  await expect(cardButtons(page, "To do")).toHaveText(["Renew passport"]);
  await reopen(page);
  await expect(cardButtons(page, "To do")).toHaveText(["Renew passport"]);
  await context.close();
});

test("E2E-10: a failed change keeps the form and the card as they were", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const { TODO } = await columnIds(request, owner);
  await postTask(request, owner, TODO, "Renew passport", "Book the **appointment** first", "high", "2026-12-20");
  const copyA = tasksOf(await send(request, owner, "GET", API));
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  await openTasks(page, 1280);
  const form = await openChangeForm(page, "To do", "Renew passport");
  await titleOf(form).fill("Renew passport and visa");
  await descriptionOf(form).fill("Bring the *old* passport");
  await priorityOf(form).selectOption({ label: "Urgent" });
  await chooseDate(page, form, "2027-01-05");
  dbBreak();
  await btn(form, "Save task").click();
  await expect(form.getByRole("alert").filter({ hasText: "The task could not be saved. Try again." })).toBeVisible();
  await expect(form).toBeVisible();
  await expect(titleOf(form)).toHaveValue("Renew passport and visa");
  await expect(descriptionOf(form)).toHaveValue("Bring the *old* passport");
  await expect(priorityOf(form)).toHaveValue("urgent");
  await expect(dateButtonOf(form)).toContainText("5 Jan 2027");
  await expect(btn(tasksIn(page, "To do"), "Renew passport")).toBeVisible();
  await expect(cardsIn(page, "To do").first()).toContainText("High");
  await expect(cardsIn(page, "To do").first()).toContainText("Due 20 Dec 2026");
  dbFix();
  await btn(form, "Cancel").click();
  await reopen(page);
  await expect(btn(tasksIn(page, "To do"), "Renew passport")).toBeVisible();
  await expect(cardsIn(page, "To do").first()).toContainText("High");
  await expect(cardsIn(page, "To do").first()).toContainText("Due 20 Dec 2026");
  const copyB = tasksOf(await send(request, owner, "GET", API));
  expect(copyB).toEqual(copyA);
  await context.close();
});

test("E2E-11: a column that holds tasks is refused removal on the screen", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const { TODO } = await columnIds(request, owner);
  await postTask(request, owner, TODO, "Renew passport", "", "medium", null);
  await postTask(request, owner, TODO, "Water the pothos", "", "medium", null);
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  await openTasks(page, 1280);
  await btn(itemOf(page, "To do"), "Delete").click();
  await btn(page, "Confirm delete").click();
  await expect(
    screenOf(page).getByRole("alert").filter({ hasText: "This column still holds tasks. Move them to another column first." }),
  ).toBeVisible();
  await expect(page.getByRole("group", { name: "Confirm delete" })).toHaveCount(0);
  await expect(headingsOf(page)).toHaveText(["To do", "In progress", "Done"]);
  await expect(cardButtons(page, "To do")).toHaveText(["Renew passport", "Water the pothos"]);
  await expect(screenOf(page).getByText("Column deleted.")).toHaveCount(0);
  await reopen(page);
  await expect(headingsOf(page)).toHaveText(["To do", "In progress", "Done"]);
  await expect(cardButtons(page, "To do")).toHaveText(["Renew passport", "Water the pothos"]);
  await btn(itemOf(page, "Done"), "Delete").click();
  await btn(page, "Confirm delete").click();
  await expect(screenOf(page).getByText("Column deleted.")).toBeVisible();
  await expect(headingsOf(page)).toHaveText(["To do", "In progress"]);
  await context.close();
});

test("E2E-13: the task screens fit at 375 in both themes", async ({ browser, request }) => {
  dbReset();
  void request;
  const { context, page } = await newOwnerContext(browser, 375);
  await openTasks(page, 375);
  const now = new Date();
  const todayText = `${now.getUTCDate()} ${MONTHS[now.getUTCMonth()]} ${now.getUTCFullYear()}`;
  for (const theme of ["light", "dark"] as const) {
    await toTheme(page, theme);
    await expect(sheetOf(page)).toBeHidden();
    const form = await openAddForm(page, "To do");
    for (const label of ["Title", "Description", "Priority"]) {
      expect(await contrastOf(form.locator("label").filter({ hasText: new RegExp("^" + label) })), label).toBeGreaterThanOrEqual(4.5);
    }
    expect(await contrastOf(btn(form, "Save task"))).toBeGreaterThanOrEqual(4.5);
    const title = "W".repeat(190) + theme;
    await titleOf(form).fill(title);
    await descriptionOf(form).fill("Phone **bold** note");
    await priorityOf(form).selectOption({ label: "Urgent" });
    await dateButtonOf(form).click();
    await page.getByRole("dialog", { name: "Choose a date", exact: true }).locator('button[aria-current="date"]').click();
    expect(await pageWidth(page)).toBeLessThanOrEqual(375);
    await btn(form, "Save task").click();
    const card = cardsIn(page, "To do").filter({ has: page.getByRole("button", { name: title, exact: true }) });
    await expect(card).toBeVisible();
    expect(await pageWidth(page)).toBeLessThanOrEqual(375);
    const cardButton = btn(card, title);
    const box = await cardButton.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x + box!.width).toBeLessThanOrEqual(375);
    expect(await contrastOf(cardButton)).toBeGreaterThanOrEqual(4.5);
    expect(((await cardButton.textContent()) ?? "").startsWith("W".repeat(190))).toBe(true);
    await expect(card).toContainText("Urgent");
    await expect(card).toContainText("Due " + todayText);
    await cardButton.click();
    const group = detailsOf(page, "To do");
    await expect(group).toBeVisible();
    expect(await pageWidth(page)).toBeLessThanOrEqual(375);
    const headingBox = await group.getByRole("heading", { level: 4 }).boundingBox();
    expect(headingBox).not.toBeNull();
    expect(headingBox!.x + headingBox!.width).toBeLessThanOrEqual(375);
    await btn(group, "Edit task").click();
    const change = formOf(page, "Change task");
    await expect(change).toBeVisible();
    expect(await pageWidth(page)).toBeLessThanOrEqual(375);
    const changed = theme === "light" ? "Changed light" : "Changed dark";
    await titleOf(change).fill(changed);
    await btn(change, "Save task").click();
    await expect(btn(tasksIn(page, "To do"), changed)).toBeVisible();
  }
  await context.close();
});

test("E2E-16: a double tap on Save adds and changes once", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  await openTasks(page, 1280);
  const form = await openAddForm(page, "To do");
  await titleOf(form).fill("Water the pothos");
  await btn(form, "Save task").click({ clickCount: 2 });
  await expect(cardButtons(page, "To do")).toHaveCount(1);
  expect(tasksOf(await send(request, owner, "GET", API))).toHaveLength(1);
  const change = await openChangeForm(page, "To do", "Water the pothos");
  await titleOf(change).fill("Water the plants");
  await btn(change, "Save task").click({ clickCount: 2 });
  await expect(screenOf(page).getByText("Task saved")).toBeVisible();
  const afterChange = tasksOf(await send(request, owner, "GET", API));
  expect(afterChange.map((t) => t.title)).toEqual(["Water the plants"]);
  await reopen(page);
  await expect(cardButtons(page, "To do")).toHaveText(["Water the plants"]);
  await context.close();
});

test("E2E-17: tasks with the same title are separate tasks", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  await openTasks(page, 1280);
  for (const title of ["Water the pothos", "Water the pothos", "Renew passport"]) {
    const form = await openAddForm(page, "To do");
    await titleOf(form).fill(title);
    await btn(form, "Save task").click();
    await expect(formOf(page, "New task")).toHaveCount(0);
  }
  await expect(cardButtons(page, "To do")).toHaveText(["Water the pothos", "Water the pothos", "Renew passport"]);
  await cardButtons(page, "To do").nth(2).click();
  await btn(detailsOf(page, "To do"), "Edit task").click();
  const change = formOf(page, "Change task");
  await titleOf(change).fill("Water the pothos");
  await btn(change, "Save task").click();
  await expect(screenOf(page).getByText("Task saved")).toBeVisible();
  await expect(cardButtons(page, "To do")).toHaveText(["Water the pothos", "Water the pothos", "Water the pothos"]);
  const listed = tasksOf(await send(request, owner, "GET", API));
  expect(listed.map((t) => t.title)).toEqual(["Water the pothos", "Water the pothos", "Water the pothos"]);
  expect(new Set(listed.map((t) => t.id)).size).toBe(3);
  await context.close();
});

test("E2E-15: no public page or script carries a task or the Tasks screen", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const { TODO } = await columnIds(request, owner);
  const statusA = await send(request, owner, "GET", "/api/admin/publish/status/");
  await postTask(request, owner, TODO, "Secret Task Gamma", "Hidden Delta", "high", "2026-12-20");
  const statusB = await send(request, owner, "GET", "/api/admin/publish/status/");
  expect([statusA.status, statusB.status]).toEqual([200, 200]);
  expect(statusB.text).toBe(statusA.text);

  const pages: Record<string, Reply> = {};
  for (const url of ["/", "/blog/", "/rss.xml", "/sitemap.xml", "/robots.txt"]) {
    pages[url] = await send(request, null, "GET", url);
    expect([url, pages[url].status]).toEqual([url, 200]);
    for (const secret of ["Secret Task Gamma", "Hidden Delta"]) {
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
      for (const forbidden of ["/api/admin/tasks/", "Tasks board", "Add task", "Task details"]) {
        expect([src, forbidden, script.text.includes(forbidden)]).toEqual([src, forbidden, false]);
      }
    }
  }
});

test("E2E-19: the task code stays in its own files and follows the route and style rules", async () => {
  const root = process.cwd();
  const grep = (pattern: string, ...where: string[]): string[] => {
    const run = spawnSync("git", ["grep", "-l", ...(where.length > 0 ? ["-i"] : []), pattern, "--", ...(where.length > 0 ? where : ["src"])], {
      cwd: root,
      encoding: "utf8",
    });
    return run.stdout.split("\n").filter((line) => line !== "").sort();
  };
  expect(grep("@/lib/server/taskStore")).toEqual(["src/app/api/admin/tasks/route.ts", "src/lib/server/assistantBoard.ts", "src/lib/server/assistantTaskSummary.ts", "src/lib/server/dailyReminderStore.ts"]);
  expect(grep("@/lib/admin/tasksClient")).toEqual(["src/app/components/admin/useTaskBoard.ts", "src/lib/admin/taskStores.ts"]);
  expect(grep("@/lib/server/taskColumnStore")).toEqual(["src/app/api/admin/tasks/columns/route.ts", "src/lib/server/assistantBoard.ts", "src/lib/server/assistantTaskSummary.ts"]);
  expect(grep("@/lib/admin/taskColumnsClient")).toEqual(["src/app/components/admin/useTaskBoard.ts", "src/lib/admin/taskStores.ts"]);
  expect(grep("components/admin/TaskBoard\\|./TaskBoard")).toEqual(["src/app/components/admin/AdminPanel.tsx"]);
  expect(grep("./TaskForm\\|./TaskDetails")).toEqual(["src/app/components/admin/BoardColumn.tsx", "src/app/components/admin/TaskPanel.tsx", "src/app/components/admin/useTaskBoard.ts"]);
  expect(grep('from "postgres"')).toEqual(["src/lib/server/database.ts"]);
  expect(
    grep(
      "taskStore\\|tasksClient\\|/api/admin/tasks",
      "src/app/page.tsx",
      "src/app/blog",
      "src/app/rss.xml",
      "src/app/sitemap.ts",
      "src/app/robots.ts",
      "src/lib/server/keptRead.ts",
      "src/app/api/admin/publish",
    ),
  ).toEqual([]);

  const files = [
    "src/lib/admin/tasks.ts",
    "src/lib/server/taskSql.ts",
    "src/lib/server/taskStore.ts",
    "src/app/api/admin/tasks/route.ts",
    "src/lib/server/taskColumnStore.ts",
    "src/app/api/admin/tasks/columns/route.ts",
    "src/lib/admin/taskColumns.ts",
    "src/lib/admin/tasksClient.ts",
    "src/lib/admin/taskColumnsClient.ts",
    "src/app/components/admin/TaskForm.tsx",
    "src/app/components/admin/TaskDetails.tsx",
    "src/app/components/admin/TaskBoard.tsx", ...MOVED_BOARD_FILES,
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

  const route = fs.readFileSync(path.join(root, "src/app/api/admin/tasks/route.ts"), "utf8");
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

test("E2E-20: the docs name the route, the table and the components", async () => {
  const root = process.cwd();
  const claude = fs.readFileSync(path.join(root, "CLAUDE.md"), "utf8");
  const reference = fs.readFileSync(path.join(root, "Reference.md"), "utf8");
  const line = claude.split("\n").find((l) => l.includes("`/api/admin/tasks/`") && l.includes("src/app/api/admin/tasks/route.ts"));
  expect(line, "a CLAUDE.md line names the route and its file").toBeDefined();
  expect(claude).toContain("the `tasks` table");
  expect(reference).toContain("TaskForm");
  expect(reference).toContain("TaskDetails");
  expect(reference).toContain("taskStore");
});
