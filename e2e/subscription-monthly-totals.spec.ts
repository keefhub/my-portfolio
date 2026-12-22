import fs from "node:fs";
import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { toTheme } from "./support/theme";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "default" });
// The tests of this file share one stand-in database file, so every test starts with dbReset().

const STAND_IN_PREFIX = "stand-in:";
const afterPrefix = (value: string): string => (value.startsWith(STAND_IN_PREFIX) ? value.slice(STAND_IN_PREFIX.length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");

const API = "/api/admin/subscriptions/";

const SESSION_COOKIE = "authjs.session-token";
type Claims = { sub: string; email: string; name: string; emailVerified: boolean };
const setting = (name: string): string => process.env[name] ?? "";
const OWNER = (): Claims => ({ sub: "owner-1", email: setting("ADMIN_EMAIL"), name: "Owner Test", emailVerified: true });

async function tokenOf(claims: Claims): Promise<string> {
  return encode({ token: { ...claims }, secret: setting("AUTH_SECRET"), salt: SESSION_COOKIE, maxAge: 3600 });
}
const ownerCookie = async (): Promise<string> => SESSION_COOKIE + "=" + (await tokenOf(OWNER()));

function readDbFile(): Record<string, unknown> {
  if (DB_FILE === "" || !fs.existsSync(DB_FILE)) return {};
  const text = fs.readFileSync(DB_FILE, "utf8");
  return text === "" ? {} : (JSON.parse(text) as Record<string, unknown>);
}
function writeDbFile(content: Record<string, unknown>): void {
  fs.writeFileSync(DB_FILE, JSON.stringify(content));
}
function dbReset(): void {
  expect(DB_FILE, "the test run sets POSTGRES_URL to a stand-in").not.toBe("");
  fs.rmSync(DB_FILE, { force: true });
}
function dbSetFlag(key: string): void {
  const content = readDbFile();
  content[key] = true;
  writeDbFile(content);
}
function dbUnsetFlag(key: string): void {
  const content = readDbFile();
  delete content[key];
  writeDbFile(content);
}
const dbBreak = (): void => dbSetFlag("unreachable");
const dbFix = (): void => dbUnsetFlag("unreachable");

// Leave no switch behind.
test.afterEach(() => {
  if (DB_FILE !== "" && fs.existsSync(DB_FILE)) {
    dbFix();
    dbUnsetFlag("subscriptionsUnreachable");
  }
});

type Body = { name: string; price: number; currency: string; period: string; day: number; month: number | null };
const YEARLY = { period: "yearly", day: 3, month: 3 } as const;
const MONTHLY = { period: "monthly", day: 1, month: null } as const;
const plan = (name: string, price: number, currency: string, kind: typeof YEARLY | typeof MONTHLY): Body => ({ name, price, currency, ...kind });

async function seed(request: APIRequestContext, owner: string, data: Body): Promise<void> {
  const res = await request.fetch(API, {
    method: "POST",
    headers: { cookie: owner, "content-type": "application/json" },
    data: JSON.stringify(data),
    maxRedirects: 0,
  });
  expect([res.status(), data.name]).toEqual([200, data.name]);
}

const PANEL = "/bright-warm-greenhouse/";
const baseUrlOf = (): string => String(test.info().project.use.baseURL ?? "http://localhost:3100");
async function newOwnerContext(browser: Browser, width: number, height = 800): Promise<{ context: BrowserContext; page: Page }> {
  const base = baseUrlOf();
  const context = await browser.newContext({ baseURL: base, viewport: { width, height } });
  const [name, ...rest] = (await ownerCookie()).split("=");
  await context.addCookies([{ name, value: rest.join("="), url: base }]);
  return { context, page: await context.newPage() };
}
const btn = (scope: Locator | Page, name: string): Locator => scope.getByRole("button", { name, exact: true });
const adminMenu = (page: Page): Locator => page.getByRole("navigation", { name: "Admin sections" });
const mainBar = (page: Page): Locator => page.getByRole("navigation", { name: "Main sections" });
const sheetOf = (page: Page): Locator => page.getByRole("dialog", { name: "All sections" });
const screenOf = (page: Page): Locator => page.locator('section[aria-label="Subscriptions section"]');
const field = (page: Page, label: string): Locator => page.getByRole("dialog").getByLabel(label, { exact: true });
const totalsList = (scope: Locator | Page): Locator => scope.getByRole("list", { name: "Monthly totals", exact: true });
const totalsHeading = (scope: Locator | Page): Locator => scope.getByRole("heading", { name: "Monthly totals", level: 3 });
const totalsOf = async (page: Page): Promise<string[]> =>
  (await totalsList(screenOf(page)).getByRole("listitem").allTextContents()).map((t) => t.trim());

async function openDesk(page: Page): Promise<void> {
  await page.goto(PANEL);
  await btn(adminMenu(page), "Subscriptions").click();
}
async function openPhone(page: Page): Promise<void> {
  await page.goto(PANEL);
  await btn(mainBar(page), "Menu").click();
  await btn(sheetOf(page), "Subscriptions").click();
  await expect(sheetOf(page)).toBeHidden();
}
async function expectTotals(page: Page, expected: string[]): Promise<void> {
  await expect.poll(() => totalsOf(page)).toEqual(expected);
}

const NETFLIX = plan("Netflix", 10, "SGD", MONTHLY);
const DOMAIN = plan("Domain", 120, "SGD", YEARLY);

test("E2E-01: a monthly and a yearly plan add up to one monthly total", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  await seed(request, owner, NETFLIX);
  await seed(request, owner, DOMAIN);
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await expectTotals(page, ["SGD 20.00"]);
  await expect(totalsHeading(screenOf(page))).toBeVisible();
  await context.close();
});

test("E2E-02: adding a plan in another currency adds a total and leaves the first alone", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  await seed(request, owner, NETFLIX);
  await seed(request, owner, DOMAIN);
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await expectTotals(page, ["SGD 20.00"]);
  await btn(screenOf(page), "Add subscription").click();
  await field(page, "Name").fill("Spotify");
  await field(page, "Price").fill("5");
  await field(page, "Currency").selectOption("USD");
  await field(page, "Renewal day").fill("9");
  await btn(page.getByRole("dialog"), "Save subscription").click();
  await expect(screenOf(page).getByText("Subscription added")).toBeVisible();
  await expectTotals(page, ["SGD 20.00", "USD 5.00"]);
  await expect(totalsList(screenOf(page)).getByText("25.00")).toHaveCount(0);
  await context.close();
});

