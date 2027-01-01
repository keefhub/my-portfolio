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
const UNKNOWN = "00000000-0000-4000-8000-000000000000";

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
  let payload: string | undefined;
  if (raw !== undefined) {
    payload = raw;
    headers["content-type"] = "application/json";
  } else if (data !== undefined) {
    payload = JSON.stringify(data);
    headers["content-type"] = "application/json";
  }
  const res = await request.fetch(url, { method, headers, data: payload, maxRedirects: 0 });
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
const NETFLIX = (over: Partial<Body> = {}): Body => ({ name: "Netflix", price: 15, currency: "SGD", period: "monthly", day: 14, month: null, ...over });
const simple = (name: string): Body => ({ name, price: 1, currency: "SGD", period: "monthly", day: 1, month: null });
const subsOf = (reply: Reply): Sub[] => (reply.json as { subscriptions: Sub[] }).subscriptions;
const subOf = (reply: Reply): Sub => (reply.json as { subscription: Sub }).subscription;

async function seed(request: APIRequestContext, owner: string, data: Body): Promise<Sub> {
  const reply = await send(request, owner, "POST", API, data);
  expect([reply.status, data.name]).toEqual([200, data.name]);
  return subOf(reply);
}
const withId = (id: string): string => API + "?id=" + id;

test("E2E-04: a change that breaks a rule is refused with one code and nothing is stored", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const n = await seed(request, owner, NETFLIX());
  const asSeeded = { id: n.id, name: "Netflix", price: 15, currency: "SGD", period: "monthly", day: 14, month: null };

  const rules: Array<[string, Partial<Body>, string]> = [
    ["1", { name: "" }, "name-required"],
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
    ["16", { month: 3 }, "month-unexpected"],
  ];
  const check = async (label: string, reply: Reply, code: string): Promise<void> => {
    expect([label, reply.status, reply.json], label).toEqual([label, 400, { error: code }]);
    const list = await send(request, owner, "GET", API);
    expect([label, list.status, subsOf(list)], label).toEqual([label, 200, [asSeeded]]);
  };

  for (const [label, over, code] of rules) {
    await check(label, await send(request, owner, "PUT", withId(n.id), NETFLIX(over)), code);
  }

  const { month: _month, ...noMonth } = NETFLIX();
  void _month;
  await check("extra", await send(request, owner, "PUT", withId(n.id), { ...NETFLIX(), extra: 1 }), "invalid");
  await check("no month key", await send(request, owner, "PUT", withId(n.id), noMonth), "invalid");
  await check("price string", await send(request, owner, "PUT", withId(n.id), NETFLIX({ price: "10" })), "invalid");
  await check("day string", await send(request, owner, "PUT", withId(n.id), NETFLIX({ day: "5" })), "invalid");
  await check("raw {", await send(request, owner, "PUT", withId(n.id), undefined, "{"), "invalid");
  await check("no body", await send(request, owner, "PUT", withId(n.id)), "invalid");

  await check("no id", await send(request, owner, "PUT", API, NETFLIX({ price: 20 })), "invalid");
  await check("abc id", await send(request, owner, "PUT", withId("abc"), NETFLIX({ price: 20 })), "invalid");
  await check("upper id", await send(request, owner, "PUT", withId(n.id.toUpperCase()), NETFLIX({ price: 20 })), "invalid");

  await check("precedence", await send(request, owner, "PUT", withId(UNKNOWN), NETFLIX({ name: "" })), "name-required");
});

