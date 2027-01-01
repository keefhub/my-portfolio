import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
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

const SPRINTS = "/api/admin/tasks/sprints/";
const CHECK = "/api/admin/tasks/checklist/";
const GONE = "99999999-9999-4999-8999-999999999999";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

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

// Leave no switch behind.
test.afterEach(() => {
  if (DB_FILE !== "" && fs.existsSync(DB_FILE)) {
    dbUnsetFlag("tasksUnreachable");
    dbUnsetFlag("taskFinishNow");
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

type Sprint = { id: string; name: string; startDate: string; endDate: string };
const postSprint = (request: APIRequestContext, owner: string, name: string, startDate: string, endDate: string): Promise<Reply> =>
  send(request, owner, "POST", SPRINTS, { name, startDate, endDate });
const sprintOf = (reply: Reply): Sprint => (reply.json as { sprint: Sprint }).sprint;

const REPO = process.cwd();
const readSource = (file: string): string => fs.readFileSync(path.join(REPO, file), "utf8");

const S1 = "11111111-1111-4111-8111-111111111111";
const S2 = "22222222-2222-4222-8222-222222222222";
const listOf = (key: string): unknown[] => (readDbFile()[key] as unknown[] | undefined) ?? [];
const namesOf = (reply: Reply): string[] => (reply.json as { sprints: Sprint[] }).sprints.map((s) => s.name);

const API = "/api/admin/tasks/";
const COLUMNS = "/api/admin/tasks/columns/";
const MOVE = "/api/admin/tasks/move/";
const DONE_API = "/api/admin/tasks/done-column/";

type SprintLink = { taskId: string; sprintId: string };
async function getSprints(request: APIRequestContext, owner: string): Promise<{ sprints: Sprint[]; links: SprintLink[] }> {
  const reply = await send(request, owner, "GET", SPRINTS);
  expect(reply.status).toBe(200);
  return reply.json as { sprints: Sprint[]; links: SprintLink[] };
}

type Task = { id: string; columnId: string; title: string; description: string; priority: string; dueDate: string | null; points: number | null; finishedOn: string | null };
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
const putTask = (request: APIRequestContext, owner: string, id: string, title: string, extra: Record<string, unknown> = {}): Promise<Reply> =>
  send(request, owner, "PUT", API + "?id=" + id, { title, description: "", priority: "medium", dueDate: null, ...extra });
const moveTo = (request: APIRequestContext, owner: string, id: string, columnId: string): Promise<Reply> =>
  send(request, owner, "POST", MOVE, { id, columnId, index: null });
function dbSetClock(iso: string): void {
  const content = readDbFile();
  content.taskFinishNow = iso;
  writeDbFile(content);
}
const dbSprintLinks = (): Array<{ taskId?: unknown; sprintId?: unknown }> =>
  (readDbFile().task_sprint_links as Array<{ taskId?: unknown; sprintId?: unknown }> | undefined) ?? [];
const EIGHT_KEYS = ["columnId", "description", "dueDate", "finishedOn", "id", "points", "priority", "title"];
const byTaskId = (links: SprintLink[]): SprintLink[] => [...links].sort((a, b) => (a.taskId < b.taskId ? -1 : a.taskId > b.taskId ? 1 : 0));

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
const sprintGroup = (page: Page): Locator => screenOf(page).getByRole("group", { name: "Sprint planning", exact: true });
const sprintForm = (page: Page): Locator => screenOf(page).getByRole("form", { name: "New sprint", exact: true });
const sprintItems = (page: Page): Locator =>
  sprintGroup(page).getByRole("list", { name: "Sprints", exact: true }).getByRole("listitem");
const sprintConfirm = (page: Page): Locator =>
  sprintGroup(page).getByRole("group", { name: "Confirm delete sprint", exact: true });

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

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
// Picks a day through the date picker of a form: steps to its month, then presses the day.
async function chooseDate(page: Page, form: Locator, label: "Start date" | "End date", iso: string): Promise<void> {
  await form.getByRole("button", { name: new RegExp("^" + label) }).click();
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

test("E2E-01: only the owner reads sprints, the owner check comes first, and the list is read safely", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const other = await otherCookie();

  // (1)
  const before = fileText();
  const probes: [string, string, unknown?][] = [
    ["GET", SPRINTS],
    ["POST", SPRINTS, { name: "Secret Sprint", startDate: "2026-12-14", endDate: "2026-12-27" }],
    ["DELETE", SPRINTS + "?id=" + GONE],
  ];
  const texts: string[] = [];
  for (const [method, url, data] of probes) {
    const anon = await send(request, null, method, url, data);
    expect([anon.status, anon.json]).toEqual([401, { error: "not-signed-in" }]);
    texts.push(anon.text);
    const intruder = await send(request, other, method, url, data);
    expect([intruder.status, intruder.json]).toEqual([403, { error: "not-allowed" }]);
    texts.push(intruder.text);
  }
  for (const text of texts) {
    expect(text).not.toContain("Sprint");
    expect(text).not.toContain("taskId");
  }
  expect(fileText()).toBe(before);

  // (2)
  const empty = await send(request, owner, "GET", SPRINTS);
  expect(empty.status).toBe(200);
  expect(empty.text).toBe('{"sprints":[],"links":[]}');
  expect(empty.headers["cache-control"]).toContain("no-store");

  // (3)
  writeDbFile({
    task_sprints: [
      { id: S1, name: "Sprint 1", key: "sprint 1", startDate: "2026-12-14", endDate: "2026-12-27" },
      "not an object",
      { id: 5, name: "Bad id", startDate: "2026-01-01", endDate: "2026-01-02" },
      { id: "33333333-3333-4333-8333-333333333333", name: "Bad day", startDate: "2026-02-31", endDate: "2026-03-02" },
      { id: S2, name: "Sprint 2", startDate: "2026-12-28", endDate: "2026-12-28" },
    ],
    task_sprint_links: [
      { taskId: "t1", sprintId: S1 },
      { taskId: "t2", sprintId: "99999999-9999-4999-8999-999999999999" },
      "bad",
      { taskId: 3, sprintId: S1 },
    ],
  });
  const stored = await send(request, owner, "GET", SPRINTS);
  expect(stored.status).toBe(200);
  expect((stored.json as { sprints: unknown }).sprints).toEqual([
    { id: S2, name: "Sprint 2", startDate: "2026-12-28", endDate: "2026-12-28" },
    { id: S1, name: "Sprint 1", startDate: "2026-12-14", endDate: "2026-12-27" },
  ]);
  expect((stored.json as { links: unknown }).links).toEqual([{ taskId: "t1", sprintId: S1 }]);

  // (4)
  dbMark();
  const down = await send(request, owner, "GET", SPRINTS);
  expect([down.status, down.json]).toEqual([503, { error: "unavailable" }]);
  expect(down.text).not.toContain("ECONNREFUSED");
  expect(down.text).not.toContain("password");
  const check = await send(request, owner, "GET", CHECK);
  expect(check.status).toBe(200);
  dbUnmark();
  const back = await send(request, owner, "GET", SPRINTS);
  expect(back.status).toBe(200);

  // (5)
  const source = readSource("src/app/api/admin/tasks/sprints/route.ts");
  const names = [...source.matchAll(/^export (?:async function|function|const) (\w+)/gm)].map((m) => m[1]).sort();
  expect(names).toEqual(["DELETE", "GET", "POST", "dynamic"]);
  expect(source.indexOf("refusal(")).not.toBe(-1);
  expect(source.indexOf("service.")).not.toBe(-1);
  expect(source.indexOf("refusal(")).toBeLessThan(source.indexOf("service."));
});

test("E2E-02: the owner adds sprints, they list newest start first and are stored in creation order", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const A = await postSprint(request, owner, "Sprint 1", "2026-12-14", "2026-12-27");
  const B = await postSprint(request, owner, "  Sprint 2  ", "2026-12-28", "2026-12-28");
  const longName = "N".repeat(100);
  const N = await postSprint(request, owner, longName, "2025-01-01", "2025-01-31");
  const C = await postSprint(request, owner, "Overlap", "2026-12-20", "2026-12-30");
  const D = await postSprint(request, owner, "Tie B", "2026-12-14", "2026-12-14");

  const posted: [Reply, string, string, string][] = [
    [A, "Sprint 1", "2026-12-14", "2026-12-27"],
    [B, "Sprint 2", "2026-12-28", "2026-12-28"],
    [N, longName, "2025-01-01", "2025-01-31"],
    [C, "Overlap", "2026-12-20", "2026-12-30"],
    [D, "Tie B", "2026-12-14", "2026-12-14"],
  ];
  for (const [reply, name, startDate, endDate] of posted) {
    expect(reply.status).toBe(200);
    const sprint = sprintOf(reply);
    expect(Object.keys(sprint).sort()).toEqual(["endDate", "id", "name", "startDate"]);
    expect(sprint.id).toMatch(UUID);
    expect(sprint.name).toBe(name);
    expect(sprint.startDate).toBe(startDate);
    expect(sprint.endDate).toBe(endDate);
  }
  expect(sprintOf(B).name).toBe("Sprint 2");
  expect(sprintOf(N).name).toHaveLength(100);

  const list = await send(request, owner, "GET", SPRINTS);
  expect(list.status).toBe(200);
  expect(namesOf(list)).toEqual(["Sprint 2", "Overlap", "Sprint 1", "Tie B", longName]);
  expect((list.json as { links: unknown }).links).toEqual([]);
  for (const sprint of (list.json as { sprints: Sprint[] }).sprints) {
    expect(Object.keys(sprint).sort()).toEqual(["endDate", "id", "name", "startDate"]);
  }

  const storedList = listOf("task_sprints") as { name: string; key: string }[];
  expect(storedList.map((s) => s.name)).toEqual(["Sprint 1", "Sprint 2", longName, "Overlap", "Tie B"]);
  for (const s of storedList) expect(s.key).toBe(s.name.trim().toLowerCase());
});

test("E2E-03: a bad sprint is refused with its own problem and nothing is stored", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  await postSprint(request, owner, "Sprint 1", "2026-12-14", "2026-12-27");
  const before = (await send(request, owner, "GET", SPRINTS)).text;
  const days = { startDate: "2026-12-14", endDate: "2026-12-27" };
  const rows: [unknown, number, string][] = [
    [{ name: "   ", ...days }, 400, "name-required"],
    [{ name: "N".repeat(101), ...days }, 400, "name-too-long"],
    [{ name: "sprint 1", ...days }, 409, "duplicate"],
    [{ name: "  SPRINT 1  ", ...days }, 409, "duplicate"],
    [{ name: "A", startDate: "", endDate: "2026-12-27" }, 400, "start-required"],
    [{ name: "A", startDate: "2026-02-31", endDate: "2026-12-27" }, 400, "start-invalid"],
    [{ name: "A", startDate: "31 Feb 2026", endDate: "2026-12-27" }, 400, "start-invalid"],
    [{ name: "A", startDate: "2026-13-01", endDate: "2026-12-27" }, 400, "start-invalid"],
    [{ name: "A", startDate: "2026-12-14", endDate: "" }, 400, "end-required"],
    [{ name: "A", startDate: "2026-12-14", endDate: "2026-02-30" }, 400, "end-invalid"],
    [{ name: "A", startDate: "2026-12-14", endDate: "2026-12-13" }, 400, "end-before-start"],
    [{ name: "A\u0000B", ...days }, 400, "name-bad-character"],
    [{ name: "", startDate: "", endDate: "" }, 400, "name-required"],
    [{ name: "A", startDate: "2026-12-14" }, 400, "invalid"],
    [{ name: "A", ...days, colour: "red" }, 400, "invalid"],
    [{ name: 5, ...days }, 400, "invalid"],
    [{ name: "A", startDate: null, endDate: "2026-12-27" }, 400, "invalid"],
    [["A"], 400, "invalid"],
  ];
  for (const [body, status, error] of rows) {
    const reply = await send(request, owner, "POST", SPRINTS, body);
    expect([JSON.stringify(body), reply.status, reply.json]).toEqual([JSON.stringify(body), status, { error }]);
  }
  const raw = await send(request, owner, "POST", SPRINTS, undefined, "not json");
  expect([raw.status, raw.json]).toEqual([400, { error: "invalid" }]);

  const after = await send(request, owner, "GET", SPRINTS);
  expect(after.text).toBe(before);
  expect(namesOf(after)).toEqual(["Sprint 1"]);
  expect(listOf("task_sprints")).toHaveLength(1);
});

test("E2E-04: the owner deletes a sprint, a missing or bad id is refused and the name is free again", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const A = sprintOf(await postSprint(request, owner, "Sprint 1", "2026-12-14", "2026-12-27"));
  await postSprint(request, owner, "Sprint 2", "2026-12-28", "2027-01-10");

  // (1)
  const first = await send(request, owner, "DELETE", SPRINTS + "?id=" + A.id);
  expect([first.status, first.json]).toEqual([200, { deleted: true }]);
  const list = await send(request, owner, "GET", SPRINTS);
  expect(namesOf(list)).toEqual(["Sprint 2"]);
  const stored = listOf("task_sprints") as { id: string }[];
  expect(stored).toHaveLength(1);
  expect(stored.some((s) => s.id === A.id)).toBe(false);

  // (2)
  const again = await send(request, owner, "DELETE", SPRINTS + "?id=" + A.id);
  expect([again.status, again.json]).toEqual([404, { error: "not-found" }]);

  // (3)
  const noId = await send(request, owner, "DELETE", SPRINTS);
  expect([noId.status, noId.json]).toEqual([400, { error: "invalid" }]);
  const badId = await send(request, owner, "DELETE", SPRINTS + "?id=not-an-id");
  expect([badId.status, badId.json]).toEqual([400, { error: "invalid" }]);
  const gone = await send(request, owner, "DELETE", SPRINTS + "?id=" + GONE);
  expect([gone.status, gone.json]).toEqual([404, { error: "not-found" }]);
  expect(namesOf(await send(request, owner, "GET", SPRINTS))).toEqual(["Sprint 2"]);

  // (4)
  const reuse = await postSprint(request, owner, "Sprint 1", "2026-12-14", "2026-12-27");
  expect(reuse.status).toBe(200);
});

