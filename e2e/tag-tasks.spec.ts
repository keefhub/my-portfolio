import { spawnSync } from "node:child_process";
import path from "node:path";
import fs from "node:fs";
import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";
import { closeOpenTask } from "./taskModal";
import { toTheme } from "./support/theme";

const MOVED_BOARD_FILES = ["useTaskBoard.ts", "useBoardSprints.ts", "useTaskDetailData.ts", "useBoardFocus.ts", "useLockedAction.ts", "BoardColumn.tsx", "TaskPanel.tsx", "BoardConfirms.tsx", "NameForm.tsx", "boardTypes.ts", "bindNode.ts"].map((f) => "src/app/components/admin/" + f);

test.describe.configure({ mode: "default" });

// The tests of this file share one stand-in database file, so every test starts with dbReset().

const STAND_IN_PREFIX = "stand-in:";
const afterPrefix = (value: string): string => (value.startsWith(STAND_IN_PREFIX) ? value.slice(STAND_IN_PREFIX.length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");

const PANEL = "/bright-warm-greenhouse/";
const API = "/api/admin/tasks/";
const COLUMNS = "/api/admin/tasks/columns/";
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

// New fixtures of this feature.
const TAGS = "/api/admin/tasks/tags/";
const dbMarkTags = (): void => dbSetFlag("tagsUnreachable");
const dbUnmarkTags = (): void => dbUnsetFlag("tagsUnreachable");
test.afterEach(() => {
  if (DB_FILE !== "" && fs.existsSync(DB_FILE)) dbUnsetFlag("tagsUnreachable");
});

type Tag = { id: string; name: string; colour: number };
type Link = { taskId: string; tagId: string };
async function postTag(request: APIRequestContext, owner: string, name: string, colour: number): Promise<Tag> {
  const reply = await send(request, owner, "POST", TAGS, { name, colour });
  expect(reply.status).toBe(200);
  return (reply.json as { tag: Tag }).tag;
}
async function linkTags(request: APIRequestContext, owner: string, taskId: string, tagIds: string[]): Promise<string[]> {
  const reply = await send(request, owner, "PATCH", TAGS + "?taskId=" + encodeURIComponent(taskId), { tagIds });
  expect(reply.status).toBe(200);
  return (reply.json as { tagIds: string[] }).tagIds;
}
const tagsOf = (reply: Reply): Tag[] => (reply.json as { tags: Tag[] } | null)?.tags ?? [];
const linksOf = (reply: Reply): Link[] =>
  [...((reply.json as { links: Link[] } | null)?.links ?? [])].sort(
    (a, b) => a.taskId.localeCompare(b.taskId) || a.tagId.localeCompare(b.tagId),
  );
const manageOf = (page: Page): Locator => screenOf(page).getByRole("group", { name: "Manage tags", exact: true });
const editorOf = (page: Page, column: string): Locator =>
  itemOf(page, column).getByRole("group", { name: "Task tags", exact: true });
const chipsIn = (scope: Locator): Locator => scope.getByRole("group", { name: "Tags", exact: true });
const chipOf = (scope: Locator, name: string): Locator => chipsIn(scope).getByText(name, { exact: true });
const formIn = (scope: Locator, name: string): Locator => scope.getByRole("form", { name, exact: true });
const colourRadio = (form: Locator, n: number): Locator => form.getByRole("radio", { name: "Colour " + n, exact: true });
async function tokenColour(page: Page, n: number): Promise<string> {
  return await page.evaluate((index) => {
    const probe = document.createElement("div");
    probe.style.backgroundColor = "var(--tag-" + index + ")";
    document.body.appendChild(probe);
    const value = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return value;
  }, n);
}

// Referenced so the shared fixtures stay available to the later steps' tests without lint noise.
void [GONE, otherCookie, columnIds, postTask, tasksOf, dbBreak, dbFix, dbMark, dbUnmark, dbMarkTags, dbUnmarkTags, postTag, linkTags, tagsOf, linksOf, manageOf, editorOf, chipOf, formIn, colourRadio, tokenColour, newOwnerContext, openTasks, reopen, toTheme, pageWidth, contrastOf, listOf, tasksIn, cardsIn, cardButtons, detailsOf, statusOf, adminMenu, btn, TAGS, COLUMNS, API, PANEL, ownerCookie, send, dbReset];

test("E2E-06: the migration holds exactly the six statements and they match the first-use SQL", () => {
  const dir = path.join(process.cwd(), "supabase", "migrations");
  const files = fs.readdirSync(dir).filter((name) => /^\d{14}_task_tags\.sql$/.test(name));
  expect(files).toHaveLength(1);
  expect(files[0] > "20261208010000_tasks.sql").toBe(true);

  const raw = fs.readFileSync(path.join(dir, files[0]), "utf8");
  const collapse = (text: string): string => text.replace(/\s+/g, " ").trim();
  const lower = collapse(raw).toLowerCase();
  for (const phrase of [
    "create table if not exists task_tags",
    "create table if not exists task_tag_links",
    "check (colour between 1 and 8)",
    "references tasks (id) on delete cascade",
    "references task_tags (id) on delete cascade",
    "create unique index if not exists task_tags_name_key",
    "create index if not exists task_tag_links_tag_id",
  ]) {
    expect(lower, phrase).toContain(phrase);
  }
  expect(lower.split("enable row level security").length - 1).toBe(2);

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
  expect(statements).toHaveLength(6);

  const sqlPath = path.join(process.cwd(), "src", "lib", "server", "taskTagSql.ts");
  expect(fs.existsSync(sqlPath), "src/lib/server/taskTagSql.ts exists").toBe(true);
  const sqlText = collapse(fs.readFileSync(sqlPath, "utf8"));
  for (const statement of statements) {
    expect(sqlText, statement).toContain(statement);
  }
});

test("E2E-01: the tag list, create, rename and every refusal of a name or a colour", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const first = await send(request, owner, "GET", TAGS);
  expect(first.status).toBe(200);
  expect(first.json).toEqual({ tags: [], links: [] });
  expect(first.headers["cache-control"] ?? "").toContain("no-store");

  const errands = await send(request, owner, "POST", TAGS, { name: "  Errands  ", colour: 3 });
  expect(errands.status).toBe(200);
  const errandsTag = (errands.json as { tag: Tag }).tag;
  expect(errandsTag.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  expect(errandsTag).toEqual({ id: errandsTag.id, name: "Errands", colour: 3 });
  const admin = await send(request, owner, "POST", TAGS, { name: "Admin", colour: 2 });
  expect(admin.status).toBe(200);
  const ADMIN = (admin.json as { tag: Tag }).tag.id;
  expect((admin.json as { tag: Tag }).tag.name).toBe("Admin");
  expect((admin.json as { tag: Tag }).tag.colour).toBe(2);

  const a30 = "a".repeat(30);
  const e30 = "😀".repeat(30);
  const long30 = await send(request, owner, "POST", TAGS, { name: a30, colour: 1 });
  expect(long30.status).toBe(200);
  const long31 = await send(request, owner, "POST", TAGS, { name: "a".repeat(31), colour: 1 });
  expect([long31.status, long31.json]).toEqual([400, { error: "name-too-long" }]);
  const emoji30 = await send(request, owner, "POST", TAGS, { name: e30, colour: 4 });
  expect(emoji30.status).toBe(200);
  const emoji31 = await send(request, owner, "POST", TAGS, { name: "😀".repeat(31), colour: 4 });
  expect([emoji31.status, emoji31.json]).toEqual([400, { error: "name-too-long" }]);

  const refusals: Array<[string, unknown, string | undefined, number, string]> = [
    ["empty name", { name: "", colour: 1 }, undefined, 400, "name-required"],
    ["blank name", { name: "   ", colour: 1 }, undefined, 400, "name-required"],
    ["same name", { name: "admin", colour: 1 }, undefined, 409, "duplicate"],
    ["same name padded", { name: " ADMIN ", colour: 1 }, undefined, 409, "duplicate"],
    ["NUL", { name: "Bad\u0000Name", colour: 1 }, undefined, 400, "name-bad-character"],
    ["colour 0", { name: "Fine", colour: 0 }, undefined, 400, "colour-invalid"],
    ["colour 9", { name: "Fine", colour: 9 }, undefined, 400, "colour-invalid"],
    ["colour 1.5", { name: "Fine", colour: 1.5 }, undefined, 400, "colour-invalid"],
    ["colour string", { name: "Fine", colour: "2" }, undefined, 400, "colour-invalid"],
    ["colour null", { name: "Fine", colour: null }, undefined, 400, "colour-invalid"],
    ["no colour", { name: "Fine" }, undefined, 400, "invalid"],
    ["extra key", { name: "Fine", colour: 1, extra: 1 }, undefined, 400, "invalid"],
    ["numeric name", { name: 5, colour: 1 }, undefined, 400, "invalid"],
    ["raw text", undefined, "not json", 400, "invalid"],
    ["array body", [], undefined, 400, "invalid"],
  ];
  for (const [label, body, raw, status, error] of refusals) {
    const reply = await send(request, owner, "POST", TAGS, body, raw);
    expect([label, reply.status, reply.json]).toEqual([label, status, { error }]);
    const list = await send(request, owner, "GET", TAGS);
    expect(tagsOf(list).map((t) => t.name), label).toEqual(["Errands", "Admin", a30, e30]);
  }

  const renamed = await send(request, owner, "PUT", TAGS + "?id=" + ADMIN, { name: "ADMIN", colour: 5 });
  expect([renamed.status, renamed.json]).toEqual([200, { tag: { id: ADMIN, name: "ADMIN", colour: 5 } }]);
  const clash = await send(request, owner, "PUT", TAGS + "?id=" + ADMIN, { name: "errands", colour: 5 });
  expect([clash.status, clash.json]).toEqual([409, { error: "duplicate" }]);
  const empty = await send(request, owner, "PUT", TAGS + "?id=" + ADMIN, { name: "", colour: 5 });
  expect([empty.status, empty.json]).toEqual([400, { error: "name-required" }]);
  const gone = await send(request, owner, "PUT", TAGS + "?id=" + GONE, { name: "Valid", colour: 1 });
  expect([gone.status, gone.json]).toEqual([404, { error: "not-found" }]);
  const bad = await send(request, owner, "PUT", TAGS + "?id=not-a-uuid", { name: "Valid", colour: 1 });
  expect([bad.status, bad.json]).toEqual([400, { error: "invalid" }]);
  const none = await send(request, owner, "PUT", TAGS, { name: "Valid", colour: 1 });
  expect([none.status, none.json]).toEqual([400, { error: "invalid" }]);

  const last = await send(request, owner, "GET", TAGS);
  expect(tagsOf(last).map((t) => t.name)).toEqual(["Errands", "ADMIN", a30, e30]);
  expect(tagsOf(last).map((t) => t.colour)).toEqual([3, 5, 1, 4]);
  expect(linksOf(last)).toEqual([]);
});

test("E2E-02: a task's whole tag set is replaced in one save", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const cols = await columnIds(request, owner);
  const A = (await postTask(request, owner, cols.TODO, "Renew passport", "", "medium", null)).id;
  const B = (await postTask(request, owner, cols.TODO, "File taxes", "", "medium", null)).id;
  const T1 = (await postTag(request, owner, "Admin", 2)).id;
  const T2 = (await postTag(request, owner, "Home", 4)).id;
  const T3 = (await postTag(request, owner, "Money", 6)).id;
  void T2;
  const copyX = await send(request, owner, "GET", API);
  const patch = (taskId: string, body: unknown, raw?: string): Promise<Reply> =>
    send(request, owner, "PATCH", TAGS + (taskId === "" ? "" : "?taskId=" + taskId), body, raw);
  const list = (): Promise<Reply> => send(request, owner, "GET", TAGS);

  let reply = await patch(A, { tagIds: [T3, T1] });
  expect([reply.status, reply.json]).toEqual([200, { tagIds: [T1, T3] }]);
  reply = await patch(A, { tagIds: [T1, T1, T3] });
  expect([reply.status, reply.json]).toEqual([200, { tagIds: [T1, T3] }]);
  reply = await patch(B, { tagIds: [T1] });
  expect([reply.status, reply.json]).toEqual([200, { tagIds: [T1] }]);
  const expected = [
    { taskId: A, tagId: T1 },
    { taskId: A, tagId: T3 },
    { taskId: B, tagId: T1 },
  ].sort((x, y) => x.taskId.localeCompare(y.taskId) || x.tagId.localeCompare(y.tagId));
  expect(linksOf(await list())).toEqual(expected);

  reply = await patch(A, { tagIds: [T1, GONE] });
  expect([reply.status, reply.json]).toEqual([404, { error: "tag-not-found" }]);
  expect(linksOf(await list())).toEqual(expected);

  reply = await patch(GONE, { tagIds: [T1] });
  expect([reply.status, reply.json]).toEqual([404, { error: "not-found" }]);

  const invalid: Array<[string, string, unknown, string | undefined]> = [
    ["no taskId", "", { tagIds: [T1] }, undefined],
    ["bad taskId", "not-a-uuid", { tagIds: [T1] }, undefined],
    ["empty body", A, {}, undefined],
    ["string ids", A, { tagIds: "T1" }, undefined],
    ["number ids", A, { tagIds: [1] }, undefined],
    ["extra key", A, { tagIds: [T1], extra: true }, undefined],
    ["bad id", A, { tagIds: ["not-a-uuid"] }, undefined],
    ["raw text", A, undefined, "not json"],
  ];
  for (const [label, id, body, raw] of invalid) {
    reply = await patch(id, body, raw);
    expect([label, reply.status, reply.json]).toEqual([label, 400, { error: "invalid" }]);
    expect(linksOf(await list()), label).toEqual(expected);
  }

  reply = await patch(A, { tagIds: [] });
  expect([reply.status, reply.json]).toEqual([200, { tagIds: [] }]);
  expect(linksOf(await list())).toEqual([{ taskId: B, tagId: T1 }]);

  const after = await send(request, owner, "GET", API);
  expect(after.json).toEqual(copyX.json);
});

test("E2E-03: deleting a tag or a task removes its links and nothing else", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const cols = await columnIds(request, owner);
  const A = (await postTask(request, owner, cols.TODO, "Renew passport", "", "medium", null)).id;
  const B = (await postTask(request, owner, cols.TODO, "File taxes", "", "medium", null)).id;
  const T1 = (await postTag(request, owner, "Admin", 2)).id;
  const T2 = (await postTag(request, owner, "Home", 4)).id;
  await linkTags(request, owner, A, [T1, T2]);
  await linkTags(request, owner, B, [T1]);
  const copyX = await send(request, owner, "GET", API);

  let reply = await send(request, owner, "DELETE", TAGS + "?id=" + T1);
  expect([reply.status, reply.json]).toEqual([200, { deleted: true }]);
  let list = await send(request, owner, "GET", TAGS);
  expect(tagsOf(list)).toEqual([{ id: T2, name: "Home", colour: 4 }]);
  expect(linksOf(list)).toEqual([{ taskId: A, tagId: T2 }]);
  expect((await send(request, owner, "GET", API)).json).toEqual(copyX.json);

  reply = await send(request, owner, "DELETE", TAGS + "?id=" + T1);
  expect([reply.status, reply.json]).toEqual([404, { error: "not-found" }]);
  reply = await send(request, owner, "DELETE", TAGS + "?id=" + GONE);
  expect([reply.status, reply.json]).toEqual([404, { error: "not-found" }]);
  for (const url of [TAGS + "?id=not-a-uuid", TAGS, TAGS + "?id="]) {
    reply = await send(request, owner, "DELETE", url);
    expect([url, reply.status, reply.json]).toEqual([url, 400, { error: "invalid" }]);
  }

  reply = await send(request, owner, "DELETE", API + "?id=" + A);
  expect([reply.status, reply.json]).toEqual([200, { deleted: true }]);
  list = await send(request, owner, "GET", TAGS);
  expect(tagsOf(list).map((t) => t.name)).toEqual(["Home"]);
  expect(linksOf(list)).toEqual([]);
  const stored = (readDbFile()["task_tag_links"] ?? []) as Array<{ taskId: string }>;
  expect(stored.filter((l) => l.taskId === A)).toEqual([]);

  const again = await send(request, owner, "POST", TAGS, { name: "Admin", colour: 2 });
  expect(again.status).toBe(200);
  expect((again.json as { tag: Tag }).tag.name).toBe("Admin");
});

