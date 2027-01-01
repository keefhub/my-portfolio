import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";
import { toTheme } from "./support/theme";

// Intent acceptance for docs/requirements/subscriptions-tracker-intent.md. Every test goes through the running app
// (the built site served by `next start` and the stand-in database, search, answer and push services of
// playwright.config.ts). Helpers are file-local copies of the ones in the slices' own specs.
//
// Intent lines (numbered in order):
//   5.1 owner-only before any database call   5.2 no data public / outside services   5.3 assistant never saves unapproved
//   5.4 removed only by confirmed delete       5.5 no mixing currencies                5.6 server refuses invalid values
//   5.7 reminder only 3 days before and on     5.8 one notification per day            5.9 no new dependency/setting/scheduler
//   5.10 375 px, both themes, tokens only
//   6.1 section for owner only  6.2 add + reload  6.3 change, confirmed delete  6.4 totals  6.5 soon mark  6.6 day 31
//   6.7 reminder names it  6.8 assistant proposals  6.9 no public page names it

test.describe.configure({ mode: "default" });

const STAND_IN_PREFIX = "stand-in:";
const afterPrefix = (value: string): string => (value.startsWith(STAND_IN_PREFIX) ? value.slice(STAND_IN_PREFIX.length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");
const EMBED_DIR = afterPrefix(process.env.DEEPINFRA_API_KEY ?? "");
const ANSWER_DIR = afterPrefix(process.env.ANTHROPIC_API_KEY ?? "");
const PUSH_DIR = afterPrefix(process.env.VAPID_PRIVATE_KEY ?? "");
const CRON_SECRET = process.env.CRON_SECRET ?? "";

const PANEL = "/bright-warm-greenhouse/";
const API = "/api/admin/subscriptions/";
const ASSISTANT = "/api/admin/assistant/";
const DAILY = "/api/admin/reminders/daily/";
const REMINDERS = "/api/admin/reminders/";
const COLUMNS = "/api/admin/tasks/columns/";
const TASKS = "/api/admin/tasks/";
const PUBLISH_STATUS = "/api/admin/publish/status/";
const PUBLIC_URLS = ["/", "/blog/", "/rss.xml", "/sitemap.xml", "/robots.txt"];
const GONE = "99999999-9999-4999-8999-999999999999";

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
const writeDbFile = (content: Record<string, unknown>): void => fs.writeFileSync(DB_FILE, JSON.stringify(content));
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
// "Now" for the whole stand-in: the time route's clock (the Subscriptions screen) and the daily reminder's clock.
function dbSetClock(iso: string): void {
  const content = readDbFile();
  content.taskFinishNow = iso;
  content.taskTimeNow = iso;
  writeDbFile(content);
}
const at = (day: string): string => day + "T04:00:00.000Z"; // noon in Singapore
const storedSubs = (): Array<Record<string, unknown>> => (readDbFile().subscriptions as Array<Record<string, unknown>> | undefined) ?? [];
const lastSent = (): unknown => readDbFile().reminder_last_sent_on;

function resetServices(): void {
  for (const dir of [EMBED_DIR, ANSWER_DIR, PUSH_DIR]) {
    expect(dir, "the test run sets the stand-in service settings").not.toBe("");
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
  }
}
function linesOf(file: string): unknown[] {
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, "utf8")
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as unknown);
}
const embedLines = (): unknown[] => linesOf(path.join(EMBED_DIR, "received.jsonl"));
const answerLines = (): { body: Record<string, unknown> }[] => linesOf(path.join(ANSWER_DIR, "received.jsonl")) as { body: Record<string, unknown> }[];
const pushLines = (): { endpoint: string; status: number; payload: { title: string; body: string; url: string } }[] =>
  linesOf(path.join(PUSH_DIR, "received.jsonl")) as { endpoint: string; status: number; payload: { title: string; body: string; url: string } }[];
const setAssistantReply = (value: unknown): void =>
  fs.writeFileSync(path.join(ANSWER_DIR, "assistant-reply"), typeof value === "string" ? value : JSON.stringify(value));

test.beforeEach(() => {
  dbReset();
  resetServices();
  dbSetClock("2026-12-12T02:00:00.000Z");
});
test.afterEach(() => {
  if (DB_FILE !== "" && fs.existsSync(DB_FILE)) {
    for (const key of ["taskFinishNow", "taskTimeNow", "unreachable", "subscriptionsUnreachable", "dailyReminderUnreachable"]) dbUnsetFlag(key);
  }
});

