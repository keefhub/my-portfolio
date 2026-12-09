import { spawnSync } from "node:child_process";
import path from "node:path";
import fs from "node:fs";
import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";
import { closeOpenTask } from "./taskModal";

const MOVED_BOARD_FILES = ["useTaskBoard.ts", "useBoardSprints.ts", "useTaskDetailData.ts", "useBoardFocus.ts", "useLockedAction.ts", "BoardColumn.tsx", "TaskPanel.tsx", "BoardConfirms.tsx", "NameForm.tsx", "boardTypes.ts", "bindNode.ts"].map((f) => "src/app/components/admin/" + f);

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
const openCard = async (page: Page, title: string, column: string = TODO_COLUMN): Promise<void> => {
  await closeOpenTask(page);
  await cardButtons(page, column).filter({ hasText: title }).click();
};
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

const EIGHT_KEYS = ["columnId", "description", "dueDate", "finishedOn", "id", "points", "priority", "title"];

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
  expect(Object.keys(A).sort()).toEqual(EIGHT_KEYS);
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
  expect(Object.keys(old1).sort()).toEqual(EIGHT_KEYS);

  const mv = await send(request, owner, "POST", MOVE, { id: OLD, columnId: ids.PROG, index: null });
  expect(mv.status).toBe(200);
  const moved = tasksOf(mv);
  expect(moved).toHaveLength(4);
  for (const t of moved) expect(Object.keys(t).sort()).toEqual(EIGHT_KEYS);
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

// Step 2 fixtures: the browser screens.
const formOf = (page: Page, label: string): Locator => screenOf(page).getByRole("form", { name: label });
const pointsField = (form: Locator): Locator => form.getByLabel("Points", { exact: true });
const pointsError = (form: Locator): Locator => form.getByRole("alert").filter({ hasText: "Points must be" });
const pointsTotal = (page: Page, column: string): Locator =>
  itemOf(page, column).getByRole("group", { name: "Points in " + column, exact: true });
const pointsOn = (card: Locator): Locator => card.getByText(/^\d+ points?$/);
const pointsInDetails = (page: Page, column: string): Locator => detailsOf(page, column).getByText(/^Points: /);
const moveGroupOf = (page: Page, column: string): Locator =>
  detailsOf(page, column).getByRole("group", { name: "Move task", exact: true });
const columnGroupOf = (page: Page, column: string): Locator =>
  detailsOf(page, column).getByRole("group", { name: "Move to column", exact: true });
const POINTS_MESSAGE = "Points must be a whole number from 0 to 999";

async function openChangeForm(page: Page, column: string, title: string): Promise<Locator> {
  await openCard(page, title, column);
  await btn(detailsOf(page, column), "Edit task").click();
  await expect(formOf(page, "Change task")).toBeVisible();
  return formOf(page, "Change task");
}
async function editForm(page: Page, column: string): Promise<Locator> {
  await btn(detailsOf(page, column), "Edit task").click();
  await expect(formOf(page, "Change task")).toBeVisible();
  return formOf(page, "Change task");
}
async function openAddForm(page: Page, column: string): Promise<Locator> {
  await closeOpenTask(page);
  await btn(itemOf(page, column), "Add task").click();
  await expect(formOf(page, "New task")).toBeVisible();
  return formOf(page, "New task");
}
async function apiTasks(request: APIRequestContext, owner: string): Promise<Task[]> {
  const reply = await send(request, owner, "GET", API);
  expect(reply.status).toBe(200);
  return tasksOf(reply);
}
const pointsOfTitle = (tasks: Task[], title: string): number | null | undefined =>
  tasks.find((t) => t.title === title)?.points;