test("E2E-04: only the owner reaches the tag route, and the check runs first", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const other = await otherCookie();
  const cols = await columnIds(request, owner);
  const A = (await postTask(request, owner, cols.TODO, "Renew passport", "", "medium", null)).id;
  const T1 = (await postTag(request, owner, "Admin", 2)).id;
  await linkTags(request, owner, A, [T1]);
  const before = fs.readFileSync(DB_FILE, "utf8");

  const attempts = async (cookie: string | null): Promise<Reply[]> => [
    await send(request, cookie, "GET", TAGS),
    await send(request, cookie, "POST", TAGS, { name: "Zed", colour: 1 }),
    await send(request, cookie, "PUT", TAGS + "?id=" + T1, { name: "Zed", colour: 1 }),
    await send(request, cookie, "DELETE", TAGS + "?id=" + T1),
    await send(request, cookie, "PATCH", TAGS + "?taskId=" + A, { tagIds: [T1] }),
    await send(request, cookie, "POST", TAGS, undefined, "not json"),
    await send(request, cookie, "PATCH", TAGS + "?taskId=" + A, undefined, "not json"),
    await send(request, cookie, "DELETE", TAGS),
  ];
  const check = (replies: Reply[], status: number, error: string): void => {
    for (const reply of replies) {
      expect([reply.status, reply.json]).toEqual([status, { error }]);
      expect(reply.headers["cache-control"] ?? "").toContain("no-store");
      for (const word of ["Admin", "Zed", "Renew passport"]) expect(reply.text).not.toContain(word);
    }
  };
  check(await attempts(null), 401, "not-signed-in");
  check(await attempts(other), 403, "not-allowed");
  expect(fs.readFileSync(DB_FILE, "utf8")).toBe(before);

  dbBreak();
  check([await send(request, null, "GET", TAGS), await send(request, null, "POST", TAGS, { name: "Zed", colour: 1 })], 401, "not-signed-in");
  check([await send(request, other, "GET", TAGS), await send(request, other, "POST", TAGS, { name: "Zed", colour: 1 })], 403, "not-allowed");
  dbFix();

  const back = await send(request, owner, "GET", TAGS);
  expect(back.status).toBe(200);
  expect(tagsOf(back).map((t) => t.name)).toEqual(["Admin"]);
  expect(linksOf(back)).toEqual([{ taskId: A, tagId: T1 }]);

  const source = fs.readFileSync(path.join(process.cwd(), "src", "app", "api", "admin", "tasks", "tags", "route.ts"), "utf8");
  const names = [...source.matchAll(/export (?:async function|const) (\w+)/g)].map((m) => m[1]).sort();
  expect(names).toEqual(["DELETE", "GET", "PATCH", "POST", "PUT", "dynamic"]);
  expect(source).toContain('export const dynamic = "force-dynamic"');
  const starts = [...source.matchAll(/export async function (\w+)/g)];
  expect(starts).toHaveLength(5);
  starts.forEach((match, i) => {
    const body = source.slice(match.index!, i + 1 < starts.length ? starts[i + 1].index! : source.length);
    const guard = body.indexOf("refusal()");
    expect(guard, match[1] + " calls refusal()").toBeGreaterThanOrEqual(0);
    const json = body.indexOf("request.json()");
    if (json >= 0) expect(guard, match[1] + " refusal before request.json()").toBeLessThan(json);
    const service = body.indexOf("service.");
    expect(service, match[1] + " uses the service").toBeGreaterThanOrEqual(0);
    expect(guard, match[1] + " refusal before service").toBeLessThan(service);
  });
});