test("E2E-05: a task is saved with its sprint or not at all, and a missing sprint writes nothing", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const other = await otherCookie();
  const ids = await columnIds(request, owner);
  const TODO = ids.TODO;
  const s1 = sprintOf(await postSprint(request, owner, "Sprint 1", "2026-12-14", "2026-12-27"));
  const s2 = sprintOf(await postSprint(request, owner, "Sprint 2", "2026-12-28", "2027-01-10"));

  // (1)
  const postR = await send(request, owner, "POST", API, taskBody(TODO, "Renew passport", { sprintId: s1.id }));
  expect(postR.status).toBe(200);
  const R = taskOf(postR);
  expect(Object.keys(R).sort()).toEqual(EIGHT_KEYS);
  const W = await postTaskIn(request, owner, TODO, "Water the pothos");
  expect((await getSprints(request, owner)).links).toEqual([{ taskId: R.id, sprintId: s1.id }]);

  // (2)
  const keep = await putTask(request, owner, R.id, "Renew passport");
  expect(keep.status).toBe(200);
  expect(Object.keys(taskOf(keep)).sort()).toEqual(EIGHT_KEYS);
  expect((await getSprints(request, owner)).links).toEqual([{ taskId: R.id, sprintId: s1.id }]);

  // (3)
  await putTask(request, owner, R.id, "Renew passport", { sprintId: s2.id });
  expect((await getSprints(request, owner)).links).toEqual([{ taskId: R.id, sprintId: s2.id }]);

  // (4)
  await putTask(request, owner, W.id, "Water the pothos", { sprintId: s1.id });
  const four = byTaskId((await getSprints(request, owner)).links);
  expect(four).toEqual(byTaskId([{ taskId: R.id, sprintId: s2.id }, { taskId: W.id, sprintId: s1.id }]));

  // (5)
  const clear1 = await putTask(request, owner, R.id, "Renew passport", { sprintId: null });
  const clear2 = await putTask(request, owner, R.id, "Renew passport", { sprintId: null });
  expect([clear1.status, clear2.status]).toEqual([200, 200]);
  expect((await getSprints(request, owner)).links).toEqual([{ taskId: W.id, sprintId: s1.id }]);

  // (6)
  const tasksBefore = tasksOf(await send(request, owner, "GET", API));
  const linksBefore = (await getSprints(request, owner)).links;
  const answers: [number, unknown][] = [];
  for (const value of ["", 5, ["x"], "not-an-id", true]) {
    const add = await send(request, owner, "POST", API, taskBody(TODO, "Bad", { sprintId: value }));
    answers.push([add.status, add.json]);
    const change = await putTask(request, owner, W.id, "Water the pothos", { sprintId: value });
    answers.push([change.status, change.json]);
  }
  expect(answers).toHaveLength(10);
  for (const answer of answers) expect(answer).toEqual([400, { error: "invalid" }]);
  expect(tasksOf(await send(request, owner, "GET", API))).toEqual(tasksBefore);
  expect((await getSprints(request, owner)).links).toEqual(linksBefore);

  // (7)
  const ghost = await send(request, owner, "POST", API, taskBody(TODO, "Ghost", { sprintId: GONE }));
  expect([ghost.status, ghost.json]).toEqual([404, { error: "sprint-not-found" }]);
  const changed = await putTask(request, owner, W.id, "Changed", { sprintId: GONE });
  expect([changed.status, changed.json]).toEqual([404, { error: "sprint-not-found" }]);
  const afterTasks = tasksOf(await send(request, owner, "GET", API));
  expect(afterTasks.some((t) => t.title === "Ghost")).toBe(false);
  expect(afterTasks.find((t) => t.id === W.id)?.title).toBe("Water the pothos");
  expect((await getSprints(request, owner)).links).toEqual([{ taskId: W.id, sprintId: s1.id }]);

  // (8)
  const nobody = await putTask(request, owner, GONE, "Nobody", { sprintId: s1.id });
  expect([nobody.status, nobody.json]).toEqual([404, { error: "not-found" }]);
  expect(dbSprintLinks().some((l) => l.taskId === GONE)).toBe(false);

  // (9)
  const Q = await postTaskIn(request, owner, TODO, "Both", { points: 3, repeats: "weekly", sprintId: s1.id });
  expect(Q.points).toBe(3);
  expect((await getSprints(request, owner)).links).toContainEqual({ taskId: Q.id, sprintId: s1.id });
  const extra = await send(request, owner, "POST", API, taskBody(TODO, "Extra", { sprintId: s1.id, finishedOn: null }));
  expect([extra.status, extra.json]).toEqual([400, { error: "invalid" }]);

  // (10)
  const fileBefore = fileText();
  const intruderBody = taskBody(TODO, "Intruder", { sprintId: s1.id });
  const intruderPut = { title: "Water the pothos", description: "", priority: "medium", dueDate: null, sprintId: s2.id };
  const anonAdd = await send(request, null, "POST", API, intruderBody);
  const anonPut = await send(request, null, "PUT", API + "?id=" + W.id, intruderPut);
  const otherAdd = await send(request, other, "POST", API, intruderBody);
  const otherPut = await send(request, other, "PUT", API + "?id=" + W.id, intruderPut);
  for (const reply of [anonAdd, anonPut]) expect([reply.status, reply.json]).toEqual([401, { error: "not-signed-in" }]);
  for (const reply of [otherAdd, otherPut]) expect([reply.status, reply.json]).toEqual([403, { error: "not-allowed" }]);
  for (const reply of [anonAdd, anonPut, otherAdd, otherPut]) expect(reply.text).not.toContain("Intruder");
  expect(fileText()).toBe(fileBefore);
});

