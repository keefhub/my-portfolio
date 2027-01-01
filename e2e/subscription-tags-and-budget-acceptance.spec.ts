import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";
import { toTheme } from "./support/theme";

// Intent acceptance for docs/requirements/subscription-tags-and-budget-intent.md. Every test goes through the running
// app (the built site served by `next start` and the stand-in database, search and answer services of
// playwright.config.ts). Helpers are file-local copies of the ones in the slices' own specs.
//
// Intent lines (numbered in order):
//   5.1 owner-only before any database call   5.2 no data public / in Publish / search / Ask / counts / Overview / outside
//   5.3 a filter changes nothing               5.4 deleting a tag keeps every subscription
//   5.5 at most one tag per subscription       5.6 no currencies added together, nothing converted
//   5.7 server refuses bad income              5.8 no new dependency, setting, outside service or scheduler
//   5.9 375 px, both themes, tokens only
//   6.1 tag create/rename/delete + reload      6.2 tag a subscription + reload     6.3 filter and clear
//   6.4 delete a tag in use                    6.5 income + currency + reload      6.6 pie slices, amount and share
//   6.7 other currency named, not in the pie   6.8 over income / income not set    6.9 refused for non-owner
//   6.10 375 px both themes

test.describe.configure({ mode: "default" });

const STAND_IN_PREFIX = "stand-in:";
const afterPrefix = (value: string): string => (value.startsWith(STAND_IN_PREFIX) ? value.slice(STAND_IN_PREFIX.length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");
const EMBED_DIR = afterPrefix(process.env.DEEPINFRA_API_KEY ?? "");
const ANSWER_DIR = afterPrefix(process.env.ANTHROPIC_API_KEY ?? "");

const PANEL = "/bright-warm-greenhouse/";
const SUBS = "/api/admin/subscriptions/";
const TAGS = "/api/admin/subscriptions/tags/";
const INCOME = "/api/admin/subscriptions/income/";
const ASSISTANT = "/api/admin/assistant/";
const PUBLISH = "/api/admin/publish/";
const PUBLISH_STATUS = "/api/admin/publish/status/";
const PUBLIC_URLS = ["/", "/blog/", "/rss.xml", "/sitemap.xml", "/robots.txt"];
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
function resetServices(): void {
  for (const dir of [EMBED_DIR, ANSWER_DIR]) {
    expect(dir, "the test run sets the stand-in service settings").not.toBe("");
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
  }
}
function linesOf(file: string): unknown[] {
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, "utf8")
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as unknown);
}
const embedLines = (): unknown[] => linesOf(path.join(EMBED_DIR, "received.jsonl"));
const answerLines = (): { body: Record<string, unknown> }[] => linesOf(path.join(ANSWER_DIR, "received.jsonl")) as { body: Record<string, unknown> }[];
const setAssistantReply = (value: unknown): void =>
  fs.writeFileSync(path.join(ANSWER_DIR, "assistant-reply"), typeof value === "string" ? value : JSON.stringify(value));

test.beforeEach(() => {
  dbReset();
  resetServices();
});
test.afterEach(() => {
  if (DB_FILE !== "" && fs.existsSync(DB_FILE)) {
    for (const key of ["unreachable", "subscriptionsUnreachable", "subscriptionTagsUnreachable", "subscriptionIncomeUnreachable"]) dbUnsetFlag(key);
  }
});

type Reply = { status: number; text: string; json: unknown };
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
  let payload: string | undefined = raw;
  if (data !== undefined) payload = JSON.stringify(data);
  if (payload !== undefined) headers["content-type"] = "application/json";
  const res = await request.fetch(url, { method, headers, data: payload, maxRedirects: 0 });
  const text = await res.text();
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status(), text, json };
}

// ---- data helpers (through the owner-only routes, as the slices' own specs do) ----
type Tag = { id: string; name: string };
type Link = { subscriptionId: string; tagId: string };
type Sub = { id: string; name: string; price: number; currency: string; period: string; day: number; month: number | null };
async function addTag(request: APIRequestContext, name: string): Promise<string> {
  const r = await send(request, await ownerCookie(), "POST", TAGS, { name });
  expect([r.status, name]).toEqual([200, name]);
  return (r.json as { tag: Tag }).tag.id;
}
async function addSub(
  request: APIRequestContext,
  name: string,
  price: number,
  opts: { currency?: string; period?: "monthly" | "yearly" } = {},
): Promise<string> {
  const period = opts.period ?? "monthly";
  const r = await send(request, await ownerCookie(), "POST", SUBS, {
    name,
    price,
    currency: opts.currency ?? "SGD",
    period,
    day: 3,
    month: period === "yearly" ? 6 : null,
  });
  expect([r.status, name]).toEqual([200, name]);
  return (r.json as { subscription: { id: string } }).subscription.id;
}
async function link(request: APIRequestContext, subId: string, tagId: string | null): Promise<Reply> {
  return send(request, await ownerCookie(), "PATCH", `${TAGS}?subscriptionId=${subId}`, { tagId });
}
async function putIncome(request: APIRequestContext, amount: number, currency: string): Promise<void> {
  expect((await send(request, await ownerCookie(), "PUT", INCOME, { amount, currency })).status).toBe(200);
}
const readTags = async (request: APIRequestContext): Promise<{ tags: Tag[]; links: Link[] }> =>
  (await send(request, await ownerCookie(), "GET", TAGS)).json as { tags: Tag[]; links: Link[] };
const readSubs = async (request: APIRequestContext): Promise<Sub[]> =>
  ((await send(request, await ownerCookie(), "GET", SUBS)).json as { subscriptions: Sub[] }).subscriptions;
const readIncome = async (request: APIRequestContext): Promise<unknown> => (await send(request, await ownerCookie(), "GET", INCOME)).json;

// ---- browser helpers ----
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
const tagsArea = (page: Page): Locator => page.getByRole("group", { name: "Subscription tags", exact: true });
const tagList = (page: Page): Locator => tagsArea(page).getByRole("list", { name: "All subscription tags", exact: true });
const tagNameBox = (page: Page): Locator => page.getByRole("dialog").getByLabel("Tag name", { exact: true });
const subsList = (page: Page): Locator => page.getByRole("list", { name: "Subscriptions", exact: true });
const entryOf = (page: Page, name: string): Locator =>
  subsList(page).getByRole("listitem").filter({ has: page.getByRole("heading", { level: 3, name, exact: true }) });
