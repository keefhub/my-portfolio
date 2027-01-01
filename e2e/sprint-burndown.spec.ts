import fs from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";
import { RECHARTS_LOCK_KEYS } from "./support/dependencySet";
import { closeOpenTask } from "./taskModal";
import { toTheme } from "./support/theme";

const MOVED_BOARD_FILES = ["useTaskBoard.ts", "useBoardSprints.ts", "useTaskDetailData.ts", "useBoardFocus.ts", "useLockedAction.ts", "BoardColumn.tsx", "TaskPanel.tsx", "BoardConfirms.tsx", "NameForm.tsx", "boardTypes.ts", "bindNode.ts"].map((f) => "src/app/components/admin/" + f);

test.describe.configure({ mode: "default" });

const REPO = process.cwd();
const readText = (file: string): string => fs.readFileSync(path.join(REPO, file), "utf8");

const STAND_IN_PREFIX = "stand-in:";
const afterPrefix = (value: string): string => (value.startsWith(STAND_IN_PREFIX) ? value.slice(STAND_IN_PREFIX.length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");

const API = "/api/admin/tasks/";
const SPRINTS = "/api/admin/tasks/sprints/";
const COLUMNS = "/api/admin/tasks/columns/";
const MOVE = "/api/admin/tasks/move/";
const DONE_API = "/api/admin/tasks/done-column/";
const TIME_API = "/api/admin/tasks/time/";
const PANEL = "/bright-warm-greenhouse/";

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
const fileText = (): string => (fs.existsSync(DB_FILE) ? fs.readFileSync(DB_FILE, "utf8") : "");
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
const dbMark = (): void => dbSetFlag("tasksUnreachable");
const dbUnmark = (): void => dbUnsetFlag("tasksUnreachable");
// The finish clock (taskFinishNow) and the time route's clock (taskTimeNow) are set together, so "today" and a finished day agree.
function dbSetClock(iso: string): void {
  const content = readDbFile();
  content.taskFinishNow = iso;
  content.taskTimeNow = iso;
  writeDbFile(content);
}
const CLOCK_DEC_8 = "2026-12-08T04:00:00.000Z"; // 12:00 on 8 Dec in Singapore
const CLOCK_DEC_8_LATE = "2026-12-08T15:30:00.000Z"; // 23:30 on 8 Dec in Singapore
const CLOCK_DEC_8_EARLY = "2026-12-07T17:00:00.000Z"; // 01:00 on 8 Dec in Singapore, still 7 Dec in UTC
const CLOCK_DEC_9 = "2026-12-09T04:00:00.000Z"; // 12:00 on 9 Dec in Singapore

// Leave no switch behind.
test.afterEach(() => {
  if (DB_FILE !== "" && fs.existsSync(DB_FILE)) {
    dbUnsetFlag("tasksUnreachable");
    dbUnsetFlag("taskFinishNow");
    dbUnsetFlag("taskTimeNow");
  }
});

type Reply = { status: number; text: string; json: unknown; headers: Record<string, string> };
async function send(
  request: APIRequestContext,
  cookie: string | null,
  method: string,
  url: string,
  data?: unknown,
): Promise<Reply> {
  const headers: Record<string, string> = {};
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

type Sprint = { id: string; name: string; startDate: string; endDate: string };
type Task = { id: string; columnId: string; title: string; description: string; priority: string; dueDate: string | null; points: number | null; finishedOn: string | null };
type Column = { id: string; name: string };
type ColumnIds = { TODO: string; PROG: string; DONE: string };
const tasksOf = (reply: Reply): Task[] => (reply.json as { tasks: Task[] } | null)?.tasks ?? [];
async function boardIds(request: APIRequestContext, owner: string): Promise<ColumnIds> {
  const reply = await send(request, owner, "GET", COLUMNS);
  expect(reply.status).toBe(200);
  const columns = (reply.json as { columns: Column[] }).columns;
  const id = (name: string): string => {
    const found = columns.find((c) => c.name === name);
    expect(found, name).toBeDefined();
    return found!.id;
  };
  const done = await send(request, owner, "GET", DONE_API); // applies the one-time default mark of "Done"
  expect(done.status).toBe(200);
  return { TODO: id("To do"), PROG: id("In progress"), DONE: id("Done") };
}
async function postSprint(request: APIRequestContext, owner: string, name: string, startDate: string, endDate: string): Promise<Sprint> {
  const reply = await send(request, owner, "POST", SPRINTS, { name, startDate, endDate });
  expect(reply.status).toBe(200);
  return (reply.json as { sprint: Sprint }).sprint;
}
async function postTaskIn(request: APIRequestContext, owner: string, columnId: string, title: string, extra: Record<string, unknown> = {}): Promise<Task> {
  const reply = await send(request, owner, "POST", API, { columnId, title, description: "", priority: "medium", dueDate: null, ...extra });
  expect(reply.status).toBe(200);
  return (reply.json as { task: Task }).task;
}
const moveTo = (request: APIRequestContext, owner: string, id: string, columnId: string): Promise<Reply> =>
  send(request, owner, "POST", MOVE, { id, columnId, index: null });
async function threeTasks(request: APIRequestContext, owner: string, ids: ColumnIds, sprint: Sprint): Promise<Task[]> {
  const made: Task[] = [];
  for (const title of ["Task A", "Task B", "Task C"]) {
    made.push(await postTaskIn(request, owner, ids.TODO, title, { points: 5, sprintId: sprint.id }));
  }
  return made;
}
const S1_ROWS = [["7 Dec", "15", "15"], ["8 Dec", "15", "11.25"], ["9 Dec", "Not yet", "7.5"], ["10 Dec", "Not yet", "3.75"], ["11 Dec", "Not yet", "0"]];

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

const columnsList = (page: Page): Locator => screenOf(page).getByRole("list", { name: "Columns" });
const itemOf = (page: Page, name: string): Locator =>
  columnsList(page).getByRole("listitem").filter({ has: page.getByRole("heading", { level: 3, name, exact: true }) });
const tasksIn = (page: Page, column: string): Locator => itemOf(page, column).getByRole("list", { name: `Tasks in ${column}` });
const cardButtons = (page: Page, column: string): Locator => tasksIn(page, column).getByRole("button");
const pointsOf = (page: Page, column: string): Locator => itemOf(page, column).getByRole("group", { name: `Points in ${column}` });
const detailsOf = (page: Page, column: string): Locator => itemOf(page, column).getByRole("group", { name: "Task details" });
const moveGroupOf = (page: Page, column: string): Locator => detailsOf(page, column).getByRole("group", { name: "Move task", exact: true });
const columnGroupOf = (page: Page, column: string): Locator => detailsOf(page, column).getByRole("group", { name: "Move to column", exact: true });
async function moveVia(page: Page, column: string, title: string, target: string): Promise<void> {
  await cardButtons(page, column).filter({ hasText: title }).click();
  await btn(moveGroupOf(page, column), "Move to").click();
  await btn(columnGroupOf(page, column), target).click();
}

const sprintGroup = (page: Page): Locator => screenOf(page).getByRole("group", { name: "Sprint planning", exact: true });
const viewSelect = (page: Page): Locator => screenOf(page).getByLabel("Show sprint", { exact: true });
const burndownOf = (page: Page): Locator => screenOf(page).locator('section[aria-label="Sprint burndown"]');
const daysTable = (page: Page): Locator => burndownOf(page).getByRole("table", { name: "Points left each day", exact: true });
async function expectDays(page: Page, rows: string[][]): Promise<void> {
  const trs = daysTable(page).locator("tbody tr");
  await expect(trs).toHaveCount(rows.length);
  for (let i = 0; i < rows.length; i += 1) await expect(trs.nth(i).locator("th, td")).toHaveText(rows[i]);
}
async function showSprint(page: Page, name: string): Promise<void> {
  await viewSelect(page).selectOption({ label: name });
  await expect(viewSelect(page).locator("option:checked")).toHaveText(name);
}
async function openBurndown(page: Page, name: string): Promise<void> {
  await closeOpenTask(page);
  await btn(sprintGroup(page), "Burndown").click({ timeout: 5000 });
  await expect(burndownOf(page).getByRole("heading", { level: 3, name: "Burndown for " + name, exact: true })).toBeVisible();
}
const docTop = (locator: Locator): Promise<number> => locator.first().evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
const docBottom = (locator: Locator): Promise<number> => locator.first().evaluate((el) => el.getBoundingClientRect().bottom + window.scrollY);

test("E2E-01: recharts 3.11.3 is the one chart dependency, pinned exactly, with no other chart library, no react-is and no override", async () => {
  // (1) package.json
  const pkg = JSON.parse(readText("package.json")) as {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
    overrides?: unknown;
  };
  expect(pkg.dependencies?.recharts).toBe("3.11.3");
  const names = [...Object.keys(pkg.dependencies ?? {}), ...Object.keys(pkg.devDependencies ?? {})];
  const otherCharts = /^(chart\.js|react-chartjs-2|victory.*|@nivo\/.*|apexcharts|react-apexcharts|@visx\/.*|echarts|highcharts.*|plotly.*)$/;
  expect(names.filter((name) => otherCharts.test(name)), "no other chart library").toEqual([]);
  expect(pkg.dependencies?.["react-is"], "react-is is not a dependency").toBeUndefined();
  expect(pkg.devDependencies?.["react-is"], "react-is is not a devDependency").toBeUndefined();
  expect("overrides" in pkg, "no overrides key").toBe(false);

  // (2) package-lock.json
  const lock = JSON.parse(readText("package-lock.json")) as { packages: Record<string, { version?: string }> };
  expect(lock.packages["node_modules/recharts"]?.version).toBe("3.11.3");
  const missing = RECHARTS_LOCK_KEYS.filter((key) => !(key in lock.packages));
  expect(missing, "the 37 recharts lockfile keys are all present").toEqual([]);
  expect(RECHARTS_LOCK_KEYS.length).toBe(37);

  // (3) the installed packages
  const installed = JSON.parse(readText("node_modules/recharts/package.json")) as { version: string; peerDependencies?: Record<string, string> };
  expect(installed.version).toBe("3.11.3");
  expect(installed.peerDependencies?.react ?? "").toContain("^19.0.0");
  const react = JSON.parse(readText("node_modules/react/package.json")) as { version: string };
  expect(react.version.startsWith("19.")).toBe(true);
});

async function inOwner(browser: Browser, width: number, body: (page: Page) => Promise<void>): Promise<void> {
  const { context, page } = await newOwnerContext(browser, width, { light: true });
  try {
    await openTasks(page, width);
    await body(page);
  } finally {
    await context.close().catch(() => undefined);
  }
}
const fresh = async (request: APIRequestContext): Promise<{ owner: string; ids: ColumnIds }> => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await boardIds(request, owner);
  return { owner, ids };
};
const finishedOf = async (request: APIRequestContext, owner: string, id: string): Promise<string | null | undefined> =>
  tasksOf(await send(request, owner, "GET", API)).find((t) => t.id === id)?.finishedOn;
const eightDec = (page: Page): Locator => daysTable(page).locator("tbody tr").nth(1).locator("th, td");

test("E2E-02: the Burndown button opens the section with the range, today and the table of days; All tasks closes it", async ({ browser, request }) => {
  const { owner, ids } = await fresh(request);
  dbSetClock(CLOCK_DEC_8);
  const sprint = await postSprint(request, owner, "Sprint 12", "2026-12-07", "2026-12-11");
  await threeTasks(request, owner, ids, sprint);
  await inOwner(browser, 1280, async (page) => {
    await expect(btn(sprintGroup(page), "Burndown")).toHaveCount(0);
    await showSprint(page, "Sprint 12");
    await openBurndown(page, "Sprint 12");
    await expect(burndownOf(page)).toContainText("7 Dec 2026 to 11 Dec 2026");
    await expect(burndownOf(page)).toContainText("Days are Singapore days. Today is 8 Dec.");
    await expect(burndownOf(page).getByRole("heading", { level: 3, name: "Burndown for Sprint 12", exact: true })).toBeFocused();
    await expect(daysTable(page).locator("thead th")).toHaveText(["Day", "Points left", "Ideal"]);
    await expectDays(page, S1_ROWS);
    await expect(burndownOf(page).getByText("Tasks without an estimate count as 1 point.")).toHaveCount(0);
    await viewSelect(page).selectOption({ label: "All tasks" });
    await expect(btn(sprintGroup(page), "Burndown")).toHaveCount(0);
    await expect(burndownOf(page)).toHaveCount(0);
  });
});

test("E2E-03: a task finished on 8 Dec Singapore time lowers the points left from 8 Dec on", async ({ browser, request }) => {
  const { owner, ids } = await fresh(request);
  dbSetClock(CLOCK_DEC_8_LATE);
  const sprint = await postSprint(request, owner, "Sprint 12", "2026-12-07", "2026-12-11");
  const [taskA] = await threeTasks(request, owner, ids, sprint);
  await inOwner(browser, 1280, async (page) => {
    await showSprint(page, "Sprint 12");
    await moveVia(page, "To do", "Task A", "Done");
    await expect(statusOf(page, "Task moved")).toBeVisible();
    await openBurndown(page, "Sprint 12");
    expect(await finishedOf(request, owner, taskA.id)).toBe("2026-12-08");
    await expectDays(page, [["7 Dec", "15", "15"], ["8 Dec", "10", "11.25"], ["9 Dec", "Not yet", "7.5"], ["10 Dec", "Not yet", "3.75"], ["11 Dec", "Not yet", "0"]]);
  });
});

test("E2E-04: a task finished at 01:00 on 8 Dec Singapore time counts on 8 Dec, not on the UTC day", async ({ browser, request }) => {
  const { owner, ids } = await fresh(request);
  dbSetClock(CLOCK_DEC_8_EARLY);
  const sprint = await postSprint(request, owner, "Sprint 12", "2026-12-07", "2026-12-11");
  const [taskA] = await threeTasks(request, owner, ids, sprint);
  expect((await moveTo(request, owner, taskA.id, ids.DONE)).status).toBe(200);
  await inOwner(browser, 1280, async (page) => {
    await showSprint(page, "Sprint 12");
    await openBurndown(page, "Sprint 12");
    expect(await finishedOf(request, owner, taskA.id)).toBe("2026-12-08");
    await expect(burndownOf(page)).toContainText("Today is 8 Dec.");
    await expectDays(page, [["7 Dec", "15", "15"], ["8 Dec", "10", "11.25"], ["9 Dec", "Not yet", "7.5"], ["10 Dec", "Not yet", "3.75"], ["11 Dec", "Not yet", "0"]]);
  });
});

test("E2E-05: moving a finished task out of Done puts its points back", async ({ browser, request }) => {
  const { owner, ids } = await fresh(request);
  dbSetClock(CLOCK_DEC_8);
  const sprint = await postSprint(request, owner, "Sprint 12", "2026-12-07", "2026-12-11");
  const [taskA] = await threeTasks(request, owner, ids, sprint);
  expect((await moveTo(request, owner, taskA.id, ids.DONE)).status).toBe(200);
  expect(await finishedOf(request, owner, taskA.id)).toBe("2026-12-08");
  await inOwner(browser, 1280, async (page) => {
    await showSprint(page, "Sprint 12");
    await openBurndown(page, "Sprint 12");
    await expect(eightDec(page)).toHaveText(["8 Dec", "10", "11.25"]);
    await moveVia(page, "Done", "Task A", "In progress");
    await expect(statusOf(page, "Task moved")).toBeVisible();
    await closeOpenTask(page);
    await btn(sprintGroup(page), "Burndown").click({ timeout: 5000 });
    await expectDays(page, S1_ROWS);
    expect(await finishedOf(request, owner, taskA.id)).toBeNull();
  });
});

test("E2E-06: tasks without an estimate count as 1 on the Burndown only", async ({ browser, request }) => {
  const { owner, ids } = await fresh(request);
  dbSetClock(CLOCK_DEC_8);
  const sprint = await postSprint(request, owner, "Sprint 12", "2026-12-07", "2026-12-11");
  await postTaskIn(request, owner, ids.TODO, "Task A", { sprintId: sprint.id });
  await postTaskIn(request, owner, ids.TODO, "Task B", { sprintId: sprint.id });
  const before = tasksOf(await send(request, owner, "GET", API));
  await inOwner(browser, 1280, async (page) => {
    await expect(pointsOf(page, "To do")).toHaveText("0 points");
    await showSprint(page, "Sprint 12");
    await openBurndown(page, "Sprint 12");
    await expect(pointsOf(page, "To do")).toHaveText("0 points");
    await expectDays(page, [["7 Dec", "2", "2"], ["8 Dec", "2", "1.5"], ["9 Dec", "Not yet", "1"], ["10 Dec", "Not yet", "0.5"], ["11 Dec", "Not yet", "0"]]);
    await expect(burndownOf(page).getByText("Tasks without an estimate count as 1 point.")).toBeVisible();
  });
  expect(tasksOf(await send(request, owner, "GET", API))).toEqual(before);
});

test("E2E-07: a sprint with no task shows the empty text and no table, legend or svg", async ({ browser, request }) => {
  const { owner } = await fresh(request);
  dbSetClock(CLOCK_DEC_8);
  await postSprint(request, owner, "Sprint 13", "2026-12-14", "2026-12-18");
  await inOwner(browser, 1280, async (page) => {
    await showSprint(page, "Sprint 13");
    await openBurndown(page, "Sprint 13");
    await expect(burndownOf(page).getByText("No tasks in this sprint yet", { exact: true })).toBeVisible();
    await expect(daysTable(page)).toHaveCount(0);
    await expect(burndownOf(page).locator("svg")).toHaveCount(0);
    await expect(burndownOf(page).getByText("Solid line with dots: points left. Dashed line: ideal.")).toHaveCount(0);
    await expect(burndownOf(page).getByText("Tasks without an estimate")).toHaveCount(0);
  });
});

test("E2E-08: only the owner reads the three routes and the panel", async ({ browser, request }) => {
  const { owner, ids } = await fresh(request);
  dbSetClock(CLOCK_DEC_8);
  const sprint = await postSprint(request, owner, "Sprint 12", "2026-12-07", "2026-12-11");
  await threeTasks(request, owner, ids, sprint);
  const other = await otherCookie();
  const before = fileText();
  const bodies: string[] = [];
  for (const url of [API, SPRINTS, TIME_API, DONE_API]) {
    const anon = await send(request, null, "GET", url);
    expect(anon.status, url).toBe(401);
    expect(anon.text, url).toBe('{"error":"not-signed-in"}');
    const wrong = await send(request, other, "GET", url);
    expect(wrong.status, url).toBe(403);
    expect(wrong.text, url).toBe('{"error":"not-allowed"}');
    bodies.push(anon.text, wrong.text);
  }
  for (const text of bodies) for (const word of ["Sprint 12", "Task A", "points", "finishedOn"]) expect(text).not.toContain(word);
  expect(fileText()).toBe(before);
  const base = baseUrlOf();
  const anonCtx = await browser.newContext({ baseURL: base });
  try {
    const page = await anonCtx.newPage();
    await page.goto(PANEL);
    await expect(page.getByText("Sign in with Google").first()).toBeVisible();
    const body = await page.locator("body").innerText();
    for (const word of ["Sprint 12", "Task A", "Burndown"]) expect(body).not.toContain(word);
  } finally {
    await anonCtx.close();
  }
  const otherCtx = await browser.newContext({ baseURL: base });
  try {
    await otherCtx.addCookies([{ name: SESSION_COOKIE, value: await tokenOf(OTHER()), url: base }]);
    const page = await otherCtx.newPage();
    await page.goto(PANEL);
    await expect(page.getByText("This account is not allowed to use the admin panel.").first()).toBeVisible();
    const body = await page.locator("body").innerText();
    for (const word of ["Sprint 12", "Task A", "Burndown"]) expect(body).not.toContain(word);
  } finally {
    await otherCtx.close();
  }
});

test("E2E-09: opening a burndown changes nothing on the server", async ({ browser, request }) => {
  const { owner, ids } = await fresh(request);
  dbSetClock(CLOCK_DEC_8);
  const sprint = await postSprint(request, owner, "Sprint 12", "2026-12-07", "2026-12-11");
  await threeTasks(request, owner, ids, sprint);
  const readAll = async (): Promise<string[]> => {
    const out: string[] = [];
    for (const url of [API, SPRINTS, COLUMNS, DONE_API, TIME_API]) out.push((await send(request, owner, "GET", url)).text);
    return out;
  };
  const before = await readAll();
  await inOwner(browser, 1280, async (page) => {
    await showSprint(page, "Sprint 12");
    await openBurndown(page, "Sprint 12");
    await expectDays(page, S1_ROWS);
  });
  expect(await readAll()).toEqual(before);
});

test("E2E-10: a failed read shows an alert, never an empty sprint, and a press retries", async ({ browser, request }) => {
  const { owner, ids } = await fresh(request);
  dbSetClock(CLOCK_DEC_8);
  const sprint = await postSprint(request, owner, "Sprint 12", "2026-12-07", "2026-12-11");
  await threeTasks(request, owner, ids, sprint);
  await inOwner(browser, 1280, async (page) => {
    await showSprint(page, "Sprint 12");
    dbMark();
    await closeOpenTask(page);
    await btn(sprintGroup(page), "Burndown").click({ timeout: 5000 });
    await expect(burndownOf(page).getByRole("alert")).toHaveText("The burndown could not be loaded. Try again.");
    await expect(burndownOf(page).getByText("No tasks in this sprint yet")).toHaveCount(0);
    await expect(daysTable(page)).toHaveCount(0);
    await expect(burndownOf(page).locator("svg")).toHaveCount(0);
    await expect(cardButtons(page, "To do")).toHaveCount(3);
    dbUnmark();
    await closeOpenTask(page);
    await btn(sprintGroup(page), "Burndown").click({ timeout: 5000 });
    await expect(burndownOf(page).getByRole("heading", { level: 3, name: "Burndown for Sprint 12", exact: true })).toBeVisible();
    await expectDays(page, S1_ROWS);
    await expect(burndownOf(page).getByRole("alert")).toHaveCount(0);
    expect((await send(request, owner, "DELETE", SPRINTS + "?id=" + sprint.id)).status).toBe(200);
    await closeOpenTask(page);
    await btn(sprintGroup(page), "Burndown").click({ timeout: 5000 });
    await expect(burndownOf(page).getByRole("alert")).toHaveText("The burndown could not be loaded. Try again.");
  });
});

test("E2E-11: each press reads the three routes once and nothing refreshes by itself", async ({ browser, request }) => {
  const { owner, ids } = await fresh(request);
  dbSetClock(CLOCK_DEC_8);
  const sprint = await postSprint(request, owner, "Sprint 12", "2026-12-07", "2026-12-11");
  const [taskA] = await threeTasks(request, owner, ids, sprint);
  await inOwner(browser, 1280, async (page) => {
    const reads: string[] = [];
    page.on("request", (r) => {
      if (r.method() === "GET") reads.push(new URL(r.url()).pathname);
    });
    const three = (): string[] => reads.filter((p) => p === API || p === SPRINTS || p === TIME_API);
    await showSprint(page, "Sprint 12");
    reads.length = 0;
    await openBurndown(page, "Sprint 12");
    await expectDays(page, S1_ROWS);
    expect(three().sort()).toEqual([API, SPRINTS, TIME_API].sort());
    expect((await moveTo(request, owner, taskA.id, ids.DONE)).status).toBe(200);
    await expectDays(page, S1_ROWS);
    expect(three()).toHaveLength(3);
    await closeOpenTask(page);
    await btn(sprintGroup(page), "Burndown").click({ timeout: 5000 });
    await expect(eightDec(page)).toHaveText(["8 Dec", "10", "11.25"]);
    expect(three()).toHaveLength(6);
    for (const p of [API, SPRINTS, TIME_API]) expect(three().filter((x) => x === p)).toHaveLength(2);
  });
});

test("E2E-12: a mixed sprint counts estimates, empty estimates, zeros and earlier finishes", async ({ browser, request }) => {
  const { owner, ids } = await fresh(request);
  dbSetClock("2026-12-01T04:00:00.000Z");
  const sprint = await postSprint(request, owner, "Sprint 20", "2026-12-07", "2026-12-10");
  const taskE = await postTaskIn(request, owner, ids.TODO, "Task E", { points: 5, sprintId: sprint.id });
  await moveTo(request, owner, taskE.id, ids.DONE);
  dbSetClock(CLOCK_DEC_8);
  const taskA = await postTaskIn(request, owner, ids.TODO, "Task A", { points: 4, sprintId: sprint.id });
  await postTaskIn(request, owner, ids.TODO, "Task B", { points: 3, sprintId: sprint.id });
  await postTaskIn(request, owner, ids.TODO, "Task C", { sprintId: sprint.id });
  await postTaskIn(request, owner, ids.TODO, "Task D", { points: 0, sprintId: sprint.id });
  await moveTo(request, owner, taskA.id, ids.DONE);
  await postTaskIn(request, owner, ids.TODO, "Task F", { points: 2 });
  dbSetClock(CLOCK_DEC_9);
  await inOwner(browser, 1280, async (page) => {
    await showSprint(page, "Sprint 20");
    await openBurndown(page, "Sprint 20");
    await expectDays(page, [["7 Dec", "8", "13"], ["8 Dec", "4", "8.67"], ["9 Dec", "4", "4.33"], ["10 Dec", "Not yet", "0"]]);
    await expect(burndownOf(page).getByText("Tasks without an estimate count as 1 point.")).toBeVisible();
    await expect(burndownOf(page)).toContainText("Today is 9 Dec.");
  });
});

test("E2E-13: a sprint not started, one ended and a one-day sprint, and switching the view closes the section", async ({ browser, request }) => {
  const { owner, ids } = await fresh(request);
  dbSetClock("2026-12-02T04:00:00.000Z");
  const s21 = await postSprint(request, owner, "Sprint 21", "2026-12-14", "2026-12-16");
  const s22 = await postSprint(request, owner, "Sprint 22", "2026-12-01", "2026-12-03");
  const s23 = await postSprint(request, owner, "Sprint 23", "2026-12-08", "2026-12-08");
  await postTaskIn(request, owner, ids.TODO, "Task X", { points: 6, sprintId: s21.id });
  const taskY = await postTaskIn(request, owner, ids.TODO, "Task Y", { points: 6, sprintId: s22.id });
  await postTaskIn(request, owner, ids.TODO, "Task Z", { points: 6, sprintId: s23.id });
  await moveTo(request, owner, taskY.id, ids.DONE);
  dbSetClock(CLOCK_DEC_8);
  await inOwner(browser, 1280, async (page) => {
    await showSprint(page, "Sprint 21");
    await openBurndown(page, "Sprint 21");
    await expectDays(page, [["14 Dec", "Not yet", "6"], ["15 Dec", "Not yet", "3"], ["16 Dec", "Not yet", "0"]]);
    await showSprint(page, "Sprint 22");
    await openBurndown(page, "Sprint 22");
    await expectDays(page, [["1 Dec", "6", "6"], ["2 Dec", "0", "3"], ["3 Dec", "0", "0"]]);
    await showSprint(page, "Sprint 23");
    await openBurndown(page, "Sprint 23");
    await expectDays(page, [["8 Dec", "6", "0"]]);
    await viewSelect(page).selectOption({ label: "Sprint 21" });
    await expect(burndownOf(page)).toHaveCount(0);
  });
});

test("E2E-14: a 366-day sprint is drawn and a 367-day sprint is not", async ({ browser, request }) => {
  const { owner, ids } = await fresh(request);
  dbSetClock(CLOCK_DEC_8);
  const s24 = await postSprint(request, owner, "Sprint 24", "2026-01-01", "2027-01-01");
  const s25 = await postSprint(request, owner, "Sprint 25", "2026-01-01", "2027-01-02");
  await postTaskIn(request, owner, ids.TODO, "Task X", { points: 6, sprintId: s24.id });
  await postTaskIn(request, owner, ids.TODO, "Task Y", { points: 6, sprintId: s25.id });
  await inOwner(browser, 1280, async (page) => {
    await showSprint(page, "Sprint 24");
    await openBurndown(page, "Sprint 24");
    const rows = daysTable(page).locator("tbody tr");
    await expect(rows).toHaveCount(366);
    await expect(rows.nth(0).locator("th, td")).toHaveText(["1 Jan", "6", "6"]);
    await expect(rows.nth(365).locator("th, td")).toHaveText(["1 Jan", "Not yet", "0"]);
    await showSprint(page, "Sprint 25");
    await openBurndown(page, "Sprint 25");
    await expect(burndownOf(page).getByText("This sprint is longer than 366 days, so no burndown is drawn.")).toBeVisible();
    await expect(daysTable(page)).toHaveCount(0);
    await expect(burndownOf(page).locator("svg")).toHaveCount(0);
  });
});

test("E2E-15: the Burndown button shows only with a sprint and the section adds no height above the columns", async ({ browser, request }) => {
  const { owner, ids } = await fresh(request);
  dbSetClock(CLOCK_DEC_8);
  const sprint = await postSprint(request, owner, "Sprint 12", "2026-12-07", "2026-12-11");
  await threeTasks(request, owner, ids, sprint);
  await inOwner(browser, 1280, async (page) => {
    const top0 = await docTop(columnsList(page));
    await expect(btn(sprintGroup(page), "Burndown")).toHaveCount(0);
    await showSprint(page, "Sprint 12");
    await expect(btn(sprintGroup(page), "Burndown")).toHaveCount(1);
    expect(await docTop(columnsList(page))).toBe(top0);
    await openBurndown(page, "Sprint 12");
    expect(await docTop(columnsList(page))).toBe(top0);
    expect(await docTop(burndownOf(page))).toBeGreaterThanOrEqual(await docBottom(columnsList(page)));
  });
});

const chartOf = (page: Page): Locator => burndownOf(page).getByRole("group", { name: "Burndown chart", exact: true });
const svgOf = (page: Page): Locator => chartOf(page).locator("svg.recharts-surface");
const curvesOf = (page: Page): Locator => chartOf(page).locator("path.recharts-line-curve");
const dotsOf = (page: Page): Locator => chartOf(page).locator(".recharts-line-dot");
const ticksOf = (page: Page): Locator => chartOf(page).locator(".recharts-xAxis-tick-labels .recharts-cartesian-axis-tick-value");
const readoutOf = (page: Page, text: string): Locator => burndownOf(page).getByText(text, { exact: true });
const LEGEND = "Solid line with dots: points left. Dashed line: ideal.";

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
}

const readSource = (file: string): string => fs.readFileSync(path.join(REPO, file), "utf8");
function gitFiles(args: string[]): string[] {
  const res = spawnSync("git", ["grep", "--untracked", "-lF", ...args], { cwd: REPO, encoding: "utf8" });
  return res.stdout.split("\n").filter((line) => line !== "").sort();
}
function gitLines(args: string[]): string[] {
  const res = spawnSync("git", ["grep", "--untracked", "-nF", ...args], { cwd: REPO, encoding: "utf8" });
  return res.stdout.split("\n").filter((line) => line !== "");
}
// The gate runs while the new files are untracked, so both helpers pass --untracked; the list of files of the api and migrations folders also includes untracked ones.
function gitListed(paths: string[]): string[] {
  const res = spawnSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", ...paths], { cwd: REPO, encoding: "utf8" });
  return res.stdout.split("\n").filter((line) => line !== "").sort();
}
const scriptsOf = (html: string): string[] => {
  const found: string[] = [];
  for (const tag of html.match(/<script\b[^>]*>/g) ?? []) {
    const src = /\ssrc="([^"]+)"/.exec(tag)?.[1];
    if (src !== undefined && (src.endsWith(".js") || src.includes(".js?"))) found.push(src.replace(/&amp;/g, "&"));
  }
  return found;
};
function chunkFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...chunkFiles(full));
    else if (entry.name.endsWith(".js")) out.push(full);
  }
  return out;
}

