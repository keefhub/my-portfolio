import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext, type Browser, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";

// Loaded by a computed path so the file type-checks before the exports exist.
type Loose = { [key: string]: Loose } & ((...args: unknown[]) => Loose);
const load = (name: string): Promise<Loose> => import(`../src/lib/admin/${name}`);

const NET = { name: "Netflix", price: 15.9, currency: "SGD", period: "monthly", day: 5, month: null };
type Call = [string, string | null];

async function fakes(opts: { rejectSet?: boolean; stored?: boolean } = {}) {
  const calls: Call[] = [];
  const counts = { add: 0, change: 0 };
  const store = {
    list: async () => (opts.stored ? [{ id: "s1", ...NET }] : []),
    add: async () => {
      counts.add += 1;
      return { id: "s1", ...NET };
    },
    change: async () => {
      counts.change += 1;
      return { id: "s1", ...NET };
    },
    remove: async () => undefined,
  };
  const payments = {
    set: async (id: string, payer: string | null) => {
      calls.push([id, payer]);
      if (opts.rejectSet) throw new Error("payment failed");
    },
  };
  const mod = await load("assistantSubscriptionStore");
  const approve = (mod.subscriptionApprove as unknown as (s: unknown, p: unknown) => unknown)(store, payments);
  return { approve, calls, counts };
}

test("E2E-01: matchPayer reads a typed payment against the cards", async () => {
  const mod = (await load("subscriptionPayment")) as unknown as {
    matchPayer: (t: string, c: unknown[]) => unknown;
  };
  const cards = [
    { id: "c1", name: "Visa", currency: "SGD" },
    { id: "c2", name: "Visa Gold", currency: "SGD" },
    { id: "c3", name: "Amex", currency: "USD" },
  ];
  const m = (t: string, c = cards) => mod.matchPayer(t, c);
  expect(m("Visa")).toEqual({ kind: "payer", payer: "c1" });
  expect(m("visa")).toEqual({ kind: "payer", payer: "c1" });
  expect(m(" VISA GOLD ")).toEqual({ kind: "payer", payer: "c2" });
  expect(m("Amex")).toEqual({ kind: "payer", payer: "c3" });
  expect(m("Cash")).toEqual({ kind: "payer", payer: "cash" });
  expect(m("cash")).toEqual({ kind: "payer", payer: "cash" });
  expect(m("not set")).toEqual({ kind: "payer", payer: null });
  expect(m("Not Set")).toEqual({ kind: "payer", payer: null });
  expect(m("none")).toEqual({ kind: "payer", payer: null });
  expect(m("Vis")).toEqual({ kind: "ask", cards });
  expect(m("Mastercard")).toEqual({ kind: "ask", cards });
  expect(m("")).toEqual({ kind: "ask", cards });
  expect(m("Visa", [])).toEqual({ kind: "ask", cards: [] });
  const dup = [
    { id: "c1", name: "Visa", currency: "SGD" },
    { id: "c9", name: "visa", currency: "SGD" },
  ];
  expect(m("Visa", dup)).toEqual({ kind: "ask", cards: dup });
  expect(m("Not set", [{ id: "c4", name: "Not set", currency: "SGD" }])).toEqual({ kind: "payer", payer: "c4" });
});

test("E2E-02: payerCurrencyMessage names the card and the currency", async () => {
  const mod = (await load("subscriptionPayment")) as unknown as { payerCurrencyMessage: (l: string, c: string) => string };
  expect(mod.payerCurrencyMessage("Amex", "SGD")).toBe("Amex is not in SGD. Use Cash or a card in SGD.");
  expect(mod.payerCurrencyMessage("Visa", "USD")).toBe("Visa is not in USD. Use Cash or a card in USD.");
});

