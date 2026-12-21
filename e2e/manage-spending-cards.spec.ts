import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { toTheme } from "./support/theme";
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
  expect(statements.length).toBeGreaterThanOrEqual(3);
  const flatMigration = squash(migration);
  for (const statement of statements.slice(0, 3)) expect(flatMigration).toContain(statement);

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

// ---- Browser rows (Step 2) ----

const PANEL = "/bright-warm-greenhouse/";
const SUBS_API = "/api/admin/subscriptions/";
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
const areaOf = (page: Page): Locator => page.getByRole("group", { name: "Spending cards", exact: true });
const cardList = (page: Page): Locator => areaOf(page).getByRole("list", { name: "All spending cards", exact: true });
const items = (page: Page): Locator => cardList(page).getByRole("listitem");
const subsList = (page: Page): Locator => page.getByRole("list", { name: "Subscriptions", exact: true });
const newForm = (page: Page): Locator => page.getByRole("dialog", { name: "Add card", exact: true }).getByRole("form", { name: "New card form", exact: true });
const renameForm = (page: Page): Locator => page.getByRole("dialog", { name: "Rename card", exact: true }).getByRole("form", { name: "Rename card form", exact: true });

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
async function seedCard(request: APIRequestContext, owner: string, name: string, currency: string): Promise<Card> {
  const r = await send(request, owner, "POST", API, { name, currency });
  expect([r.status, name]).toEqual([200, name]);
  return cardOf(r);
}
const SPOTIFY = { name: "Spotify", price: 10, currency: "SGD", period: "monthly", day: 5, month: null };

async function fillNew(page: Page, name: string, currency: string): Promise<void> {
  const form = newForm(page);
  await form.getByLabel("Card name", { exact: true }).fill(name);
  await form.getByLabel("Currency", { exact: true }).selectOption(currency);
  await btn(page.getByRole("dialog"), "Save card").click();
}
const rowTexts = async (page: Page): Promise<string[]> =>
  (await items(page).allTextContents()).map((t) => t.replace(/\s+/g, " ").trim());

test("E2E-01: a new card is added with its currency and stays after a reload", async ({ browser }) => {
  for (const [name, currency] of [["Everyday Visa", "SGD"], ["Travel Amex", "USD"], ["Tokyo Card", "JPY"]]) {
    dbReset();
    const { context, page } = await newOwnerContext(browser, 1280);
    await openDesk(page);
    await btn(areaOf(page), "Add card").click();
    await fillNew(page, name, currency);
    await expect(areaOf(page)).toContainText("Card added");
    await expect(items(page)).toHaveCount(2);
    await expect(items(page).nth(0)).toHaveText("Cash");
    await expect(items(page).nth(0).getByRole("button")).toHaveCount(0);
    await expect(items(page).nth(1)).toContainText(name);
    await expect(items(page).nth(1).getByText(currency, { exact: true })).toBeVisible();
    await page.reload();
    await btn(adminMenu(page), "Subscriptions").click();
    await expect(items(page)).toHaveCount(2);
    await expect(items(page).nth(1)).toContainText(name);
    await expect(items(page).nth(1).getByText(currency, { exact: true })).toBeVisible();
    expect(dbCards().map((c) => [c.name, c.currency])).toEqual([[name, currency]]);
    await context.close();
  }
});

test("E2E-02: Cash is always the first row with no button, and each card has Rename and Delete", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await expect(items(page)).toHaveCount(1);
  await expect(items(page).first()).toHaveText("Cash");
  await expect(items(page).first().getByRole("button")).toHaveCount(0);
  await expect(areaOf(page)).toContainText("No cards yet");
  await expect(btn(areaOf(page), "Add card")).toBeVisible();
  await seedCard(request, owner, "Everyday Visa", "SGD");
  await page.reload();
  await btn(adminMenu(page), "Subscriptions").click();
  await expect(items(page)).toHaveCount(2);
  await expect(items(page).first().getByRole("button")).toHaveCount(0);
  await expect(items(page).nth(1)).toContainText("Everyday Visa");
  await expect(items(page).nth(1)).toContainText("SGD");
  await expect(btn(items(page).nth(1), "Rename card Everyday Visa")).toBeVisible();
  await expect(btn(items(page).nth(1), "Delete card Everyday Visa")).toBeVisible();
  await expect(btn(page, "Rename card Cash")).toHaveCount(0);
  await expect(btn(page, "Delete card Cash")).toHaveCount(0);
  await context.close();
});