type Reply = { status: number; text: string; json: unknown; headers: Record<string, string> };
async function send(
  request: APIRequestContext,
  cookie: string | null,
  method: string,
  url: string,
  data?: unknown,
  extraHeaders: Record<string, string> = {},
): Promise<Reply> {
  const headers: Record<string, string> = { ...extraHeaders };
  if (cookie !== null) headers.cookie = cookie;
  let body: string | undefined;
  if (data !== undefined) {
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

type Body = { name: unknown; price: unknown; currency: unknown; period: unknown; day: unknown; month: unknown };
type Sub = { id: string; name: string; price: number; currency: string; period: string; day: number; month: number | null };
const body = (over: Partial<Body> = {}): Body => ({ name: "Netflix", price: 15.9, currency: "SGD", period: "monthly", day: 14, month: null, ...over });
const monthly = (name: string, day: number, price = 5, currency = "SGD"): Body => ({ name, price, currency, period: "monthly", day, month: null });
const yearly = (name: string, day: number, month: number, price = 120, currency = "SGD"): Body => ({ name, price, currency, period: "yearly", day, month });
const subsOf = (reply: Reply): Sub[] => (reply.json as { subscriptions: Sub[] }).subscriptions;
async function seed(request: APIRequestContext, owner: string, data: Body): Promise<string> {
  const reply = await send(request, owner, "POST", API, data);
  expect([reply.status, String(data.name)]).toEqual([200, String(data.name)]);
  return (reply.json as { subscription: { id: string } }).subscription.id;
}
const listSubs = async (request: APIRequestContext): Promise<Sub[]> => subsOf(await send(request, await ownerCookie(), "GET", API));

// ---- browser helpers ----
const baseUrlOf = (): string => String(test.info().project.use.baseURL ?? "http://localhost:3100");
async function newOwnerContext(browser: Browser, width: number, height = 800): Promise<{ context: BrowserContext; page: Page }> {
  const base = baseUrlOf();
  const context = await browser.newContext({ baseURL: base, viewport: { width, height } });
  const [name, ...rest] = (await ownerCookie()).split("=");
  await context.addCookies([{ name, value: rest.join("="), url: base }]);
  return { context, page: await context.newPage() };
}
const btn = (scope: Locator | Page, name: string): Locator => scope.getByRole("button", { name, exact: true });
const adminMenu = (page: Page): Locator => page.getByRole("navigation", { name: "Admin sections" });
const mainBar = (page: Page): Locator => page.getByRole("navigation", { name: "Main sections" });
const sheetOf = (page: Page): Locator => page.getByRole("dialog", { name: "All sections" });
const screenOf = (page: Page): Locator => page.locator('section[aria-label="Subscriptions section"]');
const itemsOf = (page: Page): Locator => page.getByRole("list", { name: "Subscriptions", exact: true }).getByRole("listitem");
const entryOf = (page: Page, name: string): Locator =>
  itemsOf(page).filter({ has: page.getByRole("heading", { name, level: 3, exact: true }) });
const field = (page: Page, label: string): Locator => page.getByRole("dialog").getByLabel(label, { exact: true });
const confirmGroup = (page: Page): Locator => screenOf(page).getByRole("group", { name: "Confirm delete" });
const totalsOf = async (page: Page): Promise<string[]> =>
  (await screenOf(page).getByRole("list", { name: "Monthly totals", exact: true }).getByRole("listitem").allTextContents()).map((t) => t.trim());
async function openDesk(page: Page): Promise<void> {
  await page.goto(PANEL);
  await btn(adminMenu(page), "Subscriptions").click();
  await expect(screenOf(page)).toBeVisible();
}
async function openPhone(page: Page): Promise<void> {
  await page.goto(PANEL);
  await btn(mainBar(page), "Menu").click();
  await btn(sheetOf(page), "Subscriptions").click();
  await expect(sheetOf(page)).toBeHidden();
}

// ---- reminder helpers ----
const SUB_A = { endpoint: "https://push.example.test/send/browser-a", expirationTime: null, keys: { p256dh: "B" + "p".repeat(86), auth: "a".repeat(22) } };
const SCHEDULER = (): Record<string, string> => ({ authorization: "Bearer " + CRON_SECRET });
async function sendWith(request: APIRequestContext, headers: Record<string, string>, method: string, url: string, data?: unknown): Promise<Reply> {
  const h = { ...headers };
  let payload: string | undefined;
  if (data !== undefined) {
    payload = JSON.stringify(data);
    h["content-type"] = "application/json";
  }
  const res = await request.fetch(url, { method, headers: h, data: payload, maxRedirects: 0 });
  const text = await res.text();
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status(), text, json, headers: res.headers() };
}
async function subscribeBrowser(request: APIRequestContext): Promise<void> {
  expect((await send(request, await ownerCookie(), "PUT", REMINDERS, SUB_A)).status).toBe(200);
}
const runDaily = (request: APIRequestContext): Promise<Reply> => sendWith(request, SCHEDULER(), "GET", DAILY);

// ---- assistant helpers ----
type Recorded = { method: string; path: string };
async function assistantPage(browser: Browser, viewport?: { width: number; height: number }): Promise<{ page: Page; requests: Recorded[]; close: () => Promise<void> }> {
  const base = baseUrlOf();
  const context = await browser.newContext({ baseURL: base, ...(viewport ? { viewport } : {}) });
  const [name, ...rest] = (await ownerCookie()).split("=");
  await context.addCookies([{ name, value: rest.join("="), url: base }]);
  const page = await context.newPage();
  const requests: Recorded[] = [];
  page.on("request", (r) => {
    const u = new URL(r.url());
    requests.push({ method: r.method(), path: u.pathname });
  });
  await page.goto(PANEL);
  await expect(page.getByRole("heading", { name: "Overview" }).first()).toBeVisible();
  return { page, requests, close: () => context.close() };
}
const logOf = (page: Page): Locator => page.getByRole("log", { name: "Assistant chat" });
const grp = (page: Page, name: string): Locator => page.getByRole("group", { name, exact: true });
async function sendInstruction(page: Page, text: string): Promise<void> {
  await page.getByRole("textbox", { name: "Instruction" }).fill(text);
  await page.getByRole("button", { name: "Send", exact: true }).click();
}
const writes = (requests: Recorded[]): string[] => requests.filter((r) => r.method !== "GET").map((r) => r.method + " " + r.path);
const subWrites = (requests: Recorded[]): string[] => writes(requests).filter((w) => w.endsWith(API));

// =====================================================================================================
// §6.1 and §5.1: the section and its data are the owner's alone
// =====================================================================================================

test("E2E-ACC-01: the owner sees Subscriptions in the menu and opens it; a visitor and another Google account see no menu entry and no data (§6.1)", async ({ browser, request }) => {
  const owner = await ownerCookie();
  await seed(request, owner, body({ name: "Netflix" }));

  const desk = await newOwnerContext(browser, 1280);
  await desk.page.goto(PANEL);
  await expect(btn(adminMenu(desk.page), "Subscriptions")).toBeVisible();
  await btn(adminMenu(desk.page), "Subscriptions").click();
  await expect(screenOf(desk.page)).toBeVisible();
  await expect(entryOf(desk.page, "Netflix")).toHaveCount(1);
  await desk.context.close();

  const phone = await newOwnerContext(browser, 375, 812);
  await phone.page.goto(PANEL);
  await btn(mainBar(phone.page), "Menu").click();
  await expect(sheetOf(phone.page).getByRole("navigation", { name: "Admin sections" }).getByRole("button", { name: /^Subscriptions/ })).toBeVisible();
  await phone.context.close();

  const base = baseUrlOf();
  const visitor = await browser.newContext({ baseURL: base });
  const visitorPage = await visitor.newPage();
  await visitorPage.goto(PANEL);
  await expect(visitorPage.getByText("Sign in with Google").first()).toBeVisible();
  await expect(visitorPage.getByRole("button", { name: "Subscriptions" })).toHaveCount(0);
  expect(await visitorPage.locator("body").innerText()).not.toContain("Netflix");
  await visitor.close();

  const stranger = await browser.newContext({ baseURL: base });
  await stranger.addCookies([{ name: SESSION_COOKIE, value: await tokenOf(OTHER()), url: base }]);
  const strangerPage = await stranger.newPage();
  await strangerPage.goto(PANEL);
  await expect(strangerPage.getByText("This account is not allowed to use the admin panel.").first()).toBeVisible();
  await expect(strangerPage.getByRole("button", { name: "Subscriptions" })).toHaveCount(0);
  expect(await strangerPage.locator("body").innerText()).not.toContain("Netflix");
  await stranger.close();
});

test("E2E-ACC-02: a request for subscriptions from a visitor or another Google account is refused before any database call and reveals nothing (§5.1)", async ({ request }) => {
  const owner = await ownerCookie();
  const other = await otherCookie();
  const id = await seed(request, owner, body({ name: "Netflix" }));

  const attempts = async (cookie: string | null, status: number, error: string): Promise<void> => {
    const replies = [
      await send(request, cookie, "GET", API),
      await send(request, cookie, "POST", API, body({ name: "Hacker" })),
      await send(request, cookie, "PUT", API + "?id=" + id, body({ name: "Hacker" })),
      await send(request, cookie, "DELETE", API + "?id=" + id),
      await send(request, cookie, "DELETE", API + "?id=not-an-id"),
      await send(request, cookie, "POST", ASSISTANT, { instruction: "Delete my Netflix subscription" }),
    ];
    for (const reply of replies) {
      expect([reply.status, reply.json]).toEqual([status, { error }]);
      for (const word of ["Netflix", "15.9", "Hacker"]) expect(reply.text).not.toContain(word);
    }
  };
  await attempts(null, 401, "not-signed-in");
  await attempts(other, 403, "not-allowed");
  // The same answers with the database broken prove the check ran before any database call.
  dbSetFlag("unreachable");
  await attempts(null, 401, "not-signed-in");
  await attempts(other, 403, "not-allowed");
  dbUnsetFlag("unreachable");
  dbSetFlag("subscriptionsUnreachable");
  await attempts(null, 401, "not-signed-in");
  await attempts(other, 403, "not-allowed");
  dbUnsetFlag("subscriptionsUnreachable");

  const kept = await listSubs(request);
  expect(kept.map((s) => s.name)).toEqual(["Netflix"]);
  expect(answerLines()).toHaveLength(0);
});

// =====================================================================================================
// §6.2 and §5.6: add, reload, and the server's refusals
// =====================================================================================================

test("E2E-ACC-03: the owner adds a subscription with name, price, currency, billing period and renewal day, and it is still there after a reload (§6.2)", async ({ browser }) => {
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await expect(screenOf(page).getByText("No subscriptions yet.")).toBeVisible();

  await btn(screenOf(page), "Add subscription").click();
  await field(page, "Name").fill("Spotify");
  await field(page, "Price").fill("11.50");
  await field(page, "Currency").selectOption("USD");
  await field(page, "Billing period").selectOption({ label: "Monthly" });
  await field(page, "Renewal day").fill("9");
  await btn(page.getByRole("dialog"), "Save subscription").click();
  await expect(screenOf(page).getByText("Subscription added")).toBeVisible();
  for (const text of ["Spotify", "USD 11.50", "Monthly", "Renews on day 9"]) await expect(entryOf(page, "Spotify")).toContainText(text);

  await btn(screenOf(page), "Add subscription").click();
  await field(page, "Name").fill("Domain");
  await field(page, "Price").fill("120");
  await field(page, "Currency").selectOption("EUR");
  await field(page, "Billing period").selectOption({ label: "Yearly" });
  await field(page, "Renewal month").selectOption({ label: "March" });
  await field(page, "Renewal day").fill("3");
  await btn(page.getByRole("dialog"), "Save subscription").click();
  await expect(entryOf(page, "Domain")).toHaveCount(1);
  for (const text of ["EUR 120.00", "Yearly", "Renews on 3 March"]) await expect(entryOf(page, "Domain")).toContainText(text);

  await page.reload();
  await btn(adminMenu(page), "Subscriptions").click();
  await expect(itemsOf(page)).toHaveCount(2);
  await expect(entryOf(page, "Spotify")).toContainText("USD 11.50");
  await expect(entryOf(page, "Domain")).toContainText("Renews on 3 March");
  expect(storedSubs()).toHaveLength(2);
  await context.close();

  // Still there for a second, fresh sign-in of the owner.
  const again = await newOwnerContext(browser, 1280);
  await openDesk(again.page);
  await expect(itemsOf(again.page)).toHaveCount(2);
  await again.context.close();
});

test("E2E-ACC-04: the server refuses a currency outside the seven, another billing period, a negative or missing price, an empty name and an invalid renewal day, and stores nothing (§5.6)", async ({ request }) => {
  const owner = await ownerCookie();
  const refused: Array<[string, Partial<Body>]> = [
    ["currency CHF", { currency: "CHF" }],
    ["currency lower case", { currency: "sgd" }],
    ["currency missing", { currency: null }],
    ["period weekly", { period: "weekly" }],
    ["period quarterly", { period: "quarterly" }],
    ["price negative", { price: -0.01 }],
    ["price missing", { price: null }],
    ["price text", { price: "10" }],
    ["name empty", { name: "" }],
    ["name blanks", { name: "   " }],
    ["name missing", { name: null }],
    ["day 0", { day: 0 }],
    ["day 32", { day: 32 }],
    ["day fraction", { day: 1.5 }],
    ["day missing", { day: null }],
    ["yearly without month", { period: "yearly", month: null }],
    ["yearly month 13", { period: "yearly", month: 13 }],
  ];
  for (const [label, over] of refused) {
    const reply = await send(request, owner, "POST", API, body(over));
    expect([label, reply.status], label).toEqual([label, 400]);
    expect(reply.json, label).toEqual({ error: expect.any(String) });
  }
  expect(await listSubs(request)).toEqual([]);

  // The same refusals when changing a stored one: the stored values stay.
  const id = await seed(request, owner, body({ name: "Netflix" }));
  for (const [label, over] of refused) {
    const reply = await send(request, owner, "PUT", API + "?id=" + id, body(over));
    expect([label, reply.status], label).toEqual([label, 400]);
  }
  expect(await listSubs(request)).toEqual([{ id, name: "Netflix", price: 15.9, currency: "SGD", period: "monthly", day: 14, month: null }]);

  // The seven currencies and both periods are accepted.
  for (const currency of ["SGD", "USD", "EUR", "GBP", "MYR", "AUD", "JPY"]) {
    expect((await send(request, owner, "POST", API, body({ name: "C-" + currency, currency }))).status, currency).toBe(200);
  }
  expect((await send(request, owner, "POST", API, body({ name: "Free", price: 0 }))).status).toBe(200);
});

test("E2E-ACC-05: a value the section refuses is shown with a message in the form, nothing is saved and what was typed stays (§5.6)", async ({ browser }) => {
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  let posts = 0;
  page.on("request", (r) => {
    if (r.method() === "POST" && new URL(r.url()).pathname === API) posts += 1;
  });
  await btn(screenOf(page), "Add subscription").click();
  await field(page, "Name").fill("");
  await field(page, "Price").fill("10");
  await field(page, "Renewal day").fill("5");
  await btn(page.getByRole("dialog"), "Save subscription").click();
  await expect(page.getByRole("dialog").getByText("A subscription needs a name.")).toBeVisible();
  await expect(field(page, "Price")).toHaveValue("10");
  await field(page, "Name").fill("Hulu");
  await field(page, "Price").fill("-3");
  await btn(page.getByRole("dialog"), "Save subscription").click();
  await expect(page.getByRole("dialog").getByText("The price cannot be negative.")).toBeVisible();
  await field(page, "Price").fill("3");
  await field(page, "Renewal day").fill("40");
  await btn(page.getByRole("dialog"), "Save subscription").click();
  await expect(page.getByRole("dialog").getByText("The renewal day must be a whole number from 1 to 31.")).toBeVisible();
  expect(posts).toBe(0);
  expect(storedSubs()).toHaveLength(0);
  await page.reload();
  await btn(adminMenu(page), "Subscriptions").click();
  await expect(screenOf(page).getByText("No subscriptions yet.")).toBeVisible();
  await context.close();
});

// =====================================================================================================
// §6.3 and §5.4: change, confirmed delete, cancelled confirmation
// =====================================================================================================

test("E2E-ACC-06: the owner changes a subscription and the change survives a reload (§6.3)", async ({ browser, request }) => {
  const owner = await ownerCookie();
  await seed(request, owner, body({ name: "Netflix", price: 15 }));
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await btn(screenOf(page), "Edit Netflix").click();
  await field(page, "Price").fill("18.50");
  await btn(page.getByRole("dialog"), "Save subscription").click();
  await expect(entryOf(page, "Netflix")).toContainText("SGD 18.50");
  await page.reload();
  await btn(adminMenu(page), "Subscriptions").click();
  await expect(itemsOf(page)).toHaveCount(1);
  await expect(entryOf(page, "Netflix")).toContainText("SGD 18.50");
  expect((await listSubs(request))[0].price).toBe(18.5);
  await context.close();
});

test("E2E-ACC-07: a delete removes the subscription only after the owner confirms it; Cancel keeps it, also after a reload (§6.3)", async ({ browser, request }) => {
  const owner = await ownerCookie();
  await seed(request, owner, body({ name: "Old Magazine", price: 4.5, currency: "GBP", day: 1 }));
  await seed(request, owner, body({ name: "Netflix" }));
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  const deletes: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "DELETE") deletes.push(r.url());
  });

  await btn(screenOf(page), "Delete Old Magazine").click();
  await expect(confirmGroup(page)).toContainText('Delete "Old Magazine"? This cannot be undone.');
  expect(deletes).toEqual([]);
  expect(storedSubs()).toHaveLength(2);
  await btn(confirmGroup(page), "Cancel").click();
  await expect(confirmGroup(page)).toHaveCount(0);
  await expect(entryOf(page, "Old Magazine")).toHaveCount(1);
  await page.reload();
  await btn(adminMenu(page), "Subscriptions").click();
  await expect(itemsOf(page)).toHaveCount(2);
  expect(deletes).toEqual([]);
  expect(storedSubs()).toHaveLength(2);

  await btn(screenOf(page), "Delete Old Magazine").click();
  await btn(confirmGroup(page), "Confirm delete").click();
  await expect(screenOf(page).getByText("Subscription deleted")).toBeVisible();
  await expect(itemsOf(page)).toHaveCount(1);
  await page.reload();
  await btn(adminMenu(page), "Subscriptions").click();
  await expect(itemsOf(page)).toHaveCount(1);
  await expect(entryOf(page, "Netflix")).toHaveCount(1);
  await expect(entryOf(page, "Old Magazine")).toHaveCount(0);
  expect(deletes).toHaveLength(1);
  await context.close();
});

