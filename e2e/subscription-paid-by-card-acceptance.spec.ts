import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";

// Intent acceptance for docs/requirements/subscription-paid-by-card-intent.md. Every test goes through the running app
// (the built site served by `next start` and the stand-in database and answer service of playwright.config.ts).
// Helpers are file-local copies of the ones in the slices' own specs.
//
// Intent lines (numbered in order):
//   5.1 no double count when the payer has an amount   5.2 no subscription left out of every slice
//   5.3 no slice, bar or total below zero              5.4 other saves, a tag and a non-payment assistant change keep the payment
//   5.5 a card of another currency is refused          5.6 deleting a card keeps its subscriptions (Not set)
//   5.7 owner-only before any database call            5.8 nothing published, tracked, public or sent out
//   5.9 no stored card name or id sent to Anthropic    5.10 monthly totals and the tag pie unchanged
//   6.1 add offers the choice, shown after reload      6.2 change sets, changes, clears; name and price keep it
//   6.3 Visa 100, sub 20: Subscriptions 20, Visa 80    6.4 Cash 50, sub 20: Cash 30
//   6.5 Visa 10, sub 20: Visa 0                        6.6 no amount: Subscriptions 20, Visa nothing
//   6.7 yearly 120 in March: 120 off March only        6.8 Not set counted as before
//   6.9 no other-currency card offered, server refuses 6.10 deleting a card leaves subscriptions Not set
//   6.11 a tag change keeps the payment                6.12 assistant adds "paid by Visa", price change keeps it
//   6.13 signed-out cannot read or change a payment

test.describe.configure({ mode: "default" });

