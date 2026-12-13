import fs from "node:fs";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "default" });
// The tests of this file share one stand-in database file, so every test starts with dbReset().

const STAND_IN_PREFIX = "stand-in:";
const afterPrefix = (value: string): string => (value.startsWith(STAND_IN_PREFIX) ? value.slice(STAND_IN_PREFIX.length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");

const API = "/api/admin/subscriptions/tags/";
const PANEL = "/bright-warm-greenhouse/";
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

// Leave no switch behind.
test.afterEach(() => {
  if (DB_FILE !== "" && fs.existsSync(DB_FILE)) {
    dbUnsetFlag("unreachable");
    dbUnsetFlag("subscriptionTagsUnreachable");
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

type Tag = { id: string; name: string };
const tagOf = (reply: Reply): Tag => (reply.json as { tag: Tag }).tag;
const NIL = "00000000-0000-4000-8000-000000000000";

test("E2E-06: a tag that breaks a rule is refused with one code and nothing else changes", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const post = (data?: unknown, raw?: string): Promise<Reply> => send(request, owner, "POST", API, data, raw);
  const code = (reply: Reply): unknown => (reply.json as { error?: unknown } | null)?.error;

  let r = await post({ name: "   " });
  expect([r.status, code(r)]).toEqual([400, "name-required"]);
  r = await post({ name: "A".repeat(31) });
  expect([r.status, code(r)]).toEqual([400, "name-too-long"]);
  r = await post({ name: "B".repeat(30) });
  expect(r.status).toBe(200);
  expect(tagOf(r).name).toBe("B".repeat(30));
  r = await post({ name: "Work" });
  expect(r.status).toBe(200);
  expect(tagOf(r).id).toMatch(UUID);
  const work = tagOf(r);
  for (const name of ["work", "  WORK  "]) {
    r = await post({ name });
    expect([r.status, code(r)]).toEqual([409, "duplicate"]);
  }
  r = await post({ name: "a\u0000b" });
  expect([r.status, code(r)]).toEqual([400, "name-bad-character"]);
  for (const [data, raw] of [[{ name: "X", colour: 1 }], [{ name: 5 }], [{}], [undefined, "not json"]] as Array<[unknown, string?]>) {
    r = await post(data, raw);
    expect([r.status, code(r)]).toEqual([400, "invalid"]);
  }

  const put = (query: string, data: unknown): Promise<Reply> => send(request, owner, "PUT", API + query, data);
  r = await put(`?id=${work.id}`, { name: "WORK" });
  expect([r.status, tagOf(r).name]).toEqual([200, "WORK"]);
  r = await put(`?id=${work.id}`, { name: "  Office  " });
  expect([r.status, tagOf(r).name]).toEqual([200, "Office"]);
  r = await put(`?id=${work.id}`, { name: "B".repeat(30) });
  expect([r.status, code(r)]).toEqual([409, "duplicate"]);
  r = await put(`?id=${NIL}`, { name: "Zed" });
  expect([r.status, code(r)]).toEqual([404, "not-found"]);
  r = await put("?id=bad%20id", { name: "Zed" });
  expect([r.status, code(r)]).toEqual([400, "invalid"]);
  r = await put("", { name: "Zed" });
  expect([r.status, code(r)]).toEqual([400, "invalid"]);

  r = await send(request, owner, "DELETE", `${API}?id=${NIL}`);
  expect([r.status, code(r)]).toEqual([404, "not-found"]);
  r = await send(request, owner, "DELETE", `${API}?id=bad%20id`);
  expect([r.status, code(r)]).toEqual([400, "invalid"]);
  r = await send(request, owner, "DELETE", API);
  expect([r.status, code(r)]).toEqual([400, "invalid"]);

  r = await send(request, owner, "GET", API);
  expect((r.json as { tags: Tag[] }).tags.map((t) => t.name)).toEqual(["B".repeat(30), "Office"]);
});

test("E2E-09: nobody but the owner reaches the tags, and the refusal comes before any database call", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const work = tagOf(await send(request, owner, "POST", API, { name: "Work" }));
  dbSetFlag("unreachable");
  dbSetFlag("subscriptionTagsUnreachable");
  const calls = (cookie: string | null): Promise<Reply[]> =>
    Promise.all([
      send(request, cookie, "GET", API),
      send(request, cookie, "POST", API, { name: "Office" }),
      send(request, cookie, "PUT", `${API}?id=${work.id}`, { name: "Office" }),
      send(request, cookie, "DELETE", `${API}?id=${work.id}`),
    ]);
  for (const reply of await calls(null)) {
    expect(reply.status).toBe(401);
    expect(reply.json).toEqual({ error: "not-signed-in" });
  }
  for (const reply of await calls(await otherCookie())) {
    expect(reply.status).toBe(403);
    expect(reply.json).toEqual({ error: "not-allowed" });
  }
  dbUnsetFlag("unreachable");
  dbUnsetFlag("subscriptionTagsUnreachable");
  expect(readDbFile().subscription_tags).toEqual([expect.objectContaining({ id: work.id, name: "Work" })]);
});

test("E2E-10: a tag is on no public page and nowhere else but the tags route", async ({ request, page, context, baseURL }) => {
  dbReset();
  const owner = await ownerCookie();
  await send(request, owner, "POST", API, { name: "Hidden-Tag-Zq" });
  for (const url of ["/", "/blog/", "/rss.xml", "/sitemap.xml"]) {
    const r = await send(request, null, "GET", url);
    expect(r.text, url).not.toContain("Hidden-Tag-Zq");
  }
  const status = await send(request, owner, "GET", "/api/admin/publish/status/");
  expect(status.text).not.toContain("Hidden-Tag-Zq");
  await context.addCookies([{ name: SESSION_COOKIE, value: await tokenOf(OWNER()), url: baseURL ?? "http://localhost:3000" }]);
  await page.goto(PANEL);
  await page.waitForLoadState("networkidle");
  expect(await page.locator("body").innerText()).not.toContain("Hidden-Tag-Zq");
  const mine = await send(request, owner, "GET", API);
  expect(mine.text).toContain("Hidden-Tag-Zq");
});

test("E2E-14: the answer shape is { tags, links } and every reply is not cached", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const empty = await send(request, owner, "GET", API);
  expect(empty.status).toBe(200);
  expect(empty.json).toEqual({ tags: [], links: [] });
  expect(empty.headers["cache-control"]).toContain("no-store");
  const added = await send(request, owner, "POST", API, { name: "Work" });
  expect(added.status).toBe(200);
  expect(Object.keys(added.json as object)).toEqual(["tag"]);
  expect(Object.keys(tagOf(added))).toEqual(["id", "name"]);
  expect(tagOf(added).id).toMatch(UUID);
  expect(added.headers["cache-control"]).toContain("no-store");
  const again = await send(request, owner, "GET", API);
  expect(again.json).toEqual({ tags: [{ id: tagOf(added).id, name: "Work" }], links: [] });
  expect(again.headers["cache-control"]).toContain("no-store");
});

test("E2E-17: the storage is private and the first-use statements match the migration", async () => {
  const read = (path: string): string => fs.readFileSync(path, "utf8");
  const squash = (text: string): string => text.replace(/\s+/g, " ");
  const migration = read("supabase/migrations/20261213010000_subscription_tags.sql");
  const sql = read("src/lib/server/subscriptionTagSql.ts");
  expect(migration).toContain("create table if not exists subscription_tags");
  expect(migration).toContain("alter table subscription_tags enable row level security");
  const code = migration
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("--"))
    .join("\n")
    .toLowerCase();
  expect(code).not.toContain("insert");
  expect(code).not.toContain("delete from");
  expect(code).not.toContain("drop ");
  const block = /SUBSCRIPTION_TAG_SCHEMA_STATEMENTS[^=]*=\s*\[([\s\S]*?)\n\];/.exec(sql);
  expect(block).not.toBeNull();
  const statements = [...(block?.[1] ?? "").matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1]);
  expect(statements.length).toBeGreaterThanOrEqual(3);
  for (const statement of statements) expect(squash(migration)).toContain(squash(statement));
});
