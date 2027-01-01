import fs from "node:fs";
import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";
import { toTheme } from "./support/theme";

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

// ---- Step 2: the tag on the entry ----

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
const subsList = (page: Page): Locator => page.getByRole("list", { name: "Subscriptions", exact: true });
const entryOf = (page: Page, name: string): Locator =>
  subsList(page).getByRole("listitem").filter({ has: page.getByRole("heading", { level: 3, name, exact: true }) });
const choiceOf = (page: Page, name: string): Locator => page.getByRole("group", { name: `Tag choice for ${name}`, exact: true });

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
async function seedLink(request: APIRequestContext, subId: string, tagId: string): Promise<void> {
  expect((await link(request, await ownerCookie(), subId, tagId)).status).toBe(200);
}

test("E2E-01: choosing a tag shows it and keeps it after a reload", async ({ browser, request }) => {
  dbReset();
  await addTag(request, "Work");
  await addSub(request, "Notion");
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await expect(entryOf(page, "Notion")).toContainText("Untagged");
  await btn(entryOf(page, "Notion"), "Choose tag for Notion").click();
  await btn(choiceOf(page, "Notion"), "Work").click();
  await expect(choiceOf(page, "Notion")).toBeHidden();
  await expect(entryOf(page, "Notion")).toContainText("Tag: Work");
  await page.reload();
  await openDesk(page);
  await expect(entryOf(page, "Notion")).toContainText("Tag: Work");
  await expect(entryOf(page, "Notion")).not.toContainText("Untagged");
  await context.close();
});

test("E2E-02: choosing another tag replaces the first", async ({ browser, request }) => {
  dbReset();
  const work = await addTag(request, "Work");
  const fun = await addTag(request, "Fun");
  const notion = await addSub(request, "Notion");
  await seedLink(request, notion, work);
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await btn(entryOf(page, "Notion"), "Choose tag for Notion").click();
  await btn(choiceOf(page, "Notion"), "Fun").click();
  await expect(entryOf(page, "Notion")).toContainText("Tag: Fun");
  await expect(entryOf(page, "Notion")).not.toContainText("Work");
  await page.reload();
  await openDesk(page);
  await expect(entryOf(page, "Notion")).toContainText("Tag: Fun");
  await expect(entryOf(page, "Notion")).not.toContainText("Work");
  expect((await readAll(request)).links).toEqual([{ subscriptionId: notion, tagId: fun }]);
  await context.close();
});

test("E2E-03: removing the tag leaves the tag in the list", async ({ browser, request }) => {
  dbReset();
  const work = await addTag(request, "Work");
  const notion = await addSub(request, "Notion");
  await seedLink(request, notion, work);
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await btn(entryOf(page, "Notion"), "Choose tag for Notion").click();
  await btn(choiceOf(page, "Notion"), "Remove tag").click();
  await expect(entryOf(page, "Notion")).toContainText("Untagged");
  await expect(entryOf(page, "Notion")).not.toContainText("Tag:");
  await page.reload();
  await openDesk(page);
  await expect(entryOf(page, "Notion")).toContainText("Untagged");
  await expect(entryOf(page, "Notion")).not.toContainText("Tag:");
  await expect(tagList(page).getByRole("listitem").filter({ hasText: "Work" })).toHaveCount(1);
  expect((await readAll(request)).links).toEqual([]);
  await context.close();
});

test("E2E-04: deleting a tag leaves its subscriptions, untagged", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const work = await addTag(request, "Work");
  const fun = await addTag(request, "Fun");
  const notion = await addSub(request, "Notion");
  const figma = await addSub(request, "Figma");
  const spotify = await addSub(request, "Spotify");
  await seedLink(request, notion, work);
  await seedLink(request, figma, work);
  await seedLink(request, spotify, fun);
  const before = (await send(request, owner, "GET", SUBS_API)).json as { subscriptions: Array<Record<string, unknown>> };
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await btn(areaOf(page), "Delete tag Work").click();
  await btn(areaOf(page).getByRole("group", { name: "Confirm tag delete", exact: true }), "Confirm delete tag").click();
  const check = async (): Promise<void> => {
    await expect(subsList(page).getByRole("listitem")).toHaveCount(3);
    await expect(entryOf(page, "Notion")).toContainText("Untagged");
    await expect(entryOf(page, "Figma")).toContainText("Untagged");
    await expect(entryOf(page, "Spotify")).toContainText("Tag: Fun");
  };
  await check();
  await page.reload();
  await openDesk(page);
  await check();
  const after = (await send(request, owner, "GET", SUBS_API)).json as { subscriptions: Array<Record<string, unknown>> };
  expect(after.subscriptions).toHaveLength(3);
  expect(after.subscriptions.map((s) => Object.keys(s).sort())).toEqual(before.subscriptions.map((s) => Object.keys(s).sort()));
  expect((await readAll(request)).links).toEqual([{ subscriptionId: spotify, tagId: fun }]);
  await context.close();
});