test("E2E-03: a card is renamed, keeping its currency", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  await seedCard(request, owner, "Everyday Visa", "SGD");
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await btn(areaOf(page), "Rename card Everyday Visa").click();
  const form = renameForm(page);
  await expect(form.getByLabel("Card name", { exact: true })).toHaveValue("Everyday Visa");
  await expect(form.getByLabel("Currency", { exact: true })).toHaveCount(0);
  await form.getByLabel("Card name", { exact: true }).fill("Groceries Visa");
  await btn(page.getByRole("dialog"), "Save card").click();
  await expect(areaOf(page)).toContainText("Card saved");
  await expect(items(page).nth(1)).toContainText("Groceries Visa");
  await expect(items(page).nth(1)).toContainText("SGD");
  expect((await rowTexts(page)).some((t) => t.includes("Everyday Visa"))).toBe(false);
  await page.reload();
  await btn(adminMenu(page), "Subscriptions").click();
  await expect(items(page).nth(1)).toContainText("Groceries Visa");
  expect((await rowTexts(page)).some((t) => t.includes("Everyday Visa"))).toBe(false);
  expect(dbCards().map((c) => [c.name, c.currency])).toEqual([["Groceries Visa", "SGD"]]);
  await context.close();
});

test("E2E-04: a confirmed delete removes the card", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  await seedCard(request, owner, "Everyday Visa", "SGD");
  await seedCard(request, owner, "Travel Amex", "USD");
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await btn(areaOf(page), "Delete card Everyday Visa").click();
  const confirm = areaOf(page).getByRole("group", { name: "Confirm card delete", exact: true });
  await expect(confirm.locator("p")).toHaveText('Delete the card "Everyday Visa"? Its monthly amounts will be removed. This cannot be undone.');
  await btn(confirm, "Confirm delete card").click();
  await expect(areaOf(page)).toContainText("Card deleted");
  await expect(items(page)).toHaveCount(2);
  await expect(items(page).nth(0)).toHaveText("Cash");
  await expect(items(page).nth(1)).toContainText("Travel Amex");
  await expect(items(page).nth(1)).toContainText("USD");
  await page.reload();
  await btn(adminMenu(page), "Subscriptions").click();
  await expect(items(page)).toHaveCount(2);
  expect(dbCards().map((c) => c.name)).toEqual(["Travel Amex"]);
  await context.close();
});

test("E2E-05: Cancel on the delete question keeps the card", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  await seedCard(request, owner, "Everyday Visa", "SGD");
  await seedCard(request, owner, "Travel Amex", "USD");
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await btn(areaOf(page), "Delete card Everyday Visa").click();
  const confirm = areaOf(page).getByRole("group", { name: "Confirm card delete", exact: true });
  await btn(confirm, "Cancel").click();
  await expect(areaOf(page).getByRole("group", { name: "Confirm card delete", exact: true })).toHaveCount(0);
  await expect(items(page)).toHaveCount(3);
  await expect(items(page).nth(1)).toContainText("Everyday Visa");
  await expect(items(page).nth(1)).toContainText("SGD");
  await expect(items(page).nth(2)).toContainText("Travel Amex");
  await expect(items(page).nth(2)).toContainText("USD");
  await page.reload();
  await btn(adminMenu(page), "Subscriptions").click();
  await expect(items(page)).toHaveCount(3);
  expect(dbCards()).toHaveLength(2);
  await context.close();
});

test("E2E-06: a name that breaks a rule shows its message and saves nothing", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  await seedCard(request, owner, "Everyday Visa", "SGD");
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await btn(areaOf(page), "Add card").click();
  const cases: Array<[string, string, string]> = [
    ["", "SGD", "Give the card a name."],
    ["   ", "SGD", "Give the card a name."],
    ["A".repeat(61), "SGD", "A card name can be at most 60 characters."],
    ["everyday visa", "USD", "A card with that name already exists."],
    ["CASH", "SGD", "Cash is always listed; use another name."],
  ];
  for (const [name, currency, message] of cases) {
    await fillNew(page, name, currency);
    await expect(page.getByRole("dialog").getByRole("alert")).toHaveText(message);
    await expect(newForm(page).getByLabel("Card name", { exact: true })).toHaveValue(name);
    await expect(newForm(page).getByLabel("Currency", { exact: true })).toHaveValue(currency);
  }
  await page.reload();
  await btn(adminMenu(page), "Subscriptions").click();
  await expect(items(page)).toHaveCount(2);
  await expect(items(page).nth(0)).toHaveText("Cash");
  await expect(items(page).nth(1)).toContainText("Everyday Visa");
  expect(dbCards()).toHaveLength(1);
  await context.close();
});

