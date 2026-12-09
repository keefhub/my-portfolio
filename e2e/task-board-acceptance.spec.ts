import fs from "node:fs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";

// Intent acceptance for docs/requirements/task-board-intent.md. Every test goes through the running app
// (the built site served by `next start`, the stand-in database, search, answer and push services of
// playwright.config.ts). Helpers below are file-local copies of the ones in the slices' own specs.

test.describe.configure({ mode: "default" });

const STAND_IN_PREFIX = "stand-in:";
const afterPrefix = (value: string): string => (value.startsWith(STAND_IN_PREFIX) ? value.slice(STAND_IN_PREFIX.length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");
const EMBED_DIR = afterPrefix(process.env.DEEPINFRA_API_KEY ?? "");
const ANSWER_DIR = afterPrefix(process.env.ANTHROPIC_API_KEY ?? "");
const PUSH_DIR = afterPrefix(process.env.VAPID_PRIVATE_KEY ?? "");
const CRON_SECRET = process.env.CRON_SECRET ?? "";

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
const writeDbFile = (content: Record<string, unknown>): void => fs.writeFileSync(DB_FILE, JSON.stringify(content));
function dbReset(): void {
  expect(DB_FILE, "the test run sets POSTGRES_URL to a stand-in").not.toBe("");
  fs.rmSync(DB_FILE, { force: true });
  fs.rmSync(DB_FILE + ".usage.json", { force: true });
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
// "Now" for the whole stand-in: the finish clock and the time route's clock together.
function dbSetClock(iso: string): void {
  const content = readDbFile();
  content.taskFinishNow = iso;
  content.taskTimeNow = iso;
  writeDbFile(content);
}
const dbBreak = (): void => dbSetFlag("unreachable");
const dbFix = (): void => dbUnsetFlag("unreachable");
const dbMark = (): void => dbSetFlag("tasksUnreachable");
const dbUnmark = (): void => dbUnsetFlag("tasksUnreachable");

function resetServices(): void {
  for (const dir of [EMBED_DIR, ANSWER_DIR, PUSH_DIR]) {
    expect(dir, "the test run sets the stand-in service settings").not.toBe("");
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
  }
}
function linesOf(file: string): unknown[] {
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, "utf8")
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as unknown);
}
const embedLines = (): { input: string[] }[] => linesOf(path.join(EMBED_DIR, "received.jsonl")) as { input: string[] }[];
const answerLines = (): { body: Record<string, unknown> }[] => linesOf(path.join(ANSWER_DIR, "received.jsonl")) as { body: Record<string, unknown> }[];
const pushLines = (): { endpoint: string; status: number; payload: { title: string; body: string; url: string } }[] =>
  linesOf(path.join(PUSH_DIR, "received.jsonl")) as { endpoint: string; status: number; payload: { title: string; body: string; url: string } }[];
const forgetServices = (): void => {
  for (const dir of [EMBED_DIR, ANSWER_DIR, PUSH_DIR]) fs.rmSync(path.join(dir, "received.jsonl"), { force: true });
};

test.beforeEach(() => {
  dbReset();
  resetServices();
});
test.afterEach(() => {
  if (DB_FILE !== "" && fs.existsSync(DB_FILE)) {
    for (const key of ["taskFinishNow", "taskTimeNow", "taskNotesNow", "unreachable", "tasksUnreachable", "searchUnreachable", "taskSearchUnreachable"]) dbUnsetFlag(key);
  }
});

type Reply = { status: number; text: string; json: unknown; headers: Record<string, string> };
async function send(
  request: APIRequestContext,
  cookie: string | null,
  method: string,
  url: string,
  data?: unknown,
  extraHeaders: Record<string, string> = {},
): Promise<Reply> {
  const headers: Record<string, string> = { ...extraHeaders };
  if (cookie !== null) headers.cookie = cookie;
  let body: string | undefined;
  if (data !== undefined) {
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

const PANEL = "/bright-warm-greenhouse/";
const API = "/api/admin/tasks/";
const COLUMNS = "/api/admin/tasks/columns/";
const MOVE = "/api/admin/tasks/move/";
const DONE_API = "/api/admin/tasks/done-column/";
const REPEATS = "/api/admin/tasks/repeats/";
const SPRINTS = "/api/admin/tasks/sprints/";
const LINKS = "/api/admin/tasks/links/";
const TAGS = "/api/admin/tasks/tags/";
const CHECK = "/api/admin/tasks/checklist/";
const NOTES = "/api/admin/tasks/notes/";
const TIME = "/api/admin/tasks/time/";
const REMINDERS = "/api/admin/reminders/";
const DAILY = "/api/admin/reminders/daily/";
const STUDY_NOTES = "/api/admin/study-notes/";
const SEARCHING = "/api/admin/study-notes/searching/";
const ASK_API = "/api/admin/study-notes/ask/";
const POSTS = "/api/admin/blog-posts/";
const GONE = "99999999-9999-4999-8999-999999999999";

type Task = {
  id: string;
  columnId: string;
  title: string;
  description: string;
  priority: string;
  dueDate: string | null;
  points: number | null;
  finishedOn: string | null;
};
type Column = { id: string; name: string };
const tasksOf = (reply: Reply): Task[] => (reply.json as { tasks: Task[] } | null)?.tasks ?? [];
const taskOf = (reply: Reply): Task => (reply.json as { task: Task }).task;
type Ids = { TODO: string; PROG: string; DONE: string };
async function columnIds(request: APIRequestContext, owner: string): Promise<Ids> {
  const reply = await send(request, owner, "GET", COLUMNS);
  expect(reply.status).toBe(200);
  const columns = (reply.json as { columns: Column[] }).columns;
  const id = (name: string): string => {
    const found = columns.find((c) => c.name === name);
    expect(found, name).toBeDefined();
    return (found as Column).id;
  };
  return { TODO: id("To do"), PROG: id("In progress"), DONE: id("Done") };
}
async function board(request: APIRequestContext): Promise<{ owner: string; ids: Ids }> {
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  const done = await send(request, owner, "GET", DONE_API);
  expect((done.json as { doneColumnId: string | null }).doneColumnId).toBe(ids.DONE);
  return { owner, ids };
}
async function postTask(
  request: APIRequestContext,
  owner: string,
  columnId: string,
  title: string,
  extra: Record<string, unknown> = {},
): Promise<Task> {
  const reply = await send(request, owner, "POST", API, { columnId, title, description: "", priority: "medium", dueDate: null, ...extra });
  expect(reply.status, "add task " + title).toBe(200);
  return taskOf(reply);
}
const listTasks = async (request: APIRequestContext, owner: string): Promise<Task[]> => tasksOf(await send(request, owner, "GET", API));
const moveTo = (request: APIRequestContext, owner: string, id: string, columnId: string, index: number | null = null): Promise<Reply> =>
  send(request, owner, "POST", MOVE, { id, columnId, index });
async function postTag(request: APIRequestContext, owner: string, name: string, colour: number): Promise<{ id: string; name: string; colour: number }> {
  const reply = await send(request, owner, "POST", TAGS, { name, colour });
  expect(reply.status).toBe(200);
  return (reply.json as { tag: { id: string; name: string; colour: number } }).tag;
}
async function tagTask(request: APIRequestContext, owner: string, taskId: string, tagIds: string[]): Promise<void> {
  const reply = await send(request, owner, "PATCH", TAGS + "?taskId=" + encodeURIComponent(taskId), { tagIds });
  expect(reply.status).toBe(200);
}
async function postSprint(request: APIRequestContext, owner: string, name: string, startDate: string, endDate: string): Promise<{ id: string; name: string }> {
  const reply = await send(request, owner, "POST", SPRINTS, { name, startDate, endDate });
  expect(reply.status).toBe(200);
  return (reply.json as { sprint: { id: string; name: string } }).sprint;
}
async function postNoteRecord(request: APIRequestContext, owner: string, title: string, course: string, text: string): Promise<string> {
  const saved = await send(request, owner, "POST", STUDY_NOTES, { note: { title, course, text } });
  expect(saved.status).toBe(200);
  const id = (saved.json as { id: string }).id;
  expect((await send(request, owner, "POST", SEARCHING + "?id=" + id)).status).toBe(200);
  return id;
}
async function postDraftPost(request: APIRequestContext, owner: string, slug: string, title: string): Promise<void> {
  const content = { title, excerpt: "Excerpt", date: "2026-12-01", slug, tags: [], coverImage: "", coverAlt: "", body: "Body of " + title, featured: false, draft: true };
  expect((await send(request, owner, "POST", POSTS, { content })).status).toBe(200);
}

// ---- browser helpers (copies of those in the slices' specs) ----

const baseUrlOf = (): string => String(test.info().project.use.baseURL ?? "http://localhost:3100");
async function newOwnerContext(browser: Browser, width: number, options: { light?: boolean } = {}): Promise<{ context: BrowserContext; page: Page }> {
  const base = baseUrlOf();
  const context = await browser.newContext({ baseURL: base, viewport: { width, height: 800 }, colorScheme: options.light ? "light" : undefined });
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
const btn = (scope: Locator | Page, name: string): Locator => scope.getByRole("button", { name, exact: true });
const screenOf = (page: Page): Locator => page.locator('section[aria-label="Tasks board"]');
const adminMenu = (page: Page): Locator => page.getByRole("navigation", { name: "Admin sections" });
const mainBar = (page: Page): Locator => page.getByRole("navigation", { name: "Main sections" });
const sheetOf = (page: Page): Locator => page.getByRole("dialog", { name: "All sections" });
const statusOf = (page: Page, text: string): Locator => screenOf(page).getByText(text, { exact: true });
const listOf = (page: Page): Locator => screenOf(page).getByRole("list", { name: "Columns" });
const headingsOf = (page: Page): Locator => listOf(page).getByRole("heading", { level: 3 });
const itemOf = (page: Page, name: string): Locator =>
  listOf(page).getByRole("listitem").filter({ has: page.getByRole("heading", { level: 3, name, exact: true }) });
const tasksIn = (page: Page, column: string): Locator => itemOf(page, column).getByRole("list", { name: `Tasks in ${column}` });
const cardButtons = (page: Page, column: string): Locator => tasksIn(page, column).getByRole("button");
const cardsIn = (page: Page, column: string): Locator => tasksIn(page, column).getByRole("listitem");
const detailsOf = (page: Page, column: string): Locator => itemOf(page, column).getByRole("group", { name: "Task details" });
const formOf = (page: Page, label: "New task" | "Change task"): Locator => screenOf(page).getByRole("form", { name: label });
const titleOf = (form: Locator): Locator => form.getByLabel("Title", { exact: true });
const descriptionOf = (form: Locator): Locator => form.getByLabel("Description", { exact: true });
const priorityOf = (form: Locator): Locator => form.getByLabel("Priority", { exact: true });
const dateButtonOf = (form: Locator): Locator => form.getByRole("button", { name: /^Due date/ });
const fieldOf = (page: Page): Locator => screenOf(page).getByLabel("Column name");
const openCard = (page: Page, title: string, column = "To do"): Promise<void> => cardButtons(page, column).filter({ hasText: title }).click();
const pageWidth = (page: Page): Promise<number> => page.evaluate(() => document.documentElement.scrollWidth);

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
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
// Picks a day through the date picker whose opening button is `opener`.
async function chooseDateVia(page: Page, opener: Locator, iso: string): Promise<void> {
  await opener.click();
  const dialog = page.getByRole("dialog", { name: "Choose a date", exact: true });
  const title = ((await dialog.getByText(/^[A-Z][a-z]{2} \d{4}$/).textContent()) ?? "").trim();
  const shown = Number(title.slice(4)) * 12 + MONTHS.indexOf(title.slice(0, 3));
  const [y, m, d] = iso.split("-").map(Number);
  const diff = y * 12 + m - 1 - shown;
  for (let i = 0; i < Math.abs(diff); i += 1) {
    await dialog.getByRole("button", { name: diff > 0 ? "Next month" : "Previous month", exact: true }).click();
  }
  await dialog.getByRole("button", { name: `${d} ${MONTHS[m - 1]} ${y}`, exact: true }).click();
}
const settle = (page: Page): Promise<void> => page.evaluate(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));
const moveGroupOf = (page: Page, column: string): Locator => detailsOf(page, column).getByRole("group", { name: "Move task", exact: true });
const columnGroupOf = (page: Page, column: string): Locator => detailsOf(page, column).getByRole("group", { name: "Move to column", exact: true });
const liveOf = (page: Page): Locator => page.locator('[aria-live="assertive"], [aria-live="polite"]').filter({ hasText: /Picked up|dropped|over/ }).first();

const CLOCK_9_DEC = "2026-12-09T02:00:00.000Z"; // 10:00 on 9 Dec in Singapore
const CLOCK_9_DEC_EARLY = "2026-12-08T23:30:00.000Z"; // 07:30 on 9 Dec in Singapore, still 8 Dec in UTC
const CLOCK_9_DEC_0800 = "2026-12-09T00:00:00.000Z"; // 08:00 on 9 Dec in Singapore
const SUB_A = { endpoint: "https://push.example.test/send/browser-a", expirationTime: null, keys: { p256dh: "B" + "p".repeat(86), auth: "a".repeat(22) } };
const SUB_B = { endpoint: "https://push.example.test/send/browser-b", expirationTime: null, keys: { p256dh: "B" + "q".repeat(86), auth: "b".repeat(22) } };
const SCHEDULER = (): Record<string, string> => ({ authorization: "Bearer " + CRON_SECRET });

// ===================================================================================================
// §6 definition of done
// ===================================================================================================

test("E2E-ACC-01: the owner sees the board, adds, renames and removes a column, and a column holding tasks cannot be removed (§6.1)", async ({ browser, request }) => {
  const { owner, ids } = await board(request);
  await postTask(request, owner, ids.TODO, "Renew passport");
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  try {
    await openTasks(page, 1280);
    await expect(page.getByRole("heading", { level: 2, name: "Tasks", exact: true })).toBeVisible();
    await expect(headingsOf(page)).toHaveText(["To do", "In progress", "Done"]);

    await btn(screenOf(page), "Add column").click();
    await fieldOf(page).fill("Waiting");
    await btn(screenOf(page), "Save").click();
    await expect(statusOf(page, "Column added")).toBeVisible();
    await expect(headingsOf(page)).toHaveText(["To do", "In progress", "Done", "Waiting"]);

    await btn(itemOf(page, "In progress"), "Rename").click();
    await fieldOf(page).fill("Doing");
    await btn(screenOf(page), "Save").click();
    await expect(statusOf(page, "Column renamed")).toBeVisible();
    await expect(headingsOf(page)).toHaveText(["To do", "Doing", "Done", "Waiting"]);

    await btn(itemOf(page, "Waiting"), "Remove").click();
    await btn(page, "Confirm remove").click();
    await expect(statusOf(page, "Column removed")).toBeVisible();
    await expect(headingsOf(page)).toHaveText(["To do", "Doing", "Done"]);

    await btn(itemOf(page, "To do"), "Remove").click();
    await btn(page, "Confirm remove").click();
    await expect(screenOf(page).getByRole("alert").filter({ hasText: "This column still holds tasks. Move them to another column first." })).toBeVisible();
    await expect(headingsOf(page)).toHaveText(["To do", "Doing", "Done"]);
    await expect(cardButtons(page, "To do")).toHaveText(["Renew passport"]);

    await reopen(page);
    await expect(headingsOf(page)).toHaveText(["To do", "Doing", "Done"]);
    await expect(cardButtons(page, "To do")).toHaveText(["Renew passport"]);
  } finally {
    await context.close();
  }
  const refused = await send(request, owner, "DELETE", COLUMNS + "?id=" + ids.TODO);
  expect([refused.status, refused.json]).toEqual([409, { error: "has-tasks" }]);
  expect((await listTasks(request, owner)).map((t) => t.title)).toEqual(["Renew passport"]);
});

test("E2E-ACC-02: the owner adds a task with title, markdown description, priority, due date and tags, and it is all there after a reload (§6.2)", async ({ browser, request }) => {
  const { owner, ids } = await board(request);
  const study = await postTag(request, owner, "Study", 1);
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  try {
    await openTasks(page, 1280);
    await btn(itemOf(page, "To do"), "Add task").click();
    const form = formOf(page, "New task");
    await expect(form).toBeVisible();
    await titleOf(form).fill("Renew passport");
    await descriptionOf(form).fill("Book the **appointment** first");
    await priorityOf(form).selectOption({ label: "High" });
    await chooseDateVia(page, dateButtonOf(form), "2026-12-20");
    await btn(form, "Save").click();
    await expect(statusOf(page, "Task added")).toBeVisible();
    await expect(cardButtons(page, "To do")).toHaveText(["Renew passport"]);
  } finally {
    await context.close();
  }
  const added = (await listTasks(request, owner))[0];
  await tagTask(request, owner, added.id, [study.id]);

  const second = await newOwnerContext(browser, 1280, { light: true });
  try {
    await openTasks(second.page, 1280);
    await expect(cardsIn(second.page, "To do").first()).toContainText("High");
    await expect(cardsIn(second.page, "To do").first()).toContainText("Due 20 Dec 2026");
    await expect(cardsIn(second.page, "To do").first()).toContainText("Study");
    await openCard(second.page, "Renew passport");
    const group = detailsOf(second.page, "To do");
    await expect(group.getByText("Priority: High", { exact: true })).toBeVisible();
    await expect(group.getByText("Due: 20 Dec 2026", { exact: true })).toBeVisible();
    await expect(group.getByRole("region", { name: "Description" }).locator("strong")).toHaveText("appointment");
    await expect(group.getByRole("group", { name: "Tags", exact: true }).getByText("Study", { exact: true })).toBeVisible();
  } finally {
    await second.context.close();
  }
  expect((await listTasks(request, owner))[0]).toMatchObject({
    title: "Renew passport",
    description: "Book the **appointment** first",
    priority: "high",
    dueDate: "2026-12-20",
    columnId: ids.TODO,
  });
});

test("E2E-ACC-03: the owner changes a task's title, description, priority, due date and tags and the changes survive a reload (§6.3)", async ({ browser, request }) => {
  const { owner, ids } = await board(request);
  const study = await postTag(request, owner, "Study", 1);
  const home = await postTag(request, owner, "Home", 2);
  const task = await postTask(request, owner, ids.TODO, "Renew passport", { description: "Book the **appointment** first", priority: "high", dueDate: "2026-12-20" });
  await tagTask(request, owner, task.id, [study.id]);
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  try {
    await openTasks(page, 1280);
    await openCard(page, "Renew passport");
    await btn(detailsOf(page, "To do"), "Edit task").click();
    const form = formOf(page, "Change task");
    await titleOf(form).fill("Renew passport and visa");
    await descriptionOf(form).fill("Bring the *old* passport");
    await priorityOf(form).selectOption({ label: "Urgent" });
    await chooseDateVia(page, dateButtonOf(form), "2027-01-05");
    await btn(form, "Save").click();
    await expect(statusOf(page, "Task saved")).toBeVisible();
  } finally {
    await context.close();
  }
  await tagTask(request, owner, task.id, [home.id]);
  const second = await newOwnerContext(browser, 1280, { light: true });
  try {
    await openTasks(second.page, 1280);
    await expect(cardButtons(second.page, "To do")).toHaveText(["Renew passport and visa"]);
    await expect(cardsIn(second.page, "To do").first()).toContainText("Urgent");
    await expect(cardsIn(second.page, "To do").first()).toContainText("Due 5 Jan 2027");
    await expect(cardsIn(second.page, "To do").first()).toContainText("Home");
    await expect(cardsIn(second.page, "To do").first()).not.toContainText("Study");
    await openCard(second.page, "Renew passport and visa");
    await expect(detailsOf(second.page, "To do").getByRole("region", { name: "Description" }).locator("em")).toHaveText("old");
  } finally {
    await second.context.close();
  }
  expect((await listTasks(request, owner))[0]).toMatchObject({ id: task.id, title: "Renew passport and visa", description: "Bring the *old* passport", priority: "urgent", dueDate: "2027-01-05" });
});

test("E2E-ACC-04: the owner creates, renames, recolours and deletes tags, and a deleted tag leaves every task (§6.4)", async ({ browser, request }) => {
  const { owner, ids } = await board(request);
  const a = await postTask(request, owner, ids.TODO, "Task A");
  const b = await postTask(request, owner, ids.TODO, "Task B");
  const tag = await postTag(request, owner, "Admin", 2);
  await tagTask(request, owner, a.id, [tag.id]);
  await tagTask(request, owner, b.id, [tag.id]);
  const renamed = await send(request, owner, "PUT", TAGS + "?id=" + tag.id, { name: "Paperwork", colour: 5 });
  expect(renamed.status).toBe(200);
  expect((renamed.json as { tag: { name: string; colour: number } }).tag).toMatchObject({ name: "Paperwork", colour: 5 });
  const dup = await send(request, owner, "POST", TAGS, { name: "paperwork", colour: 1 });
  expect(dup.status).toBe(409);

  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  try {
    await openTasks(page, 1280);
    await expect(cardsIn(page, "To do").nth(0)).toContainText("Paperwork");
    await expect(cardsIn(page, "To do").nth(1)).toContainText("Paperwork");
    await btn(screenOf(page), "Manage tags").click();
    const manage = screenOf(page).getByRole("group", { name: "Manage tags", exact: true });
    await btn(manage, "Delete tag Paperwork").click();
    await btn(manage.getByRole("group", { name: "Confirm tag delete", exact: true }), "Confirm delete tag").click();
    await expect(manage.getByText("No tags yet", { exact: true })).toBeVisible();
    await expect(cardsIn(page, "To do").nth(0)).not.toContainText("Paperwork");
    await expect(cardsIn(page, "To do").nth(1)).not.toContainText("Paperwork");
    await reopen(page);
    await expect(cardsIn(page, "To do")).toHaveCount(2);
    await expect(cardsIn(page, "To do").nth(0)).not.toContainText("Paperwork");
  } finally {
    await context.close();
  }
  const tags = await send(request, owner, "GET", TAGS);
  expect((tags.json as { tags: unknown[]; links: unknown[] }).tags).toEqual([]);
  expect((tags.json as { tags: unknown[]; links: unknown[] }).links).toEqual([]);
  expect((await listTasks(request, owner)).map((t) => t.title)).toEqual(["Task A", "Task B"]);
});

test("E2E-ACC-05: the owner moves and reorders tasks by keyboard drag, by on-screen controls at 375 px, and the place survives a reload (§6.5)", async ({ browser, request }) => {
  const { owner, ids } = await board(request);
  await postTask(request, owner, ids.TODO, "Pay rent");
  await postTask(request, owner, ids.TODO, "Book flights");
  await postTask(request, owner, ids.PROG, "Renew passport");
  const wide = await newOwnerContext(browser, 1280);
  try {
    const page = wide.page;
    await openTasks(page, 1280);
    const card = cardButtons(page, "To do").filter({ hasText: "Book flights" });
    await card.focus();
    await page.keyboard.press("Space");
    await expect(liveOf(page)).toContainText("Picked up");
    await settle(page);
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Space");
    await expect(cardButtons(page, "In progress")).toHaveText(["Renew passport", "Book flights"]);
    await expect(cardButtons(page, "To do")).toHaveText(["Pay rent"]);
    await reopen(page);
    await expect(cardButtons(page, "In progress")).toHaveText(["Renew passport", "Book flights"]);
    await expect(cardButtons(page, "To do")).toHaveText(["Pay rent"]);
  } finally {
    await wide.context.close();
  }
  const narrow = await newOwnerContext(browser, 375);
  try {
    const page = narrow.page;
    await openTasks(page, 375);
    await openCard(page, "Book flights", "In progress");
    await btn(moveGroupOf(page, "In progress"), "Move up").click();
    await expect(statusOf(page, "Task moved")).toBeVisible();
    await expect(cardButtons(page, "In progress")).toHaveText(["Book flights", "Renew passport"]);
    await btn(moveGroupOf(page, "In progress"), "Move to").click();
    await btn(columnGroupOf(page, "In progress"), "Done").click();
    await expect(cardButtons(page, "Done")).toHaveText(["Book flights"]);
    expect(await pageWidth(page)).toBeLessThanOrEqual(375);
    await page.reload();
    await btn(mainBar(page), "Menu").click();
    await btn(sheetOf(page), "Tasks").click();
    await expect(cardButtons(page, "Done")).toHaveText(["Book flights"]);
    await expect(cardButtons(page, "In progress")).toHaveText(["Renew passport"]);
  } finally {
    await narrow.context.close();
  }
  const stored = await listTasks(request, owner);
  expect(stored.find((t) => t.title === "Book flights")?.columnId).toBe(ids.DONE);
  expect(stored.find((t) => t.title === "Pay rent")?.columnId).toBe(ids.TODO);
});

test("E2E-ACC-34: the owner drags a card with the mouse pointer to another column and within a column, and the place survives a reload (§6.5)", async ({ browser, request }) => {
  const { owner, ids } = await board(request);
  await postTask(request, owner, ids.TODO, "Pay rent");
  await postTask(request, owner, ids.TODO, "Book flights");
  await postTask(request, owner, ids.PROG, "Renew passport");
  const { context, page } = await newOwnerContext(browser, 1280);
  const centre = async (locator: Locator): Promise<{ x: number; y: number; top: number; bottom: number }> => {
    const box = await locator.boundingBox();
    expect(box).not.toBeNull();
    const b = box as { x: number; y: number; width: number; height: number };
    return { x: b.x + b.width / 2, y: b.y + b.height / 2, top: b.y, bottom: b.y + b.height };
  };
  const drag = async (from: Locator, toX: number, toY: number): Promise<void> => {
    const start = await centre(from);
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x + 12, start.y + 12, { steps: 4 });
    await page.mouse.move(toX, toY, { steps: 25 });
    await settle(page);
    await page.mouse.up();
  };
  try {
    await openTasks(page, 1280);
    // Across columns: drop on the card of another column.
    const target = await centre(cardButtons(page, "In progress").filter({ hasText: "Renew passport" }));
    await drag(cardButtons(page, "To do").filter({ hasText: "Book flights" }), target.x, target.y + 10);
    await expect(cardButtons(page, "To do")).toHaveText(["Pay rent"]);
    await expect(cardButtons(page, "In progress")).toHaveCount(2);
    await reopen(page);
    await expect(cardButtons(page, "To do")).toHaveText(["Pay rent"]);
    const inProgress = await cardButtons(page, "In progress").allTextContents();
    expect([...inProgress].sort()).toEqual(["Book flights", "Renew passport"]);
    const stored = await listTasks(request, owner);
    expect(stored.find((t) => t.title === "Book flights")?.columnId).toBe(ids.PROG);
    // Within a column: drag the first card of In progress below the second.
    const first = cardButtons(page, "In progress").first();
    const firstTitle = (await first.textContent()) ?? "";
    const second = await centre(cardButtons(page, "In progress").nth(1));
    await drag(first, second.x, second.bottom - 2);
    await expect(cardButtons(page, "In progress").last()).toContainText(firstTitle.trim());
    await reopen(page);
    await expect(cardButtons(page, "In progress").last()).toContainText(firstTitle.trim());
    await expect(cardButtons(page, "To do")).toHaveText(["Pay rent"]);
  } finally {
    await context.close();
  }
});

test("E2E-ACC-06: the owner adds, ticks, unticks, edits and removes checklist items and sees how many are done (§6.6)", async ({ browser, request }) => {
  const { owner, ids } = await board(request);
  const task = await postTask(request, owner, ids.TODO, "Renew passport");
  const group = (page: Page): Locator => detailsOf(page, "To do").getByRole("group", { name: "Checklist", exact: true });
  const count = (scope: Locator): Locator => scope.getByText(/^\d+ of \d+ done$/);
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  try {
    await openTasks(page, 1280);
    await openCard(page, "Renew passport");
    for (const text of ["Fill in form", "Book photo", "Post it"]) {
      await group(page).getByRole("textbox", { name: "New checklist item", exact: true }).fill(text);
      await btn(group(page), "Add item").click();
      await expect(group(page).getByRole("checkbox", { name: text, exact: true })).toBeVisible();
    }
    await expect(count(group(page))).toHaveText("0 of 3 done");
    await group(page).getByRole("checkbox", { name: "Fill in form", exact: true }).click();
    await group(page).getByRole("checkbox", { name: "Book photo", exact: true }).click();
    await expect(count(group(page))).toHaveText("2 of 3 done");
    await group(page).getByRole("checkbox", { name: "Book photo", exact: true }).click();
    await expect(count(group(page))).toHaveText("1 of 3 done");
    await expect(cardsIn(page, "To do").first().getByText("1 of 3 done")).toBeVisible();
  } finally {
    await context.close();
  }
  let items = ((await send(request, owner, "GET", CHECK)).json as { items: { id: string; taskId: string; text: string; done: boolean }[] }).items.filter((i) => i.taskId === task.id);
  expect(items.map((i) => [i.text, i.done])).toEqual([["Fill in form", true], ["Book photo", false], ["Post it", false]]);
  const edit = await send(request, owner, "PUT", CHECK + "?id=" + items[2].id, { text: "Post it with tracking" });
  expect(edit.status).toBe(200);
  expect((await send(request, owner, "DELETE", CHECK + "?id=" + items[1].id)).status).toBe(200);
  const second = await newOwnerContext(browser, 1280, { light: true });
  try {
    await openTasks(second.page, 1280);
    await expect(cardsIn(second.page, "To do").first().getByText("1 of 2 done")).toBeVisible();
    await openCard(second.page, "Renew passport");
    await expect(group(second.page).getByRole("checkbox", { name: "Post it with tracking", exact: true })).toBeVisible();
    await expect(group(second.page).getByRole("checkbox", { name: "Book photo", exact: true })).toHaveCount(0);
  } finally {
    await second.context.close();
  }
  items = ((await send(request, owner, "GET", CHECK)).json as { items: { id: string; taskId: string; text: string; done: boolean }[] }).items.filter((i) => i.taskId === task.id);
  expect(items.map((i) => i.text)).toEqual(["Fill in form", "Post it with tracking"]);
});

test("E2E-ACC-07: the owner adds, edits and deletes dated notes on a task, always newest first (§6.7)", async ({ browser, request }) => {
  const { owner, ids } = await board(request);
  const task = await postTask(request, owner, ids.TODO, "Renew passport");
  const at = (iso: string): void => {
    const content = readDbFile();
    content.taskNotesNow = iso;
    writeDbFile(content);
  };
  at("2026-12-01T04:00:00.000Z");
  const first = await send(request, owner, "POST", NOTES, { taskId: task.id, text: "Office closes at 5pm" });
  at("2026-12-08T04:00:00.000Z");
  const second = await send(request, owner, "POST", NOTES, { taskId: task.id, text: "Bring the old passport" });
  expect([first.status, second.status]).toEqual([200, 200]);
  const firstNote = (first.json as { note: { id: string; date: string } }).note;
  expect(firstNote.date).toBe("2026-12-01");
  const edit = await send(request, owner, "PUT", NOTES + "?id=" + firstNote.id, { text: "Office closes at 4pm" });
  expect(edit.status).toBe(200);
  expect((edit.json as { note: { edited: boolean; date: string } }).note).toMatchObject({ edited: true, date: "2026-12-01" });
  const listed = (await send(request, owner, "GET", NOTES)).json as { notes: { text: string; date: string }[] };
  expect(listed.notes.map((n) => n.text)).toEqual(["Bring the old passport", "Office closes at 4pm"]);
  dbUnsetFlag("taskNotesNow");

  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  try {
    await openTasks(page, 1280);
    await openCard(page, "Renew passport");
    const notes = detailsOf(page, "To do").getByRole("group", { name: /notes/i }).first();
    await expect(notes).toBeVisible();
    const text = await notes.innerText();
    expect(text.indexOf("Bring the old passport")).toBeGreaterThanOrEqual(0);
    expect(text.indexOf("Office closes at 4pm")).toBeGreaterThan(text.indexOf("Bring the old passport"));
    await reopen(page);
    await openCard(page, "Renew passport");
    const again = await detailsOf(page, "To do").getByRole("group", { name: /notes/i }).first().innerText();
    expect(again.indexOf("Office closes at 4pm")).toBeGreaterThan(again.indexOf("Bring the old passport"));
  } finally {
    await context.close();
  }
  expect((await send(request, owner, "DELETE", NOTES + "?id=" + firstNote.id)).status).toBe(200);
  const after = (await send(request, owner, "GET", NOTES)).json as { notes: { text: string }[] };
  expect(after.notes.map((n) => n.text)).toEqual(["Bring the old passport"]);
});

test("E2E-ACC-08: the owner starts and stops a timer and adds time by hand, and the task shows its total after a reload (§6.8)", async ({ browser, request }) => {
  const { owner, ids } = await board(request);
  const task = await postTask(request, owner, ids.TODO, "Renew passport");
  dbSetClock("2026-12-09T02:00:00.000Z");
  const started = await send(request, owner, "PUT", TIME + "?taskId=" + task.id);
  expect(started.status).toBe(200);
  const running = await send(request, owner, "PUT", TIME + "?taskId=" + task.id);
  expect(running.status).toBe(409);
  dbSetClock("2026-12-09T02:12:00.000Z");
  const stopped = await send(request, owner, "DELETE", TIME + "?taskId=" + task.id);
  expect(stopped.status).toBe(200);
  expect((stopped.json as { entry: { minutes: number } }).entry.minutes).toBe(12);
  const hand = await send(request, owner, "POST", TIME, { taskId: task.id, minutes: 30, date: "2026-12-08" });
  expect(hand.status).toBe(200);
  const tooMuch = await send(request, owner, "POST", TIME, { taskId: task.id, minutes: 5000, date: "2026-12-08" });
  expect(tooMuch.status).toBe(400);

  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  try {
    await openTasks(page, 1280);
    await openCard(page, "Renew passport");
    const group = detailsOf(page, "To do").getByRole("group", { name: "Time tracking", exact: true });
    await expect(group.getByText(/^Time spent: /)).toHaveText("Time spent: 42 min");
    await expect(cardsIn(page, "To do").first()).toContainText("42 min spent");
    await reopen(page);
    await openCard(page, "Renew passport");
    await expect(detailsOf(page, "To do").getByRole("group", { name: "Time tracking", exact: true }).getByText(/^Time spent: /)).toHaveText("Time spent: 42 min");
  } finally {
    await context.close();
  }
});

test("E2E-ACC-09: the owner gives tasks a points estimate and sees the points total per column (§6.9)", async ({ browser, request }) => {
  const { owner, ids } = await board(request);
  await postTask(request, owner, ids.TODO, "Renew passport", { points: 5 });
  await postTask(request, owner, ids.TODO, "Book dentist", { points: 3 });
  await postTask(request, owner, ids.TODO, "No estimate");
  await postTask(request, owner, ids.PROG, "Write notes", { points: 8 });
  const bad = await send(request, owner, "POST", API, { columnId: ids.TODO, title: "Too big", description: "", priority: "medium", dueDate: null, points: 1000 });
  expect([bad.status, bad.json]).toEqual([400, { error: "points-invalid" }]);
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  try {
    await openTasks(page, 1280);
    await expect(itemOf(page, "To do").getByRole("group", { name: "Points in To do", exact: true })).toHaveText("8 points");
    await expect(itemOf(page, "In progress").getByRole("group", { name: "Points in In progress", exact: true })).toHaveText("8 points");
    await expect(itemOf(page, "Done").getByRole("group", { name: "Points in Done", exact: true })).toHaveText("0 points");
    await openCard(page, "Renew passport");
    await expect(detailsOf(page, "To do").getByText(/^Points: /)).toHaveText("Points: 5");
    await reopen(page);
    await expect(itemOf(page, "To do").getByRole("group", { name: "Points in To do", exact: true })).toHaveText("8 points");
  } finally {
    await context.close();
  }
});

test("E2E-ACC-10: the owner creates a sprint, puts tasks in it, shows only that sprint and sees its burndown (§6.10)", async ({ browser, request }) => {
  const { owner, ids } = await board(request);
  dbSetClock("2026-12-08T04:00:00.000Z");
  const a = await postTask(request, owner, ids.TODO, "Task A", { points: 5 });
  await postTask(request, owner, ids.TODO, "Task B", { points: 5 });
  await postTask(request, owner, ids.TODO, "Task C", { points: 5 });
  await postTask(request, owner, ids.TODO, "Outside work");
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  try {
    await openTasks(page, 1280);
    const group = screenOf(page).getByRole("group", { name: "Sprint planning", exact: true });
    await btn(group, "Add sprint").click();
    const form = screenOf(page).getByRole("form", { name: "New sprint", exact: true });
    await form.getByLabel("Sprint name", { exact: true }).fill("Sprint 12");
    await chooseDateVia(page, form.getByRole("button", { name: /^Start date/ }), "2026-12-07");
    await chooseDateVia(page, form.getByRole("button", { name: /^End date/ }), "2026-12-11");
    await btn(form, "Save").click();
    await expect(statusOf(page, "Sprint added")).toBeVisible();
    await expect(group.getByRole("list", { name: "Sprints", exact: true }).getByRole("listitem")).toHaveCount(1);
  } finally {
    await context.close();
  }
  const sprints = ((await send(request, owner, "GET", SPRINTS)).json as { sprints: { id: string; name: string }[] }).sprints;
  expect(sprints.map((s) => s.name)).toEqual(["Sprint 12"]);
  const sprintId = sprints[0].id;
  for (const title of ["Task A", "Task B", "Task C"]) {
    const t = (await listTasks(request, owner)).find((x) => x.title === title) as Task;
    const put = await send(request, owner, "PUT", API + "?id=" + t.id, { title, description: "", priority: "medium", dueDate: null, points: 5, sprintId });
    expect(put.status).toBe(200);
  }
  expect((await moveTo(request, owner, a.id, ids.DONE)).status).toBe(200);

  const second = await newOwnerContext(browser, 1280, { light: true });
  try {
    const page = second.page;
    await openTasks(page, 1280);
    await expect(cardsIn(page, "To do")).toHaveCount(3);
    await screenOf(page).getByLabel("Show sprint", { exact: true }).selectOption({ label: "Sprint 12" });
    await expect(cardsIn(page, "To do").filter({ hasText: "Outside work" })).toHaveCount(0);
    await expect(cardsIn(page, "To do")).toHaveCount(2);
    await expect(cardsIn(page, "Done")).toHaveCount(1);
    await btn(screenOf(page).getByRole("group", { name: "Sprint planning", exact: true }), "Burndown").click({ timeout: 5000 });
    const burndown = screenOf(page).locator('section[aria-label="Sprint burndown"]');
    await expect(burndown.getByRole("heading", { level: 3, name: "Burndown for Sprint 12", exact: true })).toBeVisible();
    const rows = burndown.getByRole("table", { name: "Points left each day", exact: true }).locator("tbody tr");
    await expect(rows).toHaveCount(5);
    await expect(rows.nth(0).locator("th, td")).toHaveText(["7 Dec", "15", "15"]);
    await expect(rows.nth(1).locator("th, td")).toHaveText(["8 Dec", "10", "11.25"]);
    await expect(rows.nth(2).locator("th, td").nth(1)).toHaveText("Not yet");
  } finally {
    await second.context.close();
  }
});

test("E2E-ACC-11: the owner links a task to a study note and a draft post, and each link opens the original in the panel (§6.11)", async ({ browser, request }) => {
  const { owner, ids } = await board(request);
  const task = await postTask(request, owner, ids.TODO, "Write caching summary");
  const noteId = await postNoteRecord(request, owner, "Binary trees", "COMP101", "Body of Binary trees");
  await postDraftPost(request, owner, "notes-on-caching", "Notes on caching");
  const choices = await send(request, owner, "GET", LINKS + "?choices=1");
  expect(choices.text).toContain("Binary trees");
  expect(choices.text).toContain("Notes on caching");
  const linkNote = await send(request, owner, "POST", LINKS, { taskId: task.id, kind: "note", targetId: noteId });
  const linkPost = await send(request, owner, "POST", LINKS, { taskId: task.id, kind: "post", targetId: "notes-on-caching" });
  expect([linkNote.status, linkPost.status]).toEqual([200, 200]);
  const dup = await send(request, owner, "POST", LINKS, { taskId: task.id, kind: "note", targetId: noteId });
  expect(dup.status).toBe(409);

  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  try {
    await openTasks(page, 1280);
    await openCard(page, "Write caching summary");
    const links = detailsOf(page, "To do").getByRole("group", { name: "Links", exact: true });
    const items = links.getByRole("list", { name: "Task links", exact: true }).getByRole("listitem");
    await expect(items).toHaveCount(2);
    await btn(items, "Notes on caching").click();
    await expect(screenOf(page)).toHaveCount(0);
    await expect(page.getByLabel("Title", { exact: true })).toHaveValue("Notes on caching");
    await btn(adminMenu(page), "Tasks").click();
    await openCard(page, "Write caching summary");
    await btn(detailsOf(page, "To do").getByRole("group", { name: "Links", exact: true }).getByRole("listitem"), "Binary trees").click();
    await expect(screenOf(page)).toHaveCount(0);
    await expect(page.getByLabel("Title", { exact: true })).toHaveValue("Binary trees");
  } finally {
    await context.close();
  }
});

test("E2E-ACC-12: finishing a daily, weekly or monthly task creates exactly one fresh copy with the next due date, and a plain task creates none (§6.12)", async ({ request }) => {
  const { owner, ids } = await board(request);
  dbSetClock("2026-03-10T04:00:00.000Z");
  const note = await postNoteRecord(request, owner, "Plant care", "Home", "Water weekly");
  const day = await postTask(request, owner, ids.TODO, "Feed the cat", { dueDate: "2026-03-10", repeats: "daily" });
  const week = await postTask(request, owner, ids.TODO, "Water the plants", { dueDate: "2026-03-10", repeats: "weekly", description: "Every plant", priority: "high", points: 3 });
  const month = await postTask(request, owner, ids.TODO, "Pay the bills", { dueDate: "2026-03-10", repeats: "monthly" });
  const plain = await postTask(request, owner, ids.TODO, "One-off errand", { dueDate: "2026-03-10" });
  const home = await postTag(request, owner, "Home", 1);
  await tagTask(request, owner, week.id, [home.id]);
  expect((await send(request, owner, "POST", CHECK, { taskId: week.id, text: "Fill the can" })).status).toBe(200);
  const item = ((await send(request, owner, "GET", CHECK)).json as { items: { id: string }[] }).items[0];
  expect((await send(request, owner, "PATCH", CHECK + "?id=" + item.id, { done: true })).status).toBe(200);
  expect((await send(request, owner, "POST", NOTES, { taskId: week.id, text: "Watered twice" })).status).toBe(200);
  expect((await send(request, owner, "POST", TIME, { taskId: week.id, minutes: 25, date: "2026-03-09" })).status).toBe(200);
  expect((await send(request, owner, "POST", LINKS, { taskId: week.id, kind: "note", targetId: note })).status).toBe(200);
  const sprint = await postSprint(request, owner, "Sprint X", "2026-03-09", "2026-03-13");
  expect((await send(request, owner, "PUT", API + "?id=" + week.id, { title: week.title, description: "Every plant", priority: "high", dueDate: "2026-03-10", points: 3, sprintId: sprint.id, repeats: "weekly" })).status).toBe(200);

  for (const t of [day, week, month, plain]) expect((await moveTo(request, owner, t.id, ids.DONE)).status).toBe(200);
  const tasks = await listTasks(request, owner);
  expect(tasks).toHaveLength(7);
  const copyOf = (title: string): Task[] => tasks.filter((t) => t.title === title && t.columnId === ids.TODO);
  expect(copyOf("Feed the cat").map((t) => t.dueDate)).toEqual(["2026-03-11"]);
  expect(copyOf("Water the plants").map((t) => t.dueDate)).toEqual(["2026-03-17"]);
  expect(copyOf("Pay the bills").map((t) => t.dueDate)).toEqual(["2026-04-10"]);
  expect(copyOf("One-off errand")).toEqual([]);
  expect(tasks.filter((t) => t.title === "One-off errand")).toHaveLength(1);

  const copy = copyOf("Water the plants")[0];
  expect(copy).toMatchObject({ description: "Every plant", priority: "high", points: 3, finishedOn: null });
  const tagBody = (await send(request, owner, "GET", TAGS)).json as { links: { taskId: string; tagId: string }[] };
  expect(tagBody.links).toContainEqual({ taskId: copy.id, tagId: home.id });
  const items = ((await send(request, owner, "GET", CHECK)).json as { items: { taskId: string; text: string; done: boolean }[] }).items;
  expect(items.filter((i) => i.taskId === copy.id).map((i) => [i.text, i.done])).toEqual([["Fill the can", false]]);
  const links = ((await send(request, owner, "GET", LINKS)).json as { links: { taskId: string; targetId: string }[] }).links;
  expect(links.filter((l) => l.taskId === copy.id).map((l) => l.targetId)).toEqual([note]);
  const notes = ((await send(request, owner, "GET", NOTES)).json as { notes: { taskId: string }[] }).notes;
  expect(notes.filter((n) => n.taskId === copy.id)).toEqual([]);
  const time = (await send(request, owner, "GET", TIME)).json as { entries: { taskId: string }[]; timers: { taskId: string }[] };
  expect(time.entries.filter((e) => e.taskId === copy.id)).toEqual([]);
  const sprintLinks = ((await send(request, owner, "GET", SPRINTS)).json as { links: { taskId: string }[] }).links;
  expect(sprintLinks.map((l) => l.taskId)).toEqual([week.id]);
  const repeats = ((await send(request, owner, "GET", REPEATS)).json as { repeats: { period: string }[] }).repeats;
  expect(repeats.map((r) => r.period).sort()).toEqual(["daily", "monthly", "weekly"]);
});

test("E2E-ACC-13: deleting a task asks first; cancelling changes nothing and confirming removes the task with its checklist, notes, time and links (§6.13)", async ({ browser, request }) => {
  const { owner, ids } = await board(request);
  dbSetClock("2026-12-09T02:00:00.000Z");
  const doomed = await postTask(request, owner, ids.TODO, "Renew passport");
  const kept = await postTask(request, owner, ids.TODO, "Pay rent");
  const note = await postNoteRecord(request, owner, "Binary trees", "COMP101", "Body");
  for (const t of [doomed, kept]) {
    expect((await send(request, owner, "POST", CHECK, { taskId: t.id, text: "Step of " + t.title })).status).toBe(200);
    expect((await send(request, owner, "POST", NOTES, { taskId: t.id, text: "Note of " + t.title })).status).toBe(200);
    expect((await send(request, owner, "POST", TIME, { taskId: t.id, minutes: 10, date: "2026-12-08" })).status).toBe(200);
    expect((await send(request, owner, "POST", LINKS, { taskId: t.id, kind: "note", targetId: note })).status).toBe(200);
  }
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  try {
    await openTasks(page, 1280);
    const confirm = itemOf(page, "To do").getByRole("group", { name: "Confirm delete", exact: true });
    await openCard(page, "Renew passport");
    await btn(detailsOf(page, "To do"), "Delete").click();
    await expect(confirm).toContainText('Delete the task "Renew passport" permanently? This cannot be undone.');
    await btn(confirm, "Cancel").click();
    await expect(confirm).toHaveCount(0);
    expect((await listTasks(request, owner)).map((t) => t.title)).toEqual(["Renew passport", "Pay rent"]);
    expect(((await send(request, owner, "GET", CHECK)).json as { items: unknown[] }).items).toHaveLength(2);

    await btn(detailsOf(page, "To do"), "Delete").click();
    await btn(confirm, "Confirm delete").click();
    await expect(statusOf(page, "Task deleted")).toBeVisible();
    await expect(cardButtons(page, "To do")).toHaveText(["Pay rent"]);
    await reopen(page);
    await expect(cardButtons(page, "To do")).toHaveText(["Pay rent"]);
  } finally {
    await context.close();
  }
  expect((await listTasks(request, owner)).map((t) => t.id)).toEqual([kept.id]);
  const items = ((await send(request, owner, "GET", CHECK)).json as { items: { taskId: string }[] }).items;
  const notes = ((await send(request, owner, "GET", NOTES)).json as { notes: { taskId: string }[] }).notes;
  const time = (await send(request, owner, "GET", TIME)).json as { entries: { taskId: string }[] };
  const links = ((await send(request, owner, "GET", LINKS)).json as { links: { taskId: string }[] }).links;
  for (const rows of [items, notes, time.entries, links]) expect(rows.map((r) => r.taskId)).toEqual([kept.id]);
  expect((await send(request, owner, "DELETE", API + "?id=" + doomed.id)).status).toBe(404);
});

test("E2E-ACC-14: the board filters by tag, priority, overdue and text, and the filters combine and clear (§6.14)", async ({ browser, request }) => {
  const { owner, ids } = await board(request);
  dbSetClock(CLOCK_9_DEC);
  const study = await postTag(request, owner, "Study", 1);
  const a = await postTask(request, owner, ids.TODO, "Renew domain", { priority: "high", dueDate: "2026-12-08" });
  const b = await postTask(request, owner, ids.TODO, "Old invoice", { priority: "low", dueDate: "2026-12-01" });
  const c = await postTask(request, owner, ids.TODO, "Plan exam", { priority: "high", dueDate: "2026-12-20" });
  await postTask(request, owner, ids.TODO, "Gym plan", { priority: "high", dueDate: "2026-12-05" });
  for (const t of [a, b, c]) await tagTask(request, owner, t.id, [study.id]);
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  try {
    await openTasks(page, 1280);
    const filters = screenOf(page).getByRole("group", { name: "Task filters", exact: true });
    const choices = filters.getByRole("group", { name: "Filter choices", exact: true });
    const count = filters.getByRole("status");
    await btn(filters, "Filters").click();
    await expect(choices).toBeVisible();
    await choices.getByLabel("Tag", { exact: true }).selectOption({ label: "Study" });
    await expect(count).toHaveText("3 of 4 tasks");
    await choices.getByLabel("Priority", { exact: true }).selectOption({ label: "High" });
    await expect(count).toHaveText("2 of 4 tasks");
    await expect(cardButtons(page, "To do")).toHaveText(["Renew domain", "Plan exam"]);
    await choices.getByRole("checkbox", { name: "Overdue", exact: true }).check();
    await expect(count).toHaveText("1 of 4 tasks");
    await expect(cardButtons(page, "To do")).toHaveText(["Renew domain"]);
    await choices.getByRole("checkbox", { name: "Overdue", exact: true }).uncheck();
    await choices.getByRole("textbox", { name: "Search tasks", exact: true }).fill("exam");
    await expect(cardButtons(page, "To do")).toHaveText(["Plan exam"]);
    await btn(filters, "Clear filters").click();
    await expect(cardButtons(page, "To do")).toHaveText(["Renew domain", "Old invoice", "Plan exam", "Gym plan"]);
  } finally {
    await context.close();
  }
  expect(await listTasks(request, owner)).toHaveLength(4);
});

test("E2E-ACC-15: the Overview shows a My tasks card with overdue, due this week and in-progress tasks and opens the board (§6.15)", async ({ browser, request }) => {
  const { owner, ids } = await board(request);
  dbSetClock(CLOCK_9_DEC);
  await postTask(request, owner, ids.TODO, "Renew domain", { dueDate: "2026-12-08" });
  await postTask(request, owner, ids.TODO, "Book dentist", { dueDate: "2026-12-10" });
  await postTask(request, owner, ids.TODO, "Plan holiday");
  await postTask(request, owner, ids.PROG, "Write notes");
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  try {
    await page.goto(PANEL);
    await expect(page.getByRole("heading", { level: 2, name: "Overview", exact: true })).toBeVisible();
    const card = page.getByRole("group", { name: "My tasks", exact: true });
    await expect(card).toBeVisible();
    await expect(card.getByRole("heading", { level: 4 })).toHaveText(["Overdue 1", "Due this week 1", "In progress 1"]);
    await expect(card.getByRole("list", { name: "Overdue task titles", exact: true }).getByRole("listitem")).toHaveText(["Renew domain"]);
    await expect(card.getByRole("list", { name: "Due this week task titles", exact: true }).getByRole("listitem")).toHaveText(["Book dentist"]);
    await expect(card.getByRole("list", { name: "In progress task titles", exact: true }).getByRole("listitem")).toHaveText(["Write notes"]);
    await btn(card, "Open Tasks").click();
    await expect(screenOf(page)).toBeVisible();
    await expect(btn(adminMenu(page), "Tasks")).toHaveAttribute("aria-current", "page");
  } finally {
    await context.close();
  }
});

test("E2E-ACC-16: a task due yesterday in Singapore time shows as overdue and one due today does not, even while UTC is still the day before (§6.16)", async ({ browser, request }) => {
  const { owner, ids } = await board(request);
  for (const clock of [CLOCK_9_DEC, CLOCK_9_DEC_EARLY]) {
    dbSetClock(clock);
    for (const t of await listTasks(request, owner)) await send(request, owner, "DELETE", API + "?id=" + t.id);
    await postTask(request, owner, ids.TODO, "Due yesterday", { dueDate: "2026-12-08" });
    await postTask(request, owner, ids.TODO, "Due today", { dueDate: "2026-12-09" });
    const { context, page } = await newOwnerContext(browser, 1280, { light: true });
    try {
      await openTasks(page, 1280);
      await expect(cardsIn(page, "To do").filter({ hasText: "Due yesterday" })).toContainText("Overdue");
      await expect(cardsIn(page, "To do").filter({ hasText: "Due today" })).not.toContainText("Overdue");
      await expect(cardsIn(page, "To do").filter({ hasText: "Due today" })).toContainText("Due today");
      await page.goto(PANEL);
      const card = page.getByRole("group", { name: "My tasks", exact: true });
      await expect(card.getByRole("list", { name: "Overdue task titles", exact: true }).getByRole("listitem")).toHaveText(["Due yesterday"]);
    } finally {
      await context.close();
    }
  }
});

// The browser's push objects are replaced by a stand-in; the real push services are not reachable.
async function stubPush(context: BrowserContext, endpoint: string): Promise<void> {
  await context.addInitScript((ep) => {
    const KEY_STATE = "__pushStub";
    let saved: string | null = null;
    try {
      saved = window.localStorage.getItem(KEY_STATE);
    } catch {
      saved = null;
    }
    const state: { permission: string; sub: boolean } = saved ? JSON.parse(saved) : { permission: "default", sub: false };
    const keep = (): void => {
      try {
        window.localStorage.setItem(KEY_STATE, JSON.stringify(state));
      } catch {
        /* an opaque document keeps no state */
      }
    };
    const made = () => ({
      endpoint: ep,
      expirationTime: null,
      toJSON: () => ({ endpoint: ep, expirationTime: null, keys: { p256dh: "B" + "p".repeat(86), auth: "a".repeat(22) } }),
      unsubscribe: async () => {
        state.sub = false;
        keep();
        return true;
      },
    });
    if ("Notification" in window) {
      Object.defineProperty(Notification, "permission", { configurable: true, get: () => state.permission });
      Notification.requestPermission = async () => {
        if (state.permission === "default") {
          state.permission = "granted";
          keep();
        }
        return state.permission as NotificationPermission;
      };
    }
    if ("PushManager" in window) {
      PushManager.prototype.getSubscription = async () => (state.sub ? (made() as unknown as PushSubscription) : null);
      PushManager.prototype.subscribe = async () => {
        state.sub = true;
        keep();
        return made() as unknown as PushSubscription;
      };
    }
    if ("serviceWorker" in navigator) {
      ServiceWorkerRegistration.prototype.showNotification = async () => {};
      const realGet = ServiceWorkerContainer.prototype.getRegistration;
      ServiceWorkerContainer.prototype.getRegistration = async function (...args: [string?]) {
        const real = await realGet.apply(this, args);
        if (real || !state.sub || args[0] !== "/bright-warm-greenhouse/") return real;
        return { scope: new URL("/bright-warm-greenhouse/", location.href).href, active: {}, pushManager: { getSubscription: async () => made(), subscribe: async () => made() } } as unknown as ServiceWorkerRegistration;
      };
    }
  }, endpoint);
}
const heldEndpoints = (): string[] => ((readDbFile().push_subscriptions ?? []) as { endpoint: string }[]).map((e) => e.endpoint);

test("E2E-ACC-17: the owner turns reminders on and off for the browser, and the daily run sends it one notification with titles, due dates and a link (§6.17)", async ({ browser, request }) => {
  const { owner, ids } = await board(request);
  await postTask(request, owner, ids.TODO, "Renew domain", { dueDate: "2026-12-08" });
  await postTask(request, owner, ids.TODO, "Pay hosting", { dueDate: "2026-12-09" });
  await postTask(request, owner, ids.TODO, "Plan trip", { dueDate: "2026-12-12" });
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  await stubPush(context, SUB_A.endpoint);
  try {
    await openTasks(page, 1280);
    const toggle = page.getByRole("group", { name: "Task reminders", exact: true });
    await expect(toggle).toContainText("Reminders are off in this browser");
    await toggle.getByRole("button").click();
    await expect(toggle).toContainText("Reminders are on in this browser");
    expect(heldEndpoints()).toEqual([SUB_A.endpoint]);
    await reopen(page);
    await expect(toggle).toContainText("Reminders are on in this browser");

    dbSetClock(CLOCK_9_DEC_0800);
    const run = await send(request, null, "GET", DAILY, undefined, SCHEDULER());
    expect([run.status, run.json]).toEqual([200, { result: "sent" }]);
    const lines = pushLines();
    expect(lines).toHaveLength(1);
    expect(lines[0].endpoint).toBe(SUB_A.endpoint);
    expect(lines[0].payload.body).toBe("Renew domain (due 8 Dec 2026)\nPay hosting (due 9 Dec 2026)");
    expect(lines[0].payload.url).toBe(PANEL);
    expect(JSON.stringify(lines[0].payload)).not.toContain("Plan trip");

    await toggle.getByRole("button").click();
    await expect(toggle).toContainText("Reminders are off in this browser");
    expect(heldEndpoints()).toEqual([]);
  } finally {
    await context.close();
  }
});

test("E2E-ACC-18: when nothing is overdue or due the daily run sends nothing, and a request without CRON_SECRET is refused (§6.17)", async ({ request }) => {
  const { owner, ids } = await board(request);
  expect((await send(request, owner, "PUT", REMINDERS, SUB_A)).status).toBe(200);
  await postTask(request, owner, ids.TODO, "Plan trip", { dueDate: "2026-12-12" });
  await postTask(request, owner, ids.TODO, "Read a book");
  await postTask(request, owner, ids.DONE, "Renew domain", { dueDate: "2026-12-08" });
  dbSetClock(CLOCK_9_DEC_0800);
  const quiet = await send(request, null, "GET", DAILY, undefined, SCHEDULER());
  expect([quiet.status, quiet.json]).toEqual([200, { result: "nothing-due" }]);
  expect(pushLines()).toEqual([]);
  await postTask(request, owner, ids.TODO, "Pay hosting", { dueDate: "2026-12-09" });
  const badHeaders: Record<string, string>[] = [{}, { authorization: "Bearer " + "x".repeat(CRON_SECRET.length) }, { "user-agent": "visitor" }];
  for (const headers of badHeaders) {
    const refused = await send(request, null, "GET", DAILY, undefined, headers);
    expect([refused.status, refused.json]).toEqual([401, { error: "unauthorized" }]);
    expect(refused.text).not.toContain("Pay hosting");
  }
  const withCookie = await send(request, owner, "GET", DAILY);
  expect(withCookie.status).toBe(401);
  expect(pushLines()).toEqual([]);
});

test("E2E-ACC-19: an Ask question that names no course is answered from a task and lists it as a source that opens the task (§6.18)", async ({ browser, request }) => {
  const { owner, ids } = await board(request);
  const desc = "The registrar sends the invoice in March";
  const task = await postTask(request, owner, ids.TODO, "Renew domain", { description: desc });
  await postTask(request, owner, ids.TODO, "Book dentist", { description: "Call the clinic" });
  const reply = await send(request, owner, "POST", ASK_API, { question: "When does the registrar send the invoice?" });
  expect(reply.status).toBe(200);
  expect(reply.json).toEqual({ status: "answered", answer: "From your notes: " + desc, sources: [{ id: task.id, title: "Renew domain", kind: "task" }] });

  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  try {
    await page.goto(PANEL);
    await expect(page.getByRole("heading", { level: 2, name: "Overview", exact: true })).toBeVisible();
    await btn(adminMenu(page), "Knowledge base").click();
    await btn(page.getByRole("group", { name: "Knowledge base areas", exact: true }), "Ask").click();
    const ask = page.locator('section[aria-label="Ask your notes"]');
    await ask.getByRole("textbox", { name: "Your question", exact: true }).fill("When does the registrar send the invoice?");
    await btn(ask, "Ask").click();
    const sources = ask.getByRole("list", { name: "Sources", exact: true }).last();
    await expect(sources).toBeVisible({ timeout: 8000 });
    await expect(sources).toContainText("Task");
    await btn(sources, "Renew domain").click();
    await expect(page.getByRole("group", { name: "Task details", exact: true })).toBeVisible();
    await expect(page.getByRole("group", { name: "Task details", exact: true })).toContainText("Renew domain");
  } finally {
    await context.close();
  }
});

test("E2E-ACC-20: a question limited to a course never uses tasks (§6.18)", async ({ request }) => {
  const { owner, ids } = await board(request);
  await postTask(request, owner, ids.TODO, "Renew domain", { description: "The registrar sends the invoice in March" });
  await postNoteRecord(request, owner, "Contract law", "Law", "Statutes bind the parties");
  forgetServices();
  const scoped = await send(request, owner, "POST", ASK_API, { question: "What do statutes do to the parties?", courses: ["Law"] });
  expect(scoped.status).toBe(200);
  expect((scoped.json as { sources: { title: string; kind?: string }[] }).sources.map((s) => s.title)).toEqual(["Contract law"]);
  const both = JSON.stringify(embedLines()) + JSON.stringify(answerLines());
  for (const word of ["Renew domain", "registrar", "invoice"]) expect(both).not.toContain(word);
  const asked = await send(request, owner, "POST", ASK_API, { question: "When does the registrar send the invoice?", courses: ["Law"] });
  expect(asked.status).toBe(200);
  expect(asked.text).not.toContain("Renew domain");
});

const TASK_ROUTES: { url: string; methods: string[] }[] = [
  { url: API, methods: ["GET", "POST", "PUT", "DELETE"] },
  { url: COLUMNS, methods: ["GET", "POST", "PUT", "DELETE"] },
  { url: MOVE, methods: ["POST"] },
  { url: DONE_API, methods: ["GET", "PUT"] },
  { url: REPEATS, methods: ["GET"] },
  { url: SPRINTS, methods: ["GET", "POST", "DELETE"] },
  { url: LINKS, methods: ["GET", "POST", "DELETE"] },
  { url: TAGS, methods: ["GET", "POST", "PUT", "DELETE", "PATCH"] },
  { url: CHECK, methods: ["GET", "POST", "PUT", "PATCH", "DELETE"] },
  { url: NOTES, methods: ["GET", "POST", "PUT", "DELETE"] },
  { url: TIME, methods: ["GET", "POST", "PUT", "DELETE"] },
  { url: REMINDERS, methods: ["GET", "POST", "PUT", "DELETE"] },
];
const PUBLIC_PAGES = ["/", "/blog/", "/rss.xml", "/sitemap.xml", "/robots.txt"];
const scriptsOf = (html: string): string[] => {
  const found: string[] = [];
  for (const tag of html.match(/<script\b[^>]*>/g) ?? []) {
    const src = /\ssrc="([^"]+)"/.exec(tag)?.[1];
    if (src !== undefined && (src.endsWith(".js") || src.includes(".js?"))) found.push(src.replace(/&amp;/g, "&"));
  }
  return found;
};