test("E2E-05: a valid change replaces all six values in place and keeps the add ordering", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const s = await seed(request, owner, { name: "Spotify", price: 10, currency: "EUR", period: "yearly", day: 5, month: 3 });
  const n = await seed(request, owner, NETFLIX());

  const first = await send(request, owner, "PUT", withId(s.id), { name: "Spotify", price: 12.5, currency: "USD", period: "monthly", day: 7, month: null });
  expect(first.status).toBe(200);
  expect(subOf(first)).toEqual({ id: s.id, name: "Spotify", price: 12.5, currency: "USD", period: "monthly", day: 7, month: null });
  const afterFirst = subsOf(await send(request, owner, "GET", API));
  expect(afterFirst).toHaveLength(2);
  const spotify = afterFirst.find((x) => x.id === s.id);
  expect(spotify?.name).toBe("Spotify");
  expect(spotify?.month).toBeNull();
  const stored = (readDbFile().subscriptions as Array<Record<string, unknown>>).find((x) => x.id === s.id);
  expect(stored?.month).toBeNull();
  expect(stored?.priceCents).toBe(1250);

  const second = await send(request, owner, "PUT", withId(s.id), { name: "netflix", price: 12.5, currency: "USD", period: "monthly", day: 7, month: null });
  expect(second.status).toBe(200);
  expect(subsOf(await send(request, owner, "GET", API)).map((x) => x.name)).toEqual(["netflix", "Netflix"]);

  expect((await send(request, owner, "PUT", withId(n.id), NETFLIX({ price: 1 }))).status).toBe(200);
  expect((await send(request, owner, "PUT", withId(n.id), NETFLIX({ price: 2 }))).status).toBe(200);
  const afterNetflix = subsOf(await send(request, owner, "GET", API));
  expect(afterNetflix).toHaveLength(2);
  expect(afterNetflix.find((x) => x.id === n.id)?.price).toBe(2);

  const yearlyNoMonth = await send(request, owner, "PUT", withId(s.id), { name: "Spotify", price: 12.5, currency: "USD", day: 7, period: "yearly", month: null });
  expect([yearlyNoMonth.status, yearlyNoMonth.json]).toEqual([400, { error: "month-required" }]);
  const monthlyMonth = await send(request, owner, "PUT", withId(s.id), { name: "Spotify", price: 12.5, currency: "USD", day: 7, period: "monthly", month: 3 });
  expect([monthlyMonth.status, monthlyMonth.json]).toEqual([400, { error: "month-unexpected" }]);
});

test("E2E-09: the owner check runs first on PUT and DELETE, before the body, the query and the database", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const mallory = await otherCookie();
  const n = await seed(request, owner, NETFLIX());

  const attempts = async (cookie: string | null, status: number, error: string): Promise<void> => {
    const replies = [
      await send(request, cookie, "PUT", withId(n.id), NETFLIX({ name: "Hacker", price: 99.5 })),
      await send(request, cookie, "PUT", withId(n.id), undefined, "{"),
      await send(request, cookie, "PUT", API, NETFLIX({ name: "Hacker", price: 99.5 })),
      await send(request, cookie, "DELETE", withId(n.id)),
      await send(request, cookie, "DELETE", API),
    ];
    for (const reply of replies) {
      expect([reply.status, reply.json]).toEqual([status, { error }]);
      for (const word of ["Netflix", "99.5", "Hacker"]) expect(reply.text).not.toContain(word);
    }
  };

  for (const broken of [false, true]) {
    if (broken) dbBreak();
    await attempts(null, 401, "not-signed-in");
    await attempts(mallory, 403, "not-allowed");
    if (broken) dbFix();
  }

  const list = await send(request, owner, "GET", API);
  expect(list.status).toBe(200);
  const subs = subsOf(list);
  expect(subs).toHaveLength(1);
  expect(subs[0]).toMatchObject({ id: n.id, name: "Netflix", price: 15 });
});

test("E2E-12: a change and a delete reach no public page or feed", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const n = await seed(request, owner, NETFLIX());
  const o = await seed(request, owner, { name: "Old Magazine", price: 4.5, currency: "GBP", period: "monthly", day: 1, month: null });

  expect((await send(request, owner, "PUT", withId(n.id), NETFLIX({ price: 20 }))).status).toBe(200);
  expect((await send(request, owner, "DELETE", withId(o.id))).status).toBe(200);

  for (const url of ["/", "/blog/", "/rss.xml", "/sitemap.xml", "/robots.txt"]) {
    const reply = await send(request, null, "GET", url);
    expect([url, reply.status]).toEqual([url, 200]);
    expect(reply.text).not.toContain("Netflix");
    expect(reply.text).not.toContain("Old Magazine");
  }
  const status = await send(request, owner, "GET", "/api/admin/publish/status/");
  expect(status.status).toBe(200);
  expect(status.text).not.toContain("Netflix");
  expect(status.text).not.toContain("Old Magazine");
});

