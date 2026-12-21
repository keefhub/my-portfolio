import fs from "node:fs";
import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";
import { toTheme } from "./support/theme";

test.describe.configure({ mode: "serial" });

// Loaded by a computed path so the file type-checks before the module exists.
type Loose = { [key: string]: Loose } & ((...args: unknown[]) => Loose);
const load = (name: string): Promise<Loose> => import(`../src/lib/admin/${name}`);

type Sub = { name: string; price: number; currency: string; period: string };
type Card = { id: string; name: string; currency: string };
type Amt = { source: string; month: string; amount: number };
type Income = { state: "set"; cents: number; currency: string } | { state: "not-set" } | { state: "failed" };
type Slice = { kind: string; id: string | null; name: string; cents: number | null; share: number | null; cardIndex: number };
type Pie = { currency: string; slices: Slice[]; rows: Slice[]; totalCents: number; notes: Record<string, unknown>[] };

async function build(input: {
  subscriptions: Sub[];
  income: Income;
  cards: Card[] | null;
  amounts: Amt[] | null;
  month: string;
}): Promise<Pie> {
  const figures = await load("spendingFigures");
  return figures.buildMonthPie(input) as unknown as Pie;
}
const sub = (name: string, price: number, currency = "SGD", period = "monthly"): Sub => ({ name, price, currency, period });
const visa: Card = { id: "c1", name: "Visa", currency: "SGD" };

test("E2E-01: the pie lists subscriptions, cards, Cash and Left over with shares of the income", async () => {
  const figures = await load("spendingFigures");
  const pie = await build({
    subscriptions: [sub("Netflix", 100)],
    income: { state: "set", cents: 500000, currency: "SGD" },
    cards: [visa, { id: "c2", name: "Mastercard", currency: "SGD" }],
    amounts: [
      { source: "c1", month: "2026-03", amount: 1200 },
      { source: "c2", month: "2026-03", amount: 50.5 },
      { source: "cash", month: "2026-03", amount: 300 },
      { source: "c1", month: "2026-02", amount: 9999 },
    ],
    month: "2026-03",
  });
  expect(pie.currency).toBe("SGD");
  expect(pie.slices.map((s) => s.kind)).toEqual(["subscriptions", "card", "card", "cash", "left-over"]);
  expect(pie.slices.map((s) => s.cents)).toEqual([10000, 120000, 5050, 30000, 334950]);
  expect(pie.slices.map((s) => s.share)).toEqual([2, 24, 1, 6, 67]);
  expect(pie.totalCents).toBe(500000);
  expect(pie.rows).toEqual(pie.slices);
  expect(pie.notes).toEqual([]);

  const kinds = figures.SOURCE_KINDS as unknown as Record<string, { colour(s: { cardIndex: number }): string }>;
  expect(kinds.card.colour({ cardIndex: 0 })).toBe("var(--tag-1)");
  expect(kinds.card.colour({ cardIndex: 1 })).toBe("var(--tag-2)");
  expect(kinds.card.colour({ cardIndex: 8 })).toBe("var(--tag-1)");
  expect(kinds.subscriptions.colour({ cardIndex: 0 })).toBe("var(--accent-secondary)");
  expect(kinds.cash.colour({ cardIndex: 0 })).toBe("var(--muted-soft)");
  expect(kinds["left-over"].colour({ cardIndex: 0 })).toBe("var(--accent-primary)");
});