test("E2E-06: a sprint outlives its finished and copied tasks, and a deleted task or sprint leaves nothing behind", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await boardIds(request, owner);
  dbSetClock("2026-03-10T04:00:00.000Z");
  const s1 = sprintOf(await postSprint(request, owner, "Sprint 1", "2026-12-14", "2026-12-27"));
  const R = await postTaskIn(request, owner, ids.TODO, "Renew passport", { sprintId: s1.id });
  const F = await postTaskIn(request, owner, ids.TODO, "Book flights", { sprintId: s1.id });
  const P = await postTaskIn(request, owner, ids.TODO, "Water the pothos", { dueDate: "2026-03-10", repeats: "weekly", sprintId: s1.id });

  // (1)
  const M = await moveTo(request, owner, P.id, ids.DONE);
  expect(M.status).toBe(200);
  const moved = tasksOf(M);
  expect(moved).toHaveLength(4);
  const copy = moved[moved.length - 1];
  expect(copy.title).toBe("Water the pothos");
  expect(copy.columnId).toBe(ids.TODO);
  expect(copy.id).not.toBe(P.id);
  expect(Object.keys(copy).sort()).toEqual(EIGHT_KEYS);
  const afterMove = (await getSprints(request, owner)).links;
  expect(afterMove).toHaveLength(3);
  expect(afterMove).toContainEqual({ taskId: P.id, sprintId: s1.id });
  expect(afterMove).toContainEqual({ taskId: R.id, sprintId: s1.id });
  expect(afterMove).toContainEqual({ taskId: F.id, sprintId: s1.id });
  expect(afterMove.some((l) => l.taskId === copy.id)).toBe(false);

  // (2)
  const tasksBefore = tasksOf(await send(request, owner, "GET", API));
  const del = await send(request, owner, "DELETE", SPRINTS + "?id=" + s1.id);
  expect(del.status).toBe(200);
  expect(tasksOf(await send(request, owner, "GET", API))).toEqual(tasksBefore);
  const afterDelete = await getSprints(request, owner);
  expect(afterDelete.links).toEqual([]);
  expect(afterDelete.sprints).toEqual([]);
  expect(dbSprintLinks().some((l) => l.sprintId === s1.id)).toBe(false);

  // (3)
  const s2 = sprintOf(await postSprint(request, owner, "Sprint 2", "2026-12-28", "2027-01-10"));
  const X = await postTaskIn(request, owner, ids.TODO, "Doomed", { sprintId: s2.id });
  const delX = await send(request, owner, "DELETE", API + "?id=" + X.id);
  expect(delX.status).toBe(200);
  expect(dbSprintLinks().some((l) => l.taskId === X.id)).toBe(false);

  // (4)
  const Y = await postTaskIn(request, owner, ids.TODO, "Finished soon", { sprintId: s2.id });
  expect((await moveTo(request, owner, Y.id, ids.DONE)).status).toBe(200);
  expect((await getSprints(request, owner)).links).toContainEqual({ taskId: Y.id, sprintId: s2.id });
  const finished = tasksOf(await send(request, owner, "GET", API)).find((t) => t.id === Y.id);
  expect(finished?.finishedOn).not.toBeNull();

  // (5)
  const gone = await putTask(request, owner, R.id, "Renew passport", { sprintId: s1.id });
  expect([gone.status, gone.json]).toEqual([404, { error: "sprint-not-found" }]);
});

const SPRINT_ROUTE = /\/api\/admin\/tasks\/sprints\/$/;
const dateButton = (form: Locator, label: "Start date" | "End date"): Locator =>
  form.getByRole("button", { name: new RegExp("^" + label) });

test("E2E-07: the owner adds a sprint from the panel, once, and it is listed and kept", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  try {
    await openTasks(page, 1280);
    const posts: string[] = [];
    page.on("request", (r) => {
      if (r.method() === "POST" && r.url().endsWith("/api/admin/tasks/sprints/")) posts.push(r.url());
    });

    // (1)
    await expect(sprintGroup(page).getByText("No sprints yet.", { exact: true })).toBeVisible();
    await expect(sprintItems(page)).toHaveCount(0);

    // (2)
    await btn(sprintGroup(page), "Add sprint").click();
    await expect(sprintForm(page)).toBeVisible();
    const name = sprintForm(page).getByLabel("Sprint name", { exact: true });
    await name.fill("Sprint 1");
    await chooseDate(page, sprintForm(page), "Start date", "2026-12-14");
    await chooseDate(page, sprintForm(page), "End date", "2026-12-27");

    // (3)
    await page.route(SPRINT_ROUTE, async (route) => {
      if (route.request().method() === "POST") await new Promise((resolve) => setTimeout(resolve, 700));
      await route.continue();
    });
    await name.focus();
    await name.press("Enter");
    await name.press("Enter");

    // (4)
    await expect(statusOf(page, "Sprint added")).toBeVisible();
    expect(posts).toHaveLength(1);
    await expect(sprintForm(page)).toHaveCount(0);
    await expect(sprintItems(page)).toHaveCount(1);
    await expect(sprintItems(page).first()).toContainText("Sprint 1");
    await expect(sprintItems(page).first()).toContainText("14 Dec 2026 to 27 Dec 2026");
    await expect(sprintGroup(page).getByText("No sprints yet.", { exact: true })).toHaveCount(0);

    // (5)
    const { sprints } = await getSprints(request, owner);
    expect(sprints).toHaveLength(1);
    expect({ name: sprints[0].name, startDate: sprints[0].startDate, endDate: sprints[0].endDate }).toEqual({
      name: "Sprint 1",
      startDate: "2026-12-14",
      endDate: "2026-12-27",
    });

    // (6)
    await reopen(page);
    await expect(sprintItems(page)).toHaveCount(1);
    await expect(sprintItems(page).first()).toContainText("Sprint 1");
    await expect(sprintItems(page).first()).toContainText("14 Dec 2026 to 27 Dec 2026");
  } finally {
    await context.close();
  }
});