test("E2E-05: a tag storage failure reaches no other call", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const cols = await columnIds(request, owner);
  const A = (await postTask(request, owner, cols.TODO, "Renew passport", "", "medium", null)).id;
  const T1 = (await postTag(request, owner, "Admin", 2)).id;

  dbMarkTags();
  const calls: Reply[] = [
    await send(request, owner, "GET", TAGS),
    await send(request, owner, "POST", TAGS, { name: "Zed", colour: 1 }),
    await send(request, owner, "PUT", TAGS + "?id=" + T1, { name: "Zed", colour: 1 }),
    await send(request, owner, "DELETE", TAGS + "?id=" + T1),
    await send(request, owner, "PATCH", TAGS + "?taskId=" + A, { tagIds: [] }),
  ];
  for (const reply of calls) {
    expect([reply.status, reply.json]).toEqual([503, { error: "unavailable" }]);
    expect(reply.text).not.toContain("ECONNREFUSED");
    expect(reply.text).not.toContain("password");
  }
  const tasks = await send(request, owner, "GET", API);
  expect(tasks.status).toBe(200);
  expect(tasksOf(tasks).map((t) => t.id)).toEqual([A]);
  expect((await send(request, owner, "GET", COLUMNS)).status).toBe(200);
  const notes = await send(request, owner, "GET", "/api/admin/study-notes/");
  expect([notes.status, notes.json]).toEqual([200, { notes: [] }]);
  dbUnmarkTags();

  dbMark();
  const down = await send(request, owner, "GET", API);
  expect([down.status, down.json]).toEqual([503, { error: "unavailable" }]);
  const up = await send(request, owner, "GET", TAGS);
  expect(up.status).toBe(200);
  expect(tagsOf(up).map((t) => t.name)).toEqual(["Admin"]);
  dbUnmark();

  dbBreak();
  const broken = await send(request, owner, "GET", TAGS);
  expect([broken.status, broken.json]).toEqual([503, { error: "unavailable" }]);
  dbFix();
  const fixed = await send(request, owner, "GET", TAGS);
  expect(fixed.status).toBe(200);
  expect(tagsOf(fixed).map((t) => t.name)).toEqual(["Admin"]);
});