test("E2E-ACC-21: every task route refuses a request without the owner's sign-in, and no public page, feed or sitemap holds a task title (§6.19)", async ({ request }) => {
  const { owner, ids } = await board(request);
  const secret = await postTask(request, owner, ids.TODO, "Secret Task Gamma", { description: "Hidden Delta", dueDate: "2026-12-20" });
  for (const route of TASK_ROUTES) {
    for (const method of route.methods) {
      const url = route.url + (method === "PUT" || method === "DELETE" || method === "PATCH" ? "?id=" + secret.id + "&taskId=" + secret.id : "");
      for (const [label, cookie, status] of [["none", null, 401], ["other", await otherCookie(), 403]] as const) {
        const reply = await send(request, cookie, method, url, method === "GET" || method === "DELETE" ? undefined : { columnId: ids.TODO, title: "Intruder", name: "x", id: secret.id });
        expect([route.url, method, label, reply.status]).toEqual([route.url, method, label, status]);
        expect(reply.text).not.toContain("Secret Task Gamma");
        expect(reply.text).not.toContain("Hidden Delta");
      }
    }
  }
  const daily = await send(request, null, "GET", DAILY);
  expect(daily.status).toBe(401);
  expect((await listTasks(request, owner)).map((t) => t.title)).toEqual(["Secret Task Gamma"]);

  const bodies: Record<string, string> = {};
  for (const url of PUBLIC_PAGES) {
    const reply = await send(request, null, "GET", url);
    expect([url, reply.status]).toEqual([url, 200]);
    bodies[url] = reply.text;
    for (const word of ["Secret Task Gamma", "Hidden Delta"]) expect([url, word, reply.text.includes(word)]).toEqual([url, word, false]);
  }
  for (const url of ["/", "/blog/"]) {
    for (const src of scriptsOf(bodies[url])) {
      const script = await send(request, null, "GET", src);
      expect(script.status).toBe(200);
      for (const word of ["Secret Task Gamma", "Hidden Delta"]) expect([src, word, script.text.includes(word)]).toEqual([src, word, false]);
    }
  }
});

