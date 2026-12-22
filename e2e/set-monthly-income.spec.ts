import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";
import { toTheme } from "./support/theme";

test.describe.configure({ mode: "serial" });
// The tests of this file share one stand-in database file, so every test starts with dbReset().

const STAND_IN_PREFIX = "stand-in:";
const afterPrefix = (value: string): string => (value.startsWith(STAND_IN_PREFIX) ? value.slice(STAND_IN_PREFIX.length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");

const API = "/api/admin/subscriptions/income/";
const SUBS_API = "/api/admin/subscriptions/";
const PANEL = "/bright-warm-greenhouse/";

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

// Leave no switch behind.
test.afterEach(() => {
  if (DB_FILE !== "" && fs.existsSync(DB_FILE)) {
    dbUnsetFlag("unreachable");
    dbUnsetFlag("subscriptionIncomeUnreachable");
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

const codeOf = (reply: Reply): unknown => (reply.json as { error?: unknown } | null)?.error;
const SAVED = [{ amountCents: 420000, currency: "SGD" }];

test("E2E-05: the income is replaced by good values and every bad value is refused with one code", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const put = (data?: unknown, raw?: string): Promise<Reply> => send(request, owner, "PUT", API, data, raw);
  const get = (): Promise<Reply> => send(request, owner, "GET", API);

  const good: Array<{ amount: number; currency: string }> = [
    { amount: 4200, currency: "SGD" },
    { amount: 0, currency: "USD" },
    { amount: 1000000000, currency: "EUR" },
    { amount: 1234.56, currency: "JPY" },
    { amount: 123456789.12, currency: "SGD" },
    { amount: 999999999.99, currency: "USD" },
    { amount: 4200, currency: "SGD" },
  ];
  for (const body of good) {
    const r = await put(body);
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ income: body });
    expect(r.headers["cache-control"] ?? "").toContain("no-store");
  }

  const bad: Array<[unknown, string | undefined, string]> = [
    [{ amount: -5, currency: "SGD" }, undefined, "amount-negative"],
    [{ amount: "abc", currency: "SGD" }, undefined, "amount-not-number"],
    [{ amount: true, currency: "SGD" }, undefined, "amount-not-number"],
    [{ amount: null, currency: "SGD" }, undefined, "amount-required"],
    [{ amount: 12.345, currency: "SGD" }, undefined, "amount-decimals"],
    [{ amount: 1000000000.01, currency: "SGD" }, undefined, "amount-too-large"],
    [{ amount: 4200, currency: "CHF" }, undefined, "currency-invalid"],
    [{ amount: 4200, currency: "sgd" }, undefined, "currency-invalid"],
    [{ amount: -5, currency: "CHF" }, undefined, "amount-negative"],
    [{ amount: 4200 }, undefined, "invalid"],
    [{ amount: 4200, currency: "SGD", extra: 1 }, undefined, "invalid"],
    [[], undefined, "invalid"],
    [undefined, "not json", "invalid"],
  ];
  for (const [data, raw, code] of bad) {
    const r = await put(data, raw);
    expect([r.status, codeOf(r)]).toEqual([400, code]);
    const g = await get();
    expect(g.json).toEqual({ income: { amount: 4200, currency: "SGD" } });
  }

  for (const method of ["DELETE", "POST", "PATCH"]) {
    const r = await send(request, owner, method, API, method === "DELETE" ? undefined : { amount: 1, currency: "USD" });
    expect(r.status).toBe(405);
    const g = await get();
    expect(g.json).toEqual({ income: { amount: 4200, currency: "SGD" } });
  }
  expect(readDbFile()["subscription_income"]).toEqual(SAVED);
});

test("E2E-06: a request from anyone but the owner is refused and nothing changes", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const seeded = await send(request, owner, "PUT", API, { amount: 4200, currency: "SGD" });
  expect(seeded.status).toBe(200);
  dbSetFlag("unreachable");
  dbSetFlag("subscriptionIncomeUnreachable");
  const cases: Array<[string | null, number, string]> = [
    [null, 401, "not-signed-in"],
    [await otherCookie(), 403, "not-allowed"],
  ];
  for (const [cookie, status, code] of cases) {
    const replies = [
      await send(request, cookie, "GET", API),
      await send(request, cookie, "PUT", API, { amount: 1, currency: "USD" }),
      await send(request, cookie, "PUT", API, undefined, "not json"),
    ];
    for (const r of replies) expect([r.status, r.json]).toEqual([status, { error: code }]);
  }
  dbUnsetFlag("unreachable");
  dbUnsetFlag("subscriptionIncomeUnreachable");
  expect(readDbFile()["subscription_income"]).toEqual(SAVED);
});

test("E2E-07: the income is on no public page, no other answer, no saved version and no outside-service file", async ({
  request,
  browser,
}) => {
  dbReset();
  const owner = await ownerCookie();
  const seeded = await send(request, owner, "PUT", API, { amount: 4321.98, currency: "EUR" });
  expect(seeded.status).toBe(200);
  const forbidden = (text: string): void => {
    expect(text).not.toContain("4321.98");
    expect(text).not.toContain("4,321.98");
    expect(text).not.toContain("Monthly income");
  };
  for (const url of ["/", "/blog/", "/rss.xml", "/sitemap.xml"]) {
    const r = await send(request, null, "GET", url);
    forbidden(r.text);
  }
  const status = await send(request, owner, "GET", "/api/admin/publish/status/");
  forbidden(status.text);
  const subs = await send(request, owner, "GET", SUBS_API);
  forbidden(subs.text);
  expect(subs.text).not.toMatch(/income/i);

  const base = String(test.info().project.use.baseURL ?? "http://localhost:3100");
  const context = await browser.newContext({ baseURL: base });
  await context.addCookies([{ name: SESSION_COOKIE, value: await tokenOf(OWNER()), url: base }]);
  const page = await context.newPage();
  await page.goto(PANEL);
  await page.waitForLoadState("networkidle");
  forbidden(await page.locator("body").innerText());
  await context.close();

  for (const key of Object.keys(readDbFile())) expect(key).not.toMatch(/version|history/);
  expect(readDbFile()["subscription_income"]).toEqual([{ amountCents: 432198, currency: "EUR" }]);
  // answer.ts names the income in the assistant's fixed instruction text (assistant-records-income-and-spending),
  // so it is held to the rule that matters: no outside-service file reads the income store or holds a figure.
  for (const file of ["src/lib/server/answer.ts", "src/lib/server/embedding.ts", "src/app/api/admin/assistant/route.ts"]) {
    const source = fs.readFileSync(path.join(process.cwd(), file), "utf8");
    expect(source).not.toMatch(/subscriptionIncome(Store|Sql)/);
    expect(source).not.toContain("4321.98");
    if (file !== "src/lib/server/answer.ts") expect(source).not.toMatch(/income/i);
  }
});

test("E2E-11: the migration and the schema statements agree and insert nothing", async () => {
  const squash = (text: string): string => text.replace(/\s+/g, " ").trim();
  const migration = fs.readFileSync(path.join(process.cwd(), "supabase/migrations/20261213030000_subscription_income.sql"), "utf8");
  const sqlSource = fs.readFileSync(path.join(process.cwd(), "src/lib/server/subscriptionIncomeSql.ts"), "utf8");
  for (const piece of [
    "create table if not exists subscription_income",
    "check (id = 1)",
    "amount_cents >= 0",
    "amount_cents <= 100000000000",
    "currency in ('SGD', 'USD', 'EUR', 'GBP', 'MYR', 'AUD', 'JPY')",
    "alter table subscription_income enable row level security",
  ]) {
    expect(migration).toContain(piece);
  }
  const code = migration
    .split("\n")
    .filter((line) => !line.trim().startsWith("--"))
    .join("\n");
  for (const word of [/insert/i, /delete from/i, /drop /i, /truncate/i]) expect(code).not.toMatch(word);

  const block = /SUBSCRIPTION_INCOME_SCHEMA_STATEMENTS[^=]*=\s*\[([\s\S]*?)\]\s*;/.exec(sqlSource);
  expect(block).not.toBeNull();
  const statements = [...(block?.[1] ?? "").matchAll(/(["'`])((?:\\.|(?!\1)[\s\S])*)\1/g)].map((m) => squash(m[2]));
  expect(statements.length).toBeGreaterThanOrEqual(2);
  const squashed = squash(migration);
  for (const statement of statements) expect(squashed).toContain(statement);
});

// ---- Browser rows (Step 2) ----
const baseUrlOf = (): string => String(test.info().project.use.baseURL ?? "http://localhost:3100");
async function newOwnerContext(browser: Browser, width: number, height = 800): Promise<{ context: BrowserContext; page: Page }> {
  const base = baseUrlOf();
  const context = await browser.newContext({ baseURL: base, viewport: { width, height } });
  await context.addCookies([{ name: SESSION_COOKIE, value: await tokenOf(OWNER()), url: base }]);
  return { context, page: await context.newPage() };
}
const btn = (scope: Locator | Page, name: string): Locator => scope.getByRole("button", { name, exact: true });
const adminMenu = (page: Page): Locator => page.getByRole("navigation", { name: "Admin sections" });
const mainBar = (page: Page): Locator => page.getByRole("navigation", { name: "Main sections" });
const sheetOf = (page: Page): Locator => page.getByRole("dialog", { name: "All sections" });
const tagsArea = (page: Page): Locator => page.getByRole("group", { name: "Subscription tags", exact: true });
const box = (page: Page): Locator => page.getByRole("group", { name: "Monthly income", exact: true });
const windowOf = (page: Page): Locator => page.getByRole("dialog", { name: "Monthly income", exact: true });
const amountField = (page: Page): Locator => windowOf(page).getByLabel("Income amount", { exact: true });
const currencyField = (page: Page): Locator => windowOf(page).getByLabel("Income currency", { exact: true });
const saveButton = (page: Page): Locator => windowOf(page).getByRole("button", { name: "Save income", exact: true });
async function openIncome(page: Page): Promise<void> {
  if (await windowOf(page).isVisible()) return;
  await page.getByRole("group", { name: "Subscriptions toolbar", exact: true }).getByRole("button", { name: /^(Set|Change) income$/ }).click();
  await expect(windowOf(page)).toBeVisible();
}

async function openDesk(page: Page): Promise<void> {
  await page.goto(PANEL);
  await btn(adminMenu(page), "Subscriptions").click();
  await expect(tagsArea(page)).toBeVisible();
}
async function openPhone(page: Page): Promise<void> {
  await page.goto(PANEL);
  await btn(mainBar(page), "Menu").click();
  await btn(sheetOf(page), "Subscriptions").click();
  await expect(sheetOf(page)).toBeHidden();
  await expect(tagsArea(page)).toBeVisible();
}
async function fillAndSave(page: Page, amount: string, currency?: string): Promise<void> {
  await openIncome(page);
  await amountField(page).fill(amount);
  if (currency !== undefined) await currencyField(page).selectOption(currency);
  await saveButton(page).click();
}
async function putIncome(request: APIRequestContext, amount: number, currency: string): Promise<void> {
  expect((await send(request, await ownerCookie(), "PUT", API, { amount, currency })).status).toBe(200);
}
const getIncome = async (request: APIRequestContext): Promise<unknown> => (await send(request, await ownerCookie(), "GET", API)).json;

test("E2E-01: a saved income shows at once and after a reload", async ({ browser }) => {
  const rows: Array<[string, string, string, string]> = [
    ["4200", "SGD", "SGD 4,200.00", "4200.00"],
    ["1234.56", "JPY", "JPY 1,234.56", "1234.56"],
    ["0", "USD", "USD 0.00", "0.00"],
    ["1000000000", "EUR", "EUR 1,000,000,000.00", "1000000000.00"],
  ];
  for (const [amount, currency, shown, field] of rows) {
    dbReset();
    const { context, page } = await newOwnerContext(browser, 1280);
    await openDesk(page);
    await fillAndSave(page, amount, currency);
    await expect(box(page)).toContainText(shown);
    await expect(box(page)).toContainText("Income saved");
    await page.reload();
    await openDesk(page);
    await expect(box(page)).toContainText(shown);
    await openIncome(page);
    await expect(amountField(page)).toHaveValue(field);
    await expect(currencyField(page)).toHaveValue(currency);
    await expect(box(page)).not.toContainText("Monthly income is not set");
    await context.close();
  }
});

test("E2E-02: saving again replaces the income", async ({ browser, request }) => {
  dbReset();
  await putIncome(request, 4200, "SGD");
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await fillAndSave(page, "3000", "USD");
  await expect(box(page)).toContainText("USD 3,000.00");
  await expect(box(page)).not.toContainText("SGD 4,200.00");
  await expect(box(page)).not.toContainText("4,200");
  await page.reload();
  await openDesk(page);
  await expect(box(page)).toContainText("USD 3,000.00");
  await expect(box(page)).not.toContainText("SGD 4,200.00");
  await expect(box(page)).not.toContainText("4,200");
  expect(await getIncome(request)).toEqual({ income: { amount: 3000, currency: "USD" } });
  expect((readDbFile()["subscription_income"] as unknown[]).length).toBe(1);
  await context.close();
});

test("E2E-03: with no income the block says so and offers the form", async ({ browser, request }) => {
  dbReset();
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await expect(box(page)).toContainText("Monthly income is not set");
  await openIncome(page);
  await expect(amountField(page)).toHaveValue("");
  await expect(currencyField(page)).toHaveValue("SGD");
  await expect(saveButton(page)).toBeVisible();
  await expect(saveButton(page)).toBeEnabled();
  expect(await getIncome(request)).toEqual({ income: null });
  await context.close();
});

test("E2E-04: a refused value shows its message, sends nothing and keeps the income", async ({ browser, request }) => {
  dbReset();
  await putIncome(request, 4200, "SGD");
  const { context, page } = await newOwnerContext(browser, 1280);
  const puts: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "PUT") puts.push(r.url());
  });
  await openDesk(page);
  await expect(box(page)).toContainText("SGD 4,200.00");
  const cases: Array<[string, string]> = [
    ["-5", "The income cannot be negative."],
    ["abc", "The income must be a number, for example 4200."],
    ["", "Enter the monthly income, for example 4200."],
    ["12.345", "The income can have at most two decimals."],
    ["1000000000.01", "The income can be at most 1,000,000,000."],
  ];
  for (const [amount, message] of cases) {
    await fillAndSave(page, amount);
    await expect(windowOf(page).getByRole("alert")).toHaveText(message);
    await expect(amountField(page)).toHaveValue(amount);
    await expect(currencyField(page)).toHaveValue("SGD");
    await expect(box(page)).toContainText("SGD 4,200.00");
  }
  expect(puts.length).toBe(0);
  await page.reload();
  await openDesk(page);
  await expect(box(page)).toContainText("SGD 4,200.00");
  await context.close();
});

test("E2E-08: a failed save says so, keeps what was typed and stores nothing", async ({ browser, request }) => {
  dbReset();
  await putIncome(request, 3000, "USD");
  let { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await expect(box(page)).toContainText("USD 3,000.00");
  dbSetFlag("subscriptionIncomeUnreachable");
  await fillAndSave(page, "5000", "SGD");
  await expect(windowOf(page).getByRole("alert")).toHaveText("The income could not be saved.");
  await expect(amountField(page)).toHaveValue("5000");
  await expect(currencyField(page)).toHaveValue("SGD");
  dbUnsetFlag("subscriptionIncomeUnreachable");
  await page.reload();
  await openDesk(page);
  await expect(box(page)).toContainText("USD 3,000.00");
  await context.close();

  dbReset();
  ({ context, page } = await newOwnerContext(browser, 1280));
  await openDesk(page);
  await expect(box(page)).toContainText("Monthly income is not set");
  dbSetFlag("subscriptionIncomeUnreachable");
  await fillAndSave(page, "5000", "SGD");
  await expect(windowOf(page).getByRole("alert")).toHaveText("The income could not be saved.");
  await expect(amountField(page)).toHaveValue("5000");
  await expect(currencyField(page)).toHaveValue("SGD");
  dbUnsetFlag("subscriptionIncomeUnreachable");
  await page.reload();
  await openDesk(page);
  await expect(box(page)).toContainText("Monthly income is not set");
  await context.close();
});

test("E2E-09: on a phone the income block stays inside the screen in both themes", async ({ browser, request }) => {
  dbReset();
  await putIncome(request, 1000000000, "EUR");
  const { context, page } = await newOwnerContext(browser, 375, 800);
  await openPhone(page);
  const measure = async (): Promise<void> => {
    const flags = await page.evaluate(() => {
      const sec = document.querySelector('section[aria-label="Subscriptions section"]');
      return [document.documentElement.scrollWidth <= document.documentElement.clientWidth, sec ? sec.scrollWidth <= sec.clientWidth : false];
    });
    expect(flags).toEqual([true, true]);
    await expect(box(page)).toContainText("EUR 1,000,000,000.00");
    await openIncome(page);
    for (const part of [box(page), amountField(page), currencyField(page), saveButton(page)]) {
      await part.scrollIntoViewIfNeeded();
      const b = await part.boundingBox();
      expect(b).not.toBeNull();
      expect(b!.x).toBeGreaterThanOrEqual(0);
      expect(b!.x + b!.width).toBeLessThanOrEqual(375);
    }
  };
  for (const theme of ["light", "dark"] as const) {
    await toTheme(page, theme);
    await measure();
    await fillAndSave(page, "abc");
    await measure();
    await expect(windowOf(page).getByRole("alert")).toHaveText("The income must be a number, for example 4200.");
    await expect(windowOf(page).getByRole("alert")).toBeVisible();
    await page.reload();
    await openPhone(page);
  }
  await context.close();
});

test("E2E-10: when the income cannot be read the block says so and the list still shows", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const spotify = { name: "Spotify", price: 10, currency: "SGD", period: "monthly", day: 5, month: null };
  expect((await send(request, owner, "POST", SUBS_API, spotify)).status).toBe(200);
  dbSetFlag("subscriptionIncomeUnreachable");
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await expect(box(page).getByRole("alert")).toHaveText("The income could not be loaded.");
  await expect(box(page)).not.toContainText("Monthly income is not set");
  await expect(amountField(page)).toHaveCount(0);
  await expect(saveButton(page)).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 3, name: "Spotify" })).toBeVisible();
  await context.close();
});