test("E2E-08: each sprint problem shows its own message and keeps what was typed", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  expect((await postSprint(request, owner, "Sprint 1", "2026-12-14", "2026-12-27")).status).toBe(200);
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  try {
    await openTasks(page, 1280);
    const posts: string[] = [];
    page.on("request", (r) => {
      if (r.method() === "POST" && r.url().endsWith("/api/admin/tasks/sprints/")) posts.push(r.url());
    });
    const form = sprintForm(page);
    const msg = (text: string): Locator => form.getByText(text, { exact: true });
    const nameField = form.getByLabel("Sprint name", { exact: true });
    const save = (): Promise<void> => btn(form, "Save sprint").click();

    await expect(sprintItems(page)).toHaveCount(1);
    await btn(sprintGroup(page), "Add sprint").click();
    await expect(form).toBeVisible();
    await chooseDate(page, form, "Start date", "2026-12-14");
    await chooseDate(page, form, "End date", "2026-12-27");

    // (a)
    await nameField.fill("   ");
    await save();
    await expect(msg("A sprint needs a name.")).toBeVisible();
    await expect(form).toBeVisible();
    await expect(nameField).toHaveValue("   ");
    await expect(dateButton(form, "Start date")).toContainText("14 Dec 2026");
    await expect(dateButton(form, "End date")).toContainText("27 Dec 2026");
    await expect(sprintItems(page)).toHaveCount(1);

    // (b)
    const long = "N".repeat(101);
    await nameField.fill(long);
    await save();
    await expect(msg("A sprint name can have at most 100 characters.")).toBeVisible();
    await expect(form).toBeVisible();
    await expect(nameField).toHaveValue(long);
    expect((await nameField.inputValue()).length).toBe(101);
    await expect(dateButton(form, "Start date")).toContainText("14 Dec 2026");
    await expect(dateButton(form, "End date")).toContainText("27 Dec 2026");
    await expect(sprintItems(page)).toHaveCount(1);

    // (c)
    await nameField.fill("sprint 1");
    await save();
    await expect(msg("A sprint with this name already exists.")).toBeVisible();
    await expect(form).toBeVisible();
    await expect(nameField).toHaveValue("sprint 1");
    await expect(dateButton(form, "Start date")).toContainText("14 Dec 2026");
    await expect(dateButton(form, "End date")).toContainText("27 Dec 2026");
    await expect(sprintItems(page)).toHaveCount(1);

    // (d)
    await nameField.fill("Sprint 3");
    await chooseDate(page, form, "End date", "2026-12-13");
    await save();
    await expect(msg("The end date cannot be before the start date.")).toBeVisible();
    await expect(form).toBeVisible();
    await expect(nameField).toHaveValue("Sprint 3");
    await expect(dateButton(form, "Start date")).toContainText("14 Dec 2026");
    await expect(dateButton(form, "End date")).toContainText("13 Dec 2026");
    await expect(sprintItems(page)).toHaveCount(1);

    // (e)
    await nameField.fill("Sprint 4");
    await chooseDate(page, form, "End date", "2026-12-27");
    await page.route(SPRINT_ROUTE, (route) =>
      route.request().method() === "POST"
        ? route.fulfill({ status: 400, contentType: "application/json", body: '{"error":"start-invalid"}' })
        : route.continue(),
    );
    await save();
    await expect(msg("Choose a real date for the start date.")).toBeVisible();
    await page.unroute(SPRINT_ROUTE);
    await expect(form).toBeVisible();
    await expect(nameField).toHaveValue("Sprint 4");
    await expect(dateButton(form, "Start date")).toContainText("14 Dec 2026");
    await expect(dateButton(form, "End date")).toContainText("27 Dec 2026");
    await expect(sprintItems(page)).toHaveCount(1);

    // (f)
    await btn(form, "Cancel").click();
    await expect(form).toHaveCount(0);
    await btn(sprintGroup(page), "Add sprint").click();
    await expect(form).toBeVisible();
    await nameField.fill("Sprint 5");
    await chooseDate(page, form, "End date", "2026-12-27");
    await save();
    await expect(msg("Choose a start date.")).toBeVisible();
    await expect(form).toBeVisible();
    await expect(nameField).toHaveValue("Sprint 5");
    await expect(dateButton(form, "End date")).toContainText("27 Dec 2026");
    await expect(sprintItems(page)).toHaveCount(1);

    // (g)
    await btn(form, "Cancel").click();
    await expect(form).toHaveCount(0);
    await btn(sprintGroup(page), "Add sprint").click();
    await expect(form).toBeVisible();
    await nameField.fill("Sprint 6");
    await chooseDate(page, form, "Start date", "2026-12-14");
    await save();
    await expect(msg("Choose an end date.")).toBeVisible();
    await expect(form).toBeVisible();
    await expect(nameField).toHaveValue("Sprint 6");
    await expect(dateButton(form, "Start date")).toContainText("14 Dec 2026");
    await expect(sprintItems(page)).toHaveCount(1);

    expect(posts).toHaveLength(1);
    expect(namesOf(await send(request, owner, "GET", SPRINTS))).toEqual(["Sprint 1"]);
  } finally {
    await context.close();
  }
});

test("E2E-09: a failed sprint save keeps the typed values and a retry stores one sprint", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  try {
    await openTasks(page, 1280);
    await btn(sprintGroup(page), "Add sprint").click();
    await expect(sprintForm(page)).toBeVisible();
    const name = sprintForm(page).getByLabel("Sprint name", { exact: true });
    await name.fill("Sprint 1");
    await chooseDate(page, sprintForm(page), "Start date", "2026-12-14");
    await chooseDate(page, sprintForm(page), "End date", "2026-12-27");

    dbMark();
    await btn(sprintForm(page), "Save sprint").click();
    await expect(sprintForm(page).getByText("The sprint could not be saved. Try again.", { exact: true })).toBeVisible();
    await expect(sprintForm(page)).toBeVisible();
    await expect(name).toHaveValue("Sprint 1");
    await expect(dateButton(sprintForm(page), "Start date")).toContainText("14 Dec 2026");
    await expect(dateButton(sprintForm(page), "End date")).toContainText("27 Dec 2026");
    await expect(sprintItems(page)).toHaveCount(0);
    await expect(sprintGroup(page).getByText("No sprints yet.", { exact: true })).toBeVisible();

    dbUnmark();
    await btn(sprintForm(page), "Save sprint").click();
    await expect(statusOf(page, "Sprint added")).toBeVisible();
    await expect(sprintItems(page)).toHaveCount(1);
    const { sprints } = await getSprints(request, owner);
    expect(sprints.map((s) => s.name)).toEqual(["Sprint 1"]);
  } finally {
    await context.close();
  }
});

test("E2E-10: a sprint is deleted only after its confirmation, a failure keeps it, and focus returns", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  expect((await postSprint(request, owner, "Sprint 1", "2026-12-14", "2026-12-27")).status).toBe(200);
  expect((await postSprint(request, owner, "Sprint 2", "2026-12-28", "2027-01-10")).status).toBe(200);
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  try {
    await openTasks(page, 1280);
    const item = (name: string): Locator => sprintItems(page).filter({ hasText: name });
    await expect(sprintItems(page)).toHaveCount(2);

    // (1)
    await btn(item("Sprint 1"), "Delete").click();
    await expect(sprintConfirm(page).locator("p").first()).toHaveText(
      'Delete the sprint "Sprint 1"? It holds no tasks. The tasks stay on the board; only the sprint is removed.',
    );
    await btn(sprintConfirm(page), "Cancel").click();
    await expect(sprintConfirm(page)).toHaveCount(0);
    await expect(sprintItems(page)).toHaveCount(2);
    expect(namesOf(await send(request, owner, "GET", SPRINTS)).sort()).toEqual(["Sprint 1", "Sprint 2"]);

    // (2)
    await btn(item("Sprint 1"), "Delete").click();
    await expect(sprintConfirm(page)).toBeVisible();
    await page.route(/\/api\/admin\/tasks\/sprints\/\?id=/, (route) => route.abort());
    await btn(sprintConfirm(page), "Confirm delete sprint").click();
    await expect(sprintConfirm(page)).toContainText("The sprint could not be deleted. Try again.");
    await page.unroute(/\/api\/admin\/tasks\/sprints\/\?id=/);
    await expect(sprintConfirm(page)).toBeVisible();
    await expect(sprintItems(page)).toHaveCount(2);
    expect(namesOf(await send(request, owner, "GET", SPRINTS)).sort()).toEqual(["Sprint 1", "Sprint 2"]);

    // (3)
    await btn(sprintConfirm(page), "Confirm delete sprint").click();
    await expect(statusOf(page, "Sprint deleted")).toBeVisible();
    await expect(sprintItems(page)).toHaveCount(1);
    await expect(sprintItems(page).first()).toContainText("Sprint 2");
    expect(namesOf(await send(request, owner, "GET", SPRINTS))).toEqual(["Sprint 2"]);

    // (4)
    await reopen(page);
    await expect(sprintItems(page)).toHaveCount(1);
    await btn(item("Sprint 2"), "Delete").click();
    await btn(sprintConfirm(page), "Confirm delete sprint").click();
    await expect(sprintGroup(page).getByText("No sprints yet.", { exact: true })).toBeVisible();
    await expect(btn(sprintGroup(page), "Add sprint")).toBeFocused();
  } finally {
    await context.close();
  }
});