const STAND_IN_PREFIX = "stand-in:";
const afterPrefix = (value: string): string => (value.startsWith(STAND_IN_PREFIX) ? value.slice(STAND_IN_PREFIX.length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");
const ANSWER_DIR = afterPrefix(process.env.ANTHROPIC_API_KEY ?? "");

const PANEL = "/bright-warm-greenhouse/";
const SUBS = "/api/admin/subscriptions/";
const TAGS = "/api/admin/subscriptions/tags/";
const INCOME = "/api/admin/subscriptions/income/";
const CARDS = "/api/admin/subscriptions/cards/";
const SPENDING = "/api/admin/subscriptions/spending/";
const PAY = "/api/admin/subscriptions/payment/";
const ASSISTANT = "/api/admin/assistant/";
const PUBLISH_STATUS = "/api/admin/publish/status/";
const PUBLIC_URLS = ["/", "/blog/", "/rss.xml", "/sitemap.xml", "/robots.txt"];

// Today's Singapore month and year (UTC+8, no daylight saving), as the charts open on.
const sgNow = (): Date => new Date(Date.now() + 8 * 3600 * 1000);
const CUR = (): string => sgNow().toISOString().slice(0, 7);
const YEAR = (): string => CUR().slice(0, 4);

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
function resetAnswer(): void {
  expect(ANSWER_DIR, "the test run sets the stand-in answer service setting").not.toBe("");
  fs.rmSync(ANSWER_DIR, { recursive: true, force: true });
  fs.mkdirSync(ANSWER_DIR, { recursive: true });
}
const setAssistantReply = (value: unknown): void =>
  fs.writeFileSync(path.join(ANSWER_DIR, "assistant-reply"), typeof value === "string" ? value : JSON.stringify(value));
function answerBodies(): Record<string, unknown>[] {
  const file = path.join(ANSWER_DIR, "received.jsonl");
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, "utf8")
    .split("\n")
    .filter((l) => l.trim() !== "")
    .map((l) => (JSON.parse(l) as { body: Record<string, unknown> }).body);
}

test.beforeEach(() => {
  dbReset();
  resetAnswer();
});
test.afterEach(() => {
  if (DB_FILE !== "" && fs.existsSync(DB_FILE)) {
    for (const key of ["unreachable", "subscriptionPaymentsUnreachable", "spendingUnreachable", "subscriptionsUnreachable"]) dbUnsetFlag(key);
  }
});

type Reply = { status: number; text: string; json: unknown };
async function send(request: APIRequestContext, cookie: string | null, method: string, url: string, data?: unknown): Promise<Reply> {
  const headers: Record<string, string> = {};
  if (cookie !== null) headers.cookie = cookie;
  let payload: string | undefined;
  if (data !== undefined) {
    payload = JSON.stringify(data);
    headers["content-type"] = "application/json";
  }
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
const owner = async (request: APIRequestContext, method: string, url: string, data?: unknown): Promise<Reply> =>
  send(request, await ownerCookie(), method, url, data);

// ---- data helpers (through the owner-only routes, as the slices' own specs do) ----
async function addSub(
  request: APIRequestContext,
  name: string,
  price: number,
  currency = "SGD",
  period: "monthly" | "yearly" = "monthly",
  month: number | null = null,
): Promise<string> {
  const r = await owner(request, "POST", SUBS, { name, price, currency, period, day: 5, month: period === "yearly" ? (month ?? 6) : null });
  expect([r.status, name]).toEqual([200, name]);
  return (r.json as { subscription: { id: string } }).subscription.id;
}
async function addCard(request: APIRequestContext, name: string, currency = "SGD"): Promise<string> {
  const r = await owner(request, "POST", CARDS, { name, currency });
  expect([r.status, name]).toEqual([200, name]);
  return (r.json as { card: { id: string } }).card.id;
}
async function putAmount(request: APIRequestContext, source: string, month: string, amount: number): Promise<void> {
  const r = await owner(request, "PUT", SPENDING, { source, month, amount });
  expect([r.status, source, month]).toEqual([200, source, month]);
}
async function setPayer(request: APIRequestContext, subId: string, payer: string | null): Promise<void> {
  const r = await owner(request, "PUT", `${PAY}?subscriptionId=${subId}`, { payer });
  expect(r.status).toBe(200);
}
type Payment = { subscriptionId: string; payer: string };
const readPayments = async (request: APIRequestContext): Promise<Payment[]> => {
  const r = await owner(request, "GET", PAY);
  expect(r.status).toBe(200);
  return (r.json as { payments: Payment[] }).payments;
};
const listSubs = async (request: APIRequestContext): Promise<Array<{ id: string; name: string }>> =>
  ((await owner(request, "GET", SUBS)).json as { subscriptions: Array<{ id: string; name: string }> }).subscriptions;

// ---- browser helpers ----
const baseUrlOf = (): string => String(test.info().project.use.baseURL ?? "http://localhost:3100");
async function newOwnerContext(browser: Browser, width = 1280, height = 900): Promise<{ context: BrowserContext; page: Page }> {
  const base = baseUrlOf();
  const context = await browser.newContext({ baseURL: base, viewport: { width, height } });
  await context.addCookies([{ name: SESSION_COOKIE, value: await tokenOf(OWNER()), url: base }]);
  return { context, page: await context.newPage() };
}
const btn = (scope: Locator | Page, name: string): Locator => scope.getByRole("button", { name, exact: true });
const adminMenu = (page: Page): Locator => page.getByRole("navigation", { name: "Admin sections" });
const screenOf = (page: Page): Locator => page.locator('section[aria-label="Subscriptions section"]');
const subsList = (page: Page): Locator => page.getByRole("list", { name: "Subscriptions", exact: true });
const entryOf = (page: Page, name: string): Locator =>
  subsList(page).getByRole("listitem").filter({ has: page.getByRole("heading", { level: 3, name, exact: true }) });
const payField = (page: Page): Locator => page.getByRole("dialog").getByLabel("Payment", { exact: true });
const optionsOf = async (page: Page): Promise<string[]> => (await payField(page).locator("option").allTextContents()).map((t) => t.trim());
const cardsArea = (page: Page): Locator => page.getByRole("group", { name: "Spending cards", exact: true });
const pieGroup = (page: Page): Locator => page.getByRole("group", { name: "Monthly budget", exact: true });
const pieItems = (page: Page): Locator => pieGroup(page).getByRole("list", { name: "Monthly budget amounts", exact: true }).getByRole("listitem");
const pieRow = (page: Page, label: string): Locator => pieItems(page).filter({ hasText: new RegExp("^" + label + ":") });
const yearGroup = (page: Page): Locator => page.getByRole("group", { name: "Yearly spending", exact: true });
async function showAllMonths(page: Page): Promise<void> {
  const toggle = page.getByRole("group", { name: "Yearly spending", exact: true }).getByRole("button", { name: "Show all months", exact: true });
  await expect(toggle).toBeVisible();
  if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
}
const yearItems = (page: Page): Locator => yearGroup(page).getByRole("list", { name: "Yearly spending amounts", exact: true }).getByRole("listitem");
const yearRow = (page: Page, month: string): Locator => yearItems(page).filter({ hasText: new RegExp("^" + month + ":") });
const totalsList = (page: Page): Locator => page.getByRole("list", { name: "Monthly totals", exact: true });
const tagPanel = (page: Page): Locator => page.getByRole("group", { name: "Spend by tag", exact: true });

async function openDesk(page: Page): Promise<void> {
  await page.goto(PANEL);
  await btn(adminMenu(page), "Subscriptions").click();
  await expect(screenOf(page)).toBeVisible();
  await expect(cardsArea(page)).toBeVisible();
}
async function openCharts(page: Page): Promise<void> {
  await openDesk(page);
  await expect(pieGroup(page)).toBeVisible();
  const sel = yearGroup(page).getByLabel("Chart year", { exact: true });
  await expect(sel).toBeVisible();
  await sel.selectOption({ label: YEAR() });
}

// =====================================================================================================
// §6.1: add with a payment choice
// =====================================================================================================

test("E2E-ACC-01: adding a subscription offers Not set, Cash and every card in its currency, and the choice is on the row after saving and after a reload (§6.1)", async ({ browser, request }) => {
  await addCard(request, "Visa", "SGD");
  await addCard(request, "Amex", "USD");
  const { context, page } = await newOwnerContext(browser);
  await openDesk(page);
  await btn(screenOf(page), "Add subscription").click();
  await page.getByRole("dialog").getByLabel("Name", { exact: true }).fill("Notion");
  await page.getByRole("dialog").getByLabel("Price", { exact: true }).fill("20");
  await page.getByRole("dialog").getByLabel("Renewal day", { exact: true }).fill("3");
  await expect(payField(page)).toBeEnabled();
  expect(await optionsOf(page)).toEqual(["Not set", "Cash", "Visa"]);
  await page.getByRole("dialog").getByLabel("Currency", { exact: true }).selectOption("USD");
  expect(await optionsOf(page)).toEqual(["Not set", "Cash", "Amex"]);
  await page.getByRole("dialog").getByLabel("Currency", { exact: true }).selectOption("SGD");
  await payField(page).selectOption({ label: "Visa" });
  await btn(page.getByRole("dialog"), "Save subscription").click();
  await expect(screenOf(page).getByText("Subscription added")).toBeVisible();
  await expect(entryOf(page, "Notion")).toContainText("Payment: Visa");
  await page.reload();
  await openDesk(page);
  await expect(entryOf(page, "Notion")).toContainText("Payment: Visa");
  const subs = await listSubs(request);
  const payments = await readPayments(request);
  expect(payments).toHaveLength(1);
  expect(payments[0].subscriptionId).toBe(subs[0].id);
  await context.close();
});

// =====================================================================================================
// §6.2: change the payment; name and price keep it
// =====================================================================================================

test("E2E-ACC-02: a payment is set, changed to Cash and cleared in the change form, and changing the name or the price keeps it (§6.2)", async ({ browser, request }) => {
  await addCard(request, "Visa", "SGD");
  const notion = await addSub(request, "Notion", 20);
  const { context, page } = await newOwnerContext(browser);
  await openDesk(page);
  await expect(entryOf(page, "Notion")).toContainText("Payment: Not set");

  const choose = async (label: string, shown: string): Promise<void> => {
    await btn(screenOf(page), "Edit " + shown).click();
    await payField(page).selectOption({ label });
    await btn(page.getByRole("dialog"), "Save subscription").click();
    await expect(screenOf(page).getByText("Subscription saved")).toBeVisible();
    await expect(entryOf(page, shown)).toContainText(`Payment: ${label}`);
    await page.reload();
    await openDesk(page);
    await expect(entryOf(page, shown)).toContainText(`Payment: ${label}`);
  };
  await choose("Visa", "Notion");
  const visa = (await readPayments(request))[0].payer;
  expect((await readPayments(request)).map((p) => p.subscriptionId)).toEqual([notion]);

  await btn(screenOf(page), "Edit Notion").click();
  await page.getByRole("dialog").getByLabel("Name", { exact: true }).fill("Notion Plus");
  await page.getByRole("dialog").getByLabel("Price", { exact: true }).fill("25");
  await btn(page.getByRole("dialog"), "Save subscription").click();
  await expect(entryOf(page, "Notion Plus")).toContainText("Payment: Visa");
  await expect(entryOf(page, "Notion Plus")).toContainText("25.00");
  await page.reload();
  await openDesk(page);
  await expect(entryOf(page, "Notion Plus")).toContainText("Payment: Visa");
  expect(await readPayments(request)).toEqual([{ subscriptionId: notion, payer: visa }]);

  await choose("Cash", "Notion Plus");
  expect(await readPayments(request)).toEqual([{ subscriptionId: notion, payer: "cash" }]);
  await choose("Not set", "Notion Plus");
  expect(await readPayments(request)).toEqual([]);
  await context.close();
});

// =====================================================================================================
// §6.3 and §5.1: no double count on the monthly pie, through a card
// =====================================================================================================

test("E2E-ACC-03: a 20 subscription paid by Visa with Visa recorded as 100 shows Subscriptions 20 and Visa 80, total 100 and not 120 (§6.3, §5.1)", async ({ browser, request }) => {
  const visa = await addCard(request, "Visa", "SGD");
  const netflix = await addSub(request, "Netflix", 20);
  await putAmount(request, visa, CUR(), 100);
  const { context, page } = await newOwnerContext(browser);

  // Before the payer is set the statement and the subscription are both counted: the double count the goal removes.
  await openCharts(page);
  await expect(pieRow(page, "Subscriptions")).toHaveText("Subscriptions: SGD 20.00 (17%)");
  await expect(pieRow(page, "Visa")).toHaveText("Visa: SGD 100.00 (83%)");
  await expect(pieGroup(page)).toContainText("Chart adds up to SGD 120.00");

  await setPayer(request, netflix, visa);
  await openCharts(page);
  await expect(pieRow(page, "Subscriptions")).toHaveText("Subscriptions: SGD 20.00 (20%)");
  await expect(pieRow(page, "Visa")).toHaveText("Visa: SGD 80.00 (80%)");
  await expect(pieGroup(page)).toContainText("Chart adds up to SGD 100.00");
  await expect(pieGroup(page)).not.toContainText("120.00");
  await context.close();
});

// =====================================================================================================
// §6.4: Cash pays
// =====================================================================================================

test("E2E-ACC-04: a 20 subscription paid by Cash with Cash recorded as 50 shows Cash 30 (§6.4, §5.1)", async ({ browser, request }) => {
  const netflix = await addSub(request, "Netflix", 20);
  await setPayer(request, netflix, "cash");
  await putAmount(request, "cash", CUR(), 50);
  const { context, page } = await newOwnerContext(browser);
  await openCharts(page);
  await expect(pieRow(page, "Cash")).toHaveText("Cash: SGD 30.00 (60%)");
  await expect(pieRow(page, "Subscriptions")).toHaveText("Subscriptions: SGD 20.00 (40%)");
  await expect(pieGroup(page)).toContainText("Chart adds up to SGD 50.00");
  await context.close();
});

// =====================================================================================================
// §6.5 and §5.3: never below zero
// =====================================================================================================

test("E2E-ACC-05: Visa recorded as 10 with a 20 subscription paid by Visa shows Visa 0 on the pie and in the yearly bars, never a negative amount (§6.5, §5.3)", async ({ browser, request }) => {
  const visa = await addCard(request, "Visa", "SGD");
  const netflix = await addSub(request, "Netflix", 20);
  await setPayer(request, netflix, visa);
  await putAmount(request, visa, CUR(), 10);
  const { context, page } = await newOwnerContext(browser);
  await openCharts(page);
  await expect(pieRow(page, "Visa")).toHaveText("Visa: SGD 0.00 (0%)");
  await expect(pieRow(page, "Subscriptions")).toHaveText("Subscriptions: SGD 20.00 (100%)");
  await expect(pieGroup(page)).toContainText("Chart adds up to SGD 20.00");
  const month = new Date(`${CUR()}-01T00:00:00Z`).toLocaleString("en-US", { month: "long", timeZone: "UTC" });
  await showAllMonths(page);
  await expect(yearRow(page, month)).toHaveText(`${month}: Subscriptions SGD 20.00, Visa SGD 0.00`);
  for (const text of await pieItems(page).allTextContents()) expect(text).not.toMatch(/-\s?\d|-SGD|SGD -/);
  for (const text of await yearItems(page).allTextContents()) expect(text).not.toMatch(/-\s?\d|-SGD|SGD -/);
  await context.close();
});

// =====================================================================================================
// §6.6 and §5.2: nothing recorded, nothing taken off, nothing lost
// =====================================================================================================

test("E2E-ACC-06: with no amount recorded for Visa the subscription still counts 20 in Subscriptions and Visa shows nothing (§6.6, §5.2)", async ({ browser, request }) => {
  const visa = await addCard(request, "Visa", "SGD");
  const netflix = await addSub(request, "Netflix", 20);
  await setPayer(request, netflix, visa);
  const { context, page } = await newOwnerContext(browser);
  await openCharts(page);
  await expect(pieRow(page, "Subscriptions")).toHaveText("Subscriptions: SGD 20.00 (100%)");
  await expect(pieRow(page, "Visa")).toHaveText("Visa: Not recorded");
  await expect(pieGroup(page)).toContainText("Chart adds up to SGD 20.00");
  await context.close();
});

// =====================================================================================================
// §6.7: yearly subscription, renewal month only
// =====================================================================================================

test("E2E-ACC-07: a yearly 120 subscription paid by Visa and renewing in March takes 120 off Visa's March bar and nothing off other months (§6.7, §5.1)", async ({ browser, request }) => {
  const visa = await addCard(request, "Visa", "SGD");
  const domain = await addSub(request, "Domain", 120, "SGD", "yearly", 3);
  await setPayer(request, domain, visa);
  await putAmount(request, visa, `${YEAR()}-03`, 300);
  await putAmount(request, visa, `${YEAR()}-04`, 300);
  const { context, page } = await newOwnerContext(browser);
  await openCharts(page);
  await showAllMonths(page);
  await expect(yearRow(page, "March")).toHaveText("March: Subscriptions SGD 10.00, Visa SGD 180.00");
  await expect(yearRow(page, "April")).toHaveText("April: Subscriptions SGD 10.00, Visa SGD 300.00");
  await expect(yearRow(page, "January")).toHaveText("January: Subscriptions SGD 10.00");
  await context.close();
});

// =====================================================================================================
// §6.8: Not set counts as before
// =====================================================================================================

test("E2E-ACC-08: a subscription with payment Not set is counted exactly as before, beside a paid one (§6.8)", async ({ browser, request }) => {
  const visa = await addCard(request, "Visa", "SGD");
  await addSub(request, "Notion", 10);
  const netflix = await addSub(request, "Netflix", 20);
  await setPayer(request, netflix, visa);
  await putAmount(request, visa, CUR(), 100);
  const { context, page } = await newOwnerContext(browser);
  await openCharts(page);
  await expect(entryOf(page, "Notion")).toContainText("Payment: Not set");
  await expect(pieRow(page, "Subscriptions")).toHaveText("Subscriptions: SGD 30.00 (27%)");
  await expect(pieRow(page, "Visa")).toHaveText("Visa: SGD 80.00 (73%)");
  await expect(pieGroup(page)).toContainText("Chart adds up to SGD 110.00");
  await context.close();
});

// =====================================================================================================
// §6.9 and §5.5: currency
// =====================================================================================================

test("E2E-ACC-09: the payment choice offers no card of another currency and the server refuses to save one (§6.9, §5.5)", async ({ browser, request }) => {
  const visa = await addCard(request, "Visa", "SGD");
  await addCard(request, "Amex", "USD");
  const notion = await addSub(request, "Notion", 20, "USD");
  const { context, page } = await newOwnerContext(browser);
  await openDesk(page);
  await btn(screenOf(page), "Edit Notion").click();
  await expect(payField(page)).toBeEnabled();
  expect(await optionsOf(page)).toEqual(["Not set", "Cash", "Amex"]);
  const refused = await owner(request, "PUT", `${PAY}?subscriptionId=${notion}`, { payer: visa });
  expect([refused.status, refused.json]).toEqual([400, { error: "payer-currency" }]);
  expect(await readPayments(request)).toEqual([]);
  await page.reload();
  await openDesk(page);
  await expect(entryOf(page, "Notion")).toContainText("Payment: Not set");
  await context.close();
});

// =====================================================================================================
// §6.10 and §5.6: deleting a card
// =====================================================================================================

test("E2E-ACC-10: deleting a card keeps its subscriptions in the list with payment Not set, and the charts count them in Subscriptions only (§6.10, §5.6)", async ({ browser, request }) => {
  const visa = await addCard(request, "Visa", "SGD");
  const notion = await addSub(request, "Notion", 20);
  const figma = await addSub(request, "Figma", 10);
  const canva = await addSub(request, "Canva", 5);
  await setPayer(request, notion, visa);
  await setPayer(request, figma, visa);
  await setPayer(request, canva, "cash");
  await putAmount(request, visa, CUR(), 100);
  const { context, page } = await newOwnerContext(browser);
  await openDesk(page);
  await expect(entryOf(page, "Notion")).toContainText("Payment: Visa");
  await btn(cardsArea(page), "Delete card Visa").click();
  await btn(cardsArea(page).getByRole("group", { name: "Confirm card delete", exact: true }), "Confirm delete card").click();
  const check = async (): Promise<void> => {
    await expect(subsList(page).getByRole("listitem")).toHaveCount(3);
    await expect(entryOf(page, "Notion")).toContainText("Payment: Not set");
    await expect(entryOf(page, "Figma")).toContainText("Payment: Not set");
    await expect(entryOf(page, "Canva")).toContainText("Payment: Cash");
  };
  await check();
  await page.reload();
  await openDesk(page);
  await check();
  expect(await readPayments(request)).toEqual([{ subscriptionId: canva, payer: "cash" }]);
  expect((await listSubs(request)).map((s) => s.id).sort()).toEqual([notion, figma, canva].sort());
  await expect(pieRow(page, "Subscriptions")).toHaveText("Subscriptions: SGD 35.00 (100%)");
  await context.close();
});

// =====================================================================================================
// §6.11 and §5.4: a tag change keeps the payment
// =====================================================================================================

test("E2E-ACC-11: changing a subscription's tag keeps its payment method, on the row and in the chart (§6.11, §5.4)", async ({ browser, request }) => {
  const visa = await addCard(request, "Visa", "SGD");
  const tag = await owner(request, "POST", TAGS, { name: "Work" });
  expect(tag.status).toBe(200);
  const notion = await addSub(request, "Notion", 20);
  await setPayer(request, notion, visa);
  await putAmount(request, visa, CUR(), 100);
  const { context, page } = await newOwnerContext(browser);
  await openCharts(page);
  await btn(entryOf(page, "Notion"), "Choose tag for Notion").click();
  await btn(page.getByRole("group", { name: "Tag choice for Notion", exact: true }), "Work").click();
  await expect(entryOf(page, "Notion")).toContainText("Tag: Work");
  await expect(entryOf(page, "Notion")).toContainText("Payment: Visa");
  await page.reload();
  await openCharts(page);
  await expect(entryOf(page, "Notion")).toContainText("Tag: Work");
  await expect(entryOf(page, "Notion")).toContainText("Payment: Visa");
  await expect(pieRow(page, "Visa")).toHaveText("Visa: SGD 80.00 (80%)");
  expect(await readPayments(request)).toEqual([{ subscriptionId: notion, payer: visa }]);
  await context.close();
});

// =====================================================================================================
// §6.12, §5.4 and §5.9: the Overview assistant
// =====================================================================================================

const logOf = (page: Page): Locator => page.getByRole("log", { name: "Assistant chat" });
const grp = (page: Page, name: string): Locator => page.getByRole("group", { name, exact: true });
const fld = (group: Locator, name: string): Locator => group.getByRole("group", { name, exact: true });
async function sendInstruction(page: Page, text: string): Promise<void> {
  await page.getByRole("textbox", { name: "Instruction" }).fill(text);
  await page.getByRole("button", { name: "Send", exact: true }).click();
}

test("E2E-ACC-12: asking the assistant to add a subscription paid by Visa shows Visa on the proposal and saves it after Approve, and a price change keeps it; no stored card name or id reaches Anthropic (§6.12, §5.4, §5.9)", async ({ browser, request }) => {
  const visa = await addCard(request, "Visa", "SGD");
  const hidden = await addCard(request, "Hidden Amex 9921", "SGD");
  const net = { name: "Netflix", price: 15.9, currency: "SGD", period: "monthly", day: 5, month: null };
  setAssistantReply({ kind: "sub-add", ...net, payment: "Visa", leftOut: [] });
  const base = baseUrlOf();
  const context = await browser.newContext({ baseURL: base });
  await context.addCookies([{ name: SESSION_COOKIE, value: await tokenOf(OWNER()), url: base }]);
  const page = await context.newPage();
  const writes: string[] = [];
  page.on("request", (r) => {
    if (r.method() !== "GET") writes.push(r.method() + " " + new URL(r.url()).pathname);
  });
  await page.goto(PANEL);
  await expect(page.getByRole("heading", { name: "Overview" }).first()).toBeVisible();

  await sendInstruction(page, "add Netflix, SGD 15.90 a month, renews on the 5th, paid by Visa");
  const add = grp(page, "Proposed subscription");
  await expect(add).toBeVisible();
  await expect(fld(add, "Payment")).toContainText("Visa");
  expect(await readPayments(request)).toEqual([]);
  expect(await listSubs(request)).toHaveLength(0);
  await btn(add, "Approve").click();
  await expect(logOf(page)).toContainText("Subscription added.");
  await btn(page, "Subscriptions").click();
  await expect(entryOf(page, "Netflix")).toContainText("Payment: Visa");
  const payments = await readPayments(request);
  expect(payments).toHaveLength(1);
  expect(payments[0].payer).toBe(visa);

  // One request to the answer service so far: nothing stored (no id, no card name the owner did not type).
  const sent = answerBodies().filter((b) => b.model === "claude-sonnet-5-5");
  expect(sent).toHaveLength(1);
  const text = JSON.stringify(sent[0]);
  for (const secret of [visa, hidden, payments[0].subscriptionId, "9921", "Hidden Amex"]) expect(text).not.toContain(secret);

  // A change that does not mention payment keeps the payer, and saves no payment.
  await page.reload();
  await expect(page.getByRole("heading", { name: "Overview" }).first()).toBeVisible();
  setAssistantReply({ kind: "sub-edit", target: "Netflix", set: { price: 17.9 }, leftOut: [] });
  const mark = writes.length;
  await sendInstruction(page, "change Netflix to SGD 17.90");
  const edit = grp(page, "Proposed subscription change");
  await expect(edit).toBeVisible();
  await expect(fld(edit, "Payment")).toContainText("Unchanged: Visa");
  await btn(edit, "Approve").click();
  await expect(logOf(page)).toContainText("Subscription saved.");
  expect(writes.slice(mark)).not.toContain("PUT /api/admin/subscriptions/payment/");
  expect(writes).not.toContain("POST /api/admin/publish/");
  expect(await readPayments(request)).toEqual([{ subscriptionId: payments[0].subscriptionId, payer: visa }]);
  await btn(page, "Subscriptions").click();
  await expect(entryOf(page, "Netflix")).toContainText("17.90");
  await expect(entryOf(page, "Netflix")).toContainText("Payment: Visa");
  await context.close();
});

// =====================================================================================================
// §6.13 and §5.7: owner-only
// =====================================================================================================

test("E2E-ACC-13: a signed-out visitor and a non-owner can neither read nor change a payment, and the refusal comes before any database call (§6.13, §5.7)", async ({ request }) => {
  const visa = await addCard(request, "Visa", "SGD");
  const notion = await addSub(request, "Notion", 20);
  await setPayer(request, notion, visa);
  const url = `${PAY}?subscriptionId=${notion}`;
  for (const [cookie, status, error] of [
    [null, 401, "not-signed-in"],
    [await otherCookie(), 403, "not-allowed"],
  ] as Array<[string | null, number, string]>) {
    for (const r of [
      await send(request, cookie, "GET", PAY),
      await send(request, cookie, "PUT", url, { payer: null }),
      await send(request, cookie, "PUT", url, { payer: "cash" }),
    ]) {
      expect([r.status, r.json]).toEqual([status, { error }]);
      expect(r.text).not.toContain(visa);
    }
  }
  // With the payment store made unreachable, a visitor is still refused (the owner check runs first, no database call).
  dbSetFlag("subscriptionPaymentsUnreachable");
  const flagged = await send(request, null, "GET", PAY);
  expect([flagged.status, flagged.json]).toEqual([401, { error: "not-signed-in" }]);
  const flaggedOther = await send(request, await otherCookie(), "PUT", url, { payer: null });
  expect([flaggedOther.status, flaggedOther.json]).toEqual([403, { error: "not-allowed" }]);
  dbUnsetFlag("subscriptionPaymentsUnreachable");
  expect(await readPayments(request)).toEqual([{ subscriptionId: notion, payer: visa }]);
});

// =====================================================================================================
// §5.8: nothing published or sent out
// =====================================================================================================

test("E2E-ACC-14: a payment appears on no public page, feed or sitemap, changes nothing in Publish, and the section makes no request to another site (§5.8)", async ({ browser, request }) => {
  const visa = await addCard(request, "Visa Secret Card", "SGD");
  const notion = await addSub(request, "Hush Subscription", 20);
  await putAmount(request, visa, CUR(), 100);
  const statusBefore = (await owner(request, "GET", PUBLISH_STATUS)).text;
  await setPayer(request, notion, visa);
  expect((await owner(request, "GET", PUBLISH_STATUS)).text).toBe(statusBefore);
  for (const p of PUBLIC_URLS) {
    const body = await (await request.get(p)).text();
    expect(body, p).not.toContain("Visa Secret Card");
    expect(body, p).not.toContain("Hush Subscription");
    expect(body, p).not.toContain("Payment:");
  }
  const { context, page } = await newOwnerContext(browser);
  const origin = new URL(baseUrlOf()).origin;
  const foreign: string[] = [];
  page.on("request", (r) => {
    const u = new URL(r.url());
    if (u.protocol.startsWith("http") && u.origin !== origin) foreign.push(r.url());
  });
  await openCharts(page);
  await expect(entryOf(page, "Hush Subscription")).toContainText("Payment: Visa Secret Card");
  await expect(pieRow(page, "Visa Secret Card")).toBeVisible();
  expect(foreign).toEqual([]);
  expect(answerBodies()).toEqual([]);
  await context.close();
});

// =====================================================================================================
// §5.10: totals and the tag pie unchanged
// =====================================================================================================

test("E2E-ACC-15: the monthly totals and the spend pie by tag read the same before and after payers and statements are recorded (§5.10)", async ({ browser, request }) => {
  const visa = await addCard(request, "Visa", "SGD");
  const tag = await owner(request, "POST", TAGS, { name: "Work" });
  const tagId = (tag.json as { tag: { id: string } }).tag.id;
  const notion = await addSub(request, "Notion", 20);
  const domain = await addSub(request, "Domain", 120, "SGD", "yearly", 3);
  for (const id of [notion, domain]) {
    expect((await owner(request, "PATCH", `${TAGS}?subscriptionId=${id}`, { tagId })).status).toBe(200);
  }
  expect((await owner(request, "PUT", INCOME, { amount: 1000, currency: "SGD" })).status).toBe(200);
  const { context, page } = await newOwnerContext(browser);
  await openCharts(page);
  await expect(totalsList(page)).toContainText("SGD 30.00");
  const flat = (t: string): string => t.replace(/\s+/g, " ").trim();
  // The chart loads lazily: wait until its placeholder is gone and the Total line shows before each snapshot.
  await expect(tagPanel(page).getByText("Loading chart…")).toHaveCount(0);
  await expect(tagPanel(page)).toContainText("Total");
  const totalsBefore = flat(await totalsList(page).innerText());
  const tagBefore = flat(await tagPanel(page).innerText());
  expect(tagBefore).toContain("Work");

  await setPayer(request, notion, visa);
  await setPayer(request, domain, visa);
  await putAmount(request, visa, CUR(), 100);
  await putAmount(request, visa, `${YEAR()}-03`, 300);
  await openCharts(page);
  await expect(entryOf(page, "Notion")).toContainText("Payment: Visa");
  await expect(tagPanel(page).getByText("Loading chart…")).toHaveCount(0);
  await expect(tagPanel(page)).toContainText("Total");
  expect(flat(await totalsList(page).innerText())).toBe(totalsBefore);
  expect(flat(await tagPanel(page).innerText())).toBe(tagBefore);
  await context.close();
});
