import fs from "node:fs";
import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";

// Plain Node imports of the figure modules, loaded by a computed path.
type Loose = { [key: string]: Loose } & ((...args: unknown[]) => Loose);
const load = (name: string): Promise<Loose> => import(`../src/lib/admin/${name}`);

type Row = { name: string; kind: string; cents: number | null; share: number | null };
type Seg = { name: string; cents: number; key: string };
type Month = { month: string; name: string; segments: Seg[] };
type Pie = { rows: Row[]; slices: Row[]; totalCents: number; notes: Record<string, unknown>[] };
type Bars = { months: Month[]; sources: { key: string; yearCents: number | null }[]; notes: Record<string, unknown>[] };

const NOT_SET = { state: "not-set" } as const;
const visa = { id: "c1", name: "Visa", currency: "SGD" };
const amex = { id: "c2", name: "Amex", currency: "USD" };
const netflix = { id: "s1", name: "Netflix", price: 20, currency: "SGD", period: "monthly", month: null };
const amt = (source: string, month: string, amount: number) => ({ source, month, amount });
const off = (id: string, source: string, month: string, amount: number) => ({ id, note: "Friend", amount, source, month });

async function pie(input: Record<string, unknown>): Promise<{ pie: Pie; lines: string[] }> {
  const f = await load("spendingFigures");
  const result = f.buildMonthPie({ subscriptions: [], income: NOT_SET, cards: [visa], month: "2026-06", ...input }) as unknown as Pie;
  const rowText = f.rowText as unknown as (row: Row, currency: string) => string;
  return { pie: result, lines: result.rows.map((r) => rowText(r, "SGD")) };
}
async function bars(input: Record<string, unknown>): Promise<{ bars: Bars; lines: string[] }> {
  const f = await load("spendingFigures");
  const result = f.buildYearBars({ subscriptions: [], income: NOT_SET, cards: [visa], year: 2026, ...input }) as unknown as Bars;
  const text = f.monthLineText as unknown as (m: Month, c: string) => string;
  return { bars: result, lines: result.months.map((m) => text(m, "SGD")) };
}
const june = (lines: string[]) => lines[5];

test("E2E-01: pie lowered", async () => {
  const amounts = [amt("c1", "2026-06", 300)];
  const { pie: p, lines } = await pie({ amounts, offsets: [off("o1", "c1", "2026-06", 80)] });
  expect(lines).toContain("Visa: SGD 220.00 (100%)");
  expect(p.slices.map((s) => [s.name, s.cents])).toEqual([["Visa", 22000]]);
  expect(amounts[0].amount).toBe(300);
});

test("E2E-02: bars lowered", async () => {
  const { bars: b, lines } = await bars({
    amounts: [amt("c1", "2026-06", 300)],
    offsets: [off("o1", "c1", "2026-06", 80)],
  });
  expect(june(lines)).toBe("June: Visa SGD 220.00");
  expect(b.sources.find((s) => s.key === "c1")?.yearCents).toBe(22000);
});

test("E2E-03: several offsets", async () => {
  const { lines } = await pie({
    amounts: [amt("c1", "2026-06", 300)],
    offsets: [off("o1", "c1", "2026-06", 80), off("o2", "c1", "2026-06", 50)],
  });
  expect(lines).toContain("Visa: SGD 170.00 (100%)");
});

test("E2E-04: larger than the bill", async () => {
  const input = { amounts: [amt("c1", "2026-06", 100)], offsets: [off("o1", "c1", "2026-06", 150)] };
  const { pie: p, lines } = await pie(input);
  expect(lines).toContain("Visa: SGD 0.00 (0%)");
  const row = p.rows.find((r) => r.name === "Visa");
  expect(row?.cents).toBe(0);
  expect(row?.share).toBe(0);
  expect(p.slices.map((s) => s.name)).not.toContain("Visa");
  expect([...p.rows, ...p.slices].every((r) => (r.cents ?? 0) >= 0)).toBe(true);
  expect(p.notes).toContainEqual({ kind: "nothing-to-show" });
  const { bars: b, lines: bl } = await bars(input);
  expect(june(bl)).toBe("June: Visa SGD 0.00");
  expect(b.sources.find((s) => s.key === "c1")?.yearCents).toBe(0);
  expect(b.months.every((m) => m.segments.every((s) => s.cents >= 0))).toBe(true);
});

