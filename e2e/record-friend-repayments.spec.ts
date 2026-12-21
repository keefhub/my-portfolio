import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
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

// ---- Browser area (Step 2) ----

const PANEL = "/bright-warm-greenhouse/";
const SPENDING = "/api/admin/subscriptions/spending/";
const ANSWER_DIR = afterPrefix(process.env.ANTHROPIC_API_KEY ?? "");
const baseUrlOf = (): string => String(test.info().project.use.baseURL ?? "http://localhost:3100");
async function newOwnerContext(browser: Browser, width = 1280): Promise<{ context: BrowserContext; page: Page }> {
  const base = baseUrlOf();
  const context = await browser.newContext({ baseURL: base, viewport: { width, height: 900 } });
  const value = (await ownerCookie()).slice(SESSION_COOKIE.length + 1);
  await context.addCookies([{ name: SESSION_COOKIE, value, url: base }]);
  return { context, page: await context.newPage() };
}
function setFlag(key: string, on: boolean): void {
  const content = readDbFile();
  if (on) content[key] = true;
  else delete content[key];
  fs.writeFileSync(DB_FILE, JSON.stringify(content));
}
test.afterEach(() => {
  if (DB_FILE !== "" && fs.existsSync(DB_FILE)) {
    setFlag("unreachable", false);
    setFlag("spendingUnreachable", false);
  }
});

const btn = (scope: Locator | Page, name: string): Locator => scope.getByRole("button", { name, exact: true });
const adminMenu = (page: Page): Locator => page.getByRole("navigation", { name: "Admin sections" });
const monthlyArea = (page: Page): Locator => page.getByRole("group", { name: "Monthly spending", exact: true });
const cardsArea = (page: Page): Locator => page.getByRole("group", { name: "Spending cards", exact: true });
const area = (page: Page): Locator => page.getByRole("group", { name: "Repayments", exact: true });
const list = (page: Page): Locator => area(page).getByRole("list", { name: "Repayments of the month", exact: true });
const listRows = (page: Page): Locator => list(page).getByRole("listitem");
const rowOf = (page: Page, note: string): Locator => listRows(page).filter({ hasText: note });
const addWindow = (page: Page): Locator => page.getByRole("dialog", { name: "Add repayment", exact: true });
const openAdd = (page: Page): Promise<void> => btn(area(page), "Add repayment").click();
const noteField = (page: Page): Locator => addWindow(page).getByLabel("Note", { exact: true });
const amountField = (page: Page): Locator => addWindow(page).getByLabel("Amount", { exact: true });
const saveAdd = (page: Page): Promise<void> => btn(addWindow(page), "Save repayment").click();
const monthButton = (page: Page): Locator => monthlyArea(page).getByRole("button", { name: /^Spending month/ });
const pickerOf = (page: Page): Locator => page.getByRole("dialog", { name: "Choose a spending month", exact: true });
const EMPTY = "No repayments recorded for this month.";
const BAD_AMOUNT = "The amount is not valid. Use a number above 0 up to 1,000,000,000 with at most two decimals.";
const BAD_NOTE = "The note is required. Use 1 to 100 characters.";

