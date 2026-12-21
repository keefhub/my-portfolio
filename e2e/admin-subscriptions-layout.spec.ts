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

// ---- Browser tests (Step 3): Coming up soon as a warning status label ----

async function seedSoon(request: APIRequestContext, soonDay: number): Promise<void> {
  dbReset(CLOCK_10_DEC);
  await owner(request, "POST", SUBS_API, { name: "Soon Co", price: 10, currency: "SGD", period: "monthly", day: soonDay, month: null });
  await owner(request, "POST", SUBS_API, { name: "Later Co", price: 12, currency: "SGD", period: "monthly", day: 25, month: null });
}
async function openSubsList(page: Page): Promise<void> {
  await page.context().addCookies([{ name: SESSION_COOKIE, value: await ownerToken(), url: String(test.info().project.use.baseURL ?? "http://localhost:3100") }]);
  await page.goto(PANEL);
  const side = page.getByRole("navigation", { name: "Admin sections" }).getByRole("button", { name: "Subscriptions", exact: true });
  if (await side.isVisible()) await side.click();
  else {
    await page.getByRole("navigation", { name: "Main sections" }).getByRole("button", { name: "Menu", exact: true }).click();
    await page.getByRole("dialog", { name: "All sections" }).getByRole("button", { name: "Subscriptions", exact: true }).click();
  }
}
const entryByName = (page: Page, name: string): Locator =>
  page
    .getByRole("list", { name: "Subscriptions", exact: true })
    .getByRole("listitem")
    .filter({ has: page.getByRole("heading", { name, level: 3, exact: true }) });

test("E2E-10: a subscription due soon is marked in the warning colour with its word and icon", async ({ page, request }) => {
  await seedSoon(request, 14);
  await openSubsList(page);
  const entry = entryByName(page, "Soon Co");
  await expect(entry).toHaveCount(1);
  for (const theme of ["light", "dark"]) {
    await page.evaluate((t) => document.documentElement.setAttribute("data-theme", t), theme);
    const label = entry.locator("[data-tone='warning']").filter({ hasText: "Coming up soon" });
    await expect(label).toHaveCount(1);
    await expect(label.locator("svg")).not.toHaveCount(0);
    await expect(label).toHaveAttribute("data-kind", "coming-up");
    const r = await label.evaluate((el) => {
      const probe = document.createElement("span");
      probe.style.color = "var(--status-warning)";
      el.parentElement!.appendChild(probe);
      const resolved = getComputedStyle(probe).color;
      probe.remove();
      const parse = (c: string): number[] => (c.match(/[\d.]+/g) ?? []).map(Number);
      let bg = [0, 0, 0, 0];
      for (let n: Element | null = el.closest("li") ?? el; n; n = n.parentElement) {
        const v = parse(getComputedStyle(n).backgroundColor);
        if (v.length >= 3 && (v.length === 3 || v[3] > 0)) {
          bg = v;
          break;
        }
      }
      const lum = (v: number[]): number => {
        const f = v.slice(0, 3).map((x) => {
          const s = x / 255;
          return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
        });
        return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2];
      };
      const fg = parse(getComputedStyle(el).color);
      const [a, b] = [lum(fg), lum(bg)].sort((x, y) => y - x);
      return { color: getComputedStyle(el).color, resolved, ratio: (a + 0.05) / (b + 0.05) };
    });
    expect(r.color).toBe(r.resolved);
    expect(r.ratio).toBeGreaterThanOrEqual(4.5);
  }
});

test("E2E-11 [guard]: the due-soon rule holds at 7 days and not at 15", async ({ page, request }) => {
  await seedSoon(request, 17);
  await openSubsList(page);
  const soon = entryByName(page, "Soon Co");
  const later = entryByName(page, "Later Co");
  await expect(soon).toHaveCount(1);
  await expect(later).toHaveCount(1);
  await expect(soon.getByText("Coming up soon", { exact: true })).toHaveCount(1);
  await expect(later.getByText("Coming up soon", { exact: true })).toHaveCount(0);
  await expect(later.locator("[data-kind='coming-up']")).toHaveCount(0);
});

// ---- Browser tests (Step 4): the toolbar ----

