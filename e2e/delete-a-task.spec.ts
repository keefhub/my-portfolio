import fs from "node:fs";
import { expect, test, type APIRequestContext } from "@playwright/test";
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
