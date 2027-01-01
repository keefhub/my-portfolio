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
// The time route's clock: "now" of GET /api/admin/tasks/time/.
function dbSetClock(iso: string): void {
  const content = readDbFile();
  content.taskTimeNow = iso;
  writeDbFile(content);
}
const at = (day: string): string => day + "T04:00:00.000Z"; // noon in Singapore, so the UTC day equals the Singapore day

test.afterEach(() => {
  if (DB_FILE !== "" && fs.existsSync(DB_FILE)) {
    dbUnsetFlag("taskTimeNow");
    dbUnsetFlag("taskTimeUnreachable");
    dbUnsetFlag("unreachable");
  }
});

type Body = { name: string; price: number; currency: string; period: string; day: number; month: number | null };
const monthly = (name: string, day: number): Body => ({ name, price: 5, currency: "SGD", period: "monthly", day, month: null });
const yearly = (name: string, day: number, month: number): Body => ({ name, price: 5, currency: "SGD", period: "yearly", day, month });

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
const entryOf = (page: Page, name: string): Locator =>
  page
    .getByRole("list", { name: "Subscriptions", exact: true })
    .getByRole("listitem")
    .filter({ has: page.getByRole("heading", { name, level: 3, exact: true }) });
const mark = (scope: Locator | Page): Locator => scope.getByText("Coming up soon", { exact: true });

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
async function expectRenews(page: Page, name: string, text: string, marks: number): Promise<void> {
  const entry = entryOf(page, name);
  await expect(entry).toHaveCount(1);
  await expect(entry.getByText(text, { exact: true })).toHaveCount(1);
  await expect(mark(entry)).toHaveCount(marks);
}

test("E2E-01: a renewal today, in 3 and in 7 days shows its date and the mark", async ({ browser, request }) => {
  dbReset();
  dbSetClock(at("2026-06-10"));
  const owner = await ownerCookie();
  await seed(request, owner, monthly("Plan 10", 10));
  await seed(request, owner, monthly("Plan 13", 13));
  await seed(request, owner, monthly("Plan 17", 17));
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await expectRenews(page, "Plan 10", "Renews 10 Jun 2026", 1);
  await expectRenews(page, "Plan 13", "Renews 13 Jun 2026", 1);
  await expectRenews(page, "Plan 17", "Renews 17 Jun 2026", 1);
  await context.close();
});

test("E2E-02: a renewal in 8 days shows its date and no mark", async ({ browser, request }) => {
  dbReset();
  dbSetClock(at("2026-06-10"));
  const owner = await ownerCookie();
  await seed(request, owner, monthly("Plan 18", 18));
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await expectRenews(page, "Plan 18", "Renews 18 Jun 2026", 0);
  await context.close();
});

test("E2E-03: a day already passed renews next month or next year, and the order stays by name", async ({ browser, request }) => {
  dbReset();
  dbSetClock(at("2026-06-10"));
  const owner = await ownerCookie();
  await seed(request, owner, monthly("Spotify", 5));
  await seed(request, owner, yearly("Annual", 5, 3));
  await seed(request, owner, yearly("Annual Today", 10, 6));
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await expectRenews(page, "Spotify", "Renews 5 Jul 2026", 0);
  await expectRenews(page, "Annual", "Renews 5 Mar 2027", 0);
  await expectRenews(page, "Annual Today", "Renews 10 Jun 2026", 1);
  await expect
    .poll(async () =>
      (await screenOf(page).getByRole("heading", { level: 3 }).allTextContents())
        .map((t) => t.trim())
        .filter((t) => ["Annual", "Annual Today", "Spotify"].includes(t)),
    )
    .toEqual(["Annual", "Annual Today", "Spotify"]);
  await context.close();
});

test("E2E-04: December rolls into January and a yearly plan into the next year", async ({ browser, request }) => {
  dbReset();
  dbSetClock(at("2026-12-15"));
  const owner = await ownerCookie();
  await seed(request, owner, monthly("Rent", 5));
  await seed(request, owner, yearly("Yearly Rent", 5, 12));
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await expectRenews(page, "Rent", "Renews 5 Jan 2027", 0);
  await expectRenews(page, "Yearly Rent", "Renews 5 Dec 2027", 0);
  await context.close();
});

test("E2E-05: day 31 falls on the last day of a shorter month", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  await seed(request, owner, monthly("Gym", 31));
  const { context, page } = await newOwnerContext(browser, 1280);
  const cases: [string, string][] = [
    ["2027-04-20", "Renews 30 Apr 2027"],
    ["2027-02-20", "Renews 28 Feb 2027"],
    ["2028-02-20", "Renews 29 Feb 2028"],
  ];
  for (const [day, text] of cases) {
    dbSetClock(at(day));
    await openDesk(page);
    await expectRenews(page, "Gym", text, 0);
  }
  await context.close();
});

test("E2E-06: 29 February falls on 28 February in a year without one", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  await seed(request, owner, yearly("Insurance", 29, 2));
  const { context, page } = await newOwnerContext(browser, 1280);
  const cases: [string, string][] = [
    ["2027-02-01", "Renews 28 Feb 2027"],
    ["2027-03-01", "Renews 29 Feb 2028"],
  ];
  for (const [day, text] of cases) {
    dbSetClock(at(day));
    await openDesk(page);
    await expectRenews(page, "Insurance", text, 0);
  }
  await context.close();
});

