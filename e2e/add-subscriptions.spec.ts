import fs from "node:fs";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { encode } from "next-auth/jwt";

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