test("E2E-02: another currency is named as not included and the currency follows the income", async () => {
  const input = {
    subscriptions: [sub("Plan", 100, "SGD", "yearly"), sub("Zoom", 5, "EUR")],
    cards: [visa, { id: "c2", name: "Amex", currency: "USD" }],
    amounts: [
      { source: "c1", month: "2026-03", amount: 0 },
      { source: "c2", month: "2026-03", amount: 400 },
    ],
    month: "2026-03",
  };
  const a = await build({ ...input, income: { state: "not-set" } });
  expect(a.currency).toBe("SGD");
  expect(a.slices.length).toBe(1);
  expect(a.slices[0].kind).toBe("subscriptions");
  expect(a.slices[0].cents).toBe(833);
  expect(a.rows.map((r) => [r.name === "Visa" || r.name === "Cash" ? r.name : r.kind, r.cents])).toEqual([
    ["subscriptions", 833],
    ["Visa", null],
    ["Cash", null],
  ]);
  expect(a.notes.filter((n) => n.kind === "not-included")).toEqual([
    { kind: "not-included", name: "Amex", currency: "SGD" },
    { kind: "not-included", name: "Zoom", currency: "SGD" },
  ]);
  expect([...a.slices, ...a.rows].some((r) => r.name === "Amex" || r.name === "Zoom")).toBe(false);

  const b = await build({ ...input, income: { state: "set", cents: 30000, currency: "USD" } });
  expect(b.currency).toBe("USD");
  expect(b.slices.length).toBe(1);
  expect(b.slices[0]).toMatchObject({ kind: "card", name: "Amex", cents: 40000, share: 100, cardIndex: 1 });
  expect(b.rows.map((r) => [r.name, r.cents])).toEqual([
    ["Amex", 40000],
    ["Cash", null],
  ]);
  expect(b.totalCents).toBe(40000);
  expect(b.notes).toEqual([
    { kind: "over-income", currency: "USD", cents: 10000 },
    { kind: "not-included", name: "Visa", currency: "USD" },
    { kind: "not-included", name: "Plan", currency: "USD" },
    { kind: "not-included", name: "Zoom", currency: "USD" },
  ]);
});

test("E2E-03: left over appears only when the income is more than the spending", async () => {
  const run = (visaAmount: number) =>
    build({
      subscriptions: [sub("Rent", 400)],
      income: { state: "set", cents: 100000, currency: "SGD" },
      cards: [visa],
      amounts: [
        { source: "c1", month: "2026-03", amount: visaAmount },
        { source: "cash", month: "2026-03", amount: 100 },
      ],
      month: "2026-03",
    });

  const a = await run(900);
  expect(a.slices.some((s) => s.kind === "left-over")).toBe(false);
  expect(a.notes).toEqual([{ kind: "over-income", currency: "SGD", cents: 40000 }]);
  expect(a.slices.map((s) => s.share)).toEqual([29, 64, 7]);
  expect(a.totalCents).toBe(140000);

  const b = await run(500);
  expect(b.slices.some((s) => s.kind === "left-over")).toBe(false);
  expect(b.notes).toEqual([]);
  expect(b.slices.map((s) => s.share)).toEqual([40, 50, 10]);

  const c = await run(499.99);
  const left = c.slices.find((s) => s.kind === "left-over");
  expect(left).toMatchObject({ cents: 1, share: 0 });
  expect(c.totalCents).toBe(100000);
  expect(c.notes).toEqual([]);
});

test("E2E-04: no income, an unreadable income and unreadable spending", async () => {
  const base = { subscriptions: [sub("Rent", 100)], month: "2026-03" };
  const amounts = [{ source: "c1", month: "2026-03", amount: 200 }];

  const a = await build({ ...base, income: { state: "not-set" }, cards: [visa], amounts });
  expect(a.slices.some((s) => s.kind === "left-over")).toBe(false);
  expect(a.notes).toEqual([{ kind: "income-not-set" }]);
  expect(a.slices.map((s) => s.share)).toEqual([33, 67]);
  expect(a.totalCents).toBe(30000);
  expect(a.currency).toBe("SGD");

  const b = await build({ ...base, income: { state: "failed" }, cards: [visa], amounts });
  expect(b.slices).toEqual(a.slices);
  expect(b.notes).toEqual([{ kind: "income-unreadable" }]);

  const c = await build({ ...base, income: { state: "not-set" }, cards: null, amounts });
  const d = await build({ ...base, income: { state: "not-set" }, cards: [], amounts: null });
  for (const p of [c, d]) {
    expect(p.slices).toEqual([]);
    expect(p.rows).toEqual([]);
    expect(p.totalCents).toBe(0);
    expect(p.notes).toEqual([{ kind: "spending-unreadable" }]);
  }

  const e = await build({ subscriptions: [], income: { state: "not-set" }, cards: [], amounts: [], month: "2026-03" });
  expect(e.slices).toEqual([]);
  expect(e.rows.map((r) => [r.name, r.cents])).toEqual([["Cash", null]]);
  expect(e.notes).toEqual([{ kind: "income-not-set" }, { kind: "nothing-to-show" }]);
});

