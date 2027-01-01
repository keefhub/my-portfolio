import fs from "node:fs";
import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";

// The browser rows share one stand-in database file, so the tests run one after another.
test.describe.configure({ mode: "serial" });

// Plain Node imports of the figure modules, loaded by a computed path.
type Loose = { [key: string]: Loose } & ((...args: unknown[]) => Loose);
const load = (name: string): Promise<Loose> => import(`../src/lib/admin/${name}`);

type Row = { name: string; cents: number | null; share: number | null };
type Seg = { name: string; cents: number; key: string };
type Month = { month: string; name: string; segments: Seg[] };
type Pie = { rows: Row[]; slices: Row[]; totalCents: number; notes: Record<string, unknown>[] };
type Bars = { months: Month[]; sources: { key: string; yearCents: number | null }[]; notes: Record<string, unknown>[] };

const NOT_SET = { state: "not-set" } as const;
const visa = { id: "c1", name: "Visa", currency: "SGD" };
const netflix = { id: "s1", name: "Netflix", price: 20, currency: "SGD", period: "monthly", month: null };
const pay = (subscriptionId: string, payer: string) => ({ subscriptionId, payer });
const amt = (source: string, month: string, amount: number) => ({ source, month, amount });

async function pie(input: Record<string, unknown>): Promise<{ pie: Pie; lines: string[] }> {
  const f = await load("spendingFigures");
  const result = f.buildMonthPie(input) as unknown as Pie;
  const rowText = f.rowText as unknown as (row: Row, currency: string) => string;
  return { pie: result, lines: result.rows.map((r) => rowText(r, "SGD")) };
}
async function bars(input: Record<string, unknown>): Promise<Bars> {
  const f = await load("spendingFigures");
  return f.buildYearBars(input) as unknown as Bars;
}
async function monthLine(m: Month): Promise<string> {
  const f = await load("spendingFigures");
  return (f.monthLineText as unknown as (m: Month, c: string) => string)(m, "SGD");
}
const base = (over: Record<string, unknown> = {}) => ({
  subscriptions: [netflix],
  income: NOT_SET,
  cards: [visa],
  amounts: [amt("c1", "2026-06", 100)],
  month: "2026-06",
  payments: [pay("s1", "c1")],
  ...over,
});

test("E2E-01: chargeCents", async () => {
  const t = await load("subscriptionTotals");
  const c = t.chargeCents as unknown as (p: unknown, m: string) => number;
  const monthly = { price: 20, period: "monthly", month: null };
  const yearly = { price: 120, period: "yearly", month: 3 };
  expect([c(monthly, "2026-06"), c(monthly, "2026-01")]).toEqual([2000, 2000]);
  expect([c(yearly, "2026-03"), c(yearly, "2026-04"), c(yearly, "2027-03")]).toEqual([12000, 0, 12000]);
  expect(c({ price: 120, period: "yearly", month: null }, "2026-03")).toBe(0);
  expect(c({ price: 9.99, period: "monthly", month: null }, "2026-06")).toBe(999);
});

test("E2E-02: a card paying a subscription is reduced", async () => {
  const { pie: p, lines } = await pie(base());
  expect(lines).toContain("Subscriptions: SGD 20.00 (20%)");
  expect(lines).toContain("Visa: SGD 80.00 (80%)");
  expect(p.totalCents).toBe(10000);
  expect(p.slices.map((s) => [s.name, s.cents])).toEqual([["Subscriptions", 2000], ["Visa", 8000]]);
});

test("E2E-03: Cash paying a subscription is reduced", async () => {
  const { pie: p, lines } = await pie(
    base({ cards: [], amounts: [amt("cash", "2026-06", 50)], payments: [pay("s1", "cash")] }),
  );
  expect(lines).toContain("Subscriptions: SGD 20.00 (40%)");
  expect(lines).toContain("Cash: SGD 30.00 (60%)");
  expect(p.totalCents).toBe(5000);
});

test("E2E-04: a shortfall shows the payer as zero, never negative", async () => {
  const { pie: p, lines } = await pie(base({ amounts: [amt("c1", "2026-06", 10)] }));
  expect(lines).toContain("Subscriptions: SGD 20.00 (100%)");
  expect(lines).toContain("Visa: SGD 0.00 (0%)");
  const row = p.rows.find((r) => r.name === "Visa");
  expect(row?.cents).toBe(0);
  expect(row?.share).toBe(0);
  expect([...p.rows, ...p.slices].every((r) => (r.cents ?? 0) >= 0)).toBe(true);
  expect(p.slices.map((s) => s.name)).toEqual(["Subscriptions"]);
  expect(p.totalCents).toBe(2000);
});

