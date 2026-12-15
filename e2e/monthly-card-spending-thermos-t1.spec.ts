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

async function stepTo(page: Page, label: string): Promise<void> {
  const target = btn(pickerOf(page), label);
  const y = Number(label.split(" ")[1]);
  const heading = pickerOf(page).getByText(/^\d{4}$/).first();
  for (let i = 0; i < 130 && (await target.count()) === 0; i++) {
    const shown = Number((await heading.textContent()) ?? "0");
    await btn(pickerOf(page), y < shown ? "Previous year" : "Next year").click();
  }
  await expect(target).toBeVisible();
}
async function chooseMonth(page: Page, label: string): Promise<void> {
  await monthButton(page).click();
  await expect(pickerOf(page)).toBeVisible();
  await stepTo(page, label);
  await btn(pickerOf(page), label).click();
  await expect(pickerOf(page)).toBeHidden();
  await expect(monthButton(page)).toContainText(label);
}

async function seed(request: APIRequestContext): Promise<void> {
  const owner = await ownerCookie();
  const headers = { cookie: owner, "content-type": "application/json" };
  const card = await request.fetch(CARDS, { method: "POST", headers, data: JSON.stringify({ name: "Visa Everyday", currency: "SGD" }), maxRedirects: 0 });
  expect(card.status()).toBe(200);
  const id = ((await card.json()) as { card: { id: string } }).card.id;
  const put = await request.fetch(API, { method: "PUT", headers, data: JSON.stringify({ source: id, month: "2026-06", amount: 1250.4 }), maxRedirects: 0 });
  expect(put.status()).toBe(200);
}

// The first GET of ?year=2026 fails with 500; every later request is passed on.
async function failFirst2026(page: Page): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  await page.route("**/api/admin/subscriptions/spending/?year=*", async (route) => {
    const year = new URL(route.request().url()).searchParams.get("year") ?? "";
    counts[year] = (counts[year] ?? 0) + 1;
    if (year === "2026" && counts[year] === 1) {
      await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "unavailable" }) });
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

test("T1-01: a year whose amounts failed to load is asked again when chosen again", async ({ browser, request }) => {
  dbReset();
  await seed(request);
  const { context, page } = await newOwnerContext(browser, 1280);
  await failFirst2026(page);
  await openDesk(page);
  await expect(areaOf(page).getByText(FAILED)).toBeVisible();
  // A month choice in the failed year asks for that year again (thermos B2, owner ruling 2026-12-15).
  await chooseMonth(page, "Jun 2026");
  await expect(areaOf(page).getByText(FAILED)).toHaveCount(0);
  await expect(rowOf(page, "Visa Everyday")).toContainText("SGD 1,250.40");
  await chooseMonth(page, "Jun 2025");
  await expect(areaOf(page).getByText(FAILED)).toHaveCount(0);
  await expect(rowOf(page, "Visa Everyday")).toContainText("Not recorded");
  await chooseMonth(page, "Jun 2026");
  await expect(areaOf(page).getByText(FAILED)).toHaveCount(0);
  await expect(rowOf(page, "Visa Everyday")).toContainText("SGD 1,250.40");
  await context.close();
});

test("T1-02: a loaded year is not asked again and a failed year is asked once more", async ({ browser, request }) => {
  dbReset();
  await seed(request);
  const { context, page } = await newOwnerContext(browser, 1280);
  const counts = await failFirst2026(page);
  await openDesk(page);
  await expect(areaOf(page).getByText(FAILED)).toBeVisible();
  await chooseMonth(page, "Jun 2025");
  await expect(rowOf(page, "Visa Everyday")).toContainText("Not recorded");
  await chooseMonth(page, "Jun 2026");
  await expect(rowOf(page, "Visa Everyday")).toContainText("SGD 1,250.40");
  await chooseMonth(page, "Jun 2025");
  await expect(rowOf(page, "Visa Everyday")).toContainText("Not recorded");
  expect(counts["2025"]).toBe(1);
  expect(counts["2026"]).toBe(2);
  await context.close();
});
