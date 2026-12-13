import fs from "node:fs";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "serial" });
// The tests of this file share one stand-in database file, so every test starts with dbReset().

const STAND_IN_PREFIX = "stand-in:";
const afterPrefix = (value: string): string => (value.startsWith(STAND_IN_PREFIX) ? value.slice(STAND_IN_PREFIX.length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");

const API = "/api/admin/subscriptions/tags/";
const SUBS_API = "/api/admin/subscriptions/";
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
type Link = { subscriptionId: string; tagId: string };
const NIL = "00000000-0000-4000-8000-000000000000";
const NIL2 = "00000000-0000-4000-8000-000000000001";
const NOTION = { name: "Notion", price: 8, currency: "SGD", period: "monthly", day: 3, month: null };

async function addTag(request: APIRequestContext, name: string): Promise<string> {
  const r = await send(request, await ownerCookie(), "POST", API, { name });
  expect(r.status).toBe(200);
  return (r.json as { tag: Tag }).tag.id;
}
async function addSub(request: APIRequestContext, name: string): Promise<string> {
  const r = await send(request, await ownerCookie(), "POST", SUBS_API, { ...NOTION, name });
  expect(r.status).toBe(200);
  return (r.json as { subscription: { id: string } }).subscription.id;
}
const link = (request: APIRequestContext, cookie: string | null, subId: string, tagId: unknown): Promise<Reply> =>
  send(request, cookie, "PATCH", `${API}?subscriptionId=${subId}`, { tagId });
const readAll = async (request: APIRequestContext): Promise<{ tags: Tag[]; links: Link[] }> =>
  (await send(request, await ownerCookie(), "GET", API)).json as { tags: Tag[]; links: Link[] };

test("E2E-07: a visitor and a non-owner are refused before any read or write", async ({ request }) => {
  dbReset();
  const workId = await addTag(request, "Work");
  const notion = await addSub(request, "Notion");
  expect((await link(request, await ownerCookie(), notion, workId)).status).toBe(200);
  dbSetFlag("unreachable");
  dbSetFlag("subscriptionTagsUnreachable");
  for (const [cookie, status, error] of [
    [null, 401, "not-signed-in"],
    [await otherCookie(), 403, "not-allowed"],
  ] as Array<[string | null, number, string]>) {
    const replies = [
      await send(request, cookie, "GET", API),
      await link(request, cookie, notion, null),
      await link(request, cookie, notion, workId),
    ];
    for (const r of replies) expect([r.status, r.json]).toEqual([status, { error }]);
  }
  dbUnsetFlag("unreachable");
  dbUnsetFlag("subscriptionTagsUnreachable");
  expect(readDbFile().subscription_tag_links).toEqual([{ subscriptionId: notion, tagId: workId }]);
});

test("E2E-08: a link is on no public page and keeps no saved version", async ({ request, page, context, baseURL }) => {
  dbReset();
  const tag = await addTag(request, "Hidden-Tag-Zq");
  const sub = await addSub(request, "Hidden-Sub-Zq");
  expect((await link(request, await ownerCookie(), sub, tag)).status).toBe(200);
  const texts: string[] = [];
  for (const path of ["/", "/blog/", "/rss.xml", "/sitemap.xml"]) texts.push(await (await request.get(path)).text());
  texts.push((await send(request, await ownerCookie(), "GET", "/api/admin/publish/status/")).text);
  await context.addCookies([{ name: SESSION_COOKIE, value: await tokenOf(OWNER()), url: baseURL ?? "http://localhost:3000" }]);
  await page.goto(PANEL);
  await page.waitForLoadState("networkidle");
  texts.push(await page.locator("body").innerText());
  for (const t of texts) {
    expect(t).not.toContain("Hidden-Tag-Zq");
    expect(t).not.toContain("Hidden-Sub-Zq");
  }
  // The link was really stored, so the absence above is not vacuous.
  expect(readDbFile().subscription_tag_links).toEqual([{ subscriptionId: sub, tagId: tag }]);
  for (const key of Object.keys(readDbFile())) expect(key).not.toContain("version");
});

test("E2E-10: one tag at most per subscription; bad requests change nothing", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const work = await addTag(request, "Work");
  const fun = await addTag(request, "Fun");
  const notion = await addSub(request, "Notion");
  const figma = await addSub(request, "Figma");
  const ok = async (sub: string, tagId: string | null): Promise<void> => {
    const r = await link(request, owner, sub, tagId);
    expect([r.status, r.json]).toEqual([200, { tagId }]);
    expect(r.headers["cache-control"]).toContain("no-store");
  };
  await ok(notion, work);
  await ok(notion, work);
  expect((await readAll(request)).links).toEqual([{ subscriptionId: notion, tagId: work }]);
  await ok(notion, fun);
  expect((await readAll(request)).links).toEqual([{ subscriptionId: notion, tagId: fun }]);
  await ok(figma, fun);
  const two = (await readAll(request)).links;
  expect(two).toHaveLength(2);
  expect(two.every((l) => l.tagId === fun)).toBe(true);
  await ok(notion, null);
  expect((await readAll(request)).links).toEqual([{ subscriptionId: figma, tagId: fun }]);

  const before = (await readAll(request)).links;
  const sub = `${API}?subscriptionId=${notion}`;
  const cases: Array<[string, string, unknown, string | undefined, number, string]> = [
    ["no id", API, { tagId: work }, undefined, 400, "invalid"],
    ["bad id", `${API}?subscriptionId=bad%20id!`, { tagId: work }, undefined, 400, "invalid"],
    ["empty body", sub, {}, undefined, 400, "invalid"],
    ["number", sub, { tagId: 5 }, undefined, 400, "invalid"],
    ["extra", sub, { tagId: work, extra: 1 }, undefined, 400, "invalid"],
    ["bad tag id", sub, { tagId: "bad id!" }, undefined, 400, "invalid"],
    ["raw", sub, undefined, "not json", 400, "invalid"],
    ["unknown sub set", `${API}?subscriptionId=${NIL}`, { tagId: work }, undefined, 404, "not-found"],
    ["unknown sub clear", `${API}?subscriptionId=${NIL}`, { tagId: null }, undefined, 404, "not-found"],
    ["unknown tag", sub, { tagId: NIL2 }, undefined, 404, "tag-not-found"],
  ];
  for (const [label, url, data, raw, status, error] of cases) {
    const r = await send(request, owner, "PATCH", url, data, raw);
    expect([label, r.status, r.json]).toEqual([label, status, { error }]);
    expect((await readAll(request)).links).toEqual(before);
  }
});

test("E2E-11: deleting a subscription or a tag deletes only the link", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  let work = await addTag(request, "Work");
  let notion = await addSub(request, "Notion");
  expect((await link(request, owner, notion, work)).status).toBe(200);
  expect((await readAll(request)).links).toHaveLength(1);
  let r = await send(request, owner, "DELETE", `${SUBS_API}?id=${notion}`);
  expect(r.status).toBe(200);
  let state = await readAll(request);
  expect(state.links).toEqual([]);
  expect(state.tags.map((t) => t.name)).toContain("Work");

  dbReset();
  work = await addTag(request, "Work");
  notion = await addSub(request, "Notion");
  const figma = await addSub(request, "Figma");
  expect((await link(request, owner, notion, work)).status).toBe(200);
  expect((await link(request, owner, figma, work)).status).toBe(200);
  expect((await readAll(request)).links).toHaveLength(2);
  r = await send(request, owner, "DELETE", `${API}?id=${work}`);
  expect(r.status).toBe(200);
  const subs = await send(request, owner, "GET", SUBS_API);
  expect(subs.text).toContain("Notion");
  expect(subs.text).toContain("Figma");
  state = await readAll(request);
  expect(state.links).toEqual([]);
});

