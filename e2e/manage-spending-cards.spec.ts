import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "serial" });
// The tests of this file share one stand-in database file, so every test starts with dbReset().

const STAND_IN_PREFIX = "stand-in:";
const afterPrefix = (value: string): string => (value.startsWith(STAND_IN_PREFIX) ? value.slice(STAND_IN_PREFIX.length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");

const API = "/api/admin/subscriptions/cards/";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const NIL = "00000000-0000-4000-8000-000000000000";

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
function dbSeedCards(cards: Array<{ id: string; name: string; currency: string }>): void {
  const content = readDbFile();
  content.spending_cards = cards.map((c) => ({ ...c, key: c.name.trim().toLowerCase() }));
  writeDbFile(content);
}
const dbCards = (): Array<{ name: string; currency: string }> =>
  (readDbFile().spending_cards ?? []) as Array<{ name: string; currency: string }>;

// Leave no switch behind.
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

type Card = { id: string; name: string; currency: string };
const cardOf = (reply: Reply): Card => (reply.json as { card: Card }).card;
const cardsOf = (reply: Reply): Card[] => (reply.json as { cards: Card[] }).cards;
const code = (reply: Reply): unknown => (reply.json as { error?: unknown } | null)?.error;

test("E2E-07: a card that breaks a rule is refused with one code and nothing else changes", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const post = (data?: unknown, raw?: string): Promise<Reply> => send(request, owner, "POST", API, data, raw);
  const put = (query: string, data: unknown): Promise<Reply> => send(request, owner, "PUT", API + query, data);
  const A60 = "A".repeat(60);

  const named: Array<[unknown, string]> = [
    [{ name: "", currency: "SGD" }, "name-required"],
    [{ name: "   ", currency: "SGD" }, "name-required"],
    [{ name: "A".repeat(61), currency: "SGD" }, "name-too-long"],
    [{ name: "a\u0000b", currency: "SGD" }, "name-bad-character"],
    [{ name: "Cash", currency: "SGD" }, "name-reserved"],
    [{ name: " cash ", currency: "SGD" }, "name-reserved"],
    [{ name: "X", currency: "CHF" }, "currency-invalid"],
    [{ name: "X", currency: "sgd" }, "currency-invalid"],
    [{ name: "", currency: "CHF" }, "name-required"],
  ];
  for (const [body, expected] of named) {
    const r = await post(body);
    expect([r.status, code(r)]).toEqual([400, expected]);
  }
  const bad: Array<[unknown, string?]> = [
    [{ name: "X" }],
    [{ name: "X", currency: "SGD", extra: 1 }],
    [{ name: 5, currency: "SGD" }],
    [{ name: "X", currency: 5 }],
    [[]],
    [undefined, "not json"],
  ];
  for (const [body, raw] of bad) {
    const r = await post(body, raw);
    expect([r.status, code(r)]).toEqual([400, "invalid"]);
  }

  let r = await post({ name: A60, currency: "SGD" });
  expect(r.status).toBe(200);
  const a = cardOf(r);
  expect(a.id).toMatch(UUID);
  expect(a).toEqual({ id: a.id, name: A60, currency: "SGD" });
  r = await post({ name: "Everyday Visa", currency: "SGD" });
  expect(r.status).toBe(200);
  const b = cardOf(r);
  for (const name of ["everyday visa", "  EVERYDAY VISA  "]) {
    r = await post({ name, currency: "USD" });
    expect([r.status, code(r)]).toEqual([409, "duplicate"]);
  }

  r = await put(`?id=${b.id}`, { name: "Groceries Visa" });
  expect([r.status, cardOf(r).name, cardOf(r).currency]).toEqual([200, "Groceries Visa", "SGD"]);
  for (const body of [{ name: "Groceries Visa", currency: "USD" }, {}]) {
    r = await put(`?id=${b.id}`, body);
    expect([r.status, code(r)]).toEqual([400, "invalid"]);
  }
  r = await put(`?id=${b.id}`, { name: "A".repeat(61) });
  expect([r.status, code(r)]).toEqual([400, "name-too-long"]);
  r = await put(`?id=${b.id}`, { name: "Cash" });
  expect([r.status, code(r)]).toEqual([400, "name-reserved"]);
  r = await put(`?id=${b.id}`, { name: "GROCERIES VISA" });
  expect([r.status, cardOf(r).name]).toEqual([200, "GROCERIES VISA"]);
  r = await put(`?id=${b.id}`, { name: A60 });
  expect([r.status, code(r)]).toEqual([409, "duplicate"]);
  r = await put(`?id=${NIL}`, { name: "Zed" });
  expect([r.status, code(r)]).toEqual([404, "not-found"]);
  r = await put("?id=bad%20id", { name: "Zed" });
  expect([r.status, code(r)]).toEqual([400, "invalid"]);
  r = await put("", { name: "Zed" });
  expect([r.status, code(r)]).toEqual([400, "invalid"]);

  r = await send(request, owner, "DELETE", `${API}?id=${NIL}`);
  expect([r.status, code(r)]).toEqual([404, "not-found"]);
  r = await send(request, owner, "DELETE", `${API}?id=bad%20id`);
  expect([r.status, code(r)]).toEqual([400, "invalid"]);
  r = await send(request, owner, "DELETE", API);
  expect([r.status, code(r)]).toEqual([400, "invalid"]);

  r = await send(request, owner, "GET", API);
  expect(r.status).toBe(200);
  expect(cardsOf(r).map((c) => [c.name, c.currency])).toEqual([
    [A60, "SGD"],
    ["GROCERIES VISA", "SGD"],
  ]);
});

test("E2E-08: the owner check answers before any database call", async ({ request }) => {
  dbReset();
  const id = "11111111-1111-4111-8111-111111111111";
  dbSeedCards([{ id, name: "Everyday Visa", currency: "SGD" }]);
  dbSetFlag("unreachable");
  dbSetFlag("spendingUnreachable");
  const calls: Array<[string, string, unknown?]> = [
    ["GET", API],
    ["POST", API, { name: "X", currency: "SGD" }],
    ["PUT", `${API}?id=${id}`, { name: "Y" }],
    ["DELETE", `${API}?id=${id}`],
  ];
  for (const [method, url, data] of calls) {
    const none = await send(request, null, method, url, data);
    expect([none.status, none.json]).toEqual([401, { error: "not-signed-in" }]);
    const other = await send(request, await otherCookie(), method, url, data);
    expect([other.status, other.json]).toEqual([403, { error: "not-allowed" }]);
  }
  dbUnsetFlag("unreachable");
  dbUnsetFlag("spendingUnreachable");
  expect(dbCards().map((c) => [c.name, c.currency])).toEqual([["Everyday Visa", "SGD"]]);
});

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

test("E2E-10: the cards table is private and the new server files touch nothing else", () => {
  const root = process.cwd();
  const read = (p: string): string => fs.readFileSync(path.join(root, p), "utf8");
  const migrationPath = "supabase/migrations/20261215010000_spending_cards.sql";
  const sqlPath = "src/lib/server/spendingSql.ts";
  const storePath = "src/lib/server/spendingStore.ts";
  const routePath = "src/app/api/admin/subscriptions/cards/route.ts";
  const migration = read(migrationPath);
  const sql = read(sqlPath);
  const store = read(storePath);
  const route = read(routePath);

  expect(migration).toContain("create table if not exists spending_cards");
  expect(migration).toContain("alter table spending_cards enable row level security");
  const code = migration
    .split("\n")
    .filter((line) => !line.trim().startsWith("--"))
    .join("\n")
    .toLowerCase();
  for (const word of ["insert", "delete from", "drop ", "truncate"]) expect(code).not.toContain(word);

  const squash = (s: string): string => s.replace(/\s+/g, " ").trim();
  const block = /SPENDING_SCHEMA_STATEMENTS[^=]*=\s*\[([\s\S]*?)\];/.exec(sql);
  expect(block, "SPENDING_SCHEMA_STATEMENTS is a plain array").not.toBeNull();
  const statements = [...(block as RegExpExecArray)[1].matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => squash(m[1]));
  expect(statements).toHaveLength(3);
  const flatMigration = squash(migration);
  for (const statement of statements) expect(flatMigration).toContain(statement);

  for (const [file, text] of [[sqlPath, sql], [storePath, store], [routePath, route]] as const) {
    for (const bad of ["fetch(", "process.env", "embedding", "answer", "publish"]) {
      expect(text, `${file} must not contain ${bad}`).not.toContain(bad);
    }
    if (file !== routePath) expect(text, `${file} must not contain @/lib/auth`).not.toContain("@/lib/auth");
  }
  const serverImports = [...route.matchAll(/from\s+"@\/lib\/server\/([^"]+)"/g)].map((m) => m[1]).sort();
  expect(serverImports).toEqual(["adminRoute", "spendingStore"]);

  const holders = walk(path.join(root, "src"))
    .filter((f) => fs.readFileSync(f, "utf8").includes("spending_cards"))
    .map((f) => path.relative(root, f).split(path.sep).join("/"))
    .sort();
  expect(holders).toEqual([sqlPath, storePath]);
});

test("E2E-13: the list and every reply are in the owner-only shape and never cached", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  let r = await send(request, owner, "GET", API);
  expect(r.status).toBe(200);
  expect(r.json).toEqual({ cards: [] });
  expect(r.headers["cache-control"] ?? "").toContain("no-store");
  for (const [name, currency] of [["Zed Card", "SGD"], ["Alpha Card", "USD"], ["Mid Card", "JPY"]]) {
    r = await send(request, owner, "POST", API, { name, currency });
    expect(r.status).toBe(200);
    expect(Object.keys(r.json as object)).toEqual(["card"]);
    expect(Object.keys(cardOf(r))).toEqual(["id", "name", "currency"]);
    expect(cardOf(r).id).toMatch(UUID);
    expect(r.headers["cache-control"] ?? "").toContain("no-store");
  }
  r = await send(request, owner, "GET", API);
  expect(cardsOf(r).map((c) => c.name)).toEqual(["Zed Card", "Alpha Card", "Mid Card"]);
});

