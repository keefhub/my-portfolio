import fs from "node:fs";
import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";
import { toTheme } from "./support/theme";

test.describe.configure({ mode: "default" });
// The tests of this file share one stand-in database file, so every test starts with dbReset().

const STAND_IN_PREFIX = "stand-in:";
const afterPrefix = (value: string): string => (value.startsWith(STAND_IN_PREFIX) ? value.slice(STAND_IN_PREFIX.length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");

const API = "/api/admin/subscriptions/";
const PANEL = "/bright-warm-greenhouse/";
const COLUMNS = "/api/admin/tasks/columns/";
const NOTES_API = "/api/admin/study-notes/";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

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
    dbUnsetFlag("unreachable");
    dbUnsetFlag("subscriptionsUnreachable");
  }
});

type Reply = { status: number; text: string; json: unknown; headers: Record<string, string> };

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
  let body: string | undefined;
  if (raw !== undefined) {
    body = raw;
    headers["content-type"] = "application/json";
  } else if (data !== undefined) {
    body = JSON.stringify(data);
    headers["content-type"] = "application/json";
  }
  const res = await request.fetch(url, { method, headers, data: body, maxRedirects: 0 });
  const text = await res.text();
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status(), text, json, headers: res.headers() };
}

type Sub = { id: string; name: string; price: number; currency: string; period: string; day: number; month: number | null };
type Body = { name: unknown; price: unknown; currency: unknown; period: unknown; day: unknown; month: unknown };
const body = (over: Partial<Body> = {}): Body => ({ name: "Spotify", price: 10, currency: "SGD", period: "monthly", day: 5, month: null, ...over });
const subsOf = (reply: Reply): Sub[] => (reply.json as { subscriptions: Sub[] }).subscriptions;
const subOf = (reply: Reply): Sub => (reply.json as { subscription: Sub }).subscription;

test("E2E-04: a subscription that breaks a rule is refused with one code and nothing is stored", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const cases: Array<[string, Partial<Body>, string]> = [
    ["1", { name: "", price: 10 }, "name-required"],
    ["2", { price: null }, "price-required"],
    ["3", { price: -1 }, "price-negative"],
    ["4", { currency: "CHF" }, "currency-invalid"],
    ["5", { period: "weekly" }, "period-invalid"],
    ["6", { day: 32 }, "day-invalid"],
    ["7", { day: 0 }, "day-invalid"],
    ["8", { name: "   " }, "name-required"],
    ["9", { name: "x".repeat(101) }, "name-too-long"],
    ["10", { name: "a\u0000b" }, "name-bad-character"],
    ["11", { price: 1000000.01 }, "price-too-large"],
    ["12", { price: 0.001 }, "price-decimals"],
    ["13", { price: 1.005 }, "price-decimals"],
    ["14", { period: "yearly", month: null }, "month-required"],
    ["15", { period: "yearly", month: 13 }, "month-invalid"],
    ["16", { period: "monthly", month: 3 }, "month-unexpected"],
    ["17", { day: 1.5 }, "day-invalid"],
    ["18", { price: "10" }, "invalid"],
  ];
  for (const [label, over, code] of cases) {
    const reply = await send(request, owner, "POST", API, body(over));
    expect([label, reply.status, reply.json], label).toEqual([label, 400, { error: code }]);
    expect(reply.headers["cache-control"], label).toContain("no-store");
  }
  const extra = await send(request, owner, "POST", API, { ...body(), extra: 1 });
  expect([extra.status, extra.json]).toEqual([400, { error: "invalid" }]);
  expect(extra.headers["cache-control"]).toContain("no-store");
  const { month: _month, ...noMonth } = body();
  void _month;
  const missing = await send(request, owner, "POST", API, noMonth);
  expect([missing.status, missing.json]).toEqual([400, { error: "invalid" }]);
  expect(missing.headers["cache-control"]).toContain("no-store");
  const rawText = await send(request, owner, "POST", API, undefined, "{");
  expect([rawText.status, rawText.json]).toEqual([400, { error: "invalid" }]);
  expect(rawText.headers["cache-control"]).toContain("no-store");

  const list = await send(request, owner, "GET", API);
  expect([list.status, list.json]).toEqual([200, { subscriptions: [] }]);
  expect(list.headers["cache-control"]).toContain("no-store");
});

