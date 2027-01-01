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
type Seg = { kind: string; id: string | null; name: string; cents: number; cardIndex: number };
type Month = { month: string; name: string; segments: Seg[]; totalCents: number };
type Source = { kind: string; key: string; id: string | null; name: string; yearCents: number | null; cardIndex: number };
type Bars = {
  currency: string;
  year: number;
  months: Month[];
  incomeCents: number | null;
  sources: Source[];
  notes: Record<string, unknown>[];
};
type Input = { subscriptions: Sub[]; income: Income; cards: Card[] | null; amounts: Amt[] | null; year: number };

async function build(input: Input): Promise<Bars> {
  const figures = await load("spendingFigures");
  return figures.buildYearBars(input) as unknown as Bars;
}
const sub = (name: string, price: number, currency = "SGD", period = "monthly"): Sub => ({ name, price, currency, period });
const visa: Card = { id: "c1", name: "Visa", currency: "SGD" };
const set500: Income = { state: "set", cents: 500000, currency: "SGD" };
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const e01Input = (): Input => ({
  subscriptions: [sub("Netflix", 100)],
  income: set500,
  cards: [visa],
  amounts: [
    { source: "c1", month: "2026-03", amount: 1200 },
    { source: "c1", month: "2026-07", amount: 5500 },
    { source: "cash", month: "2026-03", amount: 300 },
    { source: "c1", month: "2025-03", amount: 9999 },
  ],
  year: 2026,
});

test("E2E-01: twelve months of stacked segments, the income and the year totals", async () => {
  const bars = await build(e01Input());
  expect(bars.currency).toBe("SGD");
  expect(bars.year).toBe(2026);
  expect(bars.months.length).toBe(12);
  expect(bars.months.map((m) => m.month)).toEqual(MONTHS.map((_, i) => `2026-${String(i + 1).padStart(2, "0")}`));
  expect(bars.months.map((m) => m.name)).toEqual(MONTHS);
  const mar = bars.months[2];
  expect(mar.segments.map((s) => s.kind)).toEqual(["subscriptions", "card", "cash"]);
  expect(mar.segments.map((s) => s.cents)).toEqual([10000, 120000, 30000]);
  expect(mar.totalCents).toBe(160000);
  const jul = bars.months[6];
  expect(jul.segments.map((s) => s.kind)).toEqual(["subscriptions", "card"]);
  expect(jul.segments.map((s) => s.cents)).toEqual([10000, 550000]);
  expect(jul.totalCents).toBe(560000);
  bars.months.forEach((m, i) => {
    if (i === 2 || i === 6) return;
    expect(m.segments.map((s) => [s.kind, s.cents])).toEqual([["subscriptions", 10000]]);
  });
  expect(bars.incomeCents).toBe(500000);
  expect(jul.totalCents).toBeGreaterThan(bars.incomeCents as number);
  expect(bars.sources.map((s) => s.name)).toEqual(["Subscriptions", "Visa", "Cash"]);
  expect(bars.sources.map((s) => s.yearCents)).toEqual([120000, 670000, 30000]);
  expect(bars.notes).toEqual([]);
  expect(JSON.stringify(bars)).not.toContain("999900");
});

test("E2E-02: a year with no recorded amounts shows only subscriptions", async () => {
  const bars = await build({ ...e01Input(), year: 2025, amounts: [{ source: "c1", month: "2026-03", amount: 1200 }] });
  expect(bars.months.length).toBe(12);
  for (const m of bars.months) {
    expect(m.segments.map((s) => [s.kind, s.cents])).toEqual([["subscriptions", 10000]]);
    expect(m.totalCents).toBe(10000);
  }
  expect(bars.sources.map((s) => [s.name, s.yearCents])).toEqual([
    ["Subscriptions", 120000],
    ["Visa", null],
    ["Cash", null],
  ]);
  expect(bars.notes).toEqual([]);
});

