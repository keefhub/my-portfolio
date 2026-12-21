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

async function base(request: APIRequestContext): Promise<void> {
  const hosting = await addTag(request, "Hosting");
  const work = await addTag(request, "Work");
  await link(request, await addSub(request, "Hosting", 500), hosting);
  await link(request, await addSub(request, "Plan", 250), work);
}
const swatchOf = (item: Locator): Locator => item.locator("span").first();

test("E2E-01: a Left over slice shows the income minus the spend, shares of the income", async ({ browser, request }) => {
  dbReset();
  await putIncome(request, 5000, "SGD");
  await base(request);
  const { context, page } = await desk(browser);
  await expect(slices(page)).toHaveCount(3);
  await expect(slices(page).nth(0)).toHaveText("Hosting: SGD 500.00 (10%)");
  await expect(slices(page).nth(1)).toHaveText("Work: SGD 250.00 (5%)");
  await expect(slices(page).nth(2)).toHaveText("Left over: SGD 4,250.00 (85%)");
  await expect(panelOf(page)).toContainText("Total: SGD 5,000.00");
  await expect(sectors(page)).toHaveCount(3);
  const style = (await swatchOf(slices(page).nth(2)).getAttribute("style")) ?? "";
  expect(style).toContain("var(--accent-primary)");
  expect(style).not.toContain("var(--tag-");
  expect(style).not.toContain("var(--muted-soft)");
  expect(await panelOf(page).innerText()).not.toContain("over your income");
  await context.close();
});

test("E2E-02 [guard]: an income equal to the spend draws no Left over slice", async ({ browser, request }) => {
  dbReset();
  await putIncome(request, 750, "SGD");
  await base(request);
  const { context, page } = await desk(browser);
  await expect(slices(page)).toHaveCount(2);
  await expect(slices(page).nth(0)).toHaveText("Hosting: SGD 500.00 (67%)");
  await expect(slices(page).nth(1)).toHaveText("Work: SGD 250.00 (33%)");
  await expect(sectors(page)).toHaveCount(2);
  await expect(panelOf(page)).toContainText("Total: SGD 750.00");
  const text = await panelOf(page).innerText();
  expect(text).not.toContain("Left over");
  expect(text).not.toContain("over your income");
  await context.close();
});

test("E2E-03: spending above the income shows the over-income note and no Left over slice", async ({ browser, request }) => {
  dbReset();
  await putIncome(request, 500, "SGD");
  await link(request, await addSub(request, "Hosting", 400), await addTag(request, "Hosting"));
  await link(request, await addSub(request, "Plan", 220.5), await addTag(request, "Work"));
  const { context, page } = await desk(browser);
  await expect(slices(page)).toHaveCount(2);
  await expect(slices(page).nth(0)).toHaveText("Hosting: SGD 400.00 (64%)");
  await expect(slices(page).nth(1)).toHaveText("Work: SGD 220.50 (36%)");
  await expect(slices(page).filter({ hasText: "Left over" })).toHaveCount(0);
  await expect(panelOf(page)).toContainText("Spending is SGD 120.50 over your income");
  await expect(panelOf(page)).toContainText("Total: SGD 620.50");
  await expect(sectors(page)).toHaveCount(2);
  await context.close();
});

test("E2E-04: an income currency with no subscription draws Left over alone", async ({ browser, request }) => {
  dbReset();
  await putIncome(request, 3000, "USD");
  await addSub(request, "Netflix", 20);
  const { context, page } = await desk(browser);
  await expect(slices(page)).toHaveCount(1);
  await expect(slices(page).nth(0)).toHaveText("Left over: USD 3,000.00 (100%)");
  await expect(sectors(page)).toHaveCount(1);
  await expect(panelOf(page)).toContainText("Not in this chart: Netflix (SGD)");
  expect(await panelOf(page).innerText()).not.toContain("Nothing to chart");
  await context.close();
});

