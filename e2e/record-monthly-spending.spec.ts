import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";
import { toTheme } from "./support/theme";

test.describe.configure({ mode: "serial" });

const STAND_IN_PREFIX = "stand-in:";
const POSTGRES = process.env.POSTGRES_URL ?? "";
const DB_FILE = POSTGRES.startsWith(STAND_IN_PREFIX) ? POSTGRES.slice(STAND_IN_PREFIX.length) : "";
const API = "/api/admin/subscriptions/spending/";
const CARDS = "/api/admin/subscriptions/cards/";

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
type Stored = { source: string; month: string; cents: number };
const dbAmounts = (): Stored[] => (readDbFile().spending_amounts ?? []) as Stored[];

test.afterEach(() => {
  if (DB_FILE !== "" && fs.existsSync(DB_FILE)) {
    dbUnsetFlag("unreachable");
    dbUnsetFlag("spendingUnreachable");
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
const code = (r: Reply): unknown => (r.json as { error?: unknown } | null)?.error;
type Amt = { source: string; month: string; amount: number };
const amountsOf = (r: Reply): Amt[] => (r.json as { amounts: Amt[] }).amounts;
const sorted = (list: Amt[]): Amt[] => [...list].sort((a, b) => a.month.localeCompare(b.month) || a.source.localeCompare(b.source));

async function seedCard(request: APIRequestContext, owner: string, name: string, currency = "SGD"): Promise<string> {
  const r = await send(request, owner, "POST", CARDS, { name, currency });
  expect(r.status).toBe(200);
  return (r.json as { card: { id: string } }).card.id;
}

// Loaded by a computed path so the file type-checks before the modules exist.
type Loose = { [key: string]: Loose } & ((...args: unknown[]) => Loose);
const load = (name: string): Promise<Loose> => import(`../src/lib/admin/${name}`);

test("E2E-01: the money rule parses typed text and checks amounts", async () => {
  const money = await load("moneyAmount");
  expect(money.MONEY_LIMIT).toBe(1000000000);

  const texts = ["", "   ", "1,250.40", " 980 ", "-5", "abc", "12.345", "1,000,000,000.01", ".5", "5.", "1e3", "1,2,5"];
  expect(texts.map((t) => money.parseMoneyText(t))).toEqual([null, null, 1250.4, 980, -5, "bad", 12.345, 1000000000.01, "bad", "bad", "bad", 125]);

  const inputs: unknown[] = [null, undefined, "abc", NaN, -0.01, 0, 0.01, 1250.4, 1000000000, 1000000000.01, 12.345, 1.005, 19.99];
  const results = inputs.map((v) => money.checkMoneyAmount(v));
  const shape = results.map((r) => (r.ok ? r.cents : r.problem));
  expect(shape).toEqual([
    "amount-required",
    "amount-required",
    "amount-not-number",
    "amount-not-number",
    "amount-negative",
    0,
    1,
    125040,
    100000000000,
    "amount-too-large",
    "amount-decimals",
    "amount-decimals",
    1999,
  ]);
});

test("E2E-02: the income rule keeps its order and texts after delegating", async () => {
  const income = await load("subscriptionIncome");
  const inputs = [
    { amount: null, currency: "SGD" },
    { amount: "x", currency: "SGD" },
    { amount: -1, currency: "SGD" },
    { amount: 1000000000.01, currency: "SGD" },
    { amount: 12.345, currency: "SGD" },
    { amount: 5, currency: "CHF" },
    { amount: -1, currency: "CHF" },
    { amount: 4200, currency: "USD" },
  ];
  const results = inputs.map((i) => income.checkIncome(i as never));
  const shape = results.map((r) => (r.ok ? { amount: r.income.amount, currency: r.income.currency } : r.problem));
  expect(shape).toEqual([
    "amount-required",
    "amount-not-number",
    "amount-negative",
    "amount-too-large",
    "amount-decimals",
    "currency-invalid",
    "amount-negative",
    { amount: 4200, currency: "USD" },
  ]);
  expect(income.incomeProblemMessage("amount-too-large")).toBe("The income can be at most 1,000,000,000.");
  expect(income.INCOME_LIMIT).toBe(1000000000);
  // The delegation: the income module must use the shared money rule.
  const money = await load("moneyAmount");
  expect(money.MONEY_LIMIT).toBe(income.INCOME_LIMIT);
});

test("E2E-03: the spending entry rules", async () => {
  const spending = await load("spending");
  const months = ["2000-01", "2100-12", "1999-12", "2101-01", "2026-13", "2026-6", ""];
  expect(months.map((m) => spending.isSpendingMonth(m))).toEqual([true, true, false, false, false, false, false]);

  expect(spending.currentSpendingMonth("2026-06-15")).toBe("2026-06");
  expect(spending.currentSpendingMonth("1999-03-01")).toBe("2000-01");
  expect(spending.currentSpendingMonth("2150-01-01")).toBe("2100-12");
  const { singaporeDay } = await load("singaporeDay");
  const before = singaporeDay(new Date()).slice(0, 7);
  const got = spending.currentSpendingMonth(null);
  const after = singaporeDay(new Date()).slice(0, 7);
  expect([before, after]).toContain(got);

  expect(spending.cashCurrency(null)).toBe("SGD");
  expect(spending.cashCurrency(undefined)).toBe("SGD");
  expect(spending.cashCurrency({ currency: "USD" })).toBe("USD");

  const problem = (r: Loose) => (r.ok ? "ok" : r.problem);
  const a = spending.checkSpendingEntry({ source: "cash", month: "2026-06", amount: 12.345 });
  const b = spending.checkSpendingEntry({ source: "cash", month: "2026-13", amount: "x" });
  const c = spending.checkSpendingEntry({ source: "cash", month: "2026-06", amount: 5 });
  expect(problem(a)).toBe("amount-decimals");
  expect(problem(b)).toBe("month-invalid");
  expect(c.ok).toBe(true);
  if (c.ok) expect(c.entry.cents).toBe(500);

  expect(spending.spendingMonthReason("1999-12")).toBe("Choose a month from January 2000 to December 2100.");
  expect(spending.spendingMonthReason("2026-06")).toBeNull();
  expect(spending.spendingProblemMessage("amount-negative")).toBe(
    "The amount is not valid. Use a number from 0 to 1,000,000,000 with at most two decimals.",
  );
});

test("E2E-04: the owner check answers before any body or database call", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  await seedCard(request, owner, "Visa Everyday");
  const other = await otherCookie();
  const calls: Array<[string, string, unknown?, string?]> = [
    ["GET", API + "?year=2026"],
    ["PUT", API, { source: "cash", month: "2026-06", amount: 5 }],
    ["PUT", API, undefined, "not json"],
    ["PUT", API, {}],
  ];
  for (const flagged of [true, false]) {
    if (flagged) dbSetFlag("spendingUnreachable");
    else dbUnsetFlag("spendingUnreachable");
    for (const [method, url, data, raw] of calls) {
      const none = await send(request, null, method, url, data, raw);
      expect([none.status, none.json]).toEqual([401, { error: "not-signed-in" }]);
      const bad = await send(request, other, method, url, data, raw);
      expect([bad.status, bad.json]).toEqual([403, { error: "not-allowed" }]);
    }
  }
  expect(dbAmounts()).toEqual([]);
});

test("E2E-05: one total per source and month is saved, replaced and listed by year", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const V = await seedCard(request, owner, "Visa Everyday");
  const put = (data: unknown): Promise<Reply> => send(request, owner, "PUT", API, data);
  const get = (year: string): Promise<Reply> => send(request, owner, "GET", API + "?year=" + year);
  const replies: Reply[] = [];

  let r = await put({ source: V, month: "2026-06", amount: 1250.4 });
  replies.push(r);
  expect([r.status, r.json]).toEqual([200, { amount: { source: V, month: "2026-06", amount: 1250.4 } }]);
  expect(dbAmounts()).toEqual([{ source: V, month: "2026-06", cents: 125040 }]);
  r = await get("2026");
  replies.push(r);
  expect([r.status, amountsOf(r)]).toEqual([200, [{ source: V, month: "2026-06", amount: 1250.4 }]]);
  r = await get("2025");
  replies.push(r);
  expect([r.status, r.json]).toEqual([200, { amounts: [] }]);

  replies.push(await put({ source: V, month: "2026-06", amount: 980 }));
  expect(dbAmounts()).toEqual([{ source: V, month: "2026-06", cents: 98000 }]);
  r = await get("2026");
  replies.push(r);
  expect(amountsOf(r).map((a) => a.amount)).toEqual([980]);

  r = await put({ source: "cash", month: "2026-06", amount: 0 });
  replies.push(r);
  expect([r.status, (r.json as { amount: Amt }).amount.amount]).toEqual([200, 0]);
  expect(dbAmounts().find((a) => a.source === "cash" && a.month === "2026-06")?.cents).toBe(0);
  r = await put({ source: "cash", month: "2026-07", amount: 1000000000 });
  replies.push(r);
  expect(r.status).toBe(200);
  expect(dbAmounts().find((a) => a.month === "2026-07")?.cents).toBe(100000000000);
  replies.push(await put({ source: "cash", month: "2000-01", amount: 0.01 }));
  replies.push(await put({ source: "cash", month: "2100-12", amount: 1 }));
  expect(dbAmounts().find((a) => a.month === "2000-01")?.cents).toBe(1);
  expect(dbAmounts().find((a) => a.month === "2100-12")?.cents).toBe(100);
  replies.push(await put({ source: "cash", month: "2026-08", amount: 1 }));
  replies.push(await put({ source: "cash", month: "2026-08", amount: 2 }));
  expect(dbAmounts().filter((a) => a.source === "cash" && a.month === "2026-08")).toEqual([
    { source: "cash", month: "2026-08", cents: 200 },
  ]);

  r = await get("2026");
  replies.push(r);
  expect(sorted(amountsOf(r))).toEqual(
    sorted([
      { source: V, month: "2026-06", amount: 980 },
      { source: "cash", month: "2026-06", amount: 0 },
      { source: "cash", month: "2026-07", amount: 1000000000 },
      { source: "cash", month: "2026-08", amount: 2 },
    ]),
  );
  r = await get("2000");
  replies.push(r);
  expect(amountsOf(r)).toEqual([{ source: "cash", month: "2000-01", amount: 0.01 }]);
  r = await get("2100");
  replies.push(r);
  expect(amountsOf(r)).toEqual([{ source: "cash", month: "2100-12", amount: 1 }]);
  for (const reply of replies) expect(reply.headers["cache-control"] ?? "").toContain("no-store");
});

test("E2E-06: an amount that breaks a rule is refused with one code and nothing changes", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const V = await seedCard(request, owner, "Visa Everyday");
  const put = (data: unknown): Promise<Reply> => send(request, owner, "PUT", API, data);
  expect((await put({ source: V, month: "2026-06", amount: 100 })).status).toBe(200);
  const values: unknown[] = [-5, -0.01, "abc", "", true, 12.345, 0.001, 1000000000.01, null];
  const expected = [
    "amount-negative",
    "amount-negative",
    "amount-not-number",
    "amount-not-number",
    "amount-not-number",
    "amount-decimals",
    "amount-decimals",
    "amount-too-large",
    "amount-required",
  ];
  const got: Array<[number, unknown]> = [];
  for (const amount of values) {
    const r = await put({ source: V, month: "2026-06", amount });
    got.push([r.status, code(r)]);
  }
  expect(got).toEqual(expected.map((e) => [400, e]));
  const missing = await put({ source: V, month: "2026-06" });
  expect([missing.status, code(missing)]).toEqual([400, "invalid"]);
  expect(dbAmounts()).toEqual([{ source: V, month: "2026-06", cents: 10000 }]);
});