test("E2E-05: other card and month unchanged", async () => {
  const { lines } = await bars({
    amounts: [amt("c1", "2026-06", 300), amt("c1", "2026-07", 300), amt("cash", "2026-06", 200)],
    offsets: [off("o1", "c1", "2026-06", 80)],
  });
  expect(june(lines)).toBe("June: Visa SGD 220.00, Cash SGD 200.00");
  expect(lines[6]).toBe("July: Visa SGD 300.00");
});

test("E2E-06: Cash offset, other month", async () => {
  const { lines } = await pie({
    amounts: [amt("cash", "2026-06", 200), amt("c1", "2026-06", 300)],
    offsets: [off("o1", "cash", "2026-06", 50), off("o2", "cash", "2026-05", 70)],
  });
  expect(lines).toContain("Cash: SGD 150.00 (33%)");
  expect(lines).toContain("Visa: SGD 300.00 (67%)");
});

test("E2E-07: offset and paid subscription", async () => {
  const { pie: p, lines } = await pie({
    subscriptions: [netflix],
    amounts: [amt("c1", "2026-06", 300)],
    payments: [{ subscriptionId: "s1", payer: "c1" }],
    offsets: [off("o1", "c1", "2026-06", 80)],
  });
  expect(lines).toContain("Subscriptions: SGD 20.00 (9%)");
  expect(lines).toContain("Visa: SGD 200.00 (91%)");
  expect(p.totalCents).toBe(22000);
});

test("E2E-08 [guard]: other currency", async () => {
  const f = await load("spendingFigures");
  const input = {
    income: { state: "set", cents: 100000, currency: "SGD" },
    cards: [visa, amex],
    amounts: [amt("c2", "2026-06", 300)],
    offsets: [off("o1", "c2", "2026-06", 80)],
  };
  const { pie: p } = await pie(input);
  const { bars: b } = await bars(input);
  expect(p.slices.map((s) => s.name)).not.toContain("Amex");
  expect(b.months.flatMap((m) => m.segments).map((s) => s.name)).not.toContain("Amex");
  const text = f.noteText as unknown as (n: unknown) => string;
  expect(p.notes.map(text)).toContain("Amex is not included because it is not in SGD");
  expect(b.notes.map(text)).toContain("Amex is not included because it is not in SGD");
});

test("E2E-09 [guard]: no recorded amount", async () => {
  const input = { amounts: [], offsets: [off("o1", "c1", "2026-06", 80)] };
  const { pie: p, lines } = await pie(input);
  expect(lines).toContain("Visa: Not recorded");
  expect(p.slices.map((s) => s.name)).not.toContain("Visa");
  const { lines: bl, bars: b } = await bars(input);
  expect(june(bl)).toBe("June: Nothing recorded");
  expect(b.months[5].segments.map((s) => s.name)).not.toContain("Visa");
});

test("E2E-10: Left over follows", async () => {
  const data = { amounts: [amt("c1", "2026-06", 300)], offsets: [off("o1", "c1", "2026-06", 80)] };
  const a = await pie({ ...data, income: { state: "set", cents: 40000, currency: "SGD" } });
  expect(a.pie.slices.find((s) => s.kind === "left-over")?.cents).toBe(18000);
  expect(a.pie.notes.some((n) => n.kind === "over-income")).toBe(false);
  const b = await pie({ ...data, income: { state: "set", cents: 20000, currency: "SGD" } });
  expect(b.pie.notes).toContainEqual({ kind: "over-income", currency: "SGD", cents: 2000 });
  expect(b.pie.slices.some((s) => s.kind === "left-over")).toBe(false);
});

test("E2E-11: unreadable offsets", async () => {
  const f = await load("spendingFigures");
  const text = f.noteText as unknown as (n: unknown) => string;
  const flag = { kind: "offsets-unreadable" };
  const amounts = [amt("c1", "2026-06", 300)];
  const p = await pie({ amounts, offsets: null, offsetsFailed: true });
  expect(p.lines).toContain("Visa: SGD 300.00 (100%)");
  expect(p.pie.notes).toContainEqual(flag);
  expect(text(flag)).toBe("The repayments could not be loaded, so nothing is taken off a card or Cash.");
  const b = await bars({ amounts, offsets: null, offsetsFailed: true });
  expect(june(b.lines)).toBe("June: Visa SGD 300.00");
  expect(b.bars.notes).toContainEqual(flag);
  for (const extra of [{ offsets: null }, {}, { offsets: [] }]) {
    const q = await pie({ amounts, ...extra });
    expect(q.lines).toContain("Visa: SGD 300.00 (100%)");
    expect(q.pie.notes).not.toContainEqual(flag);
    const r = await bars({ amounts, ...extra });
    expect(r.bars.notes).not.toContainEqual(flag);
  }
});