test("E2E-07: the eight tag colours are tokens in both admin blocks, readable, and used by the style module", () => {
  const css = fs.readFileSync(path.join(process.cwd(), "src/app/globals.css"), "utf8");
  const moduleCss = fs.readFileSync(path.join(process.cwd(), "src/app/components/admin/taskBoard.module.css"), "utf8");
  const lines = css.split("\n");
  const blockOf = (start: string): string => {
    const from = lines.findIndex((l) => l.startsWith(start));
    expect(from, "the block " + start).toBeGreaterThanOrEqual(0);
    const rest = lines.slice(from + 1);
    const end = rest.findIndex((l) => l === "}");
    expect(end, "the end of " + start).toBeGreaterThanOrEqual(0);
    return rest.slice(0, end).join("\n");
  };
  const hexOf = (block: string, name: string): string => {
    const match = new RegExp("^\\s*" + name + ":\\s*(#[0-9a-fA-F]{6})\\s*;", "m").exec(block);
    expect(match, name + " is defined as a hex value").not.toBeNull();
    return (match as RegExpExecArray)[1].toLowerCase();
  };
  const luminance = (hex: string): number => {
    const [r, g, b] = [1, 3, 5].map((i) => {
      const v = parseInt(hex.slice(i, i + 2), 16) / 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a: string, b: string): number => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };
  const light = blockOf("html:has([data-admin-root]) {");
  const dark = blockOf('html[data-theme="dark"]:has([data-admin-root]) {');
  const numbers = [1, 2, 3, 4, 5, 6, 7, 8];
  const values: Record<string, string[]> = {};
  for (const [label, block] of [["light", light], ["dark", dark]] as const) {
    const foreground = hexOf(block, "--foreground");
    values[label] = numbers.map((n) => hexOf(block, "--tag-" + n));
    expect(new Set(values[label]).size, label + " values are pairwise different").toBe(8);
    values[label].forEach((value, i) => {
      expect(contrast(value, foreground), label + " --tag-" + (i + 1) + " contrast").toBeGreaterThanOrEqual(4.5);
    });
  }
  numbers.forEach((n, i) => {
    expect(values.light[i], "--tag-" + n + " differs between the blocks").not.toBe(values.dark[i]);
  });
  for (const n of numbers) expect(moduleCss, "var(--tag-" + n + ")").toContain("var(--tag-" + n + ")");
  expect(moduleCss, "no hex colour in the style module").not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
});

// Helpers of the screen rows.
const tagItemsOf = (page: Page): Locator => manageOf(page).getByRole("list", { name: "All tags", exact: true }).getByRole("listitem");
const chipTexts = (scope: Locator): Promise<string[]> => chipsIn(scope).locator("span[data-colour]").allTextContents();
async function expectInColour(page: Page, chip: Locator, n: number): Promise<void> {
  await expect(chip).toHaveAttribute("data-colour", String(n));
  const own = await chip.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(own).toBe(await tokenColour(page, n));
  expect(own).not.toBe(await tokenColour(page, n === 1 ? 2 : 1));
}
const normal = (text: string | null): string => (text ?? "").replace(/\s+/g, " ").trim();

test("E2E-08: a tag is renamed and recoloured in place on every task that holds it", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const cols = await columnIds(request, owner);
  const A = (await postTask(request, owner, cols.TODO, "Renew passport", "", "medium", null)).id;
  const B = (await postTask(request, owner, cols.TODO, "File taxes", "", "medium", null)).id;
  const T1 = (await postTag(request, owner, "Admin", 2)).id;
  const T2 = (await postTag(request, owner, "Home", 4)).id;
  await linkTags(request, owner, A, [T1, T2]);
  await linkTags(request, owner, B, [T1]);
  const copyX = await send(request, owner, "GET", API);
  const { context, page } = await newOwnerContext(browser, 1280);
  try {
    await openTasks(page, 1280);
    await closeOpenTask(page);
    await btn(screenOf(page), "Manage tags").click();
    const items = tagItemsOf(page);
    await expect(items).toHaveCount(2);
    await expect(items.nth(0)).toContainText("Admin");
    await expect(items.nth(0)).toContainText("On 2 tasks");
    await expect(items.nth(1)).toContainText("Home");
    await expect(items.nth(1)).toContainText("On 1 task");

    await btn(manageOf(page), "Edit tag Admin").click();
    const form = page.getByRole("dialog", { name: "Edit tag", exact: true });
    await expect(form.getByLabel("Tag name")).toHaveValue("Admin");
    await expect(colourRadio(form, 2)).toBeChecked();
    await form.getByLabel("Tag name").fill("Paperwork");
    await colourRadio(form, 5).click();
    await btn(form, "Save tag").click();

    await expect(statusOf(page, "Tag saved")).toBeVisible();
    await expect(page.getByRole("dialog", { name: "Edit tag", exact: true })).toHaveCount(0);
    await expect(items).toHaveCount(2);
    await expect(items.nth(0)).toContainText("Paperwork");
    await expect(items.nth(0)).toContainText("On 2 tasks");
    await expect(items.nth(1)).toContainText("Home");
    const cards = cardsIn(page, "To do");
    await expect(cards).toHaveCount(2);
    expect(await chipTexts(cards.nth(0))).toEqual(["Paperwork", "Home"]);
    expect(await chipTexts(cards.nth(1))).toEqual(["Paperwork"]);
    await expectInColour(page, chipOf(cards.nth(0), "Paperwork"), 5);
    await expectInColour(page, chipOf(cards.nth(1), "Paperwork"), 5);
    await expect(screenOf(page).getByText("Admin", { exact: true })).toHaveCount(0);

    const tags = await send(request, owner, "GET", TAGS);
    expect(tagsOf(tags)).toEqual([
      { id: T1, name: "Paperwork", colour: 5 },
      { id: T2, name: "Home", colour: 4 },
    ]);
    expect((await send(request, owner, "GET", API)).json).toEqual(copyX.json);

    await reopen(page);
    const again = cardsIn(page, "To do");
    await expect(again).toHaveCount(2);
    expect(await chipTexts(again.nth(0))).toEqual(["Paperwork", "Home"]);
    expect(await chipTexts(again.nth(1))).toEqual(["Paperwork"]);
    await expectInColour(page, chipOf(again.nth(0), "Paperwork"), 5);
    await expectInColour(page, chipOf(again.nth(1), "Paperwork"), 5);
  } finally {
    await context.close();
  }
});