test("E2E-05: editing a subscription keeps its tag", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const work = await addTag(request, "Work");
  const notion = await addSub(request, "Notion");
  await seedLink(request, notion, work);
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  const screen = page.locator('section[aria-label="Subscriptions section"]');
  await btn(screen, "Edit Notion").click();
  const editWin = page.getByRole("dialog", { name: "Edit subscription", exact: true });
  await editWin.getByLabel("Price", { exact: true }).fill("12.50");
  await btn(editWin, "Save subscription").click();
  await expect(entryOf(page, "Notion")).toContainText("SGD 12.50");
  await expect(entryOf(page, "Notion")).toContainText("Tag: Work");
  const put = await send(request, owner, "PUT", `${SUBS_API}?id=${notion}`, { name: "Notion", price: 9, currency: "SGD", period: "monthly", day: 3, month: null });
  expect(put.status).toBe(200);
  await page.reload();
  await openDesk(page);
  await expect(entryOf(page, "Notion")).toContainText("SGD 9.00");
  await expect(entryOf(page, "Notion")).toContainText("Tag: Work");
  expect((await readAll(request)).links).toEqual([{ subscriptionId: notion, tagId: work }]);
  await context.close();
});

test("E2E-06: with no tags the choice says so", async ({ browser, request }) => {
  dbReset();
  await addSub(request, "Notion");
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await btn(entryOf(page, "Notion"), "Choose tag for Notion").click();
  const group = choiceOf(page, "Notion");
  await expect(group).toBeVisible();
  await expect(group).toContainText("No tags yet. Make one in the Tags area.");
  await expect(group.getByRole("button")).toHaveCount(1);
  await expect(btn(group, "Cancel")).toBeVisible();
  await expect(entryOf(page, "Notion")).toContainText("Untagged");
  await btn(group, "Cancel").click();
  await expect(group).toBeHidden();
  await context.close();
});

test("E2E-09: at 375 px a long tag name wraps in both themes", async ({ browser, request }) => {
  dbReset();
  const long = "W".repeat(30);
  const longId = await addTag(request, long);
  const funId = await addTag(request, "Fun");
  const names: string[] = [];
  const ids: string[] = [];
  for (let i = 1; i <= 12; i++) {
    const n = `Sub ${String(i).padStart(2, "0")}`;
    names.push(n);
    ids.push(await addSub(request, n));
  }
  await seedLink(request, ids[0], longId);
  await seedLink(request, ids[1], funId);
  const { context, page } = await newOwnerContext(browser, 375);
  await openPhone(page);
  for (const theme of ["light", "dark"] as const) {
    if (theme === "dark") await toTheme(page, "dark");
    for (const n of names) {
      const e = entryOf(page, n);
      await expect(e).toContainText(/Tag: |Untagged/);
      await expect(btn(e, `Choose tag for ${n}`)).toBeVisible();
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await btn(entryOf(page, "Sub 01"), "Choose tag for Sub 01").click();
    const group = choiceOf(page, "Sub 01");
    await expect(group).toBeVisible();
    await expect(btn(group, long)).toBeVisible();
    const box = await group.boundingBox();
    expect((box?.x ?? 0) + (box?.width ?? 999)).toBeLessThanOrEqual(375);
    await btn(group, "Cancel").click();
    await expect(group).toBeHidden();
  }
  await context.close();
});

test("E2E-12: a tag or subscription removed meanwhile is reported", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const workA = await addTag(request, "Work");
  await addTag(request, "Fun");
  await addSub(request, "Notion");
  const a = await newOwnerContext(browser, 1280);
  await openDesk(a.page);
  await btn(entryOf(a.page, "Notion"), "Choose tag for Notion").click();
  await expect(btn(choiceOf(a.page, "Notion"), "Fun")).toBeVisible();
  expect((await send(request, owner, "DELETE", `${API}?id=${workA}`)).status).toBe(200);
  await btn(choiceOf(a.page, "Notion"), "Work").click();
  await expect(entryOf(a.page, "Notion").getByRole("alert")).toHaveText('The tag "Work" no longer exists.');
  await expect(entryOf(a.page, "Notion")).toContainText("Untagged");
  await btn(entryOf(a.page, "Notion"), "Choose tag for Notion").click();
  await expect(btn(choiceOf(a.page, "Notion"), "Fun")).toBeVisible();
  await expect(btn(choiceOf(a.page, "Notion"), "Work")).toHaveCount(0);
  await a.context.close();

  dbReset();
  await addTag(request, "Work");
  const notion = await addSub(request, "Notion");
  const b = await newOwnerContext(browser, 1280);
  await openDesk(b.page);
  expect((await send(request, owner, "DELETE", `${SUBS_API}?id=${notion}`)).status).toBe(200);
  await btn(entryOf(b.page, "Notion"), "Choose tag for Notion").click();
  await btn(choiceOf(b.page, "Notion"), "Work").click();
  await expect(entryOf(b.page, "Notion").getByRole("alert")).toHaveText('"Notion" no longer exists.');
  await expect(entryOf(b.page, "Notion")).toHaveCount(1);
  await b.page.reload();
  await openDesk(b.page);
  await expect(entryOf(b.page, "Notion")).toHaveCount(0);
  expect((await readAll(request)).links).toEqual([]);
  await b.context.close();
});

