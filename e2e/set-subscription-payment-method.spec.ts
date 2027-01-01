import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page, type Route } from "@playwright/test";
import { encode } from "next-auth/jwt";
import { toTheme } from "./support/theme";

test.describe.configure({ mode: "serial" });
// The tests of this file share one stand-in database file, so every test starts with dbReset().

const STAND_IN_PREFIX = "stand-in:";
const afterPrefix = (value: string): string => (value.startsWith(STAND_IN_PREFIX) ? value.slice(STAND_IN_PREFIX.length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");

const API = "/api/admin/subscriptions/payment/";
const SUBS_API = "/api/admin/subscriptions/";
const CARDS_API = "/api/admin/subscriptions/cards/";

const SESSION_COOKIE = "authjs.session-token";
type Claims = { sub: string; email: string; name: string; emailVerified: boolean };
const setting = (name: string): string => process.env[name] ?? "";
const OWNER = (): Claims => ({ sub: "owner-1", email: setting("ADMIN_EMAIL"), name: "Owner Test", emailVerified: true });
const OTHER = (): Claims => ({ sub: "other-1", email: "mallory@example.test", name: "Mallory Intruder", emailVerified: true });

async function cookieOf(claims: Claims): Promise<string> {
  const token = await encode({ token: { ...claims }, secret: setting("AUTH_SECRET"), salt: SESSION_COOKIE, maxAge: 3600 });
  return SESSION_COOKIE + "=" + token;
}
const ownerCookie = (): Promise<string> => cookieOf(OWNER());
const otherCookie = (): Promise<string> => cookieOf(OTHER());

function readDbFile(): Record<string, unknown> {
  if (DB_FILE === "" || !fs.existsSync(DB_FILE)) return {};
  const text = fs.readFileSync(DB_FILE, "utf8");
  return text === "" ? {} : (JSON.parse(text) as Record<string, unknown>);
}
function dbReset(): void {
  expect(DB_FILE, "the test run sets POSTGRES_URL to a stand-in").not.toBe("");
  fs.rmSync(DB_FILE, { force: true });
}
function dbSetFlag(key: string): void {
  const content = readDbFile();
  content[key] = true;
  fs.writeFileSync(DB_FILE, JSON.stringify(content));
}
function dbUnsetFlag(key: string): void {
  const content = readDbFile();
  delete content[key];
  fs.writeFileSync(DB_FILE, JSON.stringify(content));
}

test.afterEach(() => {
  if (DB_FILE !== "" && fs.existsSync(DB_FILE)) {
    dbUnsetFlag("unreachable");
    dbUnsetFlag("subscriptionPaymentsUnreachable");
  }
});

type Reply = { status: number; text: string; json: unknown };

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
  return { status: res.status(), text, json };
}

type Payment = { subscriptionId: string; payer: string };
const NOTION = { name: "Notion", price: 20, currency: "SGD", period: "monthly", day: 3, month: null };
const NIL = "00000000-0000-4000-8000-000000000000";
const UNKNOWN_CARD = "11111111-1111-4111-8111-111111111111";

async function addCard(request: APIRequestContext, name: string, currency: string): Promise<string> {
  const r = await send(request, await ownerCookie(), "POST", CARDS_API, { name, currency });
  expect(r.status).toBe(200);
  return (r.json as { card: { id: string } }).card.id;
}
async function addSub(request: APIRequestContext, name: string): Promise<string> {
  const r = await send(request, await ownerCookie(), "POST", SUBS_API, { ...NOTION, name });
  expect(r.status).toBe(200);
  return (r.json as { subscription: { id: string } }).subscription.id;
}
const setPayer = async (request: APIRequestContext, subId: string, payer: unknown): Promise<Reply> =>
  send(request, await ownerCookie(), "PUT", `${API}?subscriptionId=${subId}`, { payer });
const readPayments = async (request: APIRequestContext): Promise<Payment[]> => {
  const r = await send(request, await ownerCookie(), "GET", API);
  expect(r.status).toBe(200);
  return (r.json as { payments: Payment[] }).payments;
};

test("E2E-07: a visitor and a non-owner are refused before any read or write", async ({ request }) => {
  dbReset();
  const visa = await addCard(request, "Visa", "SGD");
  const notion = await addSub(request, "Notion");
  expect((await setPayer(request, notion, visa)).status).toBe(200);
  const statusBefore = (await send(request, await ownerCookie(), "GET", "/api/admin/publish/status/")).text;

  for (const [cookie, status, error] of [
    [null, 401, "not-signed-in"],
    [await otherCookie(), 403, "not-allowed"],
  ] as Array<[string | null, number, string]>) {
    const replies = [
      await send(request, cookie, "GET", API),
      await send(request, cookie, "PUT", `${API}?subscriptionId=${notion}`, { payer: null }),
    ];
    for (const r of replies) expect([r.status, r.json]).toEqual([status, { error }]);
  }

  dbSetFlag("subscriptionPaymentsUnreachable");
  const flagged = await send(request, null, "GET", API);
  expect([flagged.status, flagged.json]).toEqual([401, { error: "not-signed-in" }]);
  dbUnsetFlag("subscriptionPaymentsUnreachable");

  expect(await readPayments(request)).toEqual([{ subscriptionId: notion, payer: visa }]);
  const statusAfter = (await send(request, await ownerCookie(), "GET", "/api/admin/publish/status/")).text;
  expect(statusAfter).toBe(statusBefore);
  for (const p of ["/", "/blog/", "/rss.xml", "/sitemap.xml"]) {
    expect(await (await request.get(p)).text()).not.toContain("Payment:");
  }
});

test("E2E-10: the payment route stores one payer, refuses a bad body or another currency, and no other route touches it", async ({ request }) => {
  dbReset();
  const visa = await addCard(request, "Visa", "SGD");
  const amex = await addCard(request, "Amex", "USD");
  const notion = await addSub(request, "Notion");
  const ownerC = await ownerCookie();
  const put = (id: string, payer: unknown): Promise<Reply> => setPayer(request, id, payer);

  expect((await put(notion, visa)).json).toEqual({ payer: visa });
  const second = await put(notion, visa);
  expect([second.status, second.json]).toEqual([200, { payer: visa }]);
  expect(await readPayments(request)).toEqual([{ subscriptionId: notion, payer: visa }]);
  const cash = await put(notion, "cash");
  expect([cash.status, cash.json]).toEqual([200, { payer: "cash" }]);
  expect(await readPayments(request)).toEqual([{ subscriptionId: notion, payer: "cash" }]);
  const cleared = await put(notion, null);
  expect([cleared.status, cleared.json]).toEqual([200, { payer: null }]);
  expect(await readPayments(request)).toEqual([]);

  const url = `${API}?subscriptionId=${notion}`;
  const invalid: Reply[] = [
    await send(request, ownerC, "PUT", url, {}),
    await send(request, ownerC, "PUT", url, { payer: 1 }),
    await send(request, ownerC, "PUT", url, { payer: "" }),
    await send(request, ownerC, "PUT", url, { payer: null, extra: 1 }),
    await send(request, ownerC, "PUT", url, undefined, "not json"),
    await send(request, ownerC, "PUT", API, { payer: null }),
    await send(request, ownerC, "PUT", `${API}?subscriptionId=bad id!`, { payer: null }),
  ];
  for (const r of invalid) expect([r.status, r.json]).toEqual([400, { error: "invalid" }]);

  for (const payer of ["cash", null]) {
    const r = await send(request, ownerC, "PUT", `${API}?subscriptionId=${NIL}`, { payer });
    expect([r.status, r.json]).toEqual([404, { error: "not-found" }]);
  }
  const unknownCard = await put(notion, UNKNOWN_CARD);
  expect([unknownCard.status, unknownCard.json]).toEqual([404, { error: "card-not-found" }]);
  const wrongCurrency = await put(notion, amex);
  expect([wrongCurrency.status, wrongCurrency.json]).toEqual([400, { error: "payer-currency" }]);
  expect(await readPayments(request)).toEqual([]);

  expect((await put(notion, visa)).status).toBe(200);
  const six = { name: "Notion Plus", price: 20, currency: "SGD", period: "monthly", day: 3, month: null };
  expect((await send(request, ownerC, "PUT", `${SUBS_API}?id=${notion}`, six)).status).toBe(200);
  expect(await readPayments(request)).toEqual([{ subscriptionId: notion, payer: visa }]);
  expect((await send(request, ownerC, "PUT", `${SUBS_API}?id=${notion}`, { ...six, currency: "USD" })).status).toBe(200);
  expect(await readPayments(request)).toEqual([]);

  expect((await send(request, ownerC, "PUT", `${SUBS_API}?id=${notion}`, { ...six, currency: "SGD" })).status).toBe(200);
  expect((await put(notion, visa)).status).toBe(200);
  expect((await send(request, ownerC, "DELETE", `${CARDS_API}?id=${visa}`)).status).toBe(200);
  expect(await readPayments(request)).toEqual([]);
  const subs = await send(request, ownerC, "GET", SUBS_API);
  expect(subs.text).toContain(notion);

  for (const method of ["POST", "PATCH", "DELETE"]) {
    expect((await send(request, ownerC, method, url, { payer: null })).status).toBe(405);
  }
});

test("E2E-15: the migration holds exactly the three link statements", () => {
  const root = process.cwd();
  const migration = fs.readFileSync(path.join(root, "supabase/migrations/20261215030000_subscription_payments.sql"), "utf8");
  const sql = fs.readFileSync(path.join(root, "src/lib/server/spendingSql.ts"), "utf8");
  const m = /SUBSCRIPTION_PAYMENT_SCHEMA_STATEMENTS[^=]*=\s*\[([\s\S]*?)\n?\]/.exec(sql);
  expect(m, "SUBSCRIPTION_PAYMENT_SCHEMA_STATEMENTS is declared").not.toBeNull();
  const strings = [...(m as RegExpExecArray)[1].matchAll(/`([^`]*)`|"((?:[^"\\]|\\.)*)"/g)].map((x) => (x[1] ?? x[2]).trim());
  expect(strings).toHaveLength(3);
  for (const s of strings) expect(migration).toContain(s + ";");
  const code = migration
    .split("\n")
    .filter((l) => !l.trim().startsWith("--"))
    .join("\n");
  const statements = code.split(";").map((s) => s.trim()).filter((s) => s !== "");
  expect(statements).toHaveLength(3);
});

// ---- Step 3: the section, the row and the card hook-up ----

const PANEL = "/bright-warm-greenhouse/";
const baseUrlOf = (): string => String(test.info().project.use.baseURL ?? "http://localhost:3100");
async function newOwnerContext(browser: Browser, width: number, height = 800): Promise<{ context: BrowserContext; page: Page }> {
  const base = baseUrlOf();
  const context = await browser.newContext({ baseURL: base, viewport: { width, height } });
  const token = (await ownerCookie()).slice(SESSION_COOKIE.length + 1);
  await context.addCookies([{ name: SESSION_COOKIE, value: token, url: base }]);
  return { context, page: await context.newPage() };
}
const btn = (scope: Locator | Page, name: string): Locator => scope.getByRole("button", { name, exact: true });
const adminMenu = (page: Page): Locator => page.getByRole("navigation", { name: "Admin sections" });
const subsList = (page: Page): Locator => page.getByRole("list", { name: "Subscriptions", exact: true });
const screenOf = (page: Page): Locator => page.locator('section[aria-label="Subscriptions section"]');
const cardsArea = (page: Page): Locator => page.getByRole("group", { name: "Spending cards", exact: true });
const entryOf = (page: Page, name: string): Locator =>
  subsList(page).getByRole("listitem").filter({ has: page.getByRole("heading", { level: 3, name, exact: true }) });
const payField = (page: Page): Locator => page.getByRole("dialog").getByLabel("Payment", { exact: true });
const optionsOf = async (page: Page): Promise<string[]> =>
  (await payField(page).locator("option").allTextContents()).map((t) => t.trim());
async function openDesk(page: Page): Promise<void> {
  await page.goto(PANEL);
  await btn(adminMenu(page), "Subscriptions").click();
  await expect(screenOf(page)).toBeVisible();
  await expect(cardsArea(page)).toBeVisible();
}
async function openPhone(page: Page): Promise<void> {
  await page.goto(PANEL);
  await btn(page.getByRole("navigation", { name: "Main sections" }), "Menu").click();
  await btn(page.getByRole("dialog", { name: "All sections" }), "Subscriptions").click();
  await expect(page.getByRole("dialog", { name: "All sections" })).toBeHidden();
  await expect(cardsArea(page)).toBeVisible();
}
async function addSubWith(request: APIRequestContext, name: string, currency: string): Promise<string> {
  const r = await send(request, await ownerCookie(), "POST", SUBS_API, { ...NOTION, name, currency });
  expect(r.status).toBe(200);
  return (r.json as { subscription: { id: string } }).subscription.id;
}
async function addCardIn(page: Page, name: string, currency: string): Promise<void> {
  await btn(cardsArea(page), "Add card").click();
  const form = page.getByRole("dialog", { name: "Add card", exact: true }).getByRole("form", { name: "New card form", exact: true });
  await form.getByLabel("Card name", { exact: true }).fill(name);
  await form.getByLabel("Currency", { exact: true }).selectOption(currency);
  await btn(page.getByRole("dialog", { name: "Add card", exact: true }), "Save card").click();
}

test("E2E-01: a payer chosen in the add form is saved and kept after a reload", async ({ browser, request }) => {
  dbReset();
  const visa = await addCard(request, "Visa", "SGD");
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await btn(screenOf(page), "Add subscription").click();
  await page.getByRole("dialog").getByLabel("Name", { exact: true }).fill("Notion");
  await page.getByRole("dialog").getByLabel("Price", { exact: true }).fill("20");
  await page.getByRole("dialog").getByLabel("Renewal day", { exact: true }).fill("3");
  await expect(payField(page)).toBeEnabled();
  await payField(page).selectOption({ label: "Visa" });
  await btn(page.getByRole("dialog"), "Save subscription").click();
  await expect(screenOf(page).getByText("Subscription added")).toBeVisible();
  await expect(entryOf(page, "Notion")).toContainText("Payment: Visa");
  await page.reload();
  await openDesk(page);
  await expect(entryOf(page, "Notion")).toContainText("Payment: Visa");
  const payments = await readPayments(request);
  expect(payments).toHaveLength(1);
  expect(payments[0].payer).toBe(visa);
  await context.close();
});

test("E2E-02: a payer is changed to Cash or to Not set", async ({ browser, request }) => {
  for (const choice of ["Cash", "Not set"]) {
    dbReset();
    const visa = await addCard(request, "Visa", "SGD");
    const notion = await addSub(request, "Notion");
    expect((await setPayer(request, notion, visa)).status).toBe(200);
    const { context, page } = await newOwnerContext(browser, 1280);
    await openDesk(page);
    await expect(entryOf(page, "Notion")).toContainText("Payment: Visa");
    await btn(screenOf(page), "Edit Notion").click();
    await expect(payField(page).locator("option:checked")).toHaveText("Visa");
    await payField(page).selectOption({ label: choice });
    await btn(page.getByRole("dialog"), "Save subscription").click();
    await expect(screenOf(page).getByText("Subscription saved")).toBeVisible();
    await expect(entryOf(page, "Notion")).toContainText(`Payment: ${choice}`);
    await page.reload();
    await openDesk(page);
    await expect(entryOf(page, "Notion")).toContainText(`Payment: ${choice}`);
    expect(await readPayments(request)).toEqual(choice === "Cash" ? [{ subscriptionId: notion, payer: "cash" }] : []);
    await context.close();
  }
});

test("E2E-03: saving the name, the price or the tag keeps the payment", async ({ browser, request }) => {
  for (const kind of ["name", "price", "tag"]) {
    dbReset();
    const visa = await addCard(request, "Visa", "SGD");
    const tag = await send(request, await ownerCookie(), "POST", "/api/admin/subscriptions/tags/", { name: "Work" });
    expect(tag.status).toBe(200);
    const notion = await addSub(request, "Notion");
    expect((await setPayer(request, notion, visa)).status).toBe(200);
    const { context, page } = await newOwnerContext(browser, 1280);
    await openDesk(page);
    await expect(entryOf(page, "Notion")).toContainText("Payment: Visa");
    let shown = "Notion";
    if (kind === "name") {
      shown = "Notion Plus";
      await btn(screenOf(page), "Edit Notion").click();
      await page.getByRole("dialog").getByLabel("Name", { exact: true }).fill(shown);
      await btn(page.getByRole("dialog"), "Save subscription").click();
    } else if (kind === "price") {
      await btn(screenOf(page), "Edit Notion").click();
      await page.getByRole("dialog").getByLabel("Price", { exact: true }).fill("25");
      await btn(page.getByRole("dialog"), "Save subscription").click();
    } else {
      await btn(entryOf(page, "Notion"), "Choose tag for Notion").click();
      await btn(page.getByRole("group", { name: "Tag choice for Notion", exact: true }), "Work").click();
    }
    const check = async (): Promise<void> => {
      const e = entryOf(page, shown);
      await expect(e).toContainText("Payment: Visa");
      if (kind === "price") await expect(e).toContainText("25.00");
      if (kind === "tag") await expect(e).toContainText("Tag: Work");
    };
    await check();
    await page.reload();
    await openDesk(page);
    await check();
    expect((await readPayments(request)).map((p) => p.payer)).toEqual([visa]);
    await context.close();
  }
});

test("E2E-04: only cards of the subscription's currency are offered and the server refuses another", async ({ browser, request }) => {
  dbReset();
  const visa = await addCard(request, "Visa", "SGD");
  await addCard(request, "Amex", "USD");
  const notion = await addSubWith(request, "Notion", "USD");
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await btn(screenOf(page), "Edit Notion").click();
  await expect(payField(page)).toBeEnabled();
  expect(await optionsOf(page)).toEqual(["Not set", "Cash", "Amex"]);
  const r = await setPayer(request, notion, visa);
  expect([r.status, r.json]).toEqual([400, { error: "payer-currency" }]);
  expect(await readPayments(request)).toEqual([]);
  await page.reload();
  await openDesk(page);
  await expect(entryOf(page, "Notion")).toContainText("Payment: Not set");
  await context.close();
});

test("E2E-05: changing the currency clears a card payer but keeps Cash", async ({ browser, request }) => {
  dbReset();
  const visa = await addCard(request, "Visa", "SGD");
  const a = await addSub(request, "Notion");
  expect((await setPayer(request, a, visa)).status).toBe(200);
  let s = await newOwnerContext(browser, 1280);
  await openDesk(s.page);
  await btn(screenOf(s.page), "Edit Notion").click();
  await s.page.getByRole("dialog").getByLabel("Currency", { exact: true }).selectOption("USD");
  await expect(payField(s.page).locator("option:checked")).toHaveText("Not set");
  await btn(s.page.getByRole("dialog"), "Save subscription").click();
  await expect(entryOf(s.page, "Notion")).toContainText("Payment: Not set");
  await s.page.reload();
  await openDesk(s.page);
  await expect(entryOf(s.page, "Notion")).toContainText("Payment: Not set");
  expect(await readPayments(request)).toEqual([]);
  await s.context.close();

  dbReset();
  const b = await addSub(request, "Notion");
  expect((await setPayer(request, b, "cash")).status).toBe(200);
  s = await newOwnerContext(browser, 1280);
  await openDesk(s.page);
  await btn(screenOf(s.page), "Edit Notion").click();
  await s.page.getByRole("dialog").getByLabel("Currency", { exact: true }).selectOption("USD");
  await expect(payField(s.page).locator("option:checked")).toHaveText("Cash");
  await btn(s.page.getByRole("dialog"), "Save subscription").click();
  await s.page.reload();
  await openDesk(s.page);
  await expect(entryOf(s.page, "Notion")).toContainText("Payment: Cash");
  const payments = await readPayments(request);
  expect(payments).toHaveLength(1);
  expect(payments[0].payer).toBe("cash");
  await s.context.close();
});

test("E2E-06: deleting a card leaves its subscriptions as Not set", async ({ browser, request }) => {
  dbReset();
  const visa = await addCard(request, "Visa", "SGD");
  const notion = await addSub(request, "Notion");
  const figma = await addSub(request, "Figma");
  const canva = await addSub(request, "Canva");
  for (const id of [notion, figma]) expect((await setPayer(request, id, visa)).status).toBe(200);
  expect((await setPayer(request, canva, "cash")).status).toBe(200);
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await expect(entryOf(page, "Notion")).toContainText("Payment: Visa");
  await btn(cardsArea(page), "Delete card Visa").click();
  await btn(cardsArea(page).getByRole("group", { name: "Confirm card delete", exact: true }), "Confirm delete card").click();
  const check = async (): Promise<void> => {
    await expect(subsList(page).getByRole("listitem")).toHaveCount(3);
    await expect(entryOf(page, "Notion")).toContainText("Payment: Not set");
    await expect(entryOf(page, "Figma")).toContainText("Payment: Not set");
    await expect(entryOf(page, "Canva")).toContainText("Payment: Cash");
  };
  await check();
  await page.reload();
  await openDesk(page);
  await check();
  expect(await readPayments(request)).toEqual([{ subscriptionId: canva, payer: "cash" }]);
  await context.close();
});

test("E2E-08: at 375 px the payment field and line fit and the field is keyboard-complete in both themes", async ({ browser, request }) => {
  dbReset();
  const card = await addCard(request, "V".repeat(60), "SGD");
  const ids: string[] = [];
  for (let i = 1; i <= 12; i++) ids.push(await addSub(request, `Sub ${String(i).padStart(2, "0")}`));
  for (let i = 0; i < 6; i++) expect((await setPayer(request, ids[i], card)).status).toBe(200);
  for (let i = 6; i < 9; i++) expect((await setPayer(request, ids[i], "cash")).status).toBe(200);
  const { context, page } = await newOwnerContext(browser, 375);
  await openPhone(page);
  for (const theme of ["light", "dark"] as const) {
    if (theme === "dark") await toTheme(page, "dark");
    await expect(entryOf(page, "Sub 01")).toContainText("Payment:");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    const lines = subsList(page).getByRole("listitem").getByText(/^Payment:/);
    await expect(lines).toHaveCount(12);
    for (const box of await lines.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON()))) {
      expect(box.x + box.width).toBeLessThanOrEqual(375);
    }
    await btn(screenOf(page), "Add subscription").click();
    await expect(payField(page)).toBeEnabled();
    const fb = await payField(page).boundingBox();
    expect((fb?.x ?? 0) + (fb?.width ?? 999)).toBeLessThanOrEqual(375);
    await page.getByRole("dialog").getByLabel("Name", { exact: true }).focus();
    for (let i = 0; i < 12; i++) {
      if (await payField(page).evaluate((el) => el === document.activeElement)) break;
      await page.keyboard.press("Tab");
    }
    await expect(payField(page)).toBeFocused();
    expect(await payField(page).inputValue()).toBe("");
    await page.keyboard.press("ArrowDown");
    expect(await payField(page).inputValue()).toBe("cash");
    await btn(page.getByRole("dialog"), "Cancel").click();
    await btn(page.getByRole("alertdialog"), "Leave without saving").click();
  }
  await context.close();
});

test("E2E-09: with no card the payment reads Not set and offers Not set and Cash", async ({ browser, request }) => {
  dbReset();
  await addSub(request, "Notion");
  await addSubWith(request, "Figma", "USD");
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await expect(entryOf(page, "Notion")).toContainText("Payment: Not set");
  await expect(entryOf(page, "Figma")).toContainText("Payment: Not set");
  const r = await send(request, await ownerCookie(), "GET", API);
  expect(r.json).toEqual({ payments: [], cards: [] });
  await btn(screenOf(page), "Edit Notion").click();
  await expect(payField(page)).toBeEnabled();
  expect(await optionsOf(page)).toEqual(["Not set", "Cash"]);
  await btn(page.getByRole("dialog"), "Cancel").click();
  await btn(screenOf(page), "Add subscription").click();
  await expect(payField(page)).toBeEnabled();
  expect(await optionsOf(page)).toEqual(["Not set", "Cash"]);
  await context.close();
});

test("E2E-11: when the payments cannot be read the list still works and a retry restores them", async ({ browser, request }) => {
  dbReset();
  await addSub(request, "Notion");
  dbSetFlag("subscriptionPaymentsUnreachable");
  const { context, page } = await newOwnerContext(browser, 1280);
  const puts: string[] = [];
  page.on("request", (req) => {
    if (req.url().includes(API) && req.method() === "PUT") puts.push(req.url());
  });
  await openDesk(page);
  const group = page.getByRole("group", { name: "Payments", exact: true });
  await expect(entryOf(page, "Notion")).toBeVisible();
  await expect(group).toContainText("The payments could not be loaded.");
  await expect(btn(group, "Try again")).toBeVisible();
  await expect(subsList(page).getByText(/Payment:/)).toHaveCount(0);
  await btn(screenOf(page), "Add subscription").click();
  await expect(payField(page)).toBeDisabled();
  await page.getByRole("dialog").getByLabel("Name", { exact: true }).fill("Figma");
  await page.getByRole("dialog").getByLabel("Price", { exact: true }).fill("9");
  await page.getByRole("dialog").getByLabel("Renewal day", { exact: true }).fill("5");
  await btn(page.getByRole("dialog"), "Save subscription").click();
  await expect(screenOf(page).getByText("Subscription added")).toBeVisible();
  expect(puts).toEqual([]);
  dbUnsetFlag("subscriptionPaymentsUnreachable");
  await btn(group, "Try again").click();
  await expect(page.getByText("The payments could not be loaded.")).toHaveCount(0);
  await expect(entryOf(page, "Notion")).toContainText("Payment: Not set");
  await expect(entryOf(page, "Figma")).toContainText("Payment: Not set");
  await context.close();
});

test("E2E-12: a failed payment save after the subscription saved is reported and the earlier payment is kept", async ({ browser, request }) => {
  dbReset();
  await addCard(request, "Visa", "SGD");
  await addSub(request, "Notion");
  const { context, page } = await newOwnerContext(browser, 1280);
  const fail = async (route: Route): Promise<void> => {
    if (route.request().method() === "PUT") await route.fulfill({ status: 503, contentType: "application/json", body: '{"error":"unavailable"}' });
    else await route.continue();
  };
  await page.route(`**${API}**`, fail);
  await openDesk(page);
  await btn(screenOf(page), "Edit Notion").click();
  await page.getByRole("dialog").getByLabel("Name", { exact: true }).fill("Notion Plus");
  await expect(payField(page)).toBeEnabled();
  await payField(page).selectOption({ label: "Visa" });
  await btn(page.getByRole("dialog"), "Save subscription").click();
  await expect(
    page.getByRole("alert").filter({ hasText: "The subscription was saved, but its payment could not be saved. The earlier payment is kept." }),
  ).toBeVisible();
  await expect(entryOf(page, "Notion Plus")).toContainText("Payment: Not set");
  await page.unroute(`**${API}**`, fail);
  await btn(screenOf(page), "Edit Notion Plus").click();
  await expect(payField(page)).toBeEnabled();
  await payField(page).selectOption({ label: "Visa" });
  await btn(page.getByRole("dialog"), "Save subscription").click();
  await expect(entryOf(page, "Notion Plus")).toContainText("Payment: Visa");
  expect(await readPayments(request)).toHaveLength(1);
  await context.close();
});

test("E2E-13: a card added while an older payments read is pending is offered once the old answer arrives", async ({ browser, request }) => {
  dbReset();
  await addSub(request, "Notion");
  const { context, page } = await newOwnerContext(browser, 1280);
  let gets = 0;
  let answered = 0;
  let release: (() => Promise<void>) | null = null;
  await page.route(`**${API}`, async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    gets++;
    if (gets === 1) {
      const real = await route.fetch();
      release = () => route.fulfill({ response: real });
      return;
    }
    return route.continue();
  });
  page.on("response", (res) => {
    if (res.url().includes(API) && res.request().method() === "GET") answered++;
  });
  await page.goto(PANEL);
  await btn(adminMenu(page), "Subscriptions").click();
  await expect(cardsArea(page)).toBeVisible();
  await addCardIn(page, "Visa", "SGD");
  await expect.poll(() => answered).toBeGreaterThanOrEqual(1);
  expect(gets).toBeGreaterThanOrEqual(2);
  expect(release).not.toBeNull();
  await (release as unknown as () => Promise<void>)();
  await expect(entryOf(page, "Notion")).toBeVisible();
  await btn(screenOf(page), "Edit Notion").click();
  await expect(payField(page)).toBeEnabled();
  expect(await optionsOf(page)).toEqual(["Not set", "Cash", "Visa"]);
  await context.close();
});

test("E2E-14: renaming or adding a card shows at once in the rows and the form", async ({ browser, request }) => {
  dbReset();
  const visa = await addCard(request, "Visa", "SGD");
  const notion = await addSub(request, "Notion");
  expect((await setPayer(request, notion, visa)).status).toBe(200);
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await expect(entryOf(page, "Notion")).toContainText("Payment: Visa");
  await btn(cardsArea(page), "Rename card Visa").click();
  const form = page.getByRole("dialog", { name: "Rename card", exact: true }).getByRole("form", { name: "Rename card form", exact: true });
  await form.getByLabel("Card name", { exact: true }).fill("Visa Gold");
  await btn(page.getByRole("dialog", { name: "Rename card", exact: true }), "Save card").click();
  await expect(cardsArea(page)).toContainText("Visa Gold");
  await addCardIn(page, "Amex", "SGD");
  await expect(cardsArea(page)).toContainText("Amex");
  await expect(entryOf(page, "Notion")).toContainText("Payment: Visa Gold");
  await btn(screenOf(page), "Edit Notion").click();
  await expect(payField(page)).toBeEnabled();
  await expect.poll(() => optionsOf(page)).toEqual(["Not set", "Cash", "Visa Gold", "Amex"]);
  await context.close();
});