test("E2E-ACC-08: nothing but the owner's confirmed delete removes a subscription: a change, a failed or missing-id delete and a list reload keep the others (§5.4)", async ({ browser, request }) => {
  const owner = await ownerCookie();
  const keep = await seed(request, owner, body({ name: "Keep Me" }));
  const second = await seed(request, owner, body({ name: "Second", day: 2 }));
  const before = await listSubs(request);
  expect(before).toHaveLength(2);

  // Changing, listing, reading with a wrong or missing id, and a refused or malformed delete remove nothing.
  expect((await send(request, owner, "PUT", API + "?id=" + keep, body({ name: "Keep Me", price: 1 }))).status).toBe(200);
  expect((await send(request, owner, "DELETE", API)).status).toBeGreaterThanOrEqual(400);
  expect((await send(request, owner, "DELETE", API + "?id=not-an-id")).status).toBeGreaterThanOrEqual(400);
  expect((await send(request, owner, "DELETE", API + "?id=" + GONE)).status).toBe(404);
  expect((await send(request, owner, "GET", API)).status).toBe(200);
  expect((await send(request, await otherCookie(), "DELETE", API + "?id=" + keep)).status).toBe(403);
  expect((await send(request, null, "DELETE", API + "?id=" + second)).status).toBe(401);
  expect((await listSubs(request)).map((s) => s.id).sort()).toEqual([keep, second].sort());

  // A delete that fails on the database keeps the entry and shows it, and a retry then works.
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await btn(screenOf(page), "Delete Second").click();
  dbSetFlag("unreachable");
  await btn(confirmGroup(page), "Confirm delete").click();
  await expect(confirmGroup(page).getByText("The subscription could not be deleted.")).toBeVisible();
  dbUnsetFlag("unreachable");
  await expect(entryOf(page, "Second")).toHaveCount(1);
  expect((await listSubs(request)).map((s) => s.id).sort()).toEqual([keep, second].sort());
  await btn(confirmGroup(page), "Confirm delete").click();
  await expect(screenOf(page).getByText("Subscription deleted")).toBeVisible();
  expect((await listSubs(request)).map((s) => s.id)).toEqual([keep]);
  await context.close();
});