const TODO_COLUMN = "To do";
const columnsList = (page: Page): Locator => screenOf(page).getByRole("list", { name: "Columns" });
const itemOf = (page: Page, name: string): Locator =>
  columnsList(page).getByRole("listitem").filter({ has: page.getByRole("heading", { level: 3, name, exact: true }) });
const tasksIn = (page: Page, column: string): Locator => itemOf(page, column).getByRole("list", { name: `Tasks in ${column}` });
const cardButtons = (page: Page, column: string): Locator => tasksIn(page, column).getByRole("button");
const cardsIn = (page: Page, column: string): Locator => tasksIn(page, column).getByRole("listitem");
const cardOf = (page: Page, column: string, title: string): Locator => cardsIn(page, column).filter({ hasText: title });
const detailsOf = (page: Page, column: string): Locator => itemOf(page, column).getByRole("group", { name: "Task details" });
const pointsOf = (page: Page, column: string): Locator => itemOf(page, column).getByRole("group", { name: `Points in ${column}` });
const viewSelect = (page: Page): Locator => screenOf(page).getByLabel("Show sprint", { exact: true });
const viewNote = (page: Page, text: string): Locator => screenOf(page).getByText(text, { exact: true });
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

test("E2E-12: the selector filters the board to one sprint, keeps all columns and stores nothing", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  const TODO = ids.TODO;
  const s1 = sprintOf(await postSprint(request, owner, "Sprint 1", "2026-12-14", "2026-12-27"));
  await postSprint(request, owner, "Sprint 2", "2026-12-28", "2027-01-10");
  await postTaskIn(request, owner, TODO, "Renew passport", { points: 3, sprintId: s1.id });
  await postTaskIn(request, owner, TODO, "Water the pothos", { points: 2 });
  const before = tasksOf(await send(request, owner, "GET", API));
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  try {
    await openTasks(page, 1280);

    // (0)
    await expect(viewSelect(page).locator("option")).toHaveText(["All tasks", "Sprint 2", "Sprint 1"]);
    await expect(viewSelect(page)).toHaveValue("");
    await expect(viewNote(page, "Showing all tasks.")).toBeVisible();
    await expect(cardButtons(page, "To do")).toHaveText(["Renew passport", "Water the pothos"].map((t) => new RegExp(t)));
    await expect(pointsOf(page, "To do")).toHaveText("5 points");

    // (1)
    await viewSelect(page).selectOption({ label: "Sprint 1" });
    await expect(viewNote(page, "Showing Sprint 1")).toBeVisible();
    await expect(cardButtons(page, "To do")).toHaveCount(1);
    await expect(cardButtons(page, "To do").first()).toContainText("Renew passport");
    await expect(pointsOf(page, "To do")).toHaveText("3 points");
    await expect(columnsList(page).getByRole("heading", { level: 3 })).toHaveText(["To do", "In progress", "Done"]);

    // (2)
    await viewSelect(page).selectOption({ label: "Sprint 2" });
    await expect(viewNote(page, "No tasks in this sprint.")).toBeVisible();
    await expect(viewNote(page, "Showing Sprint 2")).toHaveCount(0);
    await expect(tasksIn(page, "To do")).toHaveCount(0);
    await expect(itemOf(page, "To do").getByText("No tasks here.", { exact: true })).toHaveCount(1);
    await expect(pointsOf(page, "To do")).toHaveText("0 points");
    await expect(columnsList(page).getByRole("heading", { level: 3 })).toHaveText(["To do", "In progress", "Done"]);

    // (3)
    await viewSelect(page).selectOption({ label: "All tasks" });
    await expect(viewNote(page, "Showing all tasks.")).toBeVisible();
    await expect(cardButtons(page, "To do")).toHaveCount(2);
    await expect(cardButtons(page, "To do").nth(0)).toContainText("Renew passport");
    await expect(cardButtons(page, "To do").nth(1)).toContainText("Water the pothos");

    // (4)
    await viewSelect(page).selectOption({ label: "Sprint 1" });
    await expect(viewNote(page, "Showing Sprint 1")).toBeVisible();
    await reopen(page);
    await expect(viewSelect(page)).toHaveValue("");
    await expect(viewNote(page, "Showing all tasks.")).toBeVisible();
    await expect(cardButtons(page, "To do")).toHaveCount(2);

    // (5)
    expect(tasksOf(await send(request, owner, "GET", API))).toEqual(before);
  } finally {
    await context.close();
  }
});

test("E2E-14: a move made while a sprint is shown never reorders a hidden task", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  const TODO = ids.TODO;
  const PROG = ids.PROG;
  const s1 = sprintOf(await postSprint(request, owner, "Sprint 1", "2026-12-14", "2026-12-27"));
  await postTaskIn(request, owner, TODO, "Alpha");
  await postTaskIn(request, owner, TODO, "Bravo", { sprintId: s1.id });
  await postTaskIn(request, owner, TODO, "Charlie", { sprintId: s1.id });
  await postTaskIn(request, owner, TODO, "Delta");
  const order = async (column: string): Promise<string[]> =>
    tasksOf(await send(request, owner, "GET", API))
      .filter((t) => t.columnId === column)
      .map((t) => t.title);
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  try {
    await openTasks(page, 1280);
    await viewSelect(page).selectOption({ label: "Sprint 1" });

    // (0)
    await expect(cardButtons(page, "To do")).toHaveCount(2);
    await expect(cardButtons(page, "To do").nth(0)).toContainText("Bravo");
    await expect(cardButtons(page, "To do").nth(1)).toContainText("Charlie");

    // (1)
    await openCard(page, "Charlie");
    await btn(moveGroupOf(page, "To do"), "Move up").click();
    await expect.poll(() => order(TODO)).toEqual(["Alpha", "Charlie", "Bravo", "Delta"]);
    await closeOpenTask(page);
    await expect(detailsOf(page, "To do")).toHaveCount(0);
    await expect(cardButtons(page, "To do").nth(0)).toContainText("Charlie");
    await expect(cardButtons(page, "To do").nth(1)).toContainText("Bravo");

    // (2)
    await openCard(page, "Charlie");
    await btn(moveGroupOf(page, "To do"), "Move down").click();
    await expect.poll(() => order(TODO)).toEqual(["Alpha", "Bravo", "Charlie", "Delta"]);
    await closeOpenTask(page);
    await expect(detailsOf(page, "To do")).toHaveCount(0);

    // (3)
    await openCard(page, "Bravo");
    await btn(moveGroupOf(page, "To do"), "Move to").click();
    await btn(columnGroupOf(page, "To do"), "In progress").click();
    await expect.poll(() => order(TODO)).toEqual(["Alpha", "Charlie", "Delta"]);
    expect(await order(PROG)).toEqual(["Bravo"]);
  } finally {
    await context.close();
  }
});

