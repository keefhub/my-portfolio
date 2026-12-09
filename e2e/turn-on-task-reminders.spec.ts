import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { encode } from "next-auth/jwt";
import { checkEndpointBody, checkSubscription, publicKeyOf } from "../src/lib/admin/reminders";

test.describe.configure({ mode: "default" });
// The tests of this file share one stand-in database file, so every test starts with dbReset().

const STAND_IN_PREFIX = "stand-in:";
const afterPrefix = (value: string): string => (value.startsWith(STAND_IN_PREFIX) ? value.slice(STAND_IN_PREFIX.length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");

const SESSION_COOKIE = "authjs.session-token";
type Claims = { sub: string; email: string; name: string; emailVerified: boolean };
const setting = (name: string): string => process.env[name] ?? "";
const OWNER = (): Claims => ({ sub: "owner-1", email: setting("ADMIN_EMAIL"), name: "Owner Test", emailVerified: true });

async function tokenOf(claims: Claims): Promise<string> {
  return encode({ token: { ...claims }, secret: setting("AUTH_SECRET"), salt: SESSION_COOKIE, maxAge: 3600 });
}
const cookieOf = async (claims: Claims): Promise<string> => SESSION_COOKIE + "=" + (await tokenOf(claims));
const ownerCookie = (): Promise<string> => cookieOf(OWNER());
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

const OTHER = (): Claims => ({ sub: "other-1", email: "mallory@example.test", name: "Mallory Intruder", emailVerified: true });
const otherCookie = (): Promise<string> => cookieOf(OTHER());
const REPO = process.cwd();
const readSource = (file: string): string => fs.readFileSync(path.join(REPO, file), "utf8");

const API = "/api/admin/reminders/";
const SUB_A = { endpoint: "https://push.example.test/send/browser-a", expirationTime: null, keys: { p256dh: "B" + "p".repeat(86), auth: "a".repeat(22) } };
const SUB_B = { endpoint: "https://push.example.test/send/browser-b", expirationTime: null, keys: { p256dh: "B" + "q".repeat(86), auth: "b".repeat(22) } };
const dbBreak = (): void => dbSetFlag("unreachable");
const dbMark = (): void => dbSetFlag("remindersUnreachable");
const heldEndpoints = (): string[] => ((readDbFile().push_subscriptions ?? []) as Array<{ endpoint: string }>).map((e) => e.endpoint);
const heldEntries = (): Array<{ endpoint: string; p256dh: string; auth: string }> => (readDbFile().push_subscriptions ?? []) as Array<{ endpoint: string; p256dh: string; auth: string }>;
// the generated key of this run: the config sets it before the workers start
const KEY = process.env.VAPID_PUBLIC_KEY ?? "";

const ownerSend = async (request: APIRequestContext, method: string, body?: unknown): Promise<Reply> =>
  send(request, await ownerCookie(), method, API, body);

test.beforeEach(() => dbReset());
test.afterEach(() => {
  dbUnsetFlag("unreachable");
  dbUnsetFlag("remindersUnreachable");
});

test("E2E-01: the owner saves, checks, replaces and removes a browser's subscription, and nothing leaks", async ({ request }) => {
  const owner = await ownerCookie();
  const replies: Reply[] = [];
  const keep = (r: Reply): Reply => {
    replies.push(r);
    return r;
  };

  const r1 = keep(await send(request, owner, "PUT", API, SUB_A));
  expect(r1.status).toBe(200);
  expect(r1.json).toEqual({ subscribed: true });
  expect(heldEndpoints()).toEqual([SUB_A.endpoint]);
  const statusA = await send(request, owner, "GET", "/api/admin/publish/status/");

  const r2 = keep(await send(request, owner, "POST", API, { endpoint: SUB_A.endpoint }));
  expect(r2.status).toBe(200);
  expect(r2.json).toEqual({ subscribed: true });

  const r3 = keep(await send(request, owner, "PUT", API, { ...SUB_A, keys: { ...SUB_A.keys, auth: "c".repeat(22) } }));
  expect(r3.status).toBe(200);
  expect(heldEntries()).toHaveLength(1);
  expect(heldEntries()[0].auth).toBe("c".repeat(22));

  const r4 = keep(await send(request, owner, "PUT", API, SUB_B));
  expect(r4.status).toBe(200);
  expect(heldEndpoints()).toHaveLength(2);

  const r5 = await send(request, owner, "GET", API);
  replies.push(r5);
  expect(r5.status).toBe(200);
  expect(r5.json).toEqual({ configured: true, publicKey: KEY });
  expect(KEY).toMatch(/^B[A-Za-z0-9_-]{86}$/);

  for (let i = 0; i < 2; i++) {
    const r6 = keep(await send(request, owner, "DELETE", API, { endpoint: SUB_A.endpoint }));
    expect(r6.status).toBe(200);
    expect(r6.json).toEqual({ subscribed: false });
  }
  expect(heldEndpoints()).toEqual([SUB_B.endpoint]);

  const r7a = keep(await send(request, owner, "POST", API, { endpoint: SUB_A.endpoint }));
  const r7b = keep(await send(request, owner, "POST", API, { endpoint: SUB_B.endpoint }));
  expect(r7a.json).toEqual({ subscribed: false });
  expect(r7b.json).toEqual({ subscribed: true });

  const statusB = await send(request, owner, "GET", "/api/admin/publish/status/");

  for (const r of replies) expect(r.headers["cache-control"] ?? "").toContain("no-store");
  for (const r of replies.filter((x) => x !== r5)) {
    expect(r.text).not.toContain("push.example.test");
    expect(r.text).not.toContain("p256dh");
    expect(r.text).not.toContain("a".repeat(22));
  }
  expect(statusA.json).toEqual(statusB.json);
});

test("E2E-02: the endpoint and key shapes are checked exactly", async ({ request }) => {
  const sub = (over: Record<string, unknown> = {}, keys: Record<string, unknown> = {}): Record<string, unknown> => ({
    ...SUB_A,
    ...over,
    keys: { ...SUB_A.keys, ...keys },
  });
  const p = (n: number): string => "B" + "p".repeat(n - 1);
  const a = (n: number): string => "a".repeat(n);

  const valid: Array<[string, Record<string, unknown>]> = [
    ["endpoint https://a", sub({ endpoint: "https://a" })],
    ["endpoint of 2048", sub({ endpoint: "https://" + "a".repeat(2040) })],
    ["p256dh 80", sub({}, { p256dh: p(80) })],
    ["p256dh 100", sub({}, { p256dh: p(100) })],
    ["auth 16", sub({}, { auth: a(16) })],
    ["auth 32", sub({}, { auth: a(32) })],
    ["expirationTime 123.5", sub({ expirationTime: 123.5 })],
  ];
  for (const [label, body] of valid) {
    dbReset();
    const reply = await ownerSend(request, "PUT", body);
    expect(reply.status, label).toBe(200);
    expect(heldEndpoints(), label).toEqual([body.endpoint]);
  }

  dbReset();
  const invalid: Array<[string, unknown]> = [
    ["endpoint https://", sub({ endpoint: "https://" })],
    ["endpoint of 2049", sub({ endpoint: "https://" + "a".repeat(2041) })],
    ["endpoint http", sub({ endpoint: "http://push.example.test/x" })],
    ["endpoint with a space", sub({ endpoint: "https://push.example.test/a b" })],
    ["p256dh 79", sub({}, { p256dh: p(79) })],
    ["p256dh 101", sub({}, { p256dh: p(101) })],
    ["auth 15", sub({}, { auth: a(15) })],
    ["auth 33", sub({}, { auth: a(33) })],
    ["extra top-level key", { ...SUB_A, x: 1 }],
    ["extra keys key", sub({}, { z: "zzzz" })],
    ["endpoint number", sub({ endpoint: 5 })],
    ["keys null", { ...SUB_A, keys: null }],
    ["expirationTime soon", sub({ expirationTime: "soon" })],
  ];
  for (const [label, body] of invalid) {
    const reply = await ownerSend(request, "PUT", body);
    expect(reply.status, label).toBe(400);
    expect(reply.json, label).toEqual({ error: "invalid" });
    expect(heldEndpoints(), label).toEqual([]);
  }
  const rawReply = await send(request, await ownerCookie(), "PUT", API, undefined, "not json");
  expect(rawReply.status).toBe(400);
  expect(rawReply.json).toEqual({ error: "invalid" });
  expect(heldEndpoints()).toEqual([]);

  const badEndpoints: unknown[] = [
    { endpoint: "https://" },
    { endpoint: "https://" + "a".repeat(2041) },
    { endpoint: "https://a", extra: 1 },
  ];
  for (const method of ["POST", "DELETE"]) {
    for (const body of badEndpoints) {
      const reply = await ownerSend(request, method, body);
      expect(reply.status, method + JSON.stringify(body).slice(0, 40)).toBe(400);
      expect(reply.json).toEqual({ error: "invalid" });
      expect(heldEndpoints()).toEqual([]);
    }
    for (const endpoint of ["https://" + "a".repeat(2040), "https://a"]) {
      const reply = await ownerSend(request, method, { endpoint });
      expect(reply.status, method + " " + endpoint.length).toBe(200);
    }
  }
});

test("E2E-03: every method refuses a visitor and another account before the body and the database", async ({ request }) => {
  const owner = await ownerCookie();
  const put = await send(request, owner, "PUT", API, SUB_A);
  expect(put.status).toBe(200);
  const before = readDbFile();

  const cookies: Array<[string | null, number, string]> = [
    [null, 401, "not-signed-in"],
    [await otherCookie(), 403, "not-allowed"],
  ];
  const bodies: Array<[string, unknown, string | undefined]> = [
    ["valid", { endpoint: SUB_A.endpoint }, undefined],
    ["raw", undefined, "not json"],
  ];
  for (const method of ["GET", "POST", "PUT", "DELETE"]) {
    for (const [flag, set, unset] of [
      ["unreachable", dbBreak, () => dbUnsetFlag("unreachable")],
      ["remindersUnreachable", dbMark, () => dbUnsetFlag("remindersUnreachable")],
    ] as Array<[string, () => void, () => void]>) {
      for (const withFlag of [false, true]) {
        if (withFlag) set();
        for (const [cookie, status, error] of cookies) {
          for (const [kind, data, raw] of bodies) {
            const body = method === "PUT" && kind === "valid" ? SUB_B : data;
            const reply = await send(request, cookie, method, API, body, raw);
            const label = [method, flag, withFlag, cookie === null ? "visitor" : "other", kind].join(" ");
            expect(reply.status, label).toBe(status);
            expect(reply.json, label).toEqual({ error });
          }
        }
        if (withFlag) unset();
      }
    }
  }
  expect(readDbFile()).toEqual(before);
});

test("E2E-04: the key rule, the failing storage and the order of checks in turnOn", async ({ request }) => {
  expect(publicKeyOf(undefined)).toBeNull();
  expect(publicKeyOf("")).toBeNull();
  expect(publicKeyOf("  ")).toBeNull();
  expect(publicKeyOf("B" + "p".repeat(85))).toBeNull();
  expect(publicKeyOf("B" + "p".repeat(87))).toBeNull();
  expect(publicKeyOf("C" + "p".repeat(86))).toBeNull();
  expect(publicKeyOf("B" + "p".repeat(85) + "+")).toBeNull();
  expect(publicKeyOf(" " + KEY + " ")).toBe(KEY);
  expect(publicKeyOf(KEY)).toBe(KEY);
  expect(checkEndpointBody({ endpoint: "https://a" })).toBe("https://a");
  expect(checkEndpointBody({ endpoint: "https://a", x: 1 })).toBeNull();
  expect(checkSubscription(SUB_A)).not.toBeNull();

  const body = { endpoint: SUB_A.endpoint };
  for (const flag of ["remindersUnreachable", "unreachable"]) {
    dbSetFlag(flag);
    for (const method of ["POST", "PUT", "DELETE"]) {
      const reply = await ownerSend(request, method, method === "PUT" ? SUB_A : body);
      expect(reply.status, flag + " " + method).toBe(503);
      expect(reply.json, flag + " " + method).toEqual({ error: "unavailable" });
    }
    const get = await ownerSend(request, "GET");
    expect(get.status, flag + " GET").toBe(200);
    expect((get.json as { configured: boolean }).configured, flag + " GET").toBe(true);
    dbUnsetFlag(flag);
  }

  const text = readSource("src/lib/server/reminderStore.ts");
  const start = text.indexOf("async turnOn(");
  expect(start).toBeGreaterThan(-1);
  const next = text.indexOf("async ", start + "async turnOn(".length);
  const turnOn = text.slice(start, next === -1 ? undefined : next);
  const notConfigured = turnOn.indexOf("not-configured");
  const runs = turnOn.indexOf("runReminders(");
  expect(notConfigured).toBeGreaterThan(-1);
  expect(runs).toBeGreaterThan(-1);
  expect(notConfigured).toBeLessThan(runs);
});
