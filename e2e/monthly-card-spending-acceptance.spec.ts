import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";
import { toTheme } from "./support/theme";

// Intent acceptance for docs/requirements/monthly-card-spending-intent.md. Every test goes through the running app
// (the built site served by `next start` and the stand-in database, search and answer services of playwright.config.ts).
// Helpers are file-local copies of the ones in the slices' own specs.
//
// Intent lines (numbered in order):
//   5.1 owner-only before any database call   5.2 nothing public / in Publish / search / Ask / counts / Overview / outside
//   5.3 no currencies added, nothing converted 5.4 server refuses bad amounts, names and currencies
//   5.5 amounts removed only on a confirmed card delete   5.6 Cash cannot be deleted
//   5.7 existing subscriptions, tags, filter, income, totals and tag pie unchanged
//   5.8 no new dependency, setting, outside service or scheduler   5.9 375 px, both themes, tokens only
//   6.1 add, rename, delete a card + reload      6.2 record and change a month's total + reload
//   6.3 deleting a card with months asks first    6.4 month pie: Subscriptions, cards, Cash, Left over
//   6.5 other-currency card named, not drawn      6.6 over income / income not set
//   6.7 year bars January to December + income line   6.8 signed-out or non-owner refused
//   6.9 375 px both themes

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
const CARDS = "/api/admin/subscriptions/cards/";
const SPENDING = "/api/admin/subscriptions/spending/";
const ASSISTANT = "/api/admin/assistant/";
const PUBLISH = "/api/admin/publish/";
const PUBLISH_STATUS = "/api/admin/publish/status/";
const PUBLIC_URLS = ["/", "/blog/", "/rss.xml", "/sitemap.xml", "/robots.txt"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

// Today's Singapore month and year (UTC+8, no daylight saving), as the section defaults to.
const sgNow = (): Date => new Date(Date.now() + 8 * 3600 * 1000);
const CUR = (): string => sgNow().toISOString().slice(0, 7);
const YEAR = (): string => CUR().slice(0, 4);
// A month of this year other than the current one (so two recorded months are never the same one), and its place in the year.
const ALT_INDEX = (): number => (CUR().slice(5) === "01" ? 1 : 0);
const ALT = (): string => `${YEAR()}-${String(ALT_INDEX() + 1).padStart(2, "0")}`;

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
type StoredAmount = { source: string; month: string; cents: number };
const dbAmounts = (): StoredAmount[] => (readDbFile().spending_amounts ?? []) as StoredAmount[];
const dbCards = (): Array<{ id: string; name: string; currency: string }> =>
  (readDbFile().spending_cards ?? []) as Array<{ id: string; name: string; currency: string }>;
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
    for (const key of ["unreachable", "spendingUnreachable", "subscriptionsUnreachable", "subscriptionTagsUnreachable", "subscriptionIncomeUnreachable"]) dbUnsetFlag(key);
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
const code = (r: Reply): unknown => (r.json as { error?: unknown } | null)?.error;

// ---- data helpers (through the owner-only routes, as the slices' own specs do) ----
async function addSub(request: APIRequestContext, name: string, price: number, currency = "SGD", period: "monthly" | "yearly" = "monthly"): Promise<string> {
  const r = await send(request, await ownerCookie(), "POST", SUBS, { name, price, currency, period, day: 3, month: period === "yearly" ? 6 : null });
  expect([r.status, name]).toEqual([200, name]);
  return (r.json as { subscription: { id: string } }).subscription.id;
}
async function addTag(request: APIRequestContext, name: string): Promise<string> {
  const r = await send(request, await ownerCookie(), "POST", TAGS, { name });
  expect([r.status, name]).toEqual([200, name]);
  return (r.json as { tag: { id: string } }).tag.id;
}
async function tagSub(request: APIRequestContext, subId: string, tagId: string): Promise<void> {
  expect((await send(request, await ownerCookie(), "PATCH", `${TAGS}?subscriptionId=${subId}`, { tagId })).status).toBe(200);
}
async function putIncome(request: APIRequestContext, amount: number, currency = "SGD"): Promise<void> {
  expect((await send(request, await ownerCookie(), "PUT", INCOME, { amount, currency })).status).toBe(200);
}
async function addCard(request: APIRequestContext, name: string, currency = "SGD"): Promise<string> {
  const r = await send(request, await ownerCookie(), "POST", CARDS, { name, currency });
  expect([r.status, name]).toEqual([200, name]);
  return (r.json as { card: { id: string } }).card.id;
}
async function putAmount(request: APIRequestContext, source: string, month: string, amount: number): Promise<void> {
  const r = await send(request, await ownerCookie(), "PUT", SPENDING, { source, month, amount });
  expect([r.status, source, month]).toEqual([200, source, month]);
}
const getAmounts = async (request: APIRequestContext, year: string): Promise<StoredAmount[]> =>
  ((await send(request, await ownerCookie(), "GET", `${SPENDING}?year=${year}`)).json as { amounts: unknown[] }).amounts as unknown as StoredAmount[];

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
const cardsArea = (page: Page): Locator => page.getByRole("group", { name: "Spending cards", exact: true });
const cardItems = (page: Page): Locator => cardsArea(page).getByRole("list", { name: "All spending cards", exact: true }).getByRole("listitem");
const newForm = (page: Page): Locator => page.getByRole("dialog", { name: "Add card", exact: true }).getByRole("form", { name: "New card form", exact: true });
const renameForm = (page: Page): Locator => page.getByRole("dialog", { name: "Rename card", exact: true }).getByRole("form", { name: "Rename card form", exact: true });
const confirmOf = (page: Page): Locator => cardsArea(page).getByRole("group", { name: "Confirm card delete", exact: true });
const spendArea = (page: Page): Locator => page.getByRole("group", { name: "Monthly spending", exact: true });
const spendRows = (page: Page): Locator => spendArea(page).getByRole("listitem");
const rowOf = (page: Page, name: string): Locator => spendRows(page).filter({ hasText: name });
const amountWindow = (page: Page, name: string): Locator => page.getByRole("dialog", { name: "Amount for " + name, exact: true });
const amountField = (page: Page, name: string): Locator => amountWindow(page, name).getByLabel("Amount for " + name, { exact: true });
const pieGroup = (page: Page): Locator => page.getByRole("group", { name: "Monthly budget", exact: true });
const pieItems = (page: Page): Locator => pieGroup(page).getByRole("list", { name: "Monthly budget amounts", exact: true }).getByRole("listitem");
const pieOf = (page: Page): Locator => pieGroup(page).getByRole("img", { name: "Pie chart of the monthly budget", exact: true });
const sectors = (page: Page): Locator => pieOf(page).locator("path.recharts-sector");
const yearGroup = (page: Page): Locator => page.getByRole("group", { name: "Yearly spending", exact: true });
const chartOf = (page: Page): Locator => yearGroup(page).getByRole("img", { name: "Bar chart of the year's spending", exact: true });
async function showAllMonths(page: Page): Promise<void> {
  const toggle = page.getByRole("group", { name: "Yearly spending", exact: true }).getByRole("button", { name: "Show all months", exact: true });
  await expect(toggle).toBeVisible();
  if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
}
const yearAmounts = (page: Page): Locator => yearGroup(page).getByRole("list", { name: "Yearly spending amounts", exact: true });
const yearSources = (page: Page): Locator => yearGroup(page).getByRole("list", { name: "Yearly spending sources", exact: true });
const yearSel = (page: Page): Locator => yearGroup(page).getByLabel("Chart year", { exact: true });
const refLines = (page: Page): Locator => yearGroup(page).locator(".recharts-reference-line");
const tagPanel = (page: Page): Locator => page.getByRole("group", { name: "Spend by tag", exact: true });
const tagSlices = (page: Page): Locator => tagPanel(page).getByRole("list", { name: "Spend by tag slices", exact: true }).getByRole("listitem");
const incomeBox = (page: Page): Locator => page.getByRole("group", { name: "Monthly income", exact: true });
const totalsList = (page: Page): Locator => page.getByRole("list", { name: "Monthly totals", exact: true });
const subsList = (page: Page): Locator => page.getByRole("list", { name: "Subscriptions", exact: true });
const filterOf = (page: Page): Locator => page.getByRole("group", { name: "Tag filter", exact: true });
const flat = (t: string): string => t.replace(/\s+/g, " ").trim();
async function openDesk(page: Page): Promise<void> {
  await page.goto(PANEL);
  await btn(adminMenu(page), "Subscriptions").click();
  await expect(cardsArea(page)).toBeVisible();
}
async function openPhone(page: Page): Promise<void> {
  await page.goto(PANEL);
  await btn(mainBar(page), "Menu").click();
  await btn(sheetOf(page), "Subscriptions").click();
  await expect(sheetOf(page)).toBeHidden();
  await expect(cardsArea(page)).toBeVisible();
}
async function reopen(page: Page): Promise<void> {
  await page.reload();
  await btn(adminMenu(page), "Subscriptions").click();
  await expect(cardsArea(page)).toBeVisible();
}
async function fillSave(page: Page, name: string, text: string): Promise<void> {
  if ((await amountWindow(page, name).count()) === 0) await btn(spendArea(page), "Record amount for " + name).click();
  await amountField(page, name).fill(text);
  await btn(amountWindow(page, name), "Save amount").click();
}

// =====================================================================================================
// §6.1: cards are added, renamed and deleted in the section
// =====================================================================================================

test("E2E-ACC-01: the owner adds a card with a name and currency, renames it, and deletes it after a confirmation, and each change is still there after a reload (§6.1)", async ({ browser }) => {
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await expect(cardItems(page)).toHaveCount(1);
  await expect(cardItems(page).first()).toHaveText("Cash");

  await btn(cardsArea(page), "Add card").click();
  await newForm(page).getByLabel("Card name", { exact: true }).fill("Everyday Visa");
  await newForm(page).getByLabel("Currency", { exact: true }).selectOption("USD");
  await btn(page.getByRole("dialog", { name: "Add card", exact: true }), "Save card").click();
  await expect(cardItems(page)).toHaveCount(2);
  await expect(cardItems(page).nth(1)).toContainText("Everyday Visa");
  await expect(cardItems(page).nth(1)).toContainText("USD");
  await reopen(page);
  await expect(cardItems(page)).toHaveCount(2);
  await expect(cardItems(page).nth(1)).toContainText("Everyday Visa");
  await expect(cardItems(page).nth(1)).toContainText("USD");

  await btn(cardsArea(page), "Rename card Everyday Visa").click();
  await renameForm(page).getByLabel("Card name", { exact: true }).fill("Groceries Visa");
  await btn(page.getByRole("dialog", { name: "Rename card", exact: true }), "Save card").click();
  await expect(cardItems(page).nth(1)).toContainText("Groceries Visa");
  await reopen(page);
  await expect(cardItems(page).nth(1)).toContainText("Groceries Visa");
  await expect(cardItems(page).nth(1)).toContainText("USD");
  await expect(cardsArea(page)).not.toContainText("Everyday Visa");

  await btn(cardsArea(page), "Delete card Groceries Visa").click();
  await expect(confirmOf(page)).toBeVisible();
  await expect(cardItems(page)).toHaveCount(2);
  await btn(confirmOf(page), "Confirm delete card").click();
  await expect(cardItems(page)).toHaveCount(1);
  await reopen(page);
  await expect(cardItems(page)).toHaveCount(1);
  await expect(cardItems(page).first()).toHaveText("Cash");
  expect(dbCards()).toEqual([]);
  await context.close();
});

// =====================================================================================================
// §6.2: a month's total per card and cash
// =====================================================================================================

test("E2E-ACC-02: the owner records a month's total for a card and for cash, changes it later, and the amounts are still there after a reload (§6.2)", async ({ browser, request }) => {
  const visa = await addCard(request, "Visa Everyday");
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await expect(rowOf(page, "Visa Everyday")).toContainText("Not recorded");
  await expect(rowOf(page, "Cash")).toContainText("Not recorded");
  await fillSave(page, "Visa Everyday", "1250.40");
  await expect(rowOf(page, "Visa Everyday")).toContainText("SGD 1,250.40");
  await fillSave(page, "Cash", "75");
  await expect(rowOf(page, "Cash")).toContainText("SGD 75.00");
  expect(dbAmounts().sort((a, b) => a.cents - b.cents)).toEqual([
    { source: "cash", month: CUR(), cents: 7500 },
    { source: visa, month: CUR(), cents: 125040 },
  ]);
  await reopen(page);
  await expect(rowOf(page, "Visa Everyday")).toContainText("SGD 1,250.40");
  await expect(rowOf(page, "Cash")).toContainText("SGD 75.00");

  await fillSave(page, "Visa Everyday", "980");
  await expect(rowOf(page, "Visa Everyday")).toContainText("SGD 980.00");
  expect(await spendArea(page).innerText()).not.toContain("1,250.40");
  await reopen(page);
  await expect(rowOf(page, "Visa Everyday")).toContainText("SGD 980.00");
  await expect(rowOf(page, "Cash")).toContainText("SGD 75.00");
  expect(dbAmounts().filter((a) => a.source === visa)).toEqual([{ source: visa, month: CUR(), cents: 98000 }]);
  await context.close();
});

// =====================================================================================================
// §6.3 and §5.5: deleting a card with recorded months
// =====================================================================================================

test("E2E-ACC-03: deleting a card with recorded months asks first, Cancel and the question alone remove nothing, and after confirming only that card's amounts are gone (§6.3, §5.5)", async ({ browser, request }) => {
  const visa = await addCard(request, "Visa Everyday");
  const amex = await addCard(request, "Amex Travel");
  for (const month of [CUR(), ALT(), `${Number(YEAR()) - 1}-12`]) {
    await putAmount(request, visa, month, 100);
    await putAmount(request, amex, month, 200);
    await putAmount(request, "cash", month, 50);
  }
  const before = dbAmounts();
  expect(before).toHaveLength(9);

  const { context, page } = await newOwnerContext(browser, 1280);
  const deletes: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "DELETE") deletes.push(new URL(r.url()).pathname + new URL(r.url()).search);
  });
  await openDesk(page);
  await btn(cardsArea(page), "Delete card Visa Everyday").click();
  await expect(confirmOf(page)).toBeVisible();
  await expect(confirmOf(page).locator("p")).toHaveText('Delete the card "Visa Everyday"? Its monthly amounts will be removed. This cannot be undone.');
  expect(deletes).toEqual([]);
  expect(dbAmounts()).toEqual(before);
  expect(dbCards().map((c) => c.name).sort()).toEqual(["Amex Travel", "Visa Everyday"]);

  await btn(confirmOf(page), "Cancel").click();
  await expect(confirmOf(page)).toHaveCount(0);
  await expect(cardItems(page)).toHaveCount(3);
  expect(deletes).toEqual([]);
  expect(dbAmounts()).toEqual(before);
  await reopen(page);
  await expect(rowOf(page, "Visa Everyday")).toContainText("SGD 100.00");

  await btn(cardsArea(page), "Delete card Visa Everyday").click();
  await btn(confirmOf(page), "Confirm delete card").click();
  await expect(cardItems(page)).toHaveCount(2);
  expect(deletes).toHaveLength(1);
  await reopen(page);
  await expect(cardItems(page)).toHaveCount(2);
  await expect(spendArea(page)).not.toContainText("Visa Everyday");
  await expect(rowOf(page, "Amex Travel")).toContainText("SGD 200.00");
  await expect(rowOf(page, "Cash")).toContainText("SGD 50.00");
  expect(dbAmounts().filter((a) => a.source === visa)).toEqual([]);
  expect(dbAmounts()).toEqual(before.filter((a) => a.source !== visa));
  for (const year of [YEAR(), String(Number(YEAR()) - 1)]) {
    const left = await getAmounts(request, year);
    expect(left.some((a) => (a as unknown as { source: string }).source === visa)).toBe(false);
  }
  await context.close();
});