test("E2E-09 [guard]: a card is on no public page, not in search, the Overview or the menu", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const card = await seedCard(request, owner, "Hidden-Card-Zq", "JPY");
  for (const url of ["/", "/blog/", "/rss.xml", "/sitemap.xml"]) {
    const r = await send(request, null, "GET", url);
    expect(r.text, url).not.toContain("Hidden-Card-Zq");
  }
  expect((await send(request, owner, "GET", "/api/admin/publish/status/")).text).not.toContain("Hidden-Card-Zq");
  const { context, page } = await newOwnerContext(browser, 1280);
  await page.goto(PANEL);
  await page.waitForLoadState("networkidle");
  expect(await page.locator("body").innerText()).not.toContain("Hidden-Card-Zq");
  const withCard = await adminMenu(page).innerText();
  const search = page.getByRole("combobox", { name: "Search entries", exact: true });
  await search.fill("Hidden-Card-Zq");
  await expect(page.getByRole("option")).toHaveCount(0);
  expect((await send(request, owner, "DELETE", `${API}?id=${card.id}`)).status).toBe(200);
  await page.goto(PANEL);
  await page.waitForLoadState("networkidle");
  expect(await adminMenu(page).innerText()).toBe(withCard);
  await context.close();
});

test("E2E-11: a card that cannot be saved shows the message and keeps the typed values", async ({ browser }) => {
  dbReset();
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await expect(items(page)).toHaveCount(1);
  await btn(areaOf(page), "Add card").click();
  dbSetFlag("spendingUnreachable");
  await fillNew(page, "Travel Amex", "USD");
  await expect(page.getByRole("dialog").getByRole("alert")).toHaveText("The card could not be saved.");
  await expect(newForm(page).getByLabel("Card name", { exact: true })).toHaveValue("Travel Amex");
  await expect(newForm(page).getByLabel("Currency", { exact: true })).toHaveValue("USD");
  await expect(items(page)).toHaveCount(1);
  await expect(items(page).first()).toHaveText("Cash");
  dbUnsetFlag("spendingUnreachable");
  expect(dbCards()).toHaveLength(0);
  await page.reload();
  await btn(adminMenu(page), "Subscriptions").click();
  await expect(items(page)).toHaveCount(1);
  await context.close();
});

test("E2E-12: on a phone nothing overflows in either theme", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const long = "W".repeat(60);
  for (const [n, c] of [["Card One", "SGD"], ["Card Two", "USD"], ["Card Three", "EUR"], ["Card Four", "GBP"], ["Card Five", "MYR"], [long, "AUD"]]) {
    await seedCard(request, owner, n, c);
  }
  const { context, page } = await newOwnerContext(browser, 375, 800);
  await openPhone(page);
  const noOverflow = async (): Promise<void> => {
    const flags = await page.evaluate(() => {
      const sec = document.querySelector('section[aria-label="Subscriptions section"]');
      return [document.documentElement.scrollWidth <= document.documentElement.clientWidth, sec ? sec.scrollWidth <= sec.clientWidth : false];
    });
    expect(flags).toEqual([true, true]);
  };
  const inside = async (button: Locator): Promise<void> => {
    await button.scrollIntoViewIfNeeded();
    const box = await button.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(375);
    await expect(button).toBeEnabled();
  };
  const names = ["Card One", "Card Two", "Card Three", "Card Four", "Card Five", long];
  for (const theme of ["light", "dark"] as const) {
    await toTheme(page, theme);
    await expect(items(page)).toHaveCount(7);
    await noOverflow();
    for (const n of names) {
      await inside(btn(areaOf(page), "Rename card " + n));
      await inside(btn(areaOf(page), "Delete card " + n));
    }
    await btn(areaOf(page), "Delete card " + long).click();
    const confirm = areaOf(page).getByRole("group", { name: "Confirm card delete", exact: true });
    await expect(confirm).toBeVisible();
    await noOverflow();
    await inside(btn(confirm, "Cancel"));
    await inside(btn(confirm, "Confirm delete card"));
    await btn(confirm, "Cancel").click();
  }
  await context.close();
});