test("E2E-ACC-22: every board screen fits 375 px without sideways scrolling in the light and the dark theme (§6.20)", async ({ browser, request }) => {
  test.setTimeout(120000);
  const { owner, ids } = await board(request);
  dbSetClock(CLOCK_9_DEC);
  const study = await postTag(request, owner, "Study", 1);
  const note = await postNoteRecord(request, owner, "Binary trees", "COMP101", "Body");
  const sprint = await postSprint(request, owner, "Sprint 12", "2026-12-07", "2026-12-11");
  const t = await postTask(request, owner, ids.TODO, "A rather long task title that has to wrap on a narrow phone screen without any sideways scrolling", {
    description: "Book the **appointment** first, then a very long unbroken description line to wrap",
    priority: "high",
    dueDate: "2026-12-08",
    points: 5,
    sprintId: sprint.id,
    repeats: "weekly",
  });
  await postTask(request, owner, ids.PROG, "Write notes", { dueDate: "2026-12-10" });
  await tagTask(request, owner, t.id, [study.id]);
  expect((await send(request, owner, "POST", CHECK, { taskId: t.id, text: "A checklist step that is also fairly long to wrap" })).status).toBe(200);
  expect((await send(request, owner, "POST", NOTES, { taskId: t.id, text: "A dated note on the task" })).status).toBe(200);
  expect((await send(request, owner, "POST", TIME, { taskId: t.id, minutes: 25, date: "2026-12-08" })).status).toBe(200);
  expect((await send(request, owner, "POST", LINKS, { taskId: t.id, kind: "note", targetId: note })).status).toBe(200);
  for (const theme of ["light", "dark"] as const) {
    const { context, page } = await newOwnerContext(browser, 375, { light: theme === "light" });
    await page.addInitScript((t) => {
      try {
        localStorage.setItem("theme", t);
      } catch {
        /* none */
      }
    }, theme);
    try {
      await page.goto(PANEL);
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      await expect(page.getByRole("group", { name: "My tasks", exact: true })).toBeVisible();
      expect(await pageWidth(page), "overview " + theme).toBeLessThanOrEqual(375);
      await btn(mainBar(page), "Menu").click();
      await btn(sheetOf(page), "Tasks").click();
      await expect(screenOf(page)).toBeVisible();
      expect(await pageWidth(page), "board " + theme).toBeLessThanOrEqual(375);
      await openCard(page, "A rather long task title");
      await expect(detailsOf(page, "To do")).toBeVisible();
      expect(await pageWidth(page), "details " + theme).toBeLessThanOrEqual(375);
      await btn(detailsOf(page, "To do"), "Edit task").click();
      await expect(formOf(page, "Change task")).toBeVisible();
      expect(await pageWidth(page), "form " + theme).toBeLessThanOrEqual(375);
      await btn(formOf(page, "Change task"), "Cancel").click();
      await screenOf(page).getByLabel("Show sprint", { exact: true }).selectOption({ label: "Sprint 12" });
      await btn(screenOf(page).getByRole("group", { name: "Sprint planning", exact: true }), "Burndown").click({ timeout: 5000 });
      await expect(screenOf(page).locator('section[aria-label="Sprint burndown"]')).toBeVisible();
      expect(await pageWidth(page), "burndown " + theme).toBeLessThanOrEqual(375);
      const filters = screenOf(page).getByRole("group", { name: "Task filters", exact: true });
      await btn(filters, "Filters").click();
      expect(await pageWidth(page), "filters " + theme).toBeLessThanOrEqual(375);
      await btn(screenOf(page), "Manage tags").click();
      expect(await pageWidth(page), "tags " + theme).toBeLessThanOrEqual(375);
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    } finally {
      await context.close();
    }
  }
});