test("E2E-14: a delete removes exactly one entry and a missing or malformed id is refused", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const a = await seed(request, owner, simple("A"));
  const b = await seed(request, owner, simple("B"));
  await seed(request, owner, simple("C"));

  const first = await send(request, owner, "DELETE", withId(a.id));
  expect([first.status, first.json]).toEqual([200, { deleted: true }]);
  expect(subsOf(await send(request, owner, "GET", API)).map((x) => x.name)).toEqual(["B", "C"]);

  for (const reply of [
    await send(request, owner, "DELETE", withId(a.id)),
    await send(request, owner, "DELETE", withId(UNKNOWN)),
    await send(request, owner, "PUT", withId(UNKNOWN), simple("Z")),
  ]) {
    expect([reply.status, reply.json]).toEqual([404, { error: "not-found" }]);
  }
  for (const reply of [
    await send(request, owner, "DELETE", API),
    await send(request, owner, "DELETE", withId("abc")),
    await send(request, owner, "DELETE", withId(b.id.toUpperCase())),
  ]) {
    expect([reply.status, reply.json]).toEqual([400, { error: "invalid" }]);
  }
  expect(subsOf(await send(request, owner, "GET", API)).map((x) => x.name)).toEqual(["B", "C"]);
});

// ---- Browser rows (Step 2) ----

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
const listOf = (page: Page): Locator => page.getByRole("list", { name: "Subscriptions", exact: true });
const itemsOf = (page: Page): Locator => listOf(page).getByRole("listitem");
const storedSubs = (): Array<Record<string, unknown>> => (readDbFile().subscriptions as Array<Record<string, unknown>> | undefined) ?? [];
const editForm = (page: Page): Locator => page.getByRole("dialog", { name: "Edit subscription", exact: true }).locator("form");
const confirmGroup = (page: Page): Locator => screenOf(page).getByRole("group", { name: "Confirm delete" });
const field = (page: Page, label: string): Locator => page.getByRole("dialog").getByLabel(label, { exact: true });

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
const OLD_MAGAZINE = (): Body => ({ name: "Old Magazine", price: 4.5, currency: "GBP", period: "monthly", day: 1, month: null });

test("E2E-01: the owner edits a price and it is still there after a reload", async ({ browser, request }) => {
  dbReset();
  await seed(request, await ownerCookie(), NETFLIX());
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await btn(screenOf(page), "Edit Netflix").click();
  await expect(editForm(page)).toBeVisible();
  await expect(field(page, "Price")).toHaveValue("15.00");
  await field(page, "Price").fill("18.50");
  await btn(page.getByRole("dialog"), "Save subscription").click();
  await expect(screenOf(page).getByText("Subscription saved")).toBeVisible();
  await expect(editForm(page)).toHaveCount(0);
  await expect(itemsOf(page)).toHaveCount(1);
  await expect(itemsOf(page).first()).toContainText("SGD 18.50");
  await expect(itemsOf(page).first()).toContainText("Monthly");
  await page.reload();
  await btn(adminMenu(page), "Subscriptions").click();
  await expect(itemsOf(page)).toHaveCount(1);
  await expect(itemsOf(page).first()).toContainText("SGD 18.50");
  const stored = storedSubs();
  expect(stored).toHaveLength(1);
  expect(stored[0]).toMatchObject({ priceCents: 1850 });
  await context.close();
});