// ---- Browser (Step 2) ----

test.describe.configure({ mode: "default" });
const PREFIX = "stand-in:";
const DB_FILE = (process.env.POSTGRES_URL ?? "").startsWith(PREFIX) ? (process.env.POSTGRES_URL ?? "").slice(PREFIX.length) : "";
const COOKIE = "authjs.session-token";
const PANEL = "/bright-warm-greenhouse/";
const SUBS = "/api/admin/subscriptions/";
const ownerToken = (): Promise<string> =>
  encode({
    token: { sub: "owner-1", email: process.env.ADMIN_EMAIL ?? "", name: "Owner Test", emailVerified: true },
    secret: process.env.AUTH_SECRET ?? "",
    salt: COOKIE,
    maxAge: 3600,
  });
function dbReset(): void {
  expect(DB_FILE).not.toBe("");
  fs.rmSync(DB_FILE, { force: true });
}
async function api(request: APIRequestContext, method: string, url: string, data?: unknown): Promise<{ status: number; json: unknown }> {
  const headers: Record<string, string> = { cookie: COOKIE + "=" + (await ownerToken()) };
  if (data !== undefined) headers["content-type"] = "application/json";
  const res = await request.fetch(url, { method, headers, data: data === undefined ? undefined : JSON.stringify(data), maxRedirects: 0 });
  let json: unknown = null;
  try {
    json = JSON.parse(await res.text());
  } catch {
    json = null;
  }
  return { status: res.status(), json };
}
async function newOwnerContext(browser: Browser): Promise<{ context: BrowserContext; page: Page }> {
  const base = String(test.info().project.use.baseURL ?? "http://localhost:3100");
  const context = await browser.newContext({ baseURL: base, viewport: { width: 1280, height: 900 } });
  await context.addCookies([{ name: COOKIE, value: await ownerToken(), url: base }]);
  return { context, page: await context.newPage() };
}
const btn = (scope: Locator | Page, name: string): Locator => scope.getByRole("button", { name, exact: true });
const grp = (page: Page, name: string): Locator => page.getByRole("group", { name, exact: true });
const pieItems = (page: Page): Locator => grp(page, "Monthly budget").getByRole("list", { name: "Monthly budget amounts", exact: true }).getByRole("listitem");
async function showAllMonths(page: Page): Promise<void> {
  const toggle = page.getByRole("group", { name: "Yearly spending", exact: true }).getByRole("button", { name: "Show all months", exact: true });
  await expect(toggle).toBeVisible();
  if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
}
const yearItems = (page: Page): Locator => grp(page, "Yearly spending").getByRole("list", { name: "Yearly spending amounts", exact: true }).getByRole("listitem");

async function pickMonth(page: Page, trigger: Locator, dialogName: string, label: string): Promise<void> {
  const dlg = page.getByRole("dialog", { name: dialogName, exact: true });
  await trigger.click();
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
  await expect(trigger).toContainText(label);
}
const pieMonth = (page: Page): Promise<void> =>
  pickMonth(page, grp(page, "Monthly budget").getByRole("button", { name: /^Budget month/ }), "Choose a budget month", "Jun 2026");
const spendMonth = (page: Page): Promise<void> =>
  pickMonth(page, grp(page, "Monthly spending").getByRole("button", { name: /^Spending month/ }), "Choose a spending month", "Jun 2026");
async function openDesk(page: Page): Promise<void> {
  await page.goto(PANEL);
  await btn(page.getByRole("navigation", { name: "Admin sections" }), "Subscriptions").click();
  await expect(grp(page, "Monthly spending")).toBeVisible();
}
async function seedVisa(request: APIRequestContext): Promise<string> {
  const c = await api(request, "POST", SUBS + "cards/", { name: "Visa", currency: "SGD" });
  expect(c.status).toBe(200);
  const id = (c.json as { card: { id: string } }).card.id;
  expect((await api(request, "PUT", SUBS + "spending/", { source: id, month: "2026-06", amount: 300 })).status).toBe(200);
  const o = await api(request, "POST", SUBS + "spending-offsets/", { note: "Ann, dinner", amount: 80, source: id, month: "2026-06" });
  expect(o.status).toBe(200);
  return id;
}

