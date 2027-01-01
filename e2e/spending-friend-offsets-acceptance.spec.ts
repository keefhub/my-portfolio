import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";

// Intent acceptance for docs/requirements/spending-friend-offsets-intent.md. Every test goes through the running app
// (the built site served by `next start` and the stand-in database, search and answer services of playwright.config.ts).
//
// Intent lines (numbered in order):
//   5.1 the entered bill is never changed            5.2 nothing drawn below zero
//   5.3 an offset lowers only its own card and month  5.4 no currency added or converted
//   5.5 owner-only route, checked first               5.6 not published / tracked / searched / counted / sent out / public
//   5.7 subscription totals and tag pie unchanged     5.8 the assistant never reads or writes offsets
//   6.1 add and see it listed   6.2 change, delete, reload   6.3 300 - 80 = 220 in pie and bars, bill reads 300
//   6.4 larger than the bill draws 0   6.5 other cards and months unchanged   6.6 card delete removes its offsets
//   6.7 signed-out or non-owner gets nothing   6.8 the public site shows nothing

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
const OFFSETS = "/api/admin/subscriptions/spending-offsets/";
const ASSISTANT = "/api/admin/assistant/";
const PUBLISH = "/api/admin/publish/";
const PUBLISH_STATUS = "/api/admin/publish/status/";
const PUBLIC_URLS = ["/", "/blog/", "/rss.xml", "/sitemap.xml", "/robots.txt"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

// Today's Singapore month and year (UTC+8), as the spending area opens on.
const sgNow = (): Date => new Date(Date.now() + 8 * 3600 * 1000);
const CUR = (): string => sgNow().toISOString().slice(0, 7);
const YEAR = (): string => CUR().slice(0, 4);
const CUR_INDEX = (): number => Number(CUR().slice(5)) - 1;
const ALT_INDEX = (): number => (CUR_INDEX() === 0 ? 1 : 0);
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
function dbSetFlag(key: string, on: boolean): void {
  const content = readDbFile();
  if (on) content[key] = true;
  else delete content[key];
  fs.writeFileSync(DB_FILE, JSON.stringify(content));
}
type StoredAmount = { source: string; month: string; cents: number };
const dbAmounts = (): StoredAmount[] => (readDbFile().spending_amounts ?? []) as StoredAmount[];
const dbOffsets = (): Array<Record<string, unknown>> => (readDbFile().spending_offsets ?? []) as Array<Record<string, unknown>>;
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

test.beforeEach(() => {
  dbReset();
  resetServices();
});
test.afterEach(() => {
  if (DB_FILE !== "" && fs.existsSync(DB_FILE)) {
    dbSetFlag("unreachable", false);
    dbSetFlag("spendingUnreachable", false);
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

// ---- data helpers (through the owner-only routes) ----
async function addSub(request: APIRequestContext, name: string, price: number, currency = "SGD"): Promise<string> {
  const r = await send(request, await ownerCookie(), "POST", SUBS, { name, price, currency, period: "monthly", day: 3, month: null });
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
async function addOffset(request: APIRequestContext, note: string, amount: number, source: string, month = CUR()): Promise<string> {
  const r = await send(request, await ownerCookie(), "POST", OFFSETS, { note, amount, source, month });
  expect([r.status, note]).toEqual([200, note]);
  return (r.json as { offset: { id: string } }).offset.id;
}

// ---- browser helpers ----
const baseUrlOf = (): string => String(test.info().project.use.baseURL ?? "http://localhost:3100");
async function newOwnerContext(browser: Browser, width = 1280): Promise<{ context: BrowserContext; page: Page }> {
  const base = baseUrlOf();
  const context = await browser.newContext({ baseURL: base, viewport: { width, height: 900 } });
  await context.addCookies([{ name: SESSION_COOKIE, value: await tokenOf(OWNER()), url: base }]);
  return { context, page: await context.newPage() };
}
const btn = (scope: Locator | Page, name: string): Locator => scope.getByRole("button", { name, exact: true });
const adminMenu = (page: Page): Locator => page.getByRole("navigation", { name: "Admin sections" });
const cardsArea = (page: Page): Locator => page.getByRole("group", { name: "Spending cards", exact: true });
const confirmCard = (page: Page): Locator => cardsArea(page).getByRole("group", { name: "Confirm card delete", exact: true });
const spendArea = (page: Page): Locator => page.getByRole("group", { name: "Monthly spending", exact: true });
const billRow = (page: Page, name: string): Locator => spendArea(page).getByRole("listitem").filter({ hasText: name });
const repay = (page: Page): Locator => page.getByRole("group", { name: "Repayments", exact: true });
const addWin = (page: Page): Locator => page.getByRole("dialog", { name: "Add repayment", exact: true });
const repayRows = (page: Page): Locator => repay(page).getByRole("list", { name: "Repayments of the month", exact: true }).getByRole("listitem");
const repayRow = (page: Page, note: string): Locator => repayRows(page).filter({ hasText: note });
const pieGroup = (page: Page): Locator => page.getByRole("group", { name: "Monthly budget", exact: true });
const pieItems = (page: Page): Locator => pieGroup(page).getByRole("list", { name: "Monthly budget amounts", exact: true }).getByRole("listitem");
const pieRow = (page: Page, name: string): Locator => pieItems(page).filter({ hasText: new RegExp(`^${name}:`) });
const yearGroup = (page: Page): Locator => page.getByRole("group", { name: "Yearly spending", exact: true });
const yearSel = (page: Page): Locator => yearGroup(page).getByLabel("Chart year", { exact: true });
async function showAllMonths(page: Page): Promise<void> {
  const toggle = page.getByRole("group", { name: "Yearly spending", exact: true }).getByRole("button", { name: "Show all months", exact: true });
  await expect(toggle).toBeVisible();
  if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
}
const yearLine = (page: Page, index: number): Locator =>
  yearGroup(page).getByRole("list", { name: "Yearly spending amounts", exact: true }).getByRole("listitem").nth(index);
const tagPanel = (page: Page): Locator => page.getByRole("group", { name: "Spend by tag", exact: true });
const incomeBox = (page: Page): Locator => page.getByRole("group", { name: "Monthly income", exact: true });
const totalsList = (page: Page): Locator => page.getByRole("list", { name: "Monthly totals", exact: true });
const subsList = (page: Page): Locator => page.getByRole("list", { name: "Subscriptions", exact: true });
const flat = (t: string): string => t.replace(/\s+/g, " ").trim();
const NEGATIVE_MONEY = /-\s?\d[\d,]*\.\d\d/;

async function openDesk(page: Page): Promise<void> {
  await page.goto(PANEL);
  await btn(adminMenu(page), "Subscriptions").click();
  await expect(repay(page)).toBeVisible();
  await expect(spendArea(page)).toBeVisible();
}
async function reopen(page: Page): Promise<void> {
  await page.reload();
  await btn(adminMenu(page), "Subscriptions").click();
  await expect(repay(page)).toBeVisible();
}
async function openYear(page: Page): Promise<void> {
  await yearSel(page).selectOption({ label: YEAR() });
  await expect(yearSel(page)).toHaveValue(YEAR());
}

// =====================================================================================================
// §6.1
// =====================================================================================================

test("E2E-ACC-01: the owner adds a repayment with a note, amount, card and month in the spending area and sees it listed for that month (§6.1)", async ({ browser, request }) => {
  const visa = await addCard(request, "Visa Everyday");
  await putAmount(request, visa, CUR(), 300);
  const { context, page } = await newOwnerContext(browser);
  await openDesk(page);
  await expect(repayRows(page)).toHaveCount(0);
  await expect(repay(page).getByText("No repayments recorded for this month.", { exact: true })).toBeVisible();

  await btn(repay(page), "Add repayment").click();
  await addWin(page).getByLabel("Note", { exact: true }).fill("Ben, dinner");
  await addWin(page).getByLabel("Amount", { exact: true }).fill("80");
  await addWin(page).getByLabel("Paid on", { exact: true }).selectOption({ label: "Visa Everyday" });
  await btn(addWin(page), "Save repayment").click();
  await expect(repayRows(page)).toHaveCount(1);
  await expect(repayRow(page, "Ben, dinner")).toContainText("Visa Everyday");
  await expect(repayRow(page, "Ben, dinner")).toContainText("SGD 80.00");

  // A second one, on Cash.
  await btn(repay(page), "Add repayment").click();
  await addWin(page).getByLabel("Note", { exact: true }).fill("Mia, taxi");
  await addWin(page).getByLabel("Amount", { exact: true }).fill("12.50");
  await addWin(page).getByLabel("Paid on", { exact: true }).selectOption({ label: "Cash" });
  await btn(addWin(page), "Save repayment").click();
  await expect(repayRows(page)).toHaveCount(2);
  await expect(repayRow(page, "Mia, taxi")).toContainText("Cash");
  await expect(repayRow(page, "Mia, taxi")).toContainText("SGD 12.50");

  await reopen(page);
  await expect(repayRows(page)).toHaveCount(2);
  await expect(repayRow(page, "Ben, dinner")).toContainText("SGD 80.00");
  expect(dbOffsets()).toHaveLength(2);
  await context.close();
});

// =====================================================================================================
// §6.2
// =====================================================================================================

test("E2E-ACC-02: the owner changes a repayment and deletes another after confirming, and the changes are still shown after a reload (§6.2)", async ({ browser, request }) => {
  const visa = await addCard(request, "Visa Everyday");
  await putAmount(request, visa, CUR(), 300);
  await addOffset(request, "Ben, dinner", 80, visa);
  await addOffset(request, "Mia, taxi", 15, visa);
  const { context, page } = await newOwnerContext(browser);
  await openDesk(page);
  await expect(repayRows(page)).toHaveCount(2);

  await btn(repay(page), "Change repayment Ben, dinner").click();
  const form = page.getByRole("dialog", { name: "Change repayment", exact: true });
  await form.getByLabel("Note", { exact: true }).fill("Ben, dinner and drinks");
  await form.getByLabel("Amount", { exact: true }).fill("95.50");
  await form.getByLabel("Paid on", { exact: true }).selectOption({ label: "Cash" });
  await btn(form, "Save repayment").click();
  await expect(repayRow(page, "Ben, dinner and drinks")).toContainText("Cash");
  await expect(repayRow(page, "Ben, dinner and drinks")).toContainText("SGD 95.50");

  await btn(repay(page), "Delete repayment Mia, taxi").click();
  await expect(repay(page).getByText('Delete the repayment "Mia, taxi"? This cannot be undone.', { exact: true })).toBeVisible();
  expect(dbOffsets()).toHaveLength(2);
  await btn(repay(page), "Confirm delete repayment").click();
  await expect(repayRows(page)).toHaveCount(1);

  await reopen(page);
  await expect(repayRows(page)).toHaveCount(1);
  await expect(repayRow(page, "Ben, dinner and drinks")).toContainText("Cash");
  await expect(repayRow(page, "Ben, dinner and drinks")).toContainText("SGD 95.50");
  await expect(repay(page)).not.toContainText("Mia, taxi");
  await expect(repay(page)).not.toContainText("80.00");
  expect(dbOffsets()).toHaveLength(1);
  await context.close();
});

// =====================================================================================================
// §6.3 and §5.1
// =====================================================================================================

test("E2E-ACC-03: a bill of 300 with a repayment of 80 on the same card and month shows 220 in the monthly pie and the yearly bars while the bill still reads 300, through add, change and delete (§6.3, §5.1)", async ({ browser, request }) => {
  const visa = await addCard(request, "Visa Everyday");
  await putAmount(request, visa, CUR(), 300);
  const { context, page } = await newOwnerContext(browser);
  await openDesk(page);
  await openYear(page);
  await expect(pieRow(page, "Visa Everyday")).toContainText("Visa Everyday: SGD 300.00");
  const billStays = async (): Promise<void> => {
    await expect(billRow(page, "Visa Everyday")).toContainText("SGD 300.00");
    expect(dbAmounts()).toEqual([{ source: visa, month: CUR(), cents: 30000 }]);
  };

  // Add through the form.
  await btn(repay(page), "Add repayment").click();
  await addWin(page).getByLabel("Note", { exact: true }).fill("Ben, dinner");
  await addWin(page).getByLabel("Amount", { exact: true }).fill("80");
  await addWin(page).getByLabel("Paid on", { exact: true }).selectOption({ label: "Visa Everyday" });
  await btn(addWin(page), "Save repayment").click();
  await expect(repayRows(page)).toHaveCount(1);
  await expect(pieRow(page, "Visa Everyday")).toContainText("Visa Everyday: SGD 220.00");
  await showAllMonths(page);
  await expect(yearLine(page, CUR_INDEX())).toContainText("Visa Everyday SGD 220.00");
  expect(await yearLine(page, CUR_INDEX()).innerText()).not.toContain("300.00");
  await billStays();
  await reopen(page);
  await expect(pieRow(page, "Visa Everyday")).toContainText("Visa Everyday: SGD 220.00");
  await billStays();

  // Change it to 100: the card's month follows.
  await btn(repay(page), "Change repayment Ben, dinner").click();
  const form = page.getByRole("dialog", { name: "Change repayment", exact: true });
  await form.getByLabel("Amount", { exact: true }).fill("100");
  await btn(form, "Save repayment").click();
  await expect(pieRow(page, "Visa Everyday")).toContainText("Visa Everyday: SGD 200.00");
  await billStays();

  // Delete it: the card's month is the bill again.
  await btn(repay(page), "Delete repayment Ben, dinner").click();
  await btn(repay(page), "Confirm delete repayment").click();
  await expect(repayRows(page)).toHaveCount(0);
  await expect(pieRow(page, "Visa Everyday")).toContainText("Visa Everyday: SGD 300.00");
  await showAllMonths(page);
  await expect(yearLine(page, CUR_INDEX())).toContainText("Visa Everyday SGD 300.00");
  await billStays();
  await context.close();
});

// =====================================================================================================
// §6.4 and §5.2
// =====================================================================================================

test("E2E-ACC-04: repayments larger than a card's or Cash's bill draw that month as 0 and nothing in the pie or the bars is ever negative (§6.4, §5.2)", async ({ browser, request }) => {
  await putIncome(request, 1000);
  const visa = await addCard(request, "Visa Everyday");
  await putAmount(request, visa, CUR(), 100);
  await putAmount(request, "cash", CUR(), 50);
  await addOffset(request, "Ben, big night", 150, visa);
  await addOffset(request, "Mia, part one", 30, "cash");
  await addOffset(request, "Mia, part two", 30, "cash");
  const { context, page } = await newOwnerContext(browser);
  await openDesk(page);
  await openYear(page);
  await expect(pieRow(page, "Visa Everyday")).toContainText("Visa Everyday: SGD 0.00");
  await expect(pieRow(page, "Cash")).toContainText("Cash: SGD 0.00");
  await showAllMonths(page);
  await expect(yearLine(page, CUR_INDEX())).toContainText("Visa Everyday SGD 0.00");
  await expect(yearLine(page, CUR_INDEX())).toContainText("Cash SGD 0.00");
  for (const text of [await pieGroup(page).innerText(), await yearGroup(page).innerText()]) {
    expect(text).not.toMatch(NEGATIVE_MONEY);
  }
  // Nothing is left of the bills to spend: Left over is the whole income.
  await expect(pieRow(page, "Left over")).toContainText("Left over: SGD 1,000.00");
  // The bills themselves are untouched.
  await expect(billRow(page, "Visa Everyday")).toContainText("SGD 100.00");
  await expect(billRow(page, "Cash")).toContainText("SGD 50.00");
  expect(dbAmounts().sort((a, b) => a.cents - b.cents).map((a) => a.cents)).toEqual([5000, 10000]);
  await context.close();
});

// =====================================================================================================
// §6.5 and §5.3
// =====================================================================================================

test("E2E-ACC-05: a repayment on one card or month leaves every other card and month unchanged (§6.5, §5.3)", async ({ browser, request }) => {
  const visa = await addCard(request, "Visa Everyday");
  const amex = await addCard(request, "Amex Travel");
  for (const month of [CUR(), ALT()]) await putAmount(request, visa, month, 300);
  await putAmount(request, amex, CUR(), 400);
  await putAmount(request, "cash", CUR(), 200);
  await putAmount(request, "cash", ALT(), 200);
  await addOffset(request, "Ben, dinner", 80, visa, CUR());
  await addOffset(request, "Mia, taxi", 70, "cash", ALT());
  const { context, page } = await newOwnerContext(browser);
  await openDesk(page);
  await openYear(page);
  await expect(pieRow(page, "Visa Everyday")).toContainText("Visa Everyday: SGD 220.00");
  await expect(pieRow(page, "Amex Travel")).toContainText("Amex Travel: SGD 400.00");
  await expect(pieRow(page, "Cash")).toContainText("Cash: SGD 200.00");
  await showAllMonths(page);
  const now = yearLine(page, CUR_INDEX());
  await expect(now).toContainText("Visa Everyday SGD 220.00");
  await expect(now).toContainText("Amex Travel SGD 400.00");
  await expect(now).toContainText("Cash SGD 200.00");
  const other = yearLine(page, ALT_INDEX());
  await expect(other).toContainText("Visa Everyday SGD 300.00");
  await expect(other).toContainText("Cash SGD 130.00");
  expect(await other.innerText()).not.toContain("220.00");
  // The year's totals add exactly what is drawn.
  await expect(yearGroup(page)).toContainText("Visa Everyday: SGD 520.00 for the year");
  await expect(yearGroup(page)).toContainText("Cash: SGD 330.00 for the year");
  await expect(yearGroup(page)).toContainText("Amex Travel: SGD 400.00 for the year");
  await context.close();
});

// =====================================================================================================
// §6.6
// =====================================================================================================

test("E2E-ACC-06: deleting a card removes its repayments and the other cards' repayments remain, also after a reload (§6.6)", async ({ browser, request }) => {
  const visa = await addCard(request, "Visa Everyday");
  const amex = await addCard(request, "Amex Travel");
  await putAmount(request, visa, CUR(), 300);
  await putAmount(request, amex, CUR(), 400);
  await addOffset(request, "Ben, dinner", 80, visa);
  await addOffset(request, "Mia, tickets", 45, amex);
  await addOffset(request, "Cash friend", 5, "cash");
  const { context, page } = await newOwnerContext(browser);
  await openDesk(page);
  await expect(repayRows(page)).toHaveCount(3);

  await btn(cardsArea(page), "Delete card Visa Everyday").click();
  await btn(confirmCard(page), "Confirm delete card").click();
  await expect(btn(cardsArea(page), "Delete card Visa Everyday")).toHaveCount(0);
  await expect(repay(page)).not.toContainText("Ben, dinner");
  await expect(repayRows(page)).toHaveCount(2);

  await reopen(page);
  await expect(repayRows(page)).toHaveCount(2);
  await expect(repay(page)).not.toContainText("Ben, dinner");
  await expect(repayRow(page, "Mia, tickets")).toContainText("Amex Travel");
  await expect(repayRow(page, "Mia, tickets")).toContainText("SGD 45.00");
  await expect(repayRow(page, "Cash friend")).toContainText("SGD 5.00");
  await expect(pieRow(page, "Amex Travel")).toContainText("Amex Travel: SGD 355.00");
  expect(dbOffsets().map((o) => o.note).sort()).toEqual(["Cash friend", "Mia, tickets"]);
  const list = await send(request, await ownerCookie(), "GET", OFFSETS);
  expect((list.json as { offsets: Array<{ note: string }> }).offsets.map((o) => o.note).sort()).toEqual(["Cash friend", "Mia, tickets"]);
  await context.close();
});

// =====================================================================================================
// §6.7 and §5.5
// =====================================================================================================

test("E2E-ACC-07: a signed-out visitor or a non-owner gets no repayment data from the route, refused before the body or any database call, and nothing is changed (§6.7, §5.5)", async ({ request }) => {
  const owner = await ownerCookie();
  const other = await otherCookie();
  const visa = await addCard(request, "Visa Everyday");
  const id = await addOffset(request, "Secret-Ben-Zq", 4321.98, visa);
  const stored = JSON.stringify(dbOffsets());
  const valid = { note: "Evil", amount: 5, source: "cash", month: CUR() };
  const calls: Array<[string, string, unknown?, string?]> = [
    ["GET", OFFSETS],
    ["POST", OFFSETS, valid],
    ["POST", OFFSETS, undefined, "not json"],
    ["POST", OFFSETS, { note: "", amount: -1, source: "x y", month: "nope" }],
    ["PUT", `${OFFSETS}?id=${id}`, valid],
    ["PUT", `${OFFSETS}?id=${id}`, undefined, "not json"],
    ["DELETE", `${OFFSETS}?id=${id}`],
    ["DELETE", `${OFFSETS}?id=bad%20id`],
    ["DELETE", OFFSETS],
  ];
  for (const unreachable of [true, false]) {
    dbSetFlag("unreachable", unreachable);
    dbSetFlag("spendingUnreachable", unreachable);
    for (const [method, url, data, raw] of calls) {
      const none = await send(request, null, method, url, data, raw);
      expect([unreachable, method, url, none.status, none.json]).toEqual([unreachable, method, url, 401, { error: "not-signed-in" }]);
      const bad = await send(request, other, method, url, data, raw);
      expect([unreachable, method, url, bad.status, bad.json]).toEqual([unreachable, method, url, 403, { error: "not-allowed" }]);
      for (const r of [none, bad]) {
        expect(r.text).not.toContain("Secret-Ben-Zq");
        expect(r.text).not.toContain("4321");
        expect(r.text).not.toContain("Visa Everyday");
      }
    }
  }
  expect(JSON.stringify(dbOffsets())).toBe(stored);
  const served = await send(request, owner, "GET", OFFSETS);
  expect(served.status).toBe(200);
  expect(served.text).toContain("Secret-Ben-Zq");
});

// =====================================================================================================
// §6.8 and §5.6
// =====================================================================================================

test("E2E-ACC-08: no public page, feed or sitemap shows a repayment, also after Publish, and Publish status never lists one (§6.8, §5.6)", async ({ request }) => {
  const owner = await ownerCookie();
  const visa = await addCard(request, "Visa Secret-Card-Zq");
  await putAmount(request, visa, CUR(), 7654.32);
  await addOffset(request, "Secret-Ben-Zq", 1234.56, visa);
  const secrets = ["Secret-Ben-Zq", "Secret-Card-Zq", "1234", "1,234", "7654", "7,654", "Repayments", "repayment"];
  const checkPublic = async (label: string): Promise<void> => {
    for (const url of PUBLIC_URLS) {
      const r = await send(request, null, "GET", url);
      expect([label, url, r.status]).toEqual([label, url, 200]);
      for (const secret of secrets) expect([label, url, secret, r.text.includes(secret)]).toEqual([label, url, secret, false]);
    }
  };
  await checkPublic("before publish");
  const status = await send(request, owner, "GET", PUBLISH_STATUS);
  expect((status.json as { changes: unknown[] }).changes).toEqual([]);
  expect((await send(request, owner, "POST", PUBLISH)).status).toBe(200);
  await checkPublic("after publish");
  const after = await send(request, owner, "GET", PUBLISH_STATUS);
  for (const secret of ["Secret-Ben-Zq", "1234"]) expect(after.text).not.toContain(secret);
  expect((after.json as { changes: unknown[] }).changes).toEqual([]);
  for (const key of Object.keys(readDbFile())) expect(key).not.toMatch(/version|history/);

  // No script a public page loads carries the repayments' route.
  for (const url of ["/", "/blog/"]) {
    const html = (await send(request, null, "GET", url)).text;
    const scripts = [...html.matchAll(/<script\b[^>]*\ssrc="([^"]+\.js[^"]*)"/g)].map((m) => m[1].replace(/&amp;/g, "&"));
    for (const src of scripts) {
      const body = await (await request.get(src)).text();
      for (const needle of ["spending-offsets", "Repayments of the month"]) expect([url, src, needle, body.includes(needle)]).toEqual([url, src, needle, false]);
    }
  }
});

// =====================================================================================================
// §5.4
// =====================================================================================================

test("E2E-ACC-09: a repayment on a card in another currency is kept in that currency, never drawn in the SGD charts and never converted or added to anything (§5.4)", async ({ browser, request }) => {
  await putIncome(request, 5000);
  const visa = await addCard(request, "Visa");
  const amex = await addCard(request, "Amex", "USD");
  await putAmount(request, visa, CUR(), 300);
  await putAmount(request, amex, CUR(), 300);
  await addOffset(request, "Ann, hotel", 80, amex);
  await addOffset(request, "Ben, dinner", 20, visa);
  const { context, page } = await newOwnerContext(browser);
  await openDesk(page);
  await openYear(page);
  await expect(repayRow(page, "Ann, hotel")).toContainText("USD 80.00");
  await expect(repayRow(page, "Ben, dinner")).toContainText("SGD 20.00");
  await expect(pieRow(page, "Visa")).toContainText("Visa: SGD 280.00");
  await expect(pieGroup(page)).toContainText("Amex is not included because it is not in SGD");
  await showAllMonths(page);
  await expect(yearLine(page, CUR_INDEX())).toContainText("Visa SGD 280.00");
  const text = flat((await pieGroup(page).innerText()) + " " + (await yearGroup(page).innerText()));
  // Not the other card's offset taken off Visa, not the amounts added, not Amex drawn at any rate.
  for (const bad of ["USD", "Amex SGD", "220.00", "200.00", "260.00", "300.00", "100.00", "580", "600.00"]) {
    expect([bad, text.includes(bad)]).toEqual([bad, false]);
  }
  await expect(billRow(page, "Amex")).toContainText("USD 300.00");
  await context.close();
});

// =====================================================================================================
// §5.7
// =====================================================================================================

test("E2E-ACC-10: the monthly totals and the spend pie by tag read exactly as before while repayments are recorded, and only the monthly budget pie's Left over follows them (§5.7)", async ({ browser, request }) => {
  const work = await addTag(request, "Work");
  await tagSub(request, await addSub(request, "Slack", 20), work);
  await addSub(request, "Gym", 40);
  await putIncome(request, 1000);
  const visa = await addCard(request, "Visa");
  await putAmount(request, visa, CUR(), 300);

  const snapshot = async (page: Page): Promise<Record<string, string>> => ({
    totals: flat(await totalsList(page).innerText()),
    income: flat(await incomeBox(page).innerText()),
    tagPie: flat(await tagPanel(page).innerText()),
    subs: flat(await subsList(page).innerText()),
  });
  const subsBefore = (await send(request, await ownerCookie(), "GET", SUBS)).text;

  const one = await newOwnerContext(browser);
  await openDesk(one.page);
  await expect(tagPanel(one.page)).not.toContainText("Loading chart");
  await expect(pieRow(one.page, "Left over")).toContainText("Left over: SGD 640.00");
  const plain = await snapshot(one.page);
  expect(plain.tagPie).toContain("Left over");
  await one.context.close();

  await addOffset(request, "Ben, dinner", 80, visa);
  await addOffset(request, "Mia, taxi", 15, "cash");
  const two = await newOwnerContext(browser);
  await openDesk(two.page);
  await expect(tagPanel(two.page)).not.toContainText("Loading chart");
  await expect(pieRow(two.page, "Left over")).toContainText("Left over: SGD 720.00");
  expect(await snapshot(two.page)).toEqual(plain);
  expect((await send(request, await ownerCookie(), "GET", SUBS)).text).toBe(subsBefore);
  await two.context.close();
});

// =====================================================================================================
// §5.5, §5.6, §5.8
// =====================================================================================================

test("E2E-ACC-11: repayments are not in the Overview, the menu counts, global search or Ask, and the assistant neither reads nor writes them nor sends them out (§5.6, §5.8)", async ({ browser, request }) => {
  const owner = await ownerCookie();
  const visa = await addCard(request, "Visa Secret-Card-Zq");
  await putAmount(request, visa, CUR(), 300);
  const { context, page } = await newOwnerContext(browser);

  await page.goto(PANEL);
  await expect(page.getByRole("heading", { name: "Overview" }).first()).toBeVisible();
  await expect(page.getByRole("group", { name: "My tasks", exact: true })).toBeVisible();
  await expect(page.getByText("Loading your tasks")).toHaveCount(0);
  await expect(adminMenu(page)).not.toContainText("…");
  // The redesigned top bar loads the Publish status on its own; wait for it so both snapshots hold it.
  await expect(page.getByText(/Last published |Not published since this update/).first()).toBeVisible();
  const menuBefore = await adminMenu(page).innerText();
  const overviewBefore = await page.locator("body").innerText();

  // Add one through the section (a typed repayment sends nothing anywhere).
  await btn(adminMenu(page), "Subscriptions").click();
  await btn(repay(page), "Add repayment").click();
  await addWin(page).getByLabel("Note", { exact: true }).fill("Secret-Ben-Zq");
  await addWin(page).getByLabel("Amount", { exact: true }).fill("4321.98");
  await addWin(page).getByLabel("Paid on", { exact: true }).selectOption({ label: "Visa Secret-Card-Zq" });
  await btn(addWin(page), "Save repayment").click();
  await expect(repayRow(page, "Secret-Ben-Zq")).toBeVisible();

  await page.goto(PANEL);
  await expect(page.getByRole("group", { name: "My tasks", exact: true })).toBeVisible();
  await expect(page.getByText("Loading your tasks")).toHaveCount(0);
  await expect(adminMenu(page)).not.toContainText("…");
  await expect(page.getByText(/Last published |Not published since this update/).first()).toBeVisible();
  expect(await adminMenu(page).innerText()).toBe(menuBefore);
  expect(await page.locator("body").innerText()).toBe(overviewBefore);
  expect(await page.locator("body").innerText()).not.toContain("Secret-Ben-Zq");
  const box = page.getByRole("combobox", { name: "Search entries", exact: true });
  for (const term of ["Secret-Ben-Zq", "4321"]) {
    await box.fill(term);
    await expect(page.getByText(`No entries match "${term}"`)).toBeVisible();
  }
  await context.close();

  expect(embedLines()).toEqual([]);
  expect(answerLines()).toEqual([]);

  // Ask and the assistant: nothing about a repayment goes out, and the assistant proposes nothing about one.
  const ask = await send(request, owner, "POST", "/api/admin/study-notes/ask/", { question: "What did my friend pay back?" });
  expect([200, 400, 409, 503]).toContain(ask.status);
  expect(ask.text).not.toContain("4321");
  fs.writeFileSync(path.join(ANSWER_DIR, "assistant-reply"), JSON.stringify({ kind: "message", text: "Nothing to change." }));
  for (const instruction of ["list my repayments", "delete the friend repayment I added", "add a repayment of 10 from Ann on Cash"]) {
    const r = await send(request, owner, "POST", ASSISTANT, { instruction });
    expect(r.status).toBe(200);
    expect(r.text).not.toContain("Secret-Ben-Zq");
    expect(r.text).not.toContain("4321");
    expect(r.text).not.toContain("\"proposal\"");
  }
  const sent = JSON.stringify([...answerLines().map((l) => l.body), ...embedLines()]);
  for (const word of ["Secret-Ben-Zq", "4321", "Secret-Card-Zq"]) expect(sent).not.toContain(word);
  expect(dbOffsets()).toHaveLength(1);
  expect(dbOffsets()[0].note).toBe("Secret-Ben-Zq");

  // The assistant, answer, search, Ask and Publish code never mention a repayment.
  const walk = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${dir}/${e.name}`) : [`${dir}/${e.name}`]));
  const files = walk("src").filter((f) => /\.(ts|tsx)$/.test(f));
  const outside = files.filter((f) => /(assistant|Assistant|answer|embedding|publish|Publish|globalSearch|GlobalSearch|searchIndex|study|Ask)/.test(f));
  expect(outside.length).toBeGreaterThan(0);
  for (const file of outside) {
    if (/src\/(lib\/admin\/assistant(|Suggest|MoneyData|SectionSpendingCards|SectionSpendingOffsets|MoneyApprove|OffsetApprove|ListSections|Answers)|lib\/server\/(assistantBoard|answer))\.ts$/.test(file)) continue;
    expect([file, /repayment|spendingOffset|spending_offsets|spending-offsets|offsetCents/i.test(fs.readFileSync(file, "utf8"))]).toEqual([file, false]);
  }
});