test("E2E-16: the chart draws the days, two lines and the dots, with its legend; a sprint not started has no dots", async ({ browser, request }) => {
  const { owner, ids } = await fresh(request);
  dbSetClock(CLOCK_DEC_8);
  const sprint = await postSprint(request, owner, "Sprint 12", "2026-12-07", "2026-12-11");
  await threeTasks(request, owner, ids, sprint);
  const sprint14 = await postSprint(request, owner, "Sprint 14", "2026-12-14", "2026-12-16");
  await postTaskIn(request, owner, ids.TODO, "Task S", { points: 6, sprintId: sprint14.id });
  await inOwner(browser, 1280, async (page) => {
    await showSprint(page, "Sprint 12");
    await openBurndown(page, "Sprint 12");
    await expect(svgOf(page)).toHaveCount(1);
    await expect(ticksOf(page)).toHaveText(["7 Dec", "8 Dec", "9 Dec", "10 Dec", "11 Dec"]);
    await expect(dotsOf(page)).toHaveCount(2);
    await expect(curvesOf(page)).toHaveCount(2);
    await expect(curvesOf(page).nth(0)).toHaveAttribute("stroke-dasharray", "6 4");
    await expect(curvesOf(page).nth(1)).not.toHaveAttribute("stroke-dasharray", /.+/);
    await expect(burndownOf(page).getByText(LEGEND)).toBeVisible();
    await showSprint(page, "Sprint 14");
    await openBurndown(page, "Sprint 14");
    await expect(svgOf(page)).toHaveCount(1);
    await expect(dotsOf(page)).toHaveCount(0);
    await expect(chartOf(page).locator('path.recharts-line-curve[stroke-dasharray="6 4"]')).toHaveCount(1);
  });
});

