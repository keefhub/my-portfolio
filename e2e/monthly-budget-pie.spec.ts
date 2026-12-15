import { expect, test } from "@playwright/test";

// Loaded by a computed path so the file type-checks before the module exists.
type Loose = { [key: string]: Loose } & ((...args: unknown[]) => Loose);
const load = (name: string): Promise<Loose> => import(`../src/lib/admin/${name}`);

type Sub = { name: string; price: number; currency: string; period: string };
type Card = { id: string; name: string; currency: string };
type Amt = { source: string; month: string; amount: number };
type Income = { state: "set"; cents: number; currency: string } | { state: "not-set" } | { state: "failed" };
type Slice = { kind: string; id: string | null; name: string; cents: number | null; share: number | null; cardIndex: number };
type Pie = { currency: string; slices: Slice[]; rows: Slice[]; totalCents: number; notes: Record<string, unknown>[] };

async function build(input: {
  subscriptions: Sub[];
  income: Income;
  cards: Card[] | null;
  amounts: Amt[] | null;
  month: string;
}): Promise<Pie> {
  const figures = await load("spendingFigures");
  return figures.buildMonthPie(input) as unknown as Pie;
}
const sub = (name: string, price: number, currency = "SGD", period = "monthly"): Sub => ({ name, price, currency, period });
const visa: Card = { id: "c1", name: "Visa", currency: "SGD" };

test("E2E-01: the pie lists subscriptions, cards, Cash and Left over with shares of the income", async () => {
  const figures = await load("spendingFigures");
  const pie = await build({
    subscriptions: [sub("Netflix", 100)],
    income: { state: "set", cents: 500000, currency: "SGD" },
    cards: [visa, { id: "c2", name: "Mastercard", currency: "SGD" }],
    amounts: [
      { source: "c1", month: "2026-03", amount: 1200 },
      { source: "c2", month: "2026-03", amount: 50.5 },
      { source: "cash", month: "2026-03", amount: 300 },
      { source: "c1", month: "2026-02", amount: 9999 },
    ],
    month: "2026-03",
  });
  expect(pie.currency).toBe("SGD");
  expect(pie.slices.map((s) => s.kind)).toEqual(["subscriptions", "card", "card", "cash", "left-over"]);
  expect(pie.slices.map((s) => s.cents)).toEqual([10000, 120000, 5050, 30000, 334950]);
  expect(pie.slices.map((s) => s.share)).toEqual([2, 24, 1, 6, 67]);
  expect(pie.totalCents).toBe(500000);
  expect(pie.rows).toEqual(pie.slices);
  expect(pie.notes).toEqual([]);

  const kinds = figures.SOURCE_KINDS as unknown as Record<string, { colour(s: { cardIndex: number }): string }>;
  expect(kinds.card.colour({ cardIndex: 0 })).toBe("var(--tag-1)");
  expect(kinds.card.colour({ cardIndex: 1 })).toBe("var(--tag-2)");
  expect(kinds.card.colour({ cardIndex: 8 })).toBe("var(--tag-1)");
  expect(kinds.subscriptions.colour({ cardIndex: 0 })).toBe("var(--accent-secondary)");
  expect(kinds.cash.colour({ cardIndex: 0 })).toBe("var(--muted-soft)");
  expect(kinds["left-over"].colour({ cardIndex: 0 })).toBe("var(--accent-primary)");
});

test("E2E-02: another currency is named as not included and the currency follows the income", async () => {
  const input = {
    subscriptions: [sub("Plan", 100, "SGD", "yearly"), sub("Zoom", 5, "EUR")],
    cards: [visa, { id: "c2", name: "Amex", currency: "USD" }],
    amounts: [
      { source: "c1", month: "2026-03", amount: 0 },
      { source: "c2", month: "2026-03", amount: 400 },
    ],
    month: "2026-03",
  };
  const a = await build({ ...input, income: { state: "not-set" } });
  expect(a.currency).toBe("SGD");
  expect(a.slices.length).toBe(1);
  expect(a.slices[0].kind).toBe("subscriptions");
  expect(a.slices[0].cents).toBe(833);
  expect(a.rows.map((r) => [r.name === "Visa" || r.name === "Cash" ? r.name : r.kind, r.cents])).toEqual([
    ["subscriptions", 833],
    ["Visa", null],
    ["Cash", null],
  ]);
  expect(a.notes.filter((n) => n.kind === "not-included")).toEqual([
    { kind: "not-included", name: "Amex", currency: "SGD" },
    { kind: "not-included", name: "Zoom", currency: "SGD" },
  ]);
  expect([...a.slices, ...a.rows].some((r) => r.name === "Amex" || r.name === "Zoom")).toBe(false);

  const b = await build({ ...input, income: { state: "set", cents: 30000, currency: "USD" } });
  expect(b.currency).toBe("USD");
  expect(b.slices.length).toBe(1);
  expect(b.slices[0]).toMatchObject({ kind: "card", name: "Amex", cents: 40000, share: 100, cardIndex: 1 });
  expect(b.rows.map((r) => [r.name, r.cents])).toEqual([
    ["Amex", 40000],
    ["Cash", null],
  ]);
  expect(b.totalCents).toBe(40000);
  expect(b.notes).toEqual([
    { kind: "over-income", currency: "USD", cents: 10000 },
    { kind: "not-included", name: "Visa", currency: "USD" },
    { kind: "not-included", name: "Plan", currency: "USD" },
    { kind: "not-included", name: "Zoom", currency: "USD" },
  ]);
});