const choiceOf = (page: Page, name: string): Locator => page.getByRole("group", { name: `Tag choice for ${name}`, exact: true });
const filterOf = (page: Page): Locator => page.getByRole("group", { name: "Tag filter", exact: true });
const incomeBox = (page: Page): Locator => page.getByRole("group", { name: "Monthly income", exact: true });
const panelOf = (page: Page): Locator => page.getByRole("group", { name: "Spend by tag", exact: true });
const slices = (page: Page): Locator => panelOf(page).getByRole("list", { name: "Spend by tag slices", exact: true }).getByRole("listitem");
const pieOf = (page: Page): Locator => panelOf(page).getByRole("img", { name: "Pie chart of monthly spend by tag", exact: true });
const sectors = (page: Page): Locator => pieOf(page).locator("path.recharts-sector");
const names = async (page: Page): Promise<string[]> =>
  (await subsList(page).getByRole("heading", { level: 3 }).allInnerTexts()).map((t) => t.trim()).sort();
async function openDesk(page: Page): Promise<void> {
  await page.goto(PANEL);
  await btn(adminMenu(page), "Subscriptions").click();
  await expect(tagsArea(page)).toBeVisible();
}
async function openPhone(page: Page): Promise<void> {
  await page.goto(PANEL);
  await btn(mainBar(page), "Menu").click();
  await btn(sheetOf(page), "Subscriptions").click();
  await expect(sheetOf(page)).toBeHidden();
  await expect(tagsArea(page)).toBeVisible();
}
async function desk(browser: Browser): Promise<{ context: BrowserContext; page: Page }> {
  const o = await newOwnerContext(browser, 1280);
  await openDesk(o.page);
  return o;
}

// =====================================================================================================
// §6.1: tags are created, renamed and deleted in the section
// =====================================================================================================

test("E2E-ACC-01: the owner creates a tag, renames it and deletes it in the Subscriptions section, and each change is still there after a reload (§6.1)", async ({ browser, request }) => {
  const { context, page } = await desk(browser);
  await expect(tagsArea(page)).toContainText("No tags yet.");

  await btn(page.getByRole("group", { name: "Subscriptions toolbar", exact: true }), "Add tag").click();
  await tagNameBox(page).fill("Work");
  await btn(page.getByRole("dialog"), "Save tag").click();
  await expect(tagList(page).getByRole("listitem")).toHaveCount(1);
  await page.reload();
  await btn(adminMenu(page), "Subscriptions").click();
  await expect(tagList(page).getByRole("listitem")).toHaveCount(1);
  await expect(tagList(page).getByRole("listitem")).toContainText("Work");

  await btn(tagsArea(page), "Rename tag Work").click();
  await tagNameBox(page).fill("Office");
  await btn(page.getByRole("dialog"), "Save tag").click();
  await expect(tagList(page).getByRole("listitem")).toContainText("Office");
  await page.reload();
  await btn(adminMenu(page), "Subscriptions").click();
  await expect(tagList(page).getByRole("listitem")).toHaveCount(1);
  await expect(tagList(page).getByRole("listitem")).toContainText("Office");
  await expect(tagList(page).getByRole("listitem")).not.toContainText("Work");

  await btn(tagsArea(page), "Delete tag Office").click();
  await btn(tagsArea(page).getByRole("group", { name: "Confirm tag delete", exact: true }), "Confirm delete tag").click();
  await expect(tagList(page).getByRole("listitem")).toHaveCount(0);
  await page.reload();
  await btn(adminMenu(page), "Subscriptions").click();
  await expect(tagsArea(page)).toContainText("No tags yet.");
  expect((await readTags(request)).tags).toEqual([]);
  await context.close();
});

// =====================================================================================================
// §6.2: a subscription is tagged or untagged
// =====================================================================================================

test("E2E-ACC-02: the owner gives a subscription a tag and removes it again, and the list shows the tag after each reload (§6.2)", async ({ browser, request }) => {
  await addTag(request, "Work");
  await addSub(request, "Notion", 8);
  const { context, page } = await desk(browser);
  await expect(entryOf(page, "Notion")).toContainText("Untagged");
  await btn(entryOf(page, "Notion"), "Choose tag for Notion").click();
  await btn(choiceOf(page, "Notion"), "Work").click();
  await expect(entryOf(page, "Notion")).toContainText("Tag: Work");
  await page.reload();
  await btn(adminMenu(page), "Subscriptions").click();
  await expect(entryOf(page, "Notion")).toContainText("Tag: Work");

  await btn(entryOf(page, "Notion"), "Choose tag for Notion").click();
  await btn(choiceOf(page, "Notion"), "Remove tag").click();
  await expect(entryOf(page, "Notion")).toContainText("Untagged");
  await page.reload();
  await btn(adminMenu(page), "Subscriptions").click();
  await expect(entryOf(page, "Notion")).toContainText("Untagged");
  await expect(entryOf(page, "Notion")).not.toContainText("Tag:");
  expect((await readTags(request)).tags.map((t) => t.name)).toEqual(["Work"]);
  await context.close();
});

// =====================================================================================================
// §6.3 and §5.3: the filter only hides rows
// =====================================================================================================