test("E2E-07: only the owner reads or adds subscriptions and a refusal leaks nothing", async ({ request, browser, baseURL }) => {
  dbReset();
  const owner = await ownerCookie();
  const other = await otherCookie();
  const first = await send(request, owner, "POST", API, body({ name: "Netflix", price: 15.9, day: 14 }));
  expect(first.status).toBe(200);

  const probes = async (cookie: string | null, status: number, error: string): Promise<void> => {
    const replies = [
      await send(request, cookie, "GET", API),
      await send(request, cookie, "POST", API, body({ name: "Hacker" })),
      await send(request, cookie, "POST", API, undefined, "{"),
    ];
    for (const reply of replies) {
      expect([reply.status, reply.json]).toEqual([status, { error: error }]);
      for (const word of ["Netflix", "15.9", "Hacker"]) expect(reply.text).not.toContain(word);
    }
  };
  await probes(null, 401, "not-signed-in");
  await probes(other, 403, "not-allowed");
  dbBreak();
  await probes(null, 401, "not-signed-in");
  await probes(other, 403, "not-allowed");
  dbFix();

  const kept = await send(request, owner, "GET", API);
  expect(kept.status).toBe(200);
  expect(subsOf(kept).map((s) => s.name)).toEqual(["Netflix"]);

  const url = baseURL ?? "http://localhost:3100";
  const noneContext = await browser.newContext({ baseURL });
  const nonePage = await noneContext.newPage();
  await nonePage.goto(PANEL);
  await expect(nonePage.getByText("Sign in with Google").first()).toBeVisible();
  expect(await nonePage.locator("body").innerText()).not.toContain("Netflix");
  await expect(nonePage.getByRole("button", { name: "Subscriptions" })).toHaveCount(0);
  await noneContext.close();

  const otherContext = await browser.newContext({ baseURL });
  await otherContext.addCookies([{ name: SESSION_COOKIE, value: await tokenOf(OTHER()), url }]);
  const otherPage = await otherContext.newPage();
  await otherPage.goto(PANEL);
  await expect(otherPage.getByText("This account is not allowed to use the admin panel.").first()).toBeVisible();
  expect(await otherPage.locator("body").innerText()).not.toContain("Netflix");
  await expect(otherPage.getByRole("button", { name: "Subscriptions" })).toHaveCount(0);
  await otherContext.close();
});