// =====================================================================================================
// §6.4: the month's pie
// =====================================================================================================

test("E2E-ACC-04: for a month with income set, the section shows a pie with a Subscriptions slice, one slice per card, a Cash slice and a Left over slice, each with its amount and share (§6.4)", async ({ browser, request }) => {
  await putIncome(request, 5000);
  await addSub(request, "Netflix", 100);
  await addSub(request, "Antivirus", 600, "SGD", "yearly"); // a yearly price counts as a twelfth: 50 a month
  const visa = await addCard(request, "Visa");
  const gold = await addCard(request, "Gold");
  await putAmount(request, visa, CUR(), 1200);
  await putAmount(request, gold, CUR(), 800);
  await putAmount(request, "cash", CUR(), 300);
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await expect(pieItems(page)).toHaveText([
    "Subscriptions: SGD 150.00 (3%)",
    "Visa: SGD 1,200.00 (24%)",
    "Gold: SGD 800.00 (16%)",
    "Cash: SGD 300.00 (6%)",
    "Left over: SGD 2,550.00 (51%)",
  ]);
  await expect(sectors(page)).toHaveCount(5);
  await expect(pieGroup(page)).toContainText("Chart adds up to SGD 5,000.00");
  // The tag pie of the subscriptions is still there.
  await expect(tagPanel(page)).toBeVisible();

  // The pie is still there after a reload.
  await reopen(page);
  await expect(pieItems(page)).toHaveCount(5);
  await context.close();
});

