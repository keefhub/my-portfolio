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
const CHECK = "/api/admin/tasks/checklist/";
const NOTES = "/api/admin/tasks/notes/";
const TAGS = "/api/admin/tasks/tags/";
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

type Task = { id: string; columnId: string; title: string; description: string; priority: string; dueDate: string | null; points: number | null };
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
  options: { light?: boolean; timezoneId?: string } = {},
): Promise<{ context: BrowserContext; page: Page }> {
  const base = baseUrlOf();
  const context = await browser.newContext({
    baseURL: base,
    viewport: { width, height: 800 },
    colorScheme: options.light ? "light" : undefined,
    timezoneId: options.timezoneId,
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

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const TODO_COLUMN = "To do";
const openCard = (page: Page, title: string, column: string = TODO_COLUMN): Promise<void> =>
  cardButtons(page, column).filter({ hasText: title }).click();
const rightEdge = (locator: Locator): Promise<number> =>
  locator.first().evaluate((el) => el.getBoundingClientRect().right);

// New fixtures of this feature.
const MOVE = "/api/admin/tasks/move/";
const STUDY = "/api/admin/study-notes/";
async function postPoints(
  request: APIRequestContext,
  owner: string,
  columnId: string,
  title: string,
  points: number | null,
): Promise<Task> {
  const reply = await send(request, owner, "POST", API, {
    columnId,
    title,
    description: "",
    priority: "medium",
    dueDate: null,
    points,
  });
  expect(reply.status).toBe(200);
  return taskOf(reply);
}

// Referenced so the fixtures stay available to the later steps' tests without lint noise.
void [
  GONE, otherCookie, columnIds, postTask, tasksOf, dbBreak, dbFix, dbMark, dbUnmark, newOwnerContext, openTasks, reopen,
  toTheme, pageWidth, contrastOf, listOf, tasksIn, cardsIn, cardButtons, detailsOf, confirmOf, statusOf, adminMenu,
  mainBar, sheetOf, btn, CHECK, COLUMNS, TAGS, API, PANEL, ownerCookie, send, dbReset, UUID, openCard, rightEdge, NOTES,
  MOVE, STUDY, postPoints, readDbFile, writeDbFile,
];

const SEVEN_KEYS = ["columnId", "description", "dueDate", "id", "points", "priority", "title"];

test("E2E-01: the server checks the estimate, an absent key leaves it and null clears it", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  const body = (title: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
    columnId: ids.TODO,
    title,
    description: "",
    priority: "medium",
    dueDate: null,
    ...extra,
  });

  const ra = await send(request, owner, "POST", API, body("Write the Ask chapter", { points: 5 }));
  expect(ra.status).toBe(200);
  const A = taskOf(ra);
  expect(Object.keys(A).sort()).toEqual(SEVEN_KEYS);
  expect(A.points).toBe(5);
  expect(A.id).toMatch(UUID);

  const rb = await send(request, owner, "POST", API, body("No estimate"));
  expect(rb.status).toBe(200);
  expect(taskOf(rb).points).toBeNull();

  const rc = await send(request, owner, "POST", API, body("Zero", { points: 0 }));
  const rd = await send(request, owner, "POST", API, body("Max", { points: 999 }));
  const re = await send(request, owner, "POST", API, body("Null", { points: null }));
  expect([rc.status, rd.status, re.status]).toEqual([200, 200, 200]);
  expect(taskOf(rc).points).toBe(0);
  expect(taskOf(rd).points).toBe(999);
  expect(taskOf(re).points).toBeNull();

  const listed = async (): Promise<void> => {
    const g = await send(request, owner, "GET", API);
    expect(g.status).toBe(200);
    const tasks = tasksOf(g);
    expect(tasks.map((t) => t.title)).toEqual(["Write the Ask chapter", "No estimate", "Zero", "Max", "Null"]);
    expect(tasks.map((t) => t.points)).toEqual([5, null, 0, 999, null]);
  };

  const refusals: Array<[string, string, unknown, string?]> = [
    ["-1", "points-invalid", body("Valid", { points: -1 })],
    ["1000", "points-invalid", body("Valid", { points: 1000 })],
    ["2.5", "points-invalid", body("Valid", { points: 2.5 })],
    ["0.5", "points-invalid", body("Valid", { points: 0.5 })],
    [
      "1e400",
      "points-invalid",
      undefined,
      `{"columnId":"${ids.TODO}","title":"Valid","description":"","priority":"medium","dueDate":null,"points":1e400}`,
    ],
    ['"5"', "invalid", body("Valid", { points: "5" })],
    ["true", "invalid", body("Valid", { points: true })],
    ["[5]", "invalid", body("Valid", { points: [5] })],
    ["{}", "invalid", body("Valid", { points: {} })],
    ["extra key", "invalid", body("Valid", { points: 5, tag: "x" })],
    ["blank title", "title-required", body("   ", { points: 1000 })],
    ["bad date", "due-invalid", body("Valid", { dueDate: "2026-02-31", points: -1 })],
    ["no dueDate key", "invalid", (() => {
      const b = body("Valid", { points: 5 });
      delete b.dueDate;
      return b;
    })()],
  ];
  for (const [label, code, data, raw] of refusals) {
    const r = await send(request, owner, "POST", API, data, raw);
    expect([label, r.status, r.json]).toEqual([label, 400, { error: code }]);
    await listed();
  }

  const put = (id: string, data: unknown): Promise<Reply> => send(request, owner, "PUT", API + "?id=" + id, data);
  const change = (title: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
    title,
    description: "",
    priority: "medium",
    dueDate: null,
    ...extra,
  });

  const p1 = await put(A.id, change("Write the Ask chapter", { points: 8 }));
  expect(p1.status).toBe(200);
  expect(taskOf(p1).points).toBe(8);
  const p2 = await put(A.id, change("Write the Ask chapter v2"));
  expect(p2.status).toBe(200);
  expect(taskOf(p2).title).toBe("Write the Ask chapter v2");
  expect(taskOf(p2).points).toBe(8);
  const p3 = await put(A.id, change("Write the Ask chapter v2", { points: null }));
  expect(p3.status).toBe(200);
  expect(taskOf(p3).points).toBeNull();
  const p4 = await put(A.id, change("Write the Ask chapter v2", { points: 1000 }));
  expect([p4.status, p4.json]).toEqual([400, { error: "points-invalid" }]);
  const p5 = await put(A.id, change("Write the Ask chapter v2", { points: "5" }));
  expect([p5.status, p5.json]).toEqual([400, { error: "invalid" }]);

  const g1 = tasksOf(await send(request, owner, "GET", API));
  expect(g1[0].title).toBe("Write the Ask chapter v2");
  expect(g1[0].points).toBeNull();

  const gone = await put(GONE, change("Ghost", { points: 7 }));
  expect([gone.status, gone.json]).toEqual([404, { error: "not-found" }]);

  const p6 = await put(A.id, change("Write the Ask chapter v2", { points: 7 }));
  expect(p6.status).toBe(200);
  expect(tasksOf(await send(request, owner, "GET", API))[0].points).toBe(7);

  const p7 = await put(A.id, change("Write the Ask chapter v2", { points: 3, columnId: ids.TODO }));
  expect([p7.status, p7.json]).toEqual([400, { error: "invalid" }]);
  expect(tasksOf(await send(request, owner, "GET", API))[0].points).toBe(7);
});

