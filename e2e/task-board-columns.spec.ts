import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "default" });

// The tests of this file share one stand-in database file, so every test starts with dbReset().

const STAND_IN_PREFIX = "stand-in:";
const afterPrefix = (value: string): string => (value.startsWith(STAND_IN_PREFIX) ? value.slice(STAND_IN_PREFIX.length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");

const PANEL = "/bright-warm-greenhouse/";
const API = "/api/admin/tasks/columns/";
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

type Column = { id: string; name: string };
const namesOf = (reply: Reply): string[] => ((reply.json as { columns: Column[] }).columns ?? []).map((c) => c.name);
const columnsOf = (reply: Reply): Column[] => (reply.json as { columns: Column[] }).columns ?? [];

test("E2E-13: the owner's column requests follow the wire table", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const all: Reply[] = [];
  const call = async (method: string, url: string, data?: unknown, raw?: string): Promise<Reply> => {
    const reply = await send(request, owner, method, url, data, raw);
    all.push(reply);
    return reply;
  };

  // (1)
  const first = await call("GET", API);
  expect(first.status).toBe(200);
  expect(namesOf(first)).toEqual(["To do", "In progress", "Done"]);
  for (const column of columnsOf(first)) expect(column.id).toMatch(UUID);
  const toDoId = columnsOf(first)[0].id;

  // (2)
  const added = await call("POST", API, { name: "  Waiting  " });
  expect(added.status).toBe(200);
  const waiting = (added.json as { column: Column }).column;
  expect(waiting.id).toMatch(UUID);
  expect(added.json).toEqual({ column: { id: waiting.id, name: "Waiting" } });

  // (3)
  const dup = await call("POST", API, { name: "waiting" });
  expect([dup.status, dup.json]).toEqual([409, { error: "duplicate" }]);
  const blank = await call("POST", API, { name: "   " });
  expect([blank.status, blank.json]).toEqual([400, { error: "name-required" }]);
  const tooLong = await call("POST", API, { name: "x".repeat(61) });
  expect([tooLong.status, tooLong.json]).toEqual([400, { error: "name-too-long" }]);
  const bad = await call("POST", API, { name: "a\u0000b" });
  expect([bad.status, bad.json]).toEqual([400, { error: "name-bad-character" }]);
  const sixty = "x".repeat(60);
  const limit = await call("POST", API, { name: sixty });
  expect(limit.status).toBe(200);
  for (const body of [{}, { name: "A", extra: 1 }, { name: 5 }]) {
    const reply = await call("POST", API, body);
    expect([reply.status, reply.json]).toEqual([400, { error: "invalid" }]);
  }
  const notJson = await call("POST", API, undefined, "not json");
  expect([notJson.status, notJson.json]).toEqual([400, { error: "invalid" }]);

  // (4)
  const renamed = await call("PUT", API + "?id=" + waiting.id, { name: "Doing" });
  expect([renamed.status, renamed.json]).toEqual([200, { column: { id: waiting.id, name: "Doing" } }]);
  const renameDup = await call("PUT", API + "?id=" + waiting.id, { name: "to do" });
  expect([renameDup.status, renameDup.json]).toEqual([409, { error: "duplicate" }]);
  for (let i = 0; i < 2; i++) {
    const same = await call("PUT", API + "?id=" + toDoId, { name: "TO DO" });
    expect(same.status).toBe(200);
    expect((same.json as { column: Column }).column.name).toBe("TO DO");
  }
  const missing = await call("PUT", API + "?id=" + GONE, { name: "Zed" });
  expect([missing.status, missing.json]).toEqual([404, { error: "not-found" }]);
  const noId = await call("PUT", API, { name: "Zed" });
  expect([noId.status, noId.json]).toEqual([400, { error: "invalid" }]);
  const badId = await call("PUT", API + "?id=not-a-uuid", { name: "Zed" });
  expect([badId.status, badId.json]).toEqual([400, { error: "invalid" }]);

  // (5)
  const deleted = await call("DELETE", API + "?id=" + waiting.id);
  expect([deleted.status, deleted.json]).toEqual([200, { deleted: true }]);
  const again = await call("DELETE", API + "?id=" + waiting.id);
  expect([again.status, again.json]).toEqual([404, { error: "not-found" }]);
  const delNoId = await call("DELETE", API);
  expect([delNoId.status, delNoId.json]).toEqual([400, { error: "invalid" }]);
  const delEmpty = await call("DELETE", API + "?id=");
  expect([delEmpty.status, delEmpty.json]).toEqual([400, { error: "invalid" }]);

  // (6)
  const patch = await send(request, owner, "PATCH", API);
  expect(patch.status).toBe(405);

  // (7)
  const last = await call("GET", API);
  expect(namesOf(last)).toEqual(["TO DO", "In progress", "Done", sixty]);

  for (const reply of all) expect(reply.headers["cache-control"]).toBe("no-store");
});

test("E2E-14: a visitor or another account gets nothing and changes nothing", async ({ request, browser, baseURL }) => {
  dbReset();
  const owner = await ownerCookie();
  const other = await otherCookie();
  const created = await send(request, owner, "POST", API, { name: "Secret Column Alpha" });
  expect(created.status).toBe(200);
  const secretId = (created.json as { column: Column }).column.id;
  const before = readDbFile();
  const beforeColumns = JSON.stringify(before.task_columns);
  const beforeSeeded = JSON.stringify(before.task_board_seeded);

  const who: { label: string; cookie: string | null; status: number; error: string }[] = [
    { label: "none", cookie: null, status: 401, error: "not-signed-in" },
    { label: "other", cookie: other, status: 403, error: "not-allowed" },
  ];
  const leaks = (reply: Reply): void => {
    for (const secret of ["Secret Column Alpha", "To do", secretId]) expect(reply.text).not.toContain(secret);
    expect(reply.headers["cache-control"]).toBe("no-store");
  };
  for (const w of who) {
    const requests: Promise<Reply>[] = [
      send(request, w.cookie, "GET", API),
      send(request, w.cookie, "POST", API, { name: "Intruder" }),
      send(request, w.cookie, "PUT", API + "?id=" + secretId, { name: "Hacked" }),
      send(request, w.cookie, "DELETE", API + "?id=" + secretId),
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

  const after = readDbFile();
  expect(JSON.stringify(after.task_columns)).toBe(beforeColumns);
  expect(JSON.stringify(after.task_board_seeded)).toBe(beforeSeeded);

  const noneContext = await browser.newContext({ baseURL });
  const nonePage = await noneContext.newPage();
  await nonePage.goto(PANEL);
  await expect(nonePage.getByText("Sign in with Google").first()).toBeVisible();
  expect(await nonePage.locator("body").innerText()).not.toContain("Secret Column Alpha");
  await noneContext.close();

  const otherContext = await browser.newContext({ baseURL });
  await otherContext.addCookies([{ name: SESSION_COOKIE, value: await tokenOf(OTHER()), url: baseURL ?? "http://localhost:3100" }]);
  const otherPage = await otherContext.newPage();
  await otherPage.goto(PANEL);
  await expect(otherPage.getByText("This account is not allowed to use the admin panel.").first()).toBeVisible();
  expect(await otherPage.locator("body").innerText()).not.toContain("Secret Column Alpha");
  await otherContext.close();
});

test("E2E-17: a failure in the task storage reaches no other route", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  dbMark();
  const tasks = await send(request, owner, "GET", API);
  expect([tasks.status, tasks.json]).toEqual([503, { error: "unavailable" }]);
  const notes = await send(request, owner, "GET", NOTES_API);
  expect([notes.status, notes.json]).toEqual([200, { notes: [] }]);
  const none = await send(request, null, "GET", API);
  expect(none.status).toBe(401);
  dbUnmark();
  const fixed = await send(request, owner, "GET", API);
  expect(fixed.status).toBe(200);
  expect(namesOf(fixed)).toEqual(["To do", "In progress", "Done"]);
});

test("E2E-20: the migration is safe and matches the first-use statements", async () => {
  const dir = path.join(process.cwd(), "supabase", "migrations");
  const files = fs.readdirSync(dir).filter((name) => /^\d{14}_task_columns\.sql$/.test(name));
  expect(files).toHaveLength(1);
  expect(files[0] > "20261206030000_ask_chats.sql").toBe(true);

  const text = fs.readFileSync(path.join(dir, files[0]), "utf8");
  const lower = text.toLowerCase();
  expect(lower).toContain("create table if not exists task_columns");
  expect(lower).toContain("create table if not exists task_board");
  expect(lower).toContain("create unique index if not exists task_columns_name_key");
  expect(lower.split("enable row level security")).toHaveLength(3);

  const code = text
    .split("\n")
    .filter((line) => !line.trim().startsWith("--"))
    .join("\n")
    .toLowerCase();
  for (const word of ["drop ", "delete ", "truncate", "references", "insert ", "create extension"]) {
    expect(code, word).not.toContain(word);
  }

  const collapse = (value: string): string => value.replace(/\s+/g, " ").trim();
  const source = collapse(fs.readFileSync(path.join(process.cwd(), "src", "lib", "server", "taskSql.ts"), "utf8"));
  const statements = code
    .split(";")
    .map((s) => collapse(s))
    .filter((s) => s !== "");
  expect(statements).toHaveLength(5);
  const original = collapse(
    text
      .split("\n")
      .filter((line) => !line.trim().startsWith("--"))
      .join("\n"),
  )
    .split(";")
    .map((s) => s.trim())
    .filter((s) => s !== "");
  for (const statement of original) expect(source).toContain(statement);
});
