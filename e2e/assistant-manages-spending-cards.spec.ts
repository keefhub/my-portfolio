import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext, type Browser, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "default" });

// Loaded by a computed path so the file type-checks before the exports exist.
type Loose = { [key: string]: Loose } & ((...args: unknown[]) => Loose);
const load = (name: string): Promise<Loose> => import(`../src/lib/admin/${name}`);

const afterPrefix = (value: string): string => (value.startsWith("stand-in:") ? value.slice("stand-in:".length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");
const ANSWER_DIR = afterPrefix(process.env.ANTHROPIC_API_KEY ?? "");
const ROUTE = "/api/admin/assistant/";
const SUBS = "/api/admin/subscriptions/";
const SESSION_COOKIE = "authjs.session-token";
const setting = (name: string): string => process.env[name] ?? "";
const OWNER = { sub: "owner-1", email: setting("ADMIN_EMAIL"), name: "Owner Test", emailVerified: true };

async function cookie(): Promise<string> {
  const token = await encode({ token: { ...OWNER }, secret: setting("AUTH_SECRET"), salt: SESSION_COOKIE, maxAge: 3600 });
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
function setReply(value: unknown): void {
  fs.writeFileSync(path.join(ANSWER_DIR, "assistant-reply"), typeof value === "string" ? value : JSON.stringify(value));
}
type Reply = { status: number; json: unknown };
async function send(request: APIRequestContext, method: string, url: string, data?: unknown): Promise<Reply> {
  const headers: Record<string, string> = { cookie: await cookie() };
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
  return { status: res.status(), json };
}
const ask = (request: APIRequestContext, instruction: string): Promise<Reply> => send(request, "POST", ROUTE, { instruction });
type Proposal = { content: Record<string, unknown>; problems: Record<string, string>; suggested?: string[] };
const proposalOf = (r: Reply): Proposal => (r.json as { proposal: Proposal }).proposal;
const kindOf = (r: Reply): string => (r.json as { kind: string }).kind;
const msg = (reason: string, text: string) => ({ kind: "message", reason, text });

test.beforeEach(() => reset());

test("E2E-02: the currency default is a policy of its own and asks nothing", async () => {
  const mod = (await load("assistantSuggest")) as unknown as {
    missingFacts(section: string, content: unknown): string[];
    suggestedKeys(section: string, content: unknown, text: string): string[];
    isSuggestedKeys(keys: unknown): boolean;
  };
  const missing = mod.missingFacts("subscriptions", { name: "Hulu", price: null, currency: null, day: null });
  expect(missing).toContain("price");
  expect(missing).toContain("day");
  expect(missing).not.toContain("currency");
  expect(mod.suggestedKeys("subscriptions", { currency: "SGD" }, "add Hulu")).toEqual(["currency"]);
  expect(mod.suggestedKeys("subscriptions", { currency: "SGD" }, "add Hulu in SGD")).toEqual([]);
  expect(mod.suggestedKeys("spending-cards", { currency: "SGD" }, "add a card Amex")).toEqual(["currency"]);
  expect(mod.missingFacts("spending-cards", { name: "", currency: null })).toEqual(["name"]);
  expect(mod.isSuggestedKeys(["currency"])).toBe(true);
});

test("E2E-03: a subscription with no currency named is proposed in SGD, marked, and saved", async ({ request }) => {
  setReply({ kind: "sub-add", name: "Netflix", price: 15.9, currency: null, period: "monthly", day: 3, month: null, payment: null, tag: null, leftOut: [] });
  const r = await ask(request, "add a subscription Netflix 15.90 monthly on the 3rd");
  expect(r.status).toBe(200);
  expect(kindOf(r)).toBe("list-add");
  const p = proposalOf(r);
  expect(p.content).toEqual({ name: "Netflix", price: 15.9, currency: "SGD", period: "monthly", day: 3, month: null });
  expect(p.problems).toEqual({});
  expect(p.suggested ?? []).toContain("currency");
  expect(p.suggested ?? []).not.toContain("price");
  expect(p.suggested ?? []).not.toContain("period");
  const saved = await send(request, "POST", SUBS, p.content);
  expect(saved.status).toBe(200);
  const list = ((await send(request, "GET", SUBS)).json as { subscriptions: Record<string, unknown>[] }).subscriptions;
  expect(list).toHaveLength(1);
  expect(list[0]).toMatchObject({ price: 15.9, currency: "SGD", period: "monthly", day: 3 });
});

test("E2E-04: a typed currency is not marked, an unlisted one is kept and refused, an edit keeps the stored one", async ({ request }) => {
  const old = await send(request, "POST", SUBS, { name: "Old Magazine", price: 24, currency: "USD", period: "yearly", day: 3, month: 5 });
  expect(old.status).toBe(200);

  setReply({ kind: "sub-add", name: "Hulu", price: 10, currency: "SGD", period: "monthly", day: 5, month: null, leftOut: [] });
  const typed = await ask(request, "add Hulu SGD 10 monthly on the 5th");
  expect(kindOf(typed)).toBe("list-add");
  expect(proposalOf(typed).content.currency).toBe("SGD");
  expect(proposalOf(typed).suggested ?? []).not.toContain("currency");
  expect(proposalOf(typed).problems).toEqual({});

  setReply({ kind: "sub-add", name: "Hulu", price: 10, currency: "CHF", period: "monthly", day: 5, month: null, leftOut: [] });
  const bad = await ask(request, "add Hulu CHF 10 monthly on the 5th");
  expect(kindOf(bad)).toBe("list-add");
  expect(proposalOf(bad).content.currency).toBe("CHF");
  expect(proposalOf(bad).problems).toEqual({ currency: "Choose a currency from the list." });
  expect(proposalOf(bad).suggested ?? []).not.toContain("currency");

  // The contrast: the same add with no currency typed takes the marked default, never the unlisted one.
  setReply({ kind: "sub-add", name: "Hulu", price: 10, currency: null, period: "monthly", day: 5, month: null, leftOut: [] });
  const none = await ask(request, "add Hulu 10 monthly on the 5th");
  expect(kindOf(none)).toBe("list-add");
  expect(proposalOf(none).content.currency).toBe("SGD");
  expect(proposalOf(none).suggested ?? []).toContain("currency");

  setReply({ kind: "sub-edit", target: "Old Magazine", set: { price: 30 }, leftOut: [] });
  const edit = await ask(request, "Old Magazine is now 30");
  expect(kindOf(edit)).toBe("list-edit");
  const e = (edit.json as { edit: { before: Record<string, unknown>; after: Record<string, unknown>; suggested?: string[] } }).edit;
  expect(e.before.currency).toBe("USD");
  expect(e.after).toMatchObject({ price: 30, currency: "USD" });
  expect(e.suggested ?? []).not.toContain("currency");
});

test("E2E-05: no question about the currency; the default is marked once price and day are given", async ({ request }) => {
  setReply({ kind: "sub-add", name: "Hulu", price: null, currency: null, period: "monthly", day: null, month: null, leftOut: [] });
  const first = await ask(request, "add Hulu a month");
  expect(first.json).toEqual(msg("ask", 'What are the price and renewal day of the subscription "Hulu"?'));

  setReply({ kind: "sub-add", name: "Hulu", price: 10, currency: null, period: "monthly", day: 5, month: null, leftOut: [] });
  const second = await ask(request, "add Hulu, 10 a month, renews on the 5th");
  expect(kindOf(second)).toBe("list-add");
  expect(proposalOf(second).content).toMatchObject({ name: "Hulu", price: 10, currency: "SGD", period: "monthly", day: 5 });
  expect(proposalOf(second).suggested ?? []).toContain("currency");
});

test("E2E-01: cardDependents reads the snapshot of cards, payments and repayments", async () => {
  const mod = (await load("assistantMoneyData")) as unknown as {
    cardDependents(id: string, data: unknown): { subscriptions: { id: string; name: string }[]; repayments: number };
  };
  const sub = (id: string, name: string, day: number) => ({ id, name, price: 9.9, currency: "SGD", period: "monthly", day, month: null });
  const netflix = sub("s1", "Netflix", 14);
  const spotify = sub("s2", "Spotify", 3);
  const hulu = sub("s3", "Hulu", 8);
  const offset = (id: string, source: string) => ({ id, note: "friend", amount: 5, source, month: "2026-12" });
  const data = {
    subscriptions: [netflix, spotify, hulu],
    tags: [],
    tagLinks: [],
    cards: [
      { id: "c1", name: "Visa", currency: "SGD" },
      { id: "c2", name: "Amex", currency: "SGD" },
    ],
    payments: [
      { subscriptionId: "s1", payer: "c1" },
      { subscriptionId: "s2", payer: "c1" },
      { subscriptionId: "s3", payer: "cash" },
    ],
    offsets: [offset("o1", "c1"), offset("o2", "c1"), offset("o3", "cash")],
  };
  expect(mod.cardDependents("c1", data)).toEqual({ subscriptions: [netflix, spotify], repayments: 2 });
  expect(mod.cardDependents("c2", data)).toEqual({ subscriptions: [], repayments: 0 });
  expect(mod.cardDependents("cash", data)).toEqual({ subscriptions: [], repayments: 0 });
  expect(mod.cardDependents("nope", data)).toEqual({ subscriptions: [], repayments: 0 });
});

// ---- Step 3: cards as a list section (browser rows) ----
const CARDS = "/api/admin/subscriptions/cards/";
const PAYMENT = "/api/admin/subscriptions/payment/";
const OFFSETS = "/api/admin/subscriptions/spending-offsets/";
const SPENDING = "/api/admin/subscriptions/spending/";
const UNCLEAR = "The assistant could not prepare a card change from that. Nothing was changed. Try rewording it.";
type Card = { id: string; name: string; currency: string };
type Recorded = { method: string; path: string };

const addCardApi = async (request: APIRequestContext, name: string, currency = "SGD"): Promise<string> => {
  const r = await send(request, "POST", CARDS, { name, currency });
  expect(r.status).toBe(200);
  return (r.json as { card: { id: string } }).card.id;
};
const cardsOf = async (request: APIRequestContext): Promise<{ name: string; currency: string }[]> =>
  ((await send(request, "GET", CARDS)).json as { cards: Card[] }).cards.map((c) => ({ name: c.name, currency: c.currency }));
async function ownerPage(browser: Browser) {
  const base = test.info().project.use.baseURL ?? "http://localhost:3000";
  const context = await browser.newContext({ baseURL: base, viewport: { width: 1280, height: 900 } });
  const value = (await cookie()).slice((SESSION_COOKIE + "=").length);
  await context.addCookies([{ name: SESSION_COOKIE, value, url: base }]);
  const page = await context.newPage();
  const requests: Recorded[] = [];
  page.on("request", (r) => requests.push({ method: r.method(), path: new URL(r.url()).pathname }));
  await page.goto("/bright-warm-greenhouse/");
  await expect(page.getByRole("heading", { name: "Overview" }).first()).toBeVisible();
  return { page, requests, close: () => context.close() };
}
const logOf = (page: Page): Locator => page.getByRole("log", { name: "Assistant chat" });
const grp = (page: Page, name: string): Locator => page.getByRole("group", { name, exact: true });
const field = (group: Locator, name: string): Locator => group.getByRole("group", { name, exact: true });
const btn = (scope: Locator, name: string): Locator => scope.getByRole("button", { name, exact: true });
async function sendInstruction(page: Page, text: string): Promise<void> {
  await page.getByRole("textbox", { name: "Instruction" }).fill(text);
  await page.getByRole("button", { name: "Send", exact: true }).click();
}
const cardWrites = (requests: Recorded[]): Recorded[] => requests.filter((r) => r.path.startsWith(CARDS) && r.method !== "GET");
const addGroup = (page: Page): Locator => grp(page, "Proposed card");
const editGroup = (page: Page): Locator => grp(page, "Proposed card change");
const delGroup = (page: Page): Locator => grp(page, "Proposed card deletion");
const CARD_ADD = (name: string | null, currency: string | null) => ({ kind: "card-add", name, currency, leftOut: [] });
const CARD_EDIT = (target: string, set: Record<string, string>) => ({ kind: "card-edit", target, set, leftOut: [] });
const CARD_DEL = (target: string) => ({ kind: "card-delete", target });
async function openSubscriptions(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Subscriptions", exact: true }).click();
}
const cardItems = (page: Page): Locator =>
  page.getByRole("group", { name: "Spending cards", exact: true }).getByRole("list", { name: "All spending cards", exact: true }).getByRole("listitem").filter({ hasNotText: /^Cash$/ });
const answerEntries = (): { body: Record<string, unknown> }[] =>
  fs
    .readFileSync(path.join(ANSWER_DIR, "received.jsonl"), "utf8")
    .split("\n")
    .filter((l) => l.trim() !== "")
    .map((l) => JSON.parse(l) as { body: Record<string, unknown> })
    .filter((e) => e.body?.model === "claude-sonnet-5-5");

test.describe("assistant spending cards browser flows", () => {
  test.describe.configure({ mode: "default" });

  test("E2E-06: an added card saves only after Approve and is listed after a reload", async ({ browser, request }) => {
    setReply(CARD_ADD("Visa", "SGD"));
    const { page, close } = await ownerPage(browser);
    await sendInstruction(page, "add a card Visa in SGD");
    const group = addGroup(page);
    await expect(group).toBeVisible();
    await expect(group).toContainText('Add the card "Visa"');
    await expect(field(group, "Name")).toContainText("Visa");
    await expect(field(group, "Currency")).toContainText("SGD");
    await expect(field(group, "Currency")).not.toContainText("Suggested");
    await expect(btn(group, "Approve")).toBeEnabled();
    expect(await cardsOf(request)).toEqual([]);
    await btn(group, "Approve").click();
    await expect(logOf(page)).toContainText("Card added.");
    await page.reload();
    await openSubscriptions(page);
    await expect(cardItems(page)).toHaveCount(1);
    await expect(cardItems(page).first()).toContainText("Visa");
    await expect(cardItems(page).first()).toContainText("SGD");
    await close();
  });

  test("E2E-07: no currency named gives a marked SGD default", async ({ browser, request }) => {
    setReply(CARD_ADD("Amex", null));
    const { page, close } = await ownerPage(browser);
    await sendInstruction(page, "add a card Amex");
    const group = addGroup(page);
    await expect(group).toBeVisible();
    await expect(field(group, "Currency")).toContainText("SGD");
    await expect(field(group, "Currency")).toContainText("Suggested");
    await expect(field(group, "Name")).not.toContainText("Suggested");
    await btn(group, "Approve").click();
    await expect(logOf(page)).toContainText("Card added.");
    await page.reload();
    await openSubscriptions(page);
    await expect(cardItems(page)).toHaveCount(1);
    await expect(cardItems(page).first()).toContainText("Amex");
    await expect(cardItems(page).first()).toContainText("SGD");
    expect(await cardsOf(request)).toEqual([{ name: "Amex", currency: "SGD" }]);

    setReply(CARD_ADD("Diners", "USD"));
    await page.getByRole("button", { name: "Overview", exact: true }).click();
    await sendInstruction(page, "add a card Diners in USD");
    const second = addGroup(page).last();
    await expect(second).toContainText('Add the card "Diners"');
    await expect(field(second, "Currency")).toContainText("USD");
    await expect(field(second, "Currency")).not.toContainText("Suggested");
    await close();
  });

  test("E2E-08: a rename sends the name only and keeps the payment", async ({ browser, request }) => {
    const visa = await addCardApi(request, "Visa", "USD");
    const sub = await send(request, "POST", SUBS, { name: "Netflix", price: 15.9, currency: "USD", period: "monthly", day: 14, month: null });
    const subId = (sub.json as { subscription: { id: string } }).subscription.id;
    expect((await send(request, "PUT", `${PAYMENT}?subscriptionId=${subId}`, { payer: visa })).status).toBe(200);
    setReply(CARD_EDIT("Visa", { name: "Visa Gold" }));
    const { page, requests, close } = await ownerPage(browser);
    await sendInstruction(page, "rename the Visa card to Visa Gold");
    const group = editGroup(page);
    await expect(group).toBeVisible();
    await expect(group).toContainText('Change to the card "Visa"');
    await expect(field(group, "Name")).toContainText("Before: Visa");
    await expect(field(group, "Name")).toContainText("After: Visa Gold");
    await expect(field(group, "Currency")).toContainText("Unchanged: USD");
    await expect(field(group, "Currency")).not.toContainText("Suggested");
    expect(await cardsOf(request)).toEqual([{ name: "Visa", currency: "USD" }]);
    const mark = requests.length;
    await btn(group, "Approve").click();
    await expect(logOf(page)).toContainText("Card saved.");
    const writes = cardWrites(requests.slice(mark));
    expect(writes).toHaveLength(1);
    expect(writes[0].method).toBe("PUT");
    await page.reload();
    await openSubscriptions(page);
    await expect(cardItems(page)).toHaveCount(1);
    await expect(cardItems(page).first()).toContainText("Visa Gold");
    await expect(cardItems(page).first()).toContainText("USD");
    const pay = (await send(request, "GET", PAYMENT)).json as { payments: { subscriptionId: string; payer: string }[] };
    expect(pay.payments).toEqual([expect.objectContaining({ subscriptionId: subId, payer: visa })]);
    await close();
  });

  test("E2E-09: Reject and Cancel save nothing and keep the card, its amount and repayment", async ({ browser, request }) => {
    const visa = await addCardApi(request, "Visa", "SGD");
    expect((await send(request, "PUT", SPENDING, { source: visa, month: "2026-06", amount: 300 })).status).toBe(200);
    expect((await send(request, "POST", OFFSETS, { note: "Ben", amount: 80, source: visa, month: "2026-06" })).status).toBe(200);
    const { page, requests, close } = await ownerPage(browser);
    const mark = requests.length;

    setReply(CARD_ADD("Visa2", "SGD"));
    await sendInstruction(page, "add a card Visa2 in SGD");
    await expect(addGroup(page)).toBeVisible();
    await btn(addGroup(page), "Reject").click();
    await expect(logOf(page)).toContainText("Nothing was changed.");

    setReply(CARD_EDIT("Visa", { name: "Visa3" }));
    await sendInstruction(page, "rename Visa to Visa3");
    await expect(editGroup(page)).toBeVisible();
    await btn(editGroup(page), "Reject").click();
    await expect(logOf(page).getByText("Nothing was changed.")).toHaveCount(2);

    setReply(CARD_DEL("Visa"));
    await sendInstruction(page, "delete the Visa card");
    const del = delGroup(page);
    await expect(del).toBeVisible();
    await btn(del, "Approve").click();
    await expect(field(del, "Confirm deletion")).toContainText('Delete "Visa"? This cannot be undone.');
    await btn(field(del, "Confirm deletion"), "Cancel").click();
    await expect(logOf(page)).toContainText("Nothing was deleted.");
    expect(cardWrites(requests.slice(mark))).toEqual([]);
    await page.reload();
    expect(await cardsOf(request)).toEqual([{ name: "Visa", currency: "SGD" }]);
    const amounts = (await send(request, "GET", `${SPENDING}?year=2026`)).json as { amounts: unknown[] };
    expect(amounts.amounts).toHaveLength(1);
    const offsets = (await send(request, "GET", OFFSETS)).json as { offsets: unknown[] };
    expect(offsets.offsets).toHaveLength(1);
    await close();
  });

  test("E2E-10: a card the section cannot hold is marked and cannot be approved", async ({ browser, request }) => {
    await addCardApi(request, "Visa", "SGD");
    const { page, requests, close } = await ownerPage(browser);
    const mark = requests.length;

    setReply(CARD_ADD("visa", "SGD"));
    await sendInstruction(page, "add a card visa in SGD");
    await expect(addGroup(page)).toHaveCount(1);
    await expect(field(addGroup(page).last(), "Name")).toContainText("visa");
    await expect(field(addGroup(page).last(), "Name")).toContainText("A card with that name already exists.");
    await expect(btn(addGroup(page).last(), "Approve")).toBeDisabled();

    setReply(CARD_ADD("Cash", "SGD"));
    await sendInstruction(page, "add a card Cash in SGD");
    await expect(addGroup(page)).toHaveCount(2);
    await expect(field(addGroup(page).last(), "Name")).toContainText("Cash is always listed; use another name.");
    await expect(btn(addGroup(page).last(), "Approve")).toBeDisabled();

    const long = "a".repeat(61);
    setReply(CARD_ADD(long, "SGD"));
    await sendInstruction(page, "add a card " + long + " in SGD");
    await expect(addGroup(page)).toHaveCount(3);
    await expect(field(addGroup(page).last(), "Name")).toContainText("A card name can be at most 60 characters.");
    await expect(btn(addGroup(page).last(), "Approve")).toBeDisabled();

    setReply(CARD_EDIT("Visa", { currency: "EUR" }));
    await sendInstruction(page, "change the Visa card to EUR");
    await expect(editGroup(page)).toHaveCount(1);
    await expect(field(editGroup(page).last(), "Currency")).toContainText("EUR");
    await expect(field(editGroup(page).last(), "Currency")).toContainText("A card's currency cannot be changed.");
    await expect(btn(editGroup(page).last(), "Approve")).toBeDisabled();

    setReply(CARD_ADD("Zed", "CHF"));
    await sendInstruction(page, "add a card Zed in CHF");
    await expect(addGroup(page)).toHaveCount(4);
    await expect(field(addGroup(page).last(), "Currency")).toContainText("CHF");
    await expect(field(addGroup(page).last(), "Currency")).toContainText("Choose one of the supported currencies.");
    await expect(btn(addGroup(page).last(), "Approve")).toBeDisabled();

    expect(cardWrites(requests.slice(mark))).toEqual([]);
    expect(await cardsOf(request)).toEqual([{ name: "Visa", currency: "SGD" }]);
    await close();
  });

  test("E2E-11: 60 characters pass, other capitals pass, a duplicate does not, names are trimmed", async ({ browser, request }) => {
    await addCardApi(request, "Visa", "SGD");
    await addCardApi(request, "Amex", "SGD");
    const { page, close } = await ownerPage(browser);

    setReply(CARD_ADD("b".repeat(60), "SGD"));
    await sendInstruction(page, "add a card " + "b".repeat(60) + " in SGD");
    await expect(addGroup(page)).toHaveCount(1);
    await expect(field(addGroup(page).last(), "Name")).not.toContainText("Problem:");
    await expect(btn(addGroup(page).last(), "Approve")).toBeEnabled();

    setReply(CARD_EDIT("Visa", { name: "VISA" }));
    await sendInstruction(page, "rename Visa to VISA");
    await expect(editGroup(page)).toHaveCount(1);
    await expect(field(editGroup(page).last(), "Name")).toContainText("Before: Visa");
    await expect(field(editGroup(page).last(), "Name")).toContainText("After: VISA");
    await expect(field(editGroup(page).last(), "Name")).not.toContainText("already exists");
    await expect(btn(editGroup(page).last(), "Approve")).toBeEnabled();

    setReply(CARD_EDIT("Visa", { name: "amex" }));
    await sendInstruction(page, "rename Visa to amex");
    await expect(editGroup(page)).toHaveCount(2);
    await expect(field(editGroup(page).last(), "Name")).toContainText("A card with that name already exists.");
    await expect(btn(editGroup(page).last(), "Approve")).toBeDisabled();

    setReply(CARD_ADD("  Diners  ", "SGD"));
    await sendInstruction(page, "add a card Diners in SGD");
    await expect(addGroup(page)).toHaveCount(2);
    await expect(addGroup(page).last()).toContainText('Add the card "Diners"');
    await btn(addGroup(page).last(), "Approve").click();
    await expect(logOf(page)).toContainText("Card added.");
    expect((await cardsOf(request)).map((c) => c.name)).toContain("Diners");
    await close();
  });

  test("E2E-12: a target that fits two cards is asked about and the reply picks one", async ({ browser, request }) => {
    await addCardApi(request, "Visa Gold", "SGD");
    await addCardApi(request, "Visa Debit", "SGD");
    setReply(CARD_DEL("Visa"));
    const { page, requests, close } = await ownerPage(browser);
    const mark = requests.length;
    await sendInstruction(page, "delete my Visa card");
    await expect(logOf(page)).toContainText('Which card do you mean: "Visa Gold" or "Visa Debit"? Nothing was changed.');
    await expect(page.getByRole("button", { name: "Approve", exact: true })).toHaveCount(0);
    expect(cardWrites(requests.slice(mark))).toEqual([]);

    await sendInstruction(page, "Gold");
    await expect(delGroup(page)).toHaveCount(1);
    await expect(delGroup(page).last()).toContainText('Delete the card "Visa Gold"');
    expect(answerEntries()).toHaveLength(1);

    setReply(CARD_DEL("Visa Debit"));
    await sendInstruction(page, "delete the card Visa Debit");
    await expect(delGroup(page)).toHaveCount(2);
    await expect(delGroup(page).last()).toContainText('Delete the card "Visa Debit"');
    await close();
  });

  test("E2E-13: with no card, Cash and a blank name find nothing", async ({ browser, request }) => {
    const { page, close } = await ownerPage(browser);
    setReply(CARD_ADD(null, "SGD"));
    await sendInstruction(page, "add a card in SGD");
    await expect(logOf(page)).toContainText("What is the name of this card?");
    await expect(page.getByRole("button", { name: "Approve", exact: true })).toHaveCount(0);

    setReply(CARD_EDIT("Visa", { name: "Gold" }));
    await sendInstruction(page, "rename the Visa card to Gold");
    await expect(logOf(page)).toContainText('No card matching "Visa" was found. Nothing was changed.');

    setReply(CARD_DEL("Visa"));
    await sendInstruction(page, "delete the Visa card");
    await expect(logOf(page).getByText('No card matching "Visa" was found. Nothing was changed.')).toHaveCount(2);

    await addCardApi(request, "Visa", "SGD");
    setReply(CARD_DEL("Cash"));
    await sendInstruction(page, "delete the Cash card");
    await expect(logOf(page)).toContainText('No card matching "Cash" was found. Nothing was changed.');

    setReply(CARD_DEL(" "));
    await sendInstruction(page, "delete the card");
    await expect(logOf(page)).toContainText('No card matching "" was found. Nothing was changed.');
    expect(await cardsOf(request)).toEqual([{ name: "Visa", currency: "SGD" }]);
    await close();
  });

  test("E2E-14: a failed save, a gone card, a renamed card and a double press", async ({ browser, request }) => {
    // A: the first POST answers 500.
    setReply(CARD_ADD("Visa", "SGD"));
    let ui = await ownerPage(browser);
    await sendInstruction(ui.page, "add a card Visa in SGD");
    await expect(addGroup(ui.page)).toBeVisible();
    let failed = false;
    await ui.page.route("**/api/admin/subscriptions/cards/**", async (route) => {
      if (route.request().method() === "POST" && !failed) {
        failed = true;
        await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "unavailable" }) });
        return;
      }
      await route.continue();
    });
    await btn(addGroup(ui.page), "Approve").click();
    await expect(logOf(ui.page)).toContainText("The card was not saved. Try again.");
    await expect(btn(addGroup(ui.page), "Approve")).toBeEnabled();
    await ui.page.reload();
    expect(await cardsOf(request)).toEqual([]);
    await ui.close();

    // B: the card is deleted after the proposal.
    reset();
    let id = await addCardApi(request, "Visa", "SGD");
    setReply(CARD_EDIT("Visa", { name: "Visa Gold" }));
    ui = await ownerPage(browser);
    await sendInstruction(ui.page, "rename Visa to Visa Gold");
    await expect(editGroup(ui.page)).toBeVisible();
    expect((await send(request, "DELETE", `${CARDS}?id=${id}`)).status).toBe(200);
    await btn(editGroup(ui.page), "Approve").click();
    await expect(logOf(ui.page)).toContainText("The card no longer exists. Nothing was saved.");
    await ui.close();

    // C: the card is renamed after the proposal.
    reset();
    id = await addCardApi(request, "Visa", "SGD");
    setReply(CARD_EDIT("Visa", { name: "Visa Gold" }));
    ui = await ownerPage(browser);
    await sendInstruction(ui.page, "rename Visa to Visa Gold");
    await expect(editGroup(ui.page)).toBeVisible();
    expect((await send(request, "PUT", `${CARDS}?id=${id}`, { name: "Media" })).status).toBe(200);
    await btn(editGroup(ui.page), "Approve").click();
    await expect(logOf(ui.page)).toContainText("The card changed since the proposal was made. Nothing was saved. Ask again for a fresh proposal.");
    expect(await cardsOf(request)).toEqual([{ name: "Media", currency: "SGD" }]);
    await ui.close();

    // D: Approve pressed twice at once.
    reset();
    setReply(CARD_ADD("Visa", "SGD"));
    ui = await ownerPage(browser);
    await sendInstruction(ui.page, "add a card Visa in SGD");
    await expect(addGroup(ui.page)).toBeVisible();
    const approve = btn(addGroup(ui.page), "Approve");
    await Promise.all([approve.click({ timeout: 3000 }).catch(() => undefined), approve.click({ force: true, noWaitAfter: true }).catch(() => undefined)]);
    await expect(logOf(ui.page)).toContainText(/Card added\.|The card was not saved/);
    await ui.page.reload();
    expect(await cardsOf(request)).toEqual([{ name: "Visa", currency: "SGD" }]);
    await ui.close();
  });

  test("E2E-15: a name or currency the owner did not type is the unclear reply", async ({ request }) => {
    setReply(CARD_ADD("Visa", "SGD"));
    let r = await ask(request, "add a card in SGD");
    expect(r.json).toEqual(msg("unclear", UNCLEAR));
    setReply(CARD_ADD("Amex", "EUR"));
    r = await ask(request, "add a card Amex");
    expect(r.json).toEqual(msg("unclear", UNCLEAR));
    await addCardApi(request, "Visa", "SGD");
    setReply(CARD_EDIT("Visa", { currency: "USD" }));
    r = await ask(request, "rename Visa to Gold");
    expect(r.json).toEqual(msg("unclear", UNCLEAR));
    expect(await cardsOf(request)).toEqual([{ name: "Visa", currency: "SGD" }]);
  });

  test("E2E-16: nothing stored is sent, only the owner can ask, nothing is published", async ({ browser, request }) => {
    const hidden = await addCardApi(request, "Zq-Card-Hidden", "EUR");
    await addCardApi(request, "Visa", "SGD");
    const eur = await send(request, "POST", SUBS, { name: "Netflix Premium 4K", price: 17.35, currency: "EUR", period: "monthly", day: 14, month: null });
    const subId = (eur.json as { subscription: { id: string } }).subscription.id;
    expect((await send(request, "PUT", `${PAYMENT}?subscriptionId=${subId}`, { payer: hidden })).status).toBe(200);
    expect((await send(request, "POST", OFFSETS, { note: "Zq-Repay-Note", amount: 41.23, source: hidden, month: "2026-06" })).status).toBe(200);
    expect((await send(request, "PUT", SPENDING, { source: hidden, month: "2026-06", amount: 88.88 })).status).toBe(200);

    const sent = path.join(ANSWER_DIR, "received.jsonl");
    const body = JSON.stringify({ instruction: "rename the Visa card to Visa Gold" });
    const bare = await request.fetch(ROUTE, { method: "POST", data: body, headers: { "content-type": "application/json" }, maxRedirects: 0 });
    expect(bare.status()).toBe(401);
    const otherToken = await encode({
      token: { sub: "other-1", email: "someone-else@example.test", name: "Other", emailVerified: true },
      secret: setting("AUTH_SECRET"),
      salt: SESSION_COOKIE,
      maxAge: 3600,
    });
    const other = await request.fetch(ROUTE, {
      method: "POST",
      data: body,
      headers: { "content-type": "application/json", cookie: SESSION_COOKIE + "=" + otherToken },
      maxRedirects: 0,
    });
    expect(other.status()).toBe(403);
    expect(fs.existsSync(sent) ? fs.readFileSync(sent, "utf8").trim() : "").toBe("");

    const { page, close } = await ownerPage(browser);
    setReply(CARD_EDIT("Visa", { name: "Visa Gold" }));
    await sendInstruction(page, "rename the Visa card to Visa Gold");
    await expect(editGroup(page)).toBeVisible();
    setReply(CARD_ADD("Amex", null));
    await sendInstruction(page, "add a card Amex");
    await expect(addGroup(page)).toBeVisible();
    await close();

    const entries = answerEntries();
    expect(entries).toHaveLength(2);
    const text = JSON.stringify(entries.map((e) => e.body));
    expect(text).toContain("rename the Visa card to Visa Gold");
    expect(text).toContain("add a card Amex");
    for (const h of ["Zq-Card-Hidden", "Netflix Premium 4K", "17.35", "Zq-Repay-Note", "41.23", "88.88"]) expect(text).not.toContain(h);

    const status = JSON.stringify((await send(request, "GET", "/api/admin/publish/status/")).json);
    expect(status).not.toContain("Visa Gold");
    for (const p of ["/", "/blog/", "/rss.xml", "/sitemap.xml"]) {
      const t = await (await request.get(p)).text();
      for (const h of ["Visa Gold", "Amex", "Zq-Card-Hidden"]) expect(t).not.toContain(h);
    }
  });

  const sub = async (request: APIRequestContext, name: string, price = 15.9, day = 14): Promise<string> => {
    const r = await send(request, "POST", SUBS, { name, price, currency: "SGD", period: "monthly", day, month: null });
    expect(r.status).toBe(200);
    return (r.json as { subscription: { id: string } }).subscription.id;
  };
  const payBy = async (request: APIRequestContext, subId: string, payer: string): Promise<void> => {
    expect((await send(request, "PUT", `${PAYMENT}?subscriptionId=${subId}`, { payer })).status).toBe(200);
  };
  async function bigData(request: APIRequestContext): Promise<void> {
    const big = await addCardApi(request, "Big", "SGD");
    for (let i = 1; i <= 12; i++) await payBy(request, await sub(request, "Sub " + String(i).padStart(2, "0")), big);
  }

  test("E2E-17: a delete names what goes with the card, and Confirm removes it", async ({ browser, request }) => {
    const visa = await addCardApi(request, "Visa", "SGD");
    await payBy(request, await sub(request, "Netflix", 15.9, 14), visa);
    await payBy(request, await sub(request, "Spotify", 9.9, 3), visa);
    expect((await send(request, "POST", OFFSETS, { note: "Ben", amount: 10, source: visa, month: "2026-11" })).status).toBe(200);
    expect((await send(request, "POST", OFFSETS, { note: "Ann", amount: 20, source: visa, month: "2026-11" })).status).toBe(200);
    expect((await send(request, "PUT", SPENDING, { source: visa, month: "2026-11", amount: 120 })).status).toBe(200);
    setReply(CARD_DEL("Visa"));
    const { page, close } = await ownerPage(browser);
    await sendInstruction(page, "delete my Visa card");
    const del = delGroup(page);
    await expect(del).toBeVisible();
    await expect(del).toContainText('Delete the card "Visa"');
    await expect(del).toContainText("Its monthly amounts will be removed.");
    await expect(del).toContainText("2 repayments will be removed.");
    await expect(del).toContainText("The payment links of 2 subscriptions will be removed: Netflix, Spotify.");
    await expect(del).toContainText("The subscriptions are kept.");
    await btn(del, "Approve").click();
    await expect(field(del, "Confirm deletion")).toContainText('Delete "Visa"? This cannot be undone.');
    expect(await cardsOf(request)).toEqual([{ name: "Visa", currency: "SGD" }]);
    await btn(field(del, "Confirm deletion"), "Confirm delete").click();
    await expect(logOf(page)).toContainText("Card deleted.");
    await page.reload();
    await openSubscriptions(page);
    await expect(cardItems(page)).toHaveCount(0);
    await expect(page.getByText("Payment: Not set")).toHaveCount(2);
    expect(await cardsOf(request)).toEqual([]);
    expect(((await send(request, "GET", OFFSETS)).json as { offsets: unknown[] }).offsets).toHaveLength(0);
    expect(((await send(request, "GET", `${SPENDING}?year=2026`)).json as { amounts: unknown[] }).amounts).toHaveLength(0);
    await close();
  });

  test("E2E-18: dependents wording for one, none and more than ten", async ({ browser, request }) => {
    const solo = await addCardApi(request, "Solo", "SGD");
    await addCardApi(request, "Empty", "SGD");
    await payBy(request, await sub(request, "Netflix"), solo);
    expect((await send(request, "POST", OFFSETS, { note: "Ben", amount: 10, source: solo, month: "2026-11" })).status).toBe(200);
    await bigData(request);
    const { page, close } = await ownerPage(browser);
    const cases: [string, string[]][] = [
      ["Solo", ["1 repayment will be removed.", "The payment link of 1 subscription will be removed: Netflix."]],
      ["Empty", ["No repayments are recorded on it.", "No subscription is paid by this card."]],
      [
        "Big",
        ["The payment links of 12 subscriptions will be removed: Sub 01, Sub 02, Sub 03, Sub 04, Sub 05, Sub 06, Sub 07, Sub 08, Sub 09, Sub 10 and 2 more."],
      ],
    ];
    let count = 0;
    for (const [name, lines] of cases) {
      setReply(CARD_DEL(name));
      await sendInstruction(page, "delete the " + name + " card");
      count += 1;
      await expect(delGroup(page)).toHaveCount(count);
      const g = delGroup(page).last();
      for (const l of lines) await expect(g).toContainText(l);
      await expect(g).toContainText("The subscriptions are kept.");
    }
    await close();
  });

  test("E2E-19: delete sends nothing stored, and a failed read is the plain unavailable reply", async ({ browser, request }) => {
    const hidden = await addCardApi(request, "Zq-Card-Hidden", "EUR");
    const eur = await send(request, "POST", SUBS, { name: "Netflix Premium 4K", price: 17.35, currency: "EUR", period: "monthly", day: 14, month: null });
    await payBy(request, (eur.json as { subscription: { id: string } }).subscription.id, hidden);
    expect((await send(request, "POST", OFFSETS, { note: "Zq-Repay-Note", amount: 41.23, source: hidden, month: "2026-06" })).status).toBe(200);
    expect((await send(request, "PUT", SPENDING, { source: hidden, month: "2026-06", amount: 88.88 })).status).toBe(200);
    setReply(CARD_DEL("Zq"));
    const { page, close } = await ownerPage(browser);
    await sendInstruction(page, "delete the Zq card");
    await expect(delGroup(page)).toBeVisible();
    const text = JSON.stringify(answerEntries().map((e) => e.body));
    expect(text).toContain("delete the Zq card");
    for (const h of ["Zq-Card-Hidden", "Netflix Premium 4K", "17.35", "Zq-Repay-Note", "41.23", "88.88"]) expect(text).not.toContain(h);

    // The repayments are no longer readable.
    const file = JSON.parse(fs.readFileSync(DB_FILE, "utf8")) as Record<string, unknown>;
    file.spendingUnreachable = true;
    fs.writeFileSync(DB_FILE, JSON.stringify(file));
    await sendInstruction(page, "delete the Zq card");
    await expect(logOf(page)).toContainText("The assistant is not available right now. Nothing was changed.");
    await expect(delGroup(page)).toHaveCount(1);
    await close();
    delete file.spendingUnreachable;
    fs.writeFileSync(DB_FILE, JSON.stringify(file));
    expect((await cardsOf(request)).map((c) => c.name)).toContain("Zq-Card-Hidden");
  });

  test("E2E-20: the delete proposal and a problem fit 375 px in both themes", async ({ browser, request }) => {
    await bigData(request);
    const { page, close } = await ownerPage(browser);
    await page.setViewportSize({ width: 375, height: 800 });
    const long = "a".repeat(61);
    setReply(CARD_DEL("Big"));
    await sendInstruction(page, "delete the Big card");
    await expect(delGroup(page)).toBeVisible();
    setReply(CARD_ADD(long, "SGD"));
    await sendInstruction(page, "add a card " + long + " in SGD");
    await expect(addGroup(page)).toBeVisible();
    for (const theme of ["light", "dark"]) {
      await page.evaluate((t) => document.documentElement.setAttribute("data-theme", t), theme);
      expect(await logOf(page).evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      await expect(delGroup(page)).toContainText("The payment links of 12 subscriptions will be removed");
      await expect(delGroup(page)).toContainText("The subscriptions are kept.");
      await expect(field(addGroup(page), "Name")).toContainText("A card name can be at most 60 characters.");
    }
    await close();
  });

  test("E2E-21: the cannot sentence names spending cards", async ({ browser }) => {
    setReply({ kind: "cannot" });
    const { page, close } = await ownerPage(browser);
    await sendInstruction(page, "play some music");
    await expect(logOf(page)).toContainText(
      "The assistant cannot do that yet. It can add, change or delete a task, a certification, an experience entry, a project or a tech stack category, change the profile, draft, change or delete a blog post, add, change or delete a study note, add, change or delete a subscription, add, rename or delete a subscription tag or set a subscription's tag, add, rename or delete a spending card, set the monthly income or record a card's or Cash's spending for a month, add, change or delete a friend repayment, and answer questions about the subscriptions, tags, cards, income and repayments.",
    );
    await close();
  });
});