test("E2E-10: a valid subscription is stored in whole cents and listed in a fixed order", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const add = (over: Partial<Body>): Promise<Reply> => send(request, owner, "POST", API, body({ price: 1, day: 1, ...over }));
  const long = "x".repeat(100);

  for (const name of ["zeta", "Alpha", "alpha", "Beta"]) expect((await add({ name })).status, name).toBe(200);
  const netflix = await add({ name: "  Netflix  ", price: 15.9, day: 14 });
  const domain = await add({ name: "Domain", price: 120, currency: "USD", period: "yearly", day: 3, month: 3 });
  const free = await add({ name: "Free", price: 0, currency: "JPY", day: 31 });
  const tenth = await add({ name: "Tenth", price: 0.1, currency: "EUR" });
  const max = await add({ name: "Max", price: 1000000, currency: "GBP" });
  const longOne = await add({ name: long });
  const second = await add({ name: "netflix", currency: "MYR" });
  for (const reply of [netflix, domain, free, tenth, max, longOne, second]) {
    expect(reply.status).toBe(200);
    expect(subOf(reply).id).toMatch(UUID);
  }
  const { id: netflixId, ...netflixRest } = subOf(netflix);
  expect(netflixId).toMatch(UUID);
  expect(netflixRest).toEqual({ name: "Netflix", price: 15.9, currency: "SGD", period: "monthly", day: 14, month: null });
  const { id: domainId, ...domainRest } = subOf(domain);
  expect(domainId).toMatch(UUID);
  expect(domainRest).toEqual({ name: "Domain", price: 120, currency: "USD", period: "yearly", day: 3, month: 3 });

  const probes = [
    await add({ name: "Over", price: 1.005 }),
    await add({ name: "Over", price: 0.001 }),
    await add({ name: "Over", price: 1000000.01 }),
    await add({ name: "x".repeat(101) }),
  ];
  expect(probes.map((r) => [r.status, r.json])).toEqual([
    [400, { error: "price-decimals" }],
    [400, { error: "price-decimals" }],
    [400, { error: "price-too-large" }],
    [400, { error: "name-too-long" }],
  ]);

  const list = await send(request, owner, "GET", API);
  expect(list.status).toBe(200);
  const subs = subsOf(list);
  expect(subs.map((s) => s.name)).toEqual(["Alpha", "alpha", "Beta", "Domain", "Free", "Max", "Netflix", "netflix", "Tenth", long, "zeta"]);
  const price = (name: string): number => subs.find((s) => s.name === name)!.price;
  expect(price("Free")).toBe(0);
  expect(price("Tenth")).toBe(0.1);
  expect(price("Max")).toBe(1000000);
  expect(price("Netflix")).toBe(15.9);

  const stored = (readDbFile().subscriptions as Array<Record<string, unknown>> | undefined) ?? [];
  const entry = stored.find((e) => e.name === "Netflix" && e.id === netflixId);
  expect(entry).toBeDefined();
  expect(entry!.priceCents).toBe(1590);
});

test("E2E-12: a failure in the subscription storage reaches no other route", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  dbSetFlag("subscriptionsUnreachable");
  const get = await send(request, owner, "GET", API);
  expect([get.status, get.json]).toEqual([503, { error: "unavailable" }]);
  const post = await send(request, owner, "POST", API, body());
  expect([post.status, post.json]).toEqual([503, { error: "unavailable" }]);
  const columns = await send(request, owner, "GET", COLUMNS);
  expect(columns.status).toBe(200);
  const names = (columns.json as { columns: Array<{ name: string }> }).columns.map((c) => c.name);
  expect(names).toEqual(expect.arrayContaining(["To do", "In progress", "Done"]));
  const notes = await send(request, owner, "GET", NOTES_API);
  expect(notes.status).toBe(200);

  dbUnsetFlag("subscriptionsUnreachable");
  const fixed = await send(request, owner, "GET", API);
  expect([fixed.status, fixed.json]).toEqual([200, { subscriptions: [] }]);

  dbBreak();
  const broken = await send(request, owner, "GET", API);
  expect(broken.status).toBe(503);
  dbFix();
});