test("E2E-05: subscriptions of another currency are named and never subtracted", async ({ browser, request }) => {
  dbReset();
  await putIncome(request, 5000, "SGD");
  await base(request);
  await addSub(request, "Notion", 20, { currency: "USD" });
  const { context, page } = await desk(browser);
  await expect(slices(page)).toHaveCount(3);
  await expect(slices(page).nth(2)).toHaveText("Left over: SGD 4,250.00 (85%)");
  await expect(panelOf(page)).toContainText("Not in this chart: Notion (USD)");
  expect(await panelOf(page).innerText()).not.toContain("USD 20.00");
  await context.close();
});

test("E2E-06: saving a new income updates the Left over slice without a reload", async ({ browser, request }) => {
  dbReset();
  await putIncome(request, 5000, "SGD");
  await base(request);
  const { context, page } = await desk(browser);
  await expect(slices(page).nth(2)).toHaveText("Left over: SGD 4,250.00 (85%)");
  await page.getByRole("group", { name: "Subscriptions toolbar", exact: true }).getByRole("button", { name: /^(Set|Change) income$/ }).click();
  await page.getByRole("dialog", { name: "Monthly income", exact: true }).getByLabel("Income amount", { exact: true }).fill("2000");
  await btn(page.getByRole("dialog", { name: "Monthly income", exact: true }), "Save income").click();
  await expect(slices(page).nth(0)).toHaveText("Hosting: SGD 500.00 (25%)");
  await expect(slices(page).nth(1)).toHaveText("Work: SGD 250.00 (13%)");
  await expect(slices(page).nth(2)).toHaveText("Left over: SGD 1,250.00 (63%)");
  await expect(sectors(page)).toHaveCount(3);
  await context.close();
});

test("E2E-07: an unreadable income shows the tag slices and a note, not Left over", async ({ browser, request }) => {
  dbReset();
  await base(request);
  dbSetFlag("subscriptionIncomeUnreachable");
  const { context, page } = await desk(browser);
  await expect(slices(page)).toHaveCount(2);
  await expect(slices(page).nth(0)).toHaveText("Hosting: SGD 500.00 (67%)");
  await expect(slices(page).nth(1)).toHaveText("Work: SGD 250.00 (33%)");
  await expect(panelOf(page)).toContainText("Left over is not shown because your income could not be loaded");
  const text = await panelOf(page).innerText();
  expect(text).not.toContain("Income is not set");
  expect(text).not.toContain("Left over:");
  await expect(incomeBox(page).getByRole("alert")).toHaveText("The income could not be loaded.");
  await context.close();
});

test("E2E-08: at 375 px the Left over slice and the over-income note fit in both themes", async ({ browser, request }) => {
  async function check(page: Page, visible: Locator[], boxes: Locator[], label: string): Promise<void> {
    for (const theme of ["light", "dark"] as const) {
      if (theme === "dark") await toTheme(page, "dark");
      for (const v of visible) await expect(v).toBeVisible();
      const fits = await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
      expect(fits, `${label} no sideways scroll in ${theme}`).toBe(true);
      for (const target of [...boxes, ...(await slices(page).all())]) {
        const b = await target.boundingBox();
        expect(b, "box").not.toBeNull();
        expect(b!.x).toBeGreaterThanOrEqual(0);
        expect(b!.x + b!.width).toBeLessThanOrEqual(375);
      }
    }
  }
  dbReset();
  await putIncome(request, 1000, "SGD");
  await base(request);
  const one = await newOwnerContext(browser, 375, 800);
  await openPhone(one.page);
  await check(
    one.page,
    [slices(one.page).filter({ hasText: "Left over: SGD 250.00 (25%)" }), panelOf(one.page).getByText("Total: SGD 1,000.00")],
    [pieOf(one.page), panelOf(one.page)],
    "left over",
  );
  await one.context.close();

  dbReset();
  await putIncome(request, 500, "SGD");
  await base(request);
  const two = await newOwnerContext(browser, 375, 800);
  await openPhone(two.page);
  const note = panelOf(two.page).getByText("Spending is SGD 250.00 over your income");
  await check(two.page, [note], [pieOf(two.page), panelOf(two.page), note], "over income");
  await two.context.close();
});

