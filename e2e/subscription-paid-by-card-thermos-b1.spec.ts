import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "default" });

const afterPrefix = (value: string): string => (value.startsWith("stand-in:") ? value.slice("stand-in:".length) : "");
const DB_FILE = afterPrefix(process.env.POSTGRES_URL ?? "");
const ANSWER_DIR = afterPrefix(process.env.ANTHROPIC_API_KEY ?? "");
const ROUTE = "/api/admin/assistant/";
const SUBS = "/api/admin/subscriptions/";
const CARDS = "/api/admin/subscriptions/cards/";
const PAY = "/api/admin/subscriptions/payment/";
const SESSION_COOKIE = "authjs.session-token";
const setting = (name: string): string => process.env[name] ?? "";

async function ownerCookie(): Promise<string> {
  const claims = { sub: "owner-1", email: setting("ADMIN_EMAIL"), name: "Owner Test", emailVerified: true };
  const token = await encode({ token: { ...claims }, secret: setting("AUTH_SECRET"), salt: SESSION_COOKIE, maxAge: 3600 });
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
  fs.writeFileSync(path.join(ANSWER_DIR, "assistant-reply"), JSON.stringify(value));
}
async function send(request: APIRequestContext, method: string, url: string, data?: unknown): Promise<{ status: number; json: unknown }> {
  const headers: Record<string, string> = { cookie: await ownerCookie() };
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

const NET = { name: "Netflix", price: 15.9, currency: "SGD", period: "monthly", day: 5, month: null };

async function setup(request: APIRequestContext): Promise<{ v: string; s: string }> {
  reset();
  const c = await send(request, "POST", CARDS, { name: "Visa", currency: "SGD" });
  expect(c.status).toBe(200);
  const v = (c.json as { card: { id: string } }).card.id;
  const a = await send(request, "POST", SUBS, NET);
  expect(a.status).toBe(200);
  const s = (a.json as { subscription: { id: string } }).subscription.id;
  expect((await send(request, "PUT", `${PAY}?subscriptionId=${s}`, { payer: v })).status).toBe(200);
  return { v, s };
}

type EditJson = { kind: string; edit: { entryId: string; before: { payment: unknown }; after: { payment: { payer: string } | undefined; price: number } } };

test.describe("cash is proposed only when the owner names it", () => {
  test("B1: an add whose instruction never names cash has no payment", async ({ request }) => {
    reset();
    expect((await send(request, "POST", CARDS, { name: "Visa", currency: "SGD" })).status).toBe(200);
    setReply({ kind: "sub-add", ...NET, payment: "Cash", leftOut: [] });
    const r = await send(request, "POST", ROUTE, { instruction: "add Netflix, SGD 15.90 a month, renews on the 5th" });
    expect(r.status).toBe(200);
    const j = r.json as { kind: string; proposal: { content: { payment?: { payer: string | null } } } };
    expect(j.kind).toBe("list-add");
    const payment = j.proposal.content.payment;
    expect(payment === undefined || payment.payer === null).toBe(true);
  });

  test("B1: an edit that never names cash keeps the stored payer", async ({ request }) => {
    const { v, s } = await setup(request);
    setReply({ kind: "sub-edit", target: "Netflix", set: { price: 17.9, payment: "Cash" }, leftOut: [] });
    const r = await send(request, "POST", ROUTE, { instruction: "change Netflix to SGD 17.90" });
    expect(r.status).toBe(200);
    const j = r.json as EditJson;
    expect(j.kind).toBe("list-edit");
    expect(j.edit.entryId).toBe(s);
    const visa = { payer: v, label: "Visa", cardCurrency: "SGD" };
    expect(j.edit.before.payment).toEqual(visa);
    expect(j.edit.after.payment).toEqual(visa);
    expect(j.edit.after.price).toBe(17.9);
  });

  test("E2E-B1 [regression]: an edit whose words name cash still proposes Cash", async ({ request }) => {
    await setup(request);
    setReply({ kind: "sub-edit", target: "Netflix", set: { price: 17.9, payment: "Cash" }, leftOut: [] });
    const r = await send(request, "POST", ROUTE, { instruction: "change Netflix to SGD 17.90 and pay it with cash" });
    expect(r.status).toBe(200);
    const j = r.json as EditJson;
    expect(j.kind).toBe("list-edit");
    expect(j.edit.after.payment?.payer).toBe("cash");
  });
});
