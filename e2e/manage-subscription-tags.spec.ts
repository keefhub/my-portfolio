import fs from "node:fs";
import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { toTheme } from "./support/theme";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "serial" });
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

// ---- Browser rows (Step 2) ----

const SUBS_API = "/api/admin/subscriptions/";
const baseUrlOf = (): string => String(test.info().project.use.baseURL ?? "http://localhost:3100");
async function newOwnerContext(browser: Browser, width: number, height = 800): Promise<{ context: BrowserContext; page: Page }> {
  const base = baseUrlOf();
  const context = await browser.newContext({ baseURL: base, viewport: { width, height } });
  await context.addCookies([{ name: SESSION_COOKIE, value: await tokenOf(OWNER()), url: base }]);
  return { context, page: await context.newPage() };
}
const btn = (scope: Locator | Page, name: string): Locator => scope.getByRole("button", { name, exact: true });
const adminMenu = (page: Page): Locator => page.getByRole("navigation", { name: "Admin sections" });
const mainBar = (page: Page): Locator => page.getByRole("navigation", { name: "Main sections" });
const sheetOf = (page: Page): Locator => page.getByRole("dialog", { name: "All sections" });
const areaOf = (page: Page): Locator => page.getByRole("group", { name: "Subscription tags", exact: true });
const tagList = (page: Page): Locator => areaOf(page).getByRole("list", { name: "All subscription tags", exact: true });
const tagNames = async (page: Page): Promise<string[]> =>
  (await tagList(page).getByRole("listitem").allTextContents()).map((t) => t.replace(/RenameDelete\s*$/, "").trim());
const subsList = (page: Page): Locator => page.getByRole("list", { name: "Subscriptions", exact: true });
const nameBox = (page: Page): Locator => page.getByRole("dialog").getByLabel("Tag name", { exact: true });

async function openDesk(page: Page): Promise<void> {
  await page.goto(PANEL);
  await btn(adminMenu(page), "Subscriptions").click();
  await expect(areaOf(page)).toBeVisible();
}
async function openPhone(page: Page): Promise<void> {
  await page.goto(PANEL);
  await btn(mainBar(page), "Menu").click();
  await btn(sheetOf(page), "Subscriptions").click();
  await expect(sheetOf(page)).toBeHidden();
  await expect(areaOf(page)).toBeVisible();
}
async function seedTag(request: APIRequestContext, owner: string, name: string): Promise<Tag> {
  const r = await send(request, owner, "POST", API, { name });
  expect([r.status, name]).toEqual([200, name]);
  return tagOf(r);
}
const SPOTIFY = { name: "Spotify", price: 10, currency: "SGD", period: "monthly", day: 5, month: null };
const NETFLIX = { name: "Netflix", price: 15.9, currency: "SGD", period: "monthly", day: 12, month: null };
const DOMAIN = { name: "Domain", price: 12, currency: "USD", period: "yearly", day: 1, month: 3 };
async function seedSub(request: APIRequestContext, owner: string, body: unknown): Promise<void> {
  expect((await send(request, owner, "POST", SUBS_API, body)).status).toBe(200);
}
async function addTag(page: Page, name: string): Promise<void> {
  await btn(page.getByRole("group", { name: "Subscriptions toolbar", exact: true }), "Add tag").click();
  await nameBox(page).fill(name);
  await btn(page.getByRole("dialog"), "Save tag").click();
}

test("E2E-01: a new tag is added and stays after a reload", async ({ browser }) => {
  dbReset();
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await expect(areaOf(page)).toContainText("No tags yet.");
  await expect(tagList(page).getByRole("listitem")).toHaveCount(0);
  await addTag(page, "Work");
  await expect(tagList(page).getByRole("listitem")).toHaveCount(1);
  await expect(tagList(page).getByRole("listitem")).toContainText("Work");
  await expect(areaOf(page)).toContainText("Tag added");
  await expect(areaOf(page).getByRole("form", { name: "New tag form" })).toHaveCount(0);
  await page.reload();
  await btn(adminMenu(page), "Subscriptions").click();
  await expect(tagList(page).getByRole("listitem")).toHaveCount(1);
  await expect(tagList(page).getByRole("listitem")).toContainText("Work");
  await expect(areaOf(page)).not.toContainText("No tags yet.");
  await context.close();
});

test("E2E-02: a tag is renamed and the new name stays after a reload", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  await seedTag(request, owner, "Work");
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await btn(areaOf(page), "Rename tag Work").click();
  await nameBox(page).fill("Office");
  await btn(page.getByRole("dialog"), "Save tag").click();
  await expect(areaOf(page)).toContainText("Tag saved");
  await expect(tagList(page).getByRole("listitem")).toHaveCount(1);
  expect(await tagNames(page)).toEqual(["Office"]);
  await page.reload();
  await btn(adminMenu(page), "Subscriptions").click();
  await expect(tagList(page).getByRole("listitem")).toHaveCount(1);
  expect(await tagNames(page)).toEqual(["Office"]);
  await context.close();
});

