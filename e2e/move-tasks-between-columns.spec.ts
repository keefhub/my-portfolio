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
const MOVE = "/api/admin/tasks/move/";
const TAGS = "/api/admin/tasks/tags/";
const liveOf = (page: Page): Locator => page.locator('[role="status"][aria-live="assertive"]');
const moveGroupOf = (page: Page, column: string): Locator =>
  detailsOf(page, column).getByRole("group", { name: "Move task", exact: true });
const emptyOf = (page: Page, column: string): Locator => itemOf(page, column).getByText("No tasks here.", { exact: true });
const orderOf = async (request: APIRequestContext, owner: string): Promise<string[]> =>
  tasksOf(await send(request, owner, "GET", API)).map((t) => t.title);

function countMoves(page: Page): { count: () => number } {
  let n = 0;
  page.on("request", (req) => {
    if (req.method() === "POST" && req.url().endsWith("/api/admin/tasks/move/")) n += 1;
  });
  return { count: () => n };
}
async function failMoves(page: Page, status: number): Promise<void> {
  await page.route(/\/api\/admin\/tasks\/move\/$/, (route) =>
    route.fulfill({ status, contentType: "application/json", body: '{"error":"unavailable"}' }),
  );
}
async function cutMoves(page: Page): Promise<void> {
  await page.route(/\/api\/admin\/tasks\/move\/$/, (route) => route.abort());
}
async function dragCard(page: Page, source: Locator, target: Locator, where: "above" | "below" | "middle"): Promise<void> {
  const s = await source.boundingBox();
  const t = await target.boundingBox();
  expect(s, "source box").not.toBeNull();
  expect(t, "target box").not.toBeNull();
  const sx = s!.x + s!.width / 2;
  const sy = s!.y + s!.height / 2;
  const tx = t!.x + t!.width / 2;
  const share = where === "above" ? 0.2 : where === "below" ? 0.8 : 0.5;
  const ty = t!.y + t!.height * share;
  await page.mouse.move(sx, sy);
  await page.mouse.down();
  await page.mouse.move(sx + 12, sy + 12, { steps: 4 });
  await page.mouse.move(tx, ty, { steps: 25 });
  await page.mouse.move(tx, ty + 1);
  await page.mouse.up();
}

type Tag = { id: string; name: string; colour: number };
async function postTag(request: APIRequestContext, owner: string, name: string, colour: number): Promise<Tag> {
  const reply = await send(request, owner, "POST", TAGS, { name, colour });
  expect(reply.status).toBe(200);
  return (reply.json as { tag: Tag }).tag;
}
async function linkTags(request: APIRequestContext, owner: string, taskId: string, tagIds: string[]): Promise<void> {
  const reply = await send(request, owner, "PATCH", TAGS + "?taskId=" + encodeURIComponent(taskId), { tagIds });
  expect(reply.status).toBe(200);
}

// Referenced so the shared fixtures stay available to the later steps' tests without lint noise.
void [GONE, otherCookie, columnIds, postTask, tasksOf, dbBreak, dbFix, dbMark, dbUnmark, newOwnerContext, openTasks, reopen, toTheme, pageWidth, contrastOf, listOf, tasksIn, cardsIn, cardButtons, detailsOf, statusOf, adminMenu, btn, COLUMNS, API, PANEL, ownerCookie, send, dbReset, liveOf, moveGroupOf, emptyOf, orderOf, countMoves, failMoves, cutMoves, dragCard, postTag, linkTags, itemOf, screenOf, mainBar, sheetOf];

test("E2E-10: a move changes only the column and the place and answers the whole board", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const { TODO, PROG, DONE } = await columnIds(request, owner);
  const a = await postTask(request, owner, TODO, "A", "", "medium", null);
  const b = await postTask(request, owner, TODO, "B", "", "medium", null);
  const c = await postTask(request, owner, TODO, "C", "", "medium", null);
  const d = await postTask(request, owner, PROG, "D", "", "medium", null);
  const tag = await postTag(request, owner, "Admin", 2);
  await linkTags(request, owner, a.id, [tag.id]);

  const x = tasksOf(await send(request, owner, "GET", API));
  const t1 = await send(request, owner, "GET", TAGS);

  const titleOf = new Map([a, b, c, d].map((t) => [t.id, t.title]));
  const titles = (list: Task[]): string[] => list.map((t) => titleOf.get(t.id) ?? "?");
  const step = async (body: unknown): Promise<Task[]> => {
    const reply = await send(request, owner, "POST", MOVE, body);
    expect(reply.status).toBe(200);
    expect(reply.headers["cache-control"] ?? "").toContain("no-store");
    const answer = tasksOf(reply);
    const board = tasksOf(await send(request, owner, "GET", API));
    expect(board).toEqual(answer);
    return answer;
  };

  let list = await step({ id: c.id, columnId: TODO, index: 0 });
  expect(titles(list)).toEqual(["C", "A", "B", "D"]);
  list = await step({ id: a.id, columnId: PROG, index: 1 });
  expect(titles(list)).toEqual(["C", "B", "D", "A"]);
  expect(list.find((t) => t.id === a.id)?.columnId).toBe(PROG);
  list = await step({ id: b.id, columnId: DONE, index: null });
  expect(titles(list)).toEqual(["C", "D", "A", "B"]);
  expect(list.find((t) => t.id === b.id)?.columnId).toBe(DONE);
  list = await step({ id: d.id, columnId: TODO, index: null });
  expect(titles(list)).toEqual(["C", "D", "A", "B"]);
  expect(list.find((t) => t.id === d.id)?.columnId).toBe(TODO);
  const inColumn = (id: string): string[] => titles(list.filter((t) => t.columnId === id));
  expect(inColumn(TODO)).toEqual(["C", "D"]);
  expect(inColumn(PROG)).toEqual(["A"]);
  expect(inColumn(DONE)).toEqual(["B"]);

  const before = fs.readFileSync(DB_FILE, "utf8");
  list = await step({ id: c.id, columnId: TODO, index: 0 });
  expect(titles(list)).toEqual(["C", "D", "A", "B"]);
  expect(fs.readFileSync(DB_FILE, "utf8")).toBe(before);

  for (const task of list) {
    const first = x.find((t) => t.id === task.id)!;
    const { columnId: _now, ...restNow } = task;
    const { columnId: _was, ...restWas } = first;
    void _now;
    void _was;
    expect(restNow).toEqual(restWas);
  }
  const t2 = await send(request, owner, "GET", TAGS);
  expect(t2.json).toEqual(t1.json);
});