test("E2E-17: the readout follows the pointer and the keyboard", async ({ browser, request }) => {
  const { owner, ids } = await fresh(request);
  dbSetClock(CLOCK_DEC_8);
  const sprint = await postSprint(request, owner, "Sprint 12", "2026-12-07", "2026-12-11");
  await threeTasks(request, owner, ids, sprint);
  await inOwner(browser, 1280, async (page) => {
    await showSprint(page, "Sprint 12");
    await openBurndown(page, "Sprint 12");
    await expect(svgOf(page)).toHaveCount(1);
    await expect(ticksOf(page).filter({ hasText: "8 Dec" })).toBeVisible();
    await svgOf(page).scrollIntoViewIfNeeded();
    const t7 = readoutOf(page, "7 Dec: 15 points left (ideal 15)");
    const t8 = readoutOf(page, "8 Dec: 15 points left (ideal 11.25)");
    const t9 = readoutOf(page, "9 Dec: not counted yet (ideal 7.5)");
    const tick = await ticksOf(page).filter({ hasText: "8 Dec" }).boundingBox();
    const svg = await svgOf(page).boundingBox();
    expect(tick).not.toBeNull();
    expect(svg).not.toBeNull();
    await page.mouse.move(tick!.x + tick!.width / 2, svg!.y + svg!.height / 2);
    await expect(t8).toBeVisible();
    await page.mouse.move(0, 0);
    await expect(t8).toHaveCount(0);
    await svgOf(page).focus();
    await expect(t7).toBeVisible();
    await page.keyboard.press("ArrowRight");
    await expect(t8).toBeVisible();
    await expect(t7).toHaveCount(0);
    await page.keyboard.press("ArrowRight");
    await expect(t9).toBeVisible();
    await svgOf(page).blur();
    await expect(t7).toHaveCount(0);
    await expect(t8).toHaveCount(0);
    await expect(t9).toHaveCount(0);
  });
});

