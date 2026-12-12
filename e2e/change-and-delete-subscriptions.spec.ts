import fs from "node:fs";
import { expect, test, type APIRequestContext } from "@playwright/test";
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