// ===================================================================================================
// §5 hard constraints
// ===================================================================================================

test("E2E-ACC-23: a visitor and another Google account are refused every read and write on tasks, columns, tags, checklists, notes, time, sprints, links and subscriptions, and nothing changes (§5.1)", async ({ request, browser, baseURL }) => {
  const { owner, ids } = await board(request);
  const task = await postTask(request, owner, ids.TODO, "Secret Task Gamma");
  const tag = await postTag(request, owner, "Secret Tag", 1);
  const sprint = await postSprint(request, owner, "Secret Sprint", "2026-12-07", "2026-12-11");
  expect((await send(request, owner, "POST", CHECK, { taskId: task.id, text: "Secret step" })).status).toBe(200);
  expect((await send(request, owner, "POST", NOTES, { taskId: task.id, text: "Secret note" })).status).toBe(200);
  expect((await send(request, owner, "POST", TIME, { taskId: task.id, minutes: 7, date: "2026-12-08" })).status).toBe(200);
  expect((await send(request, owner, "PUT", REMINDERS, SUB_A)).status).toBe(200);
  const before = JSON.stringify(readDbFile());

  const attempts: [string, string, unknown][] = [
    ["POST", API, { columnId: ids.TODO, title: "Intruder", description: "", priority: "medium", dueDate: null }],
    ["PUT", API + "?id=" + task.id, { title: "Hacked", description: "", priority: "low", dueDate: null }],
    ["DELETE", API + "?id=" + task.id, undefined],
    ["POST", MOVE, { id: task.id, columnId: ids.DONE, index: null }],
    ["POST", COLUMNS, { name: "Intruder column" }],
    ["PUT", COLUMNS + "?id=" + ids.TODO, { name: "Hacked" }],
    ["DELETE", COLUMNS + "?id=" + ids.PROG, undefined],
    ["PUT", DONE_API, { columnId: ids.TODO }],
    ["POST", TAGS, { name: "Intruder tag", colour: 2 }],
    ["DELETE", TAGS + "?id=" + tag.id, undefined],
    ["PATCH", TAGS + "?taskId=" + task.id, { tagIds: [tag.id] }],
    ["POST", CHECK, { taskId: task.id, text: "Intruder step" }],
    ["POST", NOTES, { taskId: task.id, text: "Intruder note" }],
    ["POST", TIME, { taskId: task.id, minutes: 99, date: "2026-12-08" }],
    ["PUT", TIME + "?taskId=" + task.id, undefined],
    ["POST", SPRINTS, { name: "Intruder sprint", startDate: "2026-12-07", endDate: "2026-12-11" }],
    ["DELETE", SPRINTS + "?id=" + sprint.id, undefined],
    ["POST", LINKS, { taskId: task.id, kind: "post", targetId: "x" }],
    ["PUT", REMINDERS, SUB_B],
    ["DELETE", REMINDERS, SUB_A],
    ["GET", API, undefined],
    ["GET", TAGS, undefined],
    ["GET", CHECK, undefined],
    ["GET", NOTES, undefined],
    ["GET", TIME, undefined],
    ["GET", SPRINTS, undefined],
    ["GET", LINKS, undefined],
  ];
  for (const [label, cookie, status] of [["visitor", null, 401], ["other account", await otherCookie(), 403]] as const) {
    for (const [method, url, body] of attempts) {
      const reply = await send(request, cookie, method, url, body);
      expect([label, method, url, reply.status]).toEqual([label, method, url, status]);
      for (const word of ["Secret Task Gamma", "Secret Tag", "Secret Sprint", "Secret step", "Secret note", "Intruder"]) expect(reply.text).not.toContain(word);
    }
    const malformed = await request.fetch(API, { method: "POST", headers: cookie === null ? { "content-type": "application/json" } : { cookie, "content-type": "application/json" }, data: "{not json", maxRedirects: 0 });
    expect(malformed.status()).toBe(status);
  }
  expect(JSON.stringify(readDbFile())).toBe(before);

  const noneContext = await browser.newContext({ baseURL });
  const nonePage = await noneContext.newPage();
  await nonePage.goto(PANEL);
  await expect(nonePage.getByText("Sign in with Google").first()).toBeVisible();
  expect(await nonePage.locator("body").innerText()).not.toContain("Secret Task Gamma");
  await noneContext.close();
  const otherContext = await browser.newContext({ baseURL });
  await otherContext.addCookies([{ name: SESSION_COOKIE, value: await tokenOf(OTHER()), url: baseURL ?? "http://localhost:3100" }]);
  const otherPage = await otherContext.newPage();
  await otherPage.goto(PANEL);
  await expect(otherPage.getByText("This account is not allowed to use the admin panel.").first()).toBeVisible();
  expect(await otherPage.locator("body").innerText()).not.toContain("Secret Task Gamma");
  await otherContext.close();
});