async function openDesk(page: Page): Promise<void> {
  await page.goto(PANEL);
  await btn(adminMenu(page), "Subscriptions").click();
  await expect(monthlyArea(page)).toBeVisible();
}
async function stepTo(page: Page, label: string): Promise<void> {
  const target = btn(pickerOf(page), label);
  const y = Number(label.split(" ")[1]);
  const heading = pickerOf(page).getByText(/^\d{4}$/).first();
  for (let i = 0; i < 130 && (await target.count()) === 0; i++) {
    const shown = Number((await heading.textContent()) ?? "0");
    await btn(pickerOf(page), y < shown ? "Previous year" : "Next year").click();
  }
  await expect(target).toBeVisible();
}
async function chooseMonth(page: Page, label: string): Promise<void> {
  await monthButton(page).click();
  await expect(pickerOf(page)).toBeVisible();
  await stepTo(page, label);
  await btn(pickerOf(page), label).click();
  await expect(pickerOf(page)).toBeHidden();
  await expect(monthButton(page)).toContainText(label);
}
async function reopenJune(page: Page): Promise<void> {
  await page.reload();
  await btn(adminMenu(page), "Subscriptions").click();
  await expect(monthlyArea(page)).toBeVisible();
  await chooseMonth(page, "Jun 2026");
}
async function seed(request: APIRequestContext, owner: string, names: string[]): Promise<Record<string, string>> {
  const ids: Record<string, string> = {};
  for (const n of names) ids[n] = await makeCard(request, owner, n);
  const r = await send(request, owner, "PUT", SPENDING, { source: ids[names[0]], month: "2026-06", amount: 300 });
  expect(r.status).toBe(200);
  return ids;
}
async function addOffset(request: APIRequestContext, owner: string, note: string, amount: number, source: string): Promise<void> {
  const r = await send(request, owner, "POST", API, { note, amount, source, month: "2026-06" });
  expect(r.status).toBe(200);
}
const dbAmounts = (): Array<Record<string, unknown>> => (readDbFile().spending_amounts ?? []) as Array<Record<string, unknown>>;
async function visaStill300(page: Page): Promise<void> {
  await expect(monthlyArea(page).getByRole("listitem").filter({ hasText: "Visa Everyday" })).toContainText("SGD 300.00");
}

test("E2E-01: the owner adds a repayment and sees it listed for the month", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  await seed(request, owner, ["Visa Everyday"]);
  const { context, page } = await newOwnerContext(browser);
  await openDesk(page);
  await chooseMonth(page, "Jun 2026");
  await expect(area(page).getByText(EMPTY, { exact: true })).toBeVisible();
  await openAdd(page);
  await noteField(page).fill("Ben, dinner");
  await amountField(page).fill("80");
  await addWindow(page).getByLabel("Paid on", { exact: true }).selectOption({ label: "Visa Everyday" });
  await saveAdd(page);
  await expect(addWindow(page)).toHaveCount(0);
  await expect(listRows(page)).toHaveCount(1);
  await expect(rowOf(page, "Ben, dinner")).toContainText("Visa Everyday");
  await expect(rowOf(page, "Ben, dinner")).toContainText("SGD 80.00");
  await visaStill300(page);
  await expect(area(page).getByRole("status").filter({ hasText: "Repayment saved" })).toBeVisible();
  await openAdd(page);
  await expect(noteField(page)).toHaveValue("");
  await expect(amountField(page)).toHaveValue("");
  await btn(addWindow(page), "Cancel").click();
  expect(dbOffsets()).toHaveLength(1);
  expect(dbOffsets()[0].cents).toBe(8000);
  expect(dbAmounts().map((a) => a.cents)).toEqual([30000]);
  await context.close();
});

test("E2E-03: the owner changes a repayment and the change survives a reload", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await seed(request, owner, ["Visa Everyday"]);
  await addOffset(request, owner, "Ben, dinner", 80, ids["Visa Everyday"]);
  const { context, page } = await newOwnerContext(browser);
  await openDesk(page);
  await chooseMonth(page, "Jun 2026");
  await expect(rowOf(page, "Ben, dinner")).toContainText("SGD 80.00");
  await btn(area(page), "Change repayment Ben, dinner").click();
  const form = page.getByRole("dialog", { name: "Change repayment", exact: true });
  await form.getByLabel("Note", { exact: true }).fill("Ben, dinner and taxi");
  await form.getByLabel("Amount", { exact: true }).fill("95.50");
  await form.getByLabel("Paid on", { exact: true }).selectOption({ label: "Cash" });
  await btn(form, "Save repayment").click();
  await expect(listRows(page)).toHaveCount(1);
  await expect(rowOf(page, "Ben, dinner and taxi")).toContainText("Cash");
  await expect(rowOf(page, "Ben, dinner and taxi")).toContainText("SGD 95.50");
  expect(await list(page).innerText()).not.toContain("80.00");
  await visaStill300(page);
  await reopenJune(page);
  await expect(rowOf(page, "Ben, dinner and taxi")).toContainText("Cash");
  await expect(rowOf(page, "Ben, dinner and taxi")).toContainText("SGD 95.50");
  expect(await list(page).innerText()).not.toContain("80.00");
  await visaStill300(page);
  expect(dbAmounts().map((a) => a.cents)).toEqual([30000]);
  await context.close();
});