test("E2E-05: the row, note and total texts", async () => {
  const f = await load("spendingFigures");
  const rowText = f.rowText as unknown as (row: unknown, currency: string) => string;
  const noteText = f.noteText as unknown as (note: unknown) => string;
  const totalText = f.totalText as unknown as (currency: string, cents: number) => string;

  expect(rowText({ name: "Visa", cents: 120000, share: 24 }, "SGD")).toBe("Visa: SGD 1,200.00 (24%)");
  expect(rowText({ name: "Cash", cents: null, share: null }, "SGD")).toBe("Cash: Not recorded");
  expect(totalText("SGD", 500000)).toBe("Chart adds up to SGD 5,000.00");
  expect(noteText({ kind: "income-not-set" })).toBe("Income is not set");
  expect(noteText({ kind: "income-unreadable" })).toBe("Left over is not shown because your income could not be loaded");
  expect(noteText({ kind: "over-income", currency: "SGD", cents: 40000 })).toBe("Spending is SGD 400.00 over your income");
  expect(noteText({ kind: "not-included", name: "Amex", currency: "SGD" })).toBe("Amex is not included because it is not in SGD");
  expect(noteText({ kind: "nothing-to-show" })).toBe("Nothing to show for this month");
  expect(noteText({ kind: "spending-unreadable" })).toBe("The spending could not be loaded.");

  expect(f.MONTH_PIE_TEXTS as unknown).toEqual({
    title: "Monthly budget",
    listLabel: "Monthly budget amounts",
    pieLabel: "Pie chart of the monthly budget",
    loading: "Loading the month's spending…",
    chartLoading: "Loading chart…",
  });
  expect(typeof f.SPENDING_NOTES["nothing-to-show"]).toBe("function");
});

// ---- Browser panel (Step 2) ----

const DB_FILE = (process.env.POSTGRES_URL ?? "").startsWith("stand-in:") ? (process.env.POSTGRES_URL ?? "").slice("stand-in:".length) : "";
const PANEL = "/bright-warm-greenhouse/";
const SUBS_API = "/api/admin/subscriptions/";
const SESSION_COOKIE = "authjs.session-token";
const setting = (name: string): string => process.env[name] ?? "";
const ownerToken = (): Promise<string> =>
  encode({
    token: { sub: "owner-1", email: setting("ADMIN_EMAIL"), name: "Owner Test", emailVerified: true },
    secret: setting("AUTH_SECRET"),
    salt: SESSION_COOKIE,
    maxAge: 3600,
  });
const ownerCookie = async (): Promise<string> => SESSION_COOKIE + "=" + (await ownerToken());
function readDb(): Record<string, unknown> {
  if (DB_FILE === "" || !fs.existsSync(DB_FILE)) return {};
  const t = fs.readFileSync(DB_FILE, "utf8");
  return t === "" ? {} : (JSON.parse(t) as Record<string, unknown>);
}
function dbReset(): void {
  expect(DB_FILE).not.toBe("");
  fs.rmSync(DB_FILE, { force: true });
}
function dbSetFlag(key: string): void {
  const c = readDb();
  c[key] = true;
  fs.writeFileSync(DB_FILE, JSON.stringify(c));
}
test.afterEach(() => {
  if (DB_FILE !== "" && fs.existsSync(DB_FILE)) {
    const c = readDb();
    delete c.spendingUnreachable;
    delete c.unreachable;
    fs.writeFileSync(DB_FILE, JSON.stringify(c));
  }
});

