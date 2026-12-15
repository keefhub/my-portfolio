import { expect, test } from "@playwright/test";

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