// =====================================================================================================
// §6.4 and §5.5: totals per currency
// =====================================================================================================

test("E2E-ACC-09: an SGD monthly plan of 10 and an SGD yearly plan of 120 show an SGD total of 20; a USD plan alongside shows its own total and leaves SGD unchanged (§6.4)", async ({ browser, request }) => {
  const owner = await ownerCookie();
  await seed(request, owner, monthly("Netflix", 1, 10));
  await seed(request, owner, yearly("Domain", 3, 3, 120));
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await expect.poll(() => totalsOf(page)).toEqual(["SGD 20.00"]);

  await btn(screenOf(page), "Add subscription").click();
  await field(page, "Name").fill("Spotify");
  await field(page, "Price").fill("5");
  await field(page, "Currency").selectOption("USD");
  await field(page, "Renewal day").fill("9");
  await btn(page.getByRole("dialog"), "Save subscription").click();
  await expect(entryOf(page, "Spotify")).toHaveCount(1);
  await expect.poll(() => totalsOf(page)).toEqual(["SGD 20.00", "USD 5.00"]);
  await page.reload();
  await btn(adminMenu(page), "Subscriptions").click();
  await expect.poll(() => totalsOf(page)).toEqual(["SGD 20.00", "USD 5.00"]);
  await context.close();
});

test("E2E-ACC-10: amounts of different currencies are never added together and a currency with no subscription shows no total (§5.5)", async ({ browser, request }) => {
  const owner = await ownerCookie();
  await seed(request, owner, monthly("A", 1, 10, "SGD"));
  await seed(request, owner, monthly("B", 2, 7, "USD"));
  await seed(request, owner, monthly("C", 3, 3, "EUR"));
  await seed(request, owner, yearly("D", 4, 5, 24, "JPY"));
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await expect.poll(() => totalsOf(page)).toEqual(["SGD 10.00", "USD 7.00", "EUR 3.00", "JPY 2.00"]);
  const text = await screenOf(page).getByRole("list", { name: "Monthly totals", exact: true }).innerText();
  for (const mixed of ["20.00", "22.00", "12.00", "17.00", "10.00 USD"]) expect(text).not.toContain(mixed);
  for (const unused of ["GBP", "MYR", "AUD"]) expect(text).not.toContain(unused);
  await context.close();
});

// =====================================================================================================
// §6.5 and §6.6: coming up soon and the short-month rule
// =====================================================================================================