test("E2E-09: a tag is deleted only after confirming, a failed delete stays open, and every task stays", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const cols = await columnIds(request, owner);
  const A = (await postTask(request, owner, cols.TODO, "Renew passport", "Book the **appointment** first", "high", "2026-12-20")).id;
  const B = (await postTask(request, owner, cols.TODO, "File taxes", "", "medium", null)).id;
  const T1 = (await postTag(request, owner, "Paperwork", 5)).id;
  const T2 = (await postTag(request, owner, "Home", 4)).id;
  await linkTags(request, owner, A, [T1, T2]);
  await linkTags(request, owner, B, [T1]);
  const copyX = await send(request, owner, "GET", API);
  const { context, page } = await newOwnerContext(browser, 1280);
  try {
    await openTasks(page, 1280);
    await closeOpenTask(page);
    await btn(screenOf(page), "Manage tags").click();
    const items = tagItemsOf(page);
    const confirm = manageOf(page).getByRole("group", { name: "Confirm tag delete", exact: true });
    const cards = cardsIn(page, "To do");

    await btn(manageOf(page), "Delete tag Paperwork").click();
    await expect(confirm).toBeVisible();
    expect(normal(await confirm.locator("p").first().textContent())).toBe(
      'Delete the tag "Paperwork"? It is on 2 tasks. Every task stays; only the tag is removed.',
    );
    expect(await confirm.getByRole("button").allTextContents()).toEqual(["Cancel", "Confirm delete tag"]);
    await btn(confirm, "Cancel").click();
    await expect(confirm).toHaveCount(0);
    await expect(items).toHaveCount(2);
    await expect(items.nth(0)).toContainText("Paperwork");
    await expect(items.nth(1)).toContainText("Home");
    expect(await chipTexts(cards.nth(0))).toEqual(["Paperwork", "Home"]);
    expect(await chipTexts(cards.nth(1))).toEqual(["Paperwork"]);
    expect(tagsOf(await send(request, owner, "GET", TAGS))).toHaveLength(2);

    await btn(manageOf(page), "Delete tag Paperwork").click();
    await expect(confirm).toBeVisible();
    await page.route(/\/api\/admin\/tasks\/tags\/\?id=/, async (route) => {
      if (route.request().method() === "DELETE") await route.abort();
      else await route.continue();
    });
    await btn(confirm, "Confirm delete tag").click();
    await expect(confirm.getByRole("alert")).toHaveText("The tag could not be deleted. Try again.");
    await expect(confirm).toBeVisible();
    await expect(items.nth(0)).toContainText("Paperwork");
    await page.unroute(/\/api\/admin\/tasks\/tags\/\?id=/);

    await btn(confirm, "Confirm delete tag").click();
    await expect(statusOf(page, "Tag deleted")).toBeVisible();
    await expect(items).toHaveCount(1);
    await expect(items.nth(0)).toContainText("Home");
    await expect(items.nth(0)).toContainText("On 1 task");
    expect(await chipTexts(cards.nth(0))).toEqual(["Home"]);
    await expect(chipsIn(cards.nth(1))).toHaveCount(0);
    expect(await cardButtons(page, "To do").evaluateAll((els) => els.map((el) => (el.textContent ?? "")))).toEqual([
      expect.stringContaining("Renew passport"),
      expect.stringContaining("File taxes"),
    ]);
    await expect(cardButtons(page, "To do")).toHaveCount(2);

    const tags = await send(request, owner, "GET", TAGS);
    expect(tagsOf(tags).map((t) => t.name)).toEqual(["Home"]);
    expect(linksOf(tags)).toEqual([{ taskId: A, tagId: T2 }]);
    expect((await send(request, owner, "GET", API)).json).toEqual(copyX.json);

    await reopen(page);
    await closeOpenTask(page);
    await btn(screenOf(page), "Manage tags").click();
    await expect(tagItemsOf(page)).toHaveCount(1);
    await expect(tagItemsOf(page).nth(0)).toContainText("Home");
    expect(await chipTexts(cardsIn(page, "To do").nth(0))).toEqual(["Home"]);
    await expect(chipsIn(cardsIn(page, "To do").nth(1))).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("E2E-10: a tag name is checked in the form and again by the server", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  await postTag(request, owner, "Admin", 2);
  const { context, page } = await newOwnerContext(browser, 1280);
  try {
    await openTasks(page, 1280);
    await closeOpenTask(page);
    await btn(screenOf(page), "Manage tags").click();
    await btn(manageOf(page), "Add tag").click();
    const form = page.getByRole("dialog", { name: "Add tag", exact: true });
    const pairs: Array<[string, string]> = [
      ["", "A tag needs a name"],
      ["admin", "A tag with that name already exists"],
      ["A name that is much longer than allowed ok", "A tag name can be at most 30 characters"],
    ];
    for (const [typed, message] of pairs) {
      await form.getByLabel("Tag name").fill(typed);
      await btn(form, "Save tag").click();
      await expect(form.getByRole("alert")).toHaveCount(1);
      await expect(form.getByRole("alert")).toHaveText(message);
      await expect(form.getByLabel("Tag name")).toHaveValue(typed);
      await expect(form).toBeVisible();
      await expect(tagItemsOf(page)).toHaveCount(1);
    }
    const before = tagsOf(await send(request, owner, "GET", TAGS));
    expect(before).toHaveLength(1);
    expect(before[0].name).toBe("Admin");
    expect(before[0].colour).toBe(2);
    await btn(form, "Cancel").click();
    await btn(page, "Leave without saving").click();

    await btn(manageOf(page), "Edit tag Admin").click();
    const change = page.getByRole("dialog", { name: "Edit tag", exact: true });
    await change.getByLabel("Tag name").fill("");
    await btn(change, "Save tag").click();
    await expect(change.getByRole("alert")).toHaveText("A tag needs a name");
    await change.getByLabel("Tag name").fill("ADMIN");
    await btn(change, "Save tag").click();
    await expect(statusOf(page, "Tag saved")).toBeVisible();
    await expect(tagItemsOf(page).nth(0)).toContainText("ADMIN");

    await postTag(request, owner, "Errands", 3);
    await btn(manageOf(page), "Edit tag ADMIN").click();
    const clash = page.getByRole("dialog", { name: "Edit tag", exact: true });
    await clash.getByLabel("Tag name").fill("errands");
    await btn(clash, "Save tag").click();
    await expect(clash.getByRole("alert")).toHaveText("A tag with that name already exists");
    await expect(clash.getByLabel("Tag name")).toHaveValue("errands");
    const last = tagsOf(await send(request, owner, "GET", TAGS));
    expect(last.map((t) => t.name)).toEqual(["ADMIN", "Errands"]);
    expect(last.map((t) => t.colour)).toEqual([2, 3]);
  } finally {
    await context.close();
  }
});

test("E2E-11: a failed tag save keeps the typed name and colour and stores nothing", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const { context, page } = await newOwnerContext(browser, 1280);
  try {
    await openTasks(page, 1280);
    await closeOpenTask(page);
    await btn(screenOf(page), "Manage tags").click();
    await btn(manageOf(page), "Add tag").click();
    const form = page.getByRole("dialog", { name: "Add tag", exact: true });
    await form.getByLabel("Tag name").fill("Errands");
    await colourRadio(form, 3).click();
    dbMarkTags();
    await btn(form, "Save tag").click();
    await expect(form.getByRole("alert")).toHaveCount(1);
    await expect(form.getByRole("alert")).toHaveText("The tag could not be saved. Try again.");
    await expect(form.getByLabel("Tag name")).toHaveValue("Errands");
    await expect(colourRadio(form, 3)).toBeChecked();
    // The checked colour is visibly marked: its swatch carries a solid outline and no other swatch does.
    const swatchOf = (n: number): Locator => colourRadio(form, n).locator("xpath=following-sibling::span[@data-colour]");
    await expect(swatchOf(3)).toHaveCSS("outline-style", "solid");
    await expect(swatchOf(3)).toHaveCSS("outline-width", "3px");
    await expect(swatchOf(1)).not.toHaveCSS("outline-width", "3px");
    await expect(manageOf(page).getByText("No tags yet", { exact: true })).toBeVisible();
    await expect(manageOf(page).getByRole("list", { name: "All tags", exact: true })).toHaveCount(0);
    dbUnmarkTags();
    const stored = await send(request, owner, "GET", TAGS);
    expect(stored.json).toEqual({ tags: [], links: [] });

    await btn(form, "Save tag").click();
    await expect(statusOf(page, "Tag created")).toBeVisible();
    await expect(tagItemsOf(page)).toHaveCount(1);
    await expect(tagItemsOf(page).nth(0)).toContainText("Errands");
    await expectInColour(page, tagItemsOf(page).nth(0).locator("span[data-colour]").first(), 3);
  } finally {
    await context.close();
  }
});

test("E2E-12: a double click on Save sends one create request", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const { context, page } = await newOwnerContext(browser, 1280);
  try {
    await openTasks(page, 1280);
    let posts = 0;
    await page.route(/\/api\/admin\/tasks\/tags\/$/, async (route) => {
      if (route.request().method() === "POST") posts += 1;
      await route.continue();
    });
    await closeOpenTask(page);
    await btn(screenOf(page), "Manage tags").click();
    await btn(manageOf(page), "Add tag").click();
    const form = page.getByRole("dialog", { name: "Add tag", exact: true });
    await form.getByLabel("Tag name").fill("Errands");
    await btn(form, "Save tag").click({ clickCount: 2 });
    await expect(statusOf(page, "Tag created")).toBeVisible();
    expect(posts).toBe(1);
    await expect(tagItemsOf(page)).toHaveCount(1);
    await expect(tagItemsOf(page).nth(0)).toContainText("Errands");
    expect(tagsOf(await send(request, owner, "GET", TAGS))).toHaveLength(1);
  } finally {
    await context.close();
  }
});

test("E2E-13: deleting a task drops its links from the page and the store", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const cols = await columnIds(request, owner);
  const A = (await postTask(request, owner, cols.TODO, "Renew passport", "", "medium", null)).id;
  const B = (await postTask(request, owner, cols.TODO, "File taxes", "", "medium", null)).id;
  const T1 = (await postTag(request, owner, "Admin", 2)).id;
  await linkTags(request, owner, A, [T1]);
  await linkTags(request, owner, B, [T1]);
  const { context, page } = await newOwnerContext(browser, 1280);
  try {
    await openTasks(page, 1280);
    await cardButtons(page, "To do").filter({ hasText: "Renew passport" }).click();
    await btn(detailsOf(page, "To do"), "Delete").click();
    await btn(confirmOf(page, "To do"), "Confirm delete").click();
    await expect(statusOf(page, "Task deleted")).toBeVisible();
    await closeOpenTask(page);
    await btn(screenOf(page), "Manage tags").click();
    await expect(tagItemsOf(page)).toHaveCount(1);
    await expect(tagItemsOf(page).nth(0)).toContainText("Admin");
    await expect(tagItemsOf(page).nth(0)).toContainText("On 1 task");
    await expect(cardsIn(page, "To do")).toHaveCount(1);
    await expect(cardButtons(page, "To do").first()).toContainText("File taxes");
    expect(await chipTexts(cardsIn(page, "To do").nth(0))).toEqual(["Admin"]);

    const tags = await send(request, owner, "GET", TAGS);
    expect(tagsOf(tags).map((t) => t.name)).toEqual(["Admin"]);
    expect(linksOf(tags)).toEqual([{ taskId: B, tagId: T1 }]);
    const stored = (readDbFile()["task_tag_links"] ?? []) as Array<{ taskId: string }>;
    expect(stored.filter((l) => l.taskId === A)).toEqual([]);

    await reopen(page);
    await closeOpenTask(page);
    await btn(screenOf(page), "Manage tags").click();
    await expect(tagItemsOf(page)).toHaveCount(1);
    await expect(tagItemsOf(page).nth(0)).toContainText("On 1 task");
  } finally {
    await context.close();
  }
});