test("E2E-03: an approved add saves the payment through the follow-up", async () => {
  const sec = (await load("assistantSectionApprove")) as unknown as {
    approveSectionAdd: (a: unknown, c: unknown) => Promise<unknown>;
  };
  const visa = { payer: "c1", label: "Visa", cardCurrency: "SGD" };
  const cash = { payer: "cash", label: "Cash", cardCurrency: null };

  let f = await fakes();
  expect(await sec.approveSectionAdd(f.approve, { ...NET, payment: visa })).toEqual({ ok: true, id: "s1" });
  expect(f.calls).toEqual([["s1", "c1"]]);

  f = await fakes();
  expect(await sec.approveSectionAdd(f.approve, { ...NET, payment: cash })).toEqual({ ok: true, id: "s1" });
  expect(f.calls).toEqual([["s1", "cash"]]);

  f = await fakes();
  expect(await sec.approveSectionAdd(f.approve, { ...NET })).toEqual({ ok: true, id: "s1" });
  expect(f.calls).toEqual([]);

  f = await fakes({ rejectSet: true });
  expect(await sec.approveSectionAdd(f.approve, { ...NET, payment: visa })).toEqual({ ok: false, kind: "partial" });
  expect(f.counts.add).toBe(1);
});

test("E2E-04: an approved edit saves the payment only when it changed", async () => {
  const sec = (await load("assistantSectionApprove")) as unknown as {
    approveSectionEdit: (a: unknown, e: unknown) => Promise<unknown>;
  };
  const visa = { payer: "c1", label: "Visa", cardCurrency: "SGD" };
  const cash = { payer: "cash", label: "Cash", cardCurrency: null };

  let f = await fakes({ stored: true });
  expect(await sec.approveSectionEdit(f.approve, { entryId: "s1", before: { ...NET, payment: visa }, after: { ...NET, payment: cash } })).toMatchObject({ ok: true });
  expect(f.counts.change).toBe(1);
  expect(f.calls).toEqual([["s1", "cash"]]);

  f = await fakes({ stored: true });
  expect(await sec.approveSectionEdit(f.approve, { entryId: "s1", before: { ...NET, payment: visa }, after: { ...NET, price: 17.9, payment: visa } })).toMatchObject({ ok: true });
  expect(f.counts.change).toBe(1);
  expect(f.calls).toEqual([]);

  f = await fakes({ stored: true });
  expect(await sec.approveSectionEdit(f.approve, { entryId: "s1", before: { ...NET, payment: visa }, after: { ...NET } })).toMatchObject({ ok: true });
  expect(f.calls).toEqual([["s1", null]]);

  f = await fakes({ stored: true, rejectSet: true });
  expect(await sec.approveSectionEdit(f.approve, { entryId: "s1", before: { ...NET, payment: visa }, after: { ...NET, payment: cash } })).toEqual({ ok: false, kind: "partial" });

  f = await fakes({ stored: true });
  expect(await sec.approveSectionEdit(f.approve, { entryId: "s1", before: { ...NET, price: 99 }, after: { ...NET, payment: cash } })).toEqual({ ok: false, kind: "changed" });
  expect(f.counts.change).toBe(0);
  expect(f.calls).toEqual([]);
});