test("E2E-15: a card deleted elsewhere is reported and the list is read again", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const card = await seedCard(request, owner, "Everyday Visa", "SGD");
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await expect(items(page)).toHaveCount(2);
  expect((await send(request, owner, "DELETE", `${API}?id=${card.id}`)).status).toBe(200);
  await btn(areaOf(page), "Delete card Everyday Visa").click();
  await btn(areaOf(page), "Confirm delete card").click();
  await expect(areaOf(page).getByRole("alert")).toHaveText('The card "Everyday Visa" was already removed.');
  await expect(areaOf(page).getByRole("group", { name: "Confirm card delete", exact: true })).toHaveCount(0);
  await expect(items(page)).toHaveCount(1);
  expect(dbCards()).toHaveLength(0);
  await context.close();
});

test("E2E-17: cards that cannot be read leave the subscriptions working", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  expect((await send(request, owner, "POST", SUBS_API, SPOTIFY)).status).toBe(200);
  dbSetFlag("spendingUnreachable");
  const { context, page } = await newOwnerContext(browser, 1280);
  await page.goto(PANEL);
  await btn(adminMenu(page), "Subscriptions").click();
  await expect(areaOf(page).getByRole("alert")).toHaveText("The cards could not be loaded.");
  await expect(btn(areaOf(page), "Add card")).toHaveCount(0);
  await expect(areaOf(page)).not.toContainText("Cash");
  await expect(areaOf(page)).not.toContainText("No cards yet");
  await expect(subsList(page).getByRole("listitem")).toHaveCount(1);
  await expect(subsList(page).getByRole("heading", { name: "Spotify" })).toBeVisible();
  await context.close();
});

test("E2E-18: adding a card changes nothing in the subscriptions list or totals", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  expect((await send(request, owner, "POST", SUBS_API, SPOTIFY)).status).toBe(200);
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  const totals = page.getByRole("list", { name: "Monthly totals", exact: true });
  await expect(subsList(page).getByRole("listitem")).toHaveCount(1);
  // wait for the payment label to load, so the first read is of the settled list, not one still loading
  await expect(subsList(page)).toContainText("Payment: Not set");
  const listBefore = await subsList(page).innerText();
  const totalsBefore = await totals.innerText();
  await btn(areaOf(page), "Add card").click();
  await fillNew(page, "Everyday Visa", "SGD");
  await expect(areaOf(page)).toContainText("Card added");
  expect(await subsList(page).innerText()).toBe(listBefore);
  expect(await totals.innerText()).toBe(totalsBefore);
  await expect(subsList(page).getByRole("listitem")).toHaveCount(1);
  await context.close();
});

test("E2E-19: a rename or add onto an existing name is refused, also when only the server knows it", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  await seedCard(request, owner, "Everyday Visa", "SGD");
  await seedCard(request, owner, "Travel Amex", "USD");
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await btn(areaOf(page), "Rename card Everyday Visa").click();
  const form = renameForm(page);
  await form.getByLabel("Card name", { exact: true }).fill("travel amex");
  await btn(page.getByRole("dialog"), "Save card").click();
  await expect(page.getByRole("dialog").getByRole("alert")).toHaveText("A card with that name already exists.");
  await expect(form.getByLabel("Card name", { exact: true })).toHaveValue("travel amex");
  await page.reload();
  await btn(adminMenu(page), "Subscriptions").click();
  await expect(items(page)).toHaveCount(3);
  const rows = await rowTexts(page);
  expect(rows).toHaveLength(3);
  expect(rows[0]).toBe("Cash");
  expect(rows[1]).toMatch(/^Everyday Visa\s*SGD$/);
  expect(rows[2]).toMatch(/^Travel Amex\s*USD$/);
  await btn(areaOf(page), "Add card").click();
  await seedCard(request, owner, "Late Card", "EUR");
  await fillNew(page, "late card", "SGD");
  await expect(page.getByRole("dialog").getByRole("alert")).toHaveText("A card with that name already exists.");
  await expect(newForm(page).getByLabel("Card name", { exact: true })).toHaveValue("late card");
  await expect(newForm(page).getByLabel("Currency", { exact: true })).toHaveValue("SGD");
  await context.close();
});