test("E2E-ACC-03: choosing a tag in the filter shows only its subscriptions, clearing shows them all, and no subscription, tag or link was changed (§6.3, §5.3)", async ({ browser, request }) => {
  const work = await addTag(request, "Work");
  const fun = await addTag(request, "Fun");
  await link(request, await addSub(request, "Slack", 7), work);
  await link(request, await addSub(request, "Notion", 8), work);
  await link(request, await addSub(request, "Netflix", 15), fun);
  await addSub(request, "Gym", 40);
  const subsBefore = (await send(request, await ownerCookie(), "GET", SUBS)).text;
  const tagsBefore = (await send(request, await ownerCookie(), "GET", TAGS)).text;
  const stored = fs.readFileSync(DB_FILE, "utf8");

  const { context, page } = await desk(browser);
  const writes: string[] = [];
  page.on("request", (r) => {
    if (r.method() !== "GET" && new URL(r.url()).pathname.startsWith("/api/admin/")) writes.push(r.method() + " " + new URL(r.url()).pathname);
  });
  await expect(subsList(page).getByRole("listitem")).toHaveCount(4);
  await btn(filterOf(page), "Work").click();
  await expect(subsList(page).getByRole("listitem")).toHaveCount(2);
  expect(await names(page)).toEqual(["Notion", "Slack"]);
  await expect(page.getByText("2 of 4 subscriptions")).toBeVisible();
  await btn(filterOf(page), "Fun").click();
  expect(await names(page)).toEqual(["Netflix"]);
  await btn(page, "Clear filter").click();
  await expect(subsList(page).getByRole("listitem")).toHaveCount(4);
  expect(await names(page)).toEqual(["Gym", "Netflix", "Notion", "Slack"]);

  expect(writes).toEqual([]);
  expect((await send(request, await ownerCookie(), "GET", SUBS)).text).toBe(subsBefore);
  expect((await send(request, await ownerCookie(), "GET", TAGS)).text).toBe(tagsBefore);
  expect(fs.readFileSync(DB_FILE, "utf8")).toBe(stored);
  await context.close();
});

// =====================================================================================================
// §6.4 and §5.4: deleting a tag in use
// =====================================================================================================

test("E2E-ACC-04: deleting a tag that subscriptions use leaves every subscription in the list, shown as Untagged, also after a reload (§6.4, §5.4)", async ({ browser, request }) => {
  const work = await addTag(request, "Work");
  const fun = await addTag(request, "Fun");
  await link(request, await addSub(request, "Slack", 7), work);
  await link(request, await addSub(request, "Notion", 8), work);
  await link(request, await addSub(request, "Netflix", 15), fun);
  const before = (await readSubs(request)).map((s) => JSON.stringify(s)).sort();

  const { context, page } = await desk(browser);
  await btn(tagsArea(page), "Delete tag Work").click();
  await btn(tagsArea(page).getByRole("group", { name: "Confirm tag delete", exact: true }), "Confirm delete tag").click();
  for (const reload of [false, true]) {
    if (reload) {
      await page.reload();
      await btn(adminMenu(page), "Subscriptions").click();
    }
    await expect(subsList(page).getByRole("listitem")).toHaveCount(3);
    await expect(entryOf(page, "Slack")).toContainText("Untagged");
    await expect(entryOf(page, "Notion")).toContainText("Untagged");
    await expect(entryOf(page, "Netflix")).toContainText("Tag: Fun");
  }
  expect((await readSubs(request)).map((s) => JSON.stringify(s)).sort()).toEqual(before);
  expect((await readTags(request)).tags.map((t) => t.name)).toEqual(["Fun"]);
  await context.close();
});

// =====================================================================================================
// §6.5: the income
// =====================================================================================================

test("E2E-ACC-05: the owner sets the monthly income with a currency, changes the currency, and both are still there after a reload (§6.5)", async ({ browser, request }) => {
  const { context, page } = await desk(browser);
  await expect(incomeBox(page)).toContainText("Monthly income is not set");
  await page.getByRole("group", { name: "Subscriptions toolbar", exact: true }).getByRole("button", { name: /^(Set|Change) income$/ }).click();
  await page.getByRole("dialog", { name: "Monthly income", exact: true }).getByLabel("Income amount", { exact: true }).fill("4200");
  await page.getByRole("dialog", { name: "Monthly income", exact: true }).getByLabel("Income currency", { exact: true }).selectOption("SGD");
  await btn(page.getByRole("dialog", { name: "Monthly income", exact: true }), "Save income").click();
  await expect(incomeBox(page)).toContainText("SGD 4,200.00");
  await page.reload();
  await btn(adminMenu(page), "Subscriptions").click();
  await expect(incomeBox(page)).toContainText("SGD 4,200.00");

  await page.getByRole("group", { name: "Subscriptions toolbar", exact: true }).getByRole("button", { name: /^(Set|Change) income$/ }).click();
  await page.getByRole("dialog", { name: "Monthly income", exact: true }).getByLabel("Income amount", { exact: true }).fill("3000");
  await page.getByRole("dialog", { name: "Monthly income", exact: true }).getByLabel("Income currency", { exact: true }).selectOption("USD");
  await btn(page.getByRole("dialog", { name: "Monthly income", exact: true }), "Save income").click();
  await page.reload();
  await btn(adminMenu(page), "Subscriptions").click();
  await expect(incomeBox(page)).toContainText("USD 3,000.00");
  await expect(incomeBox(page)).not.toContainText("4,200");
  expect(await readIncome(request)).toEqual({ income: { amount: 3000, currency: "USD" } });
  await context.close();
});

// =====================================================================================================
// §6.6: the pie
// =====================================================================================================

test("E2E-ACC-06: with an income set, the pie has one slice per tag used in the income's currency, an Untagged slice and a Left over slice, each with its monthly amount and share, a yearly price as a twelfth (§6.6)", async ({ browser, request }) => {
  await putIncome(request, 1000, "SGD");
  const ent = await addTag(request, "Entertainment");
  const work = await addTag(request, "Work");
  await addTag(request, "Unused");
  await link(request, await addSub(request, "Netflix", 20), ent);
  await link(request, await addSub(request, "Spotify", 10), ent);
  await link(request, await addSub(request, "Domain", 600, { period: "yearly" }), work);
  await addSub(request, "Gym", 40);
  const { context, page } = await desk(browser);
  await expect(slices(page)).toHaveCount(4);
  await expect(slices(page).nth(0)).toHaveText("Entertainment: SGD 30.00 (3%)");
  await expect(slices(page).nth(1)).toHaveText("Work: SGD 50.00 (5%)");
  await expect(slices(page).nth(2)).toHaveText("Untagged: SGD 40.00 (4%)");
  await expect(slices(page).nth(3)).toHaveText("Left over: SGD 880.00 (88%)");
  await expect(sectors(page)).toHaveCount(4);
  await expect(panelOf(page)).not.toContainText("Unused");
  await expect(panelOf(page)).toContainText("Total: SGD 1,000.00");
  await context.close();

  // A tag with no untagged subscription draws no Untagged slice.
  dbReset();
  await putIncome(request, 100, "SGD");
  await link(request, await addSub(request, "Netflix", 20), await addTag(request, "Fun"));
  const second = await desk(browser);
  await expect(slices(second.page)).toHaveCount(2);
  await expect(slices(second.page).filter({ hasText: "Untagged" })).toHaveCount(0);
  await expect(slices(second.page).nth(1)).toHaveText("Left over: SGD 80.00 (80%)");
  await second.context.close();
});

