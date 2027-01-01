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

async function tokenOf(claims: Claims): Promise<string> {
  return encode({ token: { ...claims }, secret: setting("AUTH_SECRET"), salt: SESSION_COOKIE, maxAge: 3600 });
}
const ownerCookie = async (): Promise<string> => SESSION_COOKIE + "=" + (await tokenOf(OWNER()));

function readDbFile(): Record<string, unknown> {
  if (DB_FILE === "" || !fs.existsSync(DB_FILE)) return {};
  const text = fs.readFileSync(DB_FILE, "utf8");
  return text === "" ? {} : (JSON.parse(text) as Record<string, unknown>);
}
function dbReset(): void {
  expect(DB_FILE, "the test run sets POSTGRES_URL to a stand-in").not.toBe("");
  fs.rmSync(DB_FILE, { force: true });
}
function dbSetFlag(key: string): void {
  const content = readDbFile();
  content[key] = true;
  fs.writeFileSync(DB_FILE, JSON.stringify(content));
}
function dbUnsetFlag(key: string): void {
  const content = readDbFile();
  delete content[key];
  fs.writeFileSync(DB_FILE, JSON.stringify(content));
}

// Leave no switch behind.
test.afterEach(() => {
  if (DB_FILE !== "" && fs.existsSync(DB_FILE)) {
    dbUnsetFlag("unreachable");
    dbUnsetFlag("subscriptionTagsUnreachable");
  }
});

type Reply = { status: number; text: string; json: unknown };