test("E2E-03: left over appears only when the income is more than the spending", async () => {
  const run = (visaAmount: number) =>
    build({
      subscriptions: [sub("Rent", 400)],
      income: { state: "set", cents: 100000, currency: "SGD" },
      cards: [visa],
      amounts: [
        { source: "c1", month: "2026-03", amount: visaAmount },
        { source: "cash", month: "2026-03", amount: 100 },
      ],
      month: "2026-03",
    });

  const a = await run(900);
  expect(a.slices.some((s) => s.kind === "left-over")).toBe(false);
  expect(a.notes).toEqual([{ kind: "over-income", currency: "SGD", cents: 40000 }]);
  expect(a.slices.map((s) => s.share)).toEqual([29, 64, 7]);
  expect(a.totalCents).toBe(140000);

  const b = await run(500);
  expect(b.slices.some((s) => s.kind === "left-over")).toBe(false);
  expect(b.notes).toEqual([]);
  expect(b.slices.map((s) => s.share)).toEqual([40, 50, 10]);

  const c = await run(499.99);
  const left = c.slices.find((s) => s.kind === "left-over");
  expect(left).toMatchObject({ cents: 1, share: 0 });
  expect(c.totalCents).toBe(100000);
  expect(c.notes).toEqual([]);
});

test("E2E-04: no income, an unreadable income and unreadable spending", async () => {
  const base = { subscriptions: [sub("Rent", 100)], month: "2026-03" };
  const amounts = [{ source: "c1", month: "2026-03", amount: 200 }];

  const a = await build({ ...base, income: { state: "not-set" }, cards: [visa], amounts });
  expect(a.slices.some((s) => s.kind === "left-over")).toBe(false);
  expect(a.notes).toEqual([{ kind: "income-not-set" }]);
  expect(a.slices.map((s) => s.share)).toEqual([33, 67]);
  expect(a.totalCents).toBe(30000);
  expect(a.currency).toBe("SGD");

  const b = await build({ ...base, income: { state: "failed" }, cards: [visa], amounts });
  expect(b.slices).toEqual(a.slices);
  expect(b.notes).toEqual([{ kind: "income-unreadable" }]);

  const c = await build({ ...base, income: { state: "not-set" }, cards: null, amounts });
  const d = await build({ ...base, income: { state: "not-set" }, cards: [], amounts: null });
  for (const p of [c, d]) {
    expect(p.slices).toEqual([]);
    expect(p.rows).toEqual([]);
    expect(p.totalCents).toBe(0);
    expect(p.notes).toEqual([{ kind: "spending-unreadable" }]);
  }

  const e = await build({ subscriptions: [], income: { state: "not-set" }, cards: [], amounts: [], month: "2026-03" });
  expect(e.slices).toEqual([]);
  expect(e.rows.map((r) => [r.name, r.cents])).toEqual([["Cash", null]]);
  expect(e.notes).toEqual([{ kind: "income-not-set" }, { kind: "nothing-to-show" }]);
});

test("E2E-05: the row, note and total texts", async () => {
  const f = await load("spendingFigures");
  const rowText = f.rowText as unknown as (row: unknown, currency: string) => string;
  const noteText = f.noteText as unknown as (note: unknown) => string;
  const totalText = f.totalText as unknown as (currency: string, cents: number) => string;

  expect(rowText({ name: "Visa", cents: 120000, share: 24 }, "SGD")).toBe("Visa: SGD 1,200.00 (24%)");
  expect(rowText({ name: "Cash", cents: null, share: null }, "SGD")).toBe("Cash: Not recorded");
  expect(totalText("SGD", 500000)).toBe("Chart adds up to SGD 5,000.00");
  expect(noteText({ kind: "income-not-set" })).toBe("Income is not set");
  expect(noteText({ kind: "income-unreadable" })).toBe("Left over is not shown because your income could not be loaded");
  expect(noteText({ kind: "over-income", currency: "SGD", cents: 40000 })).toBe("Spending is SGD 400.00 over your income");
  expect(noteText({ kind: "not-included", name: "Amex", currency: "SGD" })).toBe("Amex is not included because it is not in SGD");
  expect(noteText({ kind: "nothing-to-show" })).toBe("Nothing to show for this month");
  expect(noteText({ kind: "spending-unreadable" })).toBe("The spending could not be loaded.");

  expect(f.MONTH_PIE_TEXTS as unknown).toEqual({
    title: "Monthly budget",
    listLabel: "Monthly budget amounts",
    pieLabel: "Pie chart of the monthly budget",
    loading: "Loading the month's spending…",
    chartLoading: "Loading chart…",
  });
  expect(typeof f.SPENDING_NOTES["nothing-to-show"]).toBe("function");
});