// =====================================================================================================
// §6.5: other currencies are named, not drawn
// =====================================================================================================

test("E2E-ACC-05: a card in another currency is not in the pie or the bars and is named as not included (§6.5)", async ({ browser, request }) => {
  await putIncome(request, 5000);
  const visa = await addCard(request, "Visa");
  const amex = await addCard(request, "Amex", "USD");
  await putAmount(request, visa, CUR(), 200);
  await putAmount(request, amex, CUR(), 400);
  await addSub(request, "Netflix", 100);
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await expect(pieItems(page)).toHaveText([
    "Subscriptions: SGD 100.00 (2%)",
    "Visa: SGD 200.00 (4%)",
    "Cash: Not recorded",
    "Left over: SGD 4,700.00 (94%)",
  ]);
  await expect(sectors(page)).toHaveCount(3);
  await expect(pieGroup(page)).toContainText("Amex is not included because it is not in SGD");
  expect(await pieGroup(page).innerText()).not.toMatch(/USD|400/);

  await yearSel(page).selectOption({ label: YEAR() });
  await expect(yearGroup(page)).toContainText("Amex is not included because it is not in SGD");
  const text = await yearGroup(page).innerText();
  expect(text).not.toMatch(/USD|400\.00/);
  await expect(yearSources(page).getByRole("listitem").filter({ hasText: "Amex" })).toHaveCount(0);
  await expect(chartOf(page)).toBeVisible();
  await context.close();
});

// =====================================================================================================
// §6.6: over income and income not set
// =====================================================================================================