test("E2E-11: only the owner moves a task and a bad request changes nothing", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const other = await otherCookie();
  const { TODO, PROG } = await columnIds(request, owner);
  const a = await postTask(request, owner, TODO, "A", "", "medium", null);
  await postTask(request, owner, TODO, "B", "", "medium", null);
  await postTask(request, owner, PROG, "C", "", "medium", null);
  const x = await send(request, owner, "GET", API);
  const fileText = fs.readFileSync(DB_FILE, "utf8");
  const unchanged = async (label: string): Promise<void> => {
    expect((await send(request, owner, "GET", API)).json, label).toEqual(x.json);
    expect(fs.readFileSync(DB_FILE, "utf8"), label).toBe(fileText);
  };

  const good = { id: a.id, columnId: PROG, index: 0 };
  for (const [cookie, status, body] of [
    [null, 401, '{"error":"not-signed-in"}'],
    [other, 403, '{"error":"not-allowed"}'],
  ] as const) {
    const withBody = await send(request, cookie, "POST", MOVE, good);
    expect(withBody.status).toBe(status);
    expect(withBody.text).toBe(body);
    const raw = await send(request, cookie, "POST", MOVE, undefined, "not json");
    expect(raw.status).toBe(status);
    expect(raw.text).toBe(body);
    const get = await send(request, cookie, "GET", MOVE);
    expect(get.status).toBe(405);
    for (const reply of [withBody, raw, get]) {
      for (const title of ["A", "B", "C"]) expect(reply.text).not.toContain('"title":"' + title + '"');
    }
    await unchanged("refused");
  }

  const invalid: Array<[string, unknown, string?]> = [
    ["a", { columnId: PROG, index: 0 }],
    ["b", { id: a.id, index: 0 }],
    ["c", { id: a.id, columnId: PROG }],
    ["d", { id: a.id, columnId: PROG, index: 0, title: "x" }],
    ["e", { id: "not-an-id", columnId: PROG, index: 0 }],
    ["f", { id: a.id, columnId: "not-an-id", index: 0 }],
    ["g", { id: a.id, columnId: PROG, index: -1 }],
    ["h", { id: a.id, columnId: PROG, index: 1.5 }],
    ["i", { id: a.id, columnId: PROG, index: "0" }],
    ["j", { id: a.id, columnId: PROG, index: 2 }],
    ["k", []],
    ["l", undefined, "not json"],
  ];
  for (const [label, body, raw] of invalid) {
    const reply = await send(request, owner, "POST", MOVE, body, raw);
    expect(reply.status, label).toBe(400);
    expect(reply.text, label).toBe('{"error":"invalid"}');
    await unchanged(label);
  }
  const missing: Array<[string, unknown, string]> = [
    ["m", { id: GONE, columnId: PROG, index: 0 }, '{"error":"not-found"}'],
    ["n", { id: a.id, columnId: GONE, index: 0 }, '{"error":"column-not-found"}'],
    ["o", { id: GONE, columnId: GONE, index: 99 }, '{"error":"not-found"}'],
  ];
  for (const [label, body, text] of missing) {
    const reply = await send(request, owner, "POST", MOVE, body);
    expect(reply.status, label).toBe(404);
    expect(reply.text, label).toBe(text);
    await unchanged(label);
  }

  dbMark();
  const down = await send(request, owner, "POST", MOVE, good);
  dbUnmark();
  expect(down.status).toBe(503);
  expect(down.text).toBe('{"error":"unavailable"}');
  expect((await send(request, owner, "GET", API)).json).toEqual(x.json);
});

test("E2E-15: the migration holds exactly the one statement and it matches the first-use SQL", () => {
  const dir = path.join(process.cwd(), "supabase", "migrations");
  const files = fs.readdirSync(dir).filter((name) => /^\d{14}_task_positions\.sql$/.test(name));
  expect(files).toHaveLength(1);
  expect(files[0] > "20261208020000_task_tags.sql").toBe(true);

  const raw = fs.readFileSync(path.join(dir, files[0]), "utf8");
  const collapse = (text: string): string => text.replace(/\s+/g, " ").trim();
  const code = raw
    .split("\n")
    .filter((line) => !line.trim().startsWith("--"))
    .join("\n");
  const statements = code
    .split(";")
    .map(collapse)
    .filter((s) => s !== "");
  const statement = "alter table tasks add column if not exists position bigint";
  expect(statements).toEqual([statement]);
  const lower = collapse(code).toLowerCase();
  for (const word of ["drop ", "delete ", "truncate", "insert ", "update ", "create "]) expect(lower).not.toContain(word);

  const sql = collapse(fs.readFileSync(path.join(process.cwd(), "src", "lib", "server", "taskSql.ts"), "utf8"));
  expect(sql).toContain(statement);
  expect(sql).toContain("order by coalesce(position, seq), seq");
});