test("E2E-12: the monthly pie takes the repayment off the card and follows a delete", async ({ browser, request }) => {
  dbReset();
  await seedVisa(request);
  const { context, page } = await newOwnerContext(browser);
  await openDesk(page);
  await pieMonth(page);
  await expect(pieItems(page).filter({ hasText: /^Visa:/ })).toHaveText("Visa: SGD 220.00 (100%)");
  await spendMonth(page);
  await expect(grp(page, "Monthly spending").getByRole("listitem").filter({ hasText: "Visa" })).toContainText("SGD 300.00");
  const repay = grp(page, "Repayments");
  await btn(repay, "Delete repayment Ann, dinner").click();
  await btn(repay, "Confirm delete repayment").click();
  await expect(repay.getByRole("status").filter({ hasText: "Repayment deleted" })).toBeVisible();
  await expect(pieItems(page).filter({ hasText: /^Visa:/ })).toHaveText("Visa: SGD 300.00 (100%)");
  await context.close();
});

test("E2E-13: the yearly bars take the repayment off the card's month only", async ({ browser, request }) => {
  dbReset();
  const id = await seedVisa(request);
  expect((await api(request, "PUT", SUBS + "spending/", { source: id, month: "2026-07", amount: 300 })).status).toBe(200);
  expect((await api(request, "PUT", SUBS + "spending/", { source: "cash", month: "2026-06", amount: 200 })).status).toBe(200);
  const { context, page } = await newOwnerContext(browser);
  await openDesk(page);
  const sel = grp(page, "Yearly spending").getByLabel("Chart year", { exact: true });
  await expect(sel).toBeVisible();
  await sel.selectOption({ label: "2026" });
  await expect(sel).toHaveValue("2026");
  await showAllMonths(page);
  await expect(yearItems(page).filter({ hasText: /^June:/ })).toHaveText("June: Visa SGD 220.00, Cash SGD 200.00");
  await expect(yearItems(page).filter({ hasText: /^July:/ })).toHaveText("July: Visa SGD 300.00");
  await context.close();
});

test("E2E-14 [guard]: the monthly totals and the spend by tag do not change", async ({ browser, request }) => {
  dbReset();
  await seedVisa(request);
  expect((await api(request, "POST", SUBS, { name: "Netflix", price: 20, currency: "SGD", period: "monthly", day: 5, month: null })).status).toBe(200);
  const { context, page } = await newOwnerContext(browser);
  await openDesk(page);
  await expect(page.getByRole("list", { name: "Monthly totals", exact: true }).getByRole("listitem").filter({ hasText: "SGD 20.00" })).toHaveText("SGD 20.00");
  await expect(grp(page, "Spend by tag").getByRole("listitem").filter({ hasText: "SGD 20.00" }).first()).toBeVisible();
  await context.close();
});

test("E2E-15: unreadable repayments take nothing off, and Try again restores the figures", async ({ browser, request }) => {
  dbReset();
  await seedVisa(request);
  const { context, page } = await newOwnerContext(browser);
  let failing = true;
  await page.route("**/api/admin/subscriptions/spending-offsets/**", async (route) => {
    if (route.request().method() === "GET" && failing) return route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "unavailable" }) });
    return route.continue();
  });
  await openDesk(page);
  await pieMonth(page);
  const note = "The repayments could not be loaded, so nothing is taken off a card or Cash.";
  await expect(pieItems(page).filter({ hasText: /^Visa:/ })).toHaveText("Visa: SGD 300.00 (100%)");
  await expect(grp(page, "Monthly budget")).toContainText(note);
  await expect(grp(page, "Repayments")).toContainText("The repayments could not be loaded.");
  failing = false;
  await btn(grp(page, "Repayments"), "Try again").click();
  await expect(pieItems(page).filter({ hasText: /^Visa:/ })).toHaveText("Visa: SGD 220.00 (100%)");
  await expect(grp(page, "Monthly budget")).not.toContainText(note);
  await context.close();
});