test("E2E-04: the Points field saves an estimate and the card and details show it", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  await postTask(request, owner, ids.TODO, "Water the pothos", "", "medium", null);
  await postTask(request, owner, ids.TODO, "Write the Ask chapter", "", "medium", null);
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  await openTasks(page, 1280);
  const x0 = (await cardsIn(page, "To do").nth(0).textContent()) ?? "";
  const card1 = (): Locator => cardsIn(page, "To do").nth(1);

  let form = await openChangeForm(page, "To do", "Write the Ask chapter");
  await expect(pointsField(form)).toHaveValue("");
  await pointsField(form).fill("5");
  await btn(form, "Save").click();
  await expect(statusOf(page, "Task saved")).toHaveCount(1);
  await expect(pointsOn(card1())).toHaveText("5 points");
  await expect(pointsInDetails(page, "To do")).toHaveText("Points: 5");
  expect(pointsOfTitle(await apiTasks(request, owner), "Write the Ask chapter")).toBe(5);

  await reopen(page);
  await expect(pointsOn(card1())).toHaveText("5 points");
  form = await openChangeForm(page, "To do", "Write the Ask chapter");
  await expect(pointsField(form)).toHaveValue("5");

  await pointsField(form).fill("  7  ");
  await btn(form, "Save").click();
  await expect(pointsOn(card1())).toHaveText("7 points");
  form = await editForm(page, "To do");
  await pointsField(form).fill("007");
  await btn(form, "Save").click();
  await expect(pointsOn(card1())).toHaveText("7 points");

  form = await editForm(page, "To do");
  await pointsField(form).fill("1");
  await btn(form, "Save").click();
  await expect(pointsOn(card1())).toHaveText("1 point");
  form = await editForm(page, "To do");
  await pointsField(form).fill("0");
  await btn(form, "Save").click();
  await expect(pointsOn(card1())).toHaveText("0 points");
  expect(pointsOfTitle(await apiTasks(request, owner), "Write the Ask chapter")).toBe(0);
  form = await editForm(page, "To do");
  await pointsField(form).fill("999");
  await btn(form, "Save").click();
  await expect(pointsOn(card1())).toHaveText("999 points");

  await expect(cardsIn(page, "To do").nth(0)).toHaveText(x0);
  await expect(pointsOn(cardsIn(page, "To do").nth(0))).toHaveCount(0);
  await openCard(page, "Water the pothos");
  await expect(pointsInDetails(page, "To do")).toHaveText("Points: not set");

  form = await openAddForm(page, "To do");
  await form.getByLabel("Title", { exact: true }).fill("New one");
  await pointsField(form).fill("3");
  await btn(form, "Save").click();
  await expect(pointsOn(cardsIn(page, "To do").nth(2))).toHaveText("3 points");
  expect(pointsOfTitle(await apiTasks(request, owner), "New one")).toBe(3);
  await context.close();
});

test("E2E-05: the column total follows the saved estimates and counts a zero as zero", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  await postPoints(request, owner, ids.TODO, "Book flights", 3);
  await postPoints(request, owner, ids.TODO, "Renew passport", 5);
  await postTask(request, owner, ids.DONE, "Archive receipts", "", "medium", null);
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  await openTasks(page, 1280);

  await expect(pointsTotal(page, "To do")).toHaveText("8 points");
  await expect(pointsTotal(page, "In progress")).toHaveText("0 points");
  await expect(pointsTotal(page, "Done")).toHaveText("0 points");

  let form = await openChangeForm(page, "To do", "Renew passport");
  await pointsField(form).fill("");
  await btn(form, "Save").click();
  await expect(pointsTotal(page, "To do")).toHaveText("3 points");
  await expect(pointsOn(cardsIn(page, "To do").nth(1))).toHaveCount(0);
  await expect(pointsInDetails(page, "To do")).toHaveText("Points: not set");
  expect(pointsOfTitle(await apiTasks(request, owner), "Renew passport")).toBeNull();
  await reopen(page);
  await expect(pointsTotal(page, "To do")).toHaveText("3 points");
  await expect(pointsOn(cardsIn(page, "To do").nth(1))).toHaveCount(0);

  form = await openChangeForm(page, "To do", "Book flights");
  await pointsField(form).fill("1");
  await btn(form, "Save").click();
  await expect(pointsOn(cardsIn(page, "To do").nth(0))).toHaveText("1 point");
  await expect(pointsTotal(page, "To do")).toHaveText("1 point");

  form = await openChangeForm(page, "To do", "Renew passport");
  await pointsField(form).fill("0");
  await btn(form, "Save").click();
  await expect(pointsOn(cardsIn(page, "To do").nth(1))).toHaveText("0 points");
  await expect(pointsTotal(page, "To do")).toHaveText("1 point");

  form = await openChangeForm(page, "To do", "Book flights");
  await pointsField(form).fill("9");
  await expect(pointsTotal(page, "To do")).toHaveText("1 point");
  await btn(formOf(page, "Change task"), "Cancel").click();
  await expect(pointsTotal(page, "To do")).toHaveText("1 point");
  await reopen(page);
  await expect(pointsTotal(page, "To do")).toHaveText("1 point");
  await context.close();
});