const FAILED = "The task could not be moved. It is back where it was.";
const columnGroupOf = (page: Page, column: string): Locator =>
  detailsOf(page, column).getByRole("group", { name: "Move to column", exact: true });

test("E2E-04: the controls move a task to another column at 375 px", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const { TODO } = await columnIds(request, owner);
  await postTask(request, owner, TODO, "Book flights", "", "medium", null);
  const { context, page } = await newOwnerContext(browser, 375);
  try {
    await openTasks(page, 375);
    expect(await pageWidth(page)).toBeLessThanOrEqual(375);
    await closeOpenTask(page);
    await cardButtons(page, "To do").filter({ hasText: "Book flights" }).click();
    await btn(moveGroupOf(page, "To do"), "Move to").click();
    await expect(btn(moveGroupOf(page, "To do"), "Move to")).toHaveAttribute("aria-expanded", "true");
    await expect(columnGroupOf(page, "To do").getByRole("button")).toHaveText(["To do", "In progress", "Done"]);
    await expect(btn(columnGroupOf(page, "To do"), "To do")).toBeDisabled();
    expect(await pageWidth(page)).toBeLessThanOrEqual(375);
    await btn(columnGroupOf(page, "To do"), "Done").click();

    await expect(cardButtons(page, "Done")).toHaveText(["Book flights"]);
    await expect(tasksIn(page, "To do")).toHaveCount(0);
    await expect(emptyOf(page, "To do")).toBeVisible();
    await expect(detailsOf(page, "Done")).toHaveCount(1);
    await expect(detailsOf(page, "To do")).toHaveCount(0);
    await expect(btn(moveGroupOf(page, "Done"), "Move to")).toBeFocused();
    await expect(statusOf(page, "Task moved")).toBeVisible();
    expect(await pageWidth(page)).toBeLessThanOrEqual(375);

    await openTasks(page, 375);
    await expect(cardButtons(page, "Done")).toHaveText(["Book flights"]);
  } finally {
    await context.close();
  }
});

test("E2E-07: a failed move puts the task back, says so once and keeps focus on Move to", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const { TODO } = await columnIds(request, owner);
  await postTask(request, owner, TODO, "Pay rent", "", "medium", null);
  await postTask(request, owner, TODO, "Book flights", "", "medium", null);
  const { context, page } = await newOwnerContext(browser, 1280);
  try {
    await openTasks(page, 1280);
    await cutMoves(page);
    await closeOpenTask(page);
    await cardButtons(page, "To do").filter({ hasText: "Book flights" }).click();
    await btn(moveGroupOf(page, "To do"), "Move up").click();
    await expect(screenOf(page).getByRole("alert")).toHaveCount(1);
    await expect(screenOf(page).getByRole("alert")).toHaveText(FAILED);
    await expect(cardButtons(page, "To do")).toHaveText(["Pay rent", "Book flights"]);
    await expect(btn(moveGroupOf(page, "To do"), "Move to")).toBeFocused();
    await expect.poll(() => orderOf(request, owner), { message: "the server stored the order" }).toEqual(["Pay rent", "Book flights"]);
    await expect(detailsOf(page, "To do")).toHaveCount(1);
  } finally {
    await context.close();
  }
});

test("E2E-08: the controls are disabled at the first and last place and a click on a card sends nothing", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const { TODO, DONE } = await columnIds(request, owner);
  await postTask(request, owner, TODO, "Pay rent", "", "medium", null);
  await postTask(request, owner, TODO, "Book flights", "", "medium", null);
  await postTask(request, owner, DONE, "Solo", "", "medium", null);
  const { context, page } = await newOwnerContext(browser, 1280);
  try {
    await openTasks(page, 1280);
    const moves = countMoves(page);
    await cardButtons(page, "To do").filter({ hasText: "Pay rent" }).click();
    await expect(btn(moveGroupOf(page, "To do"), "Move up")).toBeDisabled();
    await expect(btn(moveGroupOf(page, "To do"), "Move down")).toBeEnabled();
    await expect(btn(moveGroupOf(page, "To do"), "Move to")).toBeEnabled();
    await closeOpenTask(page);
    await cardButtons(page, "To do").filter({ hasText: "Book flights" }).click();
    await expect(btn(moveGroupOf(page, "To do"), "Move up")).toBeEnabled();
    await expect(btn(moveGroupOf(page, "To do"), "Move down")).toBeDisabled();
    await closeOpenTask(page);
    await cardButtons(page, "Done").filter({ hasText: "Solo" }).click();
    await expect(btn(moveGroupOf(page, "Done"), "Move up")).toBeDisabled();
    await expect(btn(moveGroupOf(page, "Done"), "Move down")).toBeDisabled();
    await expect(btn(moveGroupOf(page, "Done"), "Move to")).toBeEnabled();
    await expect(cardButtons(page, "To do")).toHaveText(["Pay rent", "Book flights"]);
    expect(moves.count()).toBe(0);
  } finally {
    await context.close();
  }
});