test("E2E-ACC-24: no public page, feed, sitemap or robots.txt contains task data, and public scripts load no board, drag-and-drop, chart, push or service-worker code (§5.2)", async ({ request }) => {
  const { owner, ids } = await board(request);
  const task = await postTask(request, owner, ids.TODO, "Secret Task Omega", { description: "Hidden Sigma", dueDate: "2026-12-20" });
  const tag = await postTag(request, owner, "Secret Tag Omega", 3);
  await tagTask(request, owner, task.id, [tag.id]);
  await postSprint(request, owner, "Secret Sprint Omega", "2026-12-07", "2026-12-11");
  expect((await send(request, owner, "PUT", REMINDERS, SUB_A)).status).toBe(200);
  const bodies: Record<string, string> = {};
  for (const url of [...PUBLIC_PAGES, "/blog/no-such-post/"]) {
    const reply = await send(request, null, "GET", url);
    bodies[url] = reply.text;
    for (const word of ["Secret Task Omega", "Hidden Sigma", "Secret Tag Omega", "Secret Sprint Omega", "Renew passport"]) {
      expect([url, word, reply.text.includes(word)]).toEqual([url, word, false]);
    }
  }
  expect(bodies["/robots.txt"]).not.toContain("tasks");
  expect(bodies["/sitemap.xml"]).not.toContain("/tasks");
  expect(bodies["/sitemap.xml"]).not.toContain("bright-warm-greenhouse");
  const forbidden = ["Tasks board", "/api/admin/tasks/", "/api/admin/reminders", "reminder-worker", "Task reminders", "To pick up a draggable item", "Sprint burndown", "recharts-wrapper", "Add task"];
  let scripts = 0;
  for (const url of ["/", "/blog/"]) {
    for (const src of scriptsOf(bodies[url])) {
      scripts += 1;
      const script = await send(request, null, "GET", src);
      expect(script.status).toBe(200);
      for (const word of forbidden) expect([url, src, word, script.text.includes(word)]).toEqual([url, src, word, false]);
    }
    for (const word of forbidden) expect([url, word, bodies[url].includes(word)]).toEqual([url, word, false]);
  }
  expect(scripts).toBeGreaterThan(0);
  const worker = await send(request, null, "GET", "/reminder-worker.js");
  expect(worker.status).toBe(200);
  expect(worker.text).not.toContain("Secret Task Omega");
  const registrations = (await send(request, null, "GET", "/")).text;
  expect(registrations).not.toContain("serviceWorker.register");
});