test("E2E-ACC-06: with a month's spending above the income the pie has no Left over slice and says by how much; with no income the charts show the spending and say income is not set (§6.6)", async ({ browser, request }) => {
  await addSub(request, "Netflix", 400);
  const visa = await addCard(request, "Visa");
  await putAmount(request, visa, CUR(), 900);
  await putAmount(request, "cash", CUR(), 100);
  const one = await newOwnerContext(browser, 1280);
  await openDesk(one.page);
  // No income yet.
  await expect(pieItems(one.page)).toHaveText(["Subscriptions: SGD 400.00 (29%)", "Visa: SGD 900.00 (64%)", "Cash: SGD 100.00 (7%)"]);
  await expect(pieGroup(one.page)).toContainText("Income is not set");
  expect(await pieGroup(one.page).innerText()).not.toContain("Left over");
  await yearSel(one.page).selectOption({ label: YEAR() });
  await expect(yearGroup(one.page)).toContainText("Income is not set");
  await expect(refLines(one.page)).toHaveCount(0);
  await expect(chartOf(one.page)).toBeVisible();
  await one.context.close();

  // Income below the spending.
  await putIncome(request, 1000);
  const two = await newOwnerContext(browser, 1280);
  await openDesk(two.page);
  await expect(pieItems(two.page)).toHaveText(["Subscriptions: SGD 400.00 (29%)", "Visa: SGD 900.00 (64%)", "Cash: SGD 100.00 (7%)"]);
  await expect(pieGroup(two.page)).toContainText("Spending is SGD 400.00 over your income");
  expect(await pieGroup(two.page).innerText()).not.toContain("Left over");
  await expect(sectors(two.page)).toHaveCount(3);
  await two.context.close();
});

// =====================================================================================================
// §6.7: the year's bars
// =====================================================================================================

test("E2E-ACC-07: for a chosen year the section shows a bar for each month from January to December, stacked by subscriptions, card and cash, with the income as a line, and a month with nothing recorded shows only its subscriptions (§6.7)", async ({ browser, request }) => {
  const y = YEAR();
  await putIncome(request, 5000);
  await addSub(request, "Netflix", 100);
  const visa = await addCard(request, "Visa");
  await putAmount(request, visa, `${y}-03`, 1200);
  await putAmount(request, visa, `${y}-07`, 5500);
  await putAmount(request, "cash", `${y}-03`, 300);
  await putAmount(request, visa, `${Number(y) - 1}-05`, 999);
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await yearSel(page).selectOption({ label: y });
  await expect(yearSel(page)).toHaveValue(y);
  await showAllMonths(page);
  const items = yearAmounts(page).getByRole("listitem");
  await expect(items).toHaveCount(12);
  for (let i = 0; i < 12; i++) await expect(items.nth(i)).toContainText(MONTHS[i] + ":");
  await expect(items.nth(0)).toHaveText("January: Subscriptions SGD 100.00");
  await expect(items.nth(2)).toHaveText("March: Subscriptions SGD 100.00, Visa SGD 1,200.00, Cash SGD 300.00");
  await expect(items.nth(6)).toHaveText("July: Subscriptions SGD 100.00, Visa SGD 5,500.00");
  await expect(items.nth(11)).toHaveText("December: Subscriptions SGD 100.00");
  await expect(yearSources(page).getByRole("listitem")).toHaveText([
    "Subscriptions: SGD 1,200.00 for the year",
    "Visa: SGD 6,700.00 for the year",
    "Cash: SGD 300.00 for the year",
  ]);
  await expect(yearGroup(page)).toContainText("Income line: SGD 5,000.00");
  await expect(chartOf(page)).toBeVisible();
  await expect(refLines(page)).toHaveCount(1);
  await expect(page.locator(".recharts-bar-rectangle").first()).toBeVisible();
  // July's stack reaches higher than the income line is wide of the empty months: the tallest bar rises above the line.
  const tops = await page.locator(".recharts-bar-rectangle").evaluateAll((els) => els.map((e) => e.getBoundingClientRect().top));
  const lineBox = await refLines(page).locator("line").first().boundingBox();
  expect(lineBox).not.toBeNull();
  expect(Math.min(...tops)).toBeLessThan(lineBox!.y);

  // Another year with nothing recorded shows only the subscriptions.
  await yearSel(page).selectOption({ label: String(Number(y) - 2) });
  await expect(items).toHaveText(MONTHS.map((m) => `${m}: Subscriptions SGD 100.00`));
  await expect(yearSources(page).getByRole("listitem")).toHaveText([
    "Subscriptions: SGD 1,200.00 for the year",
    "Visa: Not recorded",
    "Cash: Not recorded",
  ]);
  await expect(chartOf(page)).toBeVisible();
  await context.close();
});

// =====================================================================================================
// §6.8 and §5.1: refused for anyone but the owner, before any database call
// =====================================================================================================

test("E2E-ACC-08: a signed-out or non-owner request to the cards or the monthly amounts is refused before any database call and reveals nothing, while the owner is served (§6.8, §5.1)", async ({ request }) => {
  const owner = await ownerCookie();
  const other = await otherCookie();
  const visa = await addCard(request, "Visa Secret-Zq");
  await putAmount(request, visa, CUR(), 4321.98);
  const storedBefore = JSON.stringify([dbCards(), dbAmounts()]);
  const calls: Array<[string, string, unknown?, string?]> = [
    ["GET", CARDS],
    ["POST", CARDS, { name: "Evil", currency: "SGD" }],
    ["PUT", `${CARDS}?id=${visa}`, { name: "Evil" }],
    ["DELETE", `${CARDS}?id=${visa}`],
    ["POST", CARDS, undefined, "not json"],
    ["GET", `${SPENDING}?year=${YEAR()}`],
    ["PUT", SPENDING, { source: "cash", month: CUR(), amount: 5 }],
    ["PUT", SPENDING, { source: visa, month: CUR(), amount: -5 }],
    ["PUT", SPENDING, undefined, "not json"],
  ];
  for (const unreachable of [true, false]) {
    if (unreachable) {
      dbSetFlag("unreachable");
      dbSetFlag("spendingUnreachable");
    } else {
      dbUnsetFlag("unreachable");
      dbUnsetFlag("spendingUnreachable");
    }
    for (const [method, url, data, raw] of calls) {
      const none = await send(request, null, method, url, data, raw);
      expect([unreachable, method, url, none.status, none.json]).toEqual([unreachable, method, url, 401, { error: "not-signed-in" }]);
      const bad = await send(request, other, method, url, data, raw);
      expect([unreachable, method, url, bad.status, bad.json]).toEqual([unreachable, method, url, 403, { error: "not-allowed" }]);
      for (const r of [none, bad]) {
        expect(r.text).not.toContain("Secret-Zq");
        expect(r.text).not.toContain("4321");
      }
    }
  }
  // Nothing was written by the refused requests, and the owner is served.
  expect(JSON.stringify([dbCards(), dbAmounts()])).toBe(storedBefore);
  expect(dbCards().map((c) => c.name)).toEqual(["Visa Secret-Zq"]);
  const list = await send(request, owner, "GET", CARDS);
  expect(list.status).toBe(200);
  expect(list.text).toContain("Visa Secret-Zq");
  expect((await getAmounts(request, YEAR())).length).toBe(1);
});