test("E2E-06: a refused estimate shows one message, keeps the typed value and sends nothing", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  await postPoints(request, owner, ids.TODO, "Write the Ask chapter", 5);
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  await openTasks(page, 1280);
  const counts = { put: 0, post: 0 };
  await page.route(/\/api\/admin\/tasks\/(\?id=.*)?$/, async (route) => {
    const method = route.request().method();
    if (method === "PUT") counts.put += 1;
    if (method === "POST") counts.post += 1;
    await route.continue();
  });

  const form = await openChangeForm(page, "To do", "Write the Ask chapter");
  for (const value of ["-1", "2.5", "abc", "1000", "1e2", "5 5"]) {
    await pointsField(form).fill(value);
    await btn(form, "Save").click();
    await expect(pointsError(form)).toHaveCount(1);
    await expect(pointsError(form)).toHaveText(POINTS_MESSAGE);
    await expect(form.getByRole("alert")).toHaveCount(1);
    await expect(pointsField(form)).toHaveValue(value);
    await expect(formOf(page, "Change task")).toHaveCount(1);
    await expect(pointsOn(cardsIn(page, "To do").nth(0))).toHaveText("5 points");
    await expect(pointsTotal(page, "To do")).toHaveText("5 points");
    expect(counts).toEqual({ put: 0, post: 0 });
  }

  await pointsField(form).fill("abc");
  await form.getByLabel("Title", { exact: true }).fill("");
  await btn(form, "Save").click();
  await expect(form.getByRole("alert")).toHaveText(["A task needs a title.", POINTS_MESSAGE]);
  expect(counts).toEqual({ put: 0, post: 0 });

  await btn(form, "Cancel").click();
  await reopen(page);
  await expect(pointsOn(cardsIn(page, "To do").nth(0))).toHaveText("5 points");
  expect(pointsOfTitle(await apiTasks(request, owner), "Write the Ask chapter")).toBe(5);

  const add = await openAddForm(page, "To do");
  await add.getByLabel("Title", { exact: true }).fill("New one");
  await pointsField(add).fill("-1");
  await btn(add, "Save").click();
  await expect(pointsError(add)).toHaveCount(1);
  await expect(pointsError(add)).toHaveText(POINTS_MESSAGE);
  await expect(pointsField(add)).toHaveValue("-1");
  expect(counts).toEqual({ put: 0, post: 0 });
  await context.close();
});

