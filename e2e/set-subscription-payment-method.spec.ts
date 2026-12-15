import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { encode } from "next-auth/jwt";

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
