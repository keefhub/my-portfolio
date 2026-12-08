import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "default" });
// The tests of this file share one stand-in database file, so every test starts with dbReset().

const STAND_IN_PREFIX = "stand-in:";
const afterPrefix = (value: string): string => (value.startsWith(STAND_IN_PREFIX) ? value.slice(STAND_IN_PREFIX.length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");

const API = "/api/admin/tasks/";
const COLUMNS = "/api/admin/tasks/columns/";
const CHECK = "/api/admin/tasks/checklist/";
const NOTES = "/api/admin/tasks/notes/";
const TAGS = "/api/admin/tasks/tags/";
const REPEATS = "/api/admin/tasks/repeats/";
const MOVE = "/api/admin/tasks/move/";
const TIME = "/api/admin/tasks/time/";
const DONE_API = "/api/admin/tasks/done-column/";
const GONE = "99999999-9999-4999-8999-999999999999";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const EIGHT_KEYS = ["columnId", "description", "dueDate", "finishedOn", "id", "points", "priority", "title"];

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

const REPO = process.cwd();
const readSource = (file: string): string => fs.readFileSync(path.join(REPO, file), "utf8");

function dbSetClock(iso: string): void {
  const content = readDbFile();
  content.taskFinishNow = iso;
  writeDbFile(content);
}
function dbAddTask(columnId: string, title: string, finishedOn: string | null = null): string {
  const content = readDbFile();
  const id = randomUUID();
  const list = (content.tasks as unknown[] | undefined) ?? [];
  list.push({ id, columnId, title, description: "", priority: "medium", dueDate: null, points: null, finishedOn });
  content.tasks = list;
  writeDbFile(content);
  return id;
}
async function postColumn(request: APIRequestContext, owner: string, name: string): Promise<string> {
  const reply = await send(request, owner, "POST", COLUMNS, { name });
  expect(reply.status).toBe(200);
  return (reply.json as { column: Column }).column.id;
}
async function getDone(request: APIRequestContext, owner: string): Promise<string | null> {
  const reply = await send(request, owner, "GET", DONE_API);
  expect(reply.status).toBe(200);
  return (reply.json as { doneColumnId: string | null }).doneColumnId;
}
const putDone = (request: APIRequestContext, owner: string, columnId: string | null): Promise<Reply> =>
  send(request, owner, "PUT", DONE_API, { columnId });
async function boardIds(request: APIRequestContext, owner: string): Promise<ColumnIds & { doneColumnId: string | null }> {
  const ids = await columnIds(request, owner);
  return { ...ids, doneColumnId: await getDone(request, owner) };
}

async function postRepeatTask(
  request: APIRequestContext,
  owner: string,
  columnId: string,
  title: string,
  dueDate: string | null,
  repeats: string | null,
  extra: Record<string, unknown> = {},
): Promise<Task> {
  const body: Record<string, unknown> = { columnId, title, description: "", priority: "medium", dueDate };
  if (repeats !== null) body.repeats = repeats;
  const reply = await send(request, owner, "POST", API, { ...body, ...extra });
  expect(reply.status).toBe(200);
  return taskOf(reply);
}
async function getRepeats(request: APIRequestContext, owner: string): Promise<Array<{ taskId: string; period: string }>> {
  const reply = await send(request, owner, "GET", REPEATS);
  expect(reply.status).toBe(200);
  const rows = (reply.json as { repeats: Array<{ taskId: string; period: string }> }).repeats;
  return [...rows].sort((a, b) => (a.taskId < b.taskId ? -1 : a.taskId > b.taskId ? 1 : 0));
}
const moveTo = (request: APIRequestContext, owner: string, id: string, columnId: string): Promise<Reply> =>
  send(request, owner, "POST", MOVE, { id, columnId, index: null });
const titles = (tasks: Task[], title: string): Task[] => tasks.filter((t) => t.title === title);
function dbTagTask(taskId: string, name: string): void {
  const content = readDbFile();
  const tags = (content.task_tags as Array<{ id: string; name: string; key: string; colour: number }> | undefined) ?? [];
  let tag = tags.find((t) => t.name === name);
  if (tag === undefined) {
    tag = { id: randomUUID(), name, key: name.toLowerCase(), colour: 1 };
    tags.push(tag);
  }
  const links = (content.task_tag_links as Array<{ taskId: string; tagId: string }> | undefined) ?? [];
  links.push({ taskId, tagId: tag.id });
  content.task_tags = tags;
  content.task_tag_links = links;
  writeDbFile(content);
}
function dbTickItems(taskId: string): void {
  const content = readDbFile();
  const items = (content.task_checklist_items as Array<{ taskId: string; done: boolean }> | undefined) ?? [];
  for (const item of items) if (item.taskId === taskId) item.done = true;
  content.task_checklist_items = items;
  writeDbFile(content);
}
const dbRepeatRows = (): Array<{ taskId?: unknown }> => (readDbFile().task_repeats as Array<{ taskId?: unknown }> | undefined) ?? [];

test("E2E-01: the repeats read is owner-only, writes nothing and lists only real choices", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await columnIds(request, owner);

  // (1) refusals write nothing and reveal nothing
  const before = fs.readFileSync(DB_FILE, "utf8");
  const anonymous = await send(request, null, "GET", REPEATS);
  const stranger = await send(request, await otherCookie(), "GET", REPEATS);
  const after = fs.readFileSync(DB_FILE, "utf8");
  expect([anonymous.status, anonymous.json]).toEqual([401, { error: "not-signed-in" }]);
  expect([stranger.status, stranger.json]).toEqual([403, { error: "not-allowed" }]);
  expect(anonymous.text).not.toContain("taskId");
  expect(stranger.text).not.toContain("taskId");
  expect(after).toBe(before);

  // (2) an owner with no repeats
  const empty = await send(request, owner, "GET", REPEATS);
  expect(empty.status).toBe(200);
  expect(empty.text).toBe('{"repeats":[]}');
  expect(empty.headers["cache-control"]).toContain("no-store");

  // (3) stored rows: only real choices are listed
  const W = await postTask(request, owner, ids.TODO, "Water the plants", "", "medium", "2026-03-10");
  const X = await postTask(request, owner, ids.TODO, "Mow the lawn", "", "medium", null);
  const content = readDbFile();
  content.task_repeats = [
    { taskId: W.id, period: "weekly", copied: false },
    { taskId: X.id, period: "daily", copied: true },
    { taskId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", period: "none", copied: true },
    { taskId: W.id, period: "yearly", copied: false },
    "not an object",
    { taskId: 5, period: "daily" },
  ];
  writeDbFile(content);
  const listed = await send(request, owner, "GET", REPEATS);
  expect(listed.status).toBe(200);
  const rows = (listed.json as { repeats: Array<{ taskId: string; period: string }> }).repeats;
  const expected = [
    { taskId: W.id, period: "weekly" },
    { taskId: X.id, period: "daily" },
  ].sort((a, b) => (a.taskId < b.taskId ? -1 : 1));
  expect([...rows].sort((a, b) => (a.taskId < b.taskId ? -1 : 1))).toEqual(expected);
  const tasks = await send(request, owner, "GET", API);
  expect(tasks.status).toBe(200);
  expect(tasksOf(tasks)).toHaveLength(2);
  for (const task of tasksOf(tasks)) expect(Object.keys(task).sort()).toEqual(EIGHT_KEYS);

  // (4) the unreachable mark answers 503 here and leaves the other routes alone
  dbMark();
  const down = await send(request, owner, "GET", REPEATS);
  expect([down.status, down.json]).toEqual([503, { error: "unavailable" }]);
  expect(down.text).not.toContain("ECONNREFUSED");
  expect(down.text).not.toContain("password");
  expect((await send(request, owner, "GET", CHECK)).status).toBe(200);
  expect((await send(request, owner, "GET", NOTES)).status).toBe(200);
  expect((await send(request, owner, "GET", TAGS)).status).toBe(200);
  dbUnmark();
  expect((await send(request, owner, "GET", REPEATS)).status).toBe(200);

  // (5) the route's shape
  const source = readSource("src/app/api/admin/tasks/repeats/route.ts");
  const names = [...source.matchAll(/^export (?:async function|function|const) (\w+)/gm)].map((m) => m[1]).sort();
  expect(names).toEqual(["GET", "dynamic"]);
  expect(source.indexOf("refusal(")).not.toBe(-1);
  expect(source.indexOf("refusal(")).toBeLessThan(source.indexOf("service."));
});

test("E2E-02: the choice is saved with the task, only as a real value, and goes with the task", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await boardIds(request, owner);
  const base = { title: "Water the plants", description: "", priority: "medium", dueDate: "2026-03-10" };

  // (1)
  const W = await postRepeatTask(request, owner, ids.TODO, "Water the plants", "2026-03-10", "weekly");
  expect(Object.keys(W).sort()).toEqual(EIGHT_KEYS);
  expect(await getRepeats(request, owner)).toEqual([{ taskId: W.id, period: "weekly" }]);
  // (2)
  await postRepeatTask(request, owner, ids.TODO, "Plain", null, "none");
  expect(await getRepeats(request, owner)).toEqual([{ taskId: W.id, period: "weekly" }]);
  // (3)
  const same = await send(request, owner, "PUT", API + "?id=" + W.id, base);
  expect(same.status).toBe(200);
  expect(await getRepeats(request, owner)).toEqual([{ taskId: W.id, period: "weekly" }]);
  // (4)
  const monthly = await send(request, owner, "PUT", API + "?id=" + W.id, { ...base, repeats: "monthly" });
  expect(monthly.status).toBe(200);
  expect(Object.keys(taskOf(monthly)).sort()).toEqual(EIGHT_KEYS);
  expect(await getRepeats(request, owner)).toEqual([{ taskId: W.id, period: "monthly" }]);
  const none = await send(request, owner, "PUT", API + "?id=" + W.id, { ...base, repeats: "none" });
  expect(none.status).toBe(200);
  expect(await getRepeats(request, owner)).toEqual([]);
  // (5)
  const Q = await postRepeatTask(request, owner, ids.TODO, "Both", null, "daily", { points: 3 });
  expect(Q.points).toBe(3);
  expect(await getRepeats(request, owner)).toEqual([{ taskId: Q.id, period: "daily" }]);
  // (6)
  const tasksBefore = tasksOf(await send(request, owner, "GET", API));
  const repeatsBefore = await getRepeats(request, owner);
  const results: Array<[number, unknown]> = [];
  for (const value of ["yearly", "", 5, null, ["daily"]]) {
    const posted = await send(request, owner, "POST", API, { columnId: ids.TODO, title: "Bad", description: "", priority: "medium", dueDate: null, repeats: value });
    const put = await send(request, owner, "PUT", API + "?id=" + W.id, { ...base, repeats: value });
    results.push([posted.status, posted.json], [put.status, put.json]);
  }
  const extra = await send(request, owner, "POST", API, { columnId: ids.TODO, title: "Bad", description: "", priority: "medium", dueDate: null, repeats: "daily", finishedOn: null });
  results.push([extra.status, extra.json]);
  expect(results).toHaveLength(11);
  for (const result of results) expect(result).toEqual([400, { error: "invalid" }]);
  expect(tasksOf(await send(request, owner, "GET", API))).toEqual(tasksBefore);
  expect(await getRepeats(request, owner)).toEqual(repeatsBefore);
  // (7)
  expect((await send(request, owner, "PUT", API + "?id=" + W.id, { ...base, repeats: "weekly" })).status).toBe(200);
  expect((await send(request, owner, "DELETE", API + "?id=" + W.id)).status).toBe(200);
  expect((await getRepeats(request, owner)).some((r) => r.taskId === W.id)).toBe(false);
  expect(dbRepeatRows().some((r) => r.taskId === W.id)).toBe(false);
  // (8)
  const gone = await send(request, owner, "PUT", API + "?id=" + GONE, { ...base, repeats: "daily" });
  expect([gone.status, gone.json]).toEqual([404, { error: "not-found" }]);
  expect(dbRepeatRows().some((r) => r.taskId === GONE)).toBe(false);
});

test("E2E-03: finishing a repeating task copies it with its tags and checklist and nothing else", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await boardIds(request, owner);
  dbSetClock("2026-03-10T04:00:00.000Z");
  const W = await postRepeatTask(request, owner, ids.TODO, "Water the plants", "2026-03-10", "weekly", { description: "Every plant", priority: "high", points: 3 });
  const O = await postTask(request, owner, ids.TODO, "Other task", "", "medium", null);
  dbTagTask(W.id, "Home");
  expect((await send(request, owner, "POST", CHECK, { taskId: W.id, text: "Fill the can" })).status).toBe(200);
  expect((await send(request, owner, "POST", CHECK, { taskId: W.id, text: "Wipe the leaves" })).status).toBe(200);
  dbTickItems(W.id);
  expect((await send(request, owner, "POST", NOTES, { taskId: W.id, text: "Watered twice" })).status).toBe(200);
  expect((await send(request, owner, "POST", TIME, { taskId: W.id, minutes: 25, date: "2026-03-09" })).status).toBe(200);
  expect((await moveTo(request, owner, W.id, ids.PROG)).status).toBe(200);
  const R = await moveTo(request, owner, W.id, ids.DONE);
  expect(R.status).toBe(200);
  const tasks = tasksOf(R);
  expect(tasks).toHaveLength(3);
  const copy = tasks[2];
  const original = tasks.find((t) => t.id === W.id)!;
  expect(copy.title).toBe("Water the plants");
  expect(copy.id).toMatch(UUID);
  expect(copy.id).not.toBe(W.id);
  expect(copy.columnId).toBe(ids.TODO);
  expect(copy.description).toBe("Every plant");
  expect(copy.priority).toBe("high");
  expect(copy.dueDate).toBe("2026-03-17");
  expect(copy.points).toBe(3);
  expect(copy.finishedOn).toBeNull();
  expect(Object.keys(copy).sort()).toEqual(EIGHT_KEYS);
  expect(original.columnId).toBe(ids.DONE);
  expect(original.finishedOn).toBe("2026-03-10");
  expect(original.dueDate).toBe("2026-03-10");
  expect(tasks.find((t) => t.id === O.id)).toEqual(O);

  expect(tasksOf(await send(request, owner, "GET", API))).toEqual(tasks);

  const tagsReply = await send(request, owner, "GET", TAGS);
  const tagBody = tagsReply.json as { tags: Array<{ id: string; name: string }>; links: Array<{ taskId: string; tagId: string }> };
  const home = tagBody.tags.find((t) => t.name === "Home")!;
  expect(home).toBeDefined();
  expect(tagBody.links).toContainEqual({ taskId: W.id, tagId: home.id });
  expect(tagBody.links).toContainEqual({ taskId: copy.id, tagId: home.id });

  const items = ((await send(request, owner, "GET", CHECK)).json as { items: Array<{ id: string; taskId: string; text: string; done: boolean }> }).items;
  const copyItems = items.filter((i) => i.taskId === copy.id);
  const originalItems = items.filter((i) => i.taskId === W.id);
  expect(copyItems.map((i) => i.text)).toEqual(["Fill the can", "Wipe the leaves"]);
  expect(copyItems.map((i) => i.done)).toEqual([false, false]);
  for (const item of copyItems) expect(originalItems.map((o) => o.id)).not.toContain(item.id);
  expect(originalItems).toHaveLength(2);
  expect(originalItems.every((i) => i.done)).toBe(true);

  const notes = ((await send(request, owner, "GET", NOTES)).json as { notes: Array<{ taskId: string }> }).notes;
  expect(notes.filter((n) => n.taskId === W.id)).toHaveLength(1);
  expect(notes.filter((n) => n.taskId === copy.id)).toHaveLength(0);
  const time = (await send(request, owner, "GET", TIME)).json as { entries: Array<{ taskId: string; minutes: number }>; timers: Array<{ taskId: string }> };
  expect(time.entries.filter((e) => e.taskId === W.id).map((e) => e.minutes)).toEqual([25]);
  expect(time.entries.filter((e) => e.taskId === copy.id)).toHaveLength(0);
  expect(time.timers.filter((t) => t.taskId === copy.id)).toHaveLength(0);

  expect(await getRepeats(request, owner)).toEqual([{ taskId: copy.id, period: "weekly" }]);
});