test("E2E-02: a request without the owner changes nothing and storage marks reach only their own family", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  const A = await postPoints(request, owner, ids.TODO, "Write the Ask chapter", 5);
  const before = fs.readFileSync(DB_FILE, "utf8");

  const attempts = (cookie: string | null): Promise<Reply[]> =>
    Promise.all([]).then(async () => {
      const out: Reply[] = [];
      out.push(await send(request, cookie, "GET", API));
      out.push(
        await send(request, cookie, "POST", API, {
          columnId: ids.TODO,
          title: "Intruder",
          description: "",
          priority: "medium",
          dueDate: null,
          points: 5,
        }),
      );
      out.push(
        await send(request, cookie, "PUT", API + "?id=" + A.id, {
          title: "Hacked",
          description: "",
          priority: "low",
          dueDate: null,
          points: 9,
        }),
      );
      out.push(await send(request, cookie, "PUT", API + "?id=" + A.id, undefined, "not json"));
      out.push(await send(request, cookie, "DELETE", API + "?id=" + A.id));
      out.push(await send(request, cookie, "POST", MOVE, { id: A.id, columnId: ids.PROG, index: null }));
      return out;
    });

  const anon = await attempts(null);
  const other = await attempts(await otherCookie());
  for (const r of anon) {
    expect([r.status, r.json]).toEqual([401, { error: "not-signed-in" }]);
  }
  for (const r of other) {
    expect([r.status, r.json]).toEqual([403, { error: "not-allowed" }]);
  }
  for (const r of [...anon, ...other]) {
    expect(r.headers["cache-control"]).toContain("no-store");
    expect(r.text).not.toContain("Write the Ask chapter");
    expect(r.text).not.toContain("points");
  }
  expect(fs.readFileSync(DB_FILE, "utf8")).toBe(before);

  dbMark();
  const put = await send(request, owner, "PUT", API + "?id=" + A.id, {
    title: "Write the Ask chapter",
    description: "",
    priority: "medium",
    dueDate: null,
    points: 8,
  });
  expect([put.status, put.json]).toEqual([503, { error: "unavailable" }]);
  expect(put.text).toBe('{"error":"unavailable"}');
  expect((await send(request, owner, "GET", COLUMNS)).status).toBe(503);
  const check = await send(request, owner, "GET", CHECK);
  expect([check.status, check.json]).toEqual([200, { items: [] }]);
  const notes = await send(request, owner, "GET", NOTES);
  expect([notes.status, notes.json]).toEqual([200, { notes: [] }]);
  expect((await send(request, owner, "GET", TAGS)).status).toBe(200);
  const study = await send(request, owner, "GET", STUDY);
  expect([study.status, study.json]).toEqual([200, { notes: [] }]);
  dbUnmark();

  const last = await send(request, owner, "GET", API);
  expect(last.status).toBe(200);
  const listed = tasksOf(last).filter((t) => t.id === A.id);
  expect(listed).toHaveLength(1);
  expect(listed[0].points).toBe(5);
});