test("E2E-07: a body or query of the wrong shape, month or card is refused", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  await seedCard(request, owner, "Visa Everyday");
  const put = (data?: unknown, raw?: string): Promise<Reply> => send(request, owner, "PUT", API, data, raw);
  const m = "2026-06";
  const cases: Array<[unknown, string | undefined, string]> = [
    [{ source: "CASH", month: m, amount: 1 }, undefined, "invalid"],
    [{ source: "", month: m, amount: 1 }, undefined, "invalid"],
    [{ source: 5, month: m, amount: 1 }, undefined, "invalid"],
    [{ source: "not-an-id", month: m, amount: 1 }, undefined, "invalid"],
    [{ source: "cash", month: "2026-13", amount: 1 }, undefined, "month-invalid"],
    [{ source: "cash", month: "2026-6", amount: 1 }, undefined, "month-invalid"],
    [{ source: "cash", month: "1999-12", amount: 1 }, undefined, "month-invalid"],
    [{ source: "cash", month: "2101-01", amount: 1 }, undefined, "month-invalid"],
    [{ source: "cash", month: 7, amount: 1 }, undefined, "invalid"],
    [{ source: "cash", month: m, amount: 1, extra: 1 }, undefined, "invalid"],
    [{ source: "cash", amount: 1 }, undefined, "invalid"],
    [undefined, "not json", "invalid"],
    [[], undefined, "invalid"],
  ];
  for (const [body, raw, expected] of cases) {
    const r = await put(body, raw);
    expect([r.status, code(r)], JSON.stringify(body ?? raw)).toEqual([400, expected]);
  }
  const gone = await put({ source: "00000000-0000-4000-8000-000000000000", month: m, amount: 1 });
  expect([gone.status, code(gone)]).toEqual([404, "card-not-found"]);
  for (const query of ["", "?year=", "?year=abc", "?year=1999", "?year=2101", "?year=20260", "?year=2026.5"]) {
    const r = await send(request, owner, "GET", API + query);
    expect([r.status, code(r)], query).toEqual([400, "invalid"]);
  }
  expect(dbAmounts()).toEqual([]);
});