test("E2E-09: zero income, no spend, and over-income edge cases", async ({ browser, request }) => {
  dbReset();
  await putIncome(request, 0, "SGD");
  await addSub(request, "Hosting", 10);
  let { context, page } = await desk(browser);
  await expect(panelOf(page)).toContainText("Spending is SGD 10.00 over your income");
  await expect(slices(page)).toHaveCount(1);
  await expect(slices(page).nth(0)).toHaveText("Untagged: SGD 10.00 (100%)");
  await expect(slices(page).filter({ hasText: "Left over" })).toHaveCount(0);
  await context.close();

  dbReset();
  await putIncome(request, 3000, "USD");
  ({ context, page } = await desk(browser));
  await expect(slices(page)).toHaveCount(1);
  await expect(slices(page).nth(0)).toHaveText("Left over: USD 3,000.00 (100%)");
  await expect(sectors(page)).toHaveCount(1);
  await context.close();

  dbReset();
  await putIncome(request, 0, "SGD");
  ({ context, page } = await desk(browser));
  await expect(panelOf(page)).toContainText("Nothing to chart");
  await expect(pieOf(page)).toHaveCount(0);
  await expect(sliceList(page)).toHaveCount(0);
  expect(await panelOf(page).innerText()).not.toContain("Left over");
  await context.close();
});

test("E2E-10: the spend is rounded once over all subscriptions of the currency", async ({ browser, request }) => {
  dbReset();
  await putIncome(request, 100, "SGD");
  const hosting = await addTag(request, "Hosting");
  await link(request, await addSub(request, "Host A", 100, { period: "yearly" }), hosting);
  await link(request, await addSub(request, "Host B", 100, { period: "yearly" }), hosting);
  const { context, page } = await desk(browser);
  await expect(slices(page)).toHaveCount(2);
  await expect(slices(page).nth(0)).toHaveText("Hosting: SGD 16.67 (17%)");
  await expect(slices(page).nth(1)).toHaveText("Left over: SGD 83.33 (83%)");
  await context.close();
});

test("E2E-11: CLAUDE.md and Reference.md describe the Left over slice and the over-income note", async () => {
  const claude = fs.readFileSync("CLAUDE.md", "utf8");
  const reference = fs.readFileSync("Reference.md", "utf8");
  const marker = "The subscription spend pie (the chart";
  const block = claude.split("\n").find((line) => line.includes(marker)) ?? "";
  const paragraph = block.slice(block.indexOf(marker));
  expect(paragraph).not.toBe("");
  expect(paragraph).toContain("Left over");
  expect(paragraph).toContain("over your income");
  expect(claude).toContain("src/lib/admin/subscriptionBudget.ts");
  const lines = reference.split("\n").filter((line) => line.startsWith("Subscription pie left over: "));
  expect(lines).toHaveLength(1);
  for (const word of ["left-over", "over-income", "income-unreadable", "SLICE_KINDS"]) expect(lines[0]).toContain(word);
});

test("E2E-12: Left over is on screen only: nothing public, no new route, no request, no write", async ({ browser, request }) => {
  dbReset();
  await putIncome(request, 5000, "SGD");
  await base(request);
  await addSub(request, "Hidden-Sub-Zq", 7.77);
  const before = fs.readFileSync(DB_FILE, "utf8");
  const { context, page } = await newOwnerContext(browser, 1280);
  const urls: string[] = [];
  page.on("request", (r) => urls.push(r.url()));
  await openDesk(page);
  await expect(slices(page).filter({ hasText: "Left over" })).toHaveCount(1);
  expect(fs.readFileSync(DB_FILE, "utf8")).toBe(before);
  await context.close();
  const secrets = ["Left over", "Hidden-Sub-Zq", "7.77"];
  for (const url of ["/", "/blog/", "/rss.xml", "/sitemap.xml"]) {
    const r = await send(request, null, "GET", url);
    for (const secret of secrets) expect(r.text, `${url} ${secret}`).not.toContain(secret);
  }
  const owner = await ownerCookie();
  const status = await send(request, owner, "GET", "/api/admin/publish/status/");
  for (const secret of secrets) expect(status.text).not.toContain(secret);
  expect((await send(request, owner, "GET", "/api/admin/subscriptions/left-over/")).status).toBe(404);
  for (const url of urls) {
    for (const word of ["left-over", "budget", "chart", "pie"]) expect(url, word).not.toContain(word);
  }
});
