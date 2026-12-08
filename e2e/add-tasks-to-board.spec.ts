import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext, type Browser } from "@playwright/test";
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
    expect(taskOf(put)).toEqual({ ...change, id: firstTask.id, columnId: TODO });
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
  const removed = await send(request, owner, "DELETE", API + "?id=" + firstTask.id);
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