// ---- API-level rows (stand-in database and answer directory) ----
const afterPrefix = (value: string): string => (value.startsWith("stand-in:") ? value.slice("stand-in:".length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");
const ANSWER_DIR = afterPrefix(process.env.ANTHROPIC_API_KEY ?? "");
const ROUTE = "/api/admin/assistant/";
const SUBS = "/api/admin/subscriptions/";
const CARDS = "/api/admin/subscriptions/cards/";
const PAY = "/api/admin/subscriptions/payment/";
const SESSION_COOKIE = "authjs.session-token";
const setting = (name: string): string => process.env[name] ?? "";
type Claims = { sub: string; email: string; name: string; emailVerified: boolean };
const OWNER: Claims = { sub: "owner-1", email: setting("ADMIN_EMAIL"), name: "Owner Test", emailVerified: true };
const OTHER: Claims = { sub: "other-1", email: "someone-else@example.test", name: "Other", emailVerified: true };

async function cookieOf(claims: Claims): Promise<string> {
  const token = await encode({ token: { ...claims }, secret: setting("AUTH_SECRET"), salt: SESSION_COOKIE, maxAge: 3600 });
  return SESSION_COOKIE + "=" + token;
}
function readDbFile(): Record<string, unknown> {
  if (!fs.existsSync(DB_FILE)) return {};
  const text = fs.readFileSync(DB_FILE, "utf8");
  return text === "" ? {} : (JSON.parse(text) as Record<string, unknown>);
}
function writeDb(content: Record<string, unknown>): void {
  fs.writeFileSync(DB_FILE, JSON.stringify(content));
}
function reset(): void {
  expect(DB_FILE, "the test run sets POSTGRES_URL to a stand-in").not.toBe("");
  expect(ANSWER_DIR, "the test run sets ANTHROPIC_API_KEY to a stand-in").not.toBe("");
  fs.rmSync(DB_FILE, { force: true });
  writeDb({ taskTimeNow: "2026-12-12T02:00:00.000Z", taskFinishNow: "2026-12-12T02:00:00.000Z" });
  fs.mkdirSync(ANSWER_DIR, { recursive: true });
  for (const name of ["assistant-reply", "unset", "down", "delay-ms", "received.jsonl"]) {
    fs.rmSync(path.join(ANSWER_DIR, name), { force: true });
  }
}
function setReply(value: unknown): void {
  fs.writeFileSync(path.join(ANSWER_DIR, "assistant-reply"), typeof value === "string" ? value : JSON.stringify(value));
}
function setFlag(on: boolean): void {
  const content = readDbFile();
  if (on) content.subscriptionPaymentsUnreachable = true;
  else delete content.subscriptionPaymentsUnreachable;
  writeDb(content);
}
type Reply = { status: number; json: unknown };
async function send(request: APIRequestContext, cookie: string | null, method: string, url: string, data?: unknown): Promise<Reply> {
  const headers: Record<string, string> = {};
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
  return { status: res.status(), json };
}
const owner = async (request: APIRequestContext, method: string, url: string, data?: unknown): Promise<Reply> =>
  send(request, await cookieOf(OWNER), method, url, data);
const ask = (request: APIRequestContext, body: unknown): Promise<Reply> => owner(request, "POST", ROUTE, body);
const addCard = async (request: APIRequestContext, name: string, currency: string): Promise<string> => {
  const r = await owner(request, "POST", CARDS, { name, currency });
  expect(r.status).toBe(200);
  return (r.json as { card: { id: string } }).card.id;
};
const addNet = async (request: APIRequestContext): Promise<string> => {
  const r = await owner(request, "POST", SUBS, NET);
  expect(r.status).toBe(200);
  return (r.json as { subscription: { id: string } }).subscription.id;
};
const listSubs = async (request: APIRequestContext): Promise<unknown[]> =>
  ((await owner(request, "GET", SUBS)).json as { subscriptions: unknown[] }).subscriptions;
const listPayments = async (request: APIRequestContext): Promise<unknown[]> =>
  ((await owner(request, "GET", PAY)).json as { payments: unknown[] }).payments;
const ADD = (payment: string | null) => ({ kind: "sub-add", ...NET, payment, leftOut: [] });
const ADD_NONE = ADD(null);
const ADD_TEXT = (who: string): string => `add Netflix, SGD 15.90 a month, renews on the 5th, paid by ${who}`;
const askText = (list: string) => ({
  kind: "message",
  reason: "ask",
  text: `What is the payment (${list}) of the subscription "Netflix"?`,
});

test.describe.configure({ mode: "default" });

test.describe("assistant payment API", () => {
  test.describe.configure({ mode: "default" });
  test.beforeEach(() => reset());
  test.afterEach(() => {
    if (DB_FILE !== "" && fs.existsSync(DB_FILE)) setFlag(false);
  });

  test("E2E-05: a typed card becomes the payment of an add proposal and nothing is saved", async ({ request }) => {
    const v = await addCard(request, "Visa", "SGD");
    setReply(ADD("Visa"));
    const r = await ask(request, { instruction: ADD_TEXT("Visa") });
    expect(r.status).toBe(200);
    expect(r.json).toEqual({
      kind: "list-add",
      section: "subscriptions",
      proposal: {
        content: { ...NET, payment: { payer: v, label: "Visa", cardCurrency: "SGD" } },
        problems: {},
        duplicates: [],
        note: null,
      },
    });
    expect(await listSubs(request)).toHaveLength(0);
    expect(await listPayments(request)).toHaveLength(0);
  });

  test("E2E-06: an edit shows the stored payer before and the new payment after, and saves nothing", async ({ request }) => {
    const v = await addCard(request, "Visa", "SGD");
    const s = await addNet(request);
    expect((await owner(request, "PUT", `${PAY}?subscriptionId=${s}`, { payer: v })).status).toBe(200);
    const visa = { payer: v, label: "Visa", cardCurrency: "SGD" };

    setReply({ kind: "sub-edit", target: "Netflix", set: { payment: "cash" }, leftOut: [] });
    const a = await ask(request, { instruction: "Netflix is paid by Cash now" });
    expect(a.status).toBe(200);
    const aj = a.json as { kind: string; edit: Record<string, unknown> };
    expect(aj.kind).toBe("list-edit");
    expect(aj.edit.entryId).toBe(s);
    expect(aj.edit.before).toEqual({ ...NET, payment: visa });
    expect(aj.edit.after).toEqual({ ...NET, payment: { payer: "cash", label: "Cash", cardCurrency: null } });
    expect(aj.edit.problems).toEqual({});

    setReply({ kind: "sub-edit", target: "Netflix", set: { payment: "not set" }, leftOut: [] });
    const b = await ask(request, { instruction: "Netflix is not paid by a card now" });
    const bj = b.json as { kind: string; edit: Record<string, unknown> };
    expect(bj.kind).toBe("list-edit");
    expect(bj.edit.before).toEqual({ ...NET, payment: visa });
    expect(bj.edit.after).toEqual(NET);
    expect(bj.edit.problems).toEqual({});

    expect(await listPayments(request)).toEqual([expect.objectContaining({ subscriptionId: s, payer: v })]);
  });

  test("E2E-07: an edit that does not mention payment keeps the stored payer on both sides", async ({ request }) => {
    const v = await addCard(request, "Visa", "SGD");
    const s = await addNet(request);
    expect((await owner(request, "PUT", `${PAY}?subscriptionId=${s}`, { payer: v })).status).toBe(200);
    setReply({ kind: "sub-edit", target: "Netflix", set: { price: 17.9 }, leftOut: [] });
    const r = await ask(request, { instruction: "change Netflix to SGD 17.90" });
    const j = r.json as { kind: string; edit: { before: { payment: unknown }; after: { payment: unknown; price: number }; problems: unknown } };
    expect(j.kind).toBe("list-edit");
    const visa = { payer: v, label: "Visa", cardCurrency: "SGD" };
    expect(j.edit.before.payment).toEqual(visa);
    expect(j.edit.after.payment).toEqual(visa);
    expect(j.edit.after.price).toBe(17.9);
    expect(j.edit.problems).toEqual({});
  });

  test("E2E-08: a card that cannot be matched gets one question that names only same-currency payers", async ({ request }) => {
    await addCard(request, "Visa", "SGD");
    await addCard(request, "Visa Gold", "SGD");
    await addCard(request, "Amex", "USD");
    for (const typed of ["Mastercard", "Vis"]) {
      setReply(ADD(typed));
      const r = await ask(request, { instruction: ADD_TEXT(typed) });
      expect(r.status).toBe(200);
      expect(r.json).toEqual(askText("Visa, Visa Gold, Cash or Not set"));
      expect((r.json as { text: string }).text).not.toContain("Amex");
    }
    expect(await listSubs(request)).toHaveLength(0);
  });

  test("E2E-09: the owner's next message picks the card the question named", async ({ request }) => {
    const v = await addCard(request, "Visa", "SGD");
    const g = await addCard(request, "Visa Gold", "SGD");
    const turns = [{ instruction: ADD_TEXT("Vis"), reply: JSON.stringify(ADD("Vis")) }];
    setReply(ADD("Visa Gold"));
    const a = await ask(request, { instruction: "Visa Gold", turns });
    const aj = a.json as { kind: string; proposal: { content: { payment: unknown } } };
    expect(aj.kind).toBe("list-add");
    expect(aj.proposal.content.payment).toEqual({ payer: g, label: "Visa Gold", cardCurrency: "SGD" });
    setReply(ADD("Visa"));
    const b = await ask(request, { instruction: "Visa", turns });
    const bj = b.json as { kind: string; proposal: { content: { payment: unknown } } };
    expect(bj.kind).toBe("list-add");
    expect(bj.proposal.content.payment).toEqual({ payer: v, label: "Visa", cardCurrency: "SGD" });
  });

  test("E2E-10: a card of another currency is shown marked and is never saved", async ({ request }) => {
    const a = await addCard(request, "Amex", "USD");
    setReply(ADD("Amex"));
    const r = await ask(request, { instruction: ADD_TEXT("Amex") });
    const j = r.json as { kind: string; proposal: { content: { payment: unknown }; problems: unknown } };
    expect(j.kind).toBe("list-add");
    expect(j.proposal.content.payment).toEqual({ payer: a, label: "Amex", cardCurrency: "USD" });
    expect(j.proposal.problems).toEqual({ payment: "Amex is not in SGD. Use Cash or a card in SGD." });
    expect(await listSubs(request)).toHaveLength(0);
  });

  test("E2E-11: no stored card name or id reaches the answer service, and a non-owner sends nothing", async ({ request }) => {
    const p = await addCard(request, "Visa Platinum 4417", "SGD");
    setReply(ADD("Visa Platinum"));
    const r = await ask(request, { instruction: ADD_TEXT("Visa Platinum") });
    expect(r.json).toEqual(askText("Visa Platinum 4417, Cash or Not set"));
    const sent = path.join(ANSWER_DIR, "received.jsonl");
    const entries = fs
      .readFileSync(sent, "utf8")
      .split("\n")
      .filter((l) => l.trim() !== "")
      .map((l) => JSON.parse(l) as { body: Record<string, unknown> })
      .filter((e) => e.body?.model === "claude-sonnet-5-5");
    expect(entries).toHaveLength(1);
    const text = JSON.stringify(entries[0].body);
    expect(text).toContain("paid by Visa Platinum");
    expect(text).not.toContain("4417");
    expect(text).not.toContain(p);

    fs.rmSync(sent, { force: true });
    const body = { instruction: ADD_TEXT("Visa Platinum") };
    const none = await send(request, null, "POST", ROUTE, body);
    const other = await send(request, await cookieOf(OTHER), "POST", ROUTE, body);
    expect(none.status).toBe(401);
    expect(none.json).toEqual({ error: "not-signed-in" });
    expect(other.status).toBe(403);
    expect(other.json).toEqual({ error: "not-allowed" });
    expect(fs.existsSync(sent) ? fs.readFileSync(sent, "utf8").trim() : "").toBe("");
  });

  test("E2E-19: with no card, Cash is matched and a card name asks with Cash or Not set", async ({ request }) => {
    setReply(ADD("cash"));
    const a = await ask(request, { instruction: ADD_TEXT("cash") });
    const aj = a.json as { kind: string; proposal: { content: { payment: unknown } } };
    expect(aj.kind).toBe("list-add");
    expect(aj.proposal.content.payment).toEqual({ payer: "cash", label: "Cash", cardCurrency: null });
    setReply(ADD("Visa"));
    const b = await ask(request, { instruction: ADD_TEXT("Visa") });
    expect(b.json).toEqual(askText("Cash or Not set"));
  });

  test("E2E-21: an unreadable payment storage makes the turn unavailable and saves nothing", async ({ request }) => {
    setReply(ADD_NONE);
    setFlag(true);
    const r = await ask(request, { instruction: "add Netflix, SGD 15.90 a month, renews on the 5th" });
    setFlag(false);
    expect(r.status).toBe(503);
    expect(r.json).toEqual({ error: "unavailable" });
    expect(await listSubs(request)).toHaveLength(0);
    // The same reply is a valid proposal once the storage is readable, so the 503 above came from the flag.
    const again = await ask(request, { instruction: "add Netflix, SGD 15.90 a month, renews on the 5th" });
    expect(again.status).toBe(200);
    expect((again.json as { kind: string }).kind).toBe("list-add");
    expect(await listSubs(request)).toHaveLength(0);
  });

  test("E2E-22: a blank or whitespace payment is treated as not given and keeps the stored payer", async ({ request }) => {
    const v = await addCard(request, "Visa", "SGD");
    const s = await addNet(request);
    expect((await owner(request, "PUT", `${PAY}?subscriptionId=${s}`, { payer: v })).status).toBe(200);
    const visa = { payer: v, label: "Visa", cardCurrency: "SGD" };
    for (const blank of ["", "   "]) {
      setReply({ kind: "sub-edit", target: "Netflix", set: { price: 17.9, payment: blank }, leftOut: [] });
      const r = await ask(request, { instruction: "change Netflix to SGD 17.90" });
      expect(r.status).toBe(200);
      const j = r.json as {
        kind: string;
        edit: { entryId: string; before: { payment: unknown }; after: { payment: unknown; price: number }; problems: unknown };
      };
      expect(j.kind).toBe("list-edit");
      expect(j.edit.entryId).toBe(s);
      expect(j.edit.before.payment).toEqual(visa);
      expect(j.edit.after.payment).toEqual(visa);
      expect(j.edit.after.price).toBe(17.9);
      expect(j.edit.problems).toEqual({});
    }
    expect(await listPayments(request)).toEqual([expect.objectContaining({ subscriptionId: s, payer: v })]);

    // An add with a blank payment (no card stored) carries no payment key.
    reset();
    setReply(ADD(""));
    const r = await ask(request, { instruction: "add Netflix, SGD 15.90 a month, renews on the 5th" });
    expect(r.status).toBe(200);
    const j = r.json as { kind: string; proposal: { content: Record<string, unknown> } };
    expect(j.kind).toBe("list-add");
    expect("payment" in j.proposal.content).toBe(false);
  });
});

// ---- Browser rows (Step 3) ----
type Recorded = { method: string; path: string };
async function ownerPage(browser: Browser): Promise<{ page: Page; requests: Recorded[]; close: () => Promise<void> }> {
  const base = test.info().project.use.baseURL ?? "http://localhost:3000";
  const context = await browser.newContext({ baseURL: base });
  const token = (await cookieOf(OWNER)).slice(SESSION_COOKIE.length + 1);
  await context.addCookies([{ name: SESSION_COOKIE, value: token, url: base }]);
  const page = await context.newPage();
  const requests: Recorded[] = [];
  page.on("request", (r) => {
    const u = new URL(r.url());
    requests.push({ method: r.method(), path: u.pathname });
  });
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
const writes = (requests: Recorded[]): string[] =>
  requests.filter((r) => r.method !== "GET").map((r) => r.method + " " + r.path);
async function openSubscriptions(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Subscriptions", exact: true }).click();
}
const sectionItem = (page: Page, name: string): Locator =>
  page
    .getByRole("list", { name: "Subscriptions", exact: true })
    .getByRole("listitem")
    .filter({ has: page.getByRole("heading", { level: 3, name, exact: true }) });
const setPayer = async (request: APIRequestContext, s: string, payer: string): Promise<void> => {
  expect((await owner(request, "PUT", `${PAY}?subscriptionId=${s}`, { payer })).status).toBe(200);
};

test.describe("assistant payment browser flows", () => {
  test.describe.configure({ mode: "default" });
  test.beforeEach(() => reset());

  test("E2E-12: an added subscription with a typed card saves the six values then the payment", async ({ browser, request }) => {
    await addCard(request, "Visa", "SGD");
    setReply(ADD("Visa"));
    const { page, requests, close } = await ownerPage(browser);
    await sendInstruction(page, ADD_TEXT("Visa"));
    const group = grp(page, "Proposed subscription");
    await expect(group).toBeVisible();
    await expect(field(group, "Payment")).toContainText("Visa");
    await expect(field(group, "Payment")).not.toContainText("Suggested");
    await expect(btn(group, "Approve")).toBeEnabled();
    expect(writes(requests)).toEqual(["POST /api/admin/assistant/"]);
    await btn(group, "Approve").click();
    await expect(logOf(page)).toContainText("Subscription added.");
    expect(writes(requests)).toEqual(["POST /api/admin/assistant/", "POST /api/admin/subscriptions/", "PUT /api/admin/subscriptions/payment/"]);
    expect(writes(requests)).not.toContain("POST /api/admin/publish/");
    await openSubscriptions(page);
    await expect(sectionItem(page, "Netflix")).toContainText("Payment: Visa");
    await page.reload();
    await openSubscriptions(page);
    await expect(sectionItem(page, "Netflix")).toContainText("Payment: Visa");
    for (const url of ["/", "/blog/", "/rss.xml/", "/sitemap.xml"]) {
      expect(await (await request.get(url)).text(), url).not.toContain("Visa");
    }
    await close();
  });

  for (const [text, reply, expected] of [
    ["Netflix is paid by Cash now", "cash", "Cash"],
    ["Netflix is not paid by a card now", "not set", "Not set"],
  ] as const) {
    test(`E2E-13: a payment change to ${expected} shows before and after and saves the subscription then the payment`, async ({ browser, request }) => {
      const v = await addCard(request, "Visa", "SGD");
      const s = await addNet(request);
      await setPayer(request, s, v);
      setReply({ kind: "sub-edit", target: "Netflix", set: { payment: reply }, leftOut: [] });
      const { page, requests, close } = await ownerPage(browser);
      await sendInstruction(page, text);
      const group = grp(page, "Proposed subscription change");
      await expect(group).toBeVisible();
      await expect(field(group, "Payment")).toContainText("Before: Visa");
      await expect(field(group, "Payment")).toContainText(`After: ${expected}`);
      const mark = requests.length;
      await btn(group, "Approve").click();
      await expect(logOf(page)).toContainText("Subscription saved.");
      expect(writes(requests.slice(mark))).toEqual(["PUT /api/admin/subscriptions/", "PUT /api/admin/subscriptions/payment/"]);
      await page.reload();
      await openSubscriptions(page);
      await expect(sectionItem(page, "Netflix")).toContainText(`Payment: ${expected}`);
      await close();
    });
  }

  test("E2E-14: a price change keeps the payer and sends no payment request", async ({ browser, request }) => {
    const v = await addCard(request, "Visa", "SGD");
    const s = await addNet(request);
    await setPayer(request, s, v);
    setReply({ kind: "sub-edit", target: "Netflix", set: { price: 17.9 }, leftOut: [] });
    const { page, requests, close } = await ownerPage(browser);
    await sendInstruction(page, "change Netflix to SGD 17.90");
    const group = grp(page, "Proposed subscription change");
    await expect(group).toBeVisible();
    await expect(field(group, "Payment")).toContainText("Unchanged: Visa");
    await expect(field(group, "Price")).toContainText("Before: 15.90");
    await expect(field(group, "Price")).toContainText("After: 17.90");
    await btn(group, "Approve").click();
    await expect(logOf(page)).toContainText("Subscription saved.");
    expect(writes(requests)).toEqual(["POST /api/admin/assistant/", "PUT /api/admin/subscriptions/"]);
    await page.reload();
    await openSubscriptions(page);
    await expect(sectionItem(page, "Netflix")).toContainText("17.90");
    await expect(sectionItem(page, "Netflix")).toContainText("Payment: Visa");
    await close();
  });

  test("E2E-15: an unmatched card asks one question and the next message picks the card", async ({ browser, request }) => {
    await addCard(request, "Visa", "SGD");
    await addCard(request, "Visa Gold", "SGD");
    setReply(ADD("Vis"));
    const { page, requests, close } = await ownerPage(browser);
    await sendInstruction(page, ADD_TEXT("Vis"));
    await expect(logOf(page)).toContainText('What is the payment (Visa, Visa Gold, Cash or Not set) of the subscription "Netflix"?');
    await expect(grp(page, "Proposed subscription")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Approve", exact: true })).toHaveCount(0);
    expect(writes(requests)).toEqual(["POST /api/admin/assistant/"]);
    setReply(ADD("Visa Gold"));
    await sendInstruction(page, "Visa Gold");
    const group = grp(page, "Proposed subscription");
    await expect(group).toBeVisible();
    await expect(field(group, "Payment")).toContainText("Visa Gold");
    await expect(btn(group, "Approve")).toBeEnabled();
    await close();
  });

  test("E2E-16: a card of another currency is marked and Approve is off", async ({ browser, request }) => {
    await addCard(request, "Amex", "USD");
    setReply(ADD("Amex"));
    const { page, requests, close } = await ownerPage(browser);
    await sendInstruction(page, ADD_TEXT("Amex"));
    const group = grp(page, "Proposed subscription");
    await expect(group).toBeVisible();
    await expect(field(group, "Payment")).toContainText("Amex");
    await expect(field(group, "Payment")).toContainText("Problem: Amex is not in SGD. Use Cash or a card in SGD.");
    await expect(btn(group, "Approve")).toBeDisabled();
    expect(writes(requests)).toEqual(["POST /api/admin/assistant/"]);
    expect(await listSubs(request)).toHaveLength(0);
    await close();
  });

  test("E2E-17: a failed payment save leaves the subscription saved and says so", async ({ browser, request }) => {
    const v = await addCard(request, "Visa", "SGD");
    setReply(ADD("Visa"));
    const { page, close } = await ownerPage(browser);
    await sendInstruction(page, ADD_TEXT("Visa"));
    const group = grp(page, "Proposed subscription");
    await expect(group).toBeVisible();
    expect((await owner(request, "DELETE", `${CARDS}?id=${v}`)).status).toBe(200);
    await btn(group, "Approve").click();
    await expect(logOf(page)).toContainText("The subscription was saved, but its payment or its tag could not be saved. The earlier payment and tag are kept.");
    await expect(group).toContainText("Saved without all its parts");
    await openSubscriptions(page);
    await expect(sectionItem(page, "Netflix")).toHaveCount(1);
    await expect(sectionItem(page, "Netflix")).toContainText("Payment: Not set");
    await close();
  });

  test("E2E-18: an add that names no payment shows Not set and saves no payment", async ({ browser, request }) => {
    await addCard(request, "Visa", "SGD");
    setReply(ADD_NONE);
    const { page, requests, close } = await ownerPage(browser);
    await sendInstruction(page, "add Netflix, SGD 15.90 a month, renews on the 5th");
    const group = grp(page, "Proposed subscription");
    await expect(group).toBeVisible();
    await expect(field(group, "Payment")).toContainText("Not set");
    await expect(field(group, "Payment")).not.toContainText("Suggested");
    await btn(group, "Approve").click();
    await expect(logOf(page)).toContainText("Subscription added.");
    expect(writes(requests)).toEqual(["POST /api/admin/assistant/", "POST /api/admin/subscriptions/"]);
    expect(await listPayments(request)).toEqual([]);
    await close();
  });

  test("E2E-20: a currency change away from the card's currency clears the payment", async ({ browser, request }) => {
    const v = await addCard(request, "Visa", "SGD");
    const s = await addNet(request);
    await setPayer(request, s, v);
    setReply({ kind: "sub-edit", target: "Netflix", set: { currency: "USD" }, leftOut: [] });
    const { page, requests, close } = await ownerPage(browser);
    await sendInstruction(page, "Netflix is now in USD");
    const group = grp(page, "Proposed subscription change");
    await expect(group).toBeVisible();
    await expect(field(group, "Payment")).toContainText("Before: Visa");
    await expect(field(group, "Payment")).toContainText("After: Not set");
    await expect(btn(group, "Approve")).toBeEnabled();
    const mark = requests.length;
    await btn(group, "Approve").click();
    await expect(logOf(page)).toContainText("Subscription saved.");
    expect(writes(requests.slice(mark))).toEqual(["PUT /api/admin/subscriptions/", "PUT /api/admin/subscriptions/payment/"]);
    expect(await listPayments(request)).toEqual([]);
    await close();
  });
});