test("E2E-08: deleting a card removes its amounts and no other", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const V = await seedCard(request, owner, "Visa Everyday");
  const A = await seedCard(request, owner, "Amex Travel");
  const put = (data: unknown): Promise<Reply> => send(request, owner, "PUT", API, data);
  const get = (): Promise<Reply> => send(request, owner, "GET", API + "?year=2026");
  for (const body of [
    { source: V, month: "2026-06", amount: 1250.4 },
    { source: V, month: "2026-07", amount: 20 },
    { source: A, month: "2026-06", amount: 300 },
    { source: "cash", month: "2026-06", amount: 75 },
  ]) {
    expect((await put(body)).status).toBe(200);
  }
  let r = await send(request, owner, "PUT", CARDS + "?id=" + V, { name: "Visa Daily" });
  expect(r.status).toBe(200);
  r = await get();
  expect(amountsOf(r)).toHaveLength(4);
  expect(amountsOf(r).filter((a) => a.source === V).map((a) => a.amount).sort((x, y) => x - y)).toEqual([20, 1250.4]);

  r = await send(request, owner, "DELETE", CARDS + "?id=" + V);
  expect(r.status).toBe(200);
  r = await get();
  expect(r.status).toBe(200);
  expect(sorted(amountsOf(r))).toEqual(
    sorted([
      { source: A, month: "2026-06", amount: 300 },
      { source: "cash", month: "2026-06", amount: 75 },
    ]),
  );
  expect(dbAmounts().some((a) => a.source === V)).toBe(false);

  r = await send(request, owner, "DELETE", CARDS + "?id=cash");
  expect([r.status, code(r)]).toEqual([400, "invalid"]);
  expect(dbAmounts().some((a) => a.source === "cash" && a.cents === 7500)).toBe(true);

  const orphan = "11111111-1111-4111-8111-111111111111";
  const content = readDbFile();
  content.spending_amounts = [...dbAmounts(), { source: orphan, month: "2026-06", cents: 1 }];
  writeDbFile(content);
  r = await get();
  expect(amountsOf(r).some((a) => a.source === orphan)).toBe(false);
  expect(amountsOf(r)).toHaveLength(2);
});

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