const DUE_ROWS: Array<[string, string, string | null, string]> = [
  ["2026-03-10T04:00:00.000Z", "daily", "2026-03-10", "2026-03-11"],
  ["2026-03-10T04:00:00.000Z", "weekly", "2026-03-10", "2026-03-17"],
  ["2026-03-10T04:00:00.000Z", "monthly", "2026-03-10", "2026-04-10"],
  ["2026-03-10T04:00:00.000Z", "monthly", "2026-01-31", "2026-02-28"],
  ["2026-03-10T04:00:00.000Z", "weekly", "2026-03-01", "2026-03-08"],
  ["2026-03-10T04:00:00.000Z", "daily", null, "2026-03-11"],
  ["2026-03-10T04:00:00.000Z", "weekly", null, "2026-03-17"],
  ["2026-03-10T04:00:00.000Z", "monthly", null, "2026-04-10"],
  ["2026-03-09T23:30:00.000Z", "weekly", null, "2026-03-17"],
  ["2026-03-09T15:59:59.000Z", "daily", null, "2026-03-10"],
  ["2026-03-09T16:00:00.000Z", "daily", null, "2026-03-11"],
  ["2026-03-10T04:00:00.000Z", "weekly", "2026-02-01", "2026-02-08"],
  ["2026-03-10T04:00:00.000Z", "monthly", "2028-01-31", "2028-02-29"],
  ["2026-03-10T04:00:00.000Z", "monthly", "2026-12-31", "2027-01-31"],
];