test("E2E-07: a failed save keeps what was typed and stores nothing", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  await postPoints(request, owner, ids.TODO, "Write the Ask chapter", 5);
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  await openTasks(page, 1280);
  const card = (): Locator => cardsIn(page, "To do").nth(0);

  let form = await openChangeForm(page, "To do", "Write the Ask chapter");
  await pointsField(form).fill("8");
  dbMark();
  await btn(form, "Save").click();
  await expect(form.getByRole("alert")).toHaveText("The task could not be saved. Try again.");
  await expect(formOf(page, "Change task")).toHaveCount(1);
  await expect(pointsField(form)).toHaveValue("8");
  await expect(pointsOn(card())).toHaveText("5 points");
  await expect(pointsTotal(page, "To do")).toHaveText("5 points");

  dbUnmark();
  expect(pointsOfTitle(await apiTasks(request, owner), "Write the Ask chapter")).toBe(5);
  await reopen(page);
  await expect(pointsOn(card())).toHaveText("5 points");
  await expect(pointsTotal(page, "To do")).toHaveText("5 points");

  form = await openChangeForm(page, "To do", "Write the Ask chapter");
  await pointsField(form).fill("8");
  await btn(form, "Save").click();
  await expect(statusOf(page, "Task saved")).toHaveCount(1);
  await expect(pointsOn(card())).toHaveText("8 points");
  await expect(pointsTotal(page, "To do")).toHaveText("8 points");
  expect(pointsOfTitle(await apiTasks(request, owner), "Write the Ask chapter")).toBe(8);
  await context.close();
});

test("E2E-08: a double click sends one request and the last save wins across tabs", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  await postPoints(request, owner, ids.TODO, "Write the Ask chapter", 5);
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  await openTasks(page, 1280);
  let puts = 0;
  await page.route(/\/api\/admin\/tasks\/\?id=/, async (route) => {
    if (route.request().method() === "PUT") puts += 1;
    await route.continue();
  });

  let form = await openChangeForm(page, "To do", "Write the Ask chapter");
  await pointsField(form).fill("8");
  await btn(form, "Save").click({ clickCount: 2 });
  await expect(statusOf(page, "Task saved")).toBeVisible();
  expect(puts).toBe(1);
  await expect(pointsOn(cardsIn(page, "To do").nth(0))).toHaveText("8 points");
  const first = await apiTasks(request, owner);
  expect(first).toHaveLength(1);
  expect(first[0].points).toBe(8);

  const page2 = await context.newPage();
  await openTasks(page2, 1280);
  const form2 = await openChangeForm(page2, "To do", "Write the Ask chapter");
  await pointsField(form2).fill("4");

  form = await editForm(page, "To do");
  await pointsField(form).fill("9");
  await btn(form, "Save").click();
  await expect(statusOf(page, "Task saved")).toBeVisible();

  await btn(form2, "Save").click();
  await expect(statusOf(page2, "Task saved")).toBeVisible();
  const last = await apiTasks(request, owner);
  expect(last).toHaveLength(1);
  expect(last[0].title).toBe("Write the Ask chapter");
  expect(last[0].points).toBe(4);
  await reopen(page);
  await expect(pointsOn(cardsIn(page, "To do").nth(0))).toHaveText("4 points");
  await context.close();
});

test("E2E-09: a move and a delete update both column totals", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  await postPoints(request, owner, ids.TODO, "Book flights", 3);
  await postPoints(request, owner, ids.TODO, "Renew passport", 5);
  await postPoints(request, owner, ids.PROG, "Plan the trip", 8);
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  await openTasks(page, 1280);

  await openCard(page, "Renew passport");
  await btn(moveGroupOf(page, "To do"), "Move to").click();
  await btn(columnGroupOf(page, "To do"), "In progress").click();
  await expect(pointsTotal(page, "To do")).toHaveText("3 points");
  await expect(pointsTotal(page, "In progress")).toHaveText("13 points");
  await expect(pointsOn(cardsIn(page, "In progress"))).toHaveText(["8 points", "5 points"]);
  await reopen(page);
  await expect(pointsTotal(page, "To do")).toHaveText("3 points");
  await expect(pointsTotal(page, "In progress")).toHaveText("13 points");

  await openCard(page, "Plan the trip", "In progress");
  await btn(detailsOf(page, "In progress"), "Delete").click();
  await btn(confirmOf(page, "In progress"), "Confirm delete").click();
  await expect(statusOf(page, "Task deleted")).toHaveCount(1);
  await expect(pointsTotal(page, "To do")).toHaveText("3 points");
  await expect(pointsTotal(page, "In progress")).toHaveText("5 points");
  await reopen(page);
  await expect(pointsTotal(page, "To do")).toHaveText("3 points");
  await expect(pointsTotal(page, "In progress")).toHaveText("5 points");
  await context.close();
});