type Reply = { status: number; text: string; json: unknown };
async function send(request: APIRequestContext, cookie: string | null, method: string, url: string, data?: unknown): Promise<Reply> {
  const headers: Record<string, string> = {};
  if (cookie !== null) headers.cookie = cookie;
  if (data !== undefined) headers["content-type"] = "application/json";
  const res = await request.fetch(url, { method, headers, data: data === undefined ? undefined : JSON.stringify(data), maxRedirects: 0 });
  const text = await res.text();
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status(), text, json };
}
async function seedSub(request: APIRequestContext, name: string, price: number, currency = "SGD"): Promise<void> {
  const r = await send(request, await ownerCookie(), "POST", SUBS_API, { name, price, currency, period: "monthly", day: 5, month: null });
  expect(r.status).toBe(200);
}
async function seedIncome(request: APIRequestContext, amount: number, currency = "SGD"): Promise<void> {
  expect((await send(request, await ownerCookie(), "PUT", SUBS_API + "income/", { amount, currency })).status).toBe(200);
}
async function seedCard(request: APIRequestContext, name: string, currency = "SGD"): Promise<string> {
  const r = await send(request, await ownerCookie(), "POST", SUBS_API + "cards/", { name, currency });
  expect(r.status).toBe(200);
  return (r.json as { card: { id: string } }).card.id;
}
async function putAmount(request: APIRequestContext, source: string, month: string, amount: number): Promise<void> {
  expect((await send(request, await ownerCookie(), "PUT", SUBS_API + "spending/", { source, month, amount })).status).toBe(200);
}

const baseUrlOf = (): string => String(test.info().project.use.baseURL ?? "http://localhost:3100");
async function newOwnerContext(browser: Browser, width: number, height = 800): Promise<{ context: BrowserContext; page: Page }> {
  const base = baseUrlOf();
  const context = await browser.newContext({ baseURL: base, viewport: { width, height } });
  await context.addCookies([{ name: SESSION_COOKIE, value: await ownerToken(), url: base }]);
  return { context, page: await context.newPage() };
}
const btn = (scope: Locator | Page, name: string): Locator => scope.getByRole("button", { name, exact: true });
const adminMenu = (page: Page): Locator => page.getByRole("navigation", { name: "Admin sections" });
const mainBar = (page: Page): Locator => page.getByRole("navigation", { name: "Main sections" });
const sheetOf = (page: Page): Locator => page.getByRole("dialog", { name: "All sections" });
const panelOf = (page: Page): Locator => page.getByRole("group", { name: "Monthly budget", exact: true });
const listOf = (page: Page): Locator => panelOf(page).getByRole("list", { name: "Monthly budget amounts", exact: true });
const itemsOf = (page: Page): Locator => listOf(page).getByRole("listitem");
const pieOf = (page: Page): Locator => panelOf(page).getByRole("img", { name: "Pie chart of the monthly budget", exact: true });
const sectorsOf = (page: Page): Locator => pieOf(page).locator("path.recharts-sector");
const pickBtn = (page: Page): Locator => panelOf(page).getByRole("button", { name: /^Budget month/ });
const pickerDlg = (page: Page): Locator => page.getByRole("dialog", { name: "Choose a budget month", exact: true });
const tagPanel = (page: Page): Locator => page.getByRole("group", { name: "Spend by tag", exact: true });
const spendArea = (page: Page): Locator => page.getByRole("group", { name: "Monthly spending", exact: true });
const spendBtn = (page: Page): Locator => spendArea(page).getByRole("button", { name: /^Spending month/ });
const spendDlg = (page: Page): Locator => page.getByRole("dialog", { name: "Choose a spending month", exact: true });

async function openDesk(page: Page): Promise<void> {
  await page.goto(PANEL);
  await btn(adminMenu(page), "Subscriptions").click();
  await expect(spendArea(page)).toBeVisible();
}
async function openPhone(page: Page): Promise<void> {
  await page.goto(PANEL);
  await btn(mainBar(page), "Menu").click();
  await btn(sheetOf(page), "Subscriptions").click();
  await expect(sheetOf(page)).toBeHidden();
  await expect(spendArea(page)).toBeVisible();
}
async function stepTo(dlg: Locator, label: string): Promise<void> {
  const target = btn(dlg, label);
  const y = Number(label.split(" ")[1]);
  const heading = dlg.getByText(/^\d{4}$/).first();
  for (let i = 0; i < 130 && (await target.count()) === 0; i++) {
    const shown = Number((await heading.textContent()) ?? "0");
    await btn(dlg, y < shown ? "Previous year" : "Next year").click();
  }
  await expect(target).toBeVisible();
}
async function choose(button: Locator, dlg: Locator, label: string): Promise<void> {
  await button.click();
  await expect(dlg).toBeVisible();
  await stepTo(dlg, label);
  await btn(dlg, label).click();
  await expect(dlg).toBeHidden();
  await expect(button).toContainText(label);
}