test("E2E-03: a confirmed delete removes the tag and keeps every subscription", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  await seedTag(request, owner, "Work");
  for (const body of [SPOTIFY, NETFLIX, DOMAIN]) await seedSub(request, owner, body);
  const before = await send(request, owner, "GET", SUBS_API);
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await btn(areaOf(page), "Delete tag Work").click();
  const confirm = areaOf(page).getByRole("group", { name: "Confirm tag delete", exact: true });
  await expect(confirm).toBeVisible();
  await expect(confirm).toContainText('Delete the tag "Work"? Every subscription stays. This cannot be undone.');
  await btn(confirm, "Confirm delete tag").click();
  await expect(tagList(page).getByRole("listitem")).toHaveCount(0);
  await expect(areaOf(page)).toContainText("No tags yet.");
  await expect(areaOf(page)).toContainText("Tag deleted");
  await expect(subsList(page).getByRole("listitem")).toHaveCount(3);
  expect((await subsList(page).getByRole("heading").allTextContents()).map((t) => t.trim())).toEqual(["Domain", "Netflix", "Spotify"]);
  await page.reload();
  await btn(adminMenu(page), "Subscriptions").click();
  await expect(tagList(page).getByRole("listitem")).toHaveCount(0);
  await expect(subsList(page).getByRole("listitem")).toHaveCount(3);
  const after = await send(request, owner, "GET", SUBS_API);
  expect(after.json).toEqual(before.json);
  await context.close();
});

test("E2E-04: Cancel on the delete question keeps the tag", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  await seedTag(request, owner, "Work");
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await btn(areaOf(page), "Delete tag Work").click();
  const confirm = areaOf(page).getByRole("group", { name: "Confirm tag delete", exact: true });
  await btn(confirm, "Cancel").click();
  await expect(areaOf(page).getByRole("group", { name: "Confirm tag delete", exact: true })).toHaveCount(0);
  await expect(tagList(page).getByRole("listitem")).toHaveCount(1);
  await expect(tagList(page).getByRole("listitem")).toContainText("Work");
  const r = await send(request, owner, "GET", API);
  expect((r.json as { tags: Tag[] }).tags).toHaveLength(1);
  await context.close();
});

for (const [label, value, message] of [
  ["a", "   ", "Give the tag a name."],
  ["b", "A".repeat(31), "A tag name can be at most 30 characters."],
  ["c", "work", "A tag with that name already exists."],
] as const) {
  test(`E2E-05: a tag name that breaks a rule shows its message and saves nothing (${label})`, async ({ browser, request }) => {
    dbReset();
    const owner = await ownerCookie();
    await seedTag(request, owner, "Work");
    const { context, page } = await newOwnerContext(browser, 1280);
    await openDesk(page);
    await addTag(page, value);
    await expect(page.getByRole("dialog").getByRole("alert")).toHaveText(message);
    await expect(nameBox(page)).toHaveValue(value);
    await expect(tagList(page).getByRole("listitem")).toHaveCount(1);
    expect(await tagNames(page)).toEqual(["Work"]);
    const r = await send(request, owner, "GET", API);
    expect((r.json as { tags: Tag[] }).tags).toHaveLength(1);
    if (label === "b") {
      await nameBox(page).fill("A".repeat(30));
      await btn(page.getByRole("dialog"), "Save tag").click();
      await expect(tagList(page).getByRole("listitem")).toHaveCount(2);
    }
    await context.close();
  });
}

test("E2E-07: a failed save shows the message and keeps the typed name", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  await seedTag(request, owner, "Work");
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await expect(tagList(page).getByRole("listitem")).toHaveCount(1);
  dbSetFlag("subscriptionTagsUnreachable");
  await addTag(page, "Office");
  await expect(page.getByRole("dialog").getByRole("alert")).toHaveText("The tag could not be saved. Try again.");
  await expect(nameBox(page)).toHaveValue("Office");
  await expect(tagList(page).getByRole("listitem")).toHaveCount(1);
  expect(await tagNames(page)).toEqual(["Work"]);
  dbUnsetFlag("subscriptionTagsUnreachable");
  expect(readDbFile().subscription_tags).toHaveLength(1);
  await context.close();
});

test("E2E-08: tags that cannot be read leave the subscriptions working", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  await seedSub(request, owner, SPOTIFY);
  dbSetFlag("subscriptionTagsUnreachable");
  const { context, page } = await newOwnerContext(browser, 1280);
  await page.goto(PANEL);
  await btn(adminMenu(page), "Subscriptions").click();
  await expect(areaOf(page).getByRole("alert")).toHaveText("The tags could not be loaded.");
  await expect(areaOf(page)).not.toContainText("No tags yet.");
  await expect(subsList(page).getByRole("listitem")).toHaveCount(1);
  await expect(subsList(page).getByRole("heading", { name: "Spotify" })).toBeVisible();
  await context.close();
});