test("E2E-10: the estimate screens fit 375 px and read well in both themes", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  await postPoints(request, owner, ids.TODO, "Book flights", 3);
  await postPoints(request, owner, ids.TODO, "Renew passport", 5);
  await postPoints(request, owner, ids.PROG, "Plan the trip", 13);
  const { context, page } = await newOwnerContext(browser, 375);
  await openTasks(page, 375);

  for (const theme of ["light", "dark"] as const) {
    await toTheme(page, theme);
    await expect(pointsTotal(page, "To do")).toHaveCount(1);
    await expect(pointsTotal(page, "In progress")).toHaveCount(1);
    expect(await pageWidth(page)).toBeLessThanOrEqual(375);
    const todoTotal = pointsTotal(page, "To do").locator("p");
    const progTotal = pointsTotal(page, "In progress").locator("p");
    await expect(todoTotal).toHaveText("8 points");
    await expect(progTotal).toHaveText("13 points");
    for (const total of [todoTotal, progTotal]) {
      expect(await rightEdge(total)).toBeLessThanOrEqual(375);
      expect(await contrastOf(total)).toBeGreaterThanOrEqual(4.5);
    }
    const cardLine = pointsOn(cardsIn(page, "To do").nth(1));
    await expect(cardLine).toHaveText("5 points");
    expect(await rightEdge(cardLine)).toBeLessThanOrEqual(375);
    expect(await contrastOf(cardLine)).toBeGreaterThanOrEqual(4.5);

    await openCard(page, "Renew passport");
    const line = pointsInDetails(page, "To do");
    await expect(line).toHaveText("Points: 5");
    expect(await rightEdge(line)).toBeLessThanOrEqual(375);
    expect(await contrastOf(line)).toBeGreaterThanOrEqual(4.5);

    const form = await editForm(page, "To do");
    expect(await pageWidth(page)).toBeLessThanOrEqual(375);
    expect(await rightEdge(pointsField(form))).toBeLessThanOrEqual(375);
    const label = form.locator("label").filter({ hasText: /^Points/ });
    expect(await rightEdge(label)).toBeLessThanOrEqual(375);
    expect(await contrastOf(label)).toBeGreaterThanOrEqual(4.5);

    await pointsField(form).fill("abc");
    await btn(form, "Save").click();
    await expect(pointsError(form)).toHaveText(POINTS_MESSAGE);
    expect(await rightEdge(pointsError(form))).toBeLessThanOrEqual(375);
    expect(await contrastOf(pointsError(form))).toBeGreaterThanOrEqual(4.5);
    expect(await pageWidth(page)).toBeLessThanOrEqual(375);

    await btn(form, "Cancel").click();
    await closeOpenTask(page);
    await expect(detailsOf(page, "To do")).toHaveCount(0);
  }
  await context.close();
});

test("E2E-11: the Points field follows Priority in the tab order and Enter saves", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  await postTask(request, owner, ids.TODO, "Write the Ask chapter", "", "medium", null);
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  await openTasks(page, 1280);
  const form = await openChangeForm(page, "To do", "Write the Ask chapter");

  await form.getByLabel("Priority", { exact: true }).focus();
  await page.keyboard.press("Tab");
  await expect(pointsField(form)).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(form.getByLabel("Priority", { exact: true })).toBeFocused();

  await pointsField(form).focus();
  await page.keyboard.type("12");
  await page.keyboard.press("Enter");
  await expect(statusOf(page, "Task saved")).toBeVisible();
  await expect(pointsOn(cardsIn(page, "To do").nth(0))).toHaveText("12 points");
  expect(pointsOfTitle(await apiTasks(request, owner), "Write the Ask chapter")).toBe(12);
  await context.close();
});

