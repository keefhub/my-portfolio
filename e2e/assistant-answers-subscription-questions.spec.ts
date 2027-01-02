import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "default" });

const afterPrefix = (value: string): string => (value.startsWith("stand-in:") ? value.slice("stand-in:".length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");
const ANSWER_DIR = afterPrefix(process.env.ANTHROPIC_API_KEY ?? "");
const SESSION_COOKIE = "authjs.session-token";
const ROUTE = "/api/admin/assistant/";
const SUBS = "/api/admin/subscriptions/";
const CARDS = "/api/admin/subscriptions/cards/";
const TAGS = "/api/admin/subscriptions/tags/";
const INCOME = "/api/admin/subscriptions/income/";
const SPENDING = "/api/admin/subscriptions/spending/";
const OFFSETS = "/api/admin/subscriptions/spending-offsets/";
const PAYMENT = "/api/admin/subscriptions/payment/";
const setting = (name: string): string => process.env[name] ?? "";
const OWNER = { sub: "owner-1", email: setting("ADMIN_EMAIL"), name: "Owner Test", emailVerified: true };
const UNCLEAR = "The assistant could not answer that. Nothing was changed. Try rewording it.";
const UNAVAILABLE = "The answer is not available right now. Nothing was changed.";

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
test.beforeEach(() => reset());

async function cookie(email = OWNER.email): Promise<string> {
  const token = await encode({ token: { ...OWNER, email }, secret: setting("AUTH_SECRET"), salt: SESSION_COOKIE, maxAge: 3600 });
  return SESSION_COOKIE + "=" + token;
}
const setReply = (value: unknown): void =>
  fs.writeFileSync(path.join(ANSWER_DIR, "assistant-reply"), typeof value === "string" ? value : JSON.stringify(value));
async function send(request: APIRequestContext, method: string, url: string, data?: unknown): Promise<{ status: number; json: unknown }> {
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
type Turn = { instruction: string; reply: string };
type Msg = { kind?: string; reason?: string; text?: string };
async function ask(request: APIRequestContext, instruction: string, reply: unknown, turns?: Turn[]): Promise<{ status: number; msg: Msg }> {
  setReply(reply);
  const r = await send(request, "POST", ROUTE, turns ? { instruction, turns } : { instruction });
  return { status: r.status, msg: (r.json ?? {}) as Msg };
}
const Q = (question: string, source: string | null = null, month: string | null = null) => ({ kind: "sub-question", question, source, month });
const addSub = async (
  request: APIRequestContext,
  name: string,
  price: number,
  currency: string,
  period: string,
  day: number,
  month: number | null = null,
): Promise<string> => {
  const r = await send(request, "POST", SUBS, { name, price, currency, period, day, month });
  expect(r.status).toBe(200);
  return (r.json as { subscription: { id: string } }).subscription.id;
};
const addCard = async (request: APIRequestContext, name: string, currency = "SGD"): Promise<string> => {
  const r = await send(request, "POST", CARDS, { name, currency });
  expect(r.status).toBe(200);
  return (r.json as { card: { id: string } }).card.id;
};
const addTag = async (request: APIRequestContext, name: string): Promise<string> => {
  const r = await send(request, "POST", TAGS, { name });
  expect(r.status).toBe(200);
  return (r.json as { tag: { id: string } }).tag.id;
};
const tagSub = async (request: APIRequestContext, subId: string, tagId: string): Promise<void> => {
  expect((await send(request, "PATCH", `${TAGS}?subscriptionId=${subId}`, { tagId })).status).toBe(200);
};
const putIncome = async (request: APIRequestContext, amount: number, currency: string): Promise<void> => {
  expect((await send(request, "PUT", INCOME, { amount, currency })).status).toBe(200);
};
const putSpend = async (request: APIRequestContext, source: string, month: string, amount: number): Promise<void> => {
  expect((await send(request, "PUT", SPENDING, { source, month, amount })).status).toBe(200);
};
const addOffset = async (request: APIRequestContext, note: string, amount: number, source: string, month: string): Promise<string> => {
  const r = await send(request, "POST", OFFSETS, { note, amount, source, month });
  expect(r.status).toBe(200);
  return (r.json as { offset: { id: string } }).offset.id;
};
const listSubs = async (request: APIRequestContext): Promise<unknown> => (await send(request, "GET", SUBS)).json;
const receivedBodies = (): string[] => {
  const file = path.join(ANSWER_DIR, "received.jsonl");
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, "utf8")
    .split("\n")
    .filter((l) => l.trim() !== "");
};
const sonnetCount = (): number => receivedBodies().filter((l) => l.includes("claude-sonnet-5-5")).length;

test("E2E-01: monthly total equals the screen's totals", async ({ request }) => {
  await addSub(request, "A", 10, "SGD", "monthly", 3);
  await addSub(request, "B", 120, "SGD", "yearly", 3, 6);
  await addSub(request, "C", 5.5, "USD", "monthly", 3);
  const before = await listSubs(request);
  const r = await ask(request, "what do I spend a month on subscriptions?", Q("monthly-total"));
  expect(r.status).toBe(200);
  expect(r.msg.kind).toBe("message");
  expect(r.msg.reason).toBe("answer");
  expect(r.msg.text).toBe("Monthly total: SGD 20.00, USD 5.50.");
  expect(await listSubs(request)).toEqual(before);
});

test("E2E-02: renewals within 7 days, 8 days out is left off", async ({ request }) => {
  await addSub(request, "Today", 1, "SGD", "monthly", 12);
  await addSub(request, "Edge", 1, "SGD", "monthly", 19);
  await addSub(request, "Late", 1, "SGD", "monthly", 20);
  await addSub(request, "Far", 1, "SGD", "monthly", 21);
  await addSub(request, "Year", 1, "SGD", "yearly", 24, 12);
  const r = await ask(request, "what renews this week?", Q("renewals"));
  expect(r.msg.reason).toBe("answer");
  expect(r.msg.text).toBe("Coming up soon: Today (Renews 12 Dec 2026); Edge (Renews 19 Dec 2026).");
});

test("E2E-03: nothing renews soon, or nothing stored", async ({ request }) => {
  await addSub(request, "Far", 1, "SGD", "monthly", 21);
  const a = await ask(request, "what renews this week?", Q("renewals"));
  expect(a.msg.reason).toBe("answer");
  expect(a.msg.text).toBe("Nothing renews in the next 7 days.");
  reset();
  const b = await ask(request, "what renews this week?", Q("renewals"));
  expect(b.msg.reason).toBe("answer");
  expect(b.msg.text).toBe("Nothing renews in the next 7 days.");
});

test("E2E-04: what a card spent in a month", async ({ request }) => {
  const visa = await addCard(request, "Visa", "USD");
  await putSpend(request, visa, "2026-11", 420);
  const r = await ask(request, "what did Visa spend in November?", Q("card-month", "Visa", "November"));
  expect(r.msg.reason).toBe("answer");
  expect(r.msg.text).toBe("Visa, November 2026: USD 420.00.");
});

test("E2E-05: no amount recorded is not zero, a recorded zero is an amount", async ({ request }) => {
  const visa = await addCard(request, "Visa", "USD");
  const zero = await addCard(request, "Zero", "USD");
  await putSpend(request, visa, "2026-11", 100);
  await putSpend(request, zero, "2026-10", 0);
  const a = await ask(request, "what did Visa spend in October?", Q("card-month", "Visa", "October"));
  expect(a.msg.reason).toBe("answer");
  expect(a.msg.text).toBe("No amount is recorded for Visa in October 2026.");
  expect(a.msg.text).not.toContain("0.00");
  const b = await ask(request, "what did Zero spend in October?", Q("card-month", "Zero", "October"));
  expect(b.msg.text).toBe("Zero, October 2026: USD 0.00.");
});

test("E2E-06: a month left out is this month, Cash is in the income's currency", async ({ request }) => {
  await putIncome(request, 2000, "EUR");
  const visa = await addCard(request, "Visa", "USD");
  await putSpend(request, "cash", "2026-12", 15);
  await putSpend(request, visa, "2026-12", 40);
  const a = await ask(request, "what did I spend in cash?", Q("card-month", "Cash", null));
  expect(a.msg.text).toBe("Cash, December 2026: EUR 15.00.");
  const b = await ask(request, "what did Visa spend?", Q("card-month", "Visa", null));
  expect(b.msg.text).toBe("Visa, December 2026: USD 40.00.");
});

test("E2E-07: income, tags, cards and repayments", async ({ request }) => {
  await putIncome(request, 3000, "SGD");
  await addTag(request, "Work");
  const streaming = await addTag(request, "Streaming");
  const s1 = await addSub(request, "S1", 5, "SGD", "monthly", 3);
  const s2 = await addSub(request, "S2", 5, "SGD", "monthly", 4);
  await tagSub(request, s1, streaming);
  await tagSub(request, s2, streaming);
  const visa = await addCard(request, "Visa", "USD");
  await addCard(request, "Amex", "SGD");
  await addOffset(request, "Alex", 80, visa, "2026-11");
  await addOffset(request, "Sam", 15, "cash", "2026-12");
  const before = await listSubs(request);
  const text = async (q: string) => {
    const r = await ask(request, `tell me about my ${q}`, Q(q));
    expect(r.msg.reason).toBe("answer");
    return r.msg.text;
  };
  expect(await text("income")).toBe("Monthly income: SGD 3,000.00.");
  expect(await text("tags")).toBe("Tags: Streaming (2), Work (0).");
  expect(await text("cards")).toBe("Cards: Visa (USD), Amex (SGD).");
  expect(await text("repayments")).toBe("Repayments: Alex, Visa, November 2026: USD 80.00; Sam, Cash, December 2026: SGD 15.00.");
  expect(await listSubs(request)).toEqual(before);
});

test("E2E-08: nothing stored", async ({ request }) => {
  const expected: Record<string, string> = {
    "monthly-total": "No subscriptions are stored.",
    income: "No monthly income is set.",
    tags: "No tags are stored.",
    cards: "No cards are stored.",
    repayments: "No repayments are stored.",
  };
  for (const [q, text] of Object.entries(expected)) {
    const r = await ask(request, `tell me about my ${q}`, Q(q));
    expect(r.msg.reason, q).toBe("answer");
    expect(r.msg.text, q).toBe(text);
  }
});

test("E2E-09: a card name that fits two cards is asked, and the reply is read on the server", async ({ request }) => {
  await addCard(request, "Visa Travel", "USD");
  const daily = await addCard(request, "Visa Daily", "USD");
  await putSpend(request, daily, "2026-11", 50);
  const instruction = "what did Visa spend in November?";
  const first = await ask(request, instruction, Q("card-month", "Visa", "November"));
  expect(first.msg.reason).toBe("ambiguous");
  expect(first.msg.text).toBe('Which card do you mean: "Visa Travel" or "Visa Daily"? Nothing was changed.');
  const calls = sonnetCount();
  const second = await ask(request, "Daily", Q("card-month", "Visa", "November"), [{ instruction, reply: JSON.stringify(Q("card-month", "Visa", "November")) }]);
  expect(second.msg.reason).toBe("answer");
  expect(second.msg.text).toBe("Visa Daily, November 2026: USD 50.00.");
  expect(sonnetCount()).toBe(calls);
});

test("E2E-10: no card, unknown card, untyped card, unknown question", async ({ request }) => {
  await addCard(request, "Visa", "USD");
  await addCard(request, "Amex", "SGD");
  const a = await ask(request, "what did my card spend in November?", Q("card-month", null, "November"));
  expect(a.msg.reason).toBe("ask");
  expect(a.msg.text).toBe("What is the card (Visa, Amex or Cash) of this spending question?");
  const b = await ask(request, "what did Mastercard spend in November?", Q("card-month", "Mastercard", "November"));
  expect(b.msg.reason).toBe("not-found");
  expect(b.msg.text).toBe('No card matching "Mastercard" was found. Nothing was changed.');
  const c = await ask(request, "what did my card spend in November?", Q("card-month", "Amex", "November"));
  expect(c.msg.reason).toBe("ask");
  expect(c.msg.text).toBe("What is the card (Visa, Amex or Cash) of this spending question?");
  const d = await ask(request, "what is my total?", Q("total-everything"));
  expect(d.msg.reason).toBe("unclear");
  expect(d.msg.text).toBe(UNCLEAR);
});

test("E2E-11: left over follows the Monthly budget pie", async ({ request }) => {
  await putIncome(request, 3000, "SGD");
  const visa = await addCard(request, "Visa", "SGD");
  const sub = await addSub(request, "S", 20, "SGD", "monthly", 20);
  expect((await send(request, "PUT", `${PAYMENT}?subscriptionId=${sub}`, { payer: visa })).status).toBe(200);
  await putSpend(request, visa, "2026-12", 500);
  const a = await ask(request, "what is left over this month?", Q("left-over"));
  expect(a.msg.reason).toBe("answer");
  expect(a.msg.text).toBe("Left over in December 2026: SGD 2,500.00.");
  await putIncome(request, 100, "SGD");
  const b = await ask(request, "what is left over this month?", Q("left-over"));
  expect(b.msg.reason).toBe("answer");
  expect(b.msg.text).toBe("December 2026: Spending is SGD 400.00 over your income.");
  const file = JSON.parse(fs.readFileSync(DB_FILE, "utf8")) as Record<string, unknown>;
  file["subscription_income"] = [];
  fs.writeFileSync(DB_FILE, JSON.stringify(file));
  const c = await ask(request, "what is left over this month?", Q("left-over"));
  expect(c.msg.reason).toBe("answer");
  expect(c.msg.text).toBe("December 2026: Income is not set.");
});

test("E2E-12: an unreadable store is not an answer and never zero", async ({ request }) => {
  await addSub(request, "A", 10, "SGD", "monthly", 3);
  const file = JSON.parse(fs.readFileSync(DB_FILE, "utf8")) as Record<string, unknown>;
  file.spendingUnreachable = true;
  fs.writeFileSync(DB_FILE, JSON.stringify(file));
  const r = await ask(request, "what do I spend a month on subscriptions?", Q("monthly-total"));
  expect(r.status).toBe(200);
  expect(r.msg.reason).toBe("unclear");
  expect(r.msg.text).toBe(UNAVAILABLE);
  expect(r.msg.text).not.toContain("0.00");
  delete file.spendingUnreachable;
  fs.writeFileSync(DB_FILE, JSON.stringify(file));
  const ok = await ask(request, "what do I spend a month on subscriptions?", Q("monthly-total"));
  expect(ok.msg.reason).toBe("answer");
  expect(ok.msg.text).toBe("Monthly total: SGD 10.00.");
});

test("E2E-13: stored values never reach the answer service", async ({ request }) => {
  const sub = await addSub(request, "Zq-Sub", 77.77, "SGD", "monthly", 20);
  const tag = await addTag(request, "Zq-Tag");
  await tagSub(request, sub, tag);
  const card = await addCard(request, "Zq-Card", "SGD");
  await putSpend(request, card, "2026-11", 4321);
  await putIncome(request, 9876, "SGD");
  const off = await addOffset(request, "Zq-Note", 55, card, "2026-11");
  fs.rmSync(path.join(ANSWER_DIR, "received.jsonl"), { force: true });
  const questions = ["monthly-total", "renewals", "card-month", "income", "left-over", "tags", "cards", "repayments"];
  const turns: Turn[] = [];
  for (const q of questions) {
    const instruction = `question number ${turns.length + 1} please${q === "card-month" ? " for my Card in November" : ""}`;
    const reply = Q(q, q === "card-month" ? "Card" : null, q === "card-month" ? "November" : null);
    const r = await ask(request, instruction, reply, turns.length ? [...turns] : undefined);
    expect(r.status).toBe(200);
    expect(r.msg.reason, q).toBe("answer");
    turns.push({ instruction, reply: JSON.stringify(reply) });
  }
  const bodies = receivedBodies();
  expect(bodies.length).toBeGreaterThan(0);
  const all = bodies.join("\n");
  for (const secret of ["Zq-Sub", "77.77", "Zq-Tag", "Zq-Card", "4,321", "4321", "9,876", "9876", "Zq-Note", sub, tag, card, off]) {
    expect(all, secret).not.toContain(secret);
  }
});

test("E2E-14 [guard]: only the owner can ask", async ({ request }) => {
  await addSub(request, "A", 10, "SGD", "monthly", 3);
  setReply(Q("monthly-total"));
  fs.rmSync(path.join(ANSWER_DIR, "received.jsonl"), { force: true });
  const body = JSON.stringify({ instruction: "what do I spend a month on subscriptions?" });
  const bare = await request.fetch(ROUTE, { method: "POST", data: body, headers: { "content-type": "application/json" }, maxRedirects: 0 });
  expect(bare.status()).toBe(401);
  expect(await bare.text()).not.toContain("10.00");
  const other = await request.fetch(ROUTE, {
    method: "POST",
    data: body,
    headers: { "content-type": "application/json", cookie: await cookie("someone-else@example.test") },
    maxRedirects: 0,
  });
  expect(other.status()).toBe(403);
  expect(await other.text()).not.toContain("10.00");
  expect(receivedBodies()).toHaveLength(0);
});

test("E2E-15: the chat shows the monthly total as plain text", async ({ browser, request }) => {
  await addSub(request, "A", 10, "SGD", "monthly", 3);
  await addSub(request, "C", 5.5, "USD", "monthly", 3);
  setReply(Q("monthly-total"));
  const base = test.info().project.use.baseURL ?? "http://localhost:3000";
  const context = await browser.newContext({ baseURL: base, viewport: { width: 1280, height: 900 } });
  await context.addCookies([{ name: SESSION_COOKIE, value: (await cookie()).slice((SESSION_COOKIE + "=").length), url: base }]);
  const page = await context.newPage();
  await page.goto("/bright-warm-greenhouse/");
  await expect(page.getByRole("heading", { name: "Overview" }).first()).toBeVisible();
  await page.getByRole("textbox", { name: "Instruction" }).fill("what do I spend a month on subscriptions?");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  const log = page.getByRole("log", { name: "Assistant chat" });
  await expect(log).toContainText("Monthly total: SGD 10.00, USD 5.50.");
  await expect(log.getByRole("button", { name: "Approve", exact: true })).toHaveCount(0);
  await expect(log.getByRole("button", { name: "Reject", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Subscriptions", exact: true }).click();
  const totals = page.getByRole("list", { name: "Monthly totals", exact: true });
  await expect(totals).toContainText("10.00");
  await expect(totals).toContainText("5.50");
  await page.reload();
  await page.getByRole("button", { name: "Subscriptions", exact: true }).click();
  await expect(page.getByRole("list", { name: "Monthly totals", exact: true })).toContainText("5.50");
  await context.close();
});

test("E2E-16: a long list is cut on whole items with a count", async ({ request }) => {
  const visa = await addCard(request, "Visa", "USD");
  const note = (i: number) => `N${String(i).padStart(2, "0")}${"x".repeat(97)}`;
  for (let i = 0; i < 40; i++) await addOffset(request, note(i), 1, visa, "2026-11");
  const r = await ask(request, "list my repayments", Q("repayments"));
  expect(r.msg.reason).toBe("answer");
  const text = r.msg.text ?? "";
  expect(text.length).toBeLessThanOrEqual(1500);
  const m = / and (\d+) more\.$/.exec(text);
  expect(m).not.toBeNull();
  const body = text.slice("Repayments: ".length, m!.index);
  const items = body.split("; ");
  expect(Number(m![1])).toBe(40 - items.length);
  expect(items.length).toBeGreaterThan(0);
  expect(items.length).toBeLessThan(40);
  for (const item of items) expect(item).toMatch(/^N\d\dx{97}, Visa, November 2026: USD 1\.00$/);
});

test("E2E-18: the instruction text names the kind and holds no stored value", async ({ request }) => {
  const sub = await addSub(request, "Zq-Sub", 77.77, "SGD", "monthly", 20);
  fs.rmSync(path.join(ANSWER_DIR, "received.jsonl"), { force: true });
  const r = await ask(request, "what is my monthly total", Q("monthly-total"));
  expect(r.status).toBe(200);
  const bodies = receivedBodies().filter((l) => l.includes("claude-sonnet-5-5"));
  expect(bodies.length).toBeGreaterThan(0);
  const raw = bodies.join("\n");
  expect(raw).toContain("sub-question");
  for (const word of ["monthly-total", "renewals", "card-month", "income", "left-over", "tags", "cards", "repayments"]) {
    expect(raw, word).toContain(word);
  }
  expect(raw).not.toContain("totalling subscriptions or advising on renewals");
  for (const secret of ["Zq-Sub", "77.77", sub]) expect(raw, secret).not.toContain(secret);
});

test("E2E-19: an instruction the model cannot do gets the cannot text naming the answers", async ({ request }) => {
  const r = await ask(request, "play some music", { kind: "cannot" });
  expect(r.status).toBe(200);
  expect(r.msg.kind).toBe("message");
  expect(r.msg.reason).toBe("cannot");
  expect(r.msg.text).toBe(
    "The assistant cannot do that yet. It can add, change or delete a task, a certification, an experience entry, a project or a tech stack category, change the profile, draft, change or delete a blog post, add, change or delete a study note, add, change or delete a subscription, add, rename or delete a subscription tag or set a subscription's tag, add, rename or delete a spending card, set the monthly income or record a card's or Cash's spending for a month, add, change or delete a friend repayment, and answer questions about the subscriptions, tags, cards, income and repayments.",
  );
});
