import fs from "node:fs";
import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";

// Loaded by a computed path so the file type-checks before the module exports exist.
type Loose = { [key: string]: Loose } & ((...args: unknown[]) => Loose);
const load = (name: string): Promise<Loose> => import(`../src/lib/admin/${name}`);

type Income = { state: "set"; cents: number; currency: string } | { state: "not-set" } | { state: "failed" };
type Amt = { source: string; month: string; amount: number };
type Detail = {
  name: string;
  segments: unknown[];
  totalCents: number;
  incomeCents: number | null;
  leftOverCents: number | null;
  recorded: boolean;
};

async function bars(input: {
  subscriptions?: { name: string; price: number; currency: string; period: string }[];
  income?: Income;
  cards?: { id: string; name: string; currency: string }[] | null;
  amounts: Amt[] | null;
  year?: number;
}) {
  const figures = await load("spendingFigures");
  return figures.buildYearBars({
    subscriptions: [],
    income: { state: "not-set" },
    cards: [],
    year: 2026,
    ...input,
  }) as unknown as { year: number; months: { recorded: boolean }[] };
}

const cash = (month: string, amount: number): Amt => ({ source: "cash", month, amount });

test("E2E-01: the yearly chart opens on the right month", async () => {
  const figures = await load("spendingFigures");
  const open = (b: unknown, current: string) => figures.openingMonthIndex(b as never, current as never) as unknown as number;

  const all = await bars({ amounts: [cash("2026-03", 10), cash("2026-06", 10), cash("2026-12", 10)] });
  expect(open(all, "2026-12")).toBe(11);

  const two = await bars({ amounts: [cash("2026-03", 10), cash("2026-06", 10)] });
  expect(open(two, "2026-12")).toBe(5);

  expect(open(all, "2026-06")).toBe(5);

  const none = await bars({ amounts: [] });
  expect(open(none, "2026-12")).toBe(11);
  expect(open(none, "2027-03")).toBe(0);

  const unreadable = await bars({ cards: null, amounts: null });
  expect(unreadable.months.length).toBe(0);
  expect(open(unreadable, "2026-04")).toBe(3);
});

test("E2E-02: arrow keys move the chosen month and stop at the ends", async () => {
  const figures = await load("spendingFigures");
  const after = (i: number, key: string) => figures.monthIndexAfterKey(i as never, key as never) as unknown as number | null;
  expect(after(5, "ArrowRight")).toBe(6);
  expect(after(5, "ArrowDown")).toBe(6);
  expect(after(5, "ArrowLeft")).toBe(4);
  expect(after(5, "ArrowUp")).toBe(4);
  expect(after(0, "ArrowLeft")).toBe(0);
  expect(after(0, "ArrowUp")).toBe(0);
  expect(after(11, "ArrowRight")).toBe(11);
  expect(after(11, "ArrowDown")).toBe(11);
  expect(after(5, "Enter")).toBeNull();
});

test("E2E-03: a month with nothing recorded is told apart, and the detail figures", async () => {
  const figures = await load("spendingFigures");
  const income: Income = { state: "set", cents: 300000, currency: "SGD" };
  const subscriptions = [{ name: "Netflix", price: 15, currency: "SGD", period: "monthly" }];
  const detail = (b: unknown, i: number) => figures.yearMonthDetail(b as never, i as never) as unknown as Detail;

  const b = await bars({ subscriptions, income, amounts: [cash("2026-06", 20)] });
  expect(b.months[5].recorded).toBe(true);
  expect(b.months[3].recorded).toBe(false);
  const june = detail(b, 5);
  expect(june.totalCents).toBe(3500);
  expect(june.incomeCents).toBe(300000);
  expect(june.leftOverCents).toBe(296500);
  expect(june.recorded).toBe(true);
  expect(june.segments.length).toBe(2);
  expect(detail(b, 3).recorded).toBe(false);

  const over = await bars({ subscriptions, income, amounts: [cash("2026-06", 3515)] });
  const overJune = detail(over, 5);
  expect(overJune.totalCents).toBe(353000);
  expect(overJune.leftOverCents).toBe(-53000);
  expect(figures.detailLeftOverText("SGD" as never, -53000 as never) as unknown).toBe("Over income by SGD 530.00");
});

// ---- Browser tests (Step 2): the yearly chart's month choice ----

