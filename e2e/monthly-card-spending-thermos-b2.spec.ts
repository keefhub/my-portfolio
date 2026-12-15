import fs from "node:fs";
import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "serial" });

const STAND_IN_PREFIX = "stand-in:";
const POSTGRES = process.env.POSTGRES_URL ?? "";
const DB_FILE = POSTGRES.startsWith(STAND_IN_PREFIX) ? POSTGRES.slice(STAND_IN_PREFIX.length) : "";
const API = "/api/admin/subscriptions/spending/";
const CARDS = "/api/admin/subscriptions/cards/";
const PANEL = "/bright-warm-greenhouse/";
const SESSION_COOKIE = "authjs.session-token";

const setting = (name: string): string => process.env[name] ?? "";
async function ownerCookie(): Promise<string> {
  const claims = { sub: "owner-1", email: setting("ADMIN_EMAIL"), name: "Owner Test", emailVerified: true };
  const token = await encode({ token: { ...claims }, secret: setting("AUTH_SECRET"), salt: SESSION_COOKIE, maxAge: 3600 });
  return SESSION_COOKIE + "=" + token;
}
function dbReset(): void {
  expect(DB_FILE, "the test run sets POSTGRES_URL to a stand-in").not.toBe("");
  fs.rmSync(DB_FILE, { force: true });
}

const baseUrlOf = (): string => String(test.info().project.use.baseURL ?? "http://localhost:3100");
async function newOwnerContext(browser: Browser, width: number): Promise<{ context: BrowserContext; page: Page }> {
  const base = baseUrlOf();
  const context = await browser.newContext({ baseURL: base, viewport: { width, height: 800 } });
  const value = (await ownerCookie()).slice(SESSION_COOKIE.length + 1);
  await context.addCookies([{ name: SESSION_COOKIE, value, url: base }]);
  return { context, page: await context.newPage() };
}
const btn = (scope: Locator | Page, name: string): Locator => scope.getByRole("button", { name, exact: true });
const adminMenu = (page: Page): Locator => page.getByRole("navigation", { name: "Admin sections" });
const areaOf = (page: Page): Locator => page.getByRole("group", { name: "Monthly spending", exact: true });
const rowOf = (page: Page, name: string): Locator => areaOf(page).getByRole("listitem").filter({ hasText: name });
const monthButton = (page: Page): Locator => areaOf(page).getByRole("button", { name: /^Spending month/ });
const pickerOf = (page: Page): Locator => page.getByRole("dialog", { name: "Choose a spending month", exact: true });
const FAILED = "The amounts could not be loaded.";
const PIE_FAILED = "The spending could not be loaded.";

const sgNow = new Date(Date.now() + 8 * 3600 * 1000);
const YEAR = sgNow.getUTCFullYear();
const CURRENT = sgNow.getUTCMonth() + 1;
const TARGET = CURRENT === 1 ? 2 : 1;
const TARGET_MONTH = `${YEAR}-${String(TARGET).padStart(2, "0")}`;
const TARGET_LABEL = `${["Jan", "Feb"][TARGET - 1]} ${YEAR}`;

async function chooseMonth(page: Page, label: string): Promise<void> {
  await monthButton(page).click();
  await expect(pickerOf(page)).toBeVisible();
  await btn(pickerOf(page), label).click();
  await expect(pickerOf(page)).toBeHidden();
  await expect(monthButton(page)).toContainText(label);
}

async function seed(request: APIRequestContext): Promise<void> {
  const owner = await ownerCookie();
  const headers = { cookie: owner, "content-type": "application/json" };
  const card = await request.fetch(CARDS, { method: "POST", headers, data: JSON.stringify({ name: "Visa", currency: "SGD" }), maxRedirects: 0 });
  expect(card.status()).toBe(200);
  const id = ((await card.json()) as { card: { id: string } }).card.id;
  const put = await request.fetch(API, { method: "PUT", headers, data: JSON.stringify({ source: id, month: TARGET_MONTH, amount: 200 }), maxRedirects: 0 });
  expect(put.status()).toBe(200);
}

// The first GET of the current year answers 503; every later request is passed on.
async function failFirstCurrentYear(page: Page): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  await page.route("**/api/admin/subscriptions/spending/?year=*", async (route) => {
    const year = new URL(route.request().url()).searchParams.get("year") ?? "";
    counts[year] = (counts[year] ?? 0) + 1;
    if (year === String(YEAR) && counts[year] === 1) {
      await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "unavailable" }) });
      return;
    }
    await route.continue();
  });
  return counts;
}
async function openDesk(page: Page): Promise<void> {
  await page.goto(PANEL);
  await btn(adminMenu(page), "Subscriptions").click();
  await expect(areaOf(page)).toBeVisible();
}

test("B2-01: another month of the same year asks the failed year again from the entry area", async ({ browser, request }) => {
  dbReset();
  await seed(request);
  const { context, page } = await newOwnerContext(browser, 1280);
  const counts = await failFirstCurrentYear(page);
  await openDesk(page);
  await expect(areaOf(page).getByText(FAILED)).toBeVisible();
  await chooseMonth(page, TARGET_LABEL);
  await expect(areaOf(page).getByText(FAILED)).toHaveCount(0);
  await expect(rowOf(page, "Visa")).toContainText("SGD 200.00");
  expect(counts[String(YEAR)]).toBe(2);
  await context.close();
});

test("B2-02: another month of the same year in the monthly budget pie asks the failed year again", async ({ browser, request }) => {
  dbReset();
  await seed(request);
  const { context, page } = await newOwnerContext(browser, 1280);
  const counts = await failFirstCurrentYear(page);
  await openDesk(page);
  const pie = page.getByRole("group", { name: "Monthly budget", exact: true });
  await expect(pie.getByText(PIE_FAILED)).toBeVisible();
  await pie.getByRole("button", { name: /^Budget month/ }).click();
  const dlg = page.getByRole("dialog", { name: "Choose a budget month", exact: true });
  await expect(dlg).toBeVisible();
  await btn(dlg, TARGET_LABEL).click();
  await expect(dlg).toBeHidden();
  await expect(pie.getByText(PIE_FAILED)).toHaveCount(0);
  await expect(areaOf(page).getByText(FAILED)).toHaveCount(0);
  expect(counts[String(YEAR)]).toBe(2);
  await context.close();
});
