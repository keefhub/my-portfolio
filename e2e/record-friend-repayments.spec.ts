import fs from "node:fs";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { encode } from "next-auth/jwt";

// One file in order in one worker (they share one stand-in file), yet a failure does not skip the rest.
test.describe.configure({ mode: "default" });
// The tests of this file share one stand-in database file, so every test starts with dbReset().

const STAND_IN_PREFIX = "stand-in:";
const afterPrefix = (value: string): string => (value.startsWith(STAND_IN_PREFIX) ? value.slice(STAND_IN_PREFIX.length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");

const API = "/api/admin/subscriptions/spending-offsets/";
const CARDS = "/api/admin/subscriptions/cards/";
const NIL = "00000000-0000-4000-8000-000000000000";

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
const dbOffsets = (): Array<Record<string, unknown>> => (readDbFile().spending_offsets ?? []) as Array<Record<string, unknown>>;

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

type Offset = { id: string; note: string; amount: number; source: string; month: string };
const offsetOf = (r: Reply): Offset => (r.json as { offset: Offset }).offset;
const offsetsOf = (r: Reply): Offset[] => (r.json as { offsets: Offset[] }).offsets;
const code = (r: Reply): unknown => (r.json as { error?: unknown } | null)?.error;

async function makeCard(request: APIRequestContext, owner: string, name: string, currency = "SGD"): Promise<string> {
  const r = await send(request, owner, "POST", CARDS, { name, currency });
  expect(r.status).toBe(200);
  return (r.json as { card: { id: string } }).card.id;
}

test("E2E-02: the owner adds repayments and they are listed in the order added", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const card = await makeCard(request, owner, "Visa Everyday");

  let r = await send(request, owner, "POST", API, { note: "  Ben, dinner  ", amount: 80, source: card, month: "2026-06" });
  expect(r.status).toBe(200);
  const first = offsetOf(r);
  expect(first).toEqual({ id: first.id, note: "Ben, dinner", amount: 80, source: card, month: "2026-06" });

  r = await send(request, owner, "POST", API, { note: "x".repeat(100), amount: 0.01, source: "cash", month: "2000-01" });
  expect(r.status).toBe(200);
  const second = offsetOf(r);
  expect(second).toEqual({ id: second.id, note: "x".repeat(100), amount: 0.01, source: "cash", month: "2000-01" });

  r = await send(request, owner, "POST", API, { note: "Big", amount: 1000000000, source: "cash", month: "2100-12" });
  expect(r.status).toBe(200);
  const third = offsetOf(r);
  expect(third).toEqual({ id: third.id, note: "Big", amount: 1000000000, source: "cash", month: "2100-12" });

  r = await send(request, owner, "GET", API);
  expect(r.status).toBe(200);
  expect(offsetsOf(r)).toEqual([first, second, third]);
});

test("E2E-04: the owner changes a repayment and the change survives a reload", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const card = await makeCard(request, owner, "Visa Everyday");
  const gone = await makeCard(request, owner, "Old Card");
  let r = await send(request, owner, "POST", API, { note: "Ben, dinner", amount: 80, source: card, month: "2026-06" });
  const a = offsetOf(r);
  r = await send(request, owner, "POST", API, { note: "Mia, tickets", amount: 45, source: card, month: "2026-06" });
  const b = offsetOf(r);
  r = await send(request, owner, "DELETE", `${CARDS}?id=${gone}`);
  expect(r.status).toBe(200);

  const body = { note: "Ben, lunch", amount: 20, source: "cash", month: "2026-07" };
  r = await send(request, owner, "PUT", `${API}?id=${NIL}`, body);
  expect([r.status, code(r)]).toEqual([404, "not-found"]);
  r = await send(request, owner, "PUT", `${API}?id=bad%20id`, body);
  expect([r.status, code(r)]).toEqual([400, "invalid"]);
  r = await send(request, owner, "PUT", `${API}?id=${a.id}`, { ...body, source: gone });
  expect([r.status, code(r)]).toEqual([404, "card-not-found"]);
  r = await send(request, owner, "GET", API);
  expect(offsetsOf(r)).toEqual([a, b]);

  r = await send(request, owner, "PUT", `${API}?id=${a.id}`, body);
  expect(r.status).toBe(200);
  expect(offsetOf(r)).toEqual({ id: a.id, ...body });

  r = await send(request, owner, "GET", API);
  expect(r.status).toBe(200);
  expect(offsetsOf(r)).toEqual([{ id: a.id, ...body }, b]);
});