test("E2E-05: the year bars show the zero payer", async () => {
  const b = await bars({
    subscriptions: [netflix],
    income: NOT_SET,
    cards: [visa],
    amounts: [amt("c1", "2026-06", 10)],
    year: 2026,
    payments: [pay("s1", "c1")],
  });
  const june = b.months[5];
  expect(june.segments.find((s) => s.name === "Visa")?.cents).toBe(0);
  expect(june.segments.find((s) => s.name === "Subscriptions")?.cents).toBe(2000);
  expect(await monthLine(june)).toBe("June: Subscriptions SGD 20.00, Visa SGD 0.00");
  expect(b.months.every((m) => m.segments.every((s) => s.cents >= 0))).toBe(true);
  expect(b.sources.find((s) => s.key === "c1")?.yearCents).toBe(0);
});

test("E2E-06: no recorded amount stays Not recorded; no payments changes nothing", async () => {
  const first = await pie(base({ amounts: [] }));
  expect(first.lines).toContain("Subscriptions: SGD 20.00 (100%)");
  expect(first.lines).toContain("Visa: Not recorded");
  expect(first.pie.slices.map((s) => s.name)).toEqual(["Subscriptions"]);
  const second = await pie(base({ payments: [] }));
  expect(second.lines).toContain("Subscriptions: SGD 20.00 (17%)");
  expect(second.lines).toContain("Visa: SGD 100.00 (83%)");
});

test("E2E-07: two subscriptions on one card", async () => {
  const spotify = { id: "s2", name: "Spotify", price: 15, currency: "SGD", period: "monthly", month: null };
  const { lines } = await pie(
    base({ subscriptions: [netflix, spotify], payments: [pay("s1", "c1"), pay("s2", "c1")] }),
  );
  expect(lines).toContain("Subscriptions: SGD 35.00 (35%)");
  expect(lines).toContain("Visa: SGD 65.00 (65%)");
});

test("E2E-08: a yearly subscription is taken off in its renewal month only", async () => {
  const domain = { id: "s1", name: "Domain", price: 120, currency: "SGD", period: "yearly", month: 3 };
  const b = await bars({
    subscriptions: [domain],
    income: NOT_SET,
    cards: [visa],
    amounts: [amt("c1", "2026-03", 300), amt("c1", "2026-04", 300)],
    year: 2026,
    payments: [pay("s1", "c1")],
  });
  expect(await monthLine(b.months[2])).toBe("March: Subscriptions SGD 10.00, Visa SGD 180.00");
  expect(await monthLine(b.months[3])).toBe("April: Subscriptions SGD 10.00, Visa SGD 300.00");
  expect(await monthLine(b.months[0])).toBe("January: Subscriptions SGD 10.00");
});

test("E2E-09: unreadable payments take nothing off and add a note", async () => {
  const f = await load("spendingFigures");
  const text = f.noteText as unknown as (n: unknown) => string;
  const failed = { kind: "payments-unreadable" };
  const p1 = await pie(base({ payments: null, paymentsFailed: true }));
  expect(p1.lines).toContain("Visa: SGD 100.00 (83%)");
  expect(p1.pie.notes).toContainEqual(failed);
  expect(text(failed)).toBe("The payments could not be loaded, so nothing is taken off a card or Cash.");
  const b1 = await bars({
    subscriptions: [netflix], income: NOT_SET, cards: [visa], amounts: [amt("c1", "2026-06", 100)],
    year: 2026, payments: null, paymentsFailed: true,
  });
  expect(b1.notes).toContainEqual(failed);
  const p2 = await pie(base({ payments: null }));
  const p3 = await pie(base({ payments: undefined }));
  for (const p of [p2, p3]) {
    expect(p.lines).toContain("Visa: SGD 100.00 (83%)");
    expect(p.pie.notes).not.toContainEqual(failed);
  }
});

test("E2E-10: a subscription of another currency takes nothing off Cash", async () => {
  const hosting = { id: "s1", name: "Hosting", price: 20, currency: "USD", period: "monthly", month: null };
  const { pie: p, lines } = await pie(
    base({ subscriptions: [hosting], cards: [], amounts: [amt("cash", "2026-06", 50)], payments: [pay("s1", "cash")] }),
  );
  expect(lines).toContain("Cash: SGD 50.00 (100%)");
  expect(p.notes).toContainEqual({ kind: "not-included", name: "Hosting", currency: "SGD" });
});

test("E2E-11: Left over and over-income follow the reduced spend", async () => {
  const a = await pie(base({ income: { state: "set", cents: 20000, currency: "SGD" } }));
  expect(a.lines).toContain("Left over: SGD 100.00 (50%)");
  expect(a.pie.totalCents).toBe(20000);
  const b = await pie(base({ income: { state: "set", cents: 5000, currency: "SGD" } }));
  expect(b.pie.notes).toContainEqual({ kind: "over-income", currency: "SGD", cents: 5000 });
});