test("E2E-05: the owner deletes a repayment after confirming", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await seed(request, owner, ["Visa Everyday"]);
  await addOffset(request, owner, "Ben, dinner", 80, ids["Visa Everyday"]);
  const { context, page } = await newOwnerContext(browser);
  await openDesk(page);
  await chooseMonth(page, "Jun 2026");
  await btn(area(page), "Delete repayment Ben, dinner").click();
  await expect(area(page).getByText('Delete the repayment "Ben, dinner"? This cannot be undone.', { exact: true })).toBeVisible();
  await btn(area(page), "Cancel").click();
  await expect(rowOf(page, "Ben, dinner")).toBeVisible();
  expect(dbOffsets()).toHaveLength(1);
  await btn(area(page), "Delete repayment Ben, dinner").click();
  await btn(area(page), "Confirm delete repayment").click();
  await expect(area(page).getByRole("status").filter({ hasText: "Repayment deleted" })).toBeVisible();
  await expect(listRows(page)).toHaveCount(0);
  await expect(area(page).getByText(EMPTY, { exact: true })).toBeVisible();
  await visaStill300(page);
  await reopenJune(page);
  await expect(area(page).getByText(EMPTY, { exact: true })).toBeVisible();
  await expect(listRows(page)).toHaveCount(0);
  await visaStill300(page);
  expect(dbOffsets()).toEqual([]);
  await context.close();
});

test("E2E-07: the owner is refused a repayment that cannot be kept", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  await seed(request, owner, ["Visa Everyday"]);
  const { context, page } = await newOwnerContext(browser);
  await openDesk(page);
  await chooseMonth(page, "Jun 2026");
  await expect(area(page).getByText(EMPTY, { exact: true })).toBeVisible();
  await openAdd(page);
  await addWindow(page).getByLabel("Paid on", { exact: true }).selectOption({ label: "Cash" });
  const pairs: Array<[string, string, string]> = [
    ["Ben, dinner", "0", BAD_AMOUNT],
    ["Ben, dinner", "-5", BAD_AMOUNT],
    ["Ben, dinner", "10.123", BAD_AMOUNT],
    ["Ben, dinner", "1000000000.01", BAD_AMOUNT],
    ["", "20", BAD_NOTE],
    ["n".repeat(101), "20", BAD_NOTE],
  ];
  for (const [note, amount, text] of pairs) {
    await noteField(page).fill(note);
    await amountField(page).fill(amount);
    await saveAdd(page);
    await expect(addWindow(page).getByText(text, { exact: true })).toBeVisible();
    await expect(noteField(page)).toHaveValue(note);
    await expect(amountField(page)).toHaveValue(amount);
    await expect(listRows(page)).toHaveCount(0);
  }
  expect(dbOffsets()).toEqual([]);
  await context.close();
});