test("E2E-02: the owner changes a monthly entry to yearly and the day is kept", async ({ browser, request }) => {
  dbReset();
  await seed(request, await ownerCookie(), { name: "Spotify", price: 10, currency: "EUR", period: "monthly", day: 5, month: null });
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await btn(screenOf(page), "Edit Spotify").click();
  await field(page, "Billing period").selectOption({ label: "Yearly" });
  const month = field(page, "Renewal month");
  await expect(month).toBeVisible();
  await expect(month.locator("option", { hasText: "Choose a month" })).toHaveCount(1);
  await month.selectOption({ label: "March" });
  await expect(field(page, "Renewal day")).toHaveValue("5");
  await btn(page.getByRole("dialog"), "Save subscription").click();
  await expect(itemsOf(page)).toHaveCount(1);
  for (const t of ["EUR 10.00", "Yearly", "Renews on 5 March"]) await expect(itemsOf(page).first()).toContainText(t);
  await expect(page.getByRole("heading", { level: 3, name: "Spotify", exact: true })).toHaveCount(1);
  const stored = storedSubs();
  expect(stored).toHaveLength(1);
  expect(stored[0]).toMatchObject({ period: "yearly", month: 3, day: 5 });
  await context.close();
});

test("E2E-03: an edit that breaks a rule shows the message, sends nothing and keeps what was typed", async ({ browser, request }) => {
  dbReset();
  await seed(request, await ownerCookie(), NETFLIX());
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  let puts = 0;
  page.on("request", (r) => {
    if (r.method() === "PUT") puts += 1;
  });
  await btn(screenOf(page), "Edit Netflix").click();
  await field(page, "Name").fill("");
  await field(page, "Price").fill("19.99");
  await btn(page.getByRole("dialog"), "Save subscription").click();
  await expect(page.getByRole("dialog").getByText("A subscription needs a name.")).toBeVisible();
  await expect(editForm(page)).toBeVisible();
  await expect(field(page, "Name")).toHaveValue("");
  await expect(field(page, "Price")).toHaveValue("19.99");
  expect(puts).toBe(0);
  await page.reload();
  await btn(adminMenu(page), "Subscriptions").click();
  await expect(itemsOf(page)).toHaveCount(1);
  for (const t of ["Netflix", "SGD 15.00", "Monthly"]) await expect(itemsOf(page).first()).toContainText(t);
  expect(storedSubs()[0]).toMatchObject({ priceCents: 1500 });
  await context.close();
});

test("E2E-06: the owner deletes an entry after confirming", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  await seed(request, owner, OLD_MAGAZINE());
  await seed(request, owner, NETFLIX());
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await btn(screenOf(page), "Delete Old Magazine").click();
  await expect(confirmGroup(page)).toBeVisible();
  await expect(confirmGroup(page)).toContainText('Delete "Old Magazine"? This cannot be undone.');
  expect(storedSubs()).toHaveLength(2);
  await btn(confirmGroup(page), "Confirm delete").click();
  await expect(screenOf(page).getByText("Subscription deleted")).toBeVisible();
  await expect(itemsOf(page)).toHaveCount(1);
  await expect(itemsOf(page).first().getByRole("heading", { level: 3 })).toHaveText("Netflix");
  await expect(screenOf(page).getByText("Old Magazine")).toHaveCount(0);
  await page.reload();
  await btn(adminMenu(page), "Subscriptions").click();
  await expect(itemsOf(page)).toHaveCount(1);
  await expect(itemsOf(page).first()).toContainText("Netflix");
  const stored = storedSubs();
  expect(stored).toHaveLength(1);
  expect(stored[0]).toMatchObject({ name: "Netflix" });
  await context.close();
});