test("E2E-09: the amounts table is private and the new server files touch nothing else", () => {
  const root = process.cwd();
  const read = (p: string): string => fs.readFileSync(path.join(root, p), "utf8");
  const migrationPath = "supabase/migrations/20261215020000_spending_amounts.sql";
  const sqlPath = "src/lib/server/spendingSql.ts";
  const storePath = "src/lib/server/spendingStore.ts";
  const routePath = "src/app/api/admin/subscriptions/spending/route.ts";
  const clientPath = "src/lib/admin/spendingClient.ts";
  const migration = read(migrationPath);
  const sql = read(sqlPath);
  const store = read(storePath);
  const route = read(routePath);

  for (const text of [
    "create table if not exists spending_amounts",
    "alter table spending_amounts enable row level security",
    "on delete cascade",
    "nulls not distinct",
  ]) expect(migration).toContain(text);
  const body = migration
    .split("\n")
    .filter((line) => !line.trim().startsWith("--"))
    .join("\n")
    .toLowerCase();
  for (const word of ["insert", "delete from", "drop ", "truncate"]) expect(body).not.toContain(word);

  const squash = (s: string): string => s.replace(/\s+/g, " ").trim();
  const block = /SPENDING_SCHEMA_STATEMENTS[^=]*=\s*\[([\s\S]*?)\];/.exec(sql);
  expect(block, "SPENDING_SCHEMA_STATEMENTS is a plain array").not.toBeNull();
  const statements = [...(block as RegExpExecArray)[1].matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => squash(m[1]));
  expect(statements).toHaveLength(8);
  const flatMigration = squash(migration);
  for (const statement of statements.slice(3, 5)) expect(flatMigration).toContain(statement);

  for (const [file, text] of [[sqlPath, sql], [storePath, store], [routePath, route]] as const) {
    for (const bad of ["fetch(", "embedding", "answer", "publish"]) {
      expect(text, `${file} must not contain ${bad}`).not.toContain(bad);
    }
  }
  expect(route).toContain('export const dynamic = "force-dynamic"');
  expect(route).not.toContain("process.env");
  const serverImports = [...route.matchAll(/from\s+"@\/lib\/server\/([^"]+)"/g)].map((m) => m[1]).sort();
  expect(serverImports).toEqual(["adminRoute", "spendingStore"]);

  const files = walk(path.join(root, "src"));
  const rel = (f: string): string => path.relative(root, f).split(path.sep).join("/");
  const holders = files.filter((f) => fs.readFileSync(f, "utf8").includes("spending_amounts")).map(rel).sort();
  expect(holders).toEqual([sqlPath, storePath]);
  const clients = files.filter((f) => fs.readFileSync(f, "utf8").includes("subscriptions/spending")).map(rel).sort();
  expect(clients).toEqual(["src/lib/admin/assistantOffsetApprove.ts", clientPath]);
});

test("E2E-10: an unreachable database answers one word and stores nothing", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  await seedCard(request, owner, "Visa Everyday");
  dbSetFlag("spendingUnreachable");
  let r = await send(request, owner, "PUT", API, { source: "cash", month: "2026-06", amount: 5 });
  expect([r.status, r.json]).toEqual([503, { error: "unavailable" }]);
  r = await send(request, owner, "GET", API + "?year=2026");
  expect([r.status, r.json]).toEqual([503, { error: "unavailable" }]);
  dbUnsetFlag("spendingUnreachable");
  r = await send(request, owner, "GET", API + "?year=2026");
  expect([r.status, r.json]).toEqual([200, { amounts: [] }]);
  expect(dbAmounts()).toEqual([]);
});

// ---- Browser area (Step 3) ----