test("E2E-04: the copy's due date comes from the period and the finish day", async ({ request }) => {
  const owner = await ownerCookie();
  for (const [clock, repeats, due, expected] of DUE_ROWS) {
    const label = clock + " " + repeats + " " + String(due);
    dbReset();
    const ids = await boardIds(request, owner);
    dbSetClock(clock);
    const T = await postRepeatTask(request, owner, ids.TODO, "Routine", due, repeats);
    const R = await moveTo(request, owner, T.id, ids.DONE);
    expect(R.status, label).toBe(200);
    const tasks = tasksOf(R);
    expect(tasks, label).toHaveLength(2);
    const last = tasks[tasks.length - 1];
    expect(last.title, label).toBe("Routine");
    expect(last.id, label).not.toBe(T.id);
    expect(last.dueDate, label).toBe(expected);
    expect(last.finishedOn, label).toBeNull();
    if (due === null) {
      const day = clock.startsWith("2026-03-09T15:59") ? "2026-03-09" : "2026-03-10";
      expect(tasks.find((t) => t.id === T.id)!.finishedOn, label).toBe(day);
    }
  }
});

test("E2E-05: only a move into the marked done column of a repeating task makes a copy", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await boardIds(request, owner);
  const S = await postColumn(request, owner, "Shipped");
  dbSetClock("2026-03-10T04:00:00.000Z");
  const listTasks = async (): Promise<Task[]> => tasksOf(await send(request, owner, "GET", API));

  // (1)
  const A = await postRepeatTask(request, owner, ids.TODO, "Book the dentist", "2026-03-10", "none");
  const B = await postTask(request, owner, ids.TODO, "Plain task", "", "medium", null);
  const before = await listTasks();
  await moveTo(request, owner, A.id, ids.DONE);
  await moveTo(request, owner, B.id, ids.DONE);
  const afterOne = await listTasks();
  expect(afterOne.find((t) => t.id === A.id)!.columnId).toBe(ids.DONE);
  expect(afterOne.find((t) => t.id === B.id)!.columnId).toBe(ids.DONE);
  expect(afterOne.filter((t) => t.columnId === ids.TODO && (t.title === "Book the dentist" || t.title === "Plain task"))).toEqual([]);
  expect(afterOne.filter((t) => t.columnId === ids.TODO).map((t) => t.id)).toEqual(
    before.filter((t) => t.columnId === ids.TODO && t.id !== A.id && t.id !== B.id).map((t) => t.id),
  );
  expect(afterOne).toHaveLength(before.length);
  expect(await getRepeats(request, owner)).toEqual([]);

  // (2)
  const R = await postRepeatTask(request, owner, S, "Repeater", "2026-03-10", "weekly");
  const count = (await listTasks()).length;
  expect((await putDone(request, owner, S)).status).toBe(200);
  expect(await listTasks()).toHaveLength(count);
  expect(await getRepeats(request, owner)).toEqual([{ taskId: R.id, period: "weekly" }]);

  // (3)
  const added = await postRepeatTask(request, owner, S, "Added into done", "2026-03-10", "weekly");
  expect(await listTasks()).toHaveLength(count + 1);
  const listed = await getRepeats(request, owner);
  expect(listed.filter((r) => r.taskId === R.id)).toHaveLength(1);
  expect(listed.filter((r) => r.taskId === added.id)).toHaveLength(1);

  // (4)
  const put = await send(request, owner, "PUT", API + "?id=" + R.id, { title: "Repeater", description: "", priority: "medium", dueDate: "2026-03-10", repeats: "monthly" });
  expect(put.status).toBe(200);
  expect(await listTasks()).toHaveLength(count + 1);

  // (5)
  expect((await putDone(request, owner, null)).status).toBe(200);
  const Y = await postRepeatTask(request, owner, ids.TODO, "No done column", "2026-03-10", "weekly");
  expect((await moveTo(request, owner, Y.id, ids.DONE)).status).toBe(200);
  const afterFive = await listTasks();
  const yNow = afterFive.find((t) => t.id === Y.id)!;
  expect(yNow.finishedOn).toBeNull();
  expect(yNow.columnId).toBe(ids.DONE);
  expect(titles(afterFive, "No done column")).toHaveLength(1);
  expect((await getRepeats(request, owner)).some((r) => r.taskId === Y.id && r.period === "weekly")).toBe(true);

  // (6)
  expect((await putDone(request, owner, ids.TODO)).status).toBe(200);
  const Z = await postRepeatTask(request, owner, ids.PROG, "Z task", "2026-03-10", "weekly");
  expect((await moveTo(request, owner, Z.id, ids.TODO)).status).toBe(200);
  const zs = titles(await listTasks(), "Z task");
  expect(zs).toHaveLength(2);
  const origin = zs.find((t) => t.id === Z.id)!;
  expect(origin.columnId).toBe(ids.TODO);
  expect(origin.finishedOn).not.toBeNull();
  const lastTask = (await listTasks()).slice(-1)[0];
  expect(lastTask.id).not.toBe(Z.id);
  expect(lastTask.title).toBe("Z task");
  expect(lastTask.columnId).toBe(ids.PROG);
  expect(lastTask.finishedOn).toBeNull();
  expect(lastTask.dueDate).toBe("2026-03-17");
});