test("E2E-09: Move up, Move down and Move to change only the place and the column", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const { TODO, PROG } = await columnIds(request, owner);
  await postTask(request, owner, TODO, "Pay rent", "Pay **now**", "high", "2026-12-20");
  await postTask(request, owner, TODO, "Book flights", "", "medium", null);
  await postTask(request, owner, TODO, "Renew passport", "", "medium", null);
  await postTask(request, owner, PROG, "Reply to Sam", "", "medium", null);
  const x = tasksOf(await send(request, owner, "GET", API));
  const { context, page } = await newOwnerContext(browser, 1280);
  try {
    await openTasks(page, 1280);
    await cardButtons(page, "To do").filter({ hasText: "Renew passport" }).click();
    await btn(moveGroupOf(page, "To do"), "Move up").click();
    await expect(cardButtons(page, "To do")).toHaveText(["Pay rent", "Renew passport", "Book flights"]);
    await expect(detailsOf(page, "To do")).toHaveCount(1);
    await btn(moveGroupOf(page, "To do"), "Move up").click();
    await expect(cardButtons(page, "To do")).toHaveText(["Renew passport", "Pay rent", "Book flights"]);
    await expect(btn(moveGroupOf(page, "To do"), "Move up")).toBeDisabled();
    await btn(moveGroupOf(page, "To do"), "Move down").click();
    await expect(cardButtons(page, "To do")).toHaveText(["Pay rent", "Renew passport", "Book flights"]);
    await expect(statusOf(page, "Task moved")).toBeVisible();
    await reopen(page);
    await expect(cardButtons(page, "To do")).toHaveText(["Pay rent", "Renew passport", "Book flights"]);

    await cardButtons(page, "To do").filter({ hasText: "Pay rent" }).click();
    await btn(moveGroupOf(page, "To do"), "Move to").click();
    await btn(columnGroupOf(page, "To do"), "In progress").click();
    await expect(cardButtons(page, "In progress")).toHaveText(["Reply to Sam", "Pay rent"]);
    await expect(columnGroupOf(page, "In progress")).toHaveCount(0);
    await expect(statusOf(page, "Task moved")).toBeVisible();

    const y = tasksOf(await send(request, owner, "GET", API));
    expect(y).toHaveLength(x.length);
    for (const task of y) {
      const first = x.find((t) => t.id === task.id);
      expect(first, task.title).toBeDefined();
      const expectedColumn = task.title === "Pay rent" ? PROG : first!.columnId;
      expect(task.columnId).toBe(expectedColumn);
      const { columnId: _a, ...restNow } = task;
      const { columnId: _b, ...restWas } = first!;
      void _a;
      void _b;
      expect(restNow).toEqual(restWas);
    }
    expect(y.find((t) => t.title === "Pay rent")?.description).toBe("Pay **now**");
    await postTask(request, owner, TODO, "Water the pothos", "", "medium", null);
    const z = tasksOf(await send(request, owner, "GET", API));
    expect(z[z.length - 1].title).toBe("Water the pothos");
  } finally {
    await context.close();
  }
});

test("E2E-13: a task deleted elsewhere cannot be moved and the board says so", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const { TODO } = await columnIds(request, owner);
  const rent = await postTask(request, owner, TODO, "Pay rent", "", "medium", null);
  await postTask(request, owner, TODO, "Book flights", "", "medium", null);
  const { context, page } = await newOwnerContext(browser, 1280);
  try {
    await openTasks(page, 1280);
    await cardButtons(page, "To do").filter({ hasText: "Pay rent" }).click();
    const gone = await send(request, owner, "DELETE", API + "?id=" + encodeURIComponent(rent.id));
    expect(gone.status).toBe(200);
    await btn(moveGroupOf(page, "To do"), "Move to").click();
    await btn(columnGroupOf(page, "To do"), "Done").click();
    await expect(screenOf(page).getByRole("alert")).toHaveCount(1);
    await expect(screenOf(page).getByRole("alert")).toHaveText(FAILED);
    await expect(cardButtons(page, "To do")).toHaveText(["Pay rent", "Book flights"]);
    await expect(tasksIn(page, "Done")).toHaveCount(0);
    await reopen(page);
    await expect(cardButtons(page, "To do")).toHaveText(["Book flights"]);
  } finally {
    await context.close();
  }
});