async function cur(): Promise<{ CUR: string; label: string }> {
  const { singaporeDay } = (await load("singaporeDay")) as unknown as { singaporeDay(d: Date): string };
  const { formatMonth } = (await load("months")) as unknown as { formatMonth(m: string): string };
  const CUR = singaporeDay(new Date()).slice(0, 7);
  return { CUR, label: formatMonth(CUR) };
}

async function seedFull(request: APIRequestContext, cardName = "Visa"): Promise<string> {
  const { CUR } = await cur();
  await seedIncome(request, 5000);
  await seedSub(request, "Netflix", 100);
  const v = await seedCard(request, cardName);
  await putAmount(request, v, CUR, 1200);
  await putAmount(request, "cash", CUR, 300);
  return v;
}

test("E2E-06: the panel shows the month's pie with the income, and the tag pie is as before", async ({ browser, request }) => {
  dbReset();
  const { label } = await cur();
  await seedFull(request);
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await expect(pickBtn(page)).toContainText(label);
  await expect(itemsOf(page)).toHaveText([
    "Subscriptions: SGD 100.00 (2%)",
    "Visa: SGD 1,200.00 (24%)",
    "Cash: SGD 300.00 (6%)",
    "Left over: SGD 3,400.00 (68%)",
  ]);
  await expect(panelOf(page)).toContainText("Chart adds up to SGD 5,000.00");
  await expect(sectorsOf(page)).toHaveCount(4);
  const tagItems = tagPanel(page).getByRole("list", { name: "Spend by tag slices", exact: true }).getByRole("listitem");
  await expect(tagItems).toHaveCount(2);
  await expect(tagItems.nth(1)).toHaveText("Left over: SGD 4,900.00 (98%)");
  await expect(tagPanel(page)).toContainText("Total: SGD 5,000.00");
  await context.close();
});

test("E2E-07: the pie has its own month, apart from the entry area's", async ({ browser, request }) => {
  dbReset();
  const { label } = await cur();
  await seedIncome(request, 5000);
  await seedSub(request, "Netflix", 100);
  await seedCard(request, "Visa");
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await choose(pickBtn(page), pickerDlg(page), "Mar 2026");
  await expect(itemsOf(page)).toHaveText([
    "Subscriptions: SGD 100.00 (2%)",
    "Visa: Not recorded",
    "Cash: Not recorded",
    "Left over: SGD 4,900.00 (98%)",
  ]);
  await expect(sectorsOf(page)).toHaveCount(2);
  await expect(pickBtn(page)).toContainText("Mar 2026");
  await expect(spendBtn(page)).toContainText(label);
  await choose(spendBtn(page), spendDlg(page), "Jun 2026");
  await expect(pickBtn(page)).toContainText("Mar 2026");
  await expect(spendBtn(page)).toContainText("Jun 2026");
  await context.close();
});

test("E2E-08: cards and subscriptions in another currency are named, not drawn", async ({ browser, request }) => {
  dbReset();
  const { CUR } = await cur();
  await seedIncome(request, 5000);
  const v = await seedCard(request, "Visa");
  const a = await seedCard(request, "Amex", "USD");
  await putAmount(request, v, CUR, 200);
  await putAmount(request, a, CUR, 400);
  await seedSub(request, "Zoom", 12, "EUR");
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await expect(itemsOf(page)).toHaveText(["Visa: SGD 200.00 (4%)", "Cash: Not recorded", "Left over: SGD 4,800.00 (96%)"]);
  await expect(panelOf(page)).toContainText("Amex is not included because it is not in SGD");
  await expect(panelOf(page)).toContainText("Zoom is not included because it is not in SGD");
  const text = await panelOf(page).innerText();
  expect(text).not.toContain("USD 400.00");
  expect(text).not.toContain("EUR");
  await expect(sectorsOf(page)).toHaveCount(2);
  await context.close();
});