test("E2E-15: deleting a sprint keeps its tasks, shows the count in the question and resets the view", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  const s1 = sprintOf(await postSprint(request, owner, "Sprint 1", "2026-12-14", "2026-12-27"));
  await postTaskIn(request, owner, ids.TODO, "Renew passport", { sprintId: s1.id });
  await postTaskIn(request, owner, ids.TODO, "Water the pothos");
  await postTaskIn(request, owner, ids.PROG, "Book flights", { sprintId: s1.id });
  const before = tasksOf(await send(request, owner, "GET", API));
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  try {
    await openTasks(page, 1280);

    // (1)
    await btn(sprintItems(page).filter({ hasText: "Sprint 1" }), "Delete").click();
    await expect(sprintConfirm(page).locator("p").first()).toHaveText(
      'Delete the sprint "Sprint 1"? It holds 2 tasks. The tasks stay on the board; only the sprint is removed.',
    );
    await btn(sprintConfirm(page), "Cancel").click();
    await expect(sprintItems(page)).toHaveCount(1);
    await expect(cardOf(page, "To do", "Renew passport").getByText("Sprint: Sprint 1", { exact: true })).toHaveCount(1);
    await expect(cardOf(page, "In progress", "Book flights").getByText("Sprint: Sprint 1", { exact: true })).toHaveCount(1);

    // (2)
    await viewSelect(page).selectOption({ label: "Sprint 1" });
    await btn(sprintItems(page).filter({ hasText: "Sprint 1" }), "Delete").click();
    await btn(sprintConfirm(page), "Confirm delete sprint").click();
    await expect(statusOf(page, "Sprint deleted")).toBeVisible();
    await expect(viewSelect(page)).toHaveValue("");
    await expect(viewNote(page, "Showing all tasks.")).toBeVisible();
    await expect(sprintGroup(page).getByText("No sprints yet.", { exact: true })).toBeVisible();
    await expect(btn(sprintGroup(page), "Add sprint")).toBeFocused();

    // (3)
    const board = async (): Promise<void> => {
      await expect(cardButtons(page, "To do")).toHaveCount(2);
      await expect(cardButtons(page, "To do").nth(0)).toContainText("Renew passport");
      await expect(cardButtons(page, "To do").nth(1)).toContainText("Water the pothos");
      await expect(cardButtons(page, "In progress")).toHaveCount(1);
      await expect(cardButtons(page, "In progress").first()).toContainText("Book flights");
      await expect(screenOf(page).getByText(/^Sprint: /)).toHaveCount(0);
    };
    await board();
    await reopen(page);
    await board();
    expect(tasksOf(await send(request, owner, "GET", API))).toEqual(before);
    const after = await getSprints(request, owner);
    expect(after.links).toEqual([]);
    expect(after.sprints).toEqual([]);
  } finally {
    await context.close();
  }
});

test("E2E-16: a recurring copy is in no sprint while the finished original keeps its sprint", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await boardIds(request, owner);
  dbSetClock("2026-03-10T04:00:00.000Z");
  const s1 = sprintOf(await postSprint(request, owner, "Sprint 1", "2026-12-14", "2026-12-27"));
  const w = await postTaskIn(request, owner, ids.TODO, "Water the pothos", { dueDate: "2026-03-10", repeats: "weekly", sprintId: s1.id });
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  try {
    await openTasks(page, 1280);

    // (1)
    await moveVia(page, "To do", "Water the pothos", "Done");
    await expect(statusOf(page, "Task moved")).toBeVisible();

    // (2)
    await expect(cardOf(page, "Done", "Water the pothos").getByText("Sprint: Sprint 1", { exact: true })).toHaveCount(1);
    await expect(cardOf(page, "To do", "Water the pothos")).toHaveCount(1);
    await expect(cardOf(page, "To do", "Water the pothos").getByText(/^Sprint: /)).toHaveCount(0);

    // (3)
    await viewSelect(page).selectOption({ label: "Sprint 1" });
    await expect(cardOf(page, "Done", "Water the pothos")).toHaveCount(1);
    await expect(tasksIn(page, "To do")).toHaveCount(0);
    await expect(viewNote(page, "Showing Sprint 1")).toBeVisible();

    // (4)
    await reopen(page);
    await expect(cardOf(page, "To do", "Water the pothos")).toHaveCount(1);
    await expect(cardOf(page, "To do", "Water the pothos").getByText(/^Sprint: /)).toHaveCount(0);
    await expect(cardOf(page, "Done", "Water the pothos").getByText("Sprint: Sprint 1", { exact: true })).toHaveCount(1);
    const after = await getSprints(request, owner);
    expect(after.links).toEqual([{ taskId: w.id, sprintId: s1.id }]);
    const all = tasksOf(await send(request, owner, "GET", API));
    expect(all.filter((t) => t.title === "Water the pothos")).toHaveLength(2);
  } finally {
    await context.close();
  }
});

const formOf = (page: Page, label: "New task" | "Change task"): Locator =>
  label === "New task" ? page.getByRole("dialog", { name: "Add task", exact: true }) : screenOf(page).getByRole("form", { name: label });
const taskSprintSelect = (form: Locator): Locator => form.getByLabel("Sprint", { exact: true });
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

test("E2E-11: the task form has a Sprint field and saving it puts the sprint on the card and in the store", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  const renew = await postTaskIn(request, owner, ids.TODO, "Renew passport");
  await postTaskIn(request, owner, ids.TODO, "Water the pothos");
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  try {
    await openTasks(page, 1280);

    // (1)
    await expect(viewSelect(page).locator("option")).toHaveText(["All tasks"]);
    await expect(sprintGroup(page).getByText("No sprints yet.", { exact: true })).toBeVisible();

    // (2)
    await btn(sprintGroup(page), "Add sprint").click();
    await expect(sprintForm(page)).toBeVisible();
    await sprintForm(page).getByLabel("Sprint name", { exact: true }).fill("Sprint 1");
    await chooseDate(page, sprintForm(page), "Start date", "2026-12-14");
    await chooseDate(page, sprintForm(page), "End date", "2026-12-27");
    await btn(sprintForm(page), "Save sprint").click();
    await expect(statusOf(page, "Sprint added")).toBeVisible();

    // (3)
    await openCard(page, "Renew passport");
    await btn(detailsOf(page, "To do"), "Edit task").click();
    const field = taskSprintSelect(formOf(page, "Change task"));
    await expect(field).toBeVisible();
    await expect(field).toHaveValue("");
    await expect(field.locator("option")).toHaveText(["No sprint", "Sprint 1"]);
    await field.selectOption({ label: "Sprint 1" });
    await btn(formOf(page, "Change task"), "Save task").click();
    await expect(statusOf(page, "Task saved")).toBeVisible();

    // (4)
    await expect(cardOf(page, "To do", "Renew passport").getByText("Sprint: Sprint 1", { exact: true })).toHaveCount(1);
    await expect(cardOf(page, "To do", "Water the pothos").getByText(/^Sprint: /)).toHaveCount(0);

    // (5)
    await reopen(page);
    await expect(cardOf(page, "To do", "Renew passport").getByText("Sprint: Sprint 1", { exact: true })).toHaveCount(1);
    await expect(cardOf(page, "To do", "Water the pothos").getByText(/^Sprint: /)).toHaveCount(0);
    const { sprints, links } = await getSprints(request, owner);
    expect(links).toEqual([{ taskId: renew.id, sprintId: sprints[0].id }]);
  } finally {
    await context.close();
  }
});

test("E2E-13: a new task starts in the shown sprint and a save sends the sprint only when it changed", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  const s1 = sprintOf(await postSprint(request, owner, "Sprint 1", "2026-12-14", "2026-12-27"));
  const s2 = sprintOf(await postSprint(request, owner, "Sprint 2", "2026-12-28", "2027-01-10"));
  const renew = await postTaskIn(request, owner, ids.TODO, "Renew passport", { sprintId: s1.id });
  const water = await postTaskIn(request, owner, ids.TODO, "Water the pothos");
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  try {
    await openTasks(page, 1280);
    const bodies: Array<{ method: string; body: Record<string, unknown> }> = [];
    await page.route(/\/api\/admin\/tasks\/(\?id=.*)?$/, async (route) => {
      const r = route.request();
      if (r.method() === "POST" || r.method() === "PUT") bodies.push({ method: r.method(), body: r.postDataJSON() as Record<string, unknown> });
      await route.continue();
    });

    // (1)
    await viewSelect(page).selectOption({ label: "Sprint 1" });
    await btn(itemOf(page, "To do"), "Add task").click();
    await expect(taskSprintSelect(formOf(page, "New task"))).toHaveValue(s1.id);
    await formOf(page, "New task").getByLabel("Title", { exact: true }).fill("Pack suitcase");
    await btn(formOf(page, "New task"), "Save task").click();
    await expect(statusOf(page, "Task added")).toBeVisible();
    await expect(cardOf(page, "To do", "Pack suitcase").getByText("Sprint: Sprint 1", { exact: true })).toHaveCount(1);
    expect(bodies[0].method).toBe("POST");
    expect(bodies[0].body.sprintId).toBe(s1.id);

    // (2)
    await viewSelect(page).selectOption({ label: "All tasks" });
    await btn(itemOf(page, "To do"), "Add task").click();
    await expect(taskSprintSelect(formOf(page, "New task"))).toHaveValue("");
    await formOf(page, "New task").getByLabel("Title", { exact: true }).fill("Mow lawn");
    await btn(formOf(page, "New task"), "Save task").click();
    await expect(statusOf(page, "Task added")).toBeVisible();
    expect(bodies[1].method).toBe("POST");
    expect(Object.keys(bodies[1].body).sort()).toEqual(["columnId", "description", "dueDate", "points", "priority", "title"]);
    await expect(cardOf(page, "To do", "Mow lawn")).toHaveCount(1);
    await expect(cardOf(page, "To do", "Mow lawn").getByText(/^Sprint: /)).toHaveCount(0);

    // (3)
    await openCard(page, "Renew passport");
    await btn(detailsOf(page, "To do"), "Edit task").click();
    await btn(formOf(page, "Change task"), "Save task").click();
    await expect(statusOf(page, "Task saved")).toBeVisible();
    expect(bodies[2].method).toBe("PUT");
    expect(Object.keys(bodies[2].body).sort()).toEqual(["description", "dueDate", "points", "priority", "title"]);

    // (4)
    await closeOpenTask(page);
    await expect(detailsOf(page, "To do")).toHaveCount(0);
    await openCard(page, "Renew passport");
    await btn(detailsOf(page, "To do"), "Edit task").click();
    await taskSprintSelect(formOf(page, "Change task")).selectOption({ label: "Sprint 2" });
    await btn(formOf(page, "Change task"), "Save task").click();
    await expect(statusOf(page, "Task saved")).toBeVisible();
    expect(bodies[3].method).toBe("PUT");
    expect(bodies[3].body.sprintId).toBe(s2.id);
    await expect(cardOf(page, "To do", "Renew passport").getByText("Sprint: Sprint 2", { exact: true })).toHaveCount(1);

    // (5)
    await viewSelect(page).selectOption({ label: "Sprint 2" });
    await openCard(page, "Renew passport");
    await btn(detailsOf(page, "To do"), "Edit task").click();
    await taskSprintSelect(formOf(page, "Change task")).selectOption({ label: "No sprint" });
    await btn(formOf(page, "Change task"), "Save task").click();
    await expect(detailsOf(page, "To do")).toHaveCount(0);
    await expect(cardOf(page, "To do", "Renew passport")).toHaveCount(0);
    await expect(viewNote(page, "No tasks in this sprint.")).toBeVisible();
    expect(bodies[4].method).toBe("PUT");
    expect(bodies[4].body.sprintId).toBeNull();
    const { links } = await getSprints(request, owner);
    const pack = tasksOf(await send(request, owner, "GET", API)).find((t) => t.title === "Pack suitcase");
    expect(pack).toBeDefined();
    expect(links).toEqual([{ taskId: pack!.id, sprintId: s1.id }]);
    expect(links.some((l) => l.taskId === renew.id || l.taskId === water.id)).toBe(false);
  } finally {
    await context.close();
  }
});