// =====================================================================================================
// §6.9 and §5.9: 375 px, both themes
// =====================================================================================================

test("E2E-ACC-09: at 375 px wide, in the light and the dark theme, the section with the cards, the monthly entry, the pie and the bars (over-income too) shows with no sideways scrolling (§6.9, §5.9)", async ({ browser, request }) => {
  const longName = "Visa Everyday Rewards Platinum Card Of The Year";
  const overflow = async (page: Page, label: string): Promise<void> => {
    const r = await page.evaluate(() => {
      const d = document.documentElement;
      const sec = document.querySelector('section[aria-label="Subscriptions section"]');
      return { dw: d.scrollWidth, dc: d.clientWidth, sw: sec ? sec.scrollWidth : -1, sc: sec ? sec.clientWidth : 0 };
    });
    expect(r.sw, label + ": section exists").toBeGreaterThanOrEqual(0);
    expect(r.dw, label + ": page").toBeLessThanOrEqual(r.dc);
    expect(r.sw, label + ": section").toBeLessThanOrEqual(r.sc);
    for (const target of [cardsArea(page), spendArea(page), pieGroup(page), pieOf(page), yearGroup(page), chartOf(page), ...(await pieItems(page).all()), ...(await cardItems(page).all())]) {
      if ((await target.count()) === 0) continue;
      await target.scrollIntoViewIfNeeded();
      const b = await target.boundingBox();
      if (b === null) continue;
      expect(b.x, label + ": left edge").toBeGreaterThanOrEqual(-0.5);
      expect(b.x + b.width, label + ": right edge").toBeLessThanOrEqual(375.5);
    }
  };
  await addSub(request, "N".repeat(100), 1000000, "SGD");
  const visa = await addCard(request, longName);
  const other = await addCard(request, "A".repeat(60));
  await putAmount(request, visa, CUR(), 999999999.99);
  await putAmount(request, other, CUR(), 1);
  await putAmount(request, "cash", CUR(), 50);
  await putIncome(request, 1200000);
  const { context, page } = await newOwnerContext(browser, 375, 812);
  await openPhone(page);
  await yearSel(page).selectOption({ label: YEAR() });
  for (const theme of ["light", "dark"] as const) {
    await toTheme(page, theme);
    await btn(cardsArea(page), "Add card").click();
    await expect(pieOf(page)).toBeVisible();
    await expect(chartOf(page)).toBeVisible();
    await overflow(page, theme + " over income, new card form open");
    await btn(page.getByRole("dialog", { name: "Add card", exact: true }), "Cancel").click();
  }
  // With income that leaves something over, and with a bad amount typed, the layout still fits.
  await putAmount(request, visa, CUR(), 10);
  await page.reload();
  await btn(mainBar(page), "Menu").click();
  await btn(sheetOf(page), "Subscriptions").click();
  await expect(pieItems(page).filter({ hasText: "Left over" })).toHaveCount(1);
  await yearSel(page).selectOption({ label: YEAR() });
  for (const theme of ["light", "dark"] as const) {
    await toTheme(page, theme);
    await overflow(page, theme + " left over");
    await fillSave(page, "Cash", "abc");
    await expect(amountWindow(page, "Cash").getByRole("alert")).toBeVisible();
    await overflow(page, theme + " amount error");
    await btn(amountWindow(page, "Cash"), "Cancel").click();
    await btn(page, "Leave without saving").click();
  }
  await context.close();
});

// =====================================================================================================
// §5.2: nothing public, in Publish, search, Ask, counts, Overview or outside
// =====================================================================================================

test("E2E-ACC-10: no public page, feed or sitemap shows a card, an amount or a chart, also after Publish, and Publish status and the Not live list never list them (§5.2)", async ({ request }) => {
  const owner = await ownerCookie();
  const before = await send(request, owner, "GET", PUBLISH_STATUS);
  expect(before.status).toBe(200);
  const visa = await addCard(request, "Secret-Card-Zq");
  await putAmount(request, visa, CUR(), 7654.32);
  await putAmount(request, "cash", CUR(), 8765.43);
  await addSub(request, "Plain-Plan", 7.77);
  await putIncome(request, 9876.54);
  const secrets = ["Secret-Card-Zq", "7654", "7,654", "8765", "8,765", "9876", "9,876", "Monthly spending", "Monthly budget", "Yearly spending", "Spending cards", "Left over"];
  const checkPublic = async (label: string): Promise<void> => {
    for (const url of PUBLIC_URLS) {
      const r = await send(request, null, "GET", url);
      expect([label, url, r.status]).toEqual([label, url, 200]);
      for (const secret of secrets) expect([label, url, secret, r.text.includes(secret)]).toEqual([label, url, secret, false]);
    }
  };
  await checkPublic("before publish");
  const after = await send(request, owner, "GET", PUBLISH_STATUS);
  expect((after.json as { changes: unknown[] }).changes).toEqual([]);
  expect((await send(request, owner, "POST", PUBLISH)).status).toBe(200);
  await checkPublic("after publish");
  const finalStatus = await send(request, owner, "GET", PUBLISH_STATUS);
  for (const secret of ["Secret-Card-Zq", "7654", "8765"]) expect(finalStatus.text).not.toContain(secret);
  expect((finalStatus.json as { changes: unknown[] }).changes).toEqual([]);
  for (const key of Object.keys(readDbFile())) expect(key).not.toMatch(/version|history/);
});