// ---- Browser rows (Step 2) ----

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
function dbUnsetFlag(key: string): void {
  const c = readDb();
  delete c[key];
  fs.writeFileSync(DB_FILE, JSON.stringify(c));
}
test.afterEach(() => {
  if (DB_FILE !== "" && fs.existsSync(DB_FILE)) {
    dbUnsetFlag("subscriptionPaymentsUnreachable");
    dbUnsetFlag("spendingUnreachable");
    dbUnsetFlag("unreachable");
  }
});

async function send(request: APIRequestContext, method: string, url: string, data?: unknown): Promise<{ status: number; json: unknown }> {
  const headers: Record<string, string> = { cookie: SESSION_COOKIE + "=" + (await ownerToken()) };
  if (data !== undefined) headers["content-type"] = "application/json";
  const res = await request.fetch(url, { method, headers, data: data === undefined ? undefined : JSON.stringify(data), maxRedirects: 0 });
  const text = await res.text();
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status(), json };
}
async function seedSub(request: APIRequestContext, name: string, price: number, period = "monthly", month: number | null = null): Promise<string> {
  const r = await send(request, "POST", SUBS_API, { name, price, currency: "SGD", period, day: 5, month });
  expect(r.status).toBe(200);
  return (r.json as { subscription: { id: string } }).subscription.id;
}
async function seedCard(request: APIRequestContext, name: string): Promise<string> {
  const r = await send(request, "POST", SUBS_API + "cards/", { name, currency: "SGD" });
  expect(r.status).toBe(200);
  return (r.json as { card: { id: string } }).card.id;
}
async function putAmount(request: APIRequestContext, source: string, month: string, amount: number): Promise<void> {
  expect((await send(request, "PUT", SUBS_API + "spending/", { source, month, amount })).status).toBe(200);
}
async function setPayer(request: APIRequestContext, subId: string, payer: string): Promise<void> {
  expect((await send(request, "PUT", `${SUBS_API}payment/?subscriptionId=${subId}`, { payer })).status).toBe(200);
}

async function newOwnerContext(browser: Browser): Promise<{ context: BrowserContext; page: Page }> {
  const base = String(test.info().project.use.baseURL ?? "http://localhost:3100");
  const context = await browser.newContext({ baseURL: base, viewport: { width: 1280, height: 900 } });
  await context.addCookies([{ name: SESSION_COOKIE, value: await ownerToken(), url: base }]);
  return { context, page: await context.newPage() };
}
const btn = (scope: Locator | Page, name: string): Locator => scope.getByRole("button", { name, exact: true });
const adminMenu = (page: Page): Locator => page.getByRole("navigation", { name: "Admin sections" });
const pieGroup = (page: Page): Locator => page.getByRole("group", { name: "Monthly budget", exact: true });
const pieItems = (page: Page): Locator => pieGroup(page).getByRole("list", { name: "Monthly budget amounts", exact: true }).getByRole("listitem");
const pieBtn = (page: Page): Locator => pieGroup(page).getByRole("button", { name: /^Budget month/ });
const pieDlg = (page: Page): Locator => page.getByRole("dialog", { name: "Choose a budget month", exact: true });
const yearGroup = (page: Page): Locator => page.getByRole("group", { name: "Yearly spending", exact: true });
async function showAllMonths(page: Page): Promise<void> {
  const toggle = page.getByRole("group", { name: "Yearly spending", exact: true }).getByRole("button", { name: "Show all months", exact: true });
  await expect(toggle).toBeVisible();
  if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
}
const yearItems = (page: Page): Locator => yearGroup(page).getByRole("list", { name: "Yearly spending amounts", exact: true }).getByRole("listitem");
const spendArea = (page: Page): Locator => page.getByRole("group", { name: "Monthly spending", exact: true });

async function openDesk(page: Page): Promise<void> {
  await page.goto(PANEL);
  await btn(adminMenu(page), "Subscriptions").click();
  await expect(spendArea(page)).toBeVisible();
}
async function chooseMonth(page: Page, label: string): Promise<void> {
  const dlg = pieDlg(page);
  await pieBtn(page).click();
  await expect(dlg).toBeVisible();
  const target = btn(dlg, label);
  const y = Number(label.split(" ")[1]);
  const heading = dlg.getByText(/^\d{4}$/).first();
  for (let i = 0; i < 130 && (await target.count()) === 0; i++) {
    const shown = Number((await heading.textContent()) ?? "0");
    await btn(dlg, y < shown ? "Previous year" : "Next year").click();
  }
  await target.click();
  await expect(dlg).toBeHidden();
  await expect(pieBtn(page)).toContainText(label);
}
async function seedJune(request: APIRequestContext, visaJune: number): Promise<string> {
  const v = await seedCard(request, "Visa");
  const n = await seedSub(request, "Netflix", 20);
  await setPayer(request, n, v);
  await putAmount(request, v, "2026-06", visaJune);
  return v;
}