test("E2E-17: the sprint screens fit 375 px and read at contrast 4.5 in both themes", async ({ browser, request }) => {
  const long = "W".repeat(100);
  for (const theme of ["light", "dark"] as const) {
    dbReset();
    const owner = await ownerCookie();
    const ids = await columnIds(request, owner);
    await postTaskIn(request, owner, ids.TODO, "Renew passport");
    await postSprint(request, owner, long, "2026-11-01", "2026-11-30");
    const { context, page } = await newOwnerContext(browser, 375, { light: true });
    try {
      await openTasks(page, 375);
      await toTheme(page, theme);

      // (0)
      const longItem = sprintItems(page).filter({ hasText: long });
      await expect(longItem).toHaveCount(1);
      expect(await pageWidth(page), theme).toBeLessThanOrEqual(375);
      expect(await rightEdge(longItem), theme).toBeLessThanOrEqual(375);

      // (1)
      await btn(sprintGroup(page), "Add sprint").click();
      await expect(sprintForm(page)).toBeVisible();
      expect(await pageWidth(page), theme).toBeLessThanOrEqual(375);
      expect(await rightEdge(sprintForm(page)), theme).toBeLessThanOrEqual(375);
      await sprintForm(page).getByLabel("Sprint name", { exact: true }).fill("Sprint 1");
      await chooseDate(page, sprintForm(page), "Start date", "2026-12-14");
      await chooseDate(page, sprintForm(page), "End date", "2026-12-27");
      await btn(sprintForm(page), "Save sprint").click();
      await expect(statusOf(page, "Sprint added")).toBeVisible();
      const first = sprintItems(page).first();
      await expect(first.getByText("Sprint 1", { exact: true })).toBeVisible();
      expect(await contrastOf(first.getByText("Sprint 1", { exact: true })), theme).toBeGreaterThanOrEqual(4.5);
      expect(await contrastOf(first.getByText("14 Dec 2026 to 27 Dec 2026", { exact: true })), theme).toBeGreaterThanOrEqual(4.5);
      expect(await pageWidth(page), theme).toBeLessThanOrEqual(375);
      expect(await rightEdge(first), theme).toBeLessThanOrEqual(375);

      // (2)
      await openCard(page, "Renew passport");
      await btn(detailsOf(page, "To do"), "Edit task").click();
      const field = taskSprintSelect(formOf(page, "Change task"));
      await expect(field).toBeVisible();
      await field.selectOption({ label: "Sprint 1" });
      await btn(formOf(page, "Change task"), "Save task").click();
      await expect(statusOf(page, "Task saved")).toBeVisible();
      const line = cardOf(page, "To do", "Renew passport").getByText("Sprint: Sprint 1", { exact: true });
      await expect(line).toBeVisible();
      expect(await contrastOf(line), theme).toBeGreaterThanOrEqual(4.5);

      // (3)
      await viewSelect(page).selectOption({ label: "Sprint 1" });
      const note = viewNote(page, "Showing Sprint 1");
      await expect(note).toBeVisible();
      expect(await contrastOf(note), theme).toBeGreaterThanOrEqual(4.5);
      expect(await contrastOf(viewSelect(page)), theme).toBeGreaterThanOrEqual(4.5);
      expect(await rightEdge(viewSelect(page)), theme).toBeLessThanOrEqual(375);
      expect(await rightEdge(note), theme).toBeLessThanOrEqual(375);
      expect(await pageWidth(page), theme).toBeLessThanOrEqual(375);
      await expect(cardButtons(page, "To do")).toHaveText(["Renew passport"]);
    } finally {
      await context.close();
    }
  }
});

test("E2E-18: a save naming a sprint deleted in another tab fails safely and keeps the form", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);
  const s1 = sprintOf(await postSprint(request, owner, "Sprint 1", "2026-12-14", "2026-12-27"));
  const r = await postTaskIn(request, owner, ids.TODO, "Renew passport");
  const { context, page } = await newOwnerContext(browser, 1280, { light: true });
  try {
    await openTasks(page, 1280);
    await openCard(page, "Renew passport");
    await btn(detailsOf(page, "To do"), "Edit task").click();
    await taskSprintSelect(formOf(page, "Change task")).selectOption({ label: "Sprint 1" });
    expect((await send(request, owner, "DELETE", SPRINTS + "?id=" + s1.id)).status).toBe(200);
    await btn(formOf(page, "Change task"), "Save task").click();
    await expect(formOf(page, "Change task").getByText("The task could not be saved. Try again.", { exact: true })).toBeVisible();
    await expect(formOf(page, "Change task")).toBeVisible();
    const after = tasksOf(await send(request, owner, "GET", API)).find((t) => t.id === r.id);
    expect(after).toEqual(r);
    expect((await getSprints(request, owner)).links).toEqual([]);
  } finally {
    await context.close();
  }
});

function gitFiles(args: string[]): string[] {
  const res = spawnSync("git", ["grep", "-lF", ...args], { cwd: REPO, encoding: "utf8" });
  return res.stdout.split("\n").filter((line) => line !== "").sort();
}
function gitLines(args: string[]): string[] {
  const res = spawnSync("git", ["grep", "-nF", ...args], { cwd: REPO, encoding: "utf8" });
  return res.stdout.split("\n").filter((line) => line !== "");
}
const collapse = (text: string): string => text.replace(/\s+/g, " ").toLowerCase();