const PANEL = "/bright-warm-greenhouse/";
const SUBS_API = "/api/admin/subscriptions/";
const baseUrlOf = (): string => String(test.info().project.use.baseURL ?? "http://localhost:3100");
async function newOwnerContext(browser: Browser, width: number, height = 800): Promise<{ context: BrowserContext; page: Page }> {
  const base = baseUrlOf();
  const context = await browser.newContext({ baseURL: base, viewport: { width, height } });
  const value = (await ownerCookie()).slice(SESSION_COOKIE.length + 1);
  await context.addCookies([{ name: SESSION_COOKIE, value, url: base }]);
  return { context, page: await context.newPage() };
}
const btn = (scope: Locator | Page, name: string): Locator => scope.getByRole("button", { name, exact: true });
const adminMenu = (page: Page): Locator => page.getByRole("navigation", { name: "Admin sections" });
const mainBar = (page: Page): Locator => page.getByRole("navigation", { name: "Main sections" });
const sheetOf = (page: Page): Locator => page.getByRole("dialog", { name: "All sections" });
const areaOf = (page: Page): Locator => page.getByRole("group", { name: "Monthly spending", exact: true });
const cardsArea = (page: Page): Locator => page.getByRole("group", { name: "Spending cards", exact: true });
const rows = (page: Page): Locator => areaOf(page).getByRole("listitem");
const rowOf = (page: Page, name: string): Locator => rows(page).filter({ hasText: name });
const subsList = (page: Page): Locator => page.getByRole("list", { name: "Subscriptions", exact: true });
const monthButton = (page: Page): Locator => areaOf(page).getByRole("button", { name: /^Spending month/ });
const pickerOf = (page: Page): Locator => page.getByRole("dialog", { name: "Choose a spending month", exact: true });
const amountWindow = (page: Page, name: string): Locator => page.getByRole("dialog", { name: "Amount for " + name, exact: true });
const amountField = (page: Page, name: string): Locator => amountWindow(page, name).getByLabel("Amount for " + name, { exact: true });
const saveBtn = (page: Page, name: string): Locator => btn(amountWindow(page, name), "Save amount");
const openAmount = (page: Page, name: string): Promise<void> => btn(areaOf(page), "Record amount for " + name).click();
const BAD_AMOUNT = "The amount is not valid. Use a number from 0 to 1,000,000,000 with at most two decimals.";
const NETFLIX = { name: "Netflix", price: 15.9, currency: "SGD", period: "monthly", day: 5, month: null };

async function openDesk(page: Page): Promise<void> {
  await page.goto(PANEL);
  await btn(adminMenu(page), "Subscriptions").click();
  await expect(areaOf(page)).toBeVisible();
}
async function openPhone(page: Page): Promise<void> {
  await page.goto(PANEL);
  await btn(mainBar(page), "Menu").click();
  await btn(sheetOf(page), "Subscriptions").click();
  await expect(sheetOf(page)).toBeHidden();
  await expect(areaOf(page)).toBeVisible();
}
async function stepTo(page: Page, label: string): Promise<void> {
  const target = btn(pickerOf(page), label);
  const y = Number(label.split(" ")[1]);
  const heading = pickerOf(page).getByText(/^\d{4}$/).first();
  for (let i = 0; i < 130 && (await target.count()) === 0; i++) {
    const shown = Number((await heading.textContent()) ?? "0");
    await btn(pickerOf(page), y < shown ? "Previous year" : "Next year").click();
  }
  await expect(target).toBeVisible();
}
async function openPicker(page: Page): Promise<void> {
  await monthButton(page).click();
  await expect(pickerOf(page)).toBeVisible();
}
async function chooseMonth(page: Page, label: string): Promise<void> {
  await openPicker(page);
  await stepTo(page, label);
  await btn(pickerOf(page), label).click();
  await expect(pickerOf(page)).toBeHidden();
  await expect(monthButton(page)).toContainText(label);
}
async function reopen(page: Page): Promise<void> {
  await page.reload();
  await btn(adminMenu(page), "Subscriptions").click();
  await expect(areaOf(page)).toBeVisible();
}
async function putAmount(request: APIRequestContext, owner: string, source: string, month: string, amount: number): Promise<void> {
  const r = await send(request, owner, "PUT", API, { source, month, amount });
  expect(r.status).toBe(200);
}
async function fillSave(page: Page, name: string, text: string): Promise<void> {
  if ((await amountWindow(page, name).count()) === 0) await openAmount(page, name);
  await amountField(page, name).fill(text);
  await saveBtn(page, name).click();
}
const flat = (t: string): string => t.replace(/\s+/g, " ").trim();

test("E2E-11: the area sits after the cards with Cash first, every row not recorded and the current month", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  await seedCard(request, owner, "Visa Everyday", "SGD");
  await seedCard(request, owner, "Amex Travel", "USD");
  expect((await send(request, owner, "POST", SUBS_API, NETFLIX)).status).toBe(200);
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await expect(rows(page)).toHaveCount(3);
  const order = await page.evaluate(() => {
    const cards = document.querySelector('[role="group"][aria-label="Spending cards"]');
    const area = document.querySelector('[role="group"][aria-label="Monthly spending"]');
    return !!cards && !!area && !!(cards.compareDocumentPosition(area) & Node.DOCUMENT_POSITION_FOLLOWING);
  });
  expect(order).toBe(true);
  const firsts = await rows(page).evaluateAll((els) =>
    els.map((e) => (e as HTMLElement).innerText.split("\n").map((l) => l.trim()).filter((l) => l !== "")[0]),
  );
  expect(firsts).toEqual(["Cash", "Visa Everyday", "Amex Travel"]);
  for (let i = 0; i < 3; i++) await expect(rows(page).nth(i)).toContainText("Not recorded");
  const sg = new Date(Date.now() + 8 * 3600 * 1000);
  const label = sg.toLocaleString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
  await expect(monthButton(page)).toContainText(label);
  const text = await areaOf(page).innerText();
  for (const bad of ["Left over", "Total", "chart"]) expect(text).not.toContain(bad);
  await expect(areaOf(page).locator("canvas, svg.recharts-surface, svg:not([aria-hidden])")).toHaveCount(0);
  await context.close();
});

