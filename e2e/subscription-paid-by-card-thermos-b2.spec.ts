import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { encode } from "next-auth/jwt";

test.describe.configure({ mode: "default" });

type Loose = { [key: string]: Loose } & ((...args: unknown[]) => Loose);
const load = (name: string): Promise<Loose> => import(`../src/lib/admin/${name}`);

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

type Edit = { entryId: string; before: Record<string, unknown>; after: Record<string, unknown> };
type Setup = { v: string; a: string; s: string };

async function setup(request: APIRequestContext): Promise<Setup> {
  reset();
  const c1 = await send(request, "POST", CARDS, { name: "Visa", currency: "SGD" });
  const c2 = await send(request, "POST", CARDS, { name: "Amex", currency: "SGD" });
  const v = (c1.json as { card: { id: string } }).card.id;
  const a = (c2.json as { card: { id: string } }).card.id;
  const sub = await send(request, "POST", SUBS, NET);
  expect(sub.status).toBe(200);
  const s = (sub.json as { subscription: { id: string } }).subscription.id;
  expect((await send(request, "PUT", `${PAY}?subscriptionId=${s}`, { payer: v })).status).toBe(200);
  return { v, a, s };
}

async function propose(request: APIRequestContext): Promise<Edit> {
  setReply({ kind: "sub-edit", target: "Netflix", set: { payment: "Cash" }, leftOut: [] });
  const r = await send(request, "POST", ROUTE, { instruction: "change Netflix to be paid with cash" });
  expect(r.status).toBe(200);
  const j = r.json as { kind: string; edit: Edit & { before: { payment: { payer: string } }; after: { payment: { payer: string } } } };
  expect(j.kind).toBe("list-edit");
  return j.edit;
}

// Stores that read and write the stand-in routes through the owner-signed request.
async function approveEdit(request: APIRequestContext, edit: Edit): Promise<unknown> {
  const mod = (await load("assistantSubscriptionStore")) as unknown as {
    subscriptionApprove: (s: unknown, p: unknown) => unknown;
  };
  const sec = (await load("assistantSectionApprove")) as unknown as {
    approveSectionEdit: (a: unknown, e: unknown) => Promise<unknown>;
  };
  const store = {
    list: async () => ((await send(request, "GET", SUBS)).json as { subscriptions: unknown[] }).subscriptions,
    add: async () => {
      throw new Error("not used");
    },
    change: async (id: string, values: unknown) => {
      const r = await send(request, "PUT", `${SUBS}?id=${id}`, values);
      expect(r.status).toBe(200);
      return (r.json as { subscription: unknown }).subscription;
    },
    remove: async () => undefined,
  };
  const payments = {
    list: async () => (await send(request, "GET", PAY)).json,
    set: async (id: string, payer: string | null) => {
      const r = await send(request, "PUT", `${PAY}?subscriptionId=${id}`, { payer });
      expect(r.status).toBe(200);
      return payer;
    },
  };
  return sec.approveSectionEdit(mod.subscriptionApprove(store, payments), edit);
}

async function payerOf(request: APIRequestContext, s: string): Promise<string | null> {
  const r = await send(request, "GET", PAY);
  const list = (r.json as { payments: { subscriptionId: string; payer: string }[] }).payments;
  return list.find((p) => p.subscriptionId === s)?.payer ?? null;
}

test("B2: a payer changed since the proposal is caught on Approve", async ({ request }) => {
  const { v, a, s } = await setup(request);
  const edit = await propose(request);
  expect(edit.entryId).toBe(s);
  expect((edit.before.payment as { payer: string }).payer).toBe(v);
  expect((edit.after.payment as { payer: string }).payer).toBe("cash");

  // The owner's newer change.
  expect((await send(request, "PUT", `${PAY}?subscriptionId=${s}`, { payer: a })).status).toBe(200);

  expect(await approveEdit(request, edit)).toEqual({ ok: false, kind: "changed" });
  expect(await payerOf(request, s)).toBe(a);
  const list = ((await send(request, "GET", SUBS)).json as { subscriptions: Record<string, unknown>[] }).subscriptions;
  expect(list).toHaveLength(1);
  expect(list[0]).toMatchObject(NET);
});

test("B2 [regression]: with no change between proposal and Approve the payment is saved", async ({ request }) => {
  const { s } = await setup(request);
  const edit = await propose(request);
  expect(await approveEdit(request, edit)).toMatchObject({ ok: true });
  expect(await payerOf(request, s)).toBe("cash");
});