test("E2E-19: the migration holds the six sprint statements, matching the first-use statements", () => {
  const dir = path.join(REPO, "supabase/migrations");
  const files = fs.readdirSync(dir).filter((f) => /^\d{14}_task_sprints\.sql$/.test(f));
  expect(files).toHaveLength(1);
  expect(files[0] > "20261208090000_task_repeats.sql").toBe(true);
  const raw = fs.readFileSync(path.join(dir, files[0]), "utf8");
  const body = raw.split("\n").filter((line) => !line.startsWith("--")).join("\n");
  const statements = collapse(body).split(";").map((x) => x.trim()).filter((x) => x !== "");
  expect(statements).toHaveLength(6);
  expect(statements[0]).toBe(
    "create table if not exists task_sprints (seq bigint generated always as identity, id text primary key, name text not null, name_key text not null, start_date date not null, end_date date not null, created_at timestamptz not null default now(), check (end_date >= start_date))",
  );
  expect(statements[5]).toBe("alter table task_sprint_links enable row level security");
  const sql = collapse(readSource("src/lib/server/taskSql.ts")).replace(/\\"/g, '"');
  let at = sql.indexOf("alter table task_repeats enable row level security");
  expect(at).not.toBe(-1);
  for (const statement of statements) {
    const found = sql.indexOf(statement, at);
    expect(found, statement).toBeGreaterThan(at);
    at = found;
  }
  for (const word of ["drop ", "truncate", "insert ", "update ", "delete from", "time zone"]) {
    expect(statements.join(" ; ")).not.toContain(word);
  }
});

test("E2E-20: no sprint data reaches a public page, a feed, Publish or an outside service", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const statusA = await send(request, owner, "GET", "/api/admin/publish/status/");
  const ids = await columnIds(request, owner);
  const sprint = sprintOf(await postSprint(request, owner, "Secret Sprint Omega", "2026-12-14", "2026-12-27"));
  await postTaskIn(request, owner, ids.TODO, "Secret Task Sigma", { sprintId: sprint.id });
  const statusB = await send(request, owner, "GET", "/api/admin/publish/status/");
  expect(statusB.text).toBe(statusA.text);

  const forbidden = ["Secret Sprint Omega", "Secret Task Sigma", "Sprint: ", "Add sprint", "Show sprint"];
  const pages: Record<string, Reply> = {};
  for (const url of ["/", "/blog/", "/rss.xml", "/sitemap.xml", "/robots.txt"]) pages[url] = await send(request, null, "GET", url);
  const scripts = new Set<string>();
  for (const url of ["/", "/blog/"]) {
    for (const m of pages[url].text.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)) scripts.add(m[1]);
  }
  const texts = [...Object.values(pages).map((r) => r.text)];
  for (const src of scripts) texts.push((await send(request, null, "GET", src)).text);
  for (const text of texts) for (const word of forbidden) expect(text).not.toContain(word);

  const importers = (pattern: string): string[] => gitFiles([pattern, "--", "src"]);
  expect(importers('@/lib/server/taskSprintStore"')).toEqual(["src/app/api/admin/tasks/sprints/route.ts", "src/lib/server/assistantBoard.ts", "src/lib/server/assistantTaskSummary.ts", "src/lib/server/taskStore.ts"]);
  expect(importers('@/lib/admin/taskSprintsClient"')).toEqual(["src/app/components/admin/useBoardSprints.ts", "src/lib/admin/taskStores.ts"]);
  expect(importers('./SprintPanel"')).toEqual(["src/app/components/admin/TaskBoard.tsx", "src/app/components/admin/useBoardSprints.ts"]);
  for (const file of importers('@/lib/admin/taskSprints"')) {
    expect(file.startsWith("src/lib/admin/") || file.startsWith("src/lib/server/") || file.startsWith("src/app/components/admin/"), file).toBe(true);
  }
  expect(importers('@/lib/server/taskStore"')).toEqual(["src/app/api/admin/tasks/route.ts", "src/lib/server/assistantBoard.ts", "src/lib/server/assistantTaskSummary.ts", "src/lib/server/dailyReminderStore.ts"]);
  expect(importers('@/lib/server/taskMoveStore"')).toEqual(["src/app/api/admin/tasks/move/route.ts"]);

  const publicPaths = [
    "src/app/page.tsx", "src/app/blog", "src/app/rss.xml", "src/app/sitemap.ts", "src/app/robots.ts",
    "src/lib/server/keptRead.ts", "src/app/api/admin/publish", "src/lib/server/embedding.ts",
    "src/lib/server/answer.ts", "src/lib/server/noteDatabase.ts", "src/lib/server/noteParts.ts",
  ];
  for (const text of ["task_sprints", "task_sprint_links", "taskSprint", "TaskSprint", "tasks/sprints", "TASKS_SPRINT_", "SprintPanel"]) {
    expect(gitFiles([text, "--", ...publicPaths]), text).toEqual([]);
  }

  const comp = "src/app/components/admin/";
  const read = [
    "src/lib/admin/taskSprints.ts", "src/lib/admin/taskSprintsClient.ts", "src/lib/server/taskSprintStore.ts",
    "src/app/api/admin/tasks/sprints/route.ts", "src/lib/server/taskSql.ts", "src/lib/server/taskStore.ts",
    "src/lib/admin/tasks.ts", "src/lib/admin/tasksClient.ts", "src/app/api/admin/tasks/route.ts",
    comp + "SprintPanel.tsx", comp + "TaskBoard.tsx", ...MOVED_BOARD_FILES, comp + "TaskForm.tsx", comp + "BoardDnd.tsx",
  ];
  const banned = ["console.", "process.env", "dark:", "rgb(", "hsl(", "oklch(", "lab(", "lch(", "Asia/Singapore", "at time zone", "toLocaleDateString", "Intl.DateTimeFormat"];
  for (const file of read) {
    const text = readSource(file);
    for (const word of banned) expect(text, file + " " + word).not.toContain(word);
    expect(/#[0-9a-fA-F]{3,8}\b/.test(text), file + " hex").toBe(false);
  }
  for (const file of ["src/lib/admin/taskSprints.ts", "src/lib/admin/taskSprintsClient.ts"]) {
    const text = readSource(file);
    for (const word of ["new Date(", "Date.UTC", "Date.now"]) expect(text, file + " " + word).not.toContain(word);
  }
  const storeText = readSource("src/lib/server/taskSprintStore.ts");
  expect(storeText).not.toContain("singaporeDay");
  expect(storeText).not.toContain("taskFinish");

  const eight = gitLines(["8 * 3600", "--", "src"]);
  expect(eight).toHaveLength(1);
  expect(eight[0].startsWith("src/lib/admin/singaporeDay.ts:")).toBe(true);
  expect(gitFiles(['from "postgres"', "--", "src"])).toEqual(["src/lib/server/database.ts"]);

  const database = readSource("src/lib/server/taskRunners.ts");
  const start = database.indexOf("export const runTasks");
  expect(start).not.toBe(-1);
  const next = database.indexOf("\nexport ", start);
  const runTasksText = database.slice(start, next === -1 ? undefined : next);
  expect(runTasksText).not.toContain("task_sprint");
  expect(runTasksText.toLowerCase()).not.toContain("sprint");

  const route = readSource("src/app/api/admin/tasks/sprints/route.ts");
  expect(route.indexOf("refusal(")).not.toBe(-1);
  expect(route.indexOf("refusal(")).toBeLessThan(route.indexOf("service."));
  const names = [...route.matchAll(/^export (?:async function|function|const) (\w+)/gm)].map((m) => m[1]).sort();
  expect(names).toEqual(["DELETE", "GET", "POST", "dynamic"]);
});

test("E2E-21: CLAUDE.md and Reference.md describe the sprints route, storage and components", () => {
  const claude = readSource("CLAUDE.md");
  const lines = claude.split("\n");
  const holding = (a: string, b: string): string[] => lines.filter((l) => l.includes(a) && l.includes(b));
  const sprintRow = holding("`/api/admin/tasks/sprints/`", "src/app/api/admin/tasks/sprints/route.ts");
  expect(sprintRow).toHaveLength(1);
  for (const word of ["GET", "POST", "DELETE?id="]) expect(sprintRow[0]).toContain(word);
  expect(holding("`/api/admin/tasks/`", "src/app/api/admin/tasks/route.ts")).toHaveLength(1);
  expect(holding("`/api/admin/tasks/done-column/`", "src/app/api/admin/tasks/done-column/route.ts")).toHaveLength(1);
  expect(holding("`/api/admin/tasks/repeats/`", "src/app/api/admin/tasks/repeats/route.ts")).toHaveLength(1);
  expect(claude).toContain("the `task_sprints` table");
  expect(claude).toContain("task_sprint_links");
  expect(claude).toContain("sprintId");

  const reference = readSource("Reference.md");
  const refLines = reference.split("\n");
  const line = refLines.find((l) => l.startsWith("Task sprints: "));
  expect(line).toBeDefined();
  for (const word of ["taskSprints", "taskSprintStore", "taskSprintsClient", "SprintPanel", "task_sprints", "task_sprint_links", "sprintId", "translateMove"]) {
    expect(line, word).toContain(word);
  }
  const panelAt = refLines.findIndex((l) => l.includes("SprintPanel (src/app/components/admin/SprintPanel.tsx): "));
  const dndAt = refLines.findIndex((l) => l.includes("BoardDnd (src/app/components/admin/BoardDnd.tsx)"));
  expect(dndAt).not.toBe(-1);
  expect(panelAt).toBeGreaterThan(dndAt);
  for (const word of ["Task repeats: ", "Done column: ", "Task points: ", "TaskForm", "TaskDetails", "TaskBoard", "BoardDnd"]) {
    expect(reference).toContain(word);
  }
});