test("E2E-12: a save wins over an income set elsewhere meanwhile", async ({ browser, request }) => {
  dbReset();
  await putIncome(request, 3000, "USD");
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await expect(box(page)).toContainText("USD 3,000.00");
  await putIncome(request, 4200, "SGD");
  await fillAndSave(page, "5000", "SGD");
  await expect(box(page)).toContainText("SGD 5,000.00");
  await expect(box(page)).not.toContainText("USD 3,000.00");
  await page.reload();
  await openDesk(page);
  await expect(box(page)).toContainText("SGD 5,000.00");
  expect(await getIncome(request)).toEqual({ income: { amount: 5000, currency: "SGD" } });
  expect((readDbFile()["subscription_income"] as unknown[]).length).toBe(1);
  await context.close();
});

test("E2E-13: a refusal by the route shows its message and any other failure the general one", async ({ browser, request }) => {
  dbReset();
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await expect(box(page)).toContainText("Monthly income is not set");
  const answer = { status: 400, body: { error: "amount-too-large" } as unknown };
  const isApi = (url: URL): boolean => url.pathname === API;
  await page.route(isApi, async (route) => {
    if (route.request().method() !== "PUT") return route.continue();
    return route.fulfill({ status: answer.status, contentType: "application/json", body: JSON.stringify(answer.body) });
  });
  await fillAndSave(page, "4200");
  await expect(windowOf(page).getByRole("alert")).toHaveText("The income can be at most 1,000,000,000.");
  await expect(amountField(page)).toHaveValue("4200");
  answer.body = { error: "invalid" };
  await saveButton(page).click();
  await expect(windowOf(page).getByRole("alert")).toHaveText("The income could not be saved.");
  await expect(amountField(page)).toHaveValue("4200");
  answer.status = 503;
  answer.body = { error: "unavailable" };
  await saveButton(page).click();
  await expect(windowOf(page).getByRole("alert")).toHaveText("The income could not be saved.");
  await expect(amountField(page)).toHaveValue("4200");
  await page.unroute(isApi);
  expect(await getIncome(request)).toEqual({ income: null });
  await expect(box(page)).toContainText("Monthly income is not set");
  await context.close();
});