// =====================================================================================================
// §6.7 and §5.6: other currencies
// =====================================================================================================

test("E2E-ACC-07: a subscription in another currency is not in the pie, is named as not in this chart, and its price is never added to or subtracted from anything (§6.7, §5.6)", async ({ browser, request }) => {
  await putIncome(request, 1000, "SGD");
  const work = await addTag(request, "Work");
  await link(request, await addSub(request, "Hosting", 100), work);
  await link(request, await addSub(request, "Notion", 999, { currency: "USD" }), work);
  await addSub(request, "Domain", 777, { currency: "EUR", period: "yearly" });
  const { context, page } = await desk(browser);
  await expect(slices(page)).toHaveCount(2);
  await expect(slices(page).nth(0)).toHaveText("Work: SGD 100.00 (10%)");
  await expect(slices(page).nth(1)).toHaveText("Left over: SGD 900.00 (90%)");
  await expect(panelOf(page)).toContainText("Not in this chart: ");
  await expect(panelOf(page)).toContainText("Notion (USD)");
  await expect(panelOf(page)).toContainText("Domain (EUR)");
  await expect(panelOf(page)).toContainText("Total: SGD 1,000.00");
  const text = await panelOf(page).innerText();
  for (const bad of ["999", "777", "1,099", "1099", "USD 99", "EUR 64"]) expect(text, bad).not.toContain(bad);
  await context.close();

  // Income in a currency with no subscription: Left over is the whole income, and nothing is converted.
  dbReset();
  await putIncome(request, 3000, "USD");
  await addSub(request, "Netflix", 20);
  const second = await desk(browser);
  await expect(slices(second.page)).toHaveCount(1);
  await expect(slices(second.page).nth(0)).toHaveText("Left over: USD 3,000.00 (100%)");
  await expect(panelOf(second.page)).toContainText("Not in this chart: Netflix (SGD)");
  await second.context.close();
});

// =====================================================================================================
// §6.8: over income and income not set
// =====================================================================================================

test("E2E-ACC-08: with spend above the income the chart has no Left over slice and says by how much; with no income it shows the spend by tag and says income is not set (§6.8)", async ({ browser, request }) => {
  const work = await addTag(request, "Work");
  await link(request, await addSub(request, "Hosting", 400), work);
  await addSub(request, "Plan", 220.5);

  const noIncome = await desk(browser);
  await expect(slices(noIncome.page)).toHaveCount(2);
  await expect(slices(noIncome.page).nth(0)).toHaveText("Work: SGD 400.00 (64%)");
  await expect(slices(noIncome.page).nth(1)).toHaveText("Untagged: SGD 220.50 (36%)");
  await expect(panelOf(noIncome.page)).toContainText("Income is not set");
  expect(await panelOf(noIncome.page).innerText()).not.toContain("Left over");
  await noIncome.context.close();

  await putIncome(request, 500, "SGD");
  const over = await desk(browser);
  await expect(slices(over.page)).toHaveCount(2);
  await expect(slices(over.page).filter({ hasText: "Left over" })).toHaveCount(0);
  await expect(panelOf(over.page)).toContainText("Spending is SGD 120.50 over your income");
  expect(await panelOf(over.page).innerText()).not.toContain("Income is not set");
  await over.context.close();
});

// =====================================================================================================
// §6.9 and §5.1: owner-only, before any database call
// =====================================================================================================

test("E2E-ACC-09: a signed-out or non-owner request to the tags or the income is refused before any database call and reveals nothing (§6.9, §5.1)", async ({ request }) => {
  const owner = await ownerCookie();
  const work = await addTag(request, "Work");
  const sub = await addSub(request, "Secret-Plan-Zq", 12.34);
  await link(request, sub, work);
  await putIncome(request, 4321.98, "EUR");
  const stored = JSON.stringify(readDbFile());

  const attempts = async (cookie: string | null, status: number, error: string): Promise<void> => {
    const replies = [
      await send(request, cookie, "GET", TAGS),
      await send(request, cookie, "POST", TAGS, { name: "Hacker" }),
      await send(request, cookie, "PUT", `${TAGS}?id=${work}`, { name: "Hacker" }),
      await send(request, cookie, "DELETE", `${TAGS}?id=${work}`),
      await send(request, cookie, "DELETE", `${TAGS}?id=not-an-id`),
      await send(request, cookie, "PATCH", `${TAGS}?subscriptionId=${sub}`, { tagId: null }),
      await send(request, cookie, "PATCH", `${TAGS}?subscriptionId=${sub}`, undefined, "not json"),
      await send(request, cookie, "GET", INCOME),
      await send(request, cookie, "PUT", INCOME, { amount: 1, currency: "USD" }),
      await send(request, cookie, "PUT", INCOME, undefined, "not json"),
    ];
    for (const r of replies) {
      expect([r.status, r.json]).toEqual([status, { error }]);
      for (const word of ["Work", "Secret-Plan-Zq", "4321", "4,321", "EUR", "Hacker"]) expect(r.text).not.toContain(word);
    }
  };
  await attempts(null, 401, "not-signed-in");
  await attempts(await otherCookie(), 403, "not-allowed");
  // The same answers with the database broken prove the check ran before any database call.
  for (const flag of ["unreachable", "subscriptionTagsUnreachable", "subscriptionIncomeUnreachable"]) {
    dbSetFlag(flag);
    await attempts(null, 401, "not-signed-in");
    await attempts(await otherCookie(), 403, "not-allowed");
    dbUnsetFlag(flag);
  }
  expect(JSON.stringify(readDbFile())).toBe(stored);
  expect((await readTags(request)).tags).toEqual([{ id: work, name: "Work" }]);
  expect(await readIncome(request)).toEqual({ income: { amount: 4321.98, currency: "EUR" } });
  expect((await send(request, owner, "GET", TAGS)).status).toBe(200);
});