test("E2E-03: a row from before the column reads as no estimate and a move keeps every estimate", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  const A = await postPoints(request, owner, ids.TODO, "Write the Ask chapter", 5);
  await postPoints(request, owner, ids.TODO, "Water the pothos", 3);
  await postTask(request, owner, ids.TODO, "Plan the trip", "", "medium", null);

  const OLD = "11111111-1111-4111-8111-111111111111";
  const content = readDbFile();
  (content.tasks as unknown[]).push({
    id: OLD,
    columnId: ids.TODO,
    title: "Old row",
    description: "",
    priority: "medium",
    dueDate: null,
  });
  writeDbFile(content);

  const byTitle = (tasks: Task[]): Record<string, number | null> =>
    Object.fromEntries(tasks.map((t) => [t.title, t.points]));

  const g1 = await send(request, owner, "GET", API);
  expect(g1.status).toBe(200);
  const l1 = tasksOf(g1);
  expect(l1).toHaveLength(4);
  const old1 = l1.find((t) => t.id === OLD)!;
  expect(old1.points).toBeNull();
  expect(Object.keys(old1).sort()).toEqual(SEVEN_KEYS);

  const mv = await send(request, owner, "POST", MOVE, { id: OLD, columnId: ids.PROG, index: null });
  expect(mv.status).toBe(200);
  const moved = tasksOf(mv);
  expect(moved).toHaveLength(4);
  for (const t of moved) expect(Object.keys(t).sort()).toEqual(SEVEN_KEYS);
  expect(byTitle(moved)).toEqual({ "Write the Ask chapter": 5, "Water the pothos": 3, "Plan the trip": null, "Old row": null });
  expect(moved.find((t) => t.id === OLD)!.columnId).toBe(ids.PROG);

  const base = { description: "", priority: "medium", dueDate: null };
  const e1 = await send(request, owner, "PUT", API + "?id=" + OLD, { title: "Old row edited", ...base });
  expect(e1.status).toBe(200);
  expect(taskOf(e1).points).toBeNull();
  expect(taskOf(e1).title).toBe("Old row edited");
  const e2 = await send(request, owner, "PUT", API + "?id=" + OLD, { title: "Old row edited", ...base, points: 4 });
  expect(e2.status).toBe(200);
  expect(taskOf(e2).points).toBe(4);

  const mv2 = await send(request, owner, "POST", MOVE, { id: A.id, columnId: ids.DONE, index: null });
  expect(mv2.status).toBe(200);
  const g2 = await send(request, owner, "GET", API);
  const expected = { "Write the Ask chapter": 5, "Water the pothos": 3, "Plan the trip": null, "Old row edited": 4 };
  expect(byTitle(tasksOf(mv2))).toEqual(expected);
  expect(byTitle(tasksOf(g2))).toEqual(expected);
  expect(tasksOf(g2).find((t) => t.id === A.id)!.columnId).toBe(ids.DONE);
});