test.describe.configure({ mode: "serial" });
const DB_FILE = (process.env.POSTGRES_URL ?? "").startsWith("stand-in:") ? (process.env.POSTGRES_URL ?? "").slice("stand-in:".length) : "";
const PANEL = "/bright-warm-greenhouse/";
const SUBS_API = "/api/admin/subscriptions/";
const SESSION_COOKIE = "authjs.session-token";
const CLOCK_10_DEC = "2026-12-10T02:00:00.000Z";
const setting = (name: string): string => process.env[name] ?? "";
const ownerToken = (): Promise<string> =>
  encode({
    token: { sub: "owner-1", email: setting("ADMIN_EMAIL"), name: "Owner Test", emailVerified: true },
    secret: setting("AUTH_SECRET"),
    salt: SESSION_COOKIE,
    maxAge: 3600,
  });
function dbReset(iso: string): void {
  expect(DB_FILE).not.toBe("");
  fs.rmSync(DB_FILE, { force: true });
  fs.writeFileSync(DB_FILE, JSON.stringify({ taskFinishNow: iso, taskTimeNow: iso }));
}
test.afterEach(() => {
  if (DB_FILE !== "" && fs.existsSync(DB_FILE)) {
    const content = JSON.parse(fs.readFileSync(DB_FILE, "utf8") || "{}") as Record<string, unknown>;
    delete content.taskFinishNow;
    delete content.taskTimeNow;
    fs.writeFileSync(DB_FILE, JSON.stringify(content));
  }
});
async function owner(request: APIRequestContext, method: "POST" | "PUT", url: string, data: unknown): Promise<void> {
  const res = await request.fetch(url, {
    method,
    headers: { cookie: SESSION_COOKIE + "=" + (await ownerToken()), "content-type": "application/json" },
    data: JSON.stringify(data),
    maxRedirects: 0,
  });
  expect(res.status()).toBe(200);
}
async function seed(request: APIRequestContext, cashByMonth: Record<string, number>): Promise<void> {
  dbReset(CLOCK_10_DEC);
  await owner(request, "PUT", SUBS_API + "income/", { amount: 3000, currency: "SGD" });
  await owner(request, "POST", SUBS_API, { name: "Netflix", price: 15, currency: "SGD", period: "monthly", day: 5, month: null });
  for (const [m, amount] of Object.entries(cashByMonth)) {
    await owner(request, "PUT", SUBS_API + "spending/", { source: "cash", month: m, amount });
  }
}
const SEED_A = { "2026-03": 20, "2026-06": 20, "2026-12": 35 };
const yearGroup = (page: Page): Locator => page.getByRole("group", { name: "Yearly spending", exact: true });
const monthGroup = (page: Page): Locator => yearGroup(page).getByRole("group", { name: "Months of the year", exact: true });
const month = (page: Page, name: string): Locator => monthGroup(page).getByRole("button", { name, exact: true });
const text = (page: Page, t: string): Locator => yearGroup(page).getByText(t, { exact: true });
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
async function openSubs(page: Page): Promise<void> {
  await page.context().addCookies([{ name: SESSION_COOKIE, value: await ownerToken(), url: String(test.info().project.use.baseURL ?? "http://localhost:3100") }]);
  await page.goto(PANEL);
  await page.getByRole("navigation", { name: "Admin sections" }).getByRole("button", { name: "Subscriptions", exact: true }).click();
  await expect(yearGroup(page)).toBeVisible();
}
async function expectOnlyPressed(page: Page, name: string): Promise<void> {
  for (const m of MONTH_NAMES) await expect(month(page, m)).toHaveAttribute("aria-pressed", m === name ? "true" : "false");
}

test("E2E-04: the yearly chart opens on December with its figures", async ({ page, request }) => {
  await seed(request, SEED_A);
  await openSubs(page);
  await expectOnlyPressed(page, "December");
  await expect(text(page, "December 2026")).toBeVisible();
  await expect(text(page, "Total: SGD 50.00")).toBeVisible();
  await expect(text(page, "Income: SGD 3,000.00")).toBeVisible();
  await expect(text(page, "Left over: SGD 2,950.00")).toBeVisible();
  await expect(yearGroup(page).getByText("Subscriptions", { exact: true }).first()).toBeVisible();
  await expect(yearGroup(page).getByText("Cash", { exact: true }).first()).toBeVisible();
});

test("E2E-05: the yearly chart opens on the last recorded month", async ({ page, request }) => {
  await seed(request, { "2026-03": 20, "2026-06": 40 });
  await openSubs(page);
  await expectOnlyPressed(page, "June");
  await expect(text(page, "June 2026")).toBeVisible();
  await expect(text(page, "Total: SGD 55.00")).toBeVisible();
});

