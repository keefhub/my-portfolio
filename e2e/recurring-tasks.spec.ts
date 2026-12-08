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

// Leave no switch behind (Step 2 adds the key taskFinishNow to this list).
test.afterEach(() => {
  if (DB_FILE !== "" && fs.existsSync(DB_FILE)) {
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