test("E2E-09: spending over the income shows the note and no Left over", async ({ browser, request }) => {
  dbReset();
  const { CUR } = await cur();
  await seedIncome(request, 1000);
  await seedSub(request, "Netflix", 400);
  const v = await seedCard(request, "Visa");
  await putAmount(request, v, CUR, 900);
  await putAmount(request, "cash", CUR, 100);
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await expect(itemsOf(page)).toHaveText(["Subscriptions: SGD 400.00 (29%)", "Visa: SGD 900.00 (64%)", "Cash: SGD 100.00 (7%)"]);
  await expect(panelOf(page)).toContainText("Spending is SGD 400.00 over your income");
  expect(await panelOf(page).innerText()).not.toContain("Left over");
  await expect(sectorsOf(page)).toHaveCount(3);
  await context.close();
});

test("E2E-10: with no income the shares are of the total and the note says so", async ({ browser, request }) => {
  dbReset();
  const { CUR } = await cur();
  await seedSub(request, "Netflix", 100);
  const v = await seedCard(request, "Visa");
  await putAmount(request, v, CUR, 200);
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await expect(itemsOf(page)).toHaveText(["Subscriptions: SGD 100.00 (33%)", "Visa: SGD 200.00 (67%)", "Cash: Not recorded"]);
  await expect(panelOf(page)).toContainText("Income is not set");
  expect(await panelOf(page).innerText()).not.toContain("Left over");
  await expect(panelOf(page)).toContainText("Chart adds up to SGD 300.00");
  await context.close();
});

test("E2E-11: unreadable spending shows one note and no pie of zeros", async ({ browser, request }) => {
  dbReset();
  await seedIncome(request, 5000);
  await seedSub(request, "Netflix", 100);
  await seedCard(request, "Visa");
  dbSetFlag("spendingUnreachable");
  const { context, page } = await newOwnerContext(browser, 1280);
  await page.goto(PANEL);
  await btn(adminMenu(page), "Subscriptions").click();
  await expect(panelOf(page)).toContainText("The spending could not be loaded.");
  await expect(pieOf(page)).toHaveCount(0);
  await expect(panelOf(page).locator("path.recharts-sector")).toHaveCount(0);
  await expect(listOf(page)).toHaveCount(0);
  const text = await panelOf(page).innerText();
  expect(text).not.toContain("SGD 0.00");
  expect(text).not.toContain("Not recorded");
  await context.close();
});

test("E2E-12: on a phone the panel fits in both themes with a long card name", async ({ browser, request }) => {
  dbReset();
  const longName = "Visa Everyday Rewards Platinum Card Of The Year";
  await seedFull(request, longName);
  const { context, page } = await newOwnerContext(browser, 375, 800);
  await openPhone(page);
  for (const theme of ["light", "dark"] as const) {
    await toTheme(page, theme);
    await panelOf(page).scrollIntoViewIfNeeded();
    await expect(panelOf(page)).toBeVisible();
    await expect(pickBtn(page)).toBeVisible();
    await expect(itemsOf(page)).toHaveCount(4);
    await expect(sectorsOf(page)).toHaveCount(4);
    await expect(pieOf(page)).toBeVisible();
    const flags = await page.evaluate(() => {
      const p = document.querySelector('[role="group"][aria-label="Monthly budget"]') as HTMLElement | null;
      return [document.documentElement.scrollWidth <= document.documentElement.clientWidth, p ? p.scrollWidth <= p.clientWidth : false];
    });
    expect(flags).toEqual([true, true]);
    const item = itemsOf(page).filter({ hasText: longName });
    await item.scrollIntoViewIfNeeded();
    const box = await item.boundingBox();
    const pbox = await panelOf(page).boundingBox();
    expect(box).not.toBeNull();
    expect(pbox).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(pbox!.x - 0.5);
    expect(box!.x + box!.width).toBeLessThanOrEqual(pbox!.x + pbox!.width + 0.5);
  }
  await context.close();
});