test("E2E-18: at 375 px in both themes nothing overflows, the numbers are right and the texts keep 4.5:1", async ({ browser, request }) => {
  for (const theme of ["light", "dark"] as const) {
    dbReset();
    dbSetClock(CLOCK_DEC_8);
    const owner = await ownerCookie();
    const ids = await boardIds(request, owner);
    const sprint = await postSprint(request, owner, "Sprint 12", "2026-12-07", "2026-12-11");
    const taskA = await postTaskIn(request, owner, ids.TODO, "Task A", { points: 5, sprintId: sprint.id });
    await postTaskIn(request, owner, ids.TODO, "Task B", { points: 3, sprintId: sprint.id });
    await postTaskIn(request, owner, ids.TODO, "Task C", { points: 2, sprintId: sprint.id });
    await moveTo(request, owner, taskA.id, ids.DONE);
    dbSetClock(CLOCK_DEC_9);
    const { context, page } = await newOwnerContext(browser, 375, { light: true });
    try {
      await openTasks(page, 375);
      await toTheme(page, theme);
      await showSprint(page, "Sprint 12");
      await openBurndown(page, "Sprint 12");
      await expect(svgOf(page)).toHaveCount(1);
      await svgOf(page).focus();
      await expect(readoutOf(page, "7 Dec: 10 points left (ideal 10)")).toBeVisible();
      expect(await pageWidth(page), theme).toBeLessThanOrEqual(375);
      expect(await rightEdge(burndownOf(page)), theme).toBeLessThanOrEqual(375);
      expect(await rightEdge(svgOf(page)), theme).toBeLessThanOrEqual(375);
      await expectDays(page, [["7 Dec", "10", "10"], ["8 Dec", "5", "7.5"], ["9 Dec", "5", "5"], ["10 Dec", "Not yet", "2.5"], ["11 Dec", "Not yet", "0"]]);
      const probes: Locator[] = [
        burndownOf(page).getByRole("heading", { level: 3 }),
        readoutOf(page, LEGEND),
        daysTable(page).getByRole("columnheader", { name: "Day" }),
        daysTable(page).locator("tbody tr").first().locator("td").first(),
        daysTable(page).getByText("Not yet").first(),
        readoutOf(page, "7 Dec: 10 points left (ideal 10)"),
      ];
      for (const probe of probes) expect(await contrastOf(probe), theme).toBeGreaterThanOrEqual(4.5);
      await expect(dotsOf(page)).toHaveCount(3);
      await expect(curvesOf(page).nth(0)).toHaveAttribute("stroke-dasharray", "6 4");
      await expect(curvesOf(page).nth(1)).not.toHaveAttribute("stroke-dasharray", /.+/);
    } finally {
      await context.close().catch(() => undefined);
    }
  }
});