test("E2E-ACC-25: task text goes only to the search and answer services, only for a question with no course; tags, priority, due date, column, sprint and time are never sent (§5.3)", async ({ request }) => {
  const { owner, ids } = await board(request);
  const column = await send(request, owner, "POST", COLUMNS, { name: "Waiting Omega" });
  const waiting = (column.json as { column: { id: string } }).column.id;
  const tag = await postTag(request, owner, "Tagzeta", 4);
  const sprint = await postSprint(request, owner, "Sprint Omega", "2026-12-07", "2026-12-11");
  const desc = "The registrar sends the invoice in March";
  const task = await postTask(request, owner, waiting, "Renew domain", { description: desc, priority: "urgent", dueDate: "2026-12-20", points: 7, sprintId: sprint.id });
  await tagTask(request, owner, task.id, [tag.id]);
  expect((await send(request, owner, "POST", TIME, { taskId: task.id, minutes: 7, date: "2026-12-08" })).status).toBe(200);
  forgetServices();
  const reply = await send(request, owner, "POST", ASK_API, { question: "When does the registrar send the invoice?" });
  expect(reply.status).toBe(200);
  expect((reply.json as { sources: { kind: string }[] }).sources.map((s) => s.kind)).toEqual(["task"]);
  const sent = JSON.stringify(embedLines()) + JSON.stringify(answerLines());
  expect(sent).toContain("Renew domain");
  expect(sent).toContain(desc);
  for (const word of ["Tagzeta", "urgent", "Urgent", "2026-12-20", "20 Dec", "Waiting Omega", "Sprint Omega", "2026-12-07", "points"]) {
    expect([word, sent.includes(word)]).toEqual([word, false]);
  }
  expect(pushLines()).toEqual([]);
  // A question that names a course sends no task text at all.
  forgetServices();
  await postNoteRecord(request, owner, "Contract law", "Law", "Statutes bind the parties");
  forgetServices();
  const scoped = await send(request, owner, "POST", ASK_API, { question: "What do statutes do to the parties?", courses: ["Law"] });
  expect(scoped.status).toBe(200);
  const scopedSent = JSON.stringify(embedLines()) + JSON.stringify(answerLines());
  for (const word of ["Renew domain", "registrar", "invoice"]) expect(scopedSent).not.toContain(word);
  // The reminder holds titles and due dates only.
  expect((await send(request, owner, "PUT", REMINDERS, SUB_A)).status).toBe(200);
  await send(request, owner, "PUT", API + "?id=" + task.id, { title: "Renew domain", description: desc, priority: "urgent", dueDate: "2026-12-09", points: 7, sprintId: sprint.id });
  dbSetClock(CLOCK_9_DEC_0800);
  const run = await send(request, null, "GET", DAILY, undefined, SCHEDULER());
  expect(run.json).toEqual({ result: "sent" });
  const message = JSON.stringify(pushLines());
  expect(message).toContain("Renew domain");
  for (const word of [desc, "Tagzeta", "urgent", "Waiting Omega", "Sprint Omega", "points"]) expect([word, message.includes(word)]).toEqual([word, false]);
  void ids;
  // Static: the only outside hosts the server code names are the search, answer and storage services.
  const hosts = spawnSync("git", ["grep", "--untracked", "-hoE", "https?://[a-zA-Z0-9.-]+", "--", "src", ":!src/app/components"], { cwd: process.cwd(), encoding: "utf8" }).stdout.split("\n").filter((l) => l !== "");
  const allowed = new Set(["https://thegoldenpothos.xyz", "https://stand-in.invalid", "https://api.deepinfra.com", "https://api.anthropic.com", "http://www.w3.org"]);
  for (const host of hosts) expect([host, allowed.has(host)]).toEqual([host, true]);
});