test("E2E-07: cancelling the confirmation deletes nothing", async ({ browser, request }) => {
  dbReset();
  await seed(request, await ownerCookie(), OLD_MAGAZINE());
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  let deletes = 0;
  page.on("request", (r) => {
    if (r.method() === "DELETE") deletes += 1;
  });
  await btn(screenOf(page), "Delete Old Magazine").click();
  await expect(confirmGroup(page)).toBeVisible();
  await btn(confirmGroup(page), "Cancel").click();
  await expect(confirmGroup(page)).toHaveCount(0);
  await expect(itemsOf(page)).toHaveCount(1);
  for (const t of ["Old Magazine", "GBP 4.50", "Monthly", "Renews on day 1"]) await expect(itemsOf(page).first()).toContainText(t);
  expect(deletes).toBe(0);
  await page.reload();
  await btn(adminMenu(page), "Subscriptions").click();
  await expect(itemsOf(page)).toHaveCount(1);
  await expect(itemsOf(page).first()).toContainText("Old Magazine");
  expect(storedSubs()).toHaveLength(1);
  await context.close();
});

test("E2E-08: an entry deleted elsewhere is reported as gone on edit and on delete", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  await seed(request, owner, OLD_MAGAZINE());
  await seed(request, owner, NETFLIX());
  const a = await newOwnerContext(browser, 1280);
  const b = await newOwnerContext(browser, 1280);
  await openDesk(a.page);
  await openDesk(b.page);
  await btn(screenOf(a.page), "Delete Old Magazine").click();
  await btn(confirmGroup(a.page), "Confirm delete").click();
  await expect(screenOf(a.page).getByText("Subscription deleted")).toBeVisible();

  await btn(screenOf(b.page), "Edit Old Magazine").click();
  await field(b.page, "Price").fill("5");
  await btn(b.page.getByRole("dialog"), "Save subscription").click();
  await expect(screenOf(b.page).getByText('"Old Magazine" no longer exists.')).toBeVisible();
  await expect(editForm(b.page)).toHaveCount(0);
  await expect(itemsOf(b.page)).toHaveCount(1);
  await expect(itemsOf(b.page).first().getByRole("heading", { level: 3 })).toHaveText("Netflix");
  await expect(screenOf(b.page).getByText("Subscription saved")).toHaveCount(0);
  expect(storedSubs()).toHaveLength(1);

  const o2 = await seed(request, owner, OLD_MAGAZINE());
  await b.page.reload();
  await btn(adminMenu(b.page), "Subscriptions").click();
  await expect(itemsOf(b.page)).toHaveCount(2);
  const del = await send(request, owner, "DELETE", withId(o2.id));
  expect(del.status).toBe(200);
  await btn(screenOf(b.page), "Delete Old Magazine").click();
  await btn(confirmGroup(b.page), "Confirm delete").click();
  await expect(screenOf(b.page).getByText('"Old Magazine" no longer exists.')).toBeVisible();
  await expect(confirmGroup(b.page)).toHaveCount(0);
  await expect(itemsOf(b.page)).toHaveCount(1);
  await expect(itemsOf(b.page).first()).toContainText("Netflix");
  await expect(screenOf(b.page).getByText("Subscription deleted")).toHaveCount(0);
  await a.context.close();
  await b.context.close();
});

test("E2E-10: a save or a delete that cannot reach the database keeps everything and can be retried", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  await seed(request, owner, NETFLIX());
  await seed(request, owner, OLD_MAGAZINE());
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await btn(screenOf(page), "Edit Netflix").click();
  await field(page, "Price").fill("18.5");
  dbBreak();
  await btn(page.getByRole("dialog"), "Save subscription").click();
  await expect(page.getByRole("dialog").getByText("The subscription could not be saved.")).toBeVisible();
  await expect(editForm(page)).toBeVisible();
  await expect(field(page, "Price")).toHaveValue("18.5");
  dbFix();
  await btn(page.getByRole("dialog"), "Cancel").click();
  await btn(page.getByRole("alertdialog"), "Leave without saving").click();
  await expect(itemsOf(page).filter({ hasText: "Netflix" })).toContainText("SGD 15.00");
  expect(storedSubs().find((s) => s.name === "Netflix")).toMatchObject({ priceCents: 1500 });

  await btn(screenOf(page), "Delete Old Magazine").click();
  dbBreak();
  await btn(confirmGroup(page), "Confirm delete").click();
  await expect(confirmGroup(page).getByText("The subscription could not be deleted.")).toBeVisible();
  await expect(confirmGroup(page)).toBeVisible();
  await expect(itemsOf(page)).toHaveCount(2);
  dbFix();
  await btn(confirmGroup(page), "Confirm delete").click();
  await expect(screenOf(page).getByText("Subscription deleted")).toBeVisible();
  await expect(itemsOf(page)).toHaveCount(1);
  await expect(itemsOf(page).first()).toContainText("Netflix");
  await context.close();
});