test("E2E-03: only currencies with a plan show, in the fixed order", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  await seed(request, owner, plan("Spotify", 5, "USD", MONTHLY));
  await seed(request, owner, plan("Netflix", 10, "SGD", MONTHLY));
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await expectTotals(page, ["SGD 10.00", "USD 5.00"]);
  const texts = await totalsOf(page);
  for (const text of texts) expect(text).not.toMatch(/EUR|GBP|MYR|AUD|JPY/);
  await context.close();
});

test("E2E-04: yearly plans are a twelfth and round once at the end", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  await seed(request, owner, plan("A", 100, "SGD", YEARLY));
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await expectTotals(page, ["SGD 8.33"]);
  await seed(request, owner, plan("B", 100, "SGD", YEARLY));
  await seed(request, owner, plan("C", 100, "SGD", YEARLY));
  await seed(request, owner, plan("G", 0.06, "GBP", YEARLY));
  await seed(request, owner, plan("E", 0.05, "EUR", YEARLY));
  await seed(request, owner, plan("J", 100, "JPY", YEARLY));
  await openDesk(page);
  await expectTotals(page, ["SGD 25.00", "EUR 0.00", "GBP 0.01", "JPY 8.33"]);
  await context.close();
});

test("E2E-05: a currency of only free plans shows zero", async ({ browser, request }) => {
  dbReset();
  await seed(request, await ownerCookie(), plan("Free", 0, "EUR", MONTHLY));
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await expectTotals(page, ["EUR 0.00"]);
  await context.close();
});

test("E2E-06: a delete, a price change and a currency change update the totals; none left shows nothing", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  await seed(request, owner, NETFLIX);
  await seed(request, owner, DOMAIN);
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await expectTotals(page, ["SGD 20.00"]);

  await btn(screenOf(page), "Delete Domain").click();
  await btn(screenOf(page), "Confirm delete").click();
  await expectTotals(page, ["SGD 10.00"]);

  await btn(screenOf(page), "Edit Netflix").click();
  await field(page, "Price").fill("12");
  await btn(page.getByRole("dialog"), "Save subscription").click();
  await expectTotals(page, ["SGD 12.00"]);

  await btn(screenOf(page), "Edit Netflix").click();
  await field(page, "Currency").selectOption("EUR");
  await btn(page.getByRole("dialog"), "Save subscription").click();
  await expectTotals(page, ["EUR 12.00"]);

  await btn(screenOf(page), "Delete Netflix").click();
  await btn(screenOf(page), "Confirm delete").click();
  await expect(totalsList(screenOf(page))).toHaveCount(0);
  await expect(totalsHeading(screenOf(page))).toHaveCount(0);
  await expect(screenOf(page).getByText("No subscriptions yet.")).toBeVisible();

  await openDesk(page);
  await expect(screenOf(page).getByText("No subscriptions yet.")).toBeVisible();
  await expect(totalsList(screenOf(page))).toHaveCount(0);
  await expect(totalsHeading(screenOf(page))).toHaveCount(0);
  await context.close();
});

