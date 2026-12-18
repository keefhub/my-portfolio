import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext } from "@playwright/test";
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