// Helpers of the opened task's tag rows (Step 5).
const labelOfTag = (page: Page, editor: Locator, name: string): Locator =>
  editor.locator("label").filter({ has: page.getByRole("checkbox", { name, exact: true }) });
const checkboxOf = (scope: Locator, name: string): Locator => scope.getByRole("checkbox", { name, exact: true });
const openCard = (page: Page, title: string, column = "To do"): Promise<void> =>
  cardButtons(page, column).filter({ hasText: title }).click();
const rightEdge = async (locator: Locator): Promise<number> => {
  const box = await locator.boundingBox();
  expect(box, "an element with a box").not.toBeNull();
  return (box?.x ?? 0) + (box?.width ?? 0);
};

test("E2E-14: tags are created in the task's editor, saved onto the task and kept after a reload", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const cols = await columnIds(request, owner);
  const A = (await postTask(request, owner, cols.TODO, "Renew passport", "", "medium", null)).id;
  const { context, page } = await newOwnerContext(browser, 1280);
  try {
    await openTasks(page, 1280);
    await expect(cardsIn(page, "To do")).toHaveCount(1);
    await expect(chipsIn(cardsIn(page, "To do").nth(0))).toHaveCount(0);
    await openCard(page, "Renew passport");
    const details = detailsOf(page, "To do");
    await expect(details).toBeVisible();
    await expect(details.getByText("No tags yet", { exact: true })).toHaveCount(1);
    await btn(details, "Edit tags").click();

    const editor = editorOf(page, "To do");
    await expect(editor).toBeVisible();
    await expect(detailsOf(page, "To do")).toHaveCount(0);
    await expect(editor.getByLabel("Tag name")).toBeFocused();
    await expect(editor.getByText("No tags yet", { exact: true })).toHaveCount(1);

    const form = formIn(editor, "New tag");
    await form.getByLabel("Tag name").fill("Admin");
    await colourRadio(form, 2).click();
    await btn(form, "Create tag").click();
    await expect(statusOf(page, "Tag created")).toBeVisible();
    await expect(checkboxOf(editor, "Admin")).toBeChecked();
    await expect(editor.getByText("No tags yet", { exact: true })).toHaveCount(0);
    await expect(form.getByLabel("Tag name")).toHaveValue("");

    await btn(editor, "Save tags").click();
    await expect(statusOf(page, "Tags saved")).toBeVisible();
    await expect(editorOf(page, "To do")).toHaveCount(0);
    await expect(detailsOf(page, "To do")).toBeVisible();
    expect(await chipTexts(detailsOf(page, "To do"))).toEqual(["Admin"]);
    expect(await chipTexts(cardsIn(page, "To do").nth(0))).toEqual(["Admin"]);
    await expectInColour(page, chipOf(detailsOf(page, "To do"), "Admin"), 2);
    await expectInColour(page, chipOf(cardsIn(page, "To do").nth(0), "Admin"), 2);

    const stored = await send(request, owner, "GET", TAGS);
    const tags = tagsOf(stored);
    expect(tags.map((t) => ({ name: t.name, colour: t.colour }))).toEqual([{ name: "Admin", colour: 2 }]);
    expect(linksOf(stored)).toEqual([{ taskId: A, tagId: tags[0].id }]);

    await reopen(page);
    await expectInColour(page, chipOf(cardsIn(page, "To do").nth(0), "Admin"), 2);
    await openCard(page, "Renew passport");
    await expectInColour(page, chipOf(detailsOf(page, "To do"), "Admin"), 2);
    await closeOpenTask(page);
    await btn(screenOf(page), "Manage tags").click();
    await expect(tagItemsOf(page)).toHaveCount(1);
    await expect(tagItemsOf(page).nth(0)).toContainText("Admin");
    await expect(tagItemsOf(page).nth(0)).toContainText("On 1 task");
  } finally {
    await context.close();
  }
});

test("E2E-15: unticking a tag removes it from that task only", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const cols = await columnIds(request, owner);
  const A = (await postTask(request, owner, cols.TODO, "Renew passport", "", "medium", null)).id;
  const B = (await postTask(request, owner, cols.TODO, "File taxes", "", "medium", null)).id;
  const T1 = (await postTag(request, owner, "Admin", 2)).id;
  await linkTags(request, owner, A, [T1]);
  await linkTags(request, owner, B, [T1]);
  const { context, page } = await newOwnerContext(browser, 1280);
  try {
    await openTasks(page, 1280);
    await openCard(page, "Renew passport");
    await btn(detailsOf(page, "To do"), "Edit tags").click();
    const editor = editorOf(page, "To do");
    await expect(checkboxOf(editor, "Admin")).toBeChecked();
    await checkboxOf(editor, "Admin").uncheck();
    await btn(editor, "Save tags").click();
    await expect(statusOf(page, "Tags saved")).toBeVisible();
    await expect(detailsOf(page, "To do").getByText("No tags yet", { exact: true })).toHaveCount(1);
    const cards = cardsIn(page, "To do");
    await expect(chipsIn(cards.nth(0))).toHaveCount(0);
    expect(await chipTexts(cards.nth(1))).toEqual(["Admin"]);
    await closeOpenTask(page);
    await btn(screenOf(page), "Manage tags").click();
    await expect(tagItemsOf(page)).toHaveCount(1);
    await expect(tagItemsOf(page).nth(0)).toContainText("Admin");
    await expect(tagItemsOf(page).nth(0)).toContainText("On 1 task");
    const stored = await send(request, owner, "GET", TAGS);
    expect(tagsOf(stored).map((t) => t.name)).toEqual(["Admin"]);
    expect(linksOf(stored)).toEqual([{ taskId: B, tagId: T1 }]);

    await reopen(page);
    const again = cardsIn(page, "To do");
    await expect(again).toHaveCount(2);
    await expect(chipsIn(again.nth(0))).toHaveCount(0);
    expect(await chipTexts(again.nth(1))).toEqual(["Admin"]);
  } finally {
    await context.close();
  }
});