const REPO = process.cwd();
function gitFiles(args: string[]): string[] {
  const res = spawnSync("git", ["grep", "-lF", ...args], { cwd: REPO, encoding: "utf8" });
  return res.stdout.split("\n").filter((line) => line !== "").sort();
}
const readSource = (file: string): string => fs.readFileSync(path.join(REPO, file), "utf8");
const collapse = (text: string): string => text.replace(/\s+/g, " ").toLowerCase();

test("E2E-12: the migration holds the one runtime statement and nothing else", () => {
  const dir = path.join(REPO, "supabase/migrations");
  const files = fs.readdirSync(dir).filter((name) => /^\d{14}_task_points\.sql$/.test(name));
  expect(files).toHaveLength(1);
  expect(files[0] > "20261208060000_task_time.sql").toBe(true);

  const code = fs
    .readFileSync(path.join(dir, files[0]), "utf8")
    .split("\n")
    .filter((line) => !line.startsWith("--"))
    .join("\n");
  const statements = collapse(code)
    .split(";")
    .map((s) => s.trim())
    .filter((s) => s !== "");
  const STATEMENT =
    "alter table tasks add column if not exists points integer check (points is null or (points >= 0 and points <= 999))";
  expect(statements).toEqual([STATEMENT]);

  const sql = collapse(readSource("src/lib/server/taskSql.ts"));
  const at = sql.indexOf(STATEMENT);
  expect(at).toBeGreaterThanOrEqual(0);
  const positionAt = sql.indexOf("alter table tasks add column if not exists position bigint");
  expect(positionAt).toBeGreaterThanOrEqual(0);
  expect(at).toBeGreaterThan(positionAt);

  const lowered = collapse(code);
  for (const bad of ["drop ", "delete ", "truncate", "insert ", "update ", "create "]) {
    expect(lowered.includes(bad), `the migration holds ${bad}`).toBe(false);
  }
  expect(sql).toContain("points = case when $6::boolean then $7::integer else points end");
  expect(sql).toContain("$7::integer) returning");
  expect(sql).toContain(", points from tasks order by coalesce(position, seq), seq");
});