test("E2E-06: the owner deletes a repayment", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  let r = await send(request, owner, "POST", API, { note: "Ben, dinner", amount: 80, source: "cash", month: "2026-06" });
  const o = offsetOf(r);

  r = await send(request, owner, "DELETE", `${API}?id=${o.id}`);
  expect([r.status, r.json]).toEqual([200, { deleted: true }]);
  r = await send(request, owner, "DELETE", `${API}?id=${o.id}`);
  expect([r.status, code(r)]).toEqual([404, "not-found"]);
  r = await send(request, owner, "DELETE", `${API}?id=bad%20id`);
  expect([r.status, code(r)]).toEqual([400, "invalid"]);
  r = await send(request, owner, "DELETE", API);
  expect([r.status, code(r)]).toEqual([400, "invalid"]);

  r = await send(request, owner, "GET", API);
  expect(r.status).toBe(200);
  expect(offsetsOf(r)).toEqual([]);
});

test("E2E-08: a repayment that cannot be kept is refused with one code and nothing is stored", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const card = await makeCard(request, owner, "Visa Everyday");
  const ok = { note: "Ben", amount: 80, source: card, month: "2026-06" };
  const cases: Array<[Record<string, unknown>, string]> = [
    [{ ...ok, amount: 0 }, "amount-zero"],
    [{ ...ok, amount: -5 }, "amount-negative"],
    [{ ...ok, amount: 10.123 }, "amount-decimals"],
    [{ ...ok, amount: 1000000000.01 }, "amount-too-large"],
    [{ ...ok, amount: "80" }, "amount-not-number"],
    [{ ...ok, note: "" }, "note-required"],
    [{ ...ok, note: "n".repeat(101) }, "note-too-long"],
    [{ ...ok, month: "2026-13" }, "month-invalid"],
    [{ ...ok, month: "1999-12" }, "month-invalid"],
    [{ ...ok, source: "abc!" }, "invalid"],
    [{ ...ok, friend: "Ben" }, "invalid"],
    [{ ...ok, note: "a\u0000b" }, "note-bad-character"],
  ];
  for (const [body, expected] of cases) {
    const r = await send(request, owner, "POST", API, body);
    expect([r.status, code(r)], JSON.stringify(body)).toEqual([400, expected]);
  }
  const r = await send(request, owner, "POST", API, { ...ok, source: NIL });
  expect([r.status, code(r)]).toEqual([404, "card-not-found"]);

  const list = await send(request, owner, "GET", API);
  expect(offsetsOf(list)).toEqual([]);
  expect(dbOffsets()).toEqual([]);
});

test("E2E-12: deleting a card removes only that card's repayments", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const visa = await makeCard(request, owner, "Visa Everyday");
  const amex = await makeCard(request, owner, "Amex Travel");
  let r = await send(request, owner, "POST", API, { note: "Ben, dinner", amount: 80, source: visa, month: "2026-06" });
  expect(r.status).toBe(200);
  r = await send(request, owner, "POST", API, { note: "Mia, tickets", amount: 45, source: amex, month: "2026-06" });
  expect(r.status).toBe(200);

  r = await send(request, owner, "DELETE", `${CARDS}?id=${visa}`);
  expect(r.status).toBe(200);

  r = await send(request, owner, "GET", API);
  expect(r.status).toBe(200);
  expect(offsetsOf(r).map((o) => [o.note, o.amount, o.source, o.month])).toEqual([["Mia, tickets", 45, amex, "2026-06"]]);
  const stored = dbOffsets();
  expect(stored.map((o) => o.note)).toEqual(["Mia, tickets"]);
  expect(stored.some((o) => o.source === visa)).toBe(false);
});

test("E2E-13: nobody but the owner can read or change a repayment", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const other = await otherCookie();
  let r = await send(request, owner, "POST", API, { note: "Ben, dinner", amount: 80, source: "cash", month: "2026-06" });
  const o = offsetOf(r);
  const before = JSON.stringify(dbOffsets());
  const valid = { note: "Ben, dinner", amount: 80, source: "cash", month: "2026-06" };

  const calls: Array<[string, string, unknown?]> = [
    ["GET", API],
    ["POST", API, valid],
    ["PUT", `${API}?id=${o.id}`, { ...valid, amount: 10 }],
    ["DELETE", `${API}?id=${o.id}`],
  ];
  const who: Array<[string | null, number, string]> = [
    [null, 401, "not-signed-in"],
    [other, 403, "not-allowed"],
  ];
  for (const [cookie, status, error] of who) {
    for (const [method, url, data] of calls) {
      r = await send(request, cookie, method, url, data);
      expect([r.status, code(r)], `${method} ${cookie === null ? "signed out" : "other"}`).toEqual([status, error]);
      for (const leak of ["Ben", "80", "2026-06", "cash"]) expect(r.text).not.toContain(leak);
    }
  }
  r = await send(request, null, "POST", API, undefined, "{not json");
  expect([r.status, code(r)]).toEqual([401, "not-signed-in"]);

  expect(JSON.stringify(dbOffsets())).toBe(before);
  expect(dbOffsets()).toHaveLength(1);
});