// ---- Browser rows (Step 2) ----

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
const listOf = (page: Page): Locator => page.getByRole("list", { name: "Subscriptions", exact: true });
const itemsOf = (page: Page): Locator => listOf(page).getByRole("listitem");
const storedSubs = (): Array<Record<string, unknown>> => (readDbFile().subscriptions as Array<Record<string, unknown>> | undefined) ?? [];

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
type Fill = { name?: string; price?: string; currency?: string; period?: string; month?: string; day?: string };
async function fillForm(page: Page, f: Fill): Promise<void> {
  const s = page.getByRole("dialog");
  if (f.name !== undefined) await s.getByLabel("Name", { exact: true }).fill(f.name);
  if (f.price !== undefined) await s.getByLabel("Price", { exact: true }).fill(f.price);
  if (f.currency !== undefined) await s.getByLabel("Currency", { exact: true }).selectOption(f.currency);
  if (f.period !== undefined) await s.getByLabel("Billing period", { exact: true }).selectOption({ label: f.period });
  if (f.month !== undefined) await s.getByLabel("Renewal month", { exact: true }).selectOption({ label: f.month });
  if (f.day !== undefined) await s.getByLabel("Renewal day", { exact: true }).fill(f.day);
}
async function addOne(page: Page, f: Fill): Promise<void> {
  await btn(screenOf(page), "Add subscription").click();
  await fillForm(page, f);
  await btn(page.getByRole("dialog"), "Save subscription").click();
  await expect(screenOf(page).getByText("Subscription added")).toBeVisible();
}
async function noOverflow(page: Page, label: string): Promise<void> {
  const r = await page.evaluate(() => {
    const d = document.documentElement;
    const sec = document.querySelector('section[aria-label="Subscriptions section"]');
    return { dw: d.scrollWidth, dc: d.clientWidth, sw: sec ? sec.scrollWidth : -1, sc: sec ? sec.clientWidth : 0 };
  });
  expect(r.dw, label + ": page").toBeLessThanOrEqual(r.dc);
  expect(r.sw, label + ": section exists").toBeGreaterThanOrEqual(0);
  expect(r.sw, label + ": section").toBeLessThanOrEqual(r.sc);
}

test("E2E-01: the owner opens Subscriptions and sees the empty list", async ({ browser }) => {
  dbReset();
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await expect(page.getByRole("heading", { level: 2, name: "Subscriptions", exact: true })).toBeVisible();
  await expect(page.getByText("No subscriptions yet.")).toBeVisible();
  await expect(btn(page, "Add subscription")).toBeVisible();
  await expect(btn(page, "Add subscription")).toBeEnabled();
  await expect(itemsOf(page)).toHaveCount(0);
  await expect(btn(adminMenu(page), "Subscriptions")).toHaveText("Subscriptions");
  await expect(btn(adminMenu(page), "Subscriptions")).toHaveAttribute("aria-current", "page");
  await context.close();
});

test("E2E-02: the owner adds a subscription and it is still there after a reload", async ({ browser }) => {
  dbReset();
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await btn(screenOf(page), "Add subscription").click();
  await fillForm(page, { name: "Netflix", price: "15.90", day: "14" });
  await btn(page.getByRole("dialog"), "Save subscription").click();
  await expect(page.getByText("Subscription added")).toBeVisible();
  await expect(page.getByRole("dialog").getByLabel("Name", { exact: true })).toHaveCount(0);
  await expect(itemsOf(page)).toHaveCount(1);
  const item = itemsOf(page).first();
  await expect(item.getByRole("heading", { level: 3, name: "Netflix", exact: true })).toBeVisible();
  for (const t of ["SGD 15.90", "Monthly", "Renews on day 14"]) await expect(item).toContainText(t);
  await page.reload();
  await btn(adminMenu(page), "Subscriptions").click();
  await expect(itemsOf(page)).toHaveCount(1);
  await expect(itemsOf(page).first().getByRole("heading", { level: 3, name: "Netflix", exact: true })).toBeVisible();
  for (const t of ["SGD 15.90", "Monthly", "Renews on day 14"]) await expect(itemsOf(page).first()).toContainText(t);
  const stored = storedSubs();
  expect(stored).toHaveLength(1);
  expect(stored[0]).toMatchObject({ name: "Netflix", priceCents: 1590, currency: "SGD", period: "monthly", day: 14, month: null });
  await context.close();
});