for (const theme of ["light", "dark"] as const) {
  test(`E2E-14: the move controls and the failure alert read well at 375 px in the ${theme} theme`, async ({ browser, request }) => {
    dbReset();
    const owner = await ownerCookie();
    const { TODO } = await columnIds(request, owner);
    await postTask(request, owner, TODO, "Pay rent", "", "medium", null);
    await postTask(request, owner, TODO, "Book flights", "", "medium", null);
    const { context, page } = await newOwnerContext(browser, 375, { light: theme === "light" });
    try {
      await openTasks(page, 375);
      await toTheme(page, theme);
      await closeOpenTask(page);
      await cardButtons(page, "To do").filter({ hasText: "Book flights" }).click();
      await btn(moveGroupOf(page, "To do"), "Move to").click();
      await expect(btn(columnGroupOf(page, "To do"), "In progress")).toBeVisible();
      expect(await pageWidth(page)).toBeLessThanOrEqual(375);
      for (const name of ["Move up", "Move down", "Move to"]) {
        expect(await contrastOf(btn(moveGroupOf(page, "To do"), name)), name).toBeGreaterThanOrEqual(4.5);
      }
      expect(await contrastOf(btn(columnGroupOf(page, "To do"), "In progress"))).toBeGreaterThanOrEqual(4.5);
      await failMoves(page, 503);
      await btn(columnGroupOf(page, "To do"), "In progress").click();
      const alert = screenOf(page).getByRole("alert");
      await expect(alert).toHaveCount(1);
      await expect(alert).toHaveText(FAILED);
      expect(await pageWidth(page)).toBeLessThanOrEqual(375);
      expect(await contrastOf(alert)).toBeGreaterThanOrEqual(4.5);
      const colourOf = (locator: Locator): Promise<string> => locator.first().evaluate((el) => getComputedStyle(el).color);
      // admin-type-and-status-styles: a failure reads in the danger status colour, like every admin alert.
      const danger = await alert.first().evaluate((el) => {
        const probe = document.createElement("span");
        probe.style.color = "var(--status-danger)";
        el.appendChild(probe);
        const value = getComputedStyle(probe).color;
        probe.remove();
        return value;
      });
      expect(await colourOf(alert)).toBe(danger);
    } finally {
      await context.close();
    }
  });
}

// ---- Step 3: dragging with the mouse ----

const DRAG_FAILED = FAILED;

test("E2E-01: dragging a card into another column moves it, saves once and shows Task moved", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const { TODO, PROG } = await columnIds(request, owner);
  await postTask(request, owner, TODO, "Write the CV page", "", "medium", null);
  await postTask(request, owner, PROG, "Reply to Sam", "", "medium", null);
  const { context, page } = await newOwnerContext(browser, 1280);
  try {
    await openTasks(page, 1280);
    const moves = countMoves(page);
    await dragCard(
      page,
      cardButtons(page, "To do").filter({ hasText: "Write the CV page" }),
      cardsIn(page, "In progress").filter({ hasText: "Reply to Sam" }),
      "below",
    );
    await expect(cardButtons(page, "In progress")).toHaveText(["Reply to Sam", "Write the CV page"]);
    await expect(tasksIn(page, "To do")).toHaveCount(0);
    await expect(emptyOf(page, "To do")).toBeVisible();
    await expect(statusOf(page, "Task moved")).toBeVisible();
    await expect(btn(screenOf(page), "Save")).toHaveCount(0);
    await expect(screenOf(page).getByRole("alert")).toHaveCount(0);
    expect(moves.count()).toBe(1);

    await reopen(page);
    await expect(cardButtons(page, "In progress")).toHaveText(["Reply to Sam", "Write the CV page"]);
    await expect(tasksIn(page, "To do")).toHaveCount(0);
    await expect(emptyOf(page, "To do")).toBeVisible();
    await expect.poll(() => orderOf(request, owner), { message: "the server stored the order" }).toEqual(["Reply to Sam", "Write the CV page"]);
  } finally {
    await context.close();
  }
});