test("E2E-06: a task copies once only, whatever is done to it afterwards", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await boardIds(request, owner);
  dbSetClock("2026-03-10T04:00:00.000Z");
  const W = await postRepeatTask(request, owner, ids.TODO, "Water the plants", "2026-03-10", "weekly");
  const body = { title: "Water the plants", description: "", priority: "medium", dueDate: "2026-03-10" };

  // (1)
  const R1 = tasksOf(await moveTo(request, owner, W.id, ids.DONE));
  expect(R1).toHaveLength(2);
  const C = R1[R1.length - 1];
  expect(C.dueDate).toBe("2026-03-17");
  expect(await getRepeats(request, owner)).toEqual([{ taskId: C.id, period: "weekly" }]);
  // (2)
  expect((await moveTo(request, owner, W.id, ids.PROG)).status).toBe(200);
  const R2 = tasksOf(await moveTo(request, owner, W.id, ids.DONE));
  expect(R2.map((t) => t.id).sort()).toEqual(R1.map((t) => t.id).sort());
  const c2 = R2.find((t) => t.id === C.id)!;
  expect(c2.id).toBe(C.id);
  expect(c2.dueDate).toBe("2026-03-17");
  // (3)
  expect((await send(request, owner, "PUT", API + "?id=" + W.id, { ...body, repeats: "weekly" })).status).toBe(200);
  const both = [
    { taskId: W.id, period: "weekly" },
    { taskId: C.id, period: "weekly" },
  ].sort((a, b) => (a.taskId < b.taskId ? -1 : 1));
  expect(await getRepeats(request, owner)).toEqual(both);
  expect((await moveTo(request, owner, W.id, ids.PROG)).status).toBe(200);
  expect(tasksOf(await moveTo(request, owner, W.id, ids.DONE))).toHaveLength(2);
  // (4)
  expect((await send(request, owner, "PUT", API + "?id=" + W.id, { ...body, repeats: "monthly" })).status).toBe(200);
  const four = await getRepeats(request, owner);
  expect(four).toContainEqual({ taskId: W.id, period: "monthly" });
  expect(four).toContainEqual({ taskId: C.id, period: "weekly" });
  // (5)
  expect((await send(request, owner, "PUT", API + "?id=" + C.id, { ...body, dueDate: "2026-03-17", repeats: "daily" })).status).toBe(200);
  const five = await getRepeats(request, owner);
  expect(five).toContainEqual({ taskId: W.id, period: "monthly" });
  expect(five).toContainEqual({ taskId: C.id, period: "daily" });
  const fiveTasks = tasksOf(await send(request, owner, "GET", API));
  expect(fiveTasks.find((t) => t.id === C.id)!.dueDate).toBe("2026-03-17");
  expect(fiveTasks.find((t) => t.id === W.id)!.dueDate).toBe("2026-03-10");
  // (6)
  expect((await send(request, owner, "DELETE", API + "?id=" + C.id)).status).toBe(200);
  expect((await moveTo(request, owner, W.id, ids.PROG)).status).toBe(200);
  const R4 = tasksOf(await moveTo(request, owner, W.id, ids.DONE));
  expect(R4).toHaveLength(1);
  expect(titles(tasksOf(await send(request, owner, "GET", API)), "Water the plants")).toHaveLength(1);
  // (7)
  const D = dbAddTask(ids.DONE, "Archive receipts", "2026-03-10");
  const count = tasksOf(await send(request, owner, "GET", API)).length;
  const finished = await send(request, owner, "PUT", API + "?id=" + D, { title: "Archive receipts", description: "", priority: "medium", dueDate: null, repeats: "weekly" });
  expect(finished.status).toBe(200);
  expect(tasksOf(await send(request, owner, "GET", API))).toHaveLength(count);
});