test("E2E-03: a yearly entry and a 100-letter name fit a 375 px dark screen", async ({ browser }) => {
  dbReset();
  const { context, page } = await newOwnerContext(browser, 375, 812);
  await openPhone(page);
  await toTheme(page, "dark");
  await addOne(page, { name: "Domain", price: "120", currency: "USD", period: "Yearly", month: "March", day: "3" });
  for (const t of ["Domain", "USD 120.00", "Yearly", "Renews on 3 March"]) await expect(listOf(page)).toContainText(t);
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await noOverflow(page, "first");
  const long = "W".repeat(100);
  await addOne(page, { name: long, price: "5", currency: "EUR", period: "Monthly", day: "1" });
  await expect(itemsOf(page)).toHaveCount(2);
  await expect(itemsOf(page).nth(0).getByRole("heading", { level: 3 })).toHaveText("Domain");
  await expect(itemsOf(page).nth(1).getByRole("heading", { level: 3 })).toHaveText(long);
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await noOverflow(page, "second");
  await context.close();
});

test("E2E-05: a form that breaks a rule shows the problem at its field and sends nothing", async ({ browser }) => {
  dbReset();
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await btn(screenOf(page), "Add subscription").click();
  const s = page.getByRole("dialog");
  const DAY = "The renewal day must be a whole number from 1 to 31.";
  const rows: Array<[string, Fill, string]> = [
    ["a", { name: "", price: "10", day: "5" }, "A subscription needs a name."],
    ["b", { name: "Spotify", price: "", day: "5" }, "Enter a price, for example 15.90."],
    ["c", { price: "-1" }, "The price cannot be negative."],
    ["d", { price: "abc" }, "The price must be a number, for example 15.90."],
    ["e", { price: "10", day: "32" }, DAY],
    ["f", { day: "0" }, DAY],
    ["g", { period: "Yearly", price: "10", day: "5" }, "Choose the month of the renewal."],
  ];
  for (const [label, fill, text] of rows) {
    await fillForm(page, fill);
    await btn(s, "Save subscription").click();
    await expect(s.getByText(text, { exact: true }).first(), label).toBeVisible();
    await expect(itemsOf(page), label).toHaveCount(0);
    expect(storedSubs(), label).toHaveLength(0);
    await expect(s.getByLabel("Name", { exact: true }), label).toHaveValue(label === "a" ? "" : "Spotify");
  }
  const options = (label: string): Promise<string[]> => s.getByLabel(label, { exact: true }).locator("option").allTextContents();
  expect(await options("Currency")).toEqual(["SGD", "USD", "EUR", "GBP", "MYR", "AUD", "JPY"]);
  await fillForm(page, { name: "Spotify", price: "10", period: "Monthly", day: "5" });
  expect(await options("Billing period")).toEqual(["Monthly", "Yearly"]);
  await btn(s, "Save subscription").click();
  await expect(itemsOf(page)).toHaveCount(1);
  await expect(itemsOf(page).first().getByRole("heading", { level: 3, name: "Spotify", exact: true })).toBeVisible();
  await context.close();
});

test("E2E-06: a failed save keeps the form open with what was typed and stores nothing", async ({ browser }) => {
  dbReset();
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await expect(page.getByText("No subscriptions yet.")).toBeVisible();
  dbBreak();
  await btn(screenOf(page), "Add subscription").click();
  await fillForm(page, { name: "Netflix", price: "15.90", currency: "SGD", period: "Monthly", day: "14" });
  await btn(page.getByRole("dialog"), "Save subscription").click();
  await expect(page.getByRole("alert").filter({ hasText: "The subscription could not be saved." })).toBeVisible();
  const s = page.getByRole("dialog");
  await expect(s.getByLabel("Name", { exact: true })).toHaveValue("Netflix");
  await expect(s.getByLabel("Price", { exact: true })).toHaveValue("15.90");
  await expect(s.getByLabel("Currency", { exact: true })).toHaveValue("SGD");
  await expect(s.getByLabel("Billing period", { exact: true })).toHaveValue("monthly");
  await expect(s.getByLabel("Renewal day", { exact: true })).toHaveValue("14");
  await expect(itemsOf(page).filter({ hasText: "Netflix" })).toHaveCount(0);
  dbFix();
  await page.reload();
  await btn(adminMenu(page), "Subscriptions").click();
  await expect(page.getByText("No subscriptions yet.")).toBeVisible();
  expect(storedSubs()).toHaveLength(0);
  await context.close();
});