test("E2E-14: the link table's migration matches its first-use statements", async () => {
  const squash = (s: string): string => s.replace(/\s+/g, " ").trim();
  const migration = fs.readFileSync("supabase/migrations/20261213020000_subscription_tag_links.sql", "utf8");
  const sql = fs.readFileSync("src/lib/server/subscriptionTagSql.ts", "utf8");
  expect(migration).toContain("create table if not exists subscription_tag_links");
  expect(migration).toContain("subscription_id text primary key references subscriptions (id) on delete cascade");
  expect(migration).toContain("tag_id text not null references subscription_tags (id) on delete cascade");
  expect(migration).toContain("alter table subscription_tag_links enable row level security");
  const code = migration
    .split("\n")
    .filter((l) => !l.trim().startsWith("--"))
    .join("\n")
    .toLowerCase();
  for (const word of ["insert", "delete from", "drop ", "truncate"]) expect(code).not.toContain(word);
  const block = /SUBSCRIPTION_TAG_LINK_SCHEMA_STATEMENTS[^=]*=\s*\[([\s\S]*?)\n\];/.exec(sql);
  expect(block, "SUBSCRIPTION_TAG_LINK_SCHEMA_STATEMENTS exists").not.toBeNull();
  const strings = [...(block?.[1] ?? "").matchAll(/(["`])((?:\\.|(?!\1)[^\\])*)\1/g)].map((m) => squash(m[2]));
  expect(strings.length).toBeGreaterThanOrEqual(3);
  const flat = squash(migration);
  for (const s of strings) expect(flat).toContain(s);
});