const TAGS_API = SUBS_API + "tags/";
async function ownerJson(request: APIRequestContext, method: "POST" | "PUT" | "PATCH", url: string, data: unknown): Promise<Record<string, any>> {
  const res = await request.fetch(url, {
    method,
    headers: { cookie: SESSION_COOKIE + "=" + (await ownerToken()), "content-type": "application/json" },
    data: JSON.stringify(data),
    maxRedirects: 0,
  });
  expect(res.status()).toBe(200);
  return (await res.json()) as Record<string, any>;
}
const toolbar = (page: Page): Locator => page.getByRole("group", { name: "Subscriptions toolbar", exact: true });
async function seedTagged(request: APIRequestContext, tagNames: string[], taggedSoon: boolean): Promise<void> {
  dbReset(CLOCK_10_DEC);
  await owner(request, "PUT", SUBS_API + "income/", { amount: 3000, currency: "SGD" });
  const soon = await ownerJson(request, "POST", SUBS_API, { name: "Soon Co", price: 10, currency: "SGD", period: "monthly", day: 14, month: null });
  await ownerJson(request, "POST", SUBS_API, { name: "Later Co", price: 12, currency: "SGD", period: "monthly", day: 25, month: null });
  for (const name of tagNames) {
    const t = await ownerJson(request, "POST", TAGS_API, { name });
    if (taggedSoon && name === tagNames[0]) await ownerJson(request, "PATCH", TAGS_API + "?subscriptionId=" + soon.subscription.id, { tagId: t.tag.id });
  }
}

test("E2E-13: the create buttons live in the toolbar and open their windows", async ({ page, request }) => {
  await seedTagged(request, ["Work"], true);
  await ownerJson(request, "POST", SUBS_API + "cards/", { name: "Visa", currency: "SGD" });
  await page.setViewportSize({ width: 1280, height: 900 });
  await openSubsList(page);
  const bar = toolbar(page);
  await expect(bar).toBeVisible();
  const cancel = async (title: string): Promise<void> => {
    const d = page.getByRole("dialog", { name: title, exact: true });
    await expect(d).toBeVisible();
    await d.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(d).toHaveCount(0);
  };
  for (const [label, title] of [
    ["Add subscription", "Add subscription"],
    ["Change income", "Monthly income"],
    ["Add tag", "Add tag"],
  ]) {
    await expect(page.getByRole("button", { name: label, exact: true })).toHaveCount(1);
    await expect(bar.getByRole("button", { name: label, exact: true })).toHaveCount(1);
    await bar.getByRole("button", { name: label, exact: true }).click();
    await cancel(title);
  }
  await page.getByRole("button", { name: "Rename tag Work", exact: true }).click();
  await cancel("Rename tag");
  await expect(bar.getByRole("button", { name: "Rename tag Work", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Add card", exact: true }).click();
  await cancel("Add card");
  await page.getByRole("button", { name: "Record amount for Cash", exact: true }).click();
  await cancel("Amount for Cash");
  await page.getByRole("button", { name: "Add repayment", exact: true }).click();
  await cancel("Add repayment");
});

for (const width of [390, 375]) {
  test(`E2E-15: the toolbar scrolls sideways on a ${width} px phone`, async ({ page, request }) => {
    const names = ["Alphabetagammadelta1", "Alphabetagammadelta2", "Alphabetagammadelta3", "Alphabetagammadelta4", "Alphabetagammadelta5"];
    await seedTagged(request, names, false);
    await page.setViewportSize({ width, height: 844 });
    await openSubsList(page);
    const bar = toolbar(page);
    await expect(bar).toBeVisible();
    const last = bar.getByRole("button", { name: names[4], exact: true });
    await expect(last).toBeAttached();
    const m = await bar.evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth, ox: getComputedStyle(el).overflowX }));
    expect(m.sw).toBeGreaterThan(m.cw);
    expect(m.ox).toBe("auto");
    const boxes = await bar.getByRole("button").evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => ({ top: r.top, h: r.height })));
    expect(boxes.length).toBeGreaterThanOrEqual(8);
    for (const b of boxes) {
      expect(Math.abs(b.top - boxes[0].top)).toBeLessThanOrEqual(2);
      expect(b.h).toBeGreaterThanOrEqual(44);
    }
    await bar.getByRole("button", { name: "Add subscription", exact: true }).focus();
    for (let i = 0; i < 30; i++) {
      if (await last.evaluate((el) => el === document.activeElement)) break;
      await page.keyboard.press("Tab");
    }
    await expect(last).toBeFocused();
    const right = await last.evaluate((el) => el.getBoundingClientRect().right);
    expect(right).toBeLessThanOrEqual(width);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });
}