test("E2E-07: today is the Singapore day, not the UTC day", async ({ browser, request }) => {
  dbReset();
  dbSetClock("2026-06-09T16:30:00.000Z"); // 00:30 on 10 June in Singapore
  const owner = await ownerCookie();
  await seed(request, owner, monthly("Netflix", 10));
  await seed(request, owner, monthly("Early", 9));
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await expectRenews(page, "Netflix", "Renews 10 Jun 2026", 1);
  await expectRenews(page, "Early", "Renews 9 Jul 2026", 0);
  await context.close();
});

test("E2E-08: a long name at 375 px keeps the date and the mark inside the screen in both themes", async ({ browser, request }) => {
  dbReset();
  dbSetClock(at("2026-06-10"));
  const owner = await ownerCookie();
  const name = "Netflix Premium Family Annual Plan With A Very Long Name";
  await seed(request, owner, monthly(name, 13));
  const { context, page } = await newOwnerContext(browser, 375, 812);
  await openPhone(page);
  for (const theme of ["dark", "light"] as const) {
    await toTheme(page, theme);
    await expectRenews(page, name, "Renews 13 Jun 2026", 1);
    const dims = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
    expect(dims.sw).toBeLessThanOrEqual(dims.cw);
    const box = await entryOf(page, name).boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(375);
    const m = await mark(entryOf(page, name)).evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth }));
    expect(m.sw).toBeLessThanOrEqual(m.cw);
  }
  await context.close();
});

test("E2E-09: when the clock cannot be read the list stays and the date and the mark are hidden", async ({ browser, request }) => {
  dbReset();
  dbSetClock(at("2026-06-10"));
  const owner = await ownerCookie();
  await seed(request, owner, monthly("Netflix", 10));
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await expectRenews(page, "Netflix", "Renews 10 Jun 2026", 1);
  dbSetFlag("taskTimeUnreachable");
  await openDesk(page);
  const entry = entryOf(page, "Netflix");
  await expect(entry).toBeVisible();
  await expect(entry.getByText("Renews on day 10", { exact: true })).toBeVisible();
  await expect(mark(page)).toHaveCount(0);
  await expect(page.getByText(/^Renews \d/)).toHaveCount(0);
  await context.close();
});

test("E2E-10: the clock is read once per load of the section", async ({ browser, request }) => {
  dbReset();
  dbSetClock(at("2026-06-10"));
  const owner = await ownerCookie();
  await seed(request, owner, monthly("Netflix", 10));
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await expectRenews(page, "Netflix", "Renews 10 Jun 2026", 1);
  dbSetClock(at("2026-06-11"));
  await page.waitForTimeout(1000);
  await expectRenews(page, "Netflix", "Renews 10 Jun 2026", 1);
  await openDesk(page);
  await expectRenews(page, "Netflix", "Renews 10 Jul 2026", 0);
  await context.close();
});

test("E2E-11: [guard] the Overview and the public pages never show the mark", async ({ browser, request }) => {
  dbReset();
  dbSetClock(at("2026-06-10"));
  const owner = await ownerCookie();
  await seed(request, owner, monthly("Netflix", 10));
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await expectRenews(page, "Netflix", "Renews 10 Jun 2026", 1);
  await page.goto(PANEL);
  await expect(adminMenu(page)).toBeVisible();
  expect(await page.locator("body").innerText()).not.toContain("Coming up soon");
  await context.close();
  for (const path of ["/", "/rss.xml"]) {
    const res = await request.get(path);
    expect([path, res.status()]).toEqual([path, 200]);
    expect([path, (await res.text()).includes("Coming up soon")]).toEqual([path, false]);
  }
  const list = await request.fetch(API, { headers: { cookie: owner }, maxRedirects: 0 });
  expect(list.status()).toBe(200);
  const items = ((await list.json()) as { subscriptions: Array<Record<string, unknown>> }).subscriptions;
  expect(items).toHaveLength(1);
  expect(Object.keys(items[0]).sort()).toEqual(["currency", "day", "id", "month", "name", "period", "price"]);
});

test("E2E-12: the dates add no route, store call or migration, and the docs name them", async () => {
  const read = (p: string): string => fs.readFileSync(p, "utf8");
  const route = read("src/app/api/admin/subscriptions/route.ts");
  const exported = Array.from(route.matchAll(/export\s+(?:async\s+)?function\s+(\w+)/g))
    .map((m) => m[1])
    .sort();
  expect(exported).toEqual(["DELETE", "GET", "POST", "PUT"]);
  const renewal = read("src/lib/admin/subscriptionRenewal.ts");
  for (const banned of ["fetch(", "/api/", "process.env", "new Date()"]) expect([banned, renewal.includes(banned)]).toEqual([banned, false]);
  const clock = read("src/lib/admin/subscriptionClock.ts");
  expect(clock).toContain("createHttpTaskTimeStore");
  expect(clock.includes("fetch(")).toBe(false);
  const migrations = fs.readdirSync("supabase/migrations").filter((n) => /^\d{14}_subscriptions\.sql$/.test(n));
  expect(migrations).toEqual(["20261212000000_subscriptions.sql"]);
  const claude = read("CLAUDE.md");
  expect(claude).toContain("next renewal");
  expect(claude).toContain("src/lib/admin/subscriptionRenewal.ts");
  expect(read("Reference.md")).toContain("subscriptionRenewal");
});