async function send(request: APIRequestContext, cookie: string | null, method: string, url: string, data?: unknown): Promise<Reply> {
  const headers: Record<string, string> = {};
  if (cookie !== null) headers.cookie = cookie;
  let body: string | undefined;
  if (data !== undefined) {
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
  return { status: res.status(), text, json };
}

type Tag = { id: string; name: string };
type Link = { subscriptionId: string; tagId: string };
const BASE = { price: 8, currency: "SGD", period: "monthly", day: 3, month: null };

async function addTag(request: APIRequestContext, name: string): Promise<string> {
  const r = await send(request, await ownerCookie(), "POST", API, { name });
  expect(r.status).toBe(200);
  return (r.json as { tag: Tag }).tag.id;
}
async function addSub(request: APIRequestContext, name: string): Promise<string> {
  const r = await send(request, await ownerCookie(), "POST", SUBS_API, { ...BASE, name });
  expect(r.status).toBe(200);
  return (r.json as { subscription: { id: string } }).subscription.id;
}
async function link(request: APIRequestContext, subId: string, tagId: string): Promise<void> {
  expect((await send(request, await ownerCookie(), "PATCH", `${API}?subscriptionId=${subId}`, { tagId })).status).toBe(200);
}
const readAll = async (request: APIRequestContext): Promise<{ tags: Tag[]; links: Link[] }> =>
  (await send(request, await ownerCookie(), "GET", API)).json as { tags: Tag[]; links: Link[] };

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
const filterOf = (page: Page): Locator => page.getByRole("group", { name: "Tag filter", exact: true });
const subsList = (page: Page): Locator => page.getByRole("list", { name: "Subscriptions", exact: true });
const entryOf = (page: Page, name: string): Locator =>
  subsList(page).getByRole("listitem").filter({ has: page.getByRole("heading", { level: 3, name, exact: true }) });
const choiceOf = (page: Page, name: string): Locator => page.getByRole("group", { name: `Tag choice for ${name}`, exact: true });
const names = async (page: Page): Promise<string[]> =>
  (await subsList(page).getByRole("heading", { level: 3 }).allInnerTexts()).map((t) => t.trim()).sort();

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
async function desk(browser: Browser): Promise<{ context: BrowserContext; page: Page }> {
  const o = await newOwnerContext(browser, 1280);
  await openDesk(o.page);
  return o;
}
// Seed S3: tags Work and Fun; Slack and Notion are Work, Netflix is Fun.
async function seedS3(request: APIRequestContext): Promise<void> {
  const work = await addTag(request, "Work");
  const fun = await addTag(request, "Fun");
  const slack = await addSub(request, "Slack");
  const notion = await addSub(request, "Notion");
  const netflix = await addSub(request, "Netflix");
  await link(request, slack, work);
  await link(request, notion, work);
  await link(request, netflix, fun);
}

test("E2E-01: choosing a tag shows only its subscriptions", async ({ browser, request }) => {
  dbReset();
  await seedS3(request);
  const { context, page } = await desk(browser);
  await btn(filterOf(page), "Work").click();
  await expect(subsList(page).getByRole("listitem")).toHaveCount(2);
  expect(await names(page)).toEqual(["Notion", "Slack"]);
  await expect(page.getByRole("heading", { level: 3, name: "Netflix", exact: true })).toHaveCount(0);
  await expect(page.getByText("2 of 3 subscriptions")).toBeVisible();
  await expect(btn(filterOf(page), "Work")).toHaveAttribute("aria-pressed", "true");
  await context.close();
});

test("E2E-02: clear filter shows everything and changes nothing", async ({ browser, request }) => {
  dbReset();
  await seedS3(request);
  const owner = await ownerCookie();
  const s0 = (await send(request, owner, "GET", SUBS_API)).text;
  const t0 = (await send(request, owner, "GET", API)).text;
  const { context, page } = await desk(browser);
  await btn(filterOf(page), "Work").click();
  await btn(page, "Clear filter").click();
  await expect(subsList(page).getByRole("listitem")).toHaveCount(3);
  expect(await names(page)).toEqual(["Netflix", "Notion", "Slack"]);
  await expect(btn(page, "Clear filter")).toHaveCount(0);
  await expect(page.getByText("2 of 3 subscriptions")).toHaveCount(0);
  expect((await send(request, owner, "GET", SUBS_API)).text).toBe(s0);
  expect((await send(request, owner, "GET", API)).text).toBe(t0);
  await context.close();
});

test("E2E-03: untagged shows the subscriptions with no tag", async ({ browser, request }) => {
  dbReset();
  const work = await addTag(request, "Work");
  await link(request, await addSub(request, "Slack"), work);
  await link(request, await addSub(request, "Notion"), work);
  await addSub(request, "Spotify");
  const { context, page } = await desk(browser);
  await btn(filterOf(page), "Untagged").click();
  await expect(subsList(page).getByRole("listitem")).toHaveCount(1);
  expect(await names(page)).toEqual(["Spotify"]);
  await expect(page.getByText("1 of 3 subscriptions")).toBeVisible();
  await context.close();
});

test("E2E-04: a tag nobody has says so", async ({ browser, request }) => {
  dbReset();
  const work = await addTag(request, "Work");
  await addTag(request, "Travel");
  await link(request, await addSub(request, "Slack"), work);
  await link(request, await addSub(request, "Notion"), work);
  const { context, page } = await desk(browser);
  await btn(filterOf(page), "Travel").click();
  await expect(page.getByText("No subscriptions have this tag")).toBeVisible();
  await expect(btn(page, "Clear filter")).toBeVisible();
  await expect(page.getByText("0 of 2 subscriptions")).toBeVisible();
  await expect(subsList(page)).toHaveCount(0);
  await context.close();
});

test("E2E-05: deleting the chosen tag falls back to everything", async ({ browser, request }) => {
  dbReset();
  await seedS3(request);
  const { context, page } = await desk(browser);
  await btn(filterOf(page), "Work").click();
  await btn(areaOf(page), "Delete tag Work").click();
  await btn(areaOf(page).getByRole("group", { name: "Confirm tag delete", exact: true }), "Confirm delete tag").click();
  await expect(subsList(page).getByRole("listitem")).toHaveCount(3);
  await expect(btn(filterOf(page), "Work")).toHaveCount(0);
  await expect(filterOf(page).locator('button[aria-pressed="true"]')).toHaveCount(0);
  await expect(btn(page, "Clear filter")).toHaveCount(0);
  await expect(entryOf(page, "Slack")).toContainText("Untagged");
  await expect(entryOf(page, "Notion")).toContainText("Untagged");
  await expect(entryOf(page, "Netflix")).toContainText("Tag: Fun");
  await context.close();
});

test("E2E-06: re-tagging a subscription while filtered updates the view", async ({ browser, request }) => {
  dbReset();
  const work = await addTag(request, "Work");
  const fun = await addTag(request, "Fun");
  const netflix = await addSub(request, "Netflix");
  await link(request, netflix, fun);
  await link(request, await addSub(request, "Slack"), work);
  const { context, page } = await desk(browser);
  await btn(filterOf(page), "Fun").click();
  await btn(entryOf(page, "Netflix"), "Choose tag for Netflix").click();
  await btn(choiceOf(page, "Netflix"), "Work").click();
  await expect(page.getByRole("heading", { level: 3, name: "Netflix", exact: true })).toHaveCount(0);
  await expect(page.getByText("No subscriptions have this tag")).toBeVisible();
  await expect(page.getByText("0 of 2 subscriptions")).toBeVisible();
  expect((await readAll(request)).links).toContainEqual({ subscriptionId: netflix, tagId: work });
  await context.close();
});

test("E2E-07: the choice is not stored and a reload resets it", async ({ browser, request }) => {
  dbReset();
  await seedS3(request);
  const base = baseUrlOf();
  const context = await browser.newContext({ baseURL: base, viewport: { width: 1280, height: 800 } });
  await context.addCookies([{ name: SESSION_COOKIE, value: await tokenOf(OWNER()), url: base }]);
  const a = await context.newPage();
  const b = await context.newPage();
  await openDesk(a);
  await openDesk(b);
  const before = fs.readFileSync(DB_FILE, "utf8");
  await btn(filterOf(a), "Work").click();
  await expect(a.getByText("2 of 3 subscriptions")).toBeVisible();
  await a.reload();
  await openDesk(a);
  await expect(subsList(a).getByRole("listitem")).toHaveCount(3);
  await expect(filterOf(a).locator('button[aria-pressed="true"]')).toHaveCount(0);
  await expect(a.getByText(/of 3 subscriptions/)).toHaveCount(0);
  await expect(subsList(b).getByRole("listitem")).toHaveCount(3);
  expect(fs.readFileSync(DB_FILE, "utf8")).toBe(before);
  await context.close();
});

test("E2E-08: at 375 px a long tag name wraps in both themes", async ({ browser, request }) => {
  dbReset();
  const long = "W".repeat(30);
  const longId = await addTag(request, long);
  const funId = await addTag(request, "Fun");
  for (let i = 1; i <= 12; i++) {
    const id = await addSub(request, `Sub ${String(i).padStart(2, "0")}`);
    if (i === 1) await link(request, id, longId);
    if (i === 2) await link(request, id, funId);
  }
  const { context, page } = await newOwnerContext(browser, 375);
  await openPhone(page);
  await btn(filterOf(page), long).click();
  for (const theme of ["light", "dark"] as const) {
    await toTheme(page, theme);
    await expect(page.getByText("1 of 12 subscriptions")).toBeVisible();
    await expect(btn(filterOf(page), long)).toBeVisible();
    await expect(btn(filterOf(page), "Fun")).toBeVisible();
    await expect(btn(filterOf(page), "Untagged")).toBeVisible();
    await expect(btn(page, "Clear filter")).toBeVisible();
    const fits = await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
    expect(fits).toBe(true);
    const box = await page.getByRole("group", { name: "Subscriptions toolbar", exact: true }).boundingBox();
    expect((box?.x ?? 0) + (box?.width ?? 9999)).toBeLessThanOrEqual(375);
  }
  await context.close();
});

test("E2E-09: the totals ignore the filter", async ({ browser, request }) => {
  dbReset();
  await seedS3(request);
  const { context, page } = await desk(browser);
  const totals = page.getByRole("list", { name: "Monthly totals", exact: true });
  const before = await totals.innerText();
  await btn(filterOf(page), "Work").click();
  await expect(page.getByText("2 of 3 subscriptions")).toBeVisible();
  expect(before).toContain("24.00");
  expect(await totals.innerText()).toBe(before);
  await context.close();
});

test("E2E-10: with unreadable tags there is no filter", async ({ browser, request }) => {
  dbReset();
  const work = await addTag(request, "Work");
  await link(request, await addSub(request, "Slack"), work);
  await addSub(request, "Netflix");
  dbSetFlag("subscriptionTagsUnreachable");
  const { context, page } = await desk(browser);
  await expect(areaOf(page)).toContainText("The tags could not be loaded.");
  await expect(filterOf(page)).toHaveCount(0);
  await expect(subsList(page).getByRole("listitem")).toHaveCount(2);
  expect(await page.locator("body").innerText()).not.toContain("of 2 subscriptions");
  // the filter does appear once the tags can be read again
  dbUnsetFlag("subscriptionTagsUnreachable");
  await page.reload();
  await openDesk(page);
  await expect(filterOf(page)).toHaveCount(1);
  await context.close();
});

test("E2E-11: with no tags there is no filter", async ({ browser, request }) => {
  dbReset();
  await addSub(request, "Slack");
  const { context, page } = await desk(browser);
  await expect(subsList(page).getByRole("listitem")).toHaveCount(1);
  await expect(filterOf(page)).toHaveCount(0);
  // the filter does appear once a tag exists
  await addTag(request, "Work");
  await page.reload();
  await openDesk(page);
  await expect(filterOf(page)).toHaveCount(1);
  await context.close();
});

test("E2E-12: filtering sends and stores nothing and is on no public page", async ({ browser, request }) => {
  dbReset();
  const tag = await addTag(request, "Hidden-Tag-Zq");
  const sub = await addSub(request, "Hidden-Sub-Zq");
  await link(request, sub, tag);
  const { context, page } = await desk(browser);
  await page.waitForLoadState("networkidle");
  const before = fs.readFileSync(DB_FILE, "utf8");
  const seen: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/api/")) seen.push(r.url());
  });
  await btn(filterOf(page), "Hidden-Tag-Zq").click();
  await btn(filterOf(page), "Untagged").click();
  await btn(page, "Clear filter").click();
  expect(seen).toEqual([]);
  expect(fs.readFileSync(DB_FILE, "utf8")).toBe(before);
  const texts: string[] = [];
  for (const path of ["/", "/blog/", "/rss.xml", "/sitemap.xml"]) texts.push(await (await request.get(path)).text());
  texts.push((await send(request, await ownerCookie(), "GET", "/api/admin/publish/status/")).text);
  for (const t of texts) {
    expect(t).not.toContain("Hidden-Tag-Zq");
    expect(t).not.toContain("Hidden-Sub-Zq");
  }
  await context.close();
});