test("E2E-03: another currency is named as not included, a yearly price is a twelfth", async () => {
  const bars = await build({
    subscriptions: [sub("Plan", 120, "SGD", "yearly"), sub("Zoom", 5, "EUR")],
    income: set500,
    cards: [visa, { id: "c2", name: "Amex", currency: "USD" }],
    amounts: [{ source: "c2", month: "2026-03", amount: 400 }],
    year: 2026,
  });
  for (const m of bars.months) {
    const s = m.segments.find((x) => x.kind === "subscriptions");
    expect(s?.cents).toBe(1000);
  }
  const all = [...bars.months.flatMap((m) => m.segments), ...bars.sources];
  expect(all.some((x) => x.id === "c2" || x.name === "Amex" || x.name === "Zoom")).toBe(false);
  expect(bars.months[2].totalCents).toBe(1000);
  expect(bars.notes).toEqual([
    { kind: "not-included", name: "Amex", currency: "SGD" },
    { kind: "not-included", name: "Zoom", currency: "SGD" },
  ]);
  expect(bars.sources.map((s) => s.name)).toEqual(["Subscriptions", "Visa", "Cash"]);
});

test("E2E-04: no income, unreadable income, unreadable spending and empty years", async () => {
  const march = [{ source: "c1", month: "2026-03", amount: 200 }];
  const a = await build({ subscriptions: [], income: { state: "not-set" }, cards: [visa], amounts: march, year: 2026 });
  expect(a.incomeCents).toBeNull();
  expect(a.notes).toEqual([{ kind: "income-not-set" }]);
  expect(a.currency).toBe("SGD");
  expect(a.months[2].segments.map((s) => [s.kind, s.name, s.cents])).toEqual([["card", "Visa", 20000]]);
  a.months.forEach((m, i) => i !== 2 && expect(m.segments).toEqual([]));

  const b = await build({ subscriptions: [], income: { state: "failed" }, cards: [visa], amounts: march, year: 2026 });
  expect(b.incomeCents).toBeNull();
  expect(b.notes).toEqual([{ kind: "income-unreadable" }]);

  const c = await build({
    subscriptions: [sub("Netflix", 100)],
    income: set500,
    cards: [visa],
    amounts: [{ source: "c1", month: "2026-07", amount: 5500 }],
    year: 2026,
  });
  expect(c.incomeCents).toBe(500000);
  expect(c.months[6].totalCents).toBe(560000);
  expect(c.notes).toEqual([]);

  for (const [cards, amounts] of [[null, []], [[], null]] as [Card[] | null, Amt[] | null][]) {
    const r = await build({ subscriptions: [], income: set500, cards, amounts, year: 2026 });
    expect(r.months).toEqual([]);
    expect(r.sources).toEqual([]);
    expect(r.incomeCents).toBeNull();
    expect(r.notes).toEqual([{ kind: "spending-unreadable" }]);
  }

  const empty = (income: Income) => build({ subscriptions: [], income, cards: [], amounts: [], year: 2026 });
  const f = await empty({ state: "not-set" });
  expect(f.months.length).toBe(12);
  expect(f.months.every((m) => m.segments.length === 0)).toBe(true);
  expect(f.incomeCents).toBeNull();
  expect(f.notes).toEqual([{ kind: "income-not-set" }, { kind: "nothing-to-show-year" }]);
  const g = await empty(set500);
  expect(g.months.length).toBe(12);
  expect(g.months.every((m) => m.segments.length === 0)).toBe(true);
  expect(g.incomeCents).toBe(500000);
  expect(g.notes).toEqual([]);
  const h = await empty({ state: "failed" });
  expect(h.months.length).toBe(12);
  expect(h.incomeCents).toBeNull();
  expect(h.notes).toEqual([{ kind: "income-unreadable" }, { kind: "nothing-to-show-year" }]);
});

