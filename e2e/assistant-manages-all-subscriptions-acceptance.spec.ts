import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext, type Browser, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";

// Intent acceptance for "the Overview assistant handles everything in Subscriptions".
// Ids: §5.n = hard constraint n, §6.n = definition-of-done line n of
// docs/requirements/assistant-manages-all-subscriptions-intent.md. The answer service is the stand-in the slice specs use
// (the scripted model reply is the file `assistant-reply`; every request it receives is logged in `received.jsonl`).
test.describe.configure({ mode: "default" });

const afterPrefix = (value: string): string => (value.startsWith("stand-in:") ? value.slice("stand-in:".length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");
const ANSWER_DIR = afterPrefix(process.env.ANTHROPIC_API_KEY ?? "");
const SESSION_COOKIE = "authjs.session-token";
const PANEL = "/bright-warm-greenhouse/";
const ROUTE = "/api/admin/assistant/";
const SUBS = "/api/admin/subscriptions/";
const TAGS = "/api/admin/subscriptions/tags/";
const CARDS = "/api/admin/subscriptions/cards/";
const INCOME = "/api/admin/subscriptions/income/";
const SPENDING = "/api/admin/subscriptions/spending/";
const OFFSETS = "/api/admin/subscriptions/spending-offsets/";
const PAYMENT = "/api/admin/subscriptions/payment/";
const PUBLISH = "/api/admin/publish/";
const MONEY_ROUTES = [SUBS, TAGS, CARDS, INCOME, `${SPENDING}?year=2026`, OFFSETS, PAYMENT];
const setting = (name: string): string => process.env[name] ?? "";
const OWNER = { sub: "owner-1", email: setting("ADMIN_EMAIL"), name: "Owner Test", emailVerified: true };
const OTHER_EMAIL = "someone-else@example.test";

async function cookie(email = OWNER.email): Promise<string> {
  const token = await encode({ token: { ...OWNER, email }, secret: setting("AUTH_SECRET"), salt: SESSION_COOKIE, maxAge: 3600 });
  return SESSION_COOKIE + "=" + token;
}
function reset(): void {
  expect(DB_FILE, "the test run sets POSTGRES_URL to a stand-in").not.toBe("");
  expect(ANSWER_DIR, "the test run sets ANTHROPIC_API_KEY to a stand-in").not.toBe("");
  fs.rmSync(DB_FILE, { force: true });
  fs.writeFileSync(DB_FILE, JSON.stringify({ taskTimeNow: "2026-12-12T02:00:00.000Z", taskFinishNow: "2026-12-12T02:00:00.000Z" }));
  fs.mkdirSync(ANSWER_DIR, { recursive: true });
  for (const name of ["assistant-reply", "unset", "down", "delay-ms", "received.jsonl"]) {
    fs.rmSync(path.join(ANSWER_DIR, name), { force: true });
  }
}
const setReply = (value: unknown): void =>
  fs.writeFileSync(path.join(ANSWER_DIR, "assistant-reply"), typeof value === "string" ? value : JSON.stringify(value));
const receivedLines = (): string[] => {
  const file = path.join(ANSWER_DIR, "received.jsonl");
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, "utf8")
    .split("\n")
    .filter((l) => l.trim() !== "");
};
const sonnetBodies = (): string[] => receivedLines().filter((l) => l.includes("claude-sonnet-5-5"));

type Reply = { status: number; json: unknown; text: string };
async function send(request: APIRequestContext, method: string, url: string, data?: unknown, who: string | null = OWNER.email): Promise<Reply> {
  const headers: Record<string, string> = {};
  if (who !== null) headers.cookie = await cookie(who);
  let body: string | undefined;
  if (data !== undefined) {
    body = typeof data === "string" ? data : JSON.stringify(data);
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
  return { status: res.status(), json, text };
}
const ok = async (p: Promise<Reply>): Promise<Reply> => {
  const r = await p;
  expect(r.status).toBe(200);
  return r;
};

// ---- seeding through the existing owner-only routes ----
const addSub = async (request: APIRequestContext, name: string, price: number, currency = "SGD", period = "monthly", day = 14, month: number | null = null): Promise<string> =>
  ((await ok(send(request, "POST", SUBS, { name, price, currency, period, day, month }))).json as { subscription: { id: string } }).subscription.id;
const addTag = async (request: APIRequestContext, name: string): Promise<string> =>
  ((await ok(send(request, "POST", TAGS, { name }))).json as { tag: { id: string } }).tag.id;
const tagSub = async (request: APIRequestContext, subId: string, tagId: string): Promise<void> => {
  await ok(send(request, "PATCH", `${TAGS}?subscriptionId=${subId}`, { tagId }));
};
const addCard = async (request: APIRequestContext, name: string, currency = "SGD"): Promise<string> =>
  ((await ok(send(request, "POST", CARDS, { name, currency }))).json as { card: { id: string } }).card.id;
const payBy = async (request: APIRequestContext, subId: string, payer: string): Promise<void> => {
  await ok(send(request, "PUT", `${PAYMENT}?subscriptionId=${subId}`, { payer }));
};
const putIncome = async (request: APIRequestContext, amount: number, currency = "SGD"): Promise<void> => {
  await ok(send(request, "PUT", INCOME, { amount, currency }));
};
const putSpend = async (request: APIRequestContext, source: string, month: string, amount: number): Promise<void> => {
  await ok(send(request, "PUT", SPENDING, { source, month, amount }));
};
const addOffset = async (request: APIRequestContext, note: string, amount: number, source: string, month: string): Promise<string> =>
  ((await ok(send(request, "POST", OFFSETS, { note, amount, source, month }))).json as { offset: { id: string } }).offset.id;

// A snapshot of everything the assistant could touch, read through the owner-only routes.
async function snapshot(request: APIRequestContext): Promise<string> {
  const parts: unknown[] = [];
  for (const url of MONEY_ROUTES) parts.push((await send(request, "GET", url)).json);
  return JSON.stringify(parts);
}
const stored = async <T>(request: APIRequestContext, url: string, key: string): Promise<T[]> =>
  ((await send(request, "GET", url)).json as Record<string, T[]>)[key];

// ---- the browser ----
type Recorded = { method: string; path: string; body: string | null; host: string };
async function ownerPage(browser: Browser, size = { width: 1280, height: 900 }) {
  const base = test.info().project.use.baseURL ?? "http://localhost:3000";
  const context = await browser.newContext({ baseURL: base, viewport: size });
  await context.addCookies([{ name: SESSION_COOKIE, value: (await cookie()).slice(SESSION_COOKIE.length + 1), url: base }]);
  const page = await context.newPage();
  const requests: Recorded[] = [];
  page.on("request", (r) => {
    const u = new URL(r.url());
    requests.push({ method: r.method(), path: u.pathname, body: r.postData(), host: u.host });
  });
  await page.goto(PANEL);
  await expect(page.getByRole("heading", { name: "Overview" }).first()).toBeVisible();
  return { page, requests, base, close: () => context.close() };
}
const logOf = (page: Page): Locator => page.getByRole("log", { name: "Assistant chat" });
const grp = (page: Page, name: string): Locator => page.getByRole("group", { name, exact: true });
const fld = (group: Locator, name: string): Locator => group.getByRole("group", { name, exact: true });
const btn = (scope: Locator, name: string): Locator => scope.getByRole("button", { name, exact: true });
async function sendText(page: Page, text: string): Promise<void> {
  await page.getByRole("textbox", { name: "Instruction" }).fill(text);
  await page.getByRole("button", { name: "Send", exact: true }).click();
}
const moneyWrites = (requests: Recorded[]): string[] =>
  requests.filter((r) => r.method !== "GET" && r.path.startsWith(SUBS)).map((r) => r.method + " " + r.path);
const openSubscriptions = async (page: Page): Promise<void> => {
  await page.getByRole("button", { name: "Subscriptions", exact: true }).click();
};
const entryOf = (page: Page, name: string): Locator =>
  page
    .getByRole("list", { name: "Subscriptions", exact: true })
    .getByRole("listitem")
    .filter({ has: page.getByRole("heading", { level: 3, name, exact: true }) });
const tagItems = (page: Page): Locator =>
  page.getByRole("group", { name: "Subscription tags", exact: true }).getByRole("list", { name: "All subscription tags", exact: true }).getByRole("listitem");
const cardItems = (page: Page): Locator =>
  page.getByRole("group", { name: "Spending cards", exact: true }).getByRole("list", { name: "All spending cards", exact: true }).getByRole("listitem").filter({ hasNotText: /^Cash$/ });

// ---- scripted model replies (what the stand-in returns for each instruction) ----
const TAG_ADD = (name: string) => ({ kind: "sub-tag-add", name, leftOut: [] });
const TAG_EDIT = (target: string, name: string) => ({ kind: "sub-tag-edit", target, set: { name }, leftOut: [] });
const TAG_DEL = (target: string) => ({ kind: "sub-tag-delete", target });
const SUB_TAG = (target: string, tag: string) => ({ kind: "sub-edit", target, set: { tag }, leftOut: [] });
const CARD_ADD = (name: string, currency: string | null) => ({ kind: "card-add", name, currency, leftOut: [] });
const CARD_EDIT = (target: string, set: Record<string, string>) => ({ kind: "card-edit", target, set, leftOut: [] });
const CARD_DEL = (target: string) => ({ kind: "card-delete", target });
const INCOME_SET = (amount: number, currency: string | null) => ({ kind: "income-set", amount, currency });
const SPEND = (source: string, month: string | null, amount: number) => ({ kind: "spend-set", source, month, amount, currency: null });
const REPAY_ADD = (note: string, amount: number, source: string, month: string | null) => ({ kind: "repay-add", note, amount, source, month, leftOut: [] });
const REPAY_EDIT = (target: string, set: Record<string, unknown>) => ({ kind: "repay-edit", target, set, leftOut: [] });
const REPAY_DEL = (target: string) => ({ kind: "repay-delete", target });
const QUESTION = (question: string, source: string | null = null, month: string | null = null) => ({ kind: "sub-question", question, source, month });

test.beforeEach(() => reset());

// ------------------------------------------------------------------ §6 definition of done

test("E2E-ACC-01: a tag is added, renamed and deleted from the chat, each only after Approve, and the section shows it after a reload (§6.1)", async ({ browser, request }) => {
  const { page, requests, close } = await ownerPage(browser);
  setReply(TAG_ADD("Streaming"));
  await sendText(page, "add a tag Streaming");
  const add = grp(page, "Proposed tag");
  await expect(add).toContainText('Add the tag "Streaming"');
  expect(await stored(request, TAGS, "tags")).toEqual([]);
  await btn(add, "Approve").click();
  await expect(logOf(page)).toContainText("Tag added.");
  await page.reload();
  await openSubscriptions(page);
  await expect(tagItems(page)).toHaveCount(1);
  await expect(tagItems(page).first()).toContainText("Streaming");

  await page.getByRole("button", { name: "Overview", exact: true }).click();
  setReply(TAG_EDIT("Streaming", "Media"));
  await sendText(page, "rename the tag Streaming to Media");
  const edit = grp(page, "Proposed tag change");
  await expect(fld(edit, "Name")).toContainText("Before: Streaming");
  await expect(fld(edit, "Name")).toContainText("After: Media");
  await btn(edit, "Approve").click();
  await expect(logOf(page)).toContainText("Tag saved.");
  await page.reload();
  await openSubscriptions(page);
  await expect(tagItems(page).first()).toContainText("Media");

  await page.getByRole("button", { name: "Overview", exact: true }).click();
  setReply(TAG_DEL("Media"));
  await sendText(page, "delete the tag Media");
  const del = grp(page, "Proposed tag deletion");
  await expect(del).toContainText('Delete the tag "Media"');
  await btn(del, "Approve").click();
  expect((await stored(request, TAGS, "tags")).length).toBe(1);
  await btn(fld(del, "Confirm deletion"), "Confirm delete").click();
  await expect(logOf(page)).toContainText("Tag deleted.");
  await page.reload();
  await openSubscriptions(page);
  await expect(tagItems(page)).toHaveCount(0);
  expect(await stored(request, TAGS, "tags")).toEqual([]);
  expect(moneyWrites(requests).length).toBe(3);
  await close();
});

test("E2E-ACC-02: tagging a subscription, or clearing its tag, shows the old and new tag and leaves price and payment as they were (§6.2)", async ({ browser, request }) => {
  const net = await addSub(request, "Netflix", 15.9);
  const visa = await addCard(request, "Visa");
  await payBy(request, net, visa);
  const streaming = await addTag(request, "Streaming");
  const { page, close } = await ownerPage(browser);

  setReply(SUB_TAG("Netflix", "Streaming"));
  await sendText(page, "tag Netflix as Streaming");
  const g1 = grp(page, "Proposed subscription change");
  await expect(fld(g1, "Tag")).toContainText("Before: Not set");
  await expect(fld(g1, "Tag")).toContainText("After: Streaming");
  await expect(fld(g1, "Payment")).toContainText("Unchanged: Visa");
  await btn(g1, "Approve").click();
  await expect(logOf(page)).toContainText("Subscription saved.");
  await page.reload();
  await openSubscriptions(page);
  await expect(entryOf(page, "Netflix")).toContainText("Tag: Streaming");
  await expect(entryOf(page, "Netflix")).toContainText("Payment: Visa");
  const subs = await stored<{ price: number }>(request, SUBS, "subscriptions");
  expect(subs[0].price).toBe(15.9);
  expect(await stored(request, TAGS, "links")).toEqual([expect.objectContaining({ subscriptionId: net, tagId: streaming })]);

  await page.getByRole("button", { name: "Overview", exact: true }).click();
  setReply(SUB_TAG("Netflix", "not set"));
  await sendText(page, "clear the tag of Netflix");
  const g2 = grp(page, "Proposed subscription change");
  await expect(fld(g2, "Tag")).toContainText("Before: Streaming");
  await expect(fld(g2, "Tag")).toContainText("After: Not set");
  await btn(g2, "Approve").click();
  await expect(logOf(page)).toContainText("Subscription saved.");
  expect(await stored(request, TAGS, "links")).toEqual([]);
  await page.reload();
  await openSubscriptions(page);
  await expect(entryOf(page, "Netflix")).not.toContainText("Tag:");
  await expect(entryOf(page, "Netflix")).toContainText("Payment: Visa");
  expect((await stored<{ price: number }>(request, SUBS, "subscriptions"))[0].price).toBe(15.9);
  await close();
});

test("E2E-ACC-03: a card is added in SGD, renamed and deleted; the delete names what goes with it and nothing goes before the confirmation (§6.3)", async ({ browser, request }) => {
  const { page, requests, close } = await ownerPage(browser);
  setReply(CARD_ADD("Visa", "SGD"));
  await sendText(page, "add a Visa card in SGD");
  const add = grp(page, "Proposed card");
  await expect(add).toContainText('Add the card "Visa"');
  await expect(fld(add, "Currency")).toContainText("SGD");
  await btn(add, "Approve").click();
  await expect(logOf(page)).toContainText("Card added.");

  setReply(CARD_EDIT("Visa", { name: "Visa Gold" }));
  await sendText(page, "rename Visa to Visa Gold");
  const edit = grp(page, "Proposed card change");
  await expect(fld(edit, "Name")).toContainText("After: Visa Gold");
  await btn(edit, "Approve").click();
  await expect(logOf(page)).toContainText("Card saved.");
  await page.reload();
  await openSubscriptions(page);
  await expect(cardItems(page)).toHaveCount(1);
  await expect(cardItems(page).first()).toContainText("Visa Gold");
  await expect(cardItems(page).first()).toContainText("SGD");

  const card = (await stored<{ id: string }>(request, CARDS, "cards"))[0].id;
  await payBy(request, await addSub(request, "Netflix", 15.9), card);
  await putSpend(request, card, "2026-11", 120);
  await addOffset(request, "Ben", 10, card, "2026-11");
  await page.getByRole("button", { name: "Overview", exact: true }).click();
  setReply(CARD_DEL("Visa Gold"));
  await sendText(page, "delete my Visa Gold card");
  const del = grp(page, "Proposed card deletion");
  await expect(del).toContainText("Its monthly amounts will be removed.");
  await expect(del).toContainText("1 repayment will be removed.");
  await expect(del).toContainText("The payment link of 1 subscription will be removed: Netflix.");
  const mark = requests.length;
  await btn(del, "Approve").click();
  await expect(fld(del, "Confirm deletion")).toContainText('Delete "Visa Gold"? This cannot be undone.');
  expect(requests.slice(mark).filter((r) => r.method === "DELETE")).toEqual([]);
  expect((await stored(request, CARDS, "cards")).length).toBe(1);
  expect((await stored(request, OFFSETS, "offsets")).length).toBe(1);
  await btn(fld(del, "Confirm deletion"), "Confirm delete").click();
  await expect(logOf(page)).toContainText("Card deleted.");
  expect(await stored(request, CARDS, "cards")).toEqual([]);
  expect(await stored(request, OFFSETS, "offsets")).toEqual([]);
  expect((await stored(request, SUBS, "subscriptions")).length).toBe(1);
  await close();
});

test("E2E-ACC-04: adding a card with no currency shows SGD marked Suggested (§6.4)", async ({ browser, request }) => {
  setReply(CARD_ADD("Amex", null));
  const { page, close } = await ownerPage(browser);
  await sendText(page, "add a card called Amex");
  const add = grp(page, "Proposed card");
  await expect(fld(add, "Currency")).toContainText("SGD");
  await expect(fld(add, "Currency")).toContainText("Suggested");
  await expect(fld(add, "Name")).not.toContainText("Suggested");
  await btn(add, "Approve").click();
  await expect(logOf(page)).toContainText("Card added.");
  expect(await stored(request, CARDS, "cards")).toEqual([expect.objectContaining({ name: "Amex", currency: "SGD" })]);
  await close();
});

test("E2E-ACC-05: setting the income to 5000 SGD shows the old and new income and saves after Approve (§6.5)", async ({ browser, request }) => {
  await putIncome(request, 4000, "SGD");
  setReply(INCOME_SET(5000, "SGD"));
  const { page, close } = await ownerPage(browser);
  await sendText(page, "set my monthly income to 5000 SGD");
  const card = grp(page, "Proposed income change");
  await expect(fld(card, "Monthly income")).toContainText("Before: SGD 4,000.00");
  await expect(fld(card, "Monthly income")).toContainText("After: SGD 5,000.00");
  expect(((await send(request, "GET", INCOME)).json as { income: { amount: number } }).income.amount).toBe(4000);
  await btn(card, "Approve").click();
  await expect(logOf(page)).toContainText("Income saved.");
  expect(((await send(request, "GET", INCOME)).json as { income: { amount: number } }).income.amount).toBe(5000);
  await page.reload();
  await openSubscriptions(page);
  await expect(page.getByRole("group", { name: "Monthly income", exact: true })).toContainText("SGD 5,000.00");
  await close();
});

test("E2E-ACC-06: \"Visa spent 420 in November\" saves that amount; without a month the current Singapore month is shown as Suggested (§6.6)", async ({ browser, request }) => {
  const visa = await addCard(request, "Visa");
  const { page, close } = await ownerPage(browser);
  setReply(SPEND("Visa", "November", 420));
  await sendText(page, "Visa spent 420 in November");
  const g1 = grp(page, "Proposed spending");
  await expect(g1).toContainText("Spending for Visa in November 2026");
  await expect(fld(g1, "Card")).toContainText("Visa");
  await expect(fld(g1, "Month")).toContainText("November 2026");
  await expect(fld(g1, "Month")).not.toContainText("Suggested");
  await expect(fld(g1, "Amount")).toContainText("After: SGD 420.00");
  await btn(g1, "Approve").click();
  await expect(logOf(page)).toContainText("Amount saved.");
  expect(await stored(request, `${SPENDING}?year=2026`, "amounts")).toEqual([expect.objectContaining({ source: visa, month: "2026-11", amount: 420 })]);

  setReply(SPEND("Visa", null, 420));
  await sendText(page, "Visa spent 420");
  const g2 = grp(page, "Proposed spending").last();
  await expect(fld(g2, "Month")).toContainText("December 2026");
  await expect(fld(g2, "Month")).toContainText("Suggested");
  await expect(fld(g2, "Amount")).not.toContainText("Suggested");
  await btn(g2, "Approve").click();
  await expect(logOf(page).getByText("Amount saved.")).toHaveCount(2);
  const amounts = await stored<{ month: string; amount: number }>(request, `${SPENDING}?year=2026`, "amounts");
  expect(amounts.find((a) => a.month === "2026-12")?.amount).toBe(420);
  expect(amounts.find((a) => a.month === "2026-11")?.amount).toBe(420);
  await close();
});

test("E2E-ACC-07: a friend repayment is recorded, changed and deleted from the chat (a delete after confirmation) (§6.7)", async ({ browser, request }) => {
  const visa = await addCard(request, "Visa");
  const { page, close } = await ownerPage(browser);
  setReply(REPAY_ADD("Alex", 80, "Visa", "November"));
  await sendText(page, "Alex paid me back 80 on Visa in November");
  const add = grp(page, "Proposed repayment");
  await expect(add).toContainText('Add the repayment "Alex"');
  await expect(fld(add, "Amount")).toContainText("SGD 80.00");
  await expect(fld(add, "Month")).toContainText("November 2026");
  expect(await stored(request, OFFSETS, "offsets")).toEqual([]);
  await btn(add, "Approve").click();
  await expect(logOf(page)).toContainText("Repayment added.");
  expect(await stored(request, OFFSETS, "offsets")).toEqual([expect.objectContaining({ note: "Alex", amount: 80, source: visa, month: "2026-11" })]);

  setReply(REPAY_EDIT("Alex", { amount: 90 }));
  await sendText(page, "Alex actually paid 90");
  const edit = grp(page, "Proposed repayment change");
  await expect(fld(edit, "Amount")).toContainText("SGD 80.00");
  await expect(fld(edit, "Amount")).toContainText("SGD 90.00");
  await btn(edit, "Approve").click();
  await expect(logOf(page)).toContainText("Repayment saved.");
  expect((await stored<{ amount: number }>(request, OFFSETS, "offsets"))[0].amount).toBe(90);

  setReply(REPAY_DEL("Alex"));
  await sendText(page, "delete Alex's repayment");
  const del = grp(page, "Proposed repayment deletion");
  await expect(del).toContainText('Delete the repayment "Alex"');
  await btn(del, "Approve").click();
  await expect(fld(del, "Confirm deletion")).toContainText('Delete "Alex"? This cannot be undone.');
  expect((await stored(request, OFFSETS, "offsets")).length).toBe(1);
  await btn(fld(del, "Confirm deletion"), "Confirm delete").click();
  await expect(logOf(page)).toContainText("Repayment deleted.");
  expect(await stored(request, OFFSETS, "offsets")).toEqual([]);
  await close();
});

test("E2E-ACC-08: \"what do I spend a month on subscriptions?\" answers one monthly total per currency, the same as the section's totals (§6.8)", async ({ browser, request }) => {
  await addSub(request, "A", 10);
  await addSub(request, "B", 120, "SGD", "yearly", 3, 6);
  await addSub(request, "C", 5.5, "USD");
  setReply(QUESTION("monthly-total"));
  const { page, close } = await ownerPage(browser);
  await sendText(page, "what do I spend a month on subscriptions?");
  await expect(logOf(page)).toContainText("Monthly total: SGD 20.00, USD 5.50.");
  await expect(btn(logOf(page), "Approve")).toHaveCount(0);
  await openSubscriptions(page);
  const totals = page.getByRole("list", { name: "Monthly totals", exact: true });
  await expect(totals).toContainText("SGD");
  await expect(totals).toContainText("20.00");
  await expect(totals).toContainText("USD");
  await expect(totals).toContainText("5.50");
  await close();
});

test("E2E-ACC-09: \"what renews this week?\" lists the subscriptions within 7 Singapore days, the ones the section marks Coming up soon (§6.9)", async ({ browser, request }) => {
  await addSub(request, "Today", 1, "SGD", "monthly", 12);
  await addSub(request, "Edge", 1, "SGD", "monthly", 19);
  await addSub(request, "Late", 1, "SGD", "monthly", 20);
  await addSub(request, "Far", 1, "SGD", "monthly", 21);
  setReply(QUESTION("renewals"));
  const { page, close } = await ownerPage(browser);
  await sendText(page, "what renews this week?");
  await expect(logOf(page)).toContainText("Coming up soon: Today (Renews 12 Dec 2026); Edge (Renews 19 Dec 2026).");
  await openSubscriptions(page);
  await expect(entryOf(page, "Today")).toContainText("Coming up soon");
  await expect(entryOf(page, "Edge")).toContainText("Coming up soon");
  await expect(entryOf(page, "Late")).not.toContainText("Coming up soon");
  await expect(entryOf(page, "Far")).not.toContainText("Coming up soon");
  await close();
});

test("E2E-ACC-10: \"what did Visa spend in November?\" answers the stored amount, or says none is recorded (§6.10)", async ({ browser, request }) => {
  const visa = await addCard(request, "Visa", "USD");
  await putSpend(request, visa, "2026-11", 420);
  const { page, close } = await ownerPage(browser);
  setReply(QUESTION("card-month", "Visa", "November"));
  await sendText(page, "what did Visa spend in November?");
  await expect(logOf(page)).toContainText("Visa, November 2026: USD 420.00.");
  setReply(QUESTION("card-month", "Visa", "October"));
  await sendText(page, "what did Visa spend in October?");
  await expect(logOf(page)).toContainText("No amount is recorded for Visa in October 2026.");
  await expect(logOf(page)).not.toContainText("USD 0.00");
  await close();
});

test("E2E-ACC-11: through every kind of request, no stored subscription, card, tag, amount or repayment value is in the request sent to Anthropic (§6.11)", async ({ request }) => {
  const sub = await addSub(request, "Zq-Sub", 77.77, "SGD", "monthly", 20);
  const tag = await addTag(request, "Zq-Tag");
  await tagSub(request, sub, tag);
  const card = await addCard(request, "Zq-Card");
  await payBy(request, sub, card);
  await putSpend(request, card, "2026-11", 4321);
  await putIncome(request, 9876);
  const off = await addOffset(request, "Zq-Note", 55.55, card, "2026-11");
  const before = await snapshot(request);
  const secrets = ["Zq-Sub", "77.77", "Zq-Tag", "Zq-Card", "4321", "4,321", "9876", "9,876", "Zq-Note", "55.55", sub, tag, card, off];

  const replies: unknown[] = [
    TAG_ADD("Fresh"),
    TAG_EDIT("Zq-Tag", "Renamed"),
    TAG_DEL("Zq-Tag"),
    SUB_TAG("Zq-Sub", "Zq-Tag"),
    CARD_ADD("Fresh", null),
    CARD_EDIT("Zq-Card", { name: "Renamed" }),
    CARD_DEL("Zq-Card"),
    INCOME_SET(5000, "SGD"),
    SPEND("Zq-Card", "November", 420),
    REPAY_ADD("Fresh", 5, "Zq-Card", "November"),
    REPAY_EDIT("Zq-Note", { amount: 9 }),
    REPAY_DEL("Zq-Note"),
    ...["monthly-total", "renewals", "income", "left-over", "tags", "cards", "repayments"].map((q) => QUESTION(q)),
    QUESTION("card-month", "Zq-Card", "November"),
  ];
  let n = 0;
  for (const reply of replies) {
    setReply(reply);
    n += 1;
    const r = await send(request, "POST", ROUTE, { instruction: `request number ${n} please` });
    expect(r.status, JSON.stringify(reply)).toBe(200);
  }
  expect(sonnetBodies().length).toBe(replies.length);
  const all = receivedLines().join("\n");
  for (const secret of secrets) expect(all, secret).not.toContain(secret);
  expect(all).toContain("request number 1 please");
  expect(await snapshot(request)).toBe(before);
});

test("E2E-ACC-12: rejecting any proposal saves nothing (§6.12)", async ({ browser, request }) => {
  const net = await addSub(request, "Netflix", 15.9);
  const streaming = await addTag(request, "Streaming");
  await addTag(request, "Media");
  await tagSub(request, net, streaming);
  const visa = await addCard(request, "Visa");
  await putIncome(request, 4000);
  await putSpend(request, visa, "2026-11", 300);
  await addOffset(request, "Alex", 80, visa, "2026-11");
  const before = await snapshot(request);
  const { page, requests, close } = await ownerPage(browser);
  const mark = requests.length;
  const cases: { reply: unknown; text: string; card: string }[] = [
    { reply: TAG_ADD("Fresh"), text: "add a tag Fresh", card: "Proposed tag" },
    { reply: TAG_EDIT("Streaming", "Renamed"), text: "rename the tag Streaming to Renamed", card: "Proposed tag change" },
    { reply: TAG_DEL("Media"), text: "delete the tag Media", card: "Proposed tag deletion" },
    { reply: SUB_TAG("Netflix", "Media"), text: "tag Netflix as Media", card: "Proposed subscription change" },
    { reply: CARD_ADD("Amex", "USD"), text: "add a card Amex in USD", card: "Proposed card" },
    { reply: CARD_EDIT("Visa", { name: "Visa Gold" }), text: "rename Visa to Visa Gold", card: "Proposed card change" },
    { reply: CARD_DEL("Visa"), text: "delete my Visa card", card: "Proposed card deletion" },
    { reply: INCOME_SET(5000, "SGD"), text: "set my income to 5000 SGD", card: "Proposed income change" },
    { reply: SPEND("Visa", "November", 420), text: "Visa spent 420 in November", card: "Proposed spending" },
    { reply: REPAY_ADD("Bea", 5, "Visa", "November"), text: "Bea paid 5 on Visa in November", card: "Proposed repayment" },
    { reply: REPAY_EDIT("Alex", { amount: 90 }), text: "Alex actually paid 90", card: "Proposed repayment change" },
    { reply: REPAY_DEL("Alex"), text: "delete Alex's repayment", card: "Proposed repayment deletion" },
  ];
  for (const c of cases) {
    setReply(c.reply);
    await sendText(page, c.text);
    const g = grp(page, c.card).last();
    await expect(g).toBeVisible();
    await btn(g, "Reject").click();
    await expect(g).toContainText("Rejected");
  }
  expect(moneyWrites(requests.slice(mark))).toEqual([]);
  expect(await snapshot(request)).toBe(before);
  await page.reload();
  expect(await snapshot(request)).toBe(before);
  await close();
});

test("E2E-ACC-13: a signed-out visitor or a non-owner gets nothing from the assistant route, and the public site shows nothing about subscriptions (§6.13)", async ({ request }) => {
  const sub = await addSub(request, "Zq-Public-Sub", 33.33);
  const tag = await addTag(request, "Zq-Public-Tag");
  await tagSub(request, sub, tag);
  await addCard(request, "Zq-Public-Card");
  await putIncome(request, 8765);
  setReply(QUESTION("monthly-total"));
  const body = { instruction: "what do I spend a month on subscriptions?" };
  const anon = await send(request, "POST", ROUTE, body, null);
  expect(anon.status).toBe(401);
  const other = await send(request, "POST", ROUTE, body, OTHER_EMAIL);
  expect(other.status).toBe(403);
  for (const r of [anon, other]) {
    expect(r.text).not.toContain("33.33");
    expect(r.text).not.toContain("Zq-Public");
    expect(r.text).not.toContain("Monthly total");
  }
  expect(receivedLines()).toEqual([]);
  expect((await ok(send(request, "POST", PUBLISH))).status).toBe(200);
  for (const p of ["/", "/blog/", "/rss.xml", "/sitemap.xml"]) {
    const t = await (await request.get(p)).text();
    for (const marker of ["Zq-Public", "33.33", "8,765", "8765"]) expect(t, `${p} ${marker}`).not.toContain(marker);
  }
});

// ------------------------------------------------------------------ §5 hard constraints

test("E2E-ACC-14: asking for every kind of change saves nothing by itself, and a delete is not done by Approve alone (§5.1)", async ({ browser, request }) => {
  const net = await addSub(request, "Netflix", 15.9);
  const streaming = await addTag(request, "Streaming");
  await addTag(request, "Media");
  await tagSub(request, net, streaming);
  const visa = await addCard(request, "Visa");
  await putIncome(request, 4000);
  await addOffset(request, "Alex", 80, visa, "2026-11");
  const before = await snapshot(request);
  const { page, requests, close } = await ownerPage(browser);
  const mark = requests.length;
  const asks: { reply: unknown; text: string; card: string }[] = [
    { reply: TAG_ADD("Fresh"), text: "add a tag Fresh", card: "Proposed tag" },
    { reply: SUB_TAG("Netflix", "Media"), text: "tag Netflix as Media", card: "Proposed subscription change" },
    { reply: CARD_ADD("Amex", "USD"), text: "add a card Amex in USD", card: "Proposed card" },
    { reply: INCOME_SET(5000, "SGD"), text: "set my income to 5000 SGD", card: "Proposed income change" },
    { reply: SPEND("Visa", "November", 420), text: "Visa spent 420 in November", card: "Proposed spending" },
    { reply: REPAY_ADD("Bea", 5, "Visa", "November"), text: "Bea paid 5 on Visa in November", card: "Proposed repayment" },
  ];
  for (const a of asks) {
    setReply(a.reply);
    await sendText(page, a.text);
    await expect(grp(page, a.card).last()).toBeVisible();
  }
  expect(moneyWrites(requests.slice(mark))).toEqual([]);
  expect(await snapshot(request)).toBe(before);

  // A delete needs Approve and then its own confirmation; Approve alone removes nothing.
  const deletes: { reply: unknown; text: string; card: string }[] = [
    { reply: TAG_DEL("Streaming"), text: "delete the tag Streaming", card: "Proposed tag deletion" },
    { reply: CARD_DEL("Visa"), text: "delete my Visa card", card: "Proposed card deletion" },
    { reply: REPAY_DEL("Alex"), text: "delete Alex's repayment", card: "Proposed repayment deletion" },
  ];
  for (const d of deletes) {
    setReply(d.reply);
    await sendText(page, d.text);
    const g = grp(page, d.card).last();
    await btn(g, "Approve").click();
    await expect(fld(g, "Confirm deletion")).toBeVisible();
    await btn(fld(g, "Confirm deletion"), "Cancel").click();
    await expect(logOf(page)).toContainText("Nothing was deleted.");
  }
  expect(moneyWrites(requests.slice(mark))).toEqual([]);
  expect(await snapshot(request)).toBe(before);
  await close();
});

test("E2E-ACC-15: a card or tag delete proposal names its dependent records before Approve is pressed (§5.2)", async ({ browser, request }) => {
  const tag = await addTag(request, "Streaming");
  const net = await addSub(request, "Netflix", 15.9);
  const spot = await addSub(request, "Spotify", 9.9, "SGD", "monthly", 3);
  await tagSub(request, net, tag);
  await tagSub(request, spot, tag);
  const visa = await addCard(request, "Visa");
  await payBy(request, net, visa);
  await putSpend(request, visa, "2026-11", 120);
  await addOffset(request, "Ben", 10, visa, "2026-11");
  await addOffset(request, "Ann", 20, visa, "2026-11");
  const { page, close } = await ownerPage(browser);
  setReply(TAG_DEL("Streaming"));
  await sendText(page, "delete the tag Streaming");
  const t = grp(page, "Proposed tag deletion");
  await expect(t).toContainText("The tag is removed from 2 subscriptions: Netflix, Spotify.");
  await expect(t).toContainText("The subscriptions are kept.");
  await expect(btn(t, "Approve")).toBeVisible();
  setReply(CARD_DEL("Visa"));
  await sendText(page, "delete my Visa card");
  const c = grp(page, "Proposed card deletion");
  await expect(c).toContainText("Its monthly amounts will be removed.");
  await expect(c).toContainText("2 repayments will be removed.");
  await expect(c).toContainText("The payment link of 1 subscription will be removed: Netflix.");
  await expect(c).toContainText("The subscriptions are kept.");
  await expect(fld(c, "Confirm deletion")).toHaveCount(0);
  await close();
});

test("E2E-ACC-16: stored values are never sent out: only the typed words reach Anthropic, and Approve sends nothing to any outside service (§5.3)", async ({ browser, request }) => {
  const sub = await addSub(request, "Zq-Sub", 77.77);
  const tag = await addTag(request, "Zq-Tag");
  const card = await addCard(request, "Zq-Card");
  await addOffset(request, "Zq-Note", 55.55, card, "2026-11");
  await putIncome(request, 9876);
  const { page, requests, base, close } = await ownerPage(browser);
  const flows: { reply: unknown; text: string; card: string; done: string }[] = [
    { reply: CARD_EDIT("Zq-Card", { name: "Visa" }), text: "rename my card Zq-Card to Visa", card: "Proposed card change", done: "Card saved." },
    { reply: REPAY_EDIT("Zq-Note", { amount: 60 }), text: "change the repayment Zq-Note to 60", card: "Proposed repayment change", done: "Repayment saved." },
    { reply: INCOME_SET(5000, "SGD"), text: "set the income to 5000 SGD", card: "Proposed income change", done: "Income saved." },
  ];
  for (const f of flows) {
    setReply(f.reply);
    await sendText(page, f.text);
    const g = grp(page, f.card).last();
    await btn(g, "Approve").click();
    await expect(logOf(page)).toContainText(f.done);
  }
  const host = new URL(base).host;
  expect(requests.filter((r) => r.host !== host).map((r) => r.host)).toEqual([]);
  expect(sonnetBodies().length).toBe(flows.length);
  const all = receivedLines().join("\n");
  // The names the owner typed ("Zq-Card", "Zq-Note") are the owner's own words and may be sent; everything stored that
  // the owner did not type (other names, prices, amounts, ids) must not be.
  for (const secret of ["Zq-Sub", "Zq-Tag", "77.77", "55.55", "9876", "9,876", sub, tag, card]) {
    expect(all, secret).not.toContain(secret);
  }
  await close();
});

test("E2E-ACC-17: a read answer follows the data read at that moment: it changes when the stored data changes, with the same model reply (§5.4)", async ({ request }) => {
  await addSub(request, "A", 10);
  const ask = async (): Promise<string> => {
    setReply(QUESTION("monthly-total"));
    const r = await send(request, "POST", ROUTE, { instruction: "what do I spend a month?" });
    return ((r.json ?? {}) as { text?: string }).text ?? "";
  };
  expect(await ask()).toBe("Monthly total: SGD 10.00.");
  await addSub(request, "B", 5.5);
  expect(await ask()).toBe("Monthly total: SGD 15.50.");
  const subs = await stored<{ id: string; name: string }>(request, SUBS, "subscriptions");
  await ok(send(request, "DELETE", `${SUBS}?id=${subs.find((s) => s.name === "A")?.id}`));
  expect(await ask()).toBe("Monthly total: SGD 5.50.");
});

test("E2E-ACC-18: the assistant and the section routes refuse a signed-out visitor and a non-owner before reading the body, and the assistant itself writes nothing (§5.5)", async ({ request }) => {
  await addSub(request, "Netflix", 15.9);
  await addCard(request, "Visa");
  const before = await snapshot(request);
  for (const who of [null, OTHER_EMAIL]) {
    const want = who === null ? 401 : 403;
    const bad = await send(request, "POST", ROUTE, "this is not json {", who);
    expect(bad.status, `assistant ${who}`).toBe(want);
    for (const url of MONEY_ROUTES) {
      const get = await send(request, "GET", url, undefined, who);
      expect(get.status, `GET ${url} ${who}`).toBe(want);
      const writeMethod = url === INCOME || url.startsWith(SPENDING) || url === PAYMENT ? "PUT" : "POST";
      const target = url === PAYMENT ? `${PAYMENT}?subscriptionId=x` : url.split("?")[0];
      const write = await send(request, writeMethod, target, "not json {", who);
      expect(write.status, `${writeMethod} ${url} ${who}`).toBe(want);
    }
  }
  expect(receivedLines()).toEqual([]);
  // The owner's proposals and answers are read-only.
  for (const reply of [TAG_ADD("Fresh"), CARD_ADD("Amex", "USD"), INCOME_SET(5000, "SGD"), REPAY_ADD("Bea", 5, "Visa", "November"), QUESTION("cards")]) {
    setReply(reply);
    expect((await send(request, "POST", ROUTE, { instruction: "do it" })).status).toBe(200);
  }
  expect(await snapshot(request)).toBe(before);
});

test("E2E-ACC-19: changing a card's currency is refused: the proposal is marked, cannot be approved, and a rename keeps the currency (§5.6)", async ({ browser, request }) => {
  await addCard(request, "Visa", "USD");
  const { page, requests, close } = await ownerPage(browser);
  const mark = requests.length;
  setReply(CARD_EDIT("Visa", { currency: "EUR" }));
  await sendText(page, "make my Visa card EUR");
  const g = grp(page, "Proposed card change");
  await expect(fld(g, "Currency")).toContainText("A card's currency cannot be changed.");
  await expect(btn(g, "Approve")).toBeDisabled();
  expect(moneyWrites(requests.slice(mark))).toEqual([]);
  expect(await stored(request, CARDS, "cards")).toEqual([expect.objectContaining({ name: "Visa", currency: "USD" })]);

  setReply(CARD_EDIT("Visa", { name: "Visa Gold" }));
  await sendText(page, "rename Visa to Visa Gold");
  const rename = grp(page, "Proposed card change").last();
  await expect(fld(rename, "Currency")).toContainText("Unchanged: USD");
  await btn(rename, "Approve").click();
  await expect(logOf(page)).toContainText("Card saved.");
  expect(await stored(request, CARDS, "cards")).toEqual([expect.objectContaining({ name: "Visa Gold", currency: "USD" })]);
  await close();
});

test("E2E-ACC-20: nothing about subscriptions reaches the public pages, the feeds or the sitemap, even after Publish (§5.7)", async ({ browser, request }) => {
  const sub = await addSub(request, "Zq-Pub-Sub", 41.41);
  await tagSub(request, sub, await addTag(request, "Zq-Pub-Tag"));
  const card = await addCard(request, "Zq-Pub-Card");
  await putSpend(request, card, "2026-11", 6543);
  await addOffset(request, "Zq-Pub-Note", 12.34, card, "2026-11");
  await putIncome(request, 7654);
  const { page, close } = await ownerPage(browser);
  setReply(TAG_ADD("Zq-Pub-New"));
  await sendText(page, "add a tag Zq-Pub-New");
  await btn(grp(page, "Proposed tag"), "Approve").click();
  await expect(logOf(page)).toContainText("Tag added.");
  await close();
  await ok(send(request, "POST", PUBLISH));
  for (const p of ["/", "/blog/", "/rss.xml", "/sitemap.xml", "/robots.txt"]) {
    const t = await (await request.get(p)).text();
    for (const marker of ["Zq-Pub", "41.41", "6543", "6,543", "12.34", "7654", "7,654"]) expect(t, `${p} ${marker}`).not.toContain(marker);
  }
  const sitemap = await (await request.get("/sitemap.xml")).text();
  expect(sitemap).not.toContain("subscription");
});

test("E2E-ACC-21: a change that does not mention the tag or the payment leaves both as they were and sends no tag or payment request (§5.8)", async ({ browser, request }) => {
  const net = await addSub(request, "Netflix", 15.9);
  const streaming = await addTag(request, "Streaming");
  await tagSub(request, net, streaming);
  const visa = await addCard(request, "Visa");
  await payBy(request, net, visa);
  setReply({ kind: "sub-edit", target: "Netflix", set: { price: 17.9 }, leftOut: [] });
  const { page, requests, close } = await ownerPage(browser);
  const mark = requests.length;
  await sendText(page, "change Netflix to SGD 17.90");
  const g = grp(page, "Proposed subscription change");
  await expect(fld(g, "Price")).toContainText("After: 17.90");
  await expect(fld(g, "Tag")).not.toContainText("Before:");
  await expect(fld(g, "Payment")).not.toContainText("Before:");
  await btn(g, "Approve").click();
  await expect(logOf(page)).toContainText("Subscription saved.");
  const writes = requests.slice(mark).filter((r) => r.method !== "GET" && (r.path.startsWith(TAGS) || r.path.startsWith(PAYMENT)));
  expect(writes).toEqual([]);
  expect((await stored<{ price: number }>(request, SUBS, "subscriptions"))[0].price).toBe(17.9);
  expect(await stored(request, TAGS, "links")).toEqual([expect.objectContaining({ subscriptionId: net, tagId: streaming })]);
  await page.reload();
  await openSubscriptions(page);
  await expect(entryOf(page, "Netflix")).toContainText("Tag: Streaming");
  await expect(entryOf(page, "Netflix")).toContainText("Payment: Visa");
  await close();
});