test("E2E-13: the chosen button is marked by more than colour", async ({ browser, request }) => {
  dbReset();
  await seedS3(request);
  const { context, page } = await desk(browser);
  await btn(filterOf(page), "Work").click();
  await expect(btn(filterOf(page), "Work")).toHaveAttribute("aria-pressed", "true");
  await expect(btn(filterOf(page), "Work")).toContainText("✓");
  for (const n of ["Fun", "Untagged"]) {
    await expect(btn(filterOf(page), n)).toHaveAttribute("aria-pressed", "false");
    await expect(btn(filterOf(page), n)).not.toContainText("✓");
  }
  await expect(page.getByRole("status").filter({ hasText: "2 of 3 subscriptions" })).toHaveCount(1);
  await context.close();
});

test("E2E-14: the buttons are in the tags area's order, then Untagged, then Clear filter", async ({ browser, request }) => {
  dbReset();
  await addTag(request, "Work");
  await addTag(request, "Fun");
  await addSub(request, "Slack");
  const { context, page } = await desk(browser);
  const texts = async (): Promise<string[]> => (await filterOf(page).getByRole("button").allInnerTexts()).map((t) => t.trim());
  expect(await texts()).toEqual(["Fun", "Work", "Untagged"]);
  await btn(filterOf(page), "Work").click();
  await expect(btn(page, "Clear filter")).toBeVisible();
  const after = await texts();
  expect(after).toHaveLength(4);
  expect(after[0]).toBe("Fun");
  expect(after[1]).toMatch(/Work/);
  expect(after[2]).toBe("Untagged");
  expect(after[3]).toBe("Clear filter");
  await context.close();
});