test("E2E-13: nothing of the pie reaches a public page, the publish status or a new route", async ({ browser, request }) => {
  dbReset();
  const { CUR } = await cur();
  const h = await seedCard(request, "Hidden-Card-Zq");
  await putAmount(request, h, CUR, 7777.77);
  const owner = await ownerCookie();
  const secrets = ["Hidden-Card-Zq", "7,777.77", "7777.77"];
  for (const url of ["/", "/blog/", "/rss.xml", "/sitemap.xml"]) {
    const r = await send(request, null, "GET", url);
    for (const s of secrets) expect(r.text, url).not.toContain(s);
  }
  for (const url of ["/", "/blog/"]) {
    const html = (await send(request, null, "GET", url)).text;
    const srcs = [...html.matchAll(/src="(\/_next\/static\/[^"]+\.js[^"]*)"/g)].map((m) => m[1]);
    for (const src of srcs) {
      const body = (await send(request, null, "GET", src)).text;
      expect(body).not.toContain("recharts-sector");
      expect(body).not.toContain("Pie chart of the monthly budget");
    }
  }
  const status = await send(request, owner, "GET", "/api/admin/publish/status/");
  expect(status.status).toBe(200);
  expect((status.json as { changes: unknown[] }).changes).toEqual([]);
  for (const s of secrets) expect(status.text).not.toContain(s);
  for (const p of ["budget", "monthly-budget", "pie"]) {
    expect((await send(request, owner, "GET", `${SUBS_API}${p}/`)).status).toBe(404);
  }
  const { context, page } = await newOwnerContext(browser, 1280);
  const paths: string[] = [];
  page.on("request", (r) => {
    const u = new URL(r.url());
    if (u.pathname.startsWith("/api/")) paths.push(u.pathname);
  });
  await openDesk(page);
  await expect(panelOf(page)).toBeVisible();
  expect(paths.length).toBeGreaterThan(0);
  for (const p of paths) {
    expect(p).not.toContain("budget");
    expect(p).not.toContain("pie");
  }
  await context.close();
});

test("E2E-14: the chart code loads only when a slice is drawn", async ({ browser, request }) => {
  dbReset();
  const record = (page: Page): string[] => {
    const bodies: string[] = [];
    page.on("response", async (res) => {
      if (res.url().includes("/_next/static/") && res.url().includes(".js")) {
        try {
          bodies.push(await res.text());
        } catch {
          /* ignore */
        }
      }
    });
    return bodies;
  };
  const one = await newOwnerContext(browser, 1280);
  const b1 = record(one.page);
  await openDesk(one.page);
  await expect(panelOf(one.page)).toContainText("Nothing to show for this month");
  await one.page.waitForTimeout(500);
  expect(b1.some((b) => b.includes("recharts-wrapper"))).toBe(false);
  await one.context.close();

  dbReset();
  const { CUR } = await cur();
  await putAmount(request, "cash", CUR, 50);
  const two = await newOwnerContext(browser, 1280);
  const b2 = record(two.page);
  await openDesk(two.page);
  await expect(pieOf(two.page)).toBeVisible();
  await expect(sectorsOf(two.page)).toHaveCount(1);
  await expect(itemsOf(two.page)).toHaveText(["Cash: SGD 50.00 (100%)"]);
  await expect(tagPanel(two.page)).toContainText("Nothing to chart");
  await two.page.waitForTimeout(500);
  expect(b2.some((b) => b.includes("recharts-wrapper"))).toBe(true);
  await two.context.close();
});

test("E2E-15: only January 2000 to December 2100 can be chosen in the pie's picker", async ({ browser }) => {
  dbReset();
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  const before = (await pickBtn(page).innerText()).trim();
  await pickBtn(page).click();
  await expect(pickerDlg(page)).toBeVisible();
  await stepTo(pickerDlg(page), "Dec 2000");
  await btn(pickerDlg(page), "Previous year").click();
  await expect(btn(pickerDlg(page), "Dec 1999")).toHaveAttribute("aria-disabled", "true");
  await btn(pickerDlg(page), "Dec 1999").click({ force: true });
  await expect(pickerDlg(page)).toBeVisible();
  await expect(pickerDlg(page)).toContainText("Choose a month from January 2000 to December 2100.");
  await page.keyboard.press("Escape");
  await expect(pickerDlg(page)).toBeHidden();
  expect((await pickBtn(page).innerText()).trim()).toBe(before);
  await choose(pickBtn(page), pickerDlg(page), "Jan 2000");
  await expect(itemsOf(page)).toHaveText(["Cash: Not recorded"]);
  await context.close();
});