test("E2E-02: dragging a card above another in the same column reorders it and keeps the order after a reload", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const { TODO } = await columnIds(request, owner);
  await postTask(request, owner, TODO, "Pay rent", "", "medium", null);
  await postTask(request, owner, TODO, "Book flights", "", "medium", null);
  await postTask(request, owner, TODO, "Renew passport", "", "medium", null);
  const { context, page } = await newOwnerContext(browser, 1280);
  try {
    await openTasks(page, 1280);
    await dragCard(
      page,
      cardButtons(page, "To do").filter({ hasText: "Renew passport" }),
      cardsIn(page, "To do").filter({ hasText: "Pay rent" }),
      "above",
    );
    await expect(cardButtons(page, "To do")).toHaveText(["Renew passport", "Pay rent", "Book flights"]);
    await reopen(page);
    await expect(cardButtons(page, "To do")).toHaveText(["Renew passport", "Pay rent", "Book flights"]);
    await expect.poll(() => orderOf(request, owner), { message: "the server stored the order" }).toEqual(["Renew passport", "Pay rent", "Book flights"]);
    await expect(screenOf(page).getByRole("alert")).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("E2E-05: dragging a card onto an empty column puts it there", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const { TODO } = await columnIds(request, owner);
  await postTask(request, owner, TODO, "Pay rent", "", "medium", null);
  const { context, page } = await newOwnerContext(browser, 1280);
  try {
    await openTasks(page, 1280);
    await expect(emptyOf(page, "Done")).toBeVisible();
    await dragCard(page, cardButtons(page, "To do").filter({ hasText: "Pay rent" }), emptyOf(page, "Done"), "middle");
    await expect(cardButtons(page, "Done")).toHaveText(["Pay rent"]);
    await expect(emptyOf(page, "Done")).toHaveCount(0);
    await expect(emptyOf(page, "To do")).toBeVisible();
    await reopen(page);
    await expect(cardButtons(page, "Done")).toHaveText(["Pay rent"]);
  } finally {
    await context.close();
  }
});

test("E2E-06: a failed drag save puts the card back, says so once and the next drag works", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const { TODO, PROG } = await columnIds(request, owner);
  await postTask(request, owner, TODO, "Pay rent", "", "medium", null);
  await postTask(request, owner, PROG, "Reply to Sam", "", "medium", null);
  const { context, page } = await newOwnerContext(browser, 1280);
  try {
    await openTasks(page, 1280);
    await failMoves(page, 503);
    countMoves(page);
    const drag = (): Promise<void> =>
      dragCard(
        page,
        cardButtons(page, "To do").filter({ hasText: "Pay rent" }),
        cardsIn(page, "In progress").filter({ hasText: "Reply to Sam" }),
        "below",
      );
    await drag();
    await expect(screenOf(page).getByRole("alert")).toHaveCount(1);
    await expect(screenOf(page).getByRole("alert")).toHaveText(DRAG_FAILED);
    await expect(cardButtons(page, "To do")).toHaveText(["Pay rent"]);
    await expect(cardButtons(page, "In progress")).toHaveText(["Reply to Sam"]);
    await expect(btn(screenOf(page), "Add column")).toBeEnabled();
    await expect.poll(() => orderOf(request, owner), { message: "the server stored the order" }).toEqual(["Pay rent", "Reply to Sam"]);

    await page.unroute(/\/api\/admin\/tasks\/move\/$/);
    await drag();
    await expect(screenOf(page).getByRole("alert")).toHaveCount(0);
    await expect(cardButtons(page, "In progress")).toHaveText(["Reply to Sam", "Pay rent"]);
    await expect(tasksIn(page, "To do")).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("E2E-19: a drag released outside every column, or on its own place, changes nothing and sends nothing", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const { TODO } = await columnIds(request, owner);
  await postTask(request, owner, TODO, "Pay rent", "", "medium", null);
  await postTask(request, owner, TODO, "Book flights", "", "medium", null);
  const { context, page } = await newOwnerContext(browser, 1280);
  try {
    await openTasks(page, 1280);
    const moves = countMoves(page);
    const source = cardButtons(page, "To do").filter({ hasText: "Pay rent" });
    const box = await source.boundingBox();
    expect(box, "card box").not.toBeNull();
    const sx = box!.x + box!.width / 2;
    const sy = box!.y + box!.height / 2;
    const heading = await screenOf(page).getByRole("heading", { level: 2, name: "Tasks" }).boundingBox();
    expect(heading, "heading box").not.toBeNull();

    await page.mouse.move(sx, sy);
    await page.mouse.down();
    await page.mouse.move(sx + 12, sy + 12, { steps: 4 });
    await page.mouse.move(heading!.x + heading!.width / 2, heading!.y + heading!.height / 2, { steps: 25 });
    await page.mouse.up();
    await expect(cardButtons(page, "To do")).toHaveText(["Pay rent", "Book flights"]);
    await expect(screenOf(page).getByRole("alert")).toHaveCount(0);
    for (const column of ["To do", "In progress", "Done"]) await expect(detailsOf(page, column)).toHaveCount(0);

    await page.mouse.move(sx, sy);
    await page.mouse.down();
    await page.mouse.move(sx, sy + 12, { steps: 4 });
    await page.mouse.move(sx, sy, { steps: 4 });
    await page.mouse.up();
    await expect(cardButtons(page, "To do")).toHaveText(["Pay rent", "Book flights"]);
    await expect(screenOf(page).getByRole("alert")).toHaveCount(0);
    for (const column of ["To do", "In progress", "Done"]) await expect(detailsOf(page, column)).toHaveCount(0);
    expect(moves.count()).toBe(0);
  } finally {
    await context.close();
  }
});

// ---- Step 4: the keyboard ----

// dnd-kit adds its keyboard listener in a zero-delay timer after pick-up; a macrotask round trip in the page
// guarantees that timer has run, so the next key is not lost (no fixed sleep).
const settle = (page: Page): Promise<void> => page.evaluate(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));

test("E2E-03: Space, ArrowRight and Space move a card to another column with spoken announcements", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const { TODO, PROG } = await columnIds(request, owner);
  await postTask(request, owner, TODO, "Pay rent", "", "medium", null);
  await postTask(request, owner, TODO, "Book flights", "", "medium", null);
  await postTask(request, owner, PROG, "Renew passport", "", "medium", null);
  const { context, page } = await newOwnerContext(browser, 1280);
  try {
    await openTasks(page, 1280);
    const card = cardButtons(page, "To do").filter({ hasText: "Book flights" });
    await card.focus();
    await expect(card).toBeFocused();
    await page.keyboard.press("Space");
    await expect(liveOf(page)).toHaveText('Picked up "Book flights" from To do, place 2 of 2.');
    await settle(page);
    await page.keyboard.press("ArrowRight");
    await expect(liveOf(page)).toHaveText('"Book flights" is over In progress, place 2 of 2.');
    await page.keyboard.press("Space");
    await expect(liveOf(page)).toHaveText('"Book flights" dropped in In progress, place 2 of 2.');
    await expect(cardButtons(page, "In progress")).toHaveText(["Renew passport", "Book flights"]);
    await expect(cardButtons(page, "To do")).toHaveText(["Pay rent"]);
    for (const column of ["To do", "In progress", "Done"]) await expect(detailsOf(page, column)).toHaveCount(0);

    await reopen(page);
    await expect(cardButtons(page, "In progress")).toHaveText(["Renew passport", "Book flights"]);
    await expect(cardButtons(page, "To do")).toHaveText(["Pay rent"]);

    const passport = cardButtons(page, "In progress").filter({ hasText: "Renew passport" });
    await passport.focus();
    await page.keyboard.press("Enter");
    await expect(detailsOf(page, "In progress")).toHaveCount(1);
  } finally {
    await context.close();
  }
});