test("E2E-ACC-26: a failed save keeps what the owner typed and says so, a failed move puts the task back, and removing a column that holds tasks is refused, so nothing is lost (§5.4)", async ({ browser, request }) => {
  const { owner, ids } = await board(request);
  const kept = await postTask(request, owner, ids.TODO, "Pay rent");
  expect((await send(request, owner, "POST", CHECK, { taskId: kept.id, text: "Step one" })).status).toBe(200);
  expect((await send(request, owner, "POST", NOTES, { taskId: kept.id, text: "A note" })).status).toBe(200);
  expect((await send(request, owner, "POST", TIME, { taskId: kept.id, minutes: 10, date: "2026-12-08" })).status).toBe(200);
  const refused = await send(request, owner, "DELETE", COLUMNS + "?id=" + ids.TODO);
  expect([refused.status, refused.json]).toEqual([409, { error: "has-tasks" }]);
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  try {
    await openTasks(page, 1280);
    await btn(itemOf(page, "In progress"), "Add task").click();
    const form = formOf(page, "New task");
    await titleOf(form).fill("Renew passport");
    await descriptionOf(form).fill("Book the **appointment** first");
    await priorityOf(form).selectOption({ label: "High" });
    dbBreak();
    await btn(form, "Save").click();
    await expect(form.getByRole("alert").filter({ hasText: "The task could not be saved. Try again." })).toBeVisible();
    await expect(titleOf(form)).toHaveValue("Renew passport");
    await expect(descriptionOf(form)).toHaveValue("Book the **appointment** first");
    await expect(priorityOf(form)).toHaveValue("high");
    dbFix();
    expect((await listTasks(request, owner)).map((t) => t.title)).toEqual(["Pay rent"]);
    await btn(form, "Save").click();
    await expect(statusOf(page, "Task added")).toBeVisible();
    await expect(cardButtons(page, "In progress")).toHaveText(["Renew passport"]);

    await openCard(page, "Pay rent");
    dbBreak();
    await btn(moveGroupOf(page, "To do"), "Move to").click();
    await btn(columnGroupOf(page, "To do"), "Done").click();
    dbFix();
    await expect(cardButtons(page, "To do")).toHaveText(["Pay rent"]);
    await expect(cardButtons(page, "Done")).toHaveCount(0);
  } finally {
    await context.close();
  }
  const after = await listTasks(request, owner);
  expect(after.map((t) => [t.title, t.columnId])).toEqual([["Pay rent", ids.TODO], ["Renew passport", ids.PROG]]);
  // A failed task save, move or delete at the server changes nothing else.
  dbMark();
  expect((await send(request, owner, "DELETE", API + "?id=" + kept.id)).status).toBe(503);
  expect((await moveTo(request, owner, kept.id, ids.DONE)).status).toBe(503);
  dbUnmark();
  expect(await listTasks(request, owner)).toEqual(after);
  expect(((await send(request, owner, "GET", CHECK)).json as { items: unknown[] }).items).toHaveLength(1);
  expect(((await send(request, owner, "GET", NOTES)).json as { notes: unknown[] }).notes).toHaveLength(1);
  expect(((await send(request, owner, "GET", TIME)).json as { entries: unknown[] }).entries).toHaveLength(1);
  // A delete only happens with an existing id; an unknown or malformed one removes nothing.
  expect((await send(request, owner, "DELETE", API + "?id=" + GONE)).status).toBe(404);
  expect((await send(request, owner, "DELETE", API + "?id=not-an-id")).status).toBe(400);
  expect(await listTasks(request, owner)).toEqual(after);
});

test("E2E-ACC-27: at most one reminder goes out a day, none when nothing is due, only the scheduler's secret opens the run, and only opted-in browsers receive it (§5.5)", async ({ request }) => {
  const { owner, ids } = await board(request);
  await postTask(request, owner, ids.TODO, "Renew domain", { dueDate: "2026-12-08" });
  // Nobody opted in: nothing is sent and nothing is recorded as sent.
  dbSetClock(CLOCK_9_DEC_0800);
  const nobody = await send(request, null, "GET", DAILY, undefined, SCHEDULER());
  expect(nobody.status).toBe(200);
  expect(pushLines()).toEqual([]);
  expect((await send(request, owner, "PUT", REMINDERS, SUB_A)).status).toBe(200);
  // A refused trigger sends nothing.
  const badHeaders: Record<string, string>[] = [{}, { authorization: "Bearer wrong" }, { authorization: CRON_SECRET }];
  for (const headers of badHeaders) {
    const reply = await send(request, null, "GET", DAILY, undefined, headers);
    expect(reply.status).toBe(401);
  }
  expect((await send(request, owner, "GET", DAILY)).status).toBe(401);
  expect(pushLines()).toEqual([]);
  // Several triggers on one Singapore day, even at once, send one reminder.
  const burst = await Promise.all([1, 2, 3].map(() => send(request, null, "GET", DAILY, undefined, SCHEDULER())));
  for (const reply of burst) expect(reply.status).toBe(200);
  dbSetClock("2026-12-09T15:59:00.000Z");
  await send(request, null, "GET", DAILY, undefined, SCHEDULER());
  const sentToday = pushLines().filter((l) => l.endpoint === SUB_A.endpoint);
  expect(sentToday).toHaveLength(1);
  expect(sentToday[0].status).toBeLessThan(300);
  // The next Singapore day sends the next reminder.
  dbSetClock("2026-12-10T00:00:00.000Z");
  const next = await send(request, null, "GET", DAILY, undefined, SCHEDULER());
  expect(next.json).toEqual({ result: "sent" });
  expect(pushLines()).toHaveLength(2);
  // Only the opted-in browser receives it: a browser that turned reminders off gets nothing on the day after.
  expect((await send(request, owner, "PUT", REMINDERS, SUB_B)).status).toBe(200);
  expect((await send(request, owner, "DELETE", REMINDERS, { endpoint: SUB_A.endpoint })).status).toBe(200);
  dbSetClock("2026-12-11T00:00:00.000Z");
  const last = await send(request, null, "GET", DAILY, undefined, SCHEDULER());
  expect(last.json).toEqual({ result: "sent" });
  const lines = pushLines();
  expect(lines).toHaveLength(3);
  expect(lines[2].endpoint).toBe(SUB_B.endpoint);
  expect(lines.slice(0, 2).every((l) => l.endpoint === SUB_A.endpoint)).toBe(true);
  // A finished task is never reminded, so a day with only finished tasks sends nothing.
  const tasks = await listTasks(request, owner);
  expect((await moveTo(request, owner, tasks[0].id, ids.DONE)).status).toBe(200);
  dbSetClock("2026-12-12T00:00:00.000Z");
  const quiet = await send(request, null, "GET", DAILY, undefined, SCHEDULER());
  expect(quiet.json).toEqual({ result: "nothing-due" });
  expect(pushLines()).toHaveLength(3);
});

test("E2E-ACC-28: finishing a recurring task twice (two requests, two tabs, finish, undo, finish) never creates two copies (§5.6)", async ({ browser, request }) => {
  const { owner, ids } = await board(request);
  dbSetClock("2026-03-10T04:00:00.000Z");
  const a = await postTask(request, owner, ids.TODO, "Water the plants", { dueDate: "2026-03-10", repeats: "weekly" });
  const b = await postTask(request, owner, ids.TODO, "Feed the cat", { dueDate: "2026-03-10", repeats: "daily" });
  const c = await postTask(request, owner, ids.TODO, "Pay the bills", { dueDate: "2026-03-10", repeats: "monthly" });
  const replies = await Promise.all([a, a, a, b, b, b, c, c, c].map((t) => moveTo(request, owner, t.id, ids.DONE)));
  for (const reply of replies) expect(reply.status).toBe(200);
  let tasks = await listTasks(request, owner);
  expect(tasks).toHaveLength(6);
  for (const title of ["Water the plants", "Feed the cat", "Pay the bills"]) {
    expect(tasks.filter((t) => t.title === title && t.columnId === ids.TODO), title).toHaveLength(1);
    expect(tasks.filter((t) => t.title === title && t.columnId === ids.DONE), title).toHaveLength(1);
  }
  // Finish, undo and finish again.
  expect((await moveTo(request, owner, a.id, ids.PROG)).status).toBe(200);
  expect((await moveTo(request, owner, a.id, ids.DONE)).status).toBe(200);
  expect((await moveTo(request, owner, a.id, ids.DONE)).status).toBe(200);
  tasks = await listTasks(request, owner);
  expect(tasks.filter((t) => t.title === "Water the plants")).toHaveLength(2);
  // Two tabs press the same move control at the same moment.
  const d = await postTask(request, owner, ids.TODO, "Walk the dog", { dueDate: "2026-03-10", repeats: "daily" });
  const one = await newOwnerContext(browser, 1280, { light: true });
  const two = await newOwnerContext(browser, 1280, { light: true });
  try {
    for (const { page } of [one, two]) {
      await openTasks(page, 1280);
      await openCard(page, "Walk the dog");
      await btn(moveGroupOf(page, "To do"), "Move to").click();
    }
    await Promise.all([one, two].map(({ page }) => btn(columnGroupOf(page, "To do"), "Done").click()));
    await expect(cardButtons(one.page, "Done").filter({ hasText: "Walk the dog" })).toHaveCount(1);
    await expect.poll(async () => (await listTasks(request, owner)).filter((t) => t.title === "Walk the dog").length).toBe(2);
  } finally {
    await one.context.close();
    await two.context.close();
  }
  const dogs = (await listTasks(request, owner)).filter((t) => t.title === "Walk the dog");
  expect(dogs.filter((t) => t.id === d.id)).toHaveLength(1);
  expect(dogs.filter((t) => t.columnId === ids.TODO)).toHaveLength(1);
  expect((await send(request, owner, "GET", REPEATS)).json).toMatchObject({ repeats: expect.any(Array) });
});