test("E2E-09: a repayment that cannot be saved keeps what was typed", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  await seed(request, owner, ["Visa Everyday"]);
  const { context, page } = await newOwnerContext(browser);
  await openDesk(page);
  await chooseMonth(page, "Jun 2026");
  await expect(area(page).getByText(EMPTY, { exact: true })).toBeVisible();
  setFlag("spendingUnreachable", true);
  await openAdd(page);
  await noteField(page).fill("Ben, dinner");
  await amountField(page).fill("80");
  await addWindow(page).getByLabel("Paid on", { exact: true }).selectOption({ label: "Visa Everyday" });
  await saveAdd(page);
  await expect(addWindow(page).getByRole("alert").filter({ hasText: "The repayment could not be saved." })).toBeVisible();
  await expect(noteField(page)).toHaveValue("Ben, dinner");
  await expect(amountField(page)).toHaveValue("80");
  await expect(listRows(page)).toHaveCount(0);
  setFlag("spendingUnreachable", false);
  await saveAdd(page);
  await expect(rowOf(page, "Ben, dinner")).toBeVisible();
  await expect(area(page).getByRole("status").filter({ hasText: "Repayment saved" })).toBeVisible();
  await context.close();
});

test("E2E-10: repayments that cannot be loaded show one message and a retry", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await seed(request, owner, ["Visa Everyday"]);
  await addOffset(request, owner, "Ben, dinner", 80, ids["Visa Everyday"]);
  setFlag("spendingUnreachable", true);
  const { context, page } = await newOwnerContext(browser);
  await page.goto(PANEL);
  await btn(adminMenu(page), "Subscriptions").click();
  await expect(area(page).getByText("The repayments could not be loaded.", { exact: true })).toBeVisible();
  await expect(btn(area(page), "Try again")).toBeVisible();
  await expect(area(page).getByText(EMPTY, { exact: true })).toHaveCount(0);
  await expect(listRows(page)).toHaveCount(0);
  await expect(cardsArea(page).getByText("The cards could not be loaded.", { exact: true })).toBeVisible();
  setFlag("spendingUnreachable", false);
  await btn(area(page), "Try again").click();
  await expect(cardsArea(page).getByText("Visa Everyday").first()).toBeVisible();
  await chooseMonth(page, "Jun 2026");
  await expect(rowOf(page, "Ben, dinner")).toBeVisible();
  await expect(area(page).getByText("The repayments could not be loaded.", { exact: true })).toHaveCount(0);
  await context.close();
});

async function twoOffsets(request: APIRequestContext, owner: string): Promise<void> {
  const ids = await seed(request, owner, ["Visa Everyday", "Amex Travel"]);
  await addOffset(request, owner, "Ben, dinner", 80, ids["Visa Everyday"]);
  await addOffset(request, owner, "Mia, tickets", 45, ids["Amex Travel"]);
}
async function deleteVisa(page: Page): Promise<void> {
  await btn(cardsArea(page), "Delete card Visa Everyday").click();
  const confirm = cardsArea(page).getByRole("group", { name: "Confirm card delete", exact: true });
  await btn(confirm, "Confirm delete card").click();
  await expect(btn(cardsArea(page), "Delete card Visa Everyday")).toHaveCount(0);
}

test("E2E-11: a held repayments read never shows a deleted card's repayment", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  await twoOffsets(request, owner);
  const { context, page } = await newOwnerContext(browser);
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let held = false;
  await page.route("**/api/admin/subscriptions/spending-offsets/**", async (route) => {
    if (route.request().method() !== "GET" || held) return route.continue();
    held = true;
    const response = await route.fetch();
    await gate;
    return route.fulfill({ response });
  });
  await openDesk(page);
  await chooseMonth(page, "Jun 2026");
  await expect.poll(() => held).toBe(true);
  await deleteVisa(page);
  await expect(area(page).getByText("Ben, dinner")).toHaveCount(0);
  release();
  await expect(rowOf(page, "Mia, tickets")).toBeVisible();
  await expect(area(page).getByText("Ben, dinner")).toHaveCount(0);
  await expect(listRows(page)).toHaveCount(1);
  await context.close();
});