test("E2E-19: the lines use the panel's tokens in both themes and the sources hold no raw colour", async ({ browser, request }) => {
  const { owner, ids } = await fresh(request);
  dbSetClock(CLOCK_DEC_8);
  const sprint = await postSprint(request, owner, "Sprint 12", "2026-12-07", "2026-12-11");
  await threeTasks(request, owner, ids, sprint);
  const strokes: Record<string, string> = {};
  await inOwner(browser, 1280, async (page) => {
    await showSprint(page, "Sprint 12");
    await openBurndown(page, "Sprint 12");
    await expect(svgOf(page)).toHaveCount(1);
    await expect(curvesOf(page)).toHaveCount(2);
    for (const theme of ["light", "dark"] as const) {
      await toTheme(page, theme);
      const resolve = (token: string): Promise<string> =>
        page.evaluate((value) => {
          const span = document.createElement("span");
          span.style.color = value;
          document.body.appendChild(span);
          const color = getComputedStyle(span).color;
          span.remove();
          return color;
        }, `var(${token})`);
      const strokeOf = (index: number): Promise<string> => curvesOf(page).nth(index).evaluate((el) => getComputedStyle(el).stroke);
      const foreground = await resolve("--foreground");
      const muted = await resolve("--muted");
      await expect.poll(() => strokeOf(1), theme).toBe(foreground);
      await expect.poll(() => strokeOf(0), theme).toBe(muted);
      strokes[theme] = await strokeOf(1);
    }
  });
  expect(strokes.light).not.toBe(strokes.dark);
  const forbidden = [/#[0-9a-fA-F]{3,8}\b/, /rgb\(/, /hsl\(/, /oklch\(/, /dark:/, /console\./, /process\.env/, /Asia\/Singapore/];
  for (const file of ["src/app/components/admin/BurndownChart.tsx", "src/app/components/admin/BurndownPanel.tsx", "src/lib/admin/taskBurndown.ts"]) {
    const text = readSource(file);
    for (const pattern of forbidden) expect(pattern.test(text), file + " " + String(pattern)).toBe(false);
  }
  const chart = readSource("src/app/components/admin/BurndownChart.tsx");
  for (const token of ["var(--accent-primary)", "var(--muted)", "var(--border)", "var(--border-strong)", "var(--foreground)"]) {
    expect(chart.includes(token), token).toBe(true);
  }
});

test("E2E-20: no public page or script carries the chart; it sits in one lazy chunk reached from one admin file", async ({ request }) => {
  const FORBIDDEN = ["recharts", "Sprint burndown", "Points left each day", "Burndown for "];
  const none = (label: string, text: string): void => {
    for (const word of FORBIDDEN) expect(text.includes(word), label + " holds " + word).toBe(false);
  };
  const pages = ["/", "/blog/", "/rss.xml", "/sitemap.xml", "/robots.txt"];
  const publicScripts = new Set<string>();
  for (const url of pages) {
    const reply = await send(request, null, "GET", url);
    expect(reply.status, url).toBe(200);
    none(url, reply.text);
    if (url === "/" || url === "/blog/") {
      for (const src of scriptsOf(reply.text)) {
        const script = await send(request, null, "GET", src);
        expect(script.status, src).toBe(200);
        none(src, script.text);
        publicScripts.add(src);
      }
    }
  }
  const nextDir = path.join(REPO, ".next");
  const relOf = (src: string): string => src.split("?")[0].replace(/^\/_next\//, "");
  const publicRel = new Set([...publicScripts].map(relOf));
  const chartChunks = chunkFiles(path.join(nextDir, "static", "chunks")).filter((file) => fs.readFileSync(file, "utf8").includes("recharts-wrapper"));
  expect(chartChunks.length, "some chunk holds the chart").toBeGreaterThan(0);
  for (const file of chartChunks) expect(publicRel.has(path.relative(nextDir, file)), file).toBe(false);

  const panel = await send(request, await ownerCookie(), "GET", PANEL);
  expect(panel.status).toBe(200);
  for (const src of scriptsOf(panel.text)) {
    const script = await send(request, await ownerCookie(), "GET", src);
    expect(script.text.includes("recharts-wrapper"), "panel script " + src).toBe(false);
  }

  expect(gitFiles(["recharts", "--", "src"])).toEqual(["src/app/components/admin/BurndownChart.tsx", "src/app/components/admin/MonthlyBudgetPie.tsx", "src/app/components/admin/SubscriptionPie.tsx", "src/app/components/admin/YearlySpendingBars.tsx"]);
  expect(gitFiles(["next/dynamic", "--", "src"])).toEqual(["src/app/components/admin/BurndownPanel.tsx", "src/app/components/admin/MonthlyBudget.tsx", "src/app/components/admin/SubscriptionBudget.tsx", "src/app/components/admin/YearlySpending.tsx"]);
  expect(gitFiles(['./BurndownChart"', "--", "src"])).toEqual(["src/app/components/admin/BurndownPanel.tsx"]);
  expect(gitFiles(['./BurndownPanel"', "--", "src"])).toEqual(["src/app/components/admin/TaskBoard.tsx"]);
  expect(gitFiles(['@/lib/admin/taskBurndown"', "--", "src"])).toEqual([
    "src/app/components/admin/BurndownChart.tsx",
    "src/app/components/admin/BurndownPanel.tsx",
    "src/app/components/admin/useBoardSprints.ts",
    "src/app/components/admin/useTaskBoard.ts",
    "src/lib/admin/loadMyTasks.ts",
  ]);
  expect(gitFiles(['@/lib/admin/taskSprintsClient"', "--", "src"])).toEqual(["src/app/components/admin/useBoardSprints.ts", "src/lib/admin/taskStores.ts"]);
  for (const file of gitListed(["src/app/api", "supabase/migrations"])) {
    expect(file.toLowerCase().includes("burndown"), file).toBe(false);
    expect(readSource(file).toLowerCase().includes("burndown"), file).toBe(false);
  }
  expect(gitLines(["8 * 3600", "--", "src"]).map((line) => line.split(":")[0])).toEqual(["src/lib/admin/singaporeDay.ts"]);
  expect(gitLines(["8 * 3600", "--", "src"]).length).toBe(1);
  expect(gitFiles(['from "postgres"', "--", "src"])).toEqual(["src/lib/server/database.ts"]);
  for (const file of ["src/app/components/admin/TaskBoard.tsx", ...MOVED_BOARD_FILES, "src/app/components/admin/SprintPanel.tsx"]) {
    const text = readSource(file);
    for (const pattern of [/console\./, /process\.env/, /dark:/, /rgb\(/, /hsl\(/, /Asia\/Singapore/, /#[0-9a-fA-F]{3,8}\b/]) {
      expect(pattern.test(text), file + " " + String(pattern)).toBe(false);
    }
  }
});

test("E2E-21: CLAUDE.md and Reference.md describe the Burndown and keep the earlier route rows and words", () => {
  const claude = readText("CLAUDE.md");
  const claudeLines = claude.split("\n");
  const linesWith = (...parts: string[]): string[] => claudeLines.filter((line) => parts.every((part) => line.includes(part)));
  expect(linesWith("/api/admin/tasks/", "src/app/api/admin/tasks/route.ts").length).toBe(1);
  expect(linesWith("/api/admin/tasks/sprints/", "src/app/api/admin/tasks/sprints/route.ts").length).toBe(1);
  expect(linesWith("/api/admin/tasks/done-column/", "src/app/api/admin/tasks/done-column/route.ts").length).toBe(1);
  for (const line of claudeLines) {
    expect(line.includes("/burndown/"), "CLAUDE.md line holds /burndown/").toBe(false);
    expect(line.includes("/api/admin/tasks/burndown"), "CLAUDE.md line holds a burndown route").toBe(false);
  }
  for (const word of ["recharts", "BurndownChart", "Burndown", "/api/admin/tasks/time/"]) {
    expect(claude.includes(word), "CLAUDE.md contains " + word).toBe(true);
  }

  const reference = readText("Reference.md");
  const lines = reference.split("\n");
  const burndownLine = lines.find((line) => line.startsWith("Sprint burndown: "));
  expect(burndownLine, "Reference.md has a line starting Sprint burndown: ").toBeDefined();
  for (const word of ["taskBurndown", "buildBurndown", "burndownToday", "BurndownPanel", "BurndownChart", "recharts", "next/dynamic"]) {
    expect((burndownLine ?? "").includes(word), "the Sprint burndown line holds " + word).toBe(true);
  }
  const indexOf = (text: string): number => lines.findIndex((line) => line.includes(text));
  const dnd = indexOf("BoardDnd (");
  const sprintPanel = indexOf("SprintPanel (");
  const panelLine = indexOf("BurndownPanel (src/app/components/admin/BurndownPanel.tsx)");
  const chartLine = indexOf("BurndownChart (src/app/components/admin/BurndownChart.tsx)");
  expect(dnd, "BoardDnd ( tree line").toBeGreaterThanOrEqual(0);
  expect(sprintPanel, "SprintPanel ( tree line").toBeGreaterThan(dnd);
  expect(panelLine, "BurndownPanel tree line").toBeGreaterThan(sprintPanel);
  expect(chartLine, "BurndownChart tree line").toBeGreaterThan(sprintPanel);
  for (const start of ["Task sprints: ", "Done column: ", "Task points: ", "Task repeats: "]) {
    expect(lines.some((line) => line.startsWith(start)), start).toBe(true);
  }
});