test("E2E-ACC-11: no public page loads the card, amount or chart code, and none of it appears in the Overview, the menu counts, global search, Ask or any outside request (§5.2)", async ({ browser, request }) => {
  const owner = await ownerCookie();
  const visa = await addCard(request, "Secret-Card-Zq");
  await putAmount(request, visa, CUR(), 7654.32);
  await putAmount(request, "cash", CUR(), 8765.43);
  await putIncome(request, 9876.54);
  for (const url of ["/", "/blog/"]) {
    const html = (await send(request, null, "GET", url)).text;
    const scripts = [...html.matchAll(/<script\b[^>]*\ssrc="([^"]+\.js[^"]*)"/g)].map((m) => m[1].replace(/&amp;/g, "&"));
    for (const src of scripts) {
      const body = await (await request.get(src)).text();
      for (const needle of ["/api/admin/subscriptions", "recharts-sector", "recharts-bar-rectangle", "Pie chart of the monthly budget", "Bar chart of the year"]) {
        expect([url, src, needle, body.includes(needle)]).toEqual([url, src, needle, false]);
      }
    }
  }
  const overview = await newOwnerContext(browser, 1280);
  await overview.page.goto(PANEL);
  await expect(overview.page.getByRole("heading", { name: "Overview" }).first()).toBeVisible();
  const text = await overview.page.locator("body").innerText();
  for (const word of ["Secret-Card-Zq", "7,654", "8,765", "9,876", "Left over", "Monthly spending"]) expect(text).not.toContain(word);
  expect(await adminMenu(overview.page).innerText()).not.toMatch(/Subscriptions\s*\d/);
  // Global search finds no card.
  const box = overview.page.getByRole("combobox", { name: "Search entries", exact: true });
  await expect(box).toBeVisible();
  for (const term of ["Secret-Card-Zq", "7654"]) {
    await box.fill(term);
    await expect(overview.page.getByText(`No entries match "${term}"`)).toBeVisible();
  }
  await overview.context.close();

  // Using every part of the section sends nothing to a search or answer service.
  const used = await newOwnerContext(browser, 1280);
  await openDesk(used.page);
  await btn(cardsArea(used.page), "Add card").click();
  await newForm(used.page).getByLabel("Card name", { exact: true }).fill("Another Card");
  await btn(used.page.getByRole("dialog", { name: "Add card", exact: true }), "Save card").click();
  await expect(cardItems(used.page)).toHaveCount(3);
  await fillSave(used.page, "Cash", "12");
  await expect(rowOf(used.page, "Cash")).toContainText("SGD 12.00");
  await yearSel(used.page).selectOption({ label: YEAR() });
  await expect(chartOf(used.page)).toBeVisible();
  await used.context.close();
  expect(embedLines()).toEqual([]);
  expect(answerLines()).toEqual([]);

  // Ask reads no card or amount, and the assistant sends the typed instruction only and manages no card.
  const ask = await send(request, owner, "POST", "/api/admin/study-notes/ask/", { question: "What did my card cost me last month?" });
  expect([200, 400, 409, 503]).toContain(ask.status);
  setAssistantReply({ kind: "message", text: "Nothing to change." });
  const reply = await send(request, owner, "POST", ASSISTANT, { instruction: "How much do I spend?" });
  expect(reply.status).toBe(200);
  const sent = JSON.stringify([...answerLines().map((l) => l.body), ...embedLines()]);
  for (const word of ["Secret-Card-Zq", "7654", "8765", "9876", "Another Card"]) expect(sent).not.toContain(word);
  const walk = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${dir}/${e.name}`) : [`${dir}/${e.name}`]));
  const files = walk("src").filter((f) => /\.(ts|tsx)$/.test(f));
  const outside = files.filter((f) => /(ask|Ask|searchIndex|globalSearch|GlobalSearch|study|assistant|Assistant|answer|embedding|publish|Publish)/.test(f));
  expect(outside.length).toBeGreaterThan(0);
  for (const file of outside) {
    // The assistant's own files read and save cards and amounts through the existing routes since the assistant
    // manages spending cards, amounts and repayments (slices 120-123); the check above holds that nothing reaches
    // an outside service. Every other file in the list still never names the spending store.
    if (/src\/lib\/(admin\/assistant(Answers|Family|MoneyApprove|Money|CardApprove|SectionSpendingCards|ListSections|OffsetApprove)|server\/assistant(Board|Store))\.ts$/.test(file)) continue;
    expect([file, /spending_?(cards|amounts)|spendingStore|spendingSql|spendingClient|useSpending/i.test(fs.readFileSync(file, "utf8"))]).toEqual([file, false]);
  }
});

// =====================================================================================================
// §5.3: no currencies added together, nothing converted
// =====================================================================================================

test("E2E-ACC-12: no total, slice, bar or Left over figure adds amounts of different currencies, and nothing is converted (§5.3)", async ({ browser, request }) => {
  await putIncome(request, 5000);
  await addSub(request, "Hosting", 100);
  await addSub(request, "Zoom", 50, "USD");
  const visa = await addCard(request, "Visa");
  const amex = await addCard(request, "Amex", "USD");
  const euro = await addCard(request, "Euro Card", "EUR");
  const yen = await addCard(request, "Yen Card", "JPY");
  for (const month of [CUR(), ALT()]) {
    await putAmount(request, visa, month, 1200);
    await putAmount(request, amex, month, 400);
    await putAmount(request, euro, month, 700);
    await putAmount(request, yen, month, 90000);
    await putAmount(request, "cash", month, 300);
  }
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await expect(pieItems(page)).toHaveText([
    "Subscriptions: SGD 100.00 (2%)",
    "Visa: SGD 1,200.00 (24%)",
    "Cash: SGD 300.00 (6%)",
    "Left over: SGD 3,400.00 (68%)",
  ]);
  for (const name of ["Amex", "Euro Card", "Yen Card", "Zoom"]) await expect(pieGroup(page)).toContainText(`${name} is not included because it is not in SGD`);
  await yearSel(page).selectOption({ label: YEAR() });
  for (const name of ["Amex", "Euro Card", "Yen Card", "Zoom"]) await expect(yearGroup(page)).toContainText(`${name} is not included because it is not in SGD`);
  await showAllMonths(page);
  await expect(yearAmounts(page).getByRole("listitem").nth(ALT_INDEX())).toHaveText(`${MONTHS[ALT_INDEX()]}: Subscriptions SGD 100.00, Visa SGD 1,200.00, Cash SGD 300.00`);
  await expect(yearSources(page).getByRole("listitem")).toHaveText([
    "Subscriptions: SGD 1,200.00 for the year",
    "Visa: SGD 2,400.00 for the year",
    "Cash: SGD 600.00 for the year",
  ]);
  // None of the wrong sums (every currency added, or converted at any rate) is anywhere in the two charts.
  const text = flat((await pieGroup(page).innerText()) + " " + (await yearGroup(page).innerText()));
  for (const bad of ["USD", "EUR", "JPY", "2,750", "4,250", "1,600.00 (", "1,900", "2,300", "90,000", "1,150"]) {
    expect([bad, text.includes(bad)]).toEqual([bad, false]);
  }
  // The entry area keeps each card in its own currency.
  await expect(rowOf(page, "Amex")).toContainText("USD 400.00");
  await expect(rowOf(page, "Euro Card")).toContainText("EUR 700.00");
  await expect(rowOf(page, "Yen Card")).toContainText("JPY 90,000.00");
  await expect(rowOf(page, "Cash")).toContainText("SGD 300.00");
  await context.close();
});

// =====================================================================================================
// §5.4: the server refuses what breaks the limits
// =====================================================================================================

test("E2E-ACC-13: the server refuses a negative, non-numeric, over-precise or too large amount, an empty or too long card name, and a currency outside the seven, and stores nothing of them (§5.4)", async ({ request }) => {
  const owner = await ownerCookie();
  const visa = await addCard(request, "Visa Everyday");
  await putAmount(request, visa, CUR(), 100);
  const storedBefore = JSON.stringify([dbCards(), dbAmounts()]);

  const amounts: Array<[unknown, string]> = [
    [-5, "amount-negative"],
    [-0.01, "amount-negative"],
    ["abc", "amount-not-number"],
    ["", "amount-not-number"],
    [true, "amount-not-number"],
    [12.345, "amount-decimals"],
    [0.001, "amount-decimals"],
    [1000000000.01, "amount-too-large"],
    [2000000000, "amount-too-large"],
    [null, "amount-required"],
  ];
  for (const [amount, expected] of amounts) {
    for (const source of [visa, "cash"]) {
      const r = await send(request, owner, "PUT", SPENDING, { source, month: CUR(), amount });
      expect([String(amount), source === "cash", r.status, code(r)]).toEqual([String(amount), source === "cash", 400, expected]);
    }
  }
  const noAmount = await send(request, owner, "PUT", SPENDING, { source: visa, month: CUR() });
  expect([noAmount.status, code(noAmount)]).toEqual([400, "invalid"]);

  const names: Array<[unknown, string]> = [
    ["", "name-required"],
    ["   ", "name-required"],
    ["A".repeat(61), "name-too-long"],
  ];
  for (const [name, expected] of names) {
    const r = await send(request, owner, "POST", CARDS, { name, currency: "SGD" });
    expect([String(name).length, r.status, code(r)]).toEqual([String(name).length, 400, expected]);
    const c = await send(request, owner, "PUT", `${CARDS}?id=${visa}`, { name });
    expect([String(name).length, c.status, code(c)]).toEqual([String(name).length, 400, expected]);
  }
  for (const currency of ["CHF", "sgd", "", "SG", null]) {
    const r = await send(request, owner, "POST", CARDS, { name: "Travel", currency });
    expect([String(currency), r.status]).toEqual([String(currency), 400]);
    if (typeof currency === "string") expect([currency, code(r)]).toEqual([currency, "currency-invalid"]);
  }
  expect(JSON.stringify([dbCards(), dbAmounts()])).toBe(storedBefore);
  expect(dbCards().map((c) => c.name)).toEqual(["Visa Everyday"]);
  expect(dbAmounts()).toEqual([{ source: visa, month: CUR(), cents: 10000 }]);

  // The limits themselves are accepted: 0, the largest amount, two decimals, a 60 character name, each of the seven currencies.
  await putAmount(request, visa, CUR(), 0);
  await putAmount(request, visa, CUR(), 1000000000);
  await putAmount(request, visa, CUR(), 0.01);
  for (const currency of ["SGD", "USD", "EUR", "GBP", "MYR", "AUD", "JPY"]) {
    const r = await send(request, owner, "POST", CARDS, { name: currency === "SGD" ? "A".repeat(60) : `Card ${currency}`, currency });
    expect([currency, r.status]).toEqual([currency, 200]);
  }
});

test("E2E-ACC-14: typing a bad amount into the section shows why, saves nothing, and keeps the recorded amount (§5.4)", async ({ browser, request }) => {
  const visa = await addCard(request, "Visa Everyday");
  await putAmount(request, visa, CUR(), 1250.4);
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  for (const bad of ["-5", "abc", "12.345", "1,000,000,001"]) {
    await fillSave(page, "Visa Everyday", bad);
    await expect(amountWindow(page, "Visa Everyday").getByRole("alert")).toHaveText("The amount is not valid. Use a number from 0 to 1,000,000,000 with at most two decimals.");
    await expect(rowOf(page, "Visa Everyday")).toContainText("SGD 1,250.40");
    expect(dbAmounts()).toEqual([{ source: visa, month: CUR(), cents: 125040 }]);
  }
  await btn(amountWindow(page, "Visa Everyday"), "Cancel").click();
  await btn(page, "Leave without saving").click();
  await btn(cardsArea(page), "Add card").click();
  await newForm(page).getByLabel("Card name", { exact: true }).fill("A".repeat(61));
  await btn(page.getByRole("dialog", { name: "Add card", exact: true }), "Save card").click();
  await expect(page.getByRole("dialog", { name: "Add card", exact: true }).getByRole("alert")).toBeVisible();
  await expect(cardItems(page)).toHaveCount(2);
  expect(dbCards().map((c) => c.name)).toEqual(["Visa Everyday"]);
  await context.close();
});

// =====================================================================================================
// §5.6: Cash cannot be deleted
// =====================================================================================================

test("E2E-ACC-15: Cash is always listed with no Rename or Delete, and no request can delete, rename or add a card called Cash (§5.6)", async ({ browser, request }) => {
  const owner = await ownerCookie();
  const visa = await addCard(request, "Visa Everyday");
  await putAmount(request, "cash", CUR(), 50);
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await expect(cardItems(page).first()).toHaveText("Cash");
  await expect(cardItems(page).first().getByRole("button")).toHaveCount(0);
  await expect(btn(page, "Delete card Cash")).toHaveCount(0);
  await expect(btn(page, "Rename card Cash")).toHaveCount(0);
  for (const [method, url, data] of [
    ["DELETE", `${CARDS}?id=cash`, undefined],
    ["DELETE", `${CARDS}?id=CASH`, undefined],
    ["PUT", `${CARDS}?id=cash`, { name: "Other" }],
    ["PUT", `${CARDS}?id=${visa}`, { name: "Cash" }],
    ["POST", CARDS, { name: " cash ", currency: "SGD" }],
  ] as Array<[string, string, unknown]>) {
    const r = await send(request, owner, method, url, data);
    expect([method, url, r.status]).toEqual([method, url, 400]);
  }
  expect(dbCards().map((c) => c.name)).toEqual(["Visa Everyday"]);
  // Deleting a card never takes Cash's amounts with it.
  await btn(cardsArea(page), "Delete card Visa Everyday").click();
  await btn(confirmOf(page), "Confirm delete card").click();
  await expect(cardItems(page)).toHaveCount(1);
  await reopen(page);
  await expect(cardItems(page).first()).toHaveText("Cash");
  await expect(rowOf(page, "Cash")).toContainText("SGD 50.00");
  expect(dbAmounts()).toEqual([{ source: "cash", month: CUR(), cents: 50 * 100 }]);
  await context.close();
});

// =====================================================================================================
// §5.7: the existing features behave as before
// =====================================================================================================

test("E2E-ACC-16: the subscriptions, tags, tag filter, income, monthly totals and tag pie show and behave exactly as before while cards and amounts are recorded (§5.7)", async ({ browser, request }) => {
  const work = await addTag(request, "Work");
  const fun = await addTag(request, "Fun");
  await tagSub(request, await addSub(request, "Slack", 7), work);
  await tagSub(request, await addSub(request, "Netflix", 15), fun);
  await addSub(request, "Gym", 40);
  await addSub(request, "Zoom", 12, "USD");
  await putIncome(request, 1000);

  const snapshot = async (page: Page): Promise<Record<string, string>> => ({
    totals: flat(await totalsList(page).innerText()),
    income: flat(await incomeBox(page).innerText()),
    tagPie: flat(await tagPanel(page).innerText()),
    subs: flat(await subsList(page).innerText()),
  });
  const before = await newOwnerContext(browser, 1280);
  await openDesk(before.page);
  await expect(tagPanel(before.page)).not.toContainText("Loading chart");
  const plain = await snapshot(before.page);
  expect(plain.tagPie).toContain("Left over");
  const apiBefore = [SUBS, TAGS, INCOME].map(async (u) => (await send(request, await ownerCookie(), "GET", u)).text);
  const apiPlain = await Promise.all(apiBefore);
  await before.context.close();

  const visa = await addCard(request, "Visa");
  await putAmount(request, visa, CUR(), 500);
  await putAmount(request, "cash", CUR(), 200);
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await expect(tagPanel(page)).not.toContainText("Loading chart");
  await expect(pieOf(page)).toBeVisible();
  expect(await snapshot(page)).toEqual(plain);
  expect(await Promise.all([SUBS, TAGS, INCOME].map(async (u) => (await send(request, await ownerCookie(), "GET", u)).text))).toEqual(apiPlain);
  // The tag pie still counts the subscriptions only: the card and cash spending never reduce its Left over slice.
  await expect(tagSlices(page).last()).toContainText("Left over");

  // The filter still only hides rows, and clearing shows them all.
  await expect(subsList(page).getByRole("listitem")).toHaveCount(4);
  await btn(filterOf(page), "Work").click();
  await expect(subsList(page).getByRole("listitem")).toHaveCount(1);
  await expect(cardsArea(page)).toBeVisible();
  await btn(page, "Clear filter").click();
  await expect(subsList(page).getByRole("listitem")).toHaveCount(4);
  expect(await snapshot(page)).toEqual(plain);

  // Changing the income still changes the tag pie and the new pie, and saves as before.
  await page.getByRole("group", { name: "Subscriptions toolbar", exact: true }).getByRole("button", { name: /^(Set|Change) income$/ }).click();
  await page.getByRole("dialog", { name: "Monthly income", exact: true }).getByLabel("Income amount", { exact: true }).fill("2000");
  await btn(page.getByRole("dialog", { name: "Monthly income", exact: true }), "Save income").click();
  await expect(incomeBox(page)).toContainText("SGD 2,000.00");
  expect(JSON.stringify((await send(request, await ownerCookie(), "GET", INCOME)).json)).toContain("2000");
  await expect(pieItems(page).last()).toContainText("Left over: SGD 1,238.00");
  await context.close();
});

// =====================================================================================================
// §5.8: nothing new but the tables and the chart files
// =====================================================================================================

test("E2E-ACC-17: the goal adds no dependency, setting, outside service or scheduler, and Recharts is imported only by the chart files (§5.8)", () => {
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
  const added = src.filter((f) => /(SpendingCards|MonthlySpending|MonthlyBudget|YearlySpending|useSpending|\/spending[A-Z]\w*\.ts|\/spending\.ts|subscriptions\/(cards|spending)\/)/.test(f));
  expect(added.length).toBeGreaterThanOrEqual(10);
  for (const file of added) {
    expect([file, /process\.env/.test(read(file))]).toEqual([file, false]);
    expect([file, /https?:\/\//.test(read(file))]).toEqual([file, false]);
  }
  // Recharts is imported by the burndown, the tag pie and the two new charts only, and loaded lazily; no public file loads them.
  const importers = src.filter((f) => /from\s+["']recharts["']/.test(read(f))).sort();
  expect(importers).toEqual([
    "src/app/components/admin/BurndownChart.tsx",
    "src/app/components/admin/MonthlyBudgetPie.tsx",
    "src/app/components/admin/SubscriptionPie.tsx",
    "src/app/components/admin/YearlySpendingBars.tsx",
  ]);
  for (const file of src.filter((f) => /^src\/app\/(page|layout|blog|rss|sitemap)/.test(f))) {
    expect([file, /Spending|MonthlyBudget|recharts/.test(read(file))]).toEqual([file, false]);
  }
  // The new tables come from migrations (owner-only: row level security on, no insert, no delete of content).
  for (const [file, table] of [
    ["supabase/migrations/20261215010000_spending_cards.sql", "spending_cards"],
    ["supabase/migrations/20261215020000_spending_amounts.sql", "spending_amounts"],
  ]) {
    const sql = read(file).toLowerCase();
    expect(sql).toContain(`create table if not exists ${table}`);
    expect(sql).toContain(`alter table ${table} enable row level security`);
    for (const word of ["insert into", "delete from", "drop ", "truncate"]) expect([file, sql.includes(word)]).toEqual([file, false]);
  }
});

// =====================================================================================================
// §5.9: tokens only
// =====================================================================================================

test("E2E-ACC-18: the new card, amount and chart code uses only the tokens in globals.css: no raw colour value and no dark variant (§5.9)", () => {
  const read = (file: string): string => fs.readFileSync(file, "utf8");
  const files = [
    "src/app/components/admin/subscriptions.module.css",
    "src/app/components/admin/SubscriptionsSection.tsx",
    "src/app/components/admin/SpendingCards.tsx",
    "src/app/components/admin/MonthlySpending.tsx",
    "src/app/components/admin/MonthlyBudget.tsx",
    "src/app/components/admin/MonthlyBudgetPie.tsx",
    "src/app/components/admin/YearlySpending.tsx",
    "src/app/components/admin/YearlySpendingBars.tsx",
    "src/app/components/admin/useSpending.ts",
    // Owner ruling 2026-12-15: the shared budget kit and the spending area, checked once they exist.
    "src/lib/admin/budgetSlices.ts",
    "src/app/components/admin/BudgetSwatchList.tsx",
    "src/app/components/admin/SpendingArea.tsx",
  ].filter((file) => fs.existsSync(file));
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
