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
const INCOME_API = "/api/admin/subscriptions/income/";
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
    dbUnsetFlag("subscriptionIncomeUnreachable");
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

async function addTag(request: APIRequestContext, name: string): Promise<string> {
  const r = await send(request, await ownerCookie(), "POST", API, { name });
  expect(r.status).toBe(200);
  return (r.json as { tag: Tag }).tag.id;
}
async function addSub(
  request: APIRequestContext,
  name: string,
  price: number,
  opts: { currency?: string; period?: "monthly" | "yearly" } = {},
): Promise<string> {
  const period = opts.period ?? "monthly";
  const r = await send(request, await ownerCookie(), "POST", SUBS_API, {
    name,
    price,
    currency: opts.currency ?? "SGD",
    period,
    day: 3,
    month: period === "yearly" ? 6 : null,
  });
  expect(r.status).toBe(200);
  return (r.json as { subscription: { id: string } }).subscription.id;
}
async function link(request: APIRequestContext, subId: string, tagId: string): Promise<void> {
  expect((await send(request, await ownerCookie(), "PATCH", `${API}?subscriptionId=${subId}`, { tagId })).status).toBe(200);
}
async function putIncome(request: APIRequestContext, amount: number, currency: string): Promise<void> {
  expect((await send(request, await ownerCookie(), "PUT", INCOME_API, { amount, currency })).status).toBe(200);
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
const incomeBox = (page: Page): Locator => page.getByRole("group", { name: "Monthly income", exact: true });
const subsList = (page: Page): Locator => page.getByRole("list", { name: "Subscriptions", exact: true });
const entryOf = (page: Page, name: string): Locator =>
  subsList(page).getByRole("listitem").filter({ has: page.getByRole("heading", { level: 3, name, exact: true }) });
const choiceOf = (page: Page, name: string): Locator => page.getByRole("group", { name: `Tag choice for ${name}`, exact: true });

const panelOf = (page: Page): Locator => page.getByRole("group", { name: "Spend by tag", exact: true });
const sliceList = (page: Page): Locator => panelOf(page).getByRole("list", { name: "Spend by tag slices", exact: true });
const slices = (page: Page): Locator => sliceList(page).getByRole("listitem");
const pieOf = (page: Page): Locator => panelOf(page).getByRole("img", { name: "Pie chart of monthly spend by tag", exact: true });
const sectors = (page: Page): Locator => pieOf(page).locator("path.recharts-sector");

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

test("E2E-01: slices, shares, total and the income note without an income", async ({ browser, request }) => {
  dbReset();
  const ent = await addTag(request, "Entertainment");
  const work = await addTag(request, "Work");
  await link(request, await addSub(request, "Netflix", 20), ent);
  await link(request, await addSub(request, "Spotify", 10), ent);
  await link(request, await addSub(request, "GitHub", 10), work);
  const { context, page } = await desk(browser);
  await expect(slices(page)).toHaveCount(2);
  await expect(slices(page).nth(0)).toHaveText("Entertainment: SGD 30.00 (75%)");
  await expect(slices(page).nth(1)).toHaveText("Work: SGD 10.00 (25%)");
  await expect(sectors(page)).toHaveCount(2);
  await expect(panelOf(page)).toContainText("Total: SGD 40.00");
  await expect(panelOf(page)).toContainText("Income is not set");
  await expect(slices(page).nth(0).locator("span").first()).toHaveAttribute("style", /var\(--tag-1\)/);
  await expect(slices(page).nth(1).locator("span").first()).toHaveAttribute("style", /var\(--tag-2\)/);
  await context.close();
});

test("E2E-02: an untagged slice with an income set", async ({ browser, request }) => {
  dbReset();
  await putIncome(request, 40, "SGD");
  const ent = await addTag(request, "Entertainment");
  await link(request, await addSub(request, "Netflix", 20), ent);
  await addSub(request, "Domain", 20);
  const { context, page } = await desk(browser);
  await expect(slices(page)).toHaveCount(2);
  await expect(slices(page).nth(0)).toHaveText("Entertainment: SGD 20.00 (50%)");
  await expect(slices(page).nth(1)).toHaveText("Untagged: SGD 20.00 (50%)");
  await expect(sectors(page)).toHaveCount(2);
  await expect(slices(page).nth(1).locator("span").first()).toHaveAttribute("style", /var\(--muted-soft\)/);
  expect(await panelOf(page).innerText()).not.toContain("Income is not set");
  await context.close();
});

test("E2E-03: a group's amount is rounded once, not per subscription", async ({ browser, request }) => {
  dbReset();
  await putIncome(request, 26.67, "SGD");
  const work = await addTag(request, "Work");
  const hosting = await addTag(request, "Hosting");
  await link(request, await addSub(request, "Domain", 120, { period: "yearly" }), work);
  await link(request, await addSub(request, "Host A", 100, { period: "yearly" }), hosting);
  await link(request, await addSub(request, "Host B", 100, { period: "yearly" }), hosting);
  const { context, page } = await desk(browser);
  await expect(slices(page)).toHaveCount(2);
  await expect(slices(page).nth(0)).toHaveText("Hosting: SGD 16.67 (63%)");
  await expect(slices(page).nth(1)).toHaveText("Work: SGD 10.00 (37%)");
  await expect(panelOf(page)).toContainText("Total: SGD 26.67");
  await context.close();
});

test("E2E-04: other currencies are named, never drawn or converted (income set)", async ({ browser, request }) => {
  dbReset();
  await putIncome(request, 20, "SGD");
  const ent = await addTag(request, "Entertainment");
  const work = await addTag(request, "Work");
  await link(request, await addSub(request, "Netflix", 20), ent);
  await link(request, await addSub(request, "Notion", 8, { currency: "USD" }), work);
  const { context, page } = await desk(browser);
  await expect(slices(page)).toHaveCount(1);
  await expect(slices(page).nth(0)).toHaveText("Entertainment: SGD 20.00 (100%)");
  await expect(slices(page).filter({ hasText: "Work" })).toHaveCount(0);
  await expect(sectors(page)).toHaveCount(1);
  await expect(panelOf(page)).toContainText("Not in this chart: Notion (USD)");
  const text = await panelOf(page).innerText();
  expect(text).not.toContain("USD 8.00");
  expect(text).not.toContain("8.00");
  await context.close();
});

test("E2E-05: without an income the chart takes the first currency that has a subscription", async ({ browser, request }) => {
  dbReset();
  const ent = await addTag(request, "Entertainment");
  const work = await addTag(request, "Work");
  await link(request, await addSub(request, "Netflix", 20), ent);
  await link(request, await addSub(request, "Notion", 8, { currency: "USD" }), work);
  const { context, page } = await desk(browser);
  await expect(slices(page)).toHaveCount(1);
  await expect(slices(page).nth(0)).toHaveText("Entertainment: SGD 20.00 (100%)");
  await expect(panelOf(page)).toContainText("Income is not set");
  await expect(panelOf(page)).toContainText("Not in this chart: Notion (USD)");
  await context.close();
});

test("E2E-06: the first currency in the fixed order wins when no income is set", async ({ browser, request }) => {
  dbReset();
  const work = await addTag(request, "Work");
  await link(request, await addSub(request, "Zoom", 5, { currency: "EUR" }), work);
  await link(request, await addSub(request, "Notion", 8, { currency: "USD" }), work);
  const { context, page } = await desk(browser);
  await expect(slices(page)).toHaveCount(1);
  await expect(slices(page).nth(0)).toHaveText("Work: USD 8.00 (100%)");
  await expect(panelOf(page)).toContainText("Not in this chart: Zoom (EUR)");
  await expect(slices(page).filter({ hasText: "EUR" })).toHaveCount(0);
  await context.close();
});

test("E2E-07: no subscriptions says Nothing to chart", async ({ browser }) => {
  dbReset();
  const { context, page } = await desk(browser);
  await expect(panelOf(page)).toContainText("Nothing to chart");
  await expect(panelOf(page)).toContainText("Income is not set");
  await expect(pieOf(page)).toHaveCount(0);
  await expect(sliceList(page)).toHaveCount(0);
  expect(await panelOf(page).innerText()).not.toContain("Total:");
  await context.close();
});

test("E2E-08: an income currency with no subscription draws one Left over slice", async ({ browser, request }) => {
  dbReset();
  await putIncome(request, 400000, "JPY");
  const ent = await addTag(request, "Entertainment");
  await link(request, await addSub(request, "Netflix", 20), ent);
  const { context, page } = await desk(browser);
  await expect(slices(page)).toHaveCount(1);
  await expect(slices(page).nth(0)).toHaveText("Left over: JPY 400,000.00 (100%)");
  await expect(panelOf(page)).toContainText("Not in this chart: Netflix (SGD)");
  await expect(sectors(page)).toHaveCount(1);
  const text08 = await panelOf(page).innerText();
  expect(text08).not.toContain("Nothing to chart");
  expect(text08).not.toContain("Income is not set");
  await context.close();
});

test("E2E-09: a deleted tag leaves its subscriptions Untagged", async ({ browser, request }) => {
  dbReset();
  const ent = await addTag(request, "Entertainment");
  await link(request, await addSub(request, "Netflix", 20), ent);
  expect((await send(request, await ownerCookie(), "DELETE", `${API}?id=${ent}`)).status).toBe(200);
  const { context, page } = await desk(browser);
  await expect(slices(page)).toHaveCount(1);
  await expect(slices(page).nth(0)).toHaveText("Untagged: SGD 20.00 (100%)");
  expect(await panelOf(page).innerText()).not.toContain("Entertainment");
  await context.close();
});

test("E2E-10: a same-name tag is refused, so a subscription is counted once under one tag", async ({ browser, request }) => {
  dbReset();
  const work = await addTag(request, "Work");
  const dup = await send(request, await ownerCookie(), "POST", API, { name: "work" });
  expect(dup.status).toBe(409);
  expect(dup.text).toContain("duplicate");
  await link(request, await addSub(request, "GitHub", 10), work);
  await link(request, await addSub(request, "Domain", 10), work);
  expect((await readAll(request)).tags).toHaveLength(1);
  const { context, page } = await desk(browser);
  await expect(slices(page)).toHaveCount(1);
  await expect(slices(page).nth(0)).toHaveText("Work: SGD 20.00 (100%)");
  await expect(sectors(page)).toHaveCount(1);
  await context.close();
});

test("E2E-11: re-tagging replaces the link, so a subscription counts once", async ({ browser, request }) => {
  dbReset();
  const ent = await addTag(request, "Entertainment");
  const home = await addTag(request, "Home");
  const netflix = await addSub(request, "Netflix", 20);
  await link(request, netflix, ent);
  await link(request, netflix, home);
  const all = await readAll(request);
  expect(all.links).toHaveLength(1);
  expect(all.links[0]).toEqual({ subscriptionId: netflix, tagId: home });
  const { context, page } = await desk(browser);
  await expect(slices(page)).toHaveCount(1);
  await expect(slices(page).nth(0)).toHaveText("Home: SGD 20.00 (100%)");
  await expect(panelOf(page)).toContainText("Total: SGD 20.00");
  expect(await panelOf(page).innerText()).not.toContain("SGD 40.00");
  await context.close();
});

test("E2E-12: tags that cannot be read show one failure line and no chart", async ({ browser, request }) => {
  dbReset();
  const ent = await addTag(request, "Entertainment");
  await link(request, await addSub(request, "Netflix", 20), ent);
  dbSetFlag("subscriptionTagsUnreachable");
  const { context, page } = await desk(browser);
  await expect(panelOf(page)).toContainText("The chart could not be loaded.");
  await expect(pieOf(page)).toHaveCount(0);
  await expect(sliceList(page)).toHaveCount(0);
  await expect(sectors(page)).toHaveCount(0);
  const text = await panelOf(page).innerText();
  expect(text).not.toContain("Nothing to chart");
  expect(text).not.toContain("0.00");
  expect(text).not.toContain("Total:");
  await expect(panelOf(page).getByRole("alert")).toHaveCount(0);
  await context.close();
});

test("E2E-13: a subscriptions list that cannot be read shows the chart failure line", async ({ browser, request }) => {
  dbReset();
  await addSub(request, "Netflix", 20);
  dbSetFlag("unreachable");
  const { context, page } = await newOwnerContext(browser, 1280);
  await page.goto(PANEL);
  await btn(adminMenu(page), "Subscriptions").click();
  await expect(page.getByText("The subscriptions could not be loaded.")).toBeVisible();
  await expect(panelOf(page)).toContainText("The chart could not be loaded.");
  await expect(pieOf(page)).toHaveCount(0);
  expect(await page.locator("body").innerText()).not.toContain("Nothing to chart");
  await context.close();
});

test("E2E-14: an unreadable income still draws the chart and shows no income note", async ({ browser, request }) => {
  dbReset();
  const ent = await addTag(request, "Entertainment");
  await link(request, await addSub(request, "Netflix", 20), ent);
  await addSub(request, "Notion", 8, { currency: "USD" });
  dbSetFlag("subscriptionIncomeUnreachable");
  const { context, page } = await desk(browser);
  await expect(slices(page)).toHaveCount(1);
  await expect(slices(page).nth(0)).toHaveText("Entertainment: SGD 20.00 (100%)");
  expect(await panelOf(page).innerText()).not.toContain("Income is not set");
  await expect(panelOf(page)).toContainText("Not in this chart: Notion (USD)");
  await expect(panelOf(page)).toContainText("Left over is not shown because your income could not be loaded");
  await expect(incomeBox(page).getByRole("alert")).toHaveText("The income could not be loaded.");
  await context.close();
});

test("E2E-15: the chart follows a tag choice, a tag delete and an income save without a reload", async ({ browser, request }) => {
  dbReset();
  const ent = await addTag(request, "Entertainment");
  await addTag(request, "Work");
  await link(request, await addSub(request, "Netflix", 20), ent);
  const { context, page } = await desk(browser);
  await expect(slices(page)).toHaveCount(1);
  await btn(entryOf(page, "Netflix"), "Choose tag for Netflix").click();
  await btn(choiceOf(page, "Netflix"), "Work").click();
  await expect(slices(page)).toHaveCount(1);
  await expect(slices(page).nth(0)).toHaveText("Work: SGD 20.00 (100%)");
  await btn(areaOf(page), "Delete tag Work").click();
  await btn(areaOf(page).getByRole("group", { name: "Confirm tag delete", exact: true }), "Confirm delete tag").click();
  await expect(slices(page).nth(0)).toHaveText("Untagged: SGD 20.00 (100%)");
  await expect(slices(page)).toHaveCount(1);
  await page.getByRole("group", { name: "Subscriptions toolbar", exact: true }).getByRole("button", { name: /^(Set|Change) income$/ }).click();
  await page.getByRole("dialog", { name: "Monthly income", exact: true }).getByLabel("Income amount", { exact: true }).fill("3000");
  await page.getByRole("dialog", { name: "Monthly income", exact: true }).getByLabel("Income currency", { exact: true }).selectOption("USD");
  await btn(page.getByRole("dialog", { name: "Monthly income", exact: true }), "Save income").click();
  await expect(slices(page)).toHaveCount(1);
  await expect(slices(page).nth(0)).toHaveText("Left over: USD 3,000.00 (100%)");
  await expect(panelOf(page)).toContainText("Not in this chart: Netflix (SGD)");
  expect(await panelOf(page).innerText()).not.toContain("Nothing to chart");
  await expect(sectors(page)).toHaveCount(1);
  await context.close();
});

test("E2E-16: at 375 px the chart fits in both themes", async ({ browser, request }) => {
  dbReset();
  await putIncome(request, 30, "SGD");
  const long = "W".repeat(30);
  const longTag = await addTag(request, long);
  const fun = await addTag(request, "Fun");
  await link(request, await addSub(request, "Sub A", 20), longTag);
  await link(request, await addSub(request, "Sub B", 10), fun);
  const { context, page } = await newOwnerContext(browser, 375, 800);
  await openPhone(page);
  for (const theme of ["light", "dark"] as const) {
    if (theme === "dark") await toTheme(page, "dark");
    await expect(slices(page).filter({ hasText: "Fun: SGD 10.00 (33%)" })).toBeVisible();
    await expect(slices(page).filter({ hasText: `${long}: SGD 20.00 (67%)` })).toBeVisible();
    await expect(panelOf(page)).toContainText("Total: SGD 30.00");
    await expect(pieOf(page)).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
    expect(overflow, `no sideways scroll in ${theme}`).toBe(true);
    const targets = [pieOf(page), panelOf(page), ...(await slices(page).all())];
    for (const target of targets) {
      const b = await target.boundingBox();
      expect(b, "box").not.toBeNull();
      expect(b!.x).toBeGreaterThanOrEqual(0);
      expect(b!.x + b!.width).toBeLessThanOrEqual(375);
    }
  }
  await context.close();
});

test("E2E-17: the chart is on screen only: nothing public, no new route, no request, no write", async ({ browser, request }) => {
  dbReset();
  const tag = await addTag(request, "Hidden-Tag-Zq");
  await link(request, await addSub(request, "Hidden-Sub-Zq", 7.77), tag);
  const before = fs.readFileSync(DB_FILE, "utf8");
  const { context, page } = await newOwnerContext(browser, 1280);
  const urls: string[] = [];
  page.on("request", (r) => urls.push(r.url()));
  await openDesk(page);
  await expect(panelOf(page)).toContainText("Hidden-Tag-Zq");
  const after = fs.readFileSync(DB_FILE, "utf8");
  expect(after).toBe(before);
  await context.close();
  for (const url of ["/", "/blog/", "/rss.xml", "/sitemap.xml"]) {
    const r = await send(request, null, "GET", url);
    for (const secret of ["Hidden-Tag-Zq", "Hidden-Sub-Zq", "7.77"]) expect(r.text, `${url} ${secret}`).not.toContain(secret);
  }
  const owner = await ownerCookie();
  const status = await send(request, owner, "GET", "/api/admin/publish/status/");
  for (const secret of ["Hidden-Tag-Zq", "Hidden-Sub-Zq", "7.77"]) expect(status.text).not.toContain(secret);
  for (const url of ["/api/admin/subscriptions/budget/", "/api/admin/subscriptions/chart/", "/api/admin/subscriptions/pie/"]) {
    expect((await send(request, owner, "GET", url)).status, url).toBe(404);
  }
  for (const url of urls) {
    expect(url).not.toContain("budget");
    expect(url).not.toContain("chart");
    expect(url).not.toContain("pie");
  }
});

test("E2E-18: the chart code loads only when there is a slice", async ({ browser, request }) => {
  dbReset();
  async function record(page: Page): Promise<() => Promise<string[]>> {
    const pending: Promise<string>[] = [];
    page.on("response", (res) => {
      const url = res.url();
      if (url.includes("/_next/static/") && url.split("?")[0].endsWith(".js")) pending.push(res.text().catch(() => ""));
    });
    return () => Promise.all(pending);
  }
  const first = await newOwnerContext(browser, 1280);
  const firstTexts = await record(first.page);
  await openDesk(first.page);
  await expect(panelOf(first.page)).toContainText("Nothing to chart");
  for (const text of await firstTexts()) expect(text).not.toContain("recharts-wrapper");
  await first.context.close();

  dbReset();
  const ent = await addTag(request, "Entertainment");
  await link(request, await addSub(request, "Netflix", 20), ent);
  const second = await newOwnerContext(browser, 1280);
  const secondTexts = await record(second.page);
  await openDesk(second.page);
  await expect(pieOf(second.page)).toBeVisible();
  await expect(sectors(second.page)).toHaveCount(1);
  expect((await secondTexts()).some((t) => t.includes("recharts-wrapper"))).toBe(true);
  await second.context.close();
});

test("E2E-19: equal shares, order with Untagged last, and zero-amount groups dropped", async ({ browser, request }) => {
  dbReset();
  for (const [tagName, subName] of [["A", "S1"], ["B", "S2"], ["C", "S3"]]) {
    await link(request, await addSub(request, subName, 10), await addTag(request, tagName));
  }
  let { context, page } = await desk(browser);
  await expect(slices(page)).toHaveCount(3);
  await expect(slices(page).nth(0)).toHaveText("A: SGD 10.00 (33%)");
  await expect(slices(page).nth(1)).toHaveText("B: SGD 10.00 (33%)");
  await expect(slices(page).nth(2)).toHaveText("C: SGD 10.00 (33%)");
  await expect(panelOf(page)).toContainText("Total: SGD 30.00");
  await context.close();

  dbReset();
  const zeta = await addTag(request, "Zeta");
  const work = await addTag(request, "Work");
  await link(request, await addSub(request, "S1", 10), zeta);
  await addSub(request, "Spare", 10);
  await link(request, await addSub(request, "Free", 0), work);
  ({ context, page } = await desk(browser));
  await expect(slices(page)).toHaveCount(2);
  await expect(slices(page).nth(0)).toHaveText("Zeta: SGD 10.00 (50%)");
  await expect(slices(page).nth(1)).toHaveText("Untagged: SGD 10.00 (50%)");
  await expect(sliceList(page)).not.toContainText("Work");
  await expect(sectors(page)).toHaveCount(2);
  await context.close();

  dbReset();
  await addSub(request, "Free", 0);
  ({ context, page } = await desk(browser));
  await expect(panelOf(page)).toContainText("Nothing to chart");
  await expect(pieOf(page)).toHaveCount(0);
  await context.close();
});

test("E2E-20: the documents amend the Recharts rule and describe the spend pie", async () => {
  const claude = fs.readFileSync("CLAUDE.md", "utf8");
  const reference = fs.readFileSync("Reference.md", "utf8");
  for (const needle of ["SubscriptionPie.tsx", "SubscriptionBudget.tsx", "src/lib/admin/subscriptionBudget.ts", "spend pie"]) {
    expect(claude, needle).toContain(needle);
  }
  const rule = claude.split(/(?<=\.)\s+/).filter((s) => s.includes("BurndownChart.tsx"));
  expect(rule.length).toBeGreaterThan(0);
  expect(
    rule.some((s) => s.includes("SubscriptionPie.tsx")),
    "the Recharts rule sentence names SubscriptionPie.tsx",
  ).toBe(true);
  const lines = reference.split("\n").filter((l) => l.startsWith("Subscription spend pie: "));
  expect(lines).toHaveLength(1);
  for (const needle of ["buildBudget", "SubscriptionBudget", "SubscriptionPie", "recharts", "next/dynamic"]) {
    expect(lines[0], needle).toContain(needle);
  }
});