test("E2E-07: when the list cannot be loaded no totals show", async ({ browser, request }) => {
  dbReset();
  await seed(request, await ownerCookie(), NETFLIX);
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await expectTotals(page, ["SGD 10.00"]);
  dbBreak();
  await openDesk(page);
  await expect(page.getByText("The subscriptions could not be loaded.")).toBeVisible();
  await expect(totalsList(page)).toHaveCount(0);
  await expect(totalsHeading(page)).toHaveCount(0);
  await expect(page.getByText("0.00")).toHaveCount(0);
  await context.close();
});

test("E2E-08: seven currencies of large amounts fit 375 px in both themes", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  await seed(request, owner, plan("P-JPY", 1000000, "JPY", MONTHLY));
  await seed(request, owner, plan("P-AUD", 1000000, "AUD", YEARLY));
  await seed(request, owner, plan("P-MYR", 1000000, "MYR", MONTHLY));
  await seed(request, owner, plan("P-GBP-1", 1000000, "GBP", MONTHLY));
  await seed(request, owner, plan("P-GBP-2", 1000000, "GBP", MONTHLY));
  await seed(request, owner, plan("P-EUR", 1000000, "EUR", MONTHLY));
  await seed(request, owner, plan("P-USD", 1000000, "USD", MONTHLY));
  await seed(request, owner, plan("P-SGD", 1000000, "SGD", MONTHLY));
  const { context, page } = await newOwnerContext(browser, 375, 812);
  await openPhone(page);
  const expected = ["SGD 1000000.00", "USD 1000000.00", "EUR 1000000.00", "GBP 2000000.00", "MYR 1000000.00", "AUD 83333.33", "JPY 1000000.00"];
  for (const theme of ["light", "dark"] as const) {
    await toTheme(page, theme);
    await expectTotals(page, expected);
    const r = await page.evaluate(() => {
      const d = document.documentElement;
      const items = Array.from(document.querySelectorAll('ul[aria-label="Monthly totals"] > li')).map((li) => {
        const b = li.getBoundingClientRect();
        return { left: b.left, right: b.right, sw: li.scrollWidth, cw: li.clientWidth };
      });
      return { dw: d.scrollWidth, dc: d.clientWidth, items };
    });
    expect(r.dw, theme + ": page").toBeLessThanOrEqual(r.dc);
    expect(r.items.length).toBe(7);
    for (const item of r.items) {
      expect(item.left, theme + ": left").toBeGreaterThanOrEqual(0);
      expect(item.right, theme + ": right").toBeLessThanOrEqual(375);
      expect(item.sw, theme + ": item").toBeLessThanOrEqual(item.cw);
    }
  }
  await context.close();
});

test("E2E-09: [guard] the Overview and the public pages never show the monthly totals", async ({ browser, request }) => {
  dbReset();
  await seed(request, await ownerCookie(), NETFLIX);
  const { context, page } = await newOwnerContext(browser, 1280);
  await page.goto(PANEL);
  await expect(adminMenu(page)).toBeVisible();
  expect(await page.locator("body").innerText()).not.toContain("Monthly totals");
  await context.close();
  for (const path of ["/", "/rss.xml"]) {
    const res = await request.get(path);
    expect([path, res.status()]).toEqual([path, 200]);
    expect([path, (await res.text()).includes("Monthly totals")]).toEqual([path, false]);
  }
});

test("E2E-10: the totals add no route, store call or migration, and the docs name them", async () => {
  const read = (p: string): string => fs.readFileSync(p, "utf8");
  const route = read("src/app/api/admin/subscriptions/route.ts");
  const exported = Array.from(route.matchAll(/export\s+(?:async\s+)?function\s+(\w+)/g))
    .map((m) => m[1])
    .sort();
  expect(exported).toEqual(["DELETE", "GET", "POST", "PUT"]);
  for (const file of ["src/lib/admin/subscriptionTotals.ts", "src/app/components/admin/SubscriptionTotals.tsx"]) {
    const text = read(file);
    for (const banned of ["fetch(", "/api/", "process.env"]) expect([file, text.includes(banned)]).toEqual([file, false]);
  }
  const migrations = fs.readdirSync("supabase/migrations").filter((n) => /^\d{14}_subscriptions\.sql$/.test(n));
  expect(migrations).toEqual(["20261212000000_subscriptions.sql"]);
  const claude = read("CLAUDE.md");
  expect(claude).toContain("monthly totals");
  expect(claude).toContain("src/lib/admin/subscriptionTotals.ts");
  expect(read("Reference.md")).toContain("SubscriptionTotals");
});
