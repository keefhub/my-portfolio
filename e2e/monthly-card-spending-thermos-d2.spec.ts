import fs from "node:fs";
import { expect, test, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "serial" });

const STAND_IN_PREFIX = "stand-in:";
const POSTGRES = process.env.POSTGRES_URL ?? "";
const DB_FILE = POSTGRES.startsWith(STAND_IN_PREFIX) ? POSTGRES.slice(STAND_IN_PREFIX.length) : "";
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
const cardsArea = (page: Page): Locator => page.getByRole("group", { name: "Spending cards", exact: true });
const cardItems = (page: Page): Locator =>
  cardsArea(page).getByRole("list", { name: "All spending cards", exact: true }).getByRole("listitem");
const newForm = (page: Page): Locator => page.getByRole("dialog", { name: "Add card", exact: true }).getByRole("form", { name: "New card form", exact: true });

async function openDesk(page: Page): Promise<void> {
  await page.goto(PANEL);
  await btn(adminMenu(page), "Subscriptions").click();
  await expect(cardsArea(page)).toBeVisible();
}

test("D2-01: a cards read that started before a card add completed never replaces the list", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const headers = { cookie: owner, "content-type": "application/json" };
  const made = await request.fetch(CARDS, { method: "POST", headers, data: JSON.stringify({ name: "Visa", currency: "SGD" }), maxRedirects: 0 });
  expect(made.status()).toBe(200);
  const id = ((await made.json()) as { card: { id: string } }).card.id;
  const { context, page } = await newOwnerContext(browser, 1280);
  let gets = 0;
  let release: () => void = () => {};
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  let held = false;
  await page.route("**/api/admin/subscriptions/cards/", async (route) => {
    if (route.request().method() !== "GET") {
      await route.continue();
      return;
    }
    gets += 1;
    if (gets !== 2) {
      await route.continue();
      return;
    }
    // the re-read after the card-gone answer: take its answer now, hand it over only after the add completed
    const answer = await route.fetch();
    held = true;
    await released;
    await route.fulfill({ response: answer });
  });
  await openDesk(page);
  await expect(cardItems(page)).toHaveCount(2);
  const gone = await request.fetch(`${CARDS}?id=${id}`, { method: "DELETE", headers: { cookie: owner }, maxRedirects: 0 });
  expect(gone.status()).toBe(200);
  await btn(cardsArea(page), "Delete card Visa").click();
  await btn(cardsArea(page), "Confirm delete card").click();
  await expect(cardsArea(page).getByRole("alert")).toHaveText('The card "Visa" was already removed.');
  await expect.poll(() => held).toBe(true);
  await btn(cardsArea(page), "Add card").click();
  const form = newForm(page);
  await form.getByLabel("Card name", { exact: true }).fill("Amex");
  await form.getByLabel("Currency", { exact: true }).selectOption("SGD");
  const posted = page.waitForResponse((r) => r.url().includes(CARDS) && r.request().method() === "POST");
  await btn(page.getByRole("dialog", { name: "Add card", exact: true }), "Save card").click();
  expect((await posted).status()).toBe(200);
  const amex = cardItems(page).filter({ hasText: "Amex" });
  await expect(amex).toHaveCount(1);
  release();
  await page.waitForTimeout(500);
  await expect(amex).toHaveCount(1);
  await context.close();
});