test("E2E-ACC-11: a subscription renewing today or within 7 Singapore days is marked coming up soon; one renewing in 8 days is not (§6.5)", async ({ browser, request }) => {
  dbSetClock(at("2026-06-10"));
  const owner = await ownerCookie();
  await seed(request, owner, monthly("Today", 10));
  await seed(request, owner, monthly("In 7 days", 17));
  await seed(request, owner, monthly("In 8 days", 18));
  await seed(request, owner, yearly("Yearly in 7 days", 17, 6));
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  const mark = (name: string): Locator => entryOf(page, name).getByText("Coming up soon", { exact: true });
  await expect(entryOf(page, "Today")).toContainText("Renews 10 Jun 2026");
  await expect(mark("Today")).toHaveCount(1);
  await expect(entryOf(page, "In 7 days")).toContainText("Renews 17 Jun 2026");
  await expect(mark("In 7 days")).toHaveCount(1);
  await expect(entryOf(page, "Yearly in 7 days")).toContainText("Renews 17 Jun 2026");
  await expect(mark("Yearly in 7 days")).toHaveCount(1);
  await expect(entryOf(page, "In 8 days")).toContainText("Renews 18 Jun 2026");
  await expect(mark("In 8 days")).toHaveCount(0);
  await context.close();
});

test("E2E-ACC-12: the Singapore day decides the mark: just after midnight in Singapore a renewal on the UTC day is already past (§6.5)", async ({ browser, request }) => {
  dbSetClock("2026-06-09T16:30:00.000Z"); // 00:30 on 10 June in Singapore, still 9 June in UTC
  // Day 9: the Singapore day (10 June) has passed it, so the next renewal is 9 July and not marked;
  // a UTC day (9 June) would show "Renews 9 Jun 2026" with the mark.
  await seed(request, await ownerCookie(), monthly("Netflix", 9));
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await expect(entryOf(page, "Netflix")).toContainText("Renews 9 Jul 2026");
  await expect(entryOf(page, "Netflix")).not.toContainText("Renews 9 Jun 2026");
  await expect(entryOf(page, "Netflix").getByText("Coming up soon", { exact: true })).toHaveCount(0);
  await context.close();
});

test("E2E-ACC-13: a monthly plan renewing on day 31 shows its next renewal on the last day of a shorter month (§6.6)", async ({ browser, request }) => {
  await seed(request, await ownerCookie(), monthly("Gym", 31));
  const { context, page } = await newOwnerContext(browser, 1280);
  const cases: Array<[string, string]> = [
    ["2027-04-20", "Renews 30 Apr 2027"],
    ["2027-02-20", "Renews 28 Feb 2027"],
    ["2028-02-20", "Renews 29 Feb 2028"],
    ["2027-01-20", "Renews 31 Jan 2027"],
  ];
  for (const [day, expected] of cases) {
    dbSetClock(at(day));
    await openDesk(page);
    await expect(entryOf(page, "Gym"), day).toContainText(expected);
  }
  await context.close();
});

// =====================================================================================================
// §6.7, §5.7, §5.8: the daily reminder
// =====================================================================================================

test("E2E-ACC-14: the daily reminder 3 days before a renewal and on the renewal day names the subscription; other days it does not (§6.7)", async ({ request }) => {
  const owner = await ownerCookie();
  await subscribeBrowser(request);
  await seed(request, owner, monthly("Netflix", 15, 15.99));

  dbSetClock("2026-03-12T00:00:00.000Z"); // 08:00 on 12 March in Singapore: 3 days before
  expect((await runDaily(request)).json).toEqual({ result: "sent" });
  expect(pushLines()).toHaveLength(1);
  expect(pushLines()[0].payload.body).toBe("Netflix renews in 3 days");
  expect(pushLines()[0].payload.title).toBe("1 subscription renewing");
  expect(lastSent()).toBe("2026-03-12");

  dbUnsetFlag("reminder_last_sent_on");
  dbSetClock("2026-03-15T00:00:00.000Z"); // the renewal day
  expect((await runDaily(request)).json).toEqual({ result: "sent" });
  expect(pushLines()).toHaveLength(2);
  expect(pushLines()[1].payload.body).toBe("Netflix renews today");
  expect(lastSent()).toBe("2026-03-15");
});

test("E2E-ACC-15: the renewal reminder never names a subscription on any other day, and a day with nothing due sends nothing (§5.7)", async ({ request }) => {
  const owner = await ownerCookie();
  await subscribeBrowser(request);
  await seed(request, owner, monthly("Netflix", 15, 15.99));
  await seed(request, owner, yearly("Domain", 20, 6, 120));
  for (const day of ["2026-03-01", "2026-03-10", "2026-03-11", "2026-03-13", "2026-03-14", "2026-03-16", "2026-03-20", "2026-04-11", "2026-04-13"]) {
    dbSetClock(day + "T00:00:00.000Z");
    const reply = await runDaily(request);
    expect([day, reply.json]).toEqual([day, { result: "nothing-due" }]);
  }
  expect(pushLines()).toEqual([]);
  expect(lastSent()).toBeUndefined();

  // A changed renewal day moves the reminder, and a deleted subscription is never named again.
  const spotify = await seed(request, owner, monthly("Spotify", 12));
  dbSetClock("2026-03-12T00:00:00.000Z");
  expect((await send(request, owner, "PUT", API + "?id=" + spotify, monthly("Spotify", 20))).status).toBe(200);
  const oneId = (await listSubs(request)).find((s) => s.name === "Netflix")!.id;
  expect((await send(request, owner, "DELETE", API + "?id=" + oneId)).status).toBe(200);
  expect((await runDaily(request)).json).toEqual({ result: "nothing-due" });
  expect(pushLines()).toEqual([]);
});

test("E2E-ACC-16: a renewals-only day sends one notification without task wording, a day with tasks and renewals sends one, and a second run the same Singapore day sends nothing (§5.8)", async ({ request }) => {
  const owner = await ownerCookie();
  await subscribeBrowser(request);
  await seed(request, owner, monthly("Gym", 12));
  await seed(request, owner, monthly("Netflix", 15));
  dbSetClock("2026-03-12T00:00:00.000Z");
  expect((await runDaily(request)).json).toEqual({ result: "sent" });
  expect(pushLines()).toHaveLength(1);
  expect(pushLines()[0].payload.title).toBe("2 subscriptions renewing");
  expect(JSON.stringify(pushLines()[0].payload)).not.toMatch(/task/i);

  // Later the same Singapore day, even with more due.
  const cols = (await send(request, owner, "GET", COLUMNS)).json as { columns: Array<{ id: string; name: string }> };
  const columnId = cols.columns.find((c) => c.name === "To do")!.id;
  expect(
    (await send(request, owner, "POST", TASKS, { columnId, title: "Pay hosting", description: "", priority: "medium", dueDate: "2026-03-10" })).status,
  ).toBe(200);
  dbSetClock("2026-03-12T15:59:00.000Z");
  expect((await runDaily(request)).json).toEqual({ result: "already-sent" });
  expect(pushLines()).toHaveLength(1);

  // The next Singapore day carries tasks and renewals together in one notification.
  dbUnsetFlag("reminder_last_sent_on");
  dbSetClock("2026-03-15T00:00:00.000Z");
  expect((await runDaily(request)).json).toEqual({ result: "sent" });
  expect(pushLines()).toHaveLength(2);
  expect(pushLines()[1].payload.title).toBe("1 task overdue or due today and 1 subscription renewing");
  expect(pushLines()[1].payload.body).toContain("Pay hosting");
  expect(pushLines()[1].payload.body).toContain("Netflix renews today");
  expect((await runDaily(request)).json).toEqual({ result: "already-sent" });
  expect(pushLines()).toHaveLength(2);
});

