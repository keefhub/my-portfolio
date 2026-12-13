import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { encode } from "next-auth/jwt";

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
  for (const file of ["src/lib/server/answer.ts", "src/lib/server/embedding.ts", "src/app/api/admin/assistant/route.ts"]) {
    expect(fs.readFileSync(path.join(process.cwd(), file), "utf8")).not.toMatch(/income/i);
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