test("E2E-16: the tag filter sits in the toolbar and its status below it", async ({ page, request }) => {
  await seedTagged(request, ["Work"], true);
  await page.setViewportSize({ width: 1280, height: 900 });
  await openSubsList(page);
  const bar = toolbar(page);
  const filter = bar.getByRole("group", { name: "Tag filter", exact: true });
  await expect(filter).toBeVisible();
  const list = page.getByRole("list", { name: "Subscriptions", exact: true });
  await filter.getByRole("button", { name: "Work", exact: true }).click();
  const status = page.getByText("1 of 2 subscriptions", { exact: true });
  await expect(status).toBeVisible();
  await expect(bar.getByText("1 of 2 subscriptions")).toHaveCount(0);
  const barBox = (await bar.boundingBox())!;
  const statusBox = (await status.boundingBox())!;
  const totalsBox = (await page.getByText("Monthly totals", { exact: true }).first().boundingBox())!;
  expect(statusBox.y).toBeGreaterThanOrEqual(barBox.y + barBox.height - 1);
  expect(statusBox.y).toBeLessThan(totalsBox.y);
  await expect(list.getByRole("listitem")).toHaveCount(1);
  await expect(entryByName(page, "Soon Co")).toHaveCount(1);
  await filter.getByRole("button", { name: "Clear filter", exact: true }).click();
  await expect(list.getByRole("listitem")).toHaveCount(2);
  await expect(status).toHaveCount(0);
});

// ---- Browser tests (Step 5): totals and subscriptions before the charts ----

async function seedLayout(request: APIRequestContext, withMoney: boolean): Promise<void> {
  dbReset(CLOCK_10_DEC);
  await owner(request, "PUT", SUBS_API + "income/", { amount: 3000, currency: "SGD" });
  const a = await ownerJson(request, "POST", SUBS_API, { name: "Netflix", price: 15, currency: "SGD", period: "monthly", day: 25, month: null });
  await ownerJson(request, "POST", SUBS_API, { name: "Spotify", price: 10, currency: "USD", period: "monthly", day: 26, month: null });
  const work = await ownerJson(request, "POST", TAGS_API, { name: "Work" });
  await ownerJson(request, "POST", TAGS_API, { name: "Home" });
  await ownerJson(request, "PATCH", TAGS_API + "?subscriptionId=" + a.subscription.id, { tagId: work.tag.id });
  if (!withMoney) return;
  const card = await ownerJson(request, "POST", SUBS_API + "cards/", { name: "Visa", currency: "SGD" });
  await owner(request, "PUT", SUBS_API + "spending/", { source: "cash", month: "2026-12", amount: 35 });
  await ownerJson(request, "POST", SUBS_API + "spending-offsets/", { note: "Ann, dinner", amount: 8, source: card.card.id, month: "2026-12" });
}

test("E2E-12: the toolbar, totals and subscriptions come before any chart", async ({ page, request }) => {
  await seedLayout(request, true);
  await page.setViewportSize({ width: 1280, height: 900 });
  await openSubsList(page);
  const ordered: Locator[] = [
    toolbar(page),
    page.getByRole("list", { name: "Monthly totals", exact: true }),
    page.getByRole("list", { name: "Subscriptions", exact: true }),
    page.getByRole("group", { name: "Spend by tag", exact: true }),
    page.getByRole("group", { name: "Monthly budget", exact: true }),
    page.getByRole("group", { name: "Yearly spending", exact: true }),
    page.getByRole("group", { name: "Spending cards", exact: true }),
    page.getByRole("group", { name: "Monthly spending", exact: true }),
    page.getByRole("group", { name: "Repayments", exact: true }),
    page.getByRole("group", { name: "Monthly income", exact: true }),
    page.getByRole("group", { name: "Subscription tags", exact: true }),
  ];
  const tops: number[] = [];
  for (const l of ordered) {
    await expect(l).toBeVisible();
    tops.push((await l.boundingBox())!.y);
  }
  for (let i = 1; i < tops.length; i++) expect(tops[i]).toBeGreaterThan(tops[i - 1]);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByLabel("Subscriptions section").locator("form")).toHaveCount(0);
});

test("E2E-14: the first subscription is on the first phone screen", async ({ page, request }) => {
  await seedLayout(request, false);
  await page.setViewportSize({ width: 390, height: 844 });
  await openSubsList(page);
  const first = page.getByRole("list", { name: "Subscriptions", exact: true }).getByRole("listitem").first().getByRole("heading", { level: 3 });
  await expect(first).toBeVisible();
  const box = (await first.boundingBox())!;
  expect(box.y + box.height).toBeLessThanOrEqual(844);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});