test("E2E-ACC-17: only the scheduler's secret runs the reminder, and its reply names no subscription, price or date (§5.1, §5.2)", async ({ request }) => {
  const owner = await ownerCookie();
  await subscribeBrowser(request);
  await seed(request, owner, monthly("Netflix", 15, 15.99));
  dbSetClock("2026-03-12T00:00:00.000Z");
  for (const headers of [{} as Record<string, string>, { cookie: owner }, { authorization: "Bearer wrong-secret" }]) {
    const reply = await sendWith(request, headers, "GET", DAILY);
    expect(reply.status).toBe(401);
    expect(reply.text).not.toContain("Netflix");
  }
  expect(pushLines()).toEqual([]);
  const ok = await runDaily(request);
  expect(ok.text).toBe('{"result":"sent"}');
  for (const word of ["Netflix", "15.99", "Mar"]) expect(ok.text).not.toContain(word);
  // The push body leaves the site only to the owner's own registered browser and carries no price or currency.
  expect(pushLines().map((l) => l.endpoint)).toEqual([SUB_A.endpoint]);
  const payload = JSON.stringify(pushLines()[0].payload);
  expect(payload).not.toContain("15.99");
  expect(payload).not.toContain("SGD");
});

// =====================================================================================================
// §6.8, §5.2, §5.3: the Overview assistant
// =====================================================================================================

test("E2E-ACC-18: asking the assistant to add a subscription shows a proposal, saves nothing, and Approve adds it to the Subscriptions section (§6.8)", async ({ browser, request }) => {
  setAssistantReply({ kind: "sub-add", name: "Hulu", price: 12.5, currency: "USD", period: "monthly", day: 8, month: null, leftOut: [] });
  const { page, requests, close } = await assistantPage(browser);
  const mark = requests.length;
  await sendInstruction(page, "Add Hulu, USD 12.50 a month, renews on the 8th");
  const card = grp(page, "Proposed subscription");
  await expect(card).toBeVisible();
  await expect(card).toContainText('Add the subscription "Hulu"');
  await expect(card).toContainText("12.50");
  expect(await listSubs(request)).toEqual([]);
  expect(subWrites(requests.slice(mark))).toEqual([]);

  await btn(card, "Approve").click();
  await expect(card).toContainText("Saved");
  expect(await listSubs(request)).toEqual([{ id: expect.any(String), name: "Hulu", price: 12.5, currency: "USD", period: "monthly", day: 8, month: null }]);
  expect(subWrites(requests.slice(mark))).toEqual(["POST " + API]);
  await btn(page, "Subscriptions").click();
  await expect(entryOf(page, "Hulu")).toContainText("USD 12.50");
  await close();
});

test("E2E-ACC-19: asking the assistant to change a subscription shows the old and new value, and Approve shows the change in the section (§6.8)", async ({ browser, request }) => {
  const id = await seed(request, await ownerCookie(), body({ name: "Netflix", price: 15.9 }));
  setAssistantReply({ kind: "sub-edit", target: "Netflix", set: { price: 18.5 }, leftOut: [] });
  const { page, requests, close } = await assistantPage(browser);
  const mark = requests.length;
  await sendInstruction(page, "Netflix is now 18.50");
  const card = grp(page, "Proposed subscription change");
  await expect(card).toBeVisible();
  await expect(card.getByRole("group", { name: "Price", exact: true })).toContainText("Before: 15.90");
  await expect(card.getByRole("group", { name: "Price", exact: true })).toContainText("After: 18.50");
  expect((await listSubs(request))[0].price).toBe(15.9);
  expect(subWrites(requests.slice(mark))).toEqual([]);

  await btn(card, "Approve").click();
  await expect(card).toContainText("Saved");
  expect(await listSubs(request)).toEqual([{ id, ...body({ name: "Netflix", price: 18.5 }) }]);
  await btn(page, "Subscriptions").click();
  await expect(entryOf(page, "Netflix")).toContainText("SGD 18.50");
  expect(subWrites(requests.slice(mark))).toEqual(["PUT " + API]);
  await close();
});

test("E2E-ACC-20: asking the assistant to delete a subscription needs Approve and then a separate confirmation; only then does the section lose it (§6.8)", async ({ browser, request }) => {
  const owner = await ownerCookie();
  await seed(request, owner, body({ name: "Old Magazine", price: 24, currency: "USD", period: "yearly", day: 3, month: 5 }));
  await seed(request, owner, body({ name: "Netflix" }));
  setAssistantReply({ kind: "sub-delete", target: "Old Magazine" });
  const { page, requests, close } = await assistantPage(browser);
  const mark = requests.length;
  await sendInstruction(page, "I cancelled Old Magazine, delete it");
  const card = grp(page, "Proposed subscription deletion");
  await expect(card).toBeVisible();
  await expect(card).toContainText('Delete the subscription "Old Magazine"');
  expect(await listSubs(request)).toHaveLength(2);

  await btn(card, "Approve").click();
  const confirm = grp(page, "Confirm deletion");
  await expect(confirm).toContainText('Delete "Old Magazine"? This cannot be undone.');
  expect(await listSubs(request)).toHaveLength(2);
  expect(subWrites(requests.slice(mark))).toEqual([]);
  await btn(confirm, "Confirm delete").click();
  await expect(card).toContainText("Deleted");
  expect((await listSubs(request)).map((s) => s.name)).toEqual(["Netflix"]);
  await btn(page, "Subscriptions").click();
  await expect(entryOf(page, "Old Magazine")).toHaveCount(0);
  await expect(entryOf(page, "Netflix")).toHaveCount(1);
  expect(subWrites(requests.slice(mark))).toEqual(["DELETE " + API]);
  await close();
});