test("E2E-16: a failed tag save keeps the ticks, says so once and stores nothing", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const cols = await columnIds(request, owner);
  const A = (await postTask(request, owner, cols.TODO, "Renew passport", "", "medium", null)).id;
  const T1 = (await postTag(request, owner, "Admin", 2)).id;
  const T2 = (await postTag(request, owner, "Home", 4)).id;
  await linkTags(request, owner, A, [T1]);
  const FAILED = "The tag could not be saved. Try again.";
  const { context, page } = await newOwnerContext(browser, 1280);
  try {
    await openTasks(page, 1280);
    await openCard(page, "Renew passport");
    await btn(detailsOf(page, "To do"), "Edit tags").click();
    const editor = editorOf(page, "To do");
    await checkboxOf(editor, "Home").check();

    // (1) a failed save of the set
    dbMarkTags();
    await btn(editor, "Save tags").click();
    await expect(editor.getByRole("alert")).toHaveCount(1);
    await expect(editor.getByRole("alert")).toHaveText(FAILED);
    await expect(checkboxOf(editor, "Admin")).toBeChecked();
    await expect(checkboxOf(editor, "Home")).toBeChecked();
    await expect(editor).toBeVisible();
    dbUnmarkTags();
    expect(linksOf(await send(request, owner, "GET", TAGS))).toEqual([{ taskId: A, tagId: T1 }]);

    // (2) a failed create inside the editor
    const form = formIn(editor, "New tag");
    await form.getByLabel("Tag name").fill("Errands");
    await colourRadio(form, 3).click();
    dbMarkTags();
    await btn(form, "Create tag").click();
    await expect(form.getByRole("alert")).toHaveText(FAILED);
    await expect(editor.getByRole("alert")).toHaveCount(1);
    await expect(form.getByLabel("Tag name")).toHaveValue("Errands");
    await expect(colourRadio(form, 3)).toBeChecked();
    await expect(checkboxOf(editor, "Errands")).toHaveCount(0);
    dbUnmarkTags();
    expect(tagsOf(await send(request, owner, "GET", TAGS)).map((t) => t.name)).toEqual(["Admin", "Home"]);

    // (3) a tag deleted meanwhile refuses the whole save
    const gone = await send(request, owner, "DELETE", TAGS + "?id=" + T2);
    expect(gone.status).toBe(200);
    await btn(editor, "Save tags").click();
    await expect(editor.getByRole("alert")).toHaveCount(1);
    await expect(editor.getByRole("alert")).toHaveText(FAILED);
    expect(linksOf(await send(request, owner, "GET", TAGS))).toEqual([{ taskId: A, tagId: T1 }]);

    // (4) cancel keeps the stored set
    await btn(editor, "Cancel").click();
    expect(await chipTexts(detailsOf(page, "To do"))).toEqual(["Admin"]);
    await reopen(page);
    await closeOpenTask(page);
    await btn(screenOf(page), "Manage tags").click();
    await expect(tagItemsOf(page)).toHaveCount(1);
    await expect(tagItemsOf(page).nth(0)).toContainText("Admin");
  } finally {
    await context.close();
  }
});

test("E2E-17: the tag editor and the manager work from the keyboard", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const cols = await columnIds(request, owner);
  const A = (await postTask(request, owner, cols.TODO, "Renew passport", "", "medium", null)).id;
  const T1 = (await postTag(request, owner, "Admin", 2)).id;
  const { context, page } = await newOwnerContext(browser, 1280);
  try {
    await openTasks(page, 1280);
    await openCard(page, "Renew passport");
    await btn(detailsOf(page, "To do"), "Edit tags").focus();
    await page.keyboard.press("Enter");
    const editor = editorOf(page, "To do");
    await expect(checkboxOf(editor, "Admin")).toBeFocused();
    await page.keyboard.press("Space");
    await expect(checkboxOf(editor, "Admin")).toBeChecked();
    await btn(editor, "Save tags").focus();
    await page.keyboard.press("Enter");
    await expect(statusOf(page, "Tags saved")).toBeVisible();
    await expect(btn(detailsOf(page, "To do"), "Edit tags")).toBeFocused();
    expect(linksOf(await send(request, owner, "GET", TAGS))).toEqual([{ taskId: A, tagId: T1 }]);

    await btn(screenOf(page), "Manage tags").focus();
    await page.keyboard.press("Enter");
    await btn(manageOf(page), "Add tag").focus();
    await page.keyboard.press("Enter");
    const form = page.getByRole("dialog", { name: "Add tag", exact: true });
    await expect(form.getByLabel("Tag name")).toBeFocused();
    await page.keyboard.type("Zed");
    await colourRadio(form, 4).focus();
    await page.keyboard.press("Space");
    await page.keyboard.press("ArrowRight");
    await expect(colourRadio(form, 5)).toBeChecked();
    await form.getByLabel("Tag name").focus();
    await page.keyboard.press("Enter");
    await expect(statusOf(page, "Tag created")).toBeVisible();
    await expect(tagItemsOf(page).filter({ hasText: "Zed" })).toHaveCount(1);
    await expect(btn(manageOf(page), "Add tag")).toBeFocused();
  } finally {
    await context.close();
  }
});

test("E2E-18: an unsaved tick or an unsaved new tag is discarded by a reload or a section switch", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const cols = await columnIds(request, owner);
  const A = (await postTask(request, owner, cols.TODO, "Renew passport", "", "medium", null)).id;
  void A;
  const T1 = (await postTag(request, owner, "Admin", 2)).id;
  const T2 = (await postTag(request, owner, "Home", 4)).id;
  void T1;
  const { context, page } = await newOwnerContext(browser, 1280);
  try {
    await openTasks(page, 1280);

    // (1) reload with an unsaved tick
    await openCard(page, "Renew passport");
    await btn(detailsOf(page, "To do"), "Edit tags").click();
    await checkboxOf(editorOf(page, "To do"), "Admin").check();
    await reopen(page);
    await expect(cardsIn(page, "To do")).toHaveCount(1);
    await expect(chipsIn(cardsIn(page, "To do").nth(0))).toHaveCount(0);
    expect(linksOf(await send(request, owner, "GET", TAGS))).toEqual([]);

    // (2) a section switch with an unsaved tick
    await openCard(page, "Renew passport");
    await btn(detailsOf(page, "To do"), "Edit tags").click();
    await checkboxOf(editorOf(page, "To do"), "Admin").check();
    await closeOpenTask(page);
    await btn(adminMenu(page), "Overview").click();
    await btn(adminMenu(page), "Tasks").click();
    await expect(screenOf(page)).toBeVisible();
    await expect(cardsIn(page, "To do")).toHaveCount(1);
    await expect(chipsIn(cardsIn(page, "To do").nth(0))).toHaveCount(0);
    expect(linksOf(await send(request, owner, "GET", TAGS))).toEqual([]);

    // (3) an unsaved new tag in the manager
    await closeOpenTask(page);
    await btn(screenOf(page), "Manage tags").click();
    await btn(manageOf(page), "Add tag").click();
    await page.getByRole("dialog", { name: "Add tag", exact: true }).getByLabel("Tag name").fill("Zed");
    await reopen(page);
    await closeOpenTask(page);
    await btn(screenOf(page), "Manage tags").click();
    await expect(tagItemsOf(page)).toHaveCount(2);
    await expect(tagItemsOf(page).nth(0)).toContainText("Admin");
    await expect(tagItemsOf(page).nth(1)).toContainText("Home");
    expect(tagsOf(await send(request, owner, "GET", TAGS)).map((t) => t.name)).toEqual(["Admin", "Home"]);

    // (4) a tag deleted through the API is gone after a reload
    const gone = await send(request, owner, "DELETE", TAGS + "?id=" + T2);
    expect(gone.status).toBe(200);
    await reopen(page);
    await closeOpenTask(page);
    await btn(screenOf(page), "Manage tags").click();
    await expect(tagItemsOf(page)).toHaveCount(1);
    await expect(tagItemsOf(page).nth(0)).toContainText("Admin");
  } finally {
    await context.close();
  }
});