test("E2E-12: the chosen month sets the rows and only January 2000 to December 2100 can be chosen", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  await seedCard(request, owner, "Visa Everyday");
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await chooseMonth(page, "Jun 2026");
  await openAmount(page, "Cash");
  await amountField(page, "Cash").fill("999");
  await btn(amountWindow(page, "Cash"), "Cancel").click();
  await btn(page, "Leave without saving").click();
  await chooseMonth(page, "Jul 2026");
  await openAmount(page, "Cash");
  await expect(amountField(page, "Cash")).toHaveValue("");
  await btn(amountWindow(page, "Cash"), "Cancel").click();
  await expect(monthButton(page)).toContainText("Jul 2026");
  expect(dbAmounts()).toEqual([]);
  const note = "Choose a month from January 2000 to December 2100.";
  await chooseMonth(page, "Jan 2000");
  await openPicker(page);
  await stepTo(page, "Jan 1999");
  await expect(btn(pickerOf(page), "Jan 1999")).toHaveAttribute("aria-disabled", "true");
  await btn(pickerOf(page), "Jan 1999").click({ force: true });
  await expect(pickerOf(page)).toContainText(note);
  await page.keyboard.press("Escape");
  await expect(monthButton(page)).toContainText("Jan 2000");
  await openPicker(page);
  await stepTo(page, "Dec 2101");
  await expect(btn(pickerOf(page), "Dec 2101")).toHaveAttribute("aria-disabled", "true");
  await btn(pickerOf(page), "Dec 2101").click({ force: true });
  await expect(pickerOf(page)).toContainText(note);
  await page.keyboard.press("Escape");
  await expect(monthButton(page)).toContainText("Jan 2000");
  expect(dbAmounts()).toEqual([]);
  await context.close();
});

test("E2E-13: a typed amount is saved, shown, kept after a reload and per month", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const V = await seedCard(request, owner, "Visa Everyday");
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await chooseMonth(page, "Jun 2026");
  await expect(rowOf(page, "Visa Everyday")).toContainText("Not recorded");
  await expect(rowOf(page, "Cash")).toContainText("Not recorded");
  await fillSave(page, "Visa Everyday", "1250.40");
  await expect(rowOf(page, "Visa Everyday")).toContainText("SGD 1,250.40");
  await expect(rowOf(page, "Cash")).toContainText("Not recorded");
  await expect(areaOf(page).getByText("Amount saved", { exact: true })).toBeVisible();
  expect(dbAmounts()).toEqual([{ source: V, month: "2026-06", cents: 125040 }]);
  await reopen(page);
  await chooseMonth(page, "Jun 2026");
  await expect(rowOf(page, "Visa Everyday")).toContainText("SGD 1,250.40");
  await chooseMonth(page, "Jul 2026");
  await expect(rowOf(page, "Visa Everyday")).toContainText("Not recorded");
  await expect(rowOf(page, "Cash")).toContainText("Not recorded");
  await context.close();
});

test("E2E-14: saving again replaces the amount", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const V = await seedCard(request, owner, "Visa Everyday");
  await putAmount(request, owner, V, "2026-06", 1250.4);
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await chooseMonth(page, "Jun 2026");
  await expect(rowOf(page, "Visa Everyday")).toContainText("SGD 1,250.40");
  await fillSave(page, "Visa Everyday", "980.00");
  await expect(rowOf(page, "Visa Everyday")).toContainText("SGD 980.00");
  expect(await areaOf(page).innerText()).not.toContain("1,250.40");
  expect(dbAmounts().filter((a) => a.source === V && a.month === "2026-06")).toEqual([{ source: V, month: "2026-06", cents: 98000 }]);
  await reopen(page);
  await chooseMonth(page, "Jun 2026");
  await expect(rowOf(page, "Visa Everyday")).toContainText("SGD 980.00");
  await context.close();
});

test("E2E-15: zero and the edges are valid and the text is cleaned", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const V = await seedCard(request, owner, "Visa Everyday");
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await chooseMonth(page, "Jun 2026");
  await fillSave(page, "Cash", "0");
  await expect(rowOf(page, "Cash")).toContainText("SGD 0.00");
  await expect(rowOf(page, "Cash")).not.toContainText("Not recorded");
  const steps: Array<[string, string, number]> = [
    [" 1,250.40 ", "SGD 1,250.40", 125040],
    ["980", "SGD 980.00", 98000],
    ["1,000,000,000.00", "SGD 1,000,000,000.00", 100000000000],
    ["0.01", "SGD 0.01", 1],
  ];
  for (const [typed, shown, cents] of steps) {
    await fillSave(page, "Visa Everyday", typed);
    await expect(rowOf(page, "Visa Everyday")).toContainText(shown);
    expect(dbAmounts().find((a) => a.source === V && a.month === "2026-06")?.cents).toBe(cents);
  }
  await context.close();
});

test("E2E-16: an amount that breaks a rule is refused on the page and nothing is sent", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const V = await seedCard(request, owner, "Visa Everyday");
  await putAmount(request, owner, V, "2026-06", 1250.4);
  const { context, page } = await newOwnerContext(browser, 1280);
  let puts = 0;
  page.on("request", (r) => {
    if (r.method() === "PUT" && r.url().includes("subscriptions/spending")) puts++;
  });
  await openDesk(page);
  await chooseMonth(page, "Jun 2026");
  for (const typed of ["-5", "abc", "12.345", "1,000,000,000.01", ""]) {
    await fillSave(page, "Visa Everyday", typed);
    await expect(amountWindow(page, "Visa Everyday").getByRole("alert")).toHaveText(BAD_AMOUNT);
    await expect(amountField(page, "Visa Everyday")).toHaveValue(typed);
    await expect(rowOf(page, "Visa Everyday")).toContainText("SGD 1,250.40");
    expect(dbAmounts().find((a) => a.source === V)?.cents).toBe(125040);
  }
  expect(puts).toBe(0);
  await context.close();
});