test("E2E-09: a list that cannot be loaded shows only the failure and the menu stays usable", async ({ browser }) => {
  dbReset();
  dbBreak();
  const { context, page } = await newOwnerContext(browser, 1280);
  await page.goto(PANEL);
  await btn(adminMenu(page), "Subscriptions").click();
  await expect(page.getByText("The subscriptions could not be loaded.")).toBeVisible();
  await expect(page.getByText("No subscriptions yet.")).not.toBeVisible();
  await expect(btn(page, "Add subscription")).toHaveCount(0);
  await expect(adminMenu(page).getByRole("button")).toHaveCount(11);
  for (const b of await adminMenu(page).getByRole("button").all()) await expect(b).toBeEnabled();
  await context.close();
});

test("E2E-11: a double tap on Save adds one subscription", async ({ browser, request }) => {
  dbReset();
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await btn(screenOf(page), "Add subscription").click();
  await fillForm(page, { name: "Spotify", price: "9.99", currency: "SGD", period: "Monthly", day: "5" });
  await btn(page.getByRole("dialog"), "Save subscription").click({ clickCount: 2 });
  await expect(page.getByText("Subscription added")).toBeVisible();
  await expect(itemsOf(page)).toHaveCount(1);
  await expect(itemsOf(page).first().getByRole("heading", { level: 3, name: "Spotify", exact: true })).toBeVisible();
  await page.reload();
  await btn(adminMenu(page), "Subscriptions").click();
  await expect(itemsOf(page)).toHaveCount(1);
  expect(subsOf(await send(request, await ownerCookie(), "GET", API))).toHaveLength(1);
  await context.close();
});

test("E2E-13: Subscriptions is the last menu item and the last Overview card, on a wide and a narrow screen", async ({ browser }) => {
  dbReset();
  const wide = await newOwnerContext(browser, 1280);
  const page = wide.page;
  await page.goto(PANEL);
  const buttons = adminMenu(page).getByRole("button");
  await expect(buttons).toHaveCount(11);
  await expect(buttons.last()).toHaveText("Subscriptions");
  await expect(buttons.nth(9)).toHaveText(/^Tasks/);
  const cards = page.getByRole("list", { name: "Section overview" }).getByRole("listitem");
  await expect(cards).toHaveCount(10);
  const last = cards.last();
  await expect(last.getByRole("heading", { level: 3, name: "Subscriptions", exact: true })).toBeVisible();
  await expect(last).toContainText("Your paid subscriptions and when they renew.");
  await expect(last).not.toContainText("Entries:");
  await last.getByRole("button").first().click();
  await expect(screenOf(page)).toBeVisible();
  await wide.context.close();

  const narrow = await newOwnerContext(browser, 375, 812);
  const phone = narrow.page;
  await phone.goto(PANEL);
  await btn(mainBar(phone), "Menu").click();
  const sheetButtons = sheetOf(phone).getByRole("navigation", { name: "Admin sections" }).getByRole("button");
  await expect(sheetButtons).toHaveCount(11);
  await expect(sheetButtons.last()).toHaveText(/^Subscriptions/);
  await expect(mainBar(phone).getByRole("button", { name: "Subscriptions" })).toHaveCount(0);
  await narrow.context.close();
});

test("E2E-08 [guard]: no public page and not the publish status holds a subscription", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const added = await send(request, owner, "POST", API, body({ name: "Netflix", price: 15.9, day: 14 }));
  expect(added.status).toBe(200);
  for (const url of ["/", "/blog/", "/rss.xml", "/sitemap.xml", "/robots.txt"]) {
    const res = await send(request, null, "GET", url);
    expect([url, res.status]).toEqual([url, 200]);
    expect(res.text, url).not.toContain("Netflix");
  }
  const status = await send(request, owner, "GET", "/api/admin/publish/status/");
  expect(status.status).toBe(200);
  expect(status.text).not.toContain("Netflix");
});