test("E2E-ACC-10: a visitor and another Google account see no Subscriptions section, no tag and no income in the panel (§6.9, §5.1)", async ({ browser, request }) => {
  await link(request, await addSub(request, "Secret-Plan-Zq", 12.34), await addTag(request, "Secret-Tag-Zq"));
  await putIncome(request, 4321.98, "EUR");
  const base = baseUrlOf();
  const visitor = await browser.newContext({ baseURL: base });
  const visitorPage = await visitor.newPage();
  await visitorPage.goto(PANEL);
  await expect(visitorPage.getByText("Sign in with Google").first()).toBeVisible();
  await expect(visitorPage.getByRole("button", { name: "Subscriptions" })).toHaveCount(0);
  const visitorText = await visitorPage.locator("body").innerText();
  for (const word of ["Secret-Tag-Zq", "Secret-Plan-Zq", "4,321", "Monthly income"]) expect(visitorText).not.toContain(word);
  await visitor.close();

  const stranger = await browser.newContext({ baseURL: base });
  await stranger.addCookies([{ name: SESSION_COOKIE, value: await tokenOf(OTHER()), url: base }]);
  const strangerPage = await stranger.newPage();
  await strangerPage.goto(PANEL);
  await expect(strangerPage.getByText("This account is not allowed to use the admin panel.").first()).toBeVisible();
  await expect(strangerPage.getByRole("button", { name: "Subscriptions" })).toHaveCount(0);
  const strangerText = await strangerPage.locator("body").innerText();
  for (const word of ["Secret-Tag-Zq", "Secret-Plan-Zq", "4,321", "Monthly income"]) expect(strangerText).not.toContain(word);
  await stranger.close();
});

// =====================================================================================================
// §5.7: the server refuses a bad income
// =====================================================================================================

test("E2E-ACC-11: the server refuses an income that is negative, not a number, or in a currency outside the seven, and the saved income stays (§5.7)", async ({ request, browser }) => {
  const owner = await ownerCookie();
  await putIncome(request, 4200, "SGD");
  const bad: Array<[string, unknown, string | undefined]> = [
    ["negative", { amount: -5, currency: "SGD" }, undefined],
    ["negative tiny", { amount: -0.01, currency: "SGD" }, undefined],
    ["text", { amount: "abc", currency: "SGD" }, undefined],
    ["numeric text", { amount: "4200", currency: "SGD" }, undefined],
    ["boolean", { amount: true, currency: "SGD" }, undefined],
    ["null", { amount: null, currency: "SGD" }, undefined],
    ["currency CHF", { amount: 4200, currency: "CHF" }, undefined],
    ["currency lower case", { amount: 4200, currency: "sgd" }, undefined],
    ["currency missing", { amount: 4200 }, undefined],
    ["currency number", { amount: 4200, currency: 1 }, undefined],
    ["not json", undefined, "not json"],
  ];
  for (const [label, data, raw] of bad) {
    const r = await send(request, owner, "PUT", INCOME, data, raw);
    expect([label, r.status]).toEqual([label, 400]);
    expect(r.json, label).toEqual({ error: expect.any(String) });
    expect(await readIncome(request), label).toEqual({ income: { amount: 4200, currency: "SGD" } });
  }
  // Every one of the seven currencies is accepted.
  for (const currency of ["SGD", "USD", "EUR", "GBP", "MYR", "AUD", "JPY"]) {
    expect((await send(request, owner, "PUT", INCOME, { amount: 1, currency })).status, currency).toBe(200);
  }

  // The section itself shows a message and saves nothing for a bad amount.
  await putIncome(request, 4200, "SGD");
  const { context, page } = await desk(browser);
  await page.getByRole("group", { name: "Subscriptions toolbar", exact: true }).getByRole("button", { name: /^(Set|Change) income$/ }).click();
  await page.getByRole("dialog", { name: "Monthly income", exact: true }).getByLabel("Income amount", { exact: true }).fill("-5");
  await btn(page.getByRole("dialog", { name: "Monthly income", exact: true }), "Save income").click();
  await expect(page.getByRole("dialog", { name: "Monthly income", exact: true }).getByRole("alert")).toHaveText("The income cannot be negative.");
  await page.getByRole("dialog", { name: "Monthly income", exact: true }).getByLabel("Income amount", { exact: true }).fill("abc");
  await btn(page.getByRole("dialog", { name: "Monthly income", exact: true }), "Save income").click();
  await expect(page.getByRole("dialog", { name: "Monthly income", exact: true }).getByRole("alert")).toHaveText("The income must be a number, for example 4200.");
  await page.reload();
  await btn(adminMenu(page), "Subscriptions").click();
  await expect(incomeBox(page)).toContainText("SGD 4,200.00");
  expect(await readIncome(request)).toEqual({ income: { amount: 4200, currency: "SGD" } });
  await context.close();
});

// =====================================================================================================
// §5.5: at most one tag
// =====================================================================================================

test("E2E-ACC-12: a subscription never has more than one tag: a second tag replaces the first, a request for two tags is refused, and a stored link is never doubled (§5.5)", async ({ browser, request }) => {
  const owner = await ownerCookie();
  const work = await addTag(request, "Work");
  const fun = await addTag(request, "Fun");
  const notion = await addSub(request, "Notion", 8);
  expect((await link(request, notion, work)).status).toBe(200);
  expect((await link(request, notion, work)).status).toBe(200);
  expect((await readTags(request)).links).toEqual([{ subscriptionId: notion, tagId: work }]);
  expect((await link(request, notion, fun)).status).toBe(200);
  expect((await readTags(request)).links).toEqual([{ subscriptionId: notion, tagId: fun }]);

  for (const [label, data] of [
    ["two ids", { tagId: [work, fun] }],
    ["two keys", { tagId: work, tagIds: [work, fun] }],
    ["list key", { tagIds: [work, fun] }],
  ] as Array<[string, unknown]>) {
    const r = await send(request, owner, "PATCH", `${TAGS}?subscriptionId=${notion}`, data);
    expect([label, r.status]).toEqual([label, 400]);
    expect((await readTags(request)).links, label).toEqual([{ subscriptionId: notion, tagId: fun }]);
  }
  const unknown = await send(request, owner, "PATCH", `${TAGS}?subscriptionId=${notion}`, { tagId: GONE });
  expect(unknown.status).toBe(404);
  expect((await readTags(request)).links).toEqual([{ subscriptionId: notion, tagId: fun }]);

  // In the section a subscription shows exactly one tag, and choosing another replaces it.
  const { context, page } = await desk(browser);
  await expect(entryOf(page, "Notion")).toContainText("Tag: Fun");
  await btn(entryOf(page, "Notion"), "Choose tag for Notion").click();
  await btn(choiceOf(page, "Notion"), "Work").click();
  await expect(entryOf(page, "Notion")).toContainText("Tag: Work");
  await expect(entryOf(page, "Notion")).not.toContainText("Fun");
  await context.close();
  expect((await readTags(request)).links).toEqual([{ subscriptionId: notion, tagId: work }]);
});

