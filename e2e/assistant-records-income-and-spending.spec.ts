import { expect, test } from "@playwright/test";

type Loose = Record<string, (...args: unknown[]) => unknown>;
const load = (name: string): Promise<Loose> => import(`../src/lib/admin/${name}`);

const TODAY = "2026-12-12";

test("E2E-01: monthOfWords, monthWordTyped and monthText read and show months", async () => {
  const m = await load("assistantMonth");
  const of = (value: string, today = TODAY) => m.monthOfWords(value, today);
  expect(of("November")).toBe("2026-11");
  expect(of("nov")).toBe("2026-11");
  expect(of("december")).toBe("2026-12");
  expect(of("January")).toBe("2026-01");
  expect(of("11")).toBe("2026-11");
  expect(of("2026-03")).toBe("2026-03");
  expect(of("March 2025")).toBe("2025-03");
  expect(of("November 1999")).toBe("1999-11");
  expect(of("Smarch")).toBeNull();
  expect(of("13")).toBeNull();
  expect(of("")).toBeNull();
  expect(of("December", "2026-01-05")).toBe("2025-12");
  expect(m.monthText("2026-11")).toBe("November 2026");
  expect(m.monthText("1999-12")).toBe("December 1999");
  expect(m.monthWordTyped("November", "Visa spent 420 in November")).toBe(true);
  expect(m.monthWordTyped("November", "Visa spent 420")).toBe(false);
  expect(m.monthWordTyped("nov", "spent in Nov")).toBe(true);
});

test("E2E-02: matchSource finds a card or Cash and sourceQuestion names them", async () => {
  const s = await load("assistantMoneySource");
  const cards = [
    { id: "c1", name: "Visa", currency: "SGD" },
    { id: "c2", name: "Amex", currency: "USD" },
    { id: "c3", name: "Visa Debit", currency: "SGD" },
  ];
  const match = (typed: string) => s.matchSource(typed, cards) as { kind: string; item?: unknown; labels?: string[] };
  expect(match("amex")).toMatchObject({ kind: "one", item: { source: "c2", label: "Amex", currency: "USD" } });
  expect(match("Visa")).toMatchObject({ kind: "one", item: { source: "c1", label: "Visa", currency: "SGD" } });
  expect(match("debit")).toMatchObject({ kind: "one", item: { source: "c3" } });
  expect(match("cash")).toMatchObject({ kind: "one", item: { source: "cash", label: "Cash", currency: null } });
  expect(match("Mastercard").kind).toBe("none");
  expect(match("").kind).toBe("none");
  const many = match("a");
  expect(many.kind).toBe("many");
  expect(many.labels).toEqual(["Visa", "Amex", "Visa Debit", "Cash"]);
  expect(s.sourceQuestion("spending amount", null, cards)).toBe("What is the card (Visa, Amex, Visa Debit or Cash) of this spending amount?");
  expect(s.sourceQuestion("spending amount", null, [])).toBe("What is the card (Cash) of this spending amount?");
});

test("E2E-03: suggestedKeys and missingFacts know the income and spending subjects", async () => {
  const s = (await load("assistantSuggest")) as unknown as {
    suggestedKeys: (subject: string, values: unknown, words: string) => string[];
    missingFacts: (subject: string, values: unknown) => string[];
    isSuggestedKeys: (value: unknown) => boolean;
  };
  expect(s.suggestedKeys("income", { amount: 5000, currency: "SGD" }, "set the monthly income to 5000")).toEqual(["currency"]);
  expect(s.suggestedKeys("income", { amount: 5000, currency: "SGD" }, "set the monthly income to 5000 sgd")).toEqual([]);
  expect(s.suggestedKeys("spending", { month: "2026-12", amount: 420 }, "Visa spent 420")).toEqual(["month"]);
  expect(s.suggestedKeys("spending", { month: "November", amount: 420 }, "Visa spent 420 in November")).toEqual([]);
  expect(s.missingFacts("spending", { source: null, month: null, amount: null })).toEqual(["source", "amount"]);
  expect(s.missingFacts("income", { amount: null, currency: null })).toEqual(["amount"]);
  expect(s.isSuggestedKeys(["month"])).toBe(true);
  expect(s.isSuggestedKeys(["amount"])).toBe(false);
  expect(s.isSuggestedKeys(["source"])).toBe(false);
});