test("E2E-ACC-21: after Reject, and after Cancel at the delete confirmation, nothing is added, changed or deleted (§6.8, §5.3, §5.4)", async ({ browser, request }) => {
  const owner = await ownerCookie();
  await seed(request, owner, body({ name: "Netflix", price: 15.9 }));
  await seed(request, owner, body({ name: "Old Magazine", price: 24, currency: "USD", period: "yearly", day: 3, month: 5 }));
  const before = await listSubs(request);

  const rows: Array<{ reply: unknown; instruction: string; group: string; cancelAfterApprove: boolean }> = [
    { reply: { kind: "sub-add", name: "Hulu", price: 12.5, currency: "USD", period: "monthly", day: 8, month: null, leftOut: [] }, instruction: "Add Hulu, USD 12.50 a month, renews on the 8th", group: "Proposed subscription", cancelAfterApprove: false },
    { reply: { kind: "sub-edit", target: "Netflix", set: { price: 18.5 }, leftOut: [] }, instruction: "Netflix is now 18.50", group: "Proposed subscription change", cancelAfterApprove: false },
    { reply: { kind: "sub-delete", target: "Old Magazine" }, instruction: "Delete Old Magazine", group: "Proposed subscription deletion", cancelAfterApprove: false },
    { reply: { kind: "sub-delete", target: "Old Magazine" }, instruction: "Delete Old Magazine", group: "Proposed subscription deletion", cancelAfterApprove: true },
  ];
  for (const row of rows) {
    setAssistantReply(row.reply);
    const { page, requests, close } = await assistantPage(browser);
    const mark = requests.length;
    await sendInstruction(page, row.instruction);
    const card = grp(page, row.group);
    await expect(card).toBeVisible();
    if (row.cancelAfterApprove) {
      await btn(card, "Approve").click();
      await btn(grp(page, "Confirm deletion"), "Cancel").click();
      await expect(card).toContainText("Cancelled");
    } else {
      await btn(card, "Reject").click();
      await expect(card).toContainText("Rejected");
      await expect(btn(card, "Approve")).toBeDisabled();
    }
    expect(await listSubs(request), row.instruction).toEqual(before);
    expect(subWrites(requests.slice(mark)), row.instruction).toEqual([]);
    await page.reload();
    await expect(page.getByRole("heading", { name: "Overview" }).first()).toBeVisible();
    await btn(page, "Subscriptions").click();
    await expect(itemsOf(page)).toHaveCount(2);
    await expect(entryOf(page, "Hulu")).toHaveCount(0);
    await close();
  }
});

test("E2E-ACC-22: the assistant's own request never writes a subscription: the server only reads, even for an instruction to add, change or delete (§5.3)", async ({ request }) => {
  const owner = await ownerCookie();
  await seed(request, owner, body({ name: "Netflix", price: 15.9 }));
  await seed(request, owner, body({ name: "Old Magazine", day: 3 }));
  const before = await listSubs(request);
  const replies: Array<[unknown, string, string]> = [
    [{ kind: "sub-add", name: "Hulu", price: 12.5, currency: "USD", period: "monthly", day: 8, month: null, leftOut: [] }, "list-add", "Add Hulu, USD 12.50 a month, renews on the 8th"],
    [{ kind: "sub-edit", target: "Netflix", set: { price: 18.5 }, leftOut: [] }, "list-edit", "Netflix is now 18.50"],
    [{ kind: "sub-delete", target: "Old Magazine" }, "list-delete", "I cancelled Old Magazine, delete it"],
  ];
  for (const [reply, kind, instruction] of replies) {
    setAssistantReply(reply);
    const result = await send(request, owner, "POST", ASSISTANT, { instruction });
    expect([result.status, (result.json as { kind: string }).kind]).toEqual([200, kind]);
    expect(await listSubs(request), kind).toEqual(before);
  }
  // A proposal the section would refuse is marked and nothing is saved.
  setAssistantReply({ kind: "sub-add", name: "Hulu", price: 10, currency: "CHF", period: "monthly", day: 8, month: null, leftOut: [] });
  const bad = await send(request, owner, "POST", ASSISTANT, { instruction: "Add Hulu in francs" });
  expect(bad.status).toBe(200);
  expect(await listSubs(request)).toEqual(before);
});

test("E2E-ACC-23: only the owner's typed instruction reaches Anthropic; no stored subscription, and no search or answer request, comes from using the section (§5.2)", async ({ browser, request }) => {
  const owner = await ownerCookie();
  const id = await seed(request, owner, { name: "Quentin zeppelin plan", price: 77.77, currency: "EUR", period: "yearly", day: 9, month: 11 });
  expect(embedLines()).toEqual([]);
  expect(answerLines()).toEqual([]);

  // Using the section as a person does sends nothing to any outside service.
  const { context, page } = await newOwnerContext(browser, 1280);
  await openDesk(page);
  await btn(screenOf(page), "Edit Quentin zeppelin plan").click();
  await field(page, "Price").fill("80");
  await btn(page.getByRole("dialog"), "Save subscription").click();
  await expect(entryOf(page, "Quentin zeppelin plan")).toContainText("EUR 80.00");
  await context.close();
  expect(embedLines()).toEqual([]);
  expect(answerLines()).toEqual([]);

  // The assistant sends the typed instruction and the date, never a stored value.
  setAssistantReply({ kind: "sub-edit", target: "zeppelin", set: { price: 90 }, leftOut: [] });
  const result = await send(request, owner, "POST", ASSISTANT, { instruction: "zeppelin is now 90" });
  expect((result.json as { kind: string }).kind).toBe("list-edit");
  const sent = answerLines();
  expect(sent).toHaveLength(1);
  const text = JSON.stringify(sent[0].body);
  expect(text).toContain("zeppelin is now 90");
  for (const bad of ["Quentin", "77.77", "80.00", "EUR", id]) expect(text).not.toContain(bad);
  expect(embedLines()).toEqual([]);
});

// =====================================================================================================
// §6.9 and §5.2: no public page, feed, sitemap, Publish or Not live list
// =====================================================================================================

test("E2E-ACC-24: no public page, feed or sitemap contains a subscription's name, also after a change and after Publish; Publish status and the Not live list never list it (§6.9, §5.2)", async ({ request }) => {
  const owner = await ownerCookie();
  const before = await send(request, owner, "GET", PUBLISH_STATUS);
  expect(before.status).toBe(200);
  const id = await seed(request, owner, body({ name: "Secret Streaming Gamma", price: 15.9 }));
  expect((await send(request, owner, "PUT", API + "?id=" + id, body({ name: "Secret Streaming Delta", price: 20 }))).status).toBe(200);
  await seed(request, owner, monthly("Secret Gym Epsilon", 3));

  const checkPublic = async (label: string): Promise<void> => {
    for (const url of PUBLIC_URLS) {
      const reply = await send(request, null, "GET", url);
      expect([label, url, reply.status]).toEqual([label, url, 200]);
      for (const secret of ["Secret Streaming", "Secret Gym", "Epsilon", "Gamma", "Delta"]) {
        expect([label, url, secret, reply.text.includes(secret)]).toEqual([label, url, secret, false]);
      }
    }
  };
  await checkPublic("before publish");

  const after = await send(request, owner, "GET", PUBLISH_STATUS);
  expect(after.status).toBe(200);
  expect(after.text).toBe(before.text);
  expect((after.json as { changes: unknown[] }).changes).toEqual([]);

  const published = await send(request, owner, "POST", "/api/admin/publish/");
  expect(published.status).toBe(200);
  await checkPublic("after publish");
  const finalStatus = await send(request, owner, "GET", PUBLISH_STATUS);
  expect(finalStatus.text).not.toContain("Secret");
  expect((finalStatus.json as { changes: unknown[] }).changes).toEqual([]);
});