test("E2E-17: a failed save shows the message, keeps the typed text and records nothing", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  await seedCard(request, owner, "Visa Everyday");
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await chooseMonth(page, "Jun 2026");
  dbSetFlag("spendingUnreachable");
  await fillSave(page, "Cash", "400.00");
  await expect(amountWindow(page, "Cash").getByRole("alert")).toHaveText("The amount could not be saved.");
  await expect(amountField(page, "Cash")).toHaveValue("400.00");
  await expect(rowOf(page, "Cash")).toContainText("Not recorded");
  expect(dbAmounts()).toEqual([]);
  await context.close();
});

test("E2E-18: a deleted card drops its amounts and a renamed card keeps them; Cash has no card buttons", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const V = await seedCard(request, owner, "Visa Everyday");
  const A = await seedCard(request, owner, "Amex Travel");
  await putAmount(request, owner, V, "2026-06", 1250.4);
  await putAmount(request, owner, A, "2026-06", 300);
  await putAmount(request, owner, "cash", "2026-06", 75);
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await chooseMonth(page, "Jun 2026");
  await expect(rowOf(page, "Visa Everyday")).toContainText("SGD 1,250.40");
  await btn(cardsArea(page), "Delete card Visa Everyday").click();
  await btn(cardsArea(page), "Confirm delete card").click();
  await expect(rows(page)).toHaveCount(2);
  await expect(rowOf(page, "Visa Everyday")).toHaveCount(0);
  await expect(rowOf(page, "Cash")).toContainText("SGD 75.00");
  await expect(rowOf(page, "Amex Travel")).toContainText("SGD 300.00");
  expect(dbAmounts().some((a) => a.source === V)).toBe(false);
  expect(dbAmounts().filter((a) => a.source === A || a.source === "cash")).toHaveLength(2);
  await reopen(page);
  await chooseMonth(page, "Jun 2026");
  await expect(rows(page)).toHaveCount(2);
  await expect(rowOf(page, "Cash")).toContainText("SGD 75.00");
  await expect(rowOf(page, "Amex Travel")).toContainText("SGD 300.00");
  await btn(cardsArea(page), "Rename card Amex Travel").click();
  const form = page.getByRole("dialog", { name: "Rename card", exact: true }).getByRole("form", { name: "Rename card form", exact: true });
  await form.getByLabel("Card name", { exact: true }).fill("Amex Daily");
  await btn(page.getByRole("dialog", { name: "Rename card", exact: true }), "Save card").click();
  await expect(rowOf(page, "Amex Daily")).toContainText("SGD 300.00");
  await expect(btn(page, "Rename card Cash")).toHaveCount(0);
  await expect(btn(page, "Delete card Cash")).toHaveCount(0);
  await context.close();
});

test("E2E-19: Cash takes the income's currency and a card keeps its own", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  await seedCard(request, owner, "Visa Everyday", "SGD");
  await seedCard(request, owner, "Euro Card", "EUR");
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await chooseMonth(page, "Jun 2026");
  for (const n of ["Cash", "Visa Everyday", "Euro Card"]) await fillSave(page, n, "10");
  await expect(rowOf(page, "Cash")).toContainText("SGD 10.00");
  await expect(rowOf(page, "Visa Everyday")).toContainText("SGD 10.00");
  await expect(rowOf(page, "Euro Card")).toContainText("EUR 10.00");
  expect((await send(request, owner, "PUT", SUBS_API + "income/", { amount: 4200, currency: "USD" })).status).toBe(200);
  await reopen(page);
  await chooseMonth(page, "Jun 2026");
  await expect(rowOf(page, "Cash")).toContainText("USD 10.00");
  await expect(rowOf(page, "Visa Everyday")).toContainText("SGD 10.00");
  await expect(rowOf(page, "Euro Card")).toContainText("EUR 10.00");
  await context.close();
});

test("E2E-20: amounts and the card name stay private and the standing document says so", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const id = await seedCard(request, owner, "Hidden-Card-Zq", "JPY");
  await putAmount(request, owner, id, "2026-06", 1250.4);
  await putAmount(request, owner, "cash", "2026-06", 77.7);
  expect((await send(request, owner, "POST", "/api/admin/publish/")).status).toBe(200);
  const secrets = ["Hidden-Card-Zq", "1250.4", "77.7"];
  for (const url of ["/", "/blog/", "/rss.xml", "/sitemap.xml"]) {
    const r = await send(request, null, "GET", url);
    for (const s of secrets) expect(r.text, url + " must not contain " + s).not.toContain(s);
  }
  const status = await send(request, owner, "GET", "/api/admin/publish/status/");
  for (const s of secrets) expect(status.text, "status must not contain " + s).not.toContain(s);
  const { context, page } = await newOwnerContext(browser, 1280);
  await page.goto(PANEL);
  await expect(page.getByRole("heading", { level: 2, name: "Overview", exact: true })).toBeVisible();
  await expect(page.getByRole("list", { name: "Section overview", exact: true })).toBeVisible();
  const overview = await page.locator("main").innerText();
  for (const s of secrets) expect(overview).not.toContain(s);
  const search = page.getByRole("combobox", { name: "Search entries", exact: true });
  await search.fill("Hidden-Card-Zq");
  await expect(page.getByRole("option")).toHaveCount(0);
  await context.close();
  const doc = fs.readFileSync(path.join(process.cwd(), "CLAUDE.md"), "utf8");
  expect(doc).toContain("subscriptions/spending");
  expect(doc).toContain("spending_amounts");
});