test("E2E-12: the monthly pie takes the paid subscription off the card", async ({ browser, request }) => {
  dbReset();
  const v = await seedJune(request, 100);
  const { context, page } = await newOwnerContext(browser);
  await openDesk(page);
  await chooseMonth(page, "Jun 2026");
  await expect(pieItems(page).filter({ hasText: /^Subscriptions:/ })).toHaveText("Subscriptions: SGD 20.00 (20%)");
  await expect(pieItems(page).filter({ hasText: /^Visa:/ })).toHaveText("Visa: SGD 80.00 (80%)");
  await expect(pieGroup(page)).toContainText("Chart adds up to SGD 100.00");
  await putAmount(request, v, "2026-06", 10);
  await openDesk(page);
  await chooseMonth(page, "Jun 2026");
  await expect(pieItems(page).filter({ hasText: /^Visa:/ })).toHaveText("Visa: SGD 0.00 (0%)");
  await expect(pieItems(page).filter({ hasText: /^Subscriptions:/ })).toHaveText("Subscriptions: SGD 20.00 (100%)");
  await context.close();
});

test("E2E-13: the yearly bars take a yearly subscription off in its renewal month only", async ({ browser, request }) => {
  dbReset();
  const v = await seedCard(request, "Visa");
  const domain = await seedSub(request, "Domain", 120, "yearly", 3);
  const netflixId = await seedSub(request, "Netflix", 20);
  await setPayer(request, domain, v);
  await setPayer(request, netflixId, v);
  await putAmount(request, v, "2026-03", 300);
  await putAmount(request, v, "2026-04", 300);
  await putAmount(request, v, "2026-06", 10);
  const { context, page } = await newOwnerContext(browser);
  await openDesk(page);
  const sel = yearGroup(page).getByLabel("Chart year", { exact: true });
  await expect(sel).toBeVisible();
  await sel.selectOption({ label: "2026" });
  await expect(sel).toHaveValue("2026");
  await showAllMonths(page);
  await expect(yearItems(page).filter({ hasText: /^March:/ })).toHaveText("March: Subscriptions SGD 30.00, Visa SGD 160.00");
  await expect(yearItems(page).filter({ hasText: /^April:/ })).toHaveText("April: Subscriptions SGD 30.00, Visa SGD 280.00");
  await expect(yearItems(page).filter({ hasText: /^June:/ })).toHaveText("June: Subscriptions SGD 30.00, Visa SGD 0.00");
  await context.close();
});

test("E2E-14 [guard]: the monthly totals and the spend by tag do not change", async ({ browser, request }) => {
  dbReset();
  await seedJune(request, 100);
  const { context, page } = await newOwnerContext(browser);
  await openDesk(page);
  await expect(page.getByRole("list", { name: "Monthly totals", exact: true }).getByRole("listitem").filter({ hasText: "SGD 20.00" })).toHaveText("SGD 20.00");
  await expect(page.getByRole("group", { name: "Spend by tag", exact: true }).getByRole("listitem").filter({ hasText: "SGD 20.00" }).first()).toBeVisible();
  await context.close();
});

test("E2E-15: unreadable payments take nothing off, and Try again restores the figures", async ({ browser, request }) => {
  dbReset();
  await seedJune(request, 100);
  dbSetFlag("subscriptionPaymentsUnreachable");
  const { context, page } = await newOwnerContext(browser);
  await openDesk(page);
  await chooseMonth(page, "Jun 2026");
  const note = "The payments could not be loaded, so nothing is taken off a card or Cash.";
  await expect(pieItems(page).filter({ hasText: /^Subscriptions:/ })).toHaveText("Subscriptions: SGD 20.00 (17%)");
  await expect(pieItems(page).filter({ hasText: /^Visa:/ })).toHaveText("Visa: SGD 100.00 (83%)");
  await expect(pieGroup(page)).toContainText(note);
  dbUnsetFlag("subscriptionPaymentsUnreachable");
  await btn(page.getByRole("group", { name: "Payments", exact: true }), "Try again").click();
  await expect(pieItems(page).filter({ hasText: /^Visa:/ })).toHaveText("Visa: SGD 80.00 (80%)");
  await expect(pieGroup(page)).not.toContainText(note);
  await context.close();
});