test("E2E-07: finishing the same task at the same moment makes one copy", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await boardIds(request, owner);
  dbSetClock("2026-03-10T04:00:00.000Z");
  const W1 = await postRepeatTask(request, owner, ids.TODO, "Water the plants", "2026-03-10", "weekly");
  const W2 = await postRepeatTask(request, owner, ids.TODO, "Feed the cat", "2026-03-10", "daily");
  const W3 = await postRepeatTask(request, owner, ids.TODO, "Pay the bills", null, "monthly");
  const replies = await Promise.all([
    moveTo(request, owner, W1.id, ids.DONE),
    moveTo(request, owner, W1.id, ids.DONE),
    moveTo(request, owner, W2.id, ids.DONE),
    moveTo(request, owner, W2.id, ids.DONE),
    moveTo(request, owner, W3.id, ids.DONE),
    moveTo(request, owner, W3.id, ids.DONE),
  ]);
  for (const reply of replies) expect(reply.status).toBe(200);
  const tasks = tasksOf(await send(request, owner, "GET", API));
  expect(tasks).toHaveLength(6);
  for (const title of ["Water the plants", "Feed the cat", "Pay the bills"]) {
    const group = titles(tasks, title);
    expect(group, title).toHaveLength(2);
    expect(group.filter((t) => t.columnId === ids.DONE), title).toHaveLength(1);
    expect(group.filter((t) => t.columnId === ids.TODO), title).toHaveLength(1);
  }
  const rows = await getRepeats(request, owner);
  expect(rows).toHaveLength(3);
  const originals = [W1.id, W2.id, W3.id];
  for (const row of rows) expect(originals).not.toContain(row.taskId);
});