test("E2E-21: on a phone nothing overflows in either theme", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const names = ["W".repeat(60), "Card A", "Card B", "Card C", "Card D", "Card E"];
  for (const n of names) {
    const id = await seedCard(request, owner, n);
    await putAmount(request, owner, id, "2026-06", 1250.4);
  }
  await putAmount(request, owner, "cash", "2026-06", 1250.4);
  const { context, page } = await newOwnerContext(browser, 375, 800);
  await openPhone(page);
  await chooseMonth(page, "Jun 2026");
  const inside = async (el: Locator): Promise<void> => {
    await el.scrollIntoViewIfNeeded();
    const box = await el.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(375);
    await expect(el).toBeEnabled();
  };
  for (const theme of ["light", "dark"] as const) {
    await toTheme(page, theme);
    await areaOf(page).scrollIntoViewIfNeeded();
    const flags = await page.evaluate(() => {
      const sec = document.querySelector('section[aria-label="Subscriptions section"]');
      return [document.documentElement.scrollWidth <= document.documentElement.clientWidth, sec ? sec.scrollWidth <= sec.clientWidth : false];
    });
    expect(flags).toEqual([true, true]);
    await inside(monthButton(page));
    for (const n of ["Cash", ...names]) {
      await inside(btn(areaOf(page), "Record amount for " + n));
      await openAmount(page, n);
      await inside(amountField(page, n));
      await inside(saveBtn(page, n));
      await btn(amountWindow(page, n), "Cancel").click();
    }
    await openPicker(page);
    const box = await pickerOf(page).boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(375);
    await page.keyboard.press("Escape");
    await expect(pickerOf(page)).toBeHidden();
  }
  await context.close();
});

test("E2E-22: amounts that cannot be loaded show one message and leave the subscriptions", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  expect((await send(request, owner, "POST", SUBS_API, NETFLIX)).status).toBe(200);
  dbSetFlag("spendingUnreachable");
  const { context, page } = await newOwnerContext(browser, 1280);
  await page.goto(PANEL);
  await btn(adminMenu(page), "Subscriptions").click();
  await expect(page.getByText("The amounts could not be loaded.", { exact: true })).toBeVisible();
  await expect(page.getByRole("list", { name: "Spending amounts", exact: true }).getByRole("listitem")).toHaveCount(0);
  await expect(subsList(page)).toContainText("Netflix");
  await context.close();
});

test("E2E-23: a double press sends one request", async ({ browser }) => {
  dbReset();
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await chooseMonth(page, "Jun 2026");
  await openAmount(page, "Cash");
  await amountField(page, "Cash").fill("50");
  let puts = 0;
  page.on("request", (r) => {
    if (r.method() === "PUT" && r.url().includes("subscriptions/spending")) puts++;
  });
  await saveBtn(page, "Cash").click({ clickCount: 2 });
  await expect(rowOf(page, "Cash")).toContainText("SGD 50.00");
  await page.waitForTimeout(500);
  expect(puts).toBe(1);
  expect(dbAmounts().filter((a) => a.source === "cash" && a.month === "2026-06")).toEqual([{ source: "cash", month: "2026-06", cents: 5000 }]);
  await context.close();
});

test("E2E-24: saving an amount leaves the subscriptions, totals and income as they were", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  expect((await send(request, owner, "POST", SUBS_API, NETFLIX)).status).toBe(200);
  expect((await send(request, owner, "PUT", SUBS_API + "income/", { amount: 4200, currency: "SGD" })).status).toBe(200);
  const V = await seedCard(request, owner, "Visa Everyday");
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await expect(subsList(page)).toContainText("Netflix");
  // wait for the payment label to load, so the first read is of the settled list, not one still loading
  await expect(subsList(page)).toContainText("Payment: Not set");
  const read = async (): Promise<string[]> => [
    flat(await subsList(page).innerText()),
    flat(await page.getByRole("list", { name: "Monthly totals", exact: true }).innerText()),
    flat(await page.getByRole("group", { name: "Monthly income", exact: true }).innerText()),
  ];
  const before = await read();
  await chooseMonth(page, "Jun 2026");
  await fillSave(page, "Visa Everyday", "100");
  await expect(rowOf(page, "Visa Everyday")).toContainText("SGD 100.00");
  expect(dbAmounts().some((a) => a.source === V && a.cents === 10000)).toBe(true);
  const after = await read();
  expect(after).toEqual(before);
  expect(after[2]).toContain("4,200");
  expect(after[0]).toContain("Netflix");
  await context.close();
});
