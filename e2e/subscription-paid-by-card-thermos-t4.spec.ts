import fs from "node:fs";
import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "serial" });

const STAND_IN_PREFIX = "stand-in:";
const afterPrefix = (value: string): string => (value.startsWith(STAND_IN_PREFIX) ? value.slice(STAND_IN_PREFIX.length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");

const API = "/api/admin/subscriptions/payment/";
const SUBS_API = "/api/admin/subscriptions/";
const CARDS_API = "/api/admin/subscriptions/cards/";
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

async function send(request: APIRequestContext, method: string, url: string, data?: unknown): Promise<{ status: number; json: unknown }> {
  const headers: Record<string, string> = { cookie: await ownerCookie() };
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
  return { status: res.status(), json };
}
async function addCard(request: APIRequestContext, name: string): Promise<string> {
  const r = await send(request, "POST", CARDS_API, { name, currency: "SGD" });
  expect(r.status).toBe(200);
  return (r.json as { card: { id: string } }).card.id;
}
async function addSub(request: APIRequestContext, name: string): Promise<string> {
  const r = await send(request, "POST", SUBS_API, { name, price: 20, currency: "SGD", period: "monthly", day: 3, month: null });
  expect(r.status).toBe(200);
  return (r.json as { subscription: { id: string } }).subscription.id;
}
const setPayer = (request: APIRequestContext, id: string, payer: string | null) =>
  send(request, "PUT", `${API}?subscriptionId=${id}`, { payer });

const baseUrlOf = (): string => String(test.info().project.use.baseURL ?? "http://localhost:3100");
async function newOwnerContext(browser: Browser, width: number): Promise<{ context: BrowserContext; page: Page }> {
  const base = baseUrlOf();
  const context = await browser.newContext({ baseURL: base, viewport: { width, height: 800 } });
  const token = (await ownerCookie()).slice(SESSION_COOKIE.length + 1);
  await context.addCookies([{ name: SESSION_COOKIE, value: token, url: base }]);
  return { context, page: await context.newPage() };
}
const btn = (scope: Locator | Page, name: string): Locator => scope.getByRole("button", { name, exact: true });
const adminMenu = (page: Page): Locator => page.getByRole("navigation", { name: "Admin sections" });
const subsList = (page: Page): Locator => page.getByRole("list", { name: "Subscriptions", exact: true });
const screenOf = (page: Page): Locator => page.locator('section[aria-label="Subscriptions section"]');
const cardsArea = (page: Page): Locator => page.getByRole("group", { name: "Spending cards", exact: true });
const entryOf = (page: Page, name: string): Locator =>
  subsList(page).getByRole("listitem").filter({ has: page.getByRole("heading", { level: 3, name, exact: true }) });
const payField = (page: Page): Locator => page.getByRole("dialog").getByLabel("Payment", { exact: true });
const optionsOf = async (page: Page): Promise<string[]> =>
  (await payField(page).locator("option").allTextContents()).map((t) => t.trim());

test("E2E-T4: a save does not discard a payments read started by a card change", async ({ browser, request }) => {
  dbReset();
  const x = await addCard(request, "Xcard");
  const a = await addSub(request, "Alpha");
  const b = await addSub(request, "Beta");
  expect((await setPayer(request, a, x)).status).toBe(200);
  expect((await setPayer(request, b, "cash")).status).toBe(200);
  const { context, page } = await newOwnerContext(browser, 1280);
  let gets = 0;
  let release: (() => Promise<void>) | null = null;
  await page.route(`**${API}`, async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    gets++;
    if (gets === 2) {
      // the read the card change starts: answered now, delivered only when released
      const real = await route.fetch();
      release = () => route.fulfill({ response: real });
      return;
    }
    return route.continue();
  });
  await page.goto(PANEL);
  await btn(adminMenu(page), "Subscriptions").click();
  await expect(screenOf(page)).toBeVisible();
  await expect(cardsArea(page)).toBeVisible();
  await expect(entryOf(page, "Alpha")).toContainText("Payment: Xcard");
  await expect(entryOf(page, "Beta")).toContainText("Payment: Cash");
  await btn(cardsArea(page), "Delete card Xcard").click();
  await btn(cardsArea(page).getByRole("group", { name: "Confirm card delete", exact: true }), "Confirm delete card").click();
  await expect.poll(() => release !== null).toBe(true);

  await btn(screenOf(page), "Edit Beta").click();
  await expect(payField(page)).toBeEnabled();
  await payField(page).selectOption({ label: "Not set" });
  await btn(page.getByRole("dialog"), "Save subscription").click();
  await expect(screenOf(page).getByText("Subscription saved")).toBeVisible();

  await (release as unknown as () => Promise<void>)();
  await expect(entryOf(page, "Alpha")).toContainText("Payment: Not set");
  await expect(entryOf(page, "Beta")).toContainText("Payment: Not set");
  await btn(screenOf(page), "Edit Alpha").click();
  await expect(payField(page)).toBeEnabled();
  expect(await optionsOf(page)).toEqual(["Not set", "Cash"]);
  await context.close();
});