test("E2E-06: another month is chosen by click, keys and bar, with no write", async ({ page, request }) => {
  await seed(request, SEED_A);
  await openSubs(page);
  await expect(month(page, "December")).toHaveAttribute("aria-pressed", "true");
  const writes: string[] = [];
  page.on("request", (r) => {
    if (["POST", "PUT", "PATCH", "DELETE"].includes(r.method()) && r.url().includes("/api/admin/")) writes.push(r.method() + " " + r.url());
  });
  await month(page, "March").click();
  await expect(text(page, "March 2026")).toBeVisible();
  await expect(text(page, "Total: SGD 35.00")).toBeVisible();
  await expect(text(page, "Left over: SGD 2,965.00")).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowDown");
  await expect(month(page, "May")).toHaveAttribute("aria-pressed", "true");
  await expect(month(page, "May")).toBeFocused();
  await expect(text(page, "May 2026")).toBeVisible();
  const chart = yearGroup(page).getByRole("img", { name: "Bar chart of the year's spending", exact: true });
  await expect(chart).toBeVisible();
  await chart.locator(".recharts-bar-rectangle").nth(2).click();
  await expect(text(page, "March 2026")).toBeVisible();
  await expect(yearGroup(page).locator("[data-chosen-month]")).toHaveAttribute("data-chosen-month", "3");
  expect(writes).toEqual([]);
});

test("E2E-07: a month with nothing recorded says so", async ({ page, request }) => {
  await seed(request, SEED_A);
  await openSubs(page);
  await expect(month(page, "December")).toHaveAttribute("aria-pressed", "true");
  await month(page, "April").click();
  await expect(month(page, "April")).toHaveAttribute("aria-pressed", "true");
  await expect(text(page, "Nothing recorded")).toBeVisible();
  await expect(yearGroup(page).getByText(/^Total:/)).toHaveCount(0);
  await expect(yearGroup(page).getByText(/^Left over:/)).toHaveCount(0);
  await expect(month(page, "May")).toBeEnabled();
  await month(page, "May").click();
  await expect(text(page, "May 2026")).toBeVisible();
  await expect(text(page, "Nothing recorded")).toBeVisible();
});

test("E2E-08: all months are listed on request", async ({ page, request }) => {
  await seed(request, SEED_A);
  await openSubs(page);
  await expect(month(page, "December")).toHaveAttribute("aria-pressed", "true");
  const list = yearGroup(page).getByRole("list", { name: "Yearly spending amounts", exact: true });
  const toggle = yearGroup(page).getByRole("button", { name: "Show all months", exact: true });
  await expect(list).toHaveCount(0);
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  const items = list.getByRole("listitem");
  await expect(items).toHaveCount(12);
  await expect(items.first()).toHaveText(/^January: /);
  await expect(items.last()).toHaveText("December: Subscriptions SGD 15.00, Cash SGD 35.00");
  await list.getByRole("button", { name: "June", exact: true }).click();
  await expect(month(page, "June")).toHaveAttribute("aria-pressed", "true");
  await expect(text(page, "June 2026")).toBeVisible();
  await expect(list).toBeVisible();
  await toggle.click();
  await expect(list).toHaveCount(0);
});

test("E2E-09: keys stop at the ends and a year change reopens on a month", async ({ page, request }) => {
  await seed(request, SEED_A);
  await openSubs(page);
  await expect(month(page, "December")).toHaveAttribute("aria-pressed", "true");
  await month(page, "January").click();
  await page.keyboard.press("ArrowLeft");
  await expect(month(page, "January")).toHaveAttribute("aria-pressed", "true");
  await month(page, "December").click();
  await page.keyboard.press("ArrowRight");
  await expect(month(page, "December")).toHaveAttribute("aria-pressed", "true");
  const select = yearGroup(page).getByLabel("Chart year", { exact: true });
  await select.focus();
  await page.keyboard.press("ArrowDown");
  await select.selectOption({ label: "2026" });
  await expect(select).toHaveValue("2026");
  await expect(month(page, "December")).toHaveAttribute("aria-pressed", "true");
  await select.selectOption({ label: "2025" });
  await expect(select).toHaveValue("2025");
  await expect(month(page, "January")).toHaveAttribute("aria-pressed", "true");
  await expect(text(page, "Nothing recorded")).toBeVisible();
});