type Result = { ok: boolean; kind?: string };

test("E2E-04: approveIncome and approveSpending compare, check and write once", async () => {
  const a = (await load("assistantMoneyApprove")) as unknown as {
    approveIncome: (edit: unknown, store: unknown) => Promise<Result>;
    approveSpending: (edit: unknown, store: unknown) => Promise<Result>;
  };
  const incomeStore = (stored: unknown, fail = false) => {
    const saves: unknown[][] = [];
    return {
      saves,
      read: async () => stored,
      save: async (...args: unknown[]) => {
        if (fail) throw new Error("down");
        saves.push(args);
        return { amount: args[0], currency: args[1] };
      },
    };
  };
  const sgd = (amount: number) => ({ amount, currency: "SGD" });
  const edit = { before: sgd(4000), after: sgd(5000) };
  let st = incomeStore(sgd(4000));
  expect(await a.approveIncome(edit, st)).toEqual({ ok: true });
  expect(st.saves).toEqual([[5000, "SGD"]]);
  st = incomeStore(sgd(4100));
  expect(await a.approveIncome(edit, st)).toMatchObject({ ok: false, kind: "changed" });
  expect(st.saves).toHaveLength(0);
  st = incomeStore(sgd(4000), true);
  expect(await a.approveIncome(edit, st)).toMatchObject({ ok: false, kind: "not-saved" });
  st = incomeStore(null);
  expect(await a.approveIncome({ before: null, after: sgd(5000) }, st)).toEqual({ ok: true });
  expect(st.saves).toHaveLength(1);
  st = incomeStore(sgd(1));
  expect(await a.approveIncome({ before: null, after: sgd(5000) }, st)).toMatchObject({ ok: false, kind: "changed" });
  expect(st.saves).toHaveLength(0);
  st = incomeStore(sgd(4000));
  expect(await a.approveIncome({ before: sgd(4000), after: sgd(-1) }, st)).toMatchObject({ ok: false, kind: "not-saved" });
  expect(st.saves).toHaveLength(0);

  const spendStore = (stored: unknown[], failWith?: Error) => {
    const writes: unknown[] = [];
    const years: unknown[] = [];
    return {
      writes,
      years,
      listAmounts: async (year: unknown) => {
        years.push(year);
        return stored;
      },
      saveAmount: async (entry: unknown) => {
        if (failWith) throw failWith;
        writes.push(entry);
        return entry;
      },
    };
  };
  const row = (month: string, amount: number) => ({ source: "c1", month, amount });
  const sEdit = { source: "c1", month: "2026-11", before: 300, after: 420 };
  let sp = spendStore([row("2026-11", 300), row("2026-10", 50)]);
  expect(await a.approveSpending(sEdit, sp)).toEqual({ ok: true });
  expect(sp.writes).toEqual([row("2026-11", 420)]);
  expect(sp.years).toContain(2026);
  sp = spendStore([row("2026-11", 310)]);
  expect(await a.approveSpending(sEdit, sp)).toMatchObject({ ok: false, kind: "changed" });
  expect(sp.writes).toHaveLength(0);
  const none = { source: "c1", month: "2026-11", before: null, after: 420 };
  sp = spendStore([], Object.assign(new Error("gone"), { name: "SpendingAmountCardGone" }));
  expect(await a.approveSpending(none, sp)).toMatchObject({ ok: false, kind: "gone" });
  sp = spendStore([], new Error("down"));
  expect(await a.approveSpending(none, sp)).toMatchObject({ ok: false, kind: "not-saved" });
  expect(sp.writes).toHaveLength(0);
});