test("E2E-13: a failed save or unreadable tags leave the entry honest", async ({ browser, request }) => {
  dbReset();
  const work = await addTag(request, "Work");
  await addTag(request, "Fun");
  const notion = await addSub(request, "Notion");
  await seedLink(request, notion, work);
  const a = await newOwnerContext(browser, 1280);
  await openDesk(a.page);
  dbSetFlag("subscriptionTagsUnreachable");
  await btn(entryOf(a.page, "Notion"), "Choose tag for Notion").click();
  await btn(choiceOf(a.page, "Notion"), "Fun").click();
  await expect(entryOf(a.page, "Notion").getByRole("alert")).toHaveText("The tag could not be changed. Try again.");
  await expect(entryOf(a.page, "Notion")).toContainText("Tag: Work");
  dbUnsetFlag("subscriptionTagsUnreachable");
  await a.page.reload();
  await openDesk(a.page);
  await expect(entryOf(a.page, "Notion")).toContainText("Tag: Work");
  await a.context.close();

  dbReset();
  await addSub(request, "Notion");
  dbSetFlag("subscriptionTagsUnreachable");
  const b = await newOwnerContext(browser, 1280);
  await b.page.goto(PANEL);
  await btn(adminMenu(b.page), "Subscriptions").click();
  await expect(areaOf(b.page).getByRole("alert")).toHaveText("The tags could not be loaded.");
  await expect(b.page.getByRole("heading", { level: 3, name: "Notion", exact: true })).toBeVisible();
  await expect(b.page.locator("body")).not.toContainText("Untagged");
  await expect(b.page.getByRole("button", { name: "Choose tag for Notion", exact: true })).toHaveCount(0);
  await b.context.close();
});

test("E2E-15: choosing the current tag sends nothing", async ({ browser, request }) => {
  dbReset();
  const work = await addTag(request, "Work");
  const notion = await addSub(request, "Notion");
  await seedLink(request, notion, work);
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  let patches = 0;
  page.on("request", (r) => {
    if (r.method() === "PATCH") patches += 1;
  });
  await btn(entryOf(page, "Notion"), "Choose tag for Notion").click();
  await btn(choiceOf(page, "Notion"), "Work").click();
  await expect(choiceOf(page, "Notion")).toBeHidden();
  await expect(entryOf(page, "Notion")).toContainText("Tag: Work");
  expect(patches).toBe(0);
  await context.close();
});

test("E2E-16: a link to a missing subscription or tag is ignored", async ({ browser, request }) => {
  dbReset();
  const work = await addTag(request, "Work");
  const notion = await addSub(request, "Notion");
  await seedLink(request, notion, work);
  const content = readDbFile();
  content.subscription_tag_links = [
    { subscriptionId: notion, tagId: "11111111-1111-4111-8111-111111111111" },
    { subscriptionId: "22222222-2222-4222-8222-222222222222", tagId: work },
  ];
  writeDbFile(content);
  expect((await readAll(request)).links).toEqual([]);
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await expect(entryOf(page, "Notion")).toContainText("Untagged");
  await context.close();
});