test("E2E-15: choosing the pressed choice again does nothing", async ({ browser, request }) => {
  dbReset();
  await seedS3(request);
  const { context, page } = await desk(browser);
  await btn(filterOf(page), "Work").click();
  const check = async (): Promise<void> => {
    await expect(btn(filterOf(page), "Work")).toHaveAttribute("aria-pressed", "false");
    await expect(btn(filterOf(page), "Fun")).toHaveAttribute("aria-pressed", "true");
    await expect(filterOf(page).locator('button[aria-pressed="true"]')).toHaveCount(1);
    await expect(subsList(page).getByRole("listitem")).toHaveCount(1);
    expect(await names(page)).toEqual(["Netflix"]);
    await expect(page.getByText("1 of 3 subscriptions")).toBeVisible();
  };
  await btn(filterOf(page), "Fun").click();
  await check();
  await btn(filterOf(page), "Fun").click();
  await check();
  await context.close();
});

test("E2E-16: one subscription is singular", async ({ browser, request }) => {
  dbReset();
  const work = await addTag(request, "Work");
  await link(request, await addSub(request, "Slack"), work);
  const { context, page } = await desk(browser);
  await btn(filterOf(page), "Work").click();
  await expect(page.getByText("1 of 1 subscription", { exact: true })).toBeVisible();
  await expect(page.getByText("1 of 1 subscriptions")).toHaveCount(0);
  await context.close();
});