test("E2E-16: a saved amount redraws the pie without a reload", async ({ browser, request }) => {
  dbReset();
  await seedIncome(request, 1000);
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await btn(spendArea(page), "Record amount for Cash").click();
  await page.getByRole("dialog", { name: "Amount for Cash", exact: true }).getByLabel("Amount for Cash", { exact: true }).fill("100");
  await btn(page.getByRole("dialog", { name: "Amount for Cash", exact: true }), "Save amount").click();
  await expect(itemsOf(page).filter({ hasText: "Cash: SGD 100.00 (10%)" })).toHaveCount(1);
  await expect(itemsOf(page).filter({ hasText: "Left over: SGD 900.00 (90%)" })).toHaveCount(1);
  await btn(spendArea(page), "Record amount for Cash").click();
  await page.getByRole("dialog", { name: "Amount for Cash", exact: true }).getByLabel("Amount for Cash", { exact: true }).fill("0");
  await btn(page.getByRole("dialog", { name: "Amount for Cash", exact: true }), "Save amount").click();
  await expect(itemsOf(page).filter({ hasText: "Cash: Not recorded" })).toHaveCount(1);
  await expect(itemsOf(page).filter({ hasText: "Left over: SGD 1,000.00 (100%)" })).toHaveCount(1);
  await context.close();
});

test("E2E-17 [guard]: the importer lists name the monthly pie and its panel", () => {
  const A = "src/app/components/admin/";
  const walk = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
      const p = dir + "/" + e.name;
      return e.isDirectory() ? walk(p) : /\.tsx?$/.test(e.name) ? [p] : [];
    });
  const src = walk("src");
  const read = (f: string): string => fs.readFileSync(f, "utf8");
  const recharts = src.filter((f) => /from\s+["']recharts["']/.test(read(f))).sort();
  expect(recharts.filter((f) => ![A + "BurndownChart.tsx", A + "SubscriptionPie.tsx", A + "MonthlyBudgetPie.tsx", A + "YearlySpendingBars.tsx"].includes(f))).toEqual([]);
  expect(recharts).toContain(A + "MonthlyBudgetPie.tsx");
  const dyn = src.filter((f) => /["']next\/dynamic["']/.test(read(f))).sort();
  expect(dyn.filter((f) => ![A + "BurndownPanel.tsx", A + "SubscriptionBudget.tsx", A + "MonthlyBudget.tsx", A + "YearlySpending.tsx"].includes(f))).toEqual([]);
  expect(dyn).toContain(A + "MonthlyBudget.tsx");
  expect(src.filter((f) => /["']\.\/MonthlyBudgetPie["']/.test(read(f)))).toEqual([A + "MonthlyBudget.tsx"]);
  const text = (n: string): string => read("e2e/" + n);
  for (const n of ["sprint-burndown.spec.ts", "subscription-tags-and-budget-acceptance.spec.ts", "subscription-tags-and-budget-design.spec.ts"]) {
    expect([n, text(n).includes("MonthlyBudgetPie.tsx")]).toEqual([n, true]);
  }
  for (const n of ["sprint-burndown.spec.ts", "subscription-tags-and-budget-design.spec.ts"]) {
    expect([n, text(n).includes("MonthlyBudget.tsx")]).toEqual([n, true]);
  }
});

test("E2E-18: the standing documents name the monthly pie and its importer rule", () => {
  const read = (p: string): string => fs.readFileSync(p, "utf8");
  const claude = read("CLAUDE.md");
  const sentences = claude.split(/(?<=\.)\s+/);
  const burn = sentences.filter((s) => s.includes("BurndownChart.tsx"));
  expect(burn.some((s) => s.includes("SubscriptionPie.tsx") && s.includes("MonthlyBudgetPie.tsx"))).toBe(true);
  expect(sentences.some((s) => s.includes("MonthlyBudget.tsx"))).toBe(true);
  for (const t of ["spendingFigures.ts", "buildMonthPie", "monthly budget pie"]) expect([t, claude.includes(t)]).toEqual([t, true]);
  const ref = read("Reference.md");
  for (const t of ["buildMonthPie", "MonthlyBudgetPie", "SOURCE_KINDS"]) expect([t, ref.includes(t)]).toEqual([t, true]);
  const b1 = read("docs/requirements/subscription-tags-and-budget-design.md")
    .split("\n")
    .find((l) => l.startsWith("- B1:"));
  expect(b1).toBeDefined();
  expect(b1).toContain("MonthlyBudgetPie.tsx");
  expect(b1).toContain("MonthlyBudget.tsx");
});