// =====================================================================================================
// §5.6: no figure adds currencies
// =====================================================================================================

test("E2E-ACC-13: no monthly total, slice or Left over figure adds amounts of different currencies; the totals stay one per currency (§5.6)", async ({ browser, request }) => {
  await putIncome(request, 1000, "SGD");
  const work = await addTag(request, "Work");
  await link(request, await addSub(request, "Hosting", 100), work);
  await link(request, await addSub(request, "Notion", 50, { currency: "USD" }), work);
  await link(request, await addSub(request, "Domain", 1200, { currency: "JPY", period: "yearly" }), work);
  const { context, page } = await desk(browser);
  const totals = (await page.getByRole("list", { name: "Monthly totals", exact: true }).getByRole("listitem").allTextContents()).map((t) => t.trim());
  expect(totals).toHaveLength(3);
  expect(totals.join("|")).toContain("SGD 100.00");
  expect(totals.join("|")).toContain("USD 50.00");
  expect(totals.join("|")).toContain("JPY 100.00");
  await expect(slices(page)).toHaveCount(2);
  await expect(slices(page).nth(0)).toHaveText("Work: SGD 100.00 (10%)");
  await expect(slices(page).nth(1)).toHaveText("Left over: SGD 900.00 (90%)");
  const text = await panelOf(page).innerText();
  for (const bad of ["150", "250", "1,150", "850", "USD 100", "JPY 200"]) expect(text, bad).not.toContain(bad);
  // Filtering by the tag keeps the three currencies apart as well.
  await btn(filterOf(page), "Work").click();
  await expect(subsList(page).getByRole("listitem")).toHaveCount(3);
  await context.close();
});

// =====================================================================================================
// §5.2: nothing public, in Publish, search, Ask, counts, Overview or outside
// =====================================================================================================

test("E2E-ACC-14: no public page, feed or sitemap shows a tag, the income or the chart, also after Publish; Publish status and the Not live list never list them (§5.2)", async ({ request }) => {
  const owner = await ownerCookie();
  const before = await send(request, owner, "GET", PUBLISH_STATUS);
  expect(before.status).toBe(200);
  await link(request, await addSub(request, "Secret-Plan-Zq", 7.77), await addTag(request, "Secret-Tag-Zq"));
  await putIncome(request, 4321.98, "EUR");
  const secrets = ["Secret-Tag-Zq", "Secret-Plan-Zq", "7.77", "4321", "4,321", "Left over", "Monthly income", "Spend by tag"];
  const checkPublic = async (label: string): Promise<void> => {
    for (const url of PUBLIC_URLS) {
      const r = await send(request, null, "GET", url);
      expect([label, url, r.status]).toEqual([label, url, 200]);
      for (const secret of secrets) expect([label, url, secret, r.text.includes(secret)]).toEqual([label, url, secret, false]);
    }
  };
  await checkPublic("before publish");
  const after = await send(request, owner, "GET", PUBLISH_STATUS);
  expect(after.text).toBe(before.text);
  expect((after.json as { changes: unknown[] }).changes).toEqual([]);
  expect((await send(request, owner, "POST", PUBLISH)).status).toBe(200);
  await checkPublic("after publish");
  const finalStatus = await send(request, owner, "GET", PUBLISH_STATUS);
  for (const secret of secrets) expect(finalStatus.text).not.toContain(secret);
  expect((finalStatus.json as { changes: unknown[] }).changes).toEqual([]);
  for (const key of Object.keys(readDbFile())) expect(key).not.toMatch(/version|history/);
});

test("E2E-ACC-15: no public page loads the tag, income or chart code, and none of it appears in the Overview, the menu counts or the Overview assistant's request (§5.2)", async ({ browser, request }) => {
  const owner = await ownerCookie();
  await link(request, await addSub(request, "Secret-Plan-Zq", 7.77, { currency: "EUR" }), await addTag(request, "Secret-Tag-Zq"));
  await putIncome(request, 4321.98, "EUR");
  for (const url of ["/", "/blog/"]) {
    const html = (await send(request, null, "GET", url)).text;
    const scripts = [...html.matchAll(/<script\b[^>]*\ssrc="([^"]+\.js[^"]*)"/g)].map((m) => m[1].replace(/&amp;/g, "&"));
    for (const src of scripts) {
      const code = await (await request.get(src)).text();
      for (const needle of ["/api/admin/subscriptions", "recharts-sector", "recharts-wrapper"]) {
        expect([url, src, needle, code.includes(needle)]).toEqual([url, src, needle, false]);
      }
    }
  }
  const { context, page } = await newOwnerContext(browser, 1280);
  await page.goto(PANEL);
  await expect(page.getByRole("heading", { name: "Overview" }).first()).toBeVisible();
  const overview = await page.locator("body").innerText();
  for (const word of ["Secret-Tag-Zq", "Secret-Plan-Zq", "4,321", "Monthly income", "Left over"]) expect(overview).not.toContain(word);
  expect(await adminMenu(page).innerText()).not.toMatch(/Subscriptions\s*\d/);
  await context.close();

  // Using the section as a person does sends nothing to any outside service.
  const used = await desk(browser);
  await expect(panelOf(used.page)).toContainText("Secret-Tag-Zq");
  await btn(filterOf(used.page), "Secret-Tag-Zq").click();
  await used.page.getByRole("group", { name: "Subscriptions toolbar", exact: true }).getByRole("button", { name: /^(Set|Change) income$/ }).click();
  await used.page.getByRole("dialog", { name: "Monthly income", exact: true }).getByLabel("Income amount", { exact: true }).fill("5000");
  await btn(used.page.getByRole("dialog", { name: "Monthly income", exact: true }), "Save income").click();
  await expect(incomeBox(used.page)).toContainText("EUR 5,000.00");
  await used.context.close();
  expect(embedLines()).toEqual([]);
  expect(answerLines()).toEqual([]);

  // The assistant sends the typed instruction, never a tag, the income or a subscription.
  setAssistantReply({ kind: "message", text: "Nothing to change." });
  const reply = await send(request, owner, "POST", ASSISTANT, { instruction: "How much do I spend?" });
  expect(reply.status).toBe(200);
  const sent = JSON.stringify(answerLines().map((l) => l.body));
  expect(answerLines().length).toBeGreaterThan(0);
  for (const word of ["Secret-Tag-Zq", "Secret-Plan-Zq", "4321", "5000", "7.77"]) expect(sent).not.toContain(word);
  expect(embedLines()).toEqual([]);
  for (const file of ["src/lib/server/answer.ts", "src/lib/server/embedding.ts", "src/app/api/admin/assistant/route.ts"]) {
    expect(fs.readFileSync(file, "utf8")).not.toMatch(/subscription_income|subscription_tag/);
  }
});