test("E2E-14: Cash is never a stored card, so no request can name it", async ({ request }) => {
  dbReset();
  dbSeedCards([{ id: "11111111-1111-4111-8111-111111111111", name: "Everyday Visa", currency: "SGD" }]);
  const owner = await ownerCookie();
  for (const [method, url, data] of [
    ["DELETE", `${API}?id=cash`, undefined],
    ["PUT", `${API}?id=cash`, { name: "Other" }],
    ["DELETE", `${API}?id=CASH`, undefined],
  ] as Array<[string, string, unknown]>) {
    const r = await send(request, owner, method, url, data);
    expect([r.status, r.json]).toEqual([400, { error: "invalid" }]);
  }
  expect(dbCards().map((c) => c.name)).toEqual(["Everyday Visa"]);
});

test("E2E-16: a repeated add is a duplicate and a repeated delete is not-found", async ({ request }) => {
  dbReset();
  const owner = await ownerCookie();
  const adds = await Promise.all([
    send(request, owner, "POST", API, { name: "Same Card", currency: "SGD" }),
    send(request, owner, "POST", API, { name: "Same Card", currency: "SGD" }),
  ]);
  expect(adds.map((r) => r.status).sort()).toEqual([200, 409]);
  expect(adds.find((r) => r.status === 409)?.json).toEqual({ error: "duplicate" });
  let r = await send(request, owner, "GET", API);
  const list = cardsOf(r);
  expect(list.map((c) => c.name)).toEqual(["Same Card"]);
  const dels = await Promise.all([
    send(request, owner, "DELETE", `${API}?id=${list[0].id}`),
    send(request, owner, "DELETE", `${API}?id=${list[0].id}`),
  ]);
  expect(dels.map((d) => d.status).sort()).toEqual([200, 404]);
  r = await send(request, owner, "GET", API);
  expect(r.json).toEqual({ cards: [] });
});
