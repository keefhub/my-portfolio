import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { encode } from "next-auth/jwt";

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

async function seedCard(request: APIRequestContext, owner: string, name: string): Promise<string> {
  const r = await send(request, owner, "POST", CARDS, { name, currency: "SGD" });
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
  expect(statements).toHaveLength(5);
  const flatMigration = squash(migration);
  for (const statement of statements.slice(3)) expect(flatMigration).toContain(statement);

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
  expect(clients).toEqual([clientPath]);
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