test("E2E-19: at 375 px in both themes the chips, the editor and the manager fit and are readable", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const cols = await columnIds(request, owner);
  const A = (await postTask(request, owner, cols.TODO, "Renew passport", "", "medium", null)).id;
  const LONG = "W".repeat(30);
  const ids: string[] = [(await postTag(request, owner, LONG, 1)).id];
  for (let n = 1; n <= 8; n += 1) ids.push((await postTag(request, owner, "C" + n, n)).id);
  await linkTags(request, owner, A, ids);
  const { context, page } = await newOwnerContext(browser, 375);
  const firstToken: Record<string, string> = {};
  try {
    await openTasks(page, 375);
    for (const theme of ["light", "dark"] as const) {
      await toTheme(page, theme);
      expect(await pageWidth(page)).toBeLessThanOrEqual(375);
      const card = cardsIn(page, "To do").nth(0);
      const cardChips = chipsIn(card).locator("span[data-colour]");
      await expect(cardChips).toHaveCount(9);
      for (let i = 0; i < 9; i += 1) {
        expect(await rightEdge(cardChips.nth(i))).toBeLessThanOrEqual(375);
        expect(await contrastOf(cardChips.nth(i))).toBeGreaterThanOrEqual(4.5);
      }
      expect(await cardChips.nth(0).textContent()).toBe(LONG);
      const one = await cardChips.nth(1).evaluate((el) => getComputedStyle(el).backgroundColor);
      const eight = await cardChips.nth(8).evaluate((el) => getComputedStyle(el).backgroundColor);
      expect(one).toBe(await tokenColour(page, 1));
      expect(eight).toBe(await tokenColour(page, 8));
      firstToken[theme] = await tokenColour(page, 1);

      await openCard(page, "Renew passport");
      const details = detailsOf(page, "To do");
      const detailChips = chipsIn(details).locator("span[data-colour]");
      await expect(detailChips).toHaveCount(9);
      for (let i = 0; i < 9; i += 1) {
        expect(await rightEdge(detailChips.nth(i))).toBeLessThanOrEqual(375);
        expect(await contrastOf(detailChips.nth(i))).toBeGreaterThanOrEqual(4.5);
      }
      await btn(details, "Edit tags").click();
      const editor = editorOf(page, "To do");
      await expect(editor).toBeVisible();
      expect(await pageWidth(page)).toBeLessThanOrEqual(375);
      expect(await contrastOf(labelOfTag(page, editor, "C1"))).toBeGreaterThanOrEqual(4.5);
      for (const name of ["Save tags", "Cancel", "Create tag"]) {
        const button = name === "Create tag" ? btn(formIn(editor, "New tag"), name) : btn(editor, name);
        expect(await contrastOf(button), name).toBeGreaterThanOrEqual(4.5);
      }
      await btn(editor, "Cancel").click();
      await expect(detailsOf(page, "To do")).toBeVisible();

      await closeOpenTask(page);
      await btn(screenOf(page), "Manage tags").click();
      expect(await pageWidth(page)).toBeLessThanOrEqual(375);
      const items = tagItemsOf(page);
      await expect(items).toHaveCount(9);
      for (let i = 0; i < 9; i += 1) expect(await rightEdge(items.nth(i))).toBeLessThanOrEqual(375);
      await btn(manageOf(page), "Delete tag C1").click();
      const confirm = manageOf(page).getByRole("group", { name: "Confirm tag delete", exact: true });
      await expect(confirm).toBeVisible();
      expect(await rightEdge(confirm)).toBeLessThanOrEqual(375);
      dbMarkTags();
      await btn(confirm, "Confirm delete tag").click();
      const alert = confirm.getByRole("alert");
      await expect(alert).toBeVisible();
      expect(await rightEdge(alert)).toBeLessThanOrEqual(375);
      expect(await contrastOf(alert)).toBeGreaterThanOrEqual(4.5);
      dbUnmarkTags();
      await btn(confirm, "Cancel").click();
      await closeOpenTask(page);
      await btn(screenOf(page), "Manage tags").click();
    }
    expect(firstToken["light"]).not.toBe(firstToken["dark"]);
  } finally {
    await context.close();
  }
});

test("E2E-20: no public page or script carries a tag, and the tag code stays in its own files", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const statusA = await send(request, owner, "GET", "/api/admin/publish/status/");
  const { TODO } = await columnIds(request, owner);
  const secretTask = await postTask(request, owner, TODO, "Secret Task Omega", "", "medium", null);
  const secretTag = await postTag(request, owner, "Zebra Secret Tag", 7);
  await linkTags(request, owner, secretTask.id, [secretTag.id]);
  const statusB = await send(request, owner, "GET", "/api/admin/publish/status/");
  expect([statusA.status, statusB.status]).toEqual([200, 200]);
  expect(statusB.text).toBe(statusA.text);

  const forbidden = ["Zebra Secret Tag", "Secret Task Omega", "/api/admin/tasks/tags/", "Manage tags", "Task tags"];
  const pages: Record<string, Reply> = {};
  for (const url of ["/", "/blog/", "/rss.xml", "/sitemap.xml", "/robots.txt"]) {
    pages[url] = await send(request, null, "GET", url);
    expect([url, pages[url].status]).toEqual([url, 200]);
    for (const secret of forbidden) {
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
      for (const secret of forbidden) {
        expect([src, secret, script.text.includes(secret)]).toEqual([src, secret, false]);
      }
    }
  }

  const root = process.cwd();
  const grep = (pattern: string, ...where: string[]): string[] => {
    const run = spawnSync("git", ["grep", "-l", pattern, "--", ...(where.length > 0 ? where : ["src"])], { cwd: root, encoding: "utf8" });
    return run.stdout.split("\n").filter((line) => line !== "").sort();
  };
  expect(grep("@/lib/server/taskTagStore")).toEqual(["src/app/api/admin/tasks/tags/route.ts", "src/lib/server/assistantBoard.ts", "src/lib/server/assistantStore.ts", "src/lib/server/assistantTaskSummary.ts"]);
  expect(grep("@/lib/admin/taskTagsClient")).toEqual(["src/app/components/admin/useTaskBoard.ts", "src/lib/admin/taskStores.ts"]);
  expect(grep("./TagManager")).toEqual(["src/app/components/admin/TaskBoard.tsx"]);
  expect(grep("./TaskTagsEditor")).toEqual(["src/app/components/admin/TaskPanel.tsx"]);
  expect(
    grep(
      "taskTag\\|TaskTag\\|task_tag\\|tasks/tags",
      "src/app/page.tsx",
      "src/app/blog",
      "src/app/rss.xml",
      "src/app/sitemap.ts",
      "src/app/robots.ts",
      "src/lib/server/keptRead.ts",
      "src/app/api/admin/publish",
      "src/lib/server/embedding.ts",
      "src/lib/server/answer.ts",
      "src/lib/server/noteDatabase.ts",
      "src/lib/server/noteParts.ts",
    ),
  ).toEqual([]);

  const files = [
    "src/lib/admin/taskTags.ts",
    "src/lib/server/taskTagSql.ts",
    "src/lib/server/taskTagStore.ts",
    "src/lib/admin/taskTagsClient.ts",
    "src/app/api/admin/tasks/tags/route.ts",
    "src/app/components/admin/TagParts.tsx",
    "src/app/components/admin/TagManager.tsx",
    "src/app/components/admin/TaskTagsEditor.tsx",
    "src/app/components/admin/TaskDetails.tsx",
    "src/app/components/admin/TaskBoard.tsx",
    ...MOVED_BOARD_FILES,
    "src/app/components/admin/taskBoard.module.css",
  ];
  const bad = [/console\./, /process\.env/, /dark:/, /rgb\(/, /hsl\(/, /oklch\(/, /lab\(/, /lch\(/, /#[0-9a-fA-F]{3,8}\b/];
  for (const file of files) {
    const text = fs.readFileSync(path.join(root, file), "utf8");
    for (const pattern of bad) expect([file, String(pattern), pattern.test(text)]).toEqual([file, String(pattern), false]);
  }
});

test("E2E-21: CLAUDE.md and Reference.md name the tags", async () => {
  const root = process.cwd();
  const claude = fs.readFileSync(path.join(root, "CLAUDE.md"), "utf8");
  const reference = fs.readFileSync(path.join(root, "Reference.md"), "utf8");
  const claudeLines = claude.split("\n");
  const tagsRow = claudeLines.filter(
    (line) => line.includes("`/api/admin/tasks/tags/`") && line.includes("src/app/api/admin/tasks/tags/route.ts") && line.includes("PATCH"),
  );
  expect(tagsRow.length).toBeGreaterThanOrEqual(1);
  const tasksRow = claudeLines.filter((line) => line.includes("`/api/admin/tasks/`") && line.includes("src/app/api/admin/tasks/route.ts"));
  expect(tasksRow.length).toBe(1);
  expect(tasksRow[0]).toContain("DELETE?id=");
  for (const needle of ["task_tags", "task_tag_links", "the `tasks` table"]) {
    expect([needle, claude.includes(needle)]).toEqual([needle, true]);
  }
  for (const needle of ["TagParts", "TagManager", "TaskTagsEditor", "taskTagStore", "taskTagsClient", "TaskForm", "TaskDetails", "taskStore"]) {
    expect([needle, reference.includes(needle)]).toEqual([needle, true]);
  }
});