test("E2E-11: on a phone nothing overflows in either theme", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  for (let i = 1; i <= 11; i++) await seedTag(request, owner, "Tag" + String(i).padStart(2, "0"));
  const long = "W".repeat(30);
  await seedTag(request, owner, long);
  const { context, page } = await newOwnerContext(browser, 375, 800);
  await openPhone(page);
  const noOverflow = async (): Promise<void> => {
    const flags = await page.evaluate(() => {
      const sec = document.querySelector('section[aria-label="Subscriptions section"]');
      return [document.documentElement.scrollWidth <= document.documentElement.clientWidth, sec ? sec.scrollWidth <= sec.clientWidth : false];
    });
    expect(flags).toEqual([true, true]);
  };
  const inside = async (button: Locator): Promise<void> => {
    await button.scrollIntoViewIfNeeded();
    const box = await button.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(375);
    await expect(button).toBeEnabled();
  };
  for (const theme of ["light", "dark"] as const) {
    await toTheme(page, theme);
    await expect(tagList(page).getByRole("listitem")).toHaveCount(12);
    await noOverflow();
    const rows = tagList(page).getByRole("listitem");
    for (let i = 0; i < 12; i++) {
      await inside(rows.nth(i).locator("button", { hasText: "Rename" }));
      await inside(rows.nth(i).locator("button", { hasText: "Delete" }));
    }
    await btn(areaOf(page), "Delete tag " + long).click();
    const confirm = areaOf(page).getByRole("group", { name: "Confirm tag delete", exact: true });
    await expect(confirm).toBeVisible();
    await noOverflow();
    await inside(btn(confirm, "Cancel"));
    await inside(btn(confirm, "Confirm delete tag"));
    await btn(confirm, "Cancel").click();
  }
  await context.close();
});

test("E2E-12: tags are listed alphabetically ignoring capitals", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  for (const name of ["banana", "Apple", "cherry"]) await seedTag(request, owner, name);
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await expect(tagList(page).getByRole("listitem")).toHaveCount(3);
  expect(await tagNames(page)).toEqual(["Apple", "banana", "cherry"]);
  await page.reload();
  await btn(adminMenu(page), "Subscriptions").click();
  await expect(tagList(page).getByRole("listitem")).toHaveCount(3);
  expect(await tagNames(page)).toEqual(["Apple", "banana", "cherry"]);
  await context.close();
});

test("E2E-13: a tag deleted elsewhere is reported and the section stays usable", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const work = await seedTag(request, owner, "Work");
  const home = await seedTag(request, owner, "Home");
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await expect(tagList(page).getByRole("listitem")).toHaveCount(2);
  expect((await send(request, owner, "DELETE", `${API}?id=${work.id}`)).status).toBe(200);
  await btn(areaOf(page), "Delete tag Work").click();
  await btn(areaOf(page), "Confirm delete tag").click();
  await expect(areaOf(page).getByRole("alert")).toHaveText('The tag "Work" no longer exists.');
  await expect(tagList(page).getByRole("listitem")).toHaveCount(1);
  expect(await tagNames(page)).toEqual(["Home"]);
  expect((await send(request, owner, "DELETE", `${API}?id=${home.id}`)).status).toBe(200);
  await btn(areaOf(page), "Rename tag Home").click();
  await nameBox(page).fill("House");
  await btn(page.getByRole("dialog"), "Save tag").click();
  await expect(areaOf(page).getByRole("alert")).toHaveText('The tag "Home" no longer exists.');
  await expect(tagList(page).getByRole("listitem")).toHaveCount(0);
  await expect(areaOf(page)).toContainText("No tags yet.");
  await expect(page.getByRole("heading", { name: "Subscriptions" }).first()).toBeVisible();
  await context.close();
});

test("E2E-16: a rename may change only the capitals, and a rename onto another tag is refused", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  await seedTag(request, owner, "Work");
  await seedTag(request, owner, "Home");
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await btn(areaOf(page), "Rename tag Work").click();
  await nameBox(page).fill("WORK");
  await btn(page.getByRole("dialog"), "Save tag").click();
  await expect(areaOf(page)).toContainText("Tag saved");
  expect(await tagNames(page)).toEqual(["Home", "WORK"]);
  await btn(areaOf(page), "Rename tag WORK").click();
  await nameBox(page).fill("home");
  await btn(page.getByRole("dialog"), "Save tag").click();
  await expect(page.getByRole("dialog").getByRole("alert")).toHaveText("A tag with that name already exists.");
  await expect(nameBox(page)).toHaveValue("home");
  const r = await send(request, owner, "GET", API);
  expect((r.json as { tags: Tag[] }).tags.map((t) => t.name).sort()).toEqual(["Home", "WORK"]);
  await context.close();
});