test("E2E-ACC-29: overdue, due today, the due-this-week list and the reminder count Singapore days, not UTC days (§5.7)", async ({ browser, request }) => {
  const { owner, ids } = await board(request);
  await postTask(request, owner, ids.TODO, "Due the 8th", { dueDate: "2026-12-08" });
  await postTask(request, owner, ids.TODO, "Due the 9th", { dueDate: "2026-12-09" });
  await postTask(request, owner, ids.TODO, "Due the 15th", { dueDate: "2026-12-15" });
  await postTask(request, owner, ids.TODO, "Due the 16th", { dueDate: "2026-12-16" });
  expect((await send(request, owner, "PUT", REMINDERS, SUB_A)).status).toBe(200);
  // 23:30 UTC on 8 Dec is 07:30 on 9 Dec in Singapore.
  dbSetClock(CLOCK_9_DEC_EARLY);
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  try {
    await page.goto(PANEL);
    const card = page.getByRole("group", { name: "My tasks", exact: true });
    await expect(card.getByRole("list", { name: "Overdue task titles", exact: true }).getByRole("listitem")).toHaveText(["Due the 8th"]);
    await expect(card.getByRole("list", { name: "Due this week task titles", exact: true }).getByRole("listitem")).toHaveText(["Due the 9th", "Due the 15th"]);
    await btn(card, "Open Tasks").click();
    await expect(cardsIn(page, "To do").filter({ hasText: "Due the 9th" })).not.toContainText("Overdue");
    await expect(cardsIn(page, "To do").filter({ hasText: "Due the 8th" })).toContainText("Overdue");
  } finally {
    await context.close();
  }
  // The reminder run at 08:00 Singapore (00:00 UTC on 9 Dec) names the 8th and the 9th, not later days.
  dbSetClock(CLOCK_9_DEC_0800);
  const run = await send(request, null, "GET", DAILY, undefined, SCHEDULER());
  expect(run.json).toEqual({ result: "sent" });
  expect(pushLines()[0].payload.body).toBe("Due the 8th (due 8 Dec 2026)\nDue the 9th (due 9 Dec 2026)");
  expect(readDbFile().reminder_last_sent_on).toBe("2026-12-09");
  // A finish date is a Singapore day too.
  const t = (await listTasks(request, owner)).find((x) => x.title === "Due the 15th") as Task;
  dbSetClock("2026-12-09T23:30:00.000Z");
  const finished = await moveTo(request, owner, t.id, ids.DONE);
  expect(tasksOf(finished).find((x) => x.id === t.id)?.finishedOn).toBe("2026-12-10");
});

test("E2E-ACC-30: no paid service, dependency, setting or cron beyond the approved ones is added (§5.8)", async () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(process.cwd(), "package.json"), "utf8")) as { dependencies: Record<string, string>; devDependencies?: Record<string, string> };
  const names = Object.keys({ ...pkg.dependencies, ...(pkg.devDependencies ?? {}) });
  for (const approved of ["@dnd-kit/core", "@dnd-kit/sortable", "@dnd-kit/utilities", "recharts", "web-push"]) expect(names, approved).toContain(approved);
  const paid = /(^|\/)(stripe|resend|sendgrid|@sendgrid|nodemailer|twilio|mailgun|postmark|@sentry|sentry|datadog|@datadog|pusher|onesignal|firebase|@vercel\/kv|@vercel\/blob|@vercel\/postgres|@upstash|@planetscale|aws-sdk|@aws-sdk)/i;
  expect(names.filter((n) => paid.test(n))).toEqual([]);

  const vercel = JSON.parse(fs.readFileSync(path.join(process.cwd(), "vercel.json"), "utf8")) as { crons?: { path: string; schedule: string }[] };
  expect(vercel.crons).toEqual([{ path: "/api/admin/reminders/daily/", schedule: "0 0 * * *" }]);

  const found = spawnSync("git", ["grep", "--untracked", "-hoE", "process\\.env\\.[A-Z_0-9]+", "--", "src", "next.config.ts"], { cwd: process.cwd(), encoding: "utf8" }).stdout
    .split("\n")
    .filter((l) => l !== "")
    .map((l) => l.replace("process.env.", ""));
  const allowed = new Set([
    "AUTH_SECRET", "AUTH_GOOGLE_ID", "AUTH_GOOGLE_SECRET", "ADMIN_EMAIL", "POSTGRES_URL", "SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY",
    "DEEPINFRA_API_KEY", "ANTHROPIC_API_KEY", "VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "CRON_SECRET", "NEXT_PHASE",
  ]);
  for (const name of new Set(found)) expect([name, allowed.has(name)]).toEqual([name, true]);

  const hostsInVercel = JSON.stringify(vercel);
  expect(hostsInVercel).not.toMatch(/regions|functions|maxDuration/);
});

test("E2E-ACC-31: no secret value or the owner's email is committed or shown in a page, a feed or any refusal (§5.9)", async ({ request }) => {
  const { owner, ids } = await board(request);
  await postTask(request, owner, ids.TODO, "Renew domain", { dueDate: "2026-12-08" });
  const values = ["AUTH_SECRET", "AUTH_GOOGLE_SECRET", "ADMIN_EMAIL", "CRON_SECRET", "DEEPINFRA_API_KEY", "ANTHROPIC_API_KEY", "VAPID_PRIVATE_KEY"].map((n) => [n, setting(n)] as const);
  for (const [name, value] of values) {
    expect(value, name + " is set for the run").not.toBe("");
    const hit = spawnSync("git", ["grep", "--untracked", "-lF", value], { cwd: process.cwd(), encoding: "utf8" });
    expect([name, hit.stdout.trim()]).toEqual([name, ""]);
  }
  const seen: Reply[] = [];
  for (const url of [...PUBLIC_PAGES, "/reminder-worker.js"]) seen.push(await send(request, null, "GET", url));
  seen.push(await send(request, null, "GET", DAILY));
  seen.push(await send(request, await otherCookie(), "GET", API));
  seen.push(await send(request, null, "GET", API));
  seen.push(await send(request, owner, "GET", REMINDERS));
  seen.push(await send(request, owner, "GET", API));
  dbBreak();
  seen.push(await send(request, owner, "GET", API));
  seen.push(await send(request, owner, "PUT", REMINDERS, SUB_A));
  dbFix();
  const panel = await send(request, owner, "GET", PANEL);
  seen.push(panel);
  for (const reply of seen) {
    for (const [name, value] of values) expect([name, reply.text.includes(value)]).toEqual([name, false]);
    for (const [, value] of values) expect(JSON.stringify(reply.headers)).not.toContain(value);
  }
  const reminderSettings = (await send(request, owner, "GET", REMINDERS)).text;
  expect(reminderSettings).not.toContain(setting("VAPID_PRIVATE_KEY"));
});

test("E2E-ACC-32: visitors see no change to the public site: the same pages answer, with no Tasks entry, link or route (§5.11)", async ({ request }) => {
  const { owner, ids } = await board(request);
  await postTask(request, owner, ids.TODO, "Secret Task Gamma");
  for (const url of PUBLIC_PAGES) {
    const reply = await send(request, null, "GET", url);
    expect([url, reply.status]).toEqual([url, 200]);
  }
  const home = (await send(request, null, "GET", "/")).text;
  const blog = (await send(request, null, "GET", "/blog/")).text;
  for (const html of [home, blog]) {
    expect(html).not.toContain("bright-warm-greenhouse");
    expect(html).not.toMatch(/href="[^"]*\/tasks\/?"/);
  }
  expect((await send(request, null, "GET", "/tasks/")).status).toBe(404);
  expect((await send(request, null, "GET", "/blog/tasks/")).status).toBe(404);
  const sitemap = (await send(request, null, "GET", "/sitemap.xml")).text;
  const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  for (const loc of locs) expect(loc.startsWith("https://thegoldenpothos.xyz/")).toBe(true);
  expect(locs.filter((l) => /task|greenhouse|api/.test(l))).toEqual([]);
  const robots = (await send(request, null, "GET", "/robots.txt")).text;
  expect(robots).not.toMatch(/task|greenhouse/i);
  const publicWorker = await send(request, null, "GET", "/sw.js");
  expect(publicWorker.status).toBe(404);
});

test("E2E-ACC-33: the board reads correctly at 375 px in the light and dark themes and the Overview card and Tasks screen have readable text (§5.10)", async ({ browser, request }) => {
  test.setTimeout(120000);
  const { owner, ids } = await board(request);
  dbSetClock(CLOCK_9_DEC);
  await postTask(request, owner, ids.TODO, "Renew domain", { dueDate: "2026-12-08", priority: "high" });
  await postTask(request, owner, ids.PROG, "Write notes");
  const contrast = async (locator: Locator): Promise<number> =>
    locator.first().evaluate((el): number => {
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
        return [0, 1, 2].map((i) => (top[i] * top[3] + bottom[i] * bottom[3] * (1 - top[3])) / a).concat([a]) as [number, number, number, number];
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
  for (const theme of ["light", "dark"] as const) {
    const { context, page } = await newOwnerContext(browser, 375, { light: theme === "light" });
    await page.addInitScript((t) => {
      try {
        localStorage.setItem("theme", t);
      } catch {
        /* none */
      }
    }, theme);
    try {
      await page.goto(PANEL);
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      const card = page.getByRole("group", { name: "My tasks", exact: true });
      await expect(card).toBeVisible();
      expect(await contrast(card.getByRole("heading", { level: 3, name: "My tasks", exact: true })), "card heading " + theme).toBeGreaterThanOrEqual(4.5);
      expect(await contrast(btn(card, "Open Tasks")), "Open Tasks " + theme).toBeGreaterThanOrEqual(4.5);
      await btn(card, "Open Tasks").click();
      await expect(screenOf(page)).toBeVisible();
      for (let i = 0; i < 3; i += 1) expect(await contrast(headingsOf(page).nth(i)), "column heading " + theme).toBeGreaterThanOrEqual(4.5);
      expect(await contrast(cardButtons(page, "To do").first()), "card " + theme).toBeGreaterThanOrEqual(4.5);
      expect(await contrast(btn(screenOf(page), "Add column")), "Add column " + theme).toBeGreaterThanOrEqual(4.5);
      expect(await pageWidth(page), theme).toBeLessThanOrEqual(375);
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    } finally {
      await context.close();
    }
  }
});

test("E2E-ACC-35: no secret value of the run or the owner's email appears in the server's own log after refusals and database failures (§5.9)", async ({ request }) => {
  test.setTimeout(180000);
  const port = 3199;
  const base = `http://localhost:${port}`;
  const logFile = path.join(path.dirname(DB_FILE), "task-board-acc-server-" + process.pid + ".log");
  fs.rmSync(logFile, { force: true });
  const fd = fs.openSync(logFile, "w");
  const server = spawn("npx", ["next", "start", "-p", String(port)], { cwd: process.cwd(), env: { ...process.env }, stdio: ["ignore", fd, fd], detached: true });
  try {
    let up = false;
    for (let i = 0; i < 100 && !up; i += 1) {
      try {
        up = (await request.fetch(base + "/", { maxRedirects: 0 })).status() > 0;
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
    }
    expect(up, "the second server started").toBe(true);
    const owner = await ownerCookie();
    const other = await otherCookie();
    const hit = async (cookie: string | null, method: string, url: string, data?: unknown): Promise<Reply> => send(request, cookie, method, base + url, data);
    for (const url of [API, COLUMNS, TAGS, CHECK, NOTES, TIME, SPRINTS, LINKS, REPEATS, REMINDERS, DONE_API]) {
      await hit(null, "GET", url);
      await hit(await otherCookie(), "GET", url);
      await hit(owner, "GET", url);
    }
    await hit(other, "POST", API, { title: "x" });
    await hit(null, "GET", DAILY);
    await hit(owner, "POST", API, { title: "bad", columnId: "no-such-column" });
    await hit(owner, "PUT", REMINDERS, SUB_A);
    dbBreak();
    for (const url of [API, COLUMNS, TAGS, REMINDERS, TIME]) await hit(owner, "GET", url);
    await hit(owner, "POST", API, { title: "while broken" });
    await hit(owner, "PUT", REMINDERS, SUB_A);
    await hit(owner, "GET", PANEL);
    dbFix();
    await hit(owner, "GET", PANEL);
    await new Promise((resolve) => setTimeout(resolve, 1000));
  } finally {
    try {
      process.kill(-(server.pid as number), "SIGTERM");
    } catch {
      /* already gone */
    }
    fs.closeSync(fd);
  }
  const log = fs.readFileSync(logFile, "utf8");
  fs.rmSync(logFile, { force: true });
  expect(log.length, "the server wrote its startup output to the log").toBeGreaterThan(0);
  for (const name of ["AUTH_SECRET", "AUTH_GOOGLE_ID", "AUTH_GOOGLE_SECRET", "ADMIN_EMAIL", "CRON_SECRET", "DEEPINFRA_API_KEY", "ANTHROPIC_API_KEY", "VAPID_PRIVATE_KEY", "VAPID_PUBLIC_KEY"]) {
    const value = setting(name);
    expect(value, name + " is set for the run").not.toBe("");
    expect([name, log.includes(value)]).toEqual([name, false]);
  }
  expect(log.includes("mallory@example.test")).toBe(false);
});