test("E2E-12: Escape and Tab cancel a held card, announce it and send nothing", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const { TODO, PROG } = await columnIds(request, owner);
  await postTask(request, owner, TODO, "Pay rent", "", "medium", null);
  await postTask(request, owner, TODO, "Book flights", "", "medium", null);
  await postTask(request, owner, PROG, "Renew passport", "", "medium", null);
  const { context, page } = await newOwnerContext(browser, 1280);
  try {
    await openTasks(page, 1280);
    const moves = countMoves(page);
    const flights = cardButtons(page, "To do").filter({ hasText: "Book flights" });
    await flights.focus();
    await page.keyboard.press("Space");
    await expect(liveOf(page)).toHaveText('Picked up "Book flights" from To do, place 2 of 2.');
    await settle(page);
    await page.keyboard.press("ArrowRight");
    await expect(liveOf(page)).toHaveText('"Book flights" is over In progress, place 2 of 2.');
    await page.keyboard.press("Escape");
    await expect(liveOf(page)).toHaveText('Move cancelled. "Book flights" is back in To do, place 2 of 2.');
    await expect(cardButtons(page, "To do")).toHaveText(["Pay rent", "Book flights"]);
    await expect(cardButtons(page, "In progress")).toHaveText(["Renew passport"]);
    await expect(screenOf(page).getByRole("alert")).toHaveCount(0);
    await expect(flights).toBeFocused();

    const rent = cardButtons(page, "To do").filter({ hasText: "Pay rent" });
    await rent.focus();
    await page.keyboard.press("Space");
    await expect(liveOf(page)).toHaveText('Picked up "Pay rent" from To do, place 1 of 2.');
    await settle(page);
    await page.keyboard.press("ArrowRight");
    await expect(liveOf(page)).toHaveText('"Pay rent" is over In progress, place 1 of 2.');
    await page.keyboard.press("Tab");
    await expect(liveOf(page)).toHaveText('Move cancelled. "Pay rent" is back in To do, place 1 of 2.');
    await expect(cardButtons(page, "To do")).toHaveText(["Pay rent", "Book flights"]);
    await expect(cardButtons(page, "In progress")).toHaveText(["Renew passport"]);
    expect(moves.count()).toBe(0);
    for (const column of ["To do", "In progress", "Done"]) await expect(detailsOf(page, column)).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("E2E-20: the click a browser sends after a Space key-up does not open the card", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const { TODO } = await columnIds(request, owner);
  await postTask(request, owner, TODO, "Pay rent", "", "medium", null);
  await postTask(request, owner, TODO, "Book flights", "", "medium", null);
  await postTask(request, owner, TODO, "Renew passport", "", "medium", null);
  const { context, page } = await newOwnerContext(browser, 1280);
  try {
    await openTasks(page, 1280);
    await cardButtons(page, "To do").filter({ hasText: "Renew passport" }).focus();
    await page.keyboard.press("Space");
    await expect(liveOf(page)).toHaveText('Picked up "Renew passport" from To do, place 3 of 3.');
    await settle(page);
    await page.keyboard.press("ArrowUp");
    await expect(liveOf(page)).toHaveText('"Renew passport" is over To do, place 2 of 3.');
    await page.evaluate(() => {
      document.addEventListener(
        "keyup",
        (e) => {
          if (e.code === "Space") (e.target as HTMLElement).click();
        },
        { once: true },
      );
    });
    await page.keyboard.press("Space");
    await expect(cardButtons(page, "To do")).toHaveText(["Pay rent", "Renew passport", "Book flights"]);
    await expect.poll(() => orderOf(request, owner), { message: "the server stored the move" }).toEqual(["Pay rent", "Renew passport", "Book flights"]);
    for (const column of ["To do", "In progress", "Done"]) await expect(detailsOf(page, column)).toHaveCount(0);
    await cardButtons(page, "To do").filter({ hasText: "Pay rent" }).click();
    await expect(detailsOf(page, "To do")).toHaveCount(1);
  } finally {
    await context.close();
  }
});

test("E2E-16: no public page or script carries the move, and the drag code stays in its own files", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const { TODO, PROG } = await columnIds(request, owner);
  const secretTask = await postTask(request, owner, TODO, "Secret Task Omega", "", "medium", null);
  await postTask(request, owner, PROG, "Other Task", "", "medium", null);
  const moved = await send(request, owner, "POST", MOVE, { id: secretTask.id, columnId: PROG, index: 0 });
  expect(moved.status).toBe(200);

  const forbidden = ["Secret Task Omega", "Other Task", "Move to", "Move task"];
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
  const publicBanned = [...forbidden, "DndDescribedBy", "DndLiveRegion", "dnd-kit"];
  for (const url of ["/", "/blog/"]) {
    const scripts = scriptsOf(pages[url].text);
    expect([url, scripts.length > 0]).toEqual([url, true]);
    for (const src of scripts) {
      const script = await send(request, null, "GET", src);
      expect([src, script.status]).toEqual([src, 200]);
      for (const secret of publicBanned) {
        expect([src, secret, script.text.includes(secret)]).toEqual([src, secret, false]);
      }
    }
  }

  const root = process.cwd();
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")) as { dependencies: Record<string, string> };
  expect(pkg.dependencies["@dnd-kit/core"]).toBe("^6.3.1");
  expect(pkg.dependencies["@dnd-kit/sortable"]).toBe("^10.0.0");
  expect(pkg.dependencies["@dnd-kit/utilities"]).toBe("^3.2.2");

  const chunkFiles = (dir: string): string[] => {
    if (!fs.existsSync(dir)) return [];
    const out: string[] = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) out.push(...chunkFiles(full));
      else if (entry.name.endsWith(".js")) out.push(full);
    }
    return out;
  };
  const chunks = chunkFiles(path.join(root, ".next", "static", "chunks"));
  expect(chunks.length).toBeGreaterThan(0);
  const withDnd = chunks.filter((file) => fs.readFileSync(file, "utf8").includes("DndDescribedBy"));
  expect(withDnd.length).toBeGreaterThan(0);

  const grep = (pattern: string, ...where: string[]): string[] => {
    const run = spawnSync("git", ["grep", "-l", pattern, "--", ...(where.length > 0 ? where : ["src"])], { cwd: root, encoding: "utf8" });
    return run.stdout.split("\n").filter((line) => line !== "").sort();
  };
  expect(grep("@dnd-kit")).toEqual(["src/app/components/admin/BoardDnd.tsx"]);
  expect(grep("./BoardDnd")).toEqual(["src/app/components/admin/BoardColumn.tsx", "src/app/components/admin/TaskBoard.tsx"]);
  expect(grep("@/lib/admin/taskMoveClient")).toEqual(["src/lib/admin/taskStores.ts"]);
  expect(grep("@/lib/server/taskMoveStore")).toEqual(["src/app/api/admin/tasks/move/route.ts"]);
  expect(grep("@/lib/server/taskStore")).toEqual(["src/app/api/admin/tasks/route.ts", "src/lib/server/assistantBoard.ts", "src/lib/server/assistantTaskSummary.ts", "src/lib/server/dailyReminderStore.ts"]);
  expect(
    grep(
      "taskMove\\|taskMoveStore\\|BoardDnd\\|tasks/move",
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

  const route = fs.readFileSync(path.join(root, "src/app/api/admin/tasks/move/route.ts"), "utf8");
  const exported = [...route.matchAll(/^export\s+(?:async\s+)?(?:function|const|let|var|class)\s+(\w+)/gm)].map((m) => m[1]).sort();
  expect(exported).toEqual(["POST", "dynamic"]);
  expect(route).toContain('export const dynamic = "force-dynamic"');
  const post = route.slice(route.indexOf("export async function POST"));
  expect(post.length).toBeGreaterThan(0);
  const refusalAt = post.indexOf("refusal()");
  expect(refusalAt).toBeGreaterThanOrEqual(0);
  // The owner check is in POST, and it runs before the body is read (directly or through a helper) and before the service.
  const afterPost = (needle: string): number => post.indexOf(needle);
  expect(refusalAt).toBeLessThan(afterPost("service."));
  const bodyReadAt = Math.min(...["request.json()", "readBody("].map(afterPost).filter((i) => i >= 0));
  expect(refusalAt).toBeLessThan(bodyReadAt);

  const files = [
    "src/lib/admin/taskMove.ts",
    "src/lib/server/taskMoveStore.ts",
    "src/lib/admin/taskMoveClient.ts",
    "src/app/components/admin/BoardDnd.tsx",
    "src/app/api/admin/tasks/move/route.ts",
    "src/lib/server/taskSql.ts",
    "src/app/components/admin/TaskBoard.tsx",
    ...MOVED_BOARD_FILES,
    "src/app/components/admin/TaskDetails.tsx",
    "src/app/components/admin/taskBoard.module.css",
  ];
  const bad = [/console\./, /process\.env/, /dark:/, /rgb\(/, /hsl\(/, /oklch\(/, /lab\(/, /lch\(/, /#[0-9a-fA-F]{3,8}\b/];
  for (const file of files) {
    const text = fs.readFileSync(path.join(root, file), "utf8");
    for (const pattern of bad) expect([file, String(pattern), pattern.test(text)]).toEqual([file, String(pattern), false]);
  }
  const noNames = [/TaskBoard/, /TaskForm/, /TaskDetails/];
  for (const file of files.slice(0, 5)) {
    const text = fs.readFileSync(path.join(root, file), "utf8");
    for (const pattern of noNames) expect([file, String(pattern), pattern.test(text)]).toEqual([file, String(pattern), false]);
  }
});

test("E2E-17: the standing docs name the move route and the drag files", () => {
  const root = process.cwd();
  const claude = fs.readFileSync(path.join(root, "CLAUDE.md"), "utf8");
  const reference = fs.readFileSync(path.join(root, "Reference.md"), "utf8");
  const lines = claude.split("\n");
  expect(
    lines.filter((l) => l.includes("`/api/admin/tasks/move/`") && l.includes("src/app/api/admin/tasks/move/route.ts") && l.includes("POST")).length,
  ).toBeGreaterThanOrEqual(1);
  const taskRows = lines.filter((l) => l.includes("`/api/admin/tasks/`") && l.includes("src/app/api/admin/tasks/route.ts"));
  expect(taskRows.length).toBe(1);
  expect(taskRows[0]).toContain("DELETE?id=");
  expect(claude).toContain("position");
  expect(claude).toContain("the `tasks` table");
  for (const word of ["BoardDnd", "taskMoveStore", "taskMoveClient", "TaskForm", "TaskDetails", "taskStore"]) {
    expect([word, reference.includes(word)]).toEqual([word, true]);
  }
});