test("E2E-ACC-25: no public page loads the subscription code, and the section's data stays out of the Overview, global search and the menu counts (§5.2)", async ({ browser, request }) => {
  await seed(request, await ownerCookie(), body({ name: "Secret Streaming Gamma" }));
  for (const url of ["/", "/blog/"]) {
    const html = (await send(request, null, "GET", url)).text;
    const scripts = [...html.matchAll(/<script\b[^>]*\ssrc="([^"]+\.js[^"]*)"/g)].map((m) => m[1].replace(/&amp;/g, "&"));
    for (const src of scripts) {
      const res = await request.get(src);
      expect([url, src, (await res.text()).includes("/api/admin/subscriptions")]).toEqual([url, src, false]);
    }
  }
  const { context, page } = await newOwnerContext(browser, 1280);
  await page.goto(PANEL);
  await expect(page.getByRole("heading", { name: "Overview" }).first()).toBeVisible();
  expect(await page.locator("body").innerText()).not.toContain("Secret Streaming Gamma");
  expect(await adminMenu(page).innerText()).not.toMatch(/Subscriptions\s*\d/);
  await context.close();
});

// =====================================================================================================
// §5.9: nothing new but the table
// =====================================================================================================

test("E2E-ACC-26: the goal adds no dependency, setting, outside service or scheduler (§5.9)", () => {
  const read = (file: string): string => fs.readFileSync(file, "utf8");
  const pkg = JSON.parse(read("package.json")) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
  const approved = JSON.parse(read("docs/approved-dependencies.json")) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
  expect(Object.keys(pkg.dependencies ?? {}).sort()).toEqual(Object.keys(approved.dependencies ?? {}).sort());
  expect(Object.keys(pkg.devDependencies ?? {}).sort()).toEqual(Object.keys(approved.devDependencies ?? {}).sort());

  const vercel = JSON.parse(read("vercel.json")) as { crons?: unknown };
  expect(vercel.crons).toEqual([{ path: "/api/admin/reminders/daily/", schedule: "0 0 * * *" }]);

  const walk = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${dir}/${e.name}`) : [`${dir}/${e.name}`]));
  const names = new Set<string>();
  for (const file of walk("src").filter((f) => /\.(ts|tsx)$/.test(f))) {
    for (const m of read(file).matchAll(/process\.env\.([A-Z][A-Z0-9_]*)/g)) names.add(m[1]);
  }
  const allowed = [
    "ADMIN_EMAIL",
    "ANTHROPIC_API_KEY",
    "AUTH_GOOGLE_ID",
    "AUTH_GOOGLE_SECRET",
    "AUTH_SECRET",
    "CRON_SECRET",
    "DEEPINFRA_API_KEY",
    "NEXT_PHASE",
    "NEXT_PUBLIC_STAGING", // the build flag that keeps SIT out of search results (CLAUDE.md § Settings)
    "POSTGRES_URL",
    "SUPABASE_SERVICE_ROLE_KEY",
    "SUPABASE_URL",
    "VAPID_PRIVATE_KEY",
    "VAPID_PUBLIC_KEY",
  ];
  for (const name of names) expect(allowed, name).toContain(name);

  for (const file of walk("src").filter((f) => /ubscription/.test(f) && /\.(ts|tsx)$/.test(f))) {
    expect([file, /process\.env/.test(read(file))]).toEqual([file, false]);
    expect([file, /https?:\/\//.test(read(file))]).toEqual([file, false]);
  }
  expect(fs.readdirSync("src/app/api/admin/reminders").sort()).toEqual(["daily", "route.ts"]);
  expect(fs.readdirSync("supabase/migrations").filter((f) => /^\d+_subscriptions\.sql$/.test(f))).toEqual(["20261212000000_subscriptions.sql"]);
});

// =====================================================================================================
// §5.10: 375 px, both themes, tokens only
// =====================================================================================================

test("E2E-ACC-27: the Subscriptions section with long names, totals, marks, the form and the delete confirmation fits 375 px wide in both themes with no sideways scrolling (§5.10)", async ({ browser, request }) => {
  dbSetClock(at("2026-06-10"));
  const owner = await ownerCookie();
  await seed(request, owner, monthly("N".repeat(100), 12, 1000000, "JPY"));
  await seed(request, owner, yearly("Domain with a really long descriptive name for the layout", 17, 6, 999999.99, "GBP"));
  await seed(request, owner, monthly("Spotify", 30, 9.99, "USD"));
  const { context, page } = await newOwnerContext(browser, 375, 812);
  await openPhone(page);
  await expect(itemsOf(page)).toHaveCount(3);
  const overflow = async (label: string): Promise<void> => {
    const r = await page.evaluate(() => {
      const d = document.documentElement;
      const sec = document.querySelector('section[aria-label="Subscriptions section"]');
      return { dw: d.scrollWidth, dc: d.clientWidth, sw: sec ? sec.scrollWidth : -1, sc: sec ? sec.clientWidth : 0 };
    });
    expect(r.sw, label + ": section exists").toBeGreaterThanOrEqual(0);
    expect(r.dw, label + ": page").toBeLessThanOrEqual(r.dc);
    expect(r.sw, label + ": section").toBeLessThanOrEqual(r.sc);
  };
  for (const theme of ["light", "dark"] as const) {
    await toTheme(page, theme);
    await overflow(theme + " list");
    await btn(screenOf(page), "Add subscription").click();
    await field(page, "Billing period").selectOption({ label: "Yearly" });
    await expect(field(page, "Renewal month")).toBeVisible();
    await overflow(theme + " form");
    await btn(page.getByRole("dialog"), "Cancel").click();
    await btn(page.getByRole("alertdialog"), "Leave without saving").click();
    await btn(screenOf(page), "Delete Spotify").click();
    await expect(confirmGroup(page)).toBeVisible();
    await overflow(theme + " confirm");
    await btn(confirmGroup(page), "Cancel").click();
    await expect(confirmGroup(page)).toHaveCount(0);
  }
  await context.close();
});

test("E2E-ACC-28: the section's style uses only the tokens in globals.css: no raw colour value and no dark variant (§5.10)", () => {
  const read = (file: string): string => fs.readFileSync(file, "utf8");
  const files = [
    "src/app/components/admin/subscriptions.module.css",
    "src/app/components/admin/SubscriptionsSection.tsx",
    "src/app/components/admin/SubscriptionEntry.tsx",
    "src/app/components/admin/SubscriptionTotals.tsx",
    "src/app/components/admin/AssistantListCards.tsx",
  ];
  for (const file of files) {
    const text = read(file).replace(/\/\*[\s\S]*?\*\//g, "");
    expect([file, /#[0-9a-fA-F]{3,8}\b/.test(text.replace(/&#\d+;/g, ""))]).toEqual([file, false]);
    expect([file, /\b(?:rgb|rgba|hsl|hsla|oklch|lab)\(/.test(text)]).toEqual([file, false]);
    expect([file, /\bdark:/.test(text)]).toEqual([file, false]);
  }
  const css = read(files[0]);
  const tokens = new Set([...read("src/app/globals.css").matchAll(/(--[a-z0-9-]+)\s*:/gi)].map((m) => m[1]));
  for (const used of css.matchAll(/var\((--[a-z0-9-]+)/gi)) expect(tokens.has(used[1]), used[1]).toBe(true);
});