test("E2E-05: zero amounts add no segment, source order, and the text helpers", async () => {
  const figures = await load("spendingFigures");
  const bars = await build({
    subscriptions: [],
    income: { state: "not-set" },
    cards: [visa, { id: "c2", name: "Mastercard", currency: "SGD" }],
    amounts: [
      { source: "c2", month: "2026-03", amount: 100 },
      { source: "c1", month: "2026-03", amount: 0 },
      { source: "cash", month: "2026-09", amount: 7.5 },
    ],
    year: 2026,
  });
  expect(bars.months[2].segments.map((s) => [s.kind, s.id, s.cents])).toEqual([["card", "c2", 10000]]);
  expect(bars.months[8].segments.map((s) => [s.kind, s.cents])).toEqual([["cash", 750]]);
  bars.months.forEach((m, i) => i !== 2 && i !== 8 && expect(m.segments).toEqual([]));
  expect(bars.sources.map((s) => [s.name, s.yearCents, s.cardIndex])).toEqual([
    ["Visa", null, 0],
    ["Mastercard", 10000, 1],
    ["Cash", 750, 0],
  ]);
  expect(bars.sources[2].id).toBeNull();

  const full = await build(e01Input());
  expect(full.sources[0]).toMatchObject({ kind: "subscriptions", id: null, cardIndex: 0 });
  expect(full.months[2].segments[0]).toMatchObject({ kind: "subscriptions", id: null, cardIndex: 0 });

  expect(figures.monthLineText(full.months[2] as never, "SGD" as never)).toBe(
    "March: Subscriptions SGD 100.00, Visa SGD 1,200.00, Cash SGD 300.00",
  );
  const emptyMonth = (await build({ ...e01Input(), subscriptions: [], amounts: [] })).months[1];
  expect(figures.monthLineText(emptyMonth as never, "SGD" as never)).toBe("February: Nothing recorded");
  expect(figures.sourceYearText(full.sources[1] as never, "SGD" as never)).toBe("Visa: SGD 6,700.00 for the year");
  expect(figures.sourceYearText({ ...full.sources[2], yearCents: null } as never, "SGD" as never)).toBe("Cash: Not recorded");
  expect(figures.incomeLineText("SGD" as never, 500000 as never)).toBe("Income line: SGD 5,000.00");
  expect(figures.noteText({ kind: "nothing-to-show-year" } as never)).toBe("Nothing to show for this year");
  expect(figures.YEAR_BARS_TEXTS as unknown).toEqual({
    title: "Yearly spending",
    yearLabel: "Chart year",
    amountsLabel: "Yearly spending amounts",
    sourcesLabel: "Yearly spending sources",
    chartLabel: "Bar chart of the year's spending",
    loading: "Loading the year's spending…",
    chartLoading: "Loading chart…",
  });
  expect(figures.sliceColour(full.months[2].segments[1] as never)).toBe("var(--tag-1)");
  expect(figures.sliceColour(full.months[2].segments[2] as never)).toBe("var(--muted-soft)");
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
    delete c.subscriptionIncomeUnreachable;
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
const panelOf = (page: Page): Locator => page.getByRole("group", { name: "Yearly spending", exact: true });
const chartOf = (page: Page): Locator => panelOf(page).getByRole("img", { name: "Bar chart of the year's spending", exact: true });
async function showAllMonths(page: Page): Promise<void> {
  const toggle = page.getByRole("group", { name: "Yearly spending", exact: true }).getByRole("button", { name: "Show all months", exact: true });
  await expect(toggle).toBeVisible();
  if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
}
const amountsOf = (page: Page): Locator => panelOf(page).getByRole("list", { name: "Yearly spending amounts", exact: true });
const sourcesOf = (page: Page): Locator => panelOf(page).getByRole("list", { name: "Yearly spending sources", exact: true });
const yearSel = (page: Page): Locator => panelOf(page).getByLabel("Chart year", { exact: true });
const refLines = (page: Page): Locator => panelOf(page).locator(".recharts-reference-line");
const pieGroup = (page: Page): Locator => page.getByRole("group", { name: "Monthly budget", exact: true });
const pieBtn = (page: Page): Locator => pieGroup(page).getByRole("button", { name: /^Budget month/ });
const pieDlg = (page: Page): Locator => page.getByRole("dialog", { name: "Choose a budget month", exact: true });
const tagPanel = (page: Page): Locator => page.getByRole("group", { name: "Spend by tag", exact: true });
const spendArea = (page: Page): Locator => page.getByRole("group", { name: "Monthly spending", exact: true });
const spendBtn = (page: Page): Locator => spendArea(page).getByRole("button", { name: /^Spending month/ });
const spendDlg = (page: Page): Locator => page.getByRole("dialog", { name: "Choose a spending month", exact: true });
const cardsArea = (page: Page): Locator => page.getByRole("group", { name: "Spending cards", exact: true });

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
async function pickYear(page: Page, year: string): Promise<void> {
  await expect(yearSel(page)).toBeVisible();
  await yearSel(page).selectOption({ label: year });
  await expect(yearSel(page)).toHaveValue(year);
}

test("E2E-06: the chart has its own year, opening on the current one", async ({ browser, request }) => {
  dbReset();
  const { singaporeDay } = (await load("singaporeDay")) as unknown as { singaporeDay(d: Date): string };
  const Y = singaporeDay(new Date()).slice(0, 4);
  await seedIncome(request, 5000);
  await seedSub(request, "Netflix", 100);
  await seedCard(request, "Visa");
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await expect(yearSel(page)).toHaveValue(Y);
  const opts = yearSel(page).locator("option");
  await expect(opts).toHaveCount(101);
  await expect(opts.first()).toHaveText("2000");
  await expect(opts.last()).toHaveText("2100");
  const entryBefore = (await spendBtn(page).innerText()).trim();
  const pieBefore = (await pieBtn(page).innerText()).trim();
  await pickYear(page, "2025");
  expect((await spendBtn(page).innerText()).trim()).toBe(entryBefore);
  expect((await pieBtn(page).innerText()).trim()).toBe(pieBefore);
  await expect(yearSel(page)).toHaveValue("2025");
  await choose(spendBtn(page), spendDlg(page), "Jan 2024");
  await choose(pieBtn(page), pieDlg(page), "Feb 2024");
  expect(entryBefore).not.toBe((await spendBtn(page).innerText()).trim());
  expect(pieBefore).not.toBe((await pieBtn(page).innerText()).trim());
  await expect(yearSel(page)).toHaveValue("2025");
  await context.close();
});

test("E2E-07: twelve months, stacked segments, year totals and the income line", async ({ browser, request }) => {
  dbReset();
  await seedIncome(request, 5000);
  await seedSub(request, "Netflix", 100);
  const v = await seedCard(request, "Visa");
  await putAmount(request, v, "2026-03", 1200);
  await putAmount(request, v, "2026-07", 5500);
  await putAmount(request, "cash", "2026-03", 300);
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await pickYear(page, "2026");
  await showAllMonths(page);
  const items = amountsOf(page).getByRole("listitem");
  await expect(items).toHaveCount(12);
  await expect(items.nth(0)).toHaveText("January: Subscriptions SGD 100.00");
  await expect(items.nth(2)).toHaveText("March: Subscriptions SGD 100.00, Visa SGD 1,200.00, Cash SGD 300.00");
  await expect(items.nth(6)).toHaveText("July: Subscriptions SGD 100.00, Visa SGD 5,500.00");
  await expect(items.nth(11)).toHaveText(/^December:/);
  await expect(sourcesOf(page).getByRole("listitem")).toHaveText([
    "Subscriptions: SGD 1,200.00 for the year",
    "Visa: SGD 6,700.00 for the year",
    "Cash: SGD 300.00 for the year",
  ]);
  await expect(panelOf(page)).toContainText("Income line: SGD 5,000.00");
  await expect(chartOf(page)).toBeVisible();
  await expect(refLines(page)).toHaveCount(1);
  await expect(page.locator(".recharts-bar-rectangle").first()).toBeVisible();
  const tops = await page.locator(".recharts-bar-rectangle").evaluateAll((els) => els.map((e) => e.getBoundingClientRect().top));
  const lineBox = await refLines(page).locator("line").first().boundingBox();
  expect(lineBox).not.toBeNull();
  expect(Math.min(...tops)).toBeLessThan(lineBox!.y);
  expect(await panelOf(page).innerText()).not.toContain("over your income");
  await expect(tagPanel(page)).toContainText("Left over");
  expect(await tagPanel(page).innerText()).not.toContain("Visa");
  await expect(pieGroup(page)).toContainText("Visa: Not recorded");
  expect(await pieGroup(page).innerText()).not.toContain("Income line");
  await context.close();
});

test("E2E-08: a year with nothing recorded shows subscriptions and Not recorded", async ({ browser, request }) => {
  dbReset();
  await seedIncome(request, 5000);
  await seedSub(request, "Netflix", 100);
  const v = await seedCard(request, "Visa");
  await putAmount(request, v, "2026-03", 1200);
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await pickYear(page, "2025");
  await showAllMonths(page);
  await expect(amountsOf(page).getByRole("listitem")).toHaveText(MONTHS.map((m) => `${m}: Subscriptions SGD 100.00`));
  await expect(sourcesOf(page).getByRole("listitem")).toHaveText([
    "Subscriptions: SGD 1,200.00 for the year",
    "Visa: Not recorded",
    "Cash: Not recorded",
  ]);
  await expect(chartOf(page)).toBeVisible();
  await context.close();
});

test("E2E-09: another currency is named, not drawn", async ({ browser, request }) => {
  dbReset();
  await seedIncome(request, 5000);
  await seedCard(request, "Visa");
  const a = await seedCard(request, "Amex", "USD");
  await putAmount(request, a, "2026-03", 400);
  await seedSub(request, "Netflix", 100);
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await pickYear(page, "2026");
  await expect(panelOf(page)).toContainText("Amex is not included because it is not in SGD");
  await showAllMonths(page);
  await expect(amountsOf(page).getByRole("listitem").nth(2)).toHaveText("March: Subscriptions SGD 100.00");
  for (const list of [amountsOf(page), sourcesOf(page)]) {
    const t = await list.innerText();
    expect(t).not.toContain("Amex");
    expect(t).not.toContain("USD");
  }
  await context.close();
});

test("E2E-10: no income and an unreadable income have no income line", async ({ browser, request }) => {
  dbReset();
  const v = await seedCard(request, "Visa");
  await putAmount(request, v, "2026-03", 200);
  const one = await newOwnerContext(browser, 1280);
  await openDesk(one.page);
  await pickYear(one.page, "2026");
  await showAllMonths(one.page);
  await expect(amountsOf(one.page).getByRole("listitem").nth(2)).toHaveText("March: Visa SGD 200.00");
  await expect(panelOf(one.page)).toContainText("Income is not set");
  await expect(chartOf(one.page)).toBeVisible();
  await expect(refLines(one.page)).toHaveCount(0);
  expect(await panelOf(one.page).innerText()).not.toContain("Income line");
  await one.context.close();

  dbReset();
  await seedIncome(request, 5000);
  const v2 = await seedCard(request, "Visa");
  await putAmount(request, v2, "2026-03", 200);
  dbSetFlag("subscriptionIncomeUnreachable");
  const two = await newOwnerContext(browser, 1280);
  await openDesk(two.page);
  await pickYear(two.page, "2026");
  await expect(panelOf(two.page)).toContainText("Left over is not shown because your income could not be loaded");
  await expect(refLines(two.page)).toHaveCount(0);
  expect(await panelOf(two.page).innerText()).not.toContain("Income line");
  await expect(chartOf(two.page)).toBeVisible();
  await two.context.close();
});

test("E2E-11: unreadable spending shows one note and no chart of zeros", async ({ browser, request }) => {
  dbReset();
  await seedIncome(request, 5000);
  await seedSub(request, "Netflix", 100);
  await seedCard(request, "Visa");
  dbSetFlag("spendingUnreachable");
  const { context, page } = await newOwnerContext(browser, 1280);
  await page.goto(PANEL);
  await btn(adminMenu(page), "Subscriptions").click();
  await expect(panelOf(page)).toContainText("The spending could not be loaded.");
  await expect(chartOf(page)).toHaveCount(0);
  await expect(panelOf(page).locator(".recharts-bar-rectangle")).toHaveCount(0);
  await expect(amountsOf(page)).toHaveCount(0);
  await expect(sourcesOf(page)).toHaveCount(0);
  const text = await panelOf(page).innerText();
  expect(text).not.toContain("SGD 0.00");
  expect(text).not.toContain("Not recorded");
  await expect(yearSel(page)).toBeVisible();
  await context.close();
});

test("E2E-12: the chart code loads only when there is something to draw", async ({ browser, request }) => {
  dbReset();
  const record = (page: Page): (() => Promise<string[]>) => {
    const pending: Promise<string>[] = [];
    page.on("response", (res) => {
      const url = res.url();
      if (url.includes("/_next/static/") && url.split("?")[0].endsWith(".js")) pending.push(res.text().catch(() => ""));
    });
    return () => Promise.all(pending);
  };
  const first = await newOwnerContext(browser, 1280);
  const texts = record(first.page);
  await openDesk(first.page);
  await expect(panelOf(first.page)).toContainText("Nothing to show for this year");
  await expect(panelOf(first.page)).toContainText("Income is not set");
  await expect(chartOf(first.page)).toHaveCount(0);
  await first.page.waitForTimeout(500);
  for (const t of await texts()) expect(t).not.toContain("recharts-wrapper");
  await first.context.close();

  dbReset();
  await seedIncome(request, 5000);
  const second = await newOwnerContext(browser, 1280);
  await openDesk(second.page);
  await expect(chartOf(second.page)).toBeVisible();
  await expect(refLines(second.page)).toHaveCount(1);
  await showAllMonths(second.page);
  await expect(amountsOf(second.page).getByRole("listitem")).toHaveText(MONTHS.map((m) => `${m}: Nothing recorded`));
  expect(await panelOf(second.page).innerText()).not.toContain("Nothing to show for this year");
  await second.context.close();
});

test("E2E-13: a saved amount and a deleted card redraw the chart without a reload", async ({ browser, request }) => {
  dbReset();
  await seedIncome(request, 5000);
  await seedSub(request, "Netflix", 100);
  const v = await seedCard(request, "Visa");
  await putAmount(request, v, "2026-03", 1200);
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await pickYear(page, "2026");
  await choose(spendBtn(page), spendDlg(page), "Jun 2026");
  await btn(spendArea(page), "Record amount for Cash").click();
  await page.getByRole("dialog", { name: "Amount for Cash", exact: true }).getByLabel("Amount for Cash", { exact: true }).fill("50");
  await btn(page.getByRole("dialog", { name: "Amount for Cash", exact: true }), "Save amount").click();
  await showAllMonths(page);
  await expect(amountsOf(page).getByRole("listitem").nth(5)).toHaveText("June: Subscriptions SGD 100.00, Cash SGD 50.00");
  await expect(sourcesOf(page)).toContainText("Cash: SGD 50.00 for the year");
  await btn(cardsArea(page), "Delete card Visa").click();
  const confirm = cardsArea(page).getByRole("group", { name: "Confirm card delete", exact: true });
  await btn(confirm, "Confirm delete card").click();
  await showAllMonths(page);
  await expect(amountsOf(page).getByRole("listitem").nth(2)).toHaveText("March: Subscriptions SGD 100.00");
  for (const list of [amountsOf(page), sourcesOf(page)]) expect(await list.innerText()).not.toContain("Visa");
  await context.close();
});

test("E2E-14: on a phone the panel fits in both themes with a long card name", async ({ browser, request }) => {
  dbReset();
  const longName = "Visa Everyday Rewards Platinum Card Of The Year";
  await seedIncome(request, 5000);
  await seedSub(request, "Netflix", 100);
  const v = await seedCard(request, longName);
  await putAmount(request, v, "2026-03", 1200);
  const { context, page } = await newOwnerContext(browser, 375, 800);
  await openPhone(page);
  await pickYear(page, "2026");
  for (const theme of ["light", "dark"] as const) {
    await toTheme(page, theme);
    await panelOf(page).scrollIntoViewIfNeeded();
    await expect(panelOf(page)).toBeVisible();
    await expect(yearSel(page)).toBeVisible();
    await expect(chartOf(page)).toBeVisible();
    await showAllMonths(page);
    await expect(amountsOf(page).getByRole("listitem")).toHaveCount(12);
    await expect(sourcesOf(page).getByRole("listitem")).toHaveCount(3);
    const fits = await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
    expect(fits).toBe(true);
    const box = await chartOf(page).boundingBox();
    expect(box).not.toBeNull();
    expect(box!.width).toBeLessThanOrEqual(375);
  }
  await context.close();
});

test("E2E-15: nothing of the chart reaches a public page or the publish status", async ({ browser, request }) => {
  dbReset();
  const h = await seedCard(request, "Hidden-Card-Zq");
  await putAmount(request, h, "2026-03", 7777.77);
  const owner = await ownerCookie();
  const secrets = ["Hidden-Card-Zq", "7,777.77", "7777.77", "Yearly spending", "recharts-wrapper"];
  for (const url of ["/", "/blog/", "/rss.xml", "/sitemap.xml"]) {
    const r = await send(request, null, "GET", url);
    for (const s of secrets) expect(r.text, url).not.toContain(s);
  }
  for (const url of ["/", "/blog/"]) {
    const html = (await send(request, null, "GET", url)).text;
    const srcs = [...html.matchAll(/src="(\/_next\/static\/[^"]+\.js[^"]*)"/g)].map((m) => m[1]);
    for (const src of srcs) {
      const body = (await send(request, null, "GET", src)).text;
      expect(body).not.toContain("Yearly spending");
      expect(body).not.toContain("recharts-wrapper");
    }
  }
  const status = await send(request, owner, "GET", "/api/admin/publish/status/");
  expect(status.status).toBe(200);
  for (const s of ["Hidden-Card-Zq", "spending", "Yearly"]) expect(status.text).not.toContain(s);
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await pickYear(page, "2026");
  await expect(sourcesOf(page)).toContainText("Hidden-Card-Zq");
  await context.close();
});

test("E2E-16 [guard]: the importer lists name the yearly chart and its lazy panel", () => {
  const A = "src/app/components/admin/";
  const walk = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
      const full = dir + "/" + e.name;
      return e.isDirectory() ? walk(full) : /\.(ts|tsx)$/.test(e.name) ? [full] : [];
    });
  const files = walk("src");
  const having = (needle: string): string[] => files.filter((f) => fs.readFileSync(f, "utf8").includes(needle)).sort();
  expect(having('from "recharts"')).toEqual([A + "BurndownChart.tsx", A + "MonthlyBudgetPie.tsx", A + "SubscriptionPie.tsx", A + "YearlySpendingBars.tsx"]);
  expect(having("next/dynamic")).toEqual([A + "BurndownPanel.tsx", A + "MonthlyBudget.tsx", A + "SubscriptionBudget.tsx", A + "YearlySpending.tsx"]);
  expect(having('import("./YearlySpendingBars")')).toEqual([A + "YearlySpending.tsx"]);
  const text = (f: string): string => fs.readFileSync(f, "utf8");
  for (const f of ["e2e/sprint-burndown.spec.ts", "e2e/subscription-tags-and-budget-acceptance.spec.ts", "e2e/subscription-tags-and-budget-design.spec.ts"]) {
    expect(text(f), f).toContain("YearlySpendingBars.tsx");
  }
  for (const f of ["e2e/sprint-burndown.spec.ts", "e2e/subscription-tags-and-budget-design.spec.ts"]) {
    expect(text(f), f).toContain("YearlySpending.tsx");
  }
});

test("E2E-17: the standing documents name the yearly bars and the importer rule", () => {
  const read = (p: string): string => fs.readFileSync(p, "utf8");
  const claude = read("CLAUDE.md");
  const sentences = claude.split(/(?<=\.)\s+/);
  const burndown = sentences.filter((s) => s.includes("BurndownChart.tsx"));
  expect(burndown.some((s) => s.includes("SubscriptionPie.tsx") && s.includes("MonthlyBudgetPie.tsx") && s.includes("YearlySpendingBars.tsx"))).toBe(true);
  expect(sentences.some((s) => s.includes("YearlySpending.tsx"))).toBe(true);
  expect(claude).toContain("buildYearBars");
  expect(claude).toContain("yearly spending bars");
  const ref = read("Reference.md");
  expect(ref).toContain("buildYearBars");
  expect(ref).toContain("YearlySpendingBars");
  const b1 = read("docs/requirements/subscription-tags-and-budget-design.md")
    .split("\n")
    .find((l) => l.startsWith("- B1:"));
  expect(b1).toBeTruthy();
  expect(b1).toContain("YearlySpendingBars.tsx");
  expect(b1).toContain("YearlySpending.tsx");
});