test("E2E-13: an estimate is on no public page and its code stays in the admin layers", async ({ request }) => {
  test.setTimeout(120000);
  dbReset();
  const owner = await ownerCookie();
  const before = await send(request, owner, "GET", "/api/admin/publish/status/");
  const { TODO } = await columnIds(request, owner);
  await postPoints(request, owner, TODO, "Secret Task Omega", 421);
  const after = await send(request, owner, "GET", "/api/admin/publish/status/");
  expect(after.text).toBe(before.text);

  const forbidden = ["Secret Task Omega", "Points must be a whole number", "Points in To do"];
  const pages: Record<string, Reply> = {};
  for (const url of ["/", "/blog/", "/rss.xml", "/sitemap.xml", "/robots.txt"]) pages[url] = await send(request, null, "GET", url);
  const scripts = new Set<string>();
  for (const url of ["/", "/blog/"]) {
    for (const m of pages[url].text.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)) scripts.add(m[1]);
  }
  const bodies: Array<[string, string]> = Object.entries(pages).map(([u, r]) => [u, r.text]);
  for (const src of scripts) {
    const r = await send(request, null, "GET", src);
    bodies.push([src, r.text]);
  }
  for (const [name, text] of bodies) for (const word of forbidden) expect(text.includes(word), `${name} holds ${word}`).toBe(false);

  const rulesImporters = gitFiles(['@/lib/admin/tasks"', "--", "src"]);
  expect(rulesImporters.length).toBeGreaterThan(0);
  for (const f of rulesImporters) {
    expect(["src/lib/admin/", "src/lib/server/", "src/app/components/admin/"].some((p) => f.startsWith(p)), f).toBe(true);
  }
  expect(gitFiles(['@/lib/server/taskStore"', "--", "src"])).toEqual(["src/app/api/admin/tasks/route.ts", "src/lib/server/dailyReminderStore.ts"]);
  expect(
    gitFiles([
      "-e", "pointsFromText", "-e", "columnPoints", "-e", "pointsText", "-e", "readStoredPoints", "-e", "isPointsValue",
      "-e", "POINTS_LIMIT", "-e", "points-invalid", "-e", "task_points", "--",
      "src/app/page.tsx", "src/app/blog", "src/app/rss.xml", "src/app/sitemap.ts", "src/app/robots.ts",
      "src/lib/server/keptRead.ts", "src/app/api/admin/publish", "src/lib/server/embedding.ts",
      "src/lib/server/answer.ts", "src/lib/server/noteDatabase.ts", "src/lib/server/noteParts.ts",
    ]),
  ).toEqual([]);

  const read = [
    "src/lib/admin/tasks.ts", "src/lib/server/taskSql.ts", "src/lib/server/taskStore.ts", "src/lib/server/taskMoveStore.ts",
    "src/lib/admin/tasksClient.ts", "src/lib/admin/taskMoveClient.ts", "src/app/components/admin/TaskForm.tsx",
    "src/app/components/admin/TaskBoard.tsx", ...MOVED_BOARD_FILES, "src/app/components/admin/TaskDetails.tsx",
    "src/app/components/admin/BoardDnd.tsx", "src/app/components/admin/taskBoard.module.css",
  ];
  for (const f of read) {
    const text = readSource(f);
    for (const bad of ["console.", "process.env", "dark:", "rgb(", "hsl(", "oklch(", "lab(", "lch("]) {
      expect(text.includes(bad), `${f} holds ${bad}`).toBe(false);
    }
    expect(/#[0-9a-fA-F]{3,8}\b/.test(text), `${f} holds a hex colour`).toBe(false);
  }

  // database.ts: only the text of the task runners' own functions is read, never the whole file.
  const dbLines = readSource("src/lib/server/taskRunners.ts").split("\n");
  for (const name of ["runTasks", "runTaskNotes", "runTaskTime"]) {
    const start = dbLines.findIndex((l) => l.startsWith("export const " + name));
    expect(start, name).toBeGreaterThanOrEqual(0);
    let end = dbLines.length;
    for (let i = start + 1; i < dbLines.length; i++) {
      if (dbLines[i].startsWith("export")) {
        end = i;
        break;
      }
    }
    expect(dbLines.slice(start, end).join("\n").includes("points"), `${name} holds points`).toBe(false);
  }
  expect(readSource("src/app/api/admin/tasks/route.ts").includes("points")).toBe(false);
});

test("E2E-14: CLAUDE.md and Reference.md name the points estimate", () => {
  const claude = readSource("CLAUDE.md");
  const both = claude
    .split("\n")
    .filter((l) => l.includes("`/api/admin/tasks/`") && l.includes("src/app/api/admin/tasks/route.ts"));
  expect(both).toHaveLength(1);
  expect(both[0]).toContain("DELETE?id=");
  expect(both[0]).toContain("points");
  expect(both[0]).not.toContain("no delete");
  expect(claude).toContain("the `points` column of the `tasks` table");
  expect(claude).toContain("task_points");

  const reference = readSource("Reference.md");
  const lines = reference.split("\n");
  const pointsLine = lines.find((l) => l.startsWith("Task points: "));
  expect(pointsLine, "a line starting Task points: ").toBeDefined();
  for (const word of ["points", "tasksClient", "taskStore"]) expect(pointsLine).toContain(word);
  for (const word of [
    "a task is deleted after a confirmation", "TaskNotes", "TaskChecklist", "TaskTime", "TaskForm", "TaskDetails",
    "taskStore", "TagManager", "BoardDnd",
  ]) {
    expect(reference, word).toContain(word);
  }
  const formLine = lines.find((l) => l.includes("TaskForm") && !l.startsWith("Task "));
  expect(formLine, "the TaskForm line").toBeDefined();
  expect(formLine).toContain("Points");
});