test("E2E-16: deleting a card removes only that card's repayments", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  await twoOffsets(request, owner);
  const { context, page } = await newOwnerContext(browser);
  await openDesk(page);
  await chooseMonth(page, "Jun 2026");
  await expect(listRows(page)).toHaveCount(2);
  await deleteVisa(page);
  await expect(area(page).getByText("Ben, dinner")).toHaveCount(0);
  await expect(listRows(page)).toHaveCount(1);
  await reopenJune(page);
  await expect(listRows(page)).toHaveCount(1);
  await expect(area(page).getByText("Ben, dinner")).toHaveCount(0);
  await expect(rowOf(page, "Mia, tickets")).toContainText("Amex Travel");
  await expect(rowOf(page, "Mia, tickets")).toContainText("SGD 45.00");
  await context.close();
});

test("E2E-14 [guard]: repayments stay out of every other place", async ({ browser, request }) => {
  dbReset();
  const owner = await ownerCookie();
  const ids = await seed(request, owner, ["Visa Everyday"]);
  expect(ANSWER_DIR, "the test run sets ANTHROPIC_API_KEY to a stand-in").not.toBe("");
  fs.mkdirSync(ANSWER_DIR, { recursive: true });
  fs.writeFileSync(path.join(ANSWER_DIR, "assistant-reply"), "I can't help with repayments.");

  const { context, page } = await newOwnerContext(browser);
  const overviewHeading = page.getByRole("heading", { level: 2, name: "Overview", exact: true });
  const readOverview = async (): Promise<[string, string]> => {
    await page.goto(PANEL);
    await expect(overviewHeading).toBeVisible();
    await expect(page.getByRole("group", { name: "My tasks", exact: true })).toBeVisible();
    await expect(page.getByText("Loading your tasks")).toHaveCount(0);
    await expect(adminMenu(page)).not.toContainText("…");
    return [await adminMenu(page).innerText(), await page.locator("body").innerText()];
  };
  const [menuBefore, overviewBefore] = await readOverview();
  await addOffset(request, owner, "Ben, dinner", 80, ids["Visa Everyday"]);
  const [menuAfter, overviewAfter] = await readOverview();
  expect(menuAfter).toBe(menuBefore);
  expect(overviewAfter).toBe(overviewBefore);
  expect(menuAfter).not.toContain("Ben, dinner");
  expect(overviewAfter).not.toContain("Ben, dinner");

  const search = page.getByRole("combobox", { name: "Search entries", exact: true });
  await search.fill("Ben");
  await page.waitForTimeout(500);
  await expect(page.getByRole("option")).toHaveCount(0);

  const ask = await send(request, owner, "POST", "/api/admin/study-notes/ask/", { question: "What did Ben, dinner cost?" });
  expect(ask.text).not.toContain("Ben, dinner");
  expect(ask.text.toLowerCase()).not.toContain("repayment");
  for (const instruction of ["list my repayments", "delete the repayment Ben, dinner"]) {
    const r = await send(request, owner, "POST", "/api/admin/assistant/", { instruction });
    expect(r.text).not.toContain("proposal");
    expect(r.text).not.toContain("Ben, dinner");
  }
  expect(dbOffsets()).toHaveLength(1);
  for (const url of ["/", "/blog/", "/rss.xml", "/sitemap.xml"]) {
    const r = await send(request, null, "GET", url);
    expect(r.text, url).not.toContain("Ben, dinner");
    expect(r.text.toLowerCase(), url).not.toContain("repayment");
  }
  await context.close();
});

test("E2E-15: the standing documents say where repayments are kept", () => {
  const claude = fs.readFileSync("CLAUDE.md", "utf8");
  const reference = fs.readFileSync("Reference.md", "utf8");
  expect(claude).toContain("subscriptions/spending-offsets");
  expect(claude).toContain("spending_offsets");
  expect(reference).toContain("spending_offsets");
  const migration = path.join("supabase", "migrations", "20261218010000_spending_offsets.sql");
  expect(fs.existsSync(migration)).toBe(true);
  expect(fs.readFileSync(migration, "utf8")).toContain("references spending_cards (id) on delete cascade");
});