test("E2E-ACC-16: the tags and the income are not in global search or in Ask (§5.2)", async ({ browser, request }) => {
  await link(request, await addSub(request, "Plain-Plan", 7.77), await addTag(request, "Secret-Tag-Zq"));
  await putIncome(request, 4321.98, "EUR");
  // Neither the study-notes search nor the Ask route reads or sends a tag or the income.
  const owner = await ownerCookie();
  const ask = await send(request, owner, "POST", "/api/admin/study-notes/ask/", { question: "What is Secret-Tag-Zq and my income?" });
  expect([200, 400, 409, 503]).toContain(ask.status);
  const sent = JSON.stringify([...answerLines(), ...embedLines()]);
  for (const word of ["4321", "4,321", "Plain-Plan", "7.77", "EUR"]) expect(sent).not.toContain(word);
  const walk = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${dir}/${e.name}`) : [`${dir}/${e.name}`]));
  const askFiles = walk("src").filter((f) => /(ask|Ask|searchIndex|globalSearch|GlobalSearch|study)/.test(f) && /\.(ts|tsx)$/.test(f));
  expect(askFiles.length).toBeGreaterThan(0);
  for (const file of askFiles) expect([file, /subscription_?(tag|income)|subscriptionIncome|subscriptionTag/i.test(fs.readFileSync(file, "utf8"))]).toEqual([file, false]);

  // Global search (it searches entries of the five content sections only) finds no tag, subscription or income.
  const { context, page } = await newOwnerContext(browser, 1280);
  await page.goto(PANEL);
  await expect(page.getByRole("heading", { name: "Overview" }).first()).toBeVisible();
  const box = page.getByRole("combobox", { name: "Search entries", exact: true });
  await expect(box).toBeVisible();
  for (const term of ["Secret-Tag-Zq", "Plain-Plan", "4321"]) {
    await box.fill(term);
    await expect(page.getByText(`No entries match "${term}"`)).toBeVisible();
  }
  await context.close();
});

// =====================================================================================================
// §5.8: nothing new but the tables
// =====================================================================================================

test("E2E-ACC-17: the goal adds no dependency, setting, outside service or scheduler, and the chart is the only new use of Recharts (§5.8)", () => {
  const read = (file: string): string => fs.readFileSync(file, "utf8");
  const pkg = JSON.parse(read("package.json")) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
  const approved = JSON.parse(read("docs/approved-dependencies.json")) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
  expect(Object.keys(pkg.dependencies ?? {}).sort()).toEqual(Object.keys(approved.dependencies ?? {}).sort());
  expect(Object.keys(pkg.devDependencies ?? {}).sort()).toEqual(Object.keys(approved.devDependencies ?? {}).sort());
  expect(pkg.dependencies?.recharts).toBe("3.11.3");

  const vercel = JSON.parse(read("vercel.json")) as { crons?: unknown };
  expect(vercel.crons).toEqual([{ path: "/api/admin/reminders/daily/", schedule: "0 0 * * *" }]);

  const walk = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${dir}/${e.name}`) : [`${dir}/${e.name}`]));
  const src = walk("src").filter((f) => /\.(ts|tsx)$/.test(f));
  const names = new Set<string>();
  for (const file of src) for (const m of read(file).matchAll(/process\.env\.([A-Z][A-Z0-9_]*)/g)) names.add(m[1]);
  const allowed = [
    "ADMIN_EMAIL",
    "ANTHROPIC_API_KEY",
    "AUTH_GOOGLE_ID",
    "AUTH_GOOGLE_SECRET",
    "AUTH_SECRET",
    "CRON_SECRET",
    "DEEPINFRA_API_KEY",
    "NEXT_PHASE",
    "NEXT_PUBLIC_STAGING", // the build flag that keeps SIT out of search results (CLAUDE.md § Settings)
    "POSTGRES_URL",
    "SUPABASE_SERVICE_ROLE_KEY",
    "SUPABASE_URL",
    "VAPID_PRIVATE_KEY",
    "VAPID_PUBLIC_KEY",
  ];
  for (const name of names) expect(allowed, name).toContain(name);

  // The new files read no setting and name no outside address.
  const added = src.filter((f) => /(SubscriptionTag|SubscriptionIncome|SubscriptionBudget|SubscriptionPie|subscriptionTag|subscriptionIncome|subscriptionBudget|subscriptionFilter|useSubscriptionTags|useSubscriptionIncome)/.test(f));
  expect(added.length).toBeGreaterThanOrEqual(10);
  for (const file of added) {
    expect([file, /process\.env/.test(read(file))]).toEqual([file, false]);
    expect([file, /https?:\/\//.test(read(file))]).toEqual([file, false]);
  }
  // Recharts is imported by the burndown chart and the pie only.
  const importers = src.filter((f) => /from\s+["']recharts["']/.test(read(f))).sort();
  expect(importers).toEqual(["src/app/components/admin/BurndownChart.tsx", "src/app/components/admin/MonthlyBudgetPie.tsx", "src/app/components/admin/SubscriptionPie.tsx", "src/app/components/admin/YearlySpendingBars.tsx"]);
  for (const file of src.filter((f) => /^src\/app\/(page|layout|blog|rss|sitemap)/.test(f))) {
    expect([file, /Subscription(Pie|Budget)|recharts/.test(read(file))]).toEqual([file, false]);
  }
  expect(fs.readdirSync("src/app/api/admin/reminders").sort()).toEqual(["daily", "route.ts"]);
});

// =====================================================================================================
// §6.10 and §5.9: 375 px, both themes, tokens only
// =====================================================================================================

test("E2E-ACC-18: at 375 px wide, in the light and the dark theme, the section with tags, filter, income form and chart (Left over and over-income too) shows with no sideways scrolling (§6.10, §5.9)", async ({ browser, request }) => {
  const overflow = async (page: Page, label: string): Promise<void> => {
    const r = await page.evaluate(() => {
      const d = document.documentElement;
      const sec = document.querySelector('section[aria-label="Subscriptions section"]');
      return { dw: d.scrollWidth, dc: d.clientWidth, sw: sec ? sec.scrollWidth : -1, sc: sec ? sec.clientWidth : 0 };
    });
    expect(r.sw, label + ": section exists").toBeGreaterThanOrEqual(0);
    expect(r.dw, label + ": page").toBeLessThanOrEqual(r.dc);
    expect(r.sw, label + ": section").toBeLessThanOrEqual(r.sc);
    for (const target of [pieOf(page), panelOf(page), tagsArea(page), incomeBox(page), page.getByRole("group", { name: "Subscriptions toolbar", exact: true }), ...(await slices(page).all())]) {
      if ((await target.count()) === 0) continue;
      const b = await target.boundingBox();
      if (b === null) continue;
      expect(b.x, label + ": left edge").toBeGreaterThanOrEqual(0);
      expect(b.x + b.width, label + ": right edge").toBeLessThanOrEqual(375);
    }
  };
  const longTag = "T".repeat(30);
  const work = await addTag(request, longTag);
  const other = await addTag(request, "Entertainment and more");
  await link(request, await addSub(request, "N".repeat(100), 1000000, { currency: "JPY" }), work);
  await link(request, await addSub(request, "Domain with a really long descriptive name", 999999.99, { currency: "SGD" }), work);
  await link(request, await addSub(request, "Spotify", 9.99), other);
  await addSub(request, "Gym", 40);
  await putIncome(request, 1200000, "SGD");

  const left = await newOwnerContext(browser, 375, 812);
  await openPhone(left.page);
  await expect(slices(left.page).filter({ hasText: "Left over" })).toHaveCount(1);
  for (const theme of ["light", "dark"] as const) {
    await toTheme(left.page, theme);
    await expect(pieOf(left.page)).toBeVisible();
    await overflow(left.page, theme + " left over");
    await btn(left.page.getByRole("group", { name: "Subscriptions toolbar", exact: true }), "Add tag").click();
    await overflow(left.page, theme + " new tag form");
    await btn(left.page.getByRole("dialog"), "Cancel").click();
    await btn(filterOf(left.page), longTag).click();
    await overflow(left.page, theme + " filtered");
    await btn(left.page, "Clear filter").click();
    await left.page.getByRole("group", { name: "Subscriptions toolbar", exact: true }).getByRole("button", { name: /^(Set|Change) income$/ }).click();
    await left.page.getByRole("dialog", { name: "Monthly income", exact: true }).getByLabel("Income amount", { exact: true }).fill("abc");
    await btn(left.page.getByRole("dialog", { name: "Monthly income", exact: true }), "Save income").click();
    await expect(left.page.getByRole("dialog", { name: "Monthly income", exact: true }).getByRole("alert")).toBeVisible();
    await overflow(left.page, theme + " income error");
    await left.page.reload();
    await openPhone(left.page);
  }
  await left.context.close();

  await putIncome(request, 500, "SGD");
  const over = await newOwnerContext(browser, 375, 812);
  await openPhone(over.page);
  await expect(panelOf(over.page)).toContainText("over your income");
  for (const theme of ["light", "dark"] as const) {
    await toTheme(over.page, theme);
    await overflow(over.page, theme + " over income");
  }
  await over.context.close();

  dbReset();
  const none = await newOwnerContext(browser, 375, 812);
  await openPhone(none.page);
  for (const theme of ["light", "dark"] as const) {
    await toTheme(none.page, theme);
    await overflow(none.page, theme + " empty");
  }
  await none.context.close();
});

test("E2E-ACC-19: the new tag, income and chart code uses only the tokens in globals.css: no raw colour value and no dark variant (§5.9)", () => {
  const read = (file: string): string => fs.readFileSync(file, "utf8");
  const files = [
    "src/app/components/admin/subscriptions.module.css",
    "src/app/components/admin/SubscriptionsSection.tsx",
    "src/app/components/admin/SubscriptionEntry.tsx",
    "src/app/components/admin/SubscriptionTagManager.tsx",
    "src/app/components/admin/SubscriptionTagChoice.tsx",
    "src/app/components/admin/SubscriptionTagFilter.tsx",
    "src/app/components/admin/SubscriptionIncome.tsx",
    "src/app/components/admin/SubscriptionBudget.tsx",
    "src/app/components/admin/SubscriptionPie.tsx",
  ];
  for (const file of files) {
    const text = read(file).replace(/\/\*[\s\S]*?\*\//g, "");
    expect([file, /#[0-9a-fA-F]{3,8}\b/.test(text.replace(/&#\d+;/g, ""))]).toEqual([file, false]);
    expect([file, /\b(?:rgb|rgba|hsl|hsla|oklch|lab)\(/.test(text)]).toEqual([file, false]);
    expect([file, /\bdark:/.test(text)]).toEqual([file, false]);
  }
  const tokens = new Set([...read("src/app/globals.css").matchAll(/(--[a-z0-9-]+)\s*:/gi)].map((m) => m[1]));
  for (const file of files) {
    for (const used of read(file).matchAll(/var\((--[a-z0-9-]+)/gi)) expect([file, used[1], tokens.has(used[1])]).toEqual([file, used[1], true]);
  }
});