test("E2E-14: the storage is private, the route checks the owner first and no public file knows subscriptions", async () => {
  const read = (path: string): string => fs.readFileSync(path, "utf8");
  const squash = (text: string): string => text.replace(/\s+/g, " ");
  const migration = read("supabase/migrations/20261212000000_subscriptions.sql");
  const sql = read("src/lib/server/subscriptionSql.ts");
  const route = read("src/app/api/admin/subscriptions/route.ts");

  expect(migration).toContain("create table if not exists subscriptions");
  expect(migration).toContain("alter table subscriptions enable row level security");
  const migrationCode = migration
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("--"))
    .join("\n");
  expect(migrationCode.toLowerCase()).not.toContain("insert");
  const block = /SUBSCRIPTION_SCHEMA_STATEMENTS[^=]*=\s*\[([\s\S]*?)\n\];/.exec(sql);
  expect(block).not.toBeNull();
  const statements = [...(block?.[1] ?? "").matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1]);
  expect(statements.length).toBeGreaterThanOrEqual(2);
  for (const statement of statements) expect(squash(migration)).toContain(squash(statement));

  for (const fn of ["GET", "POST"]) {
    const start = route.indexOf(`export async function ${fn}`);
    expect(start, fn).toBeGreaterThan(-1);
    const rest = route.slice(start);
    const inner = rest.slice(rest.indexOf("{", rest.indexOf(")")) + 1);
    expect(inner.trimStart().startsWith("const refused = await refusal();"), fn).toBe(true);
  }
  expect(route).toContain("ownerRefusal(getPanelState)");
  expect(route.indexOf("ownerRefusal(getPanelState)")).toBeLessThan(route.indexOf("export async function GET"));
  expect(route).toContain('export const dynamic = "force-dynamic"');
  expect(route).not.toContain("process.env");

  const forbidden = [
    "subscriptionStore",
    "subscriptionSql",
    "SubscriptionsSection",
    "subscriptionsClient",
    "@/lib/admin/subscriptions",
    "api/admin/subscriptions",
  ];
  const walk = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${dir}/${e.name}`) : [`${dir}/${e.name}`]));
  const all = [...walk("src"), ...walk("public")];
  const watched = new Set<string>([
    "src/app/page.tsx",
    "src/app/layout.tsx",
    "src/app/blog/page.tsx",
    "src/app/blog/[slug]/page.tsx",
    "src/app/rss.xml/route.ts",
    "src/app/sitemap.ts",
    "src/app/robots.ts",
    "src/lib/server/keptRead.ts",
    "src/lib/server/embedding.ts",
    "src/lib/server/answer.ts",
    "public/reminder-worker.js",
  ]);
  for (const f of all) {
    if (/^src\/lib\/server\/public[^/]*\.ts$/.test(f)) watched.add(f);
    if (/^src\/app\/api\/admin\/(publish|assistant|study-notes)\//.test(f)) watched.add(f);
  }
  for (const f of watched) {
    const text = read(f);
    for (const word of forbidden) expect(text.includes(word), `${f} mentions ${word}`).toBe(false);
  }
  const importers = all.filter((f) => /\.(ts|tsx|js)$/.test(f) && read(f).includes("@/lib/server/subscriptionStore"));
  expect(importers).toEqual(["src/app/api/admin/subscriptions/route.ts", "src/lib/server/assistantBoard.ts", "src/lib/server/dailyReminderStore.ts"]);

  expect(read("CLAUDE.md")).toContain("/api/admin/subscriptions/");
  expect(read("CLAUDE.md")).toContain("subscriptions` table");
  expect(read("Reference.md")).toContain("SubscriptionsSection");
});