test("E2E-11: a long name and the confirmation fit 375 px in both themes and work from the keyboard", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const long = "W".repeat(100);
  await seed(request, owner, { name: long, price: 5, currency: "EUR", period: "monthly", day: 1, month: null });
  await seed(request, owner, { name: "Domain", price: 120, currency: "USD", period: "yearly", day: 3, month: 3 });
  const { context, page } = await newOwnerContext(browser, 375, 812);
  await openPhone(page);
  await toTheme(page, "dark");
  await btn(screenOf(page), "Edit " + long).click();
  await noOverflow(page, "edit dark");
  await btn(page.getByRole("dialog"), "Cancel").click();
  await btn(screenOf(page), "Delete " + long).click();
  await expect(confirmGroup(page)).toBeVisible();
  await noOverflow(page, "confirm dark");
  await toTheme(page, "light");
  await noOverflow(page, "confirm light");
  await expect(btn(confirmGroup(page), "Cancel")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(confirmGroup(page)).toHaveCount(0);
  await expect(btn(screenOf(page), "Delete " + long)).toBeFocused();

  await btn(screenOf(page), "Delete Domain").focus();
  await page.keyboard.press("Enter");
  await expect(btn(confirmGroup(page), "Cancel")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(btn(confirmGroup(page), "Confirm delete")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(screenOf(page).getByText("Subscription deleted")).toBeVisible();
  await expect(itemsOf(page)).toHaveCount(1);
  expect(storedSubs()).toHaveLength(1);
  await context.close();
});

test("E2E-13: the route's shape, the owner check first, no saved versions, no migration and the docs name change and delete", async () => {
  const read = (path: string): string => fs.readFileSync(path, "utf8");
  const route = read("src/app/api/admin/subscriptions/route.ts");
  const store = read("src/lib/server/subscriptionStore.ts");
  const sql = read("src/lib/server/subscriptionSql.ts");
  const claude = read("CLAUDE.md");
  const reference = read("Reference.md");

  const exported = [...route.matchAll(/export async function (\w+)/g)].map((m) => m[1]);
  expect([...exported].sort()).toEqual(["DELETE", "GET", "POST", "PUT"]);

  for (const name of ["GET", "POST", "PUT", "DELETE"]) {
    const at = route.indexOf("export async function " + name);
    expect(at, name).toBeGreaterThanOrEqual(0);
    const open = route.indexOf("{", route.indexOf(")", at));
    expect(route.slice(open + 1).trimStart().startsWith("const refused = await refusal();"), name).toBe(true);
  }
  const firstExport = route.indexOf("export async function");
  const guardAt = route.indexOf("ownerRefusal(getPanelState)");
  expect(guardAt).toBeGreaterThanOrEqual(0);
  expect(guardAt).toBeLessThan(firstExport);
  expect(route).not.toContain("process.env");

  expect(store).not.toContain("entry_versions");
  expect(store).not.toContain("recordVersion");
  expect(sql).toContain("update subscriptions set");
  expect(sql).toContain("delete from subscriptions where id = $1");

  const migrations = fs.readdirSync("supabase/migrations").filter((f) => /^\d{14}_subscriptions\.sql$/.test(f));
  expect(migrations).toEqual(["20261212000000_subscriptions.sql"]);

  const line = claude.split("\n").find((l) => l.includes("/api/admin/subscriptions/")) ?? "";
  expect(line).toContain("PUT?id=");
  expect(line).toContain("DELETE?id=");
  expect(reference).toContain("SubscriptionEntry");
});
