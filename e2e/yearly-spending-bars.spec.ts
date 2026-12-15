import { expect, test } from "@playwright/test";

// Loaded by a computed path so the file type-checks before the module exists.
type Loose = { [key: string]: Loose } & ((...args: unknown[]) => Loose);
const load = (name: string): Promise<Loose> => import(`../src/lib/admin/${name}`);

type Sub = { name: string; price: number; currency: string; period: string };
type Card = { id: string; name: string; currency: string };
type Amt = { source: string; month: string; amount: number };
type Income = { state: "set"; cents: number; currency: string } | { state: "not-set" } | { state: "failed" };
type Seg = { kind: string; id: string | null; name: string; cents: number; cardIndex: number };
type Month = { month: string; name: string; segments: Seg[]; totalCents: number };
type Source = { kind: string; key: string; id: string | null; name: string; yearCents: number | null; cardIndex: number };
type Bars = {
  currency: string;
  year: number;
  months: Month[];
  incomeCents: number | null;
  sources: Source[];
  notes: Record<string, unknown>[];
};
type Input = { subscriptions: Sub[]; income: Income; cards: Card[] | null; amounts: Amt[] | null; year: number };

async function build(input: Input): Promise<Bars> {
  const figures = await load("spendingFigures");
  return figures.buildYearBars(input) as unknown as Bars;
}
const sub = (name: string, price: number, currency = "SGD", period = "monthly"): Sub => ({ name, price, currency, period });
const visa: Card = { id: "c1", name: "Visa", currency: "SGD" };
const set500: Income = { state: "set", cents: 500000, currency: "SGD" };
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const e01Input = (): Input => ({
  subscriptions: [sub("Netflix", 100)],
  income: set500,
  cards: [visa],
  amounts: [
    { source: "c1", month: "2026-03", amount: 1200 },
    { source: "c1", month: "2026-07", amount: 5500 },
    { source: "cash", month: "2026-03", amount: 300 },
    { source: "c1", month: "2025-03", amount: 9999 },
  ],
  year: 2026,
});

test("E2E-01: twelve months of stacked segments, the income and the year totals", async () => {
  const bars = await build(e01Input());
  expect(bars.currency).toBe("SGD");
  expect(bars.year).toBe(2026);
  expect(bars.months.length).toBe(12);
  expect(bars.months.map((m) => m.month)).toEqual(MONTHS.map((_, i) => `2026-${String(i + 1).padStart(2, "0")}`));
  expect(bars.months.map((m) => m.name)).toEqual(MONTHS);
  const mar = bars.months[2];
  expect(mar.segments.map((s) => s.kind)).toEqual(["subscriptions", "card", "cash"]);
  expect(mar.segments.map((s) => s.cents)).toEqual([10000, 120000, 30000]);
  expect(mar.totalCents).toBe(160000);
  const jul = bars.months[6];
  expect(jul.segments.map((s) => s.kind)).toEqual(["subscriptions", "card"]);
  expect(jul.segments.map((s) => s.cents)).toEqual([10000, 550000]);
  expect(jul.totalCents).toBe(560000);
  bars.months.forEach((m, i) => {
    if (i === 2 || i === 6) return;
    expect(m.segments.map((s) => [s.kind, s.cents])).toEqual([["subscriptions", 10000]]);
  });
  expect(bars.incomeCents).toBe(500000);
  expect(jul.totalCents).toBeGreaterThan(bars.incomeCents as number);
  expect(bars.sources.map((s) => s.name)).toEqual(["Subscriptions", "Visa", "Cash"]);
  expect(bars.sources.map((s) => s.yearCents)).toEqual([120000, 670000, 30000]);
  expect(bars.notes).toEqual([]);
  expect(JSON.stringify(bars)).not.toContain("999900");
});

test("E2E-02: a year with no recorded amounts shows only subscriptions", async () => {
  const bars = await build({ ...e01Input(), year: 2025, amounts: [{ source: "c1", month: "2026-03", amount: 1200 }] });
  expect(bars.months.length).toBe(12);
  for (const m of bars.months) {
    expect(m.segments.map((s) => [s.kind, s.cents])).toEqual([["subscriptions", 10000]]);
    expect(m.totalCents).toBe(10000);
  }
  expect(bars.sources.map((s) => [s.name, s.yearCents])).toEqual([
    ["Subscriptions", 120000],
    ["Visa", null],
    ["Cash", null],
  ]);
  expect(bars.notes).toEqual([]);
});

test("E2E-03: another currency is named as not included, a yearly price is a twelfth", async () => {
  const bars = await build({
    subscriptions: [sub("Plan", 120, "SGD", "yearly"), sub("Zoom", 5, "EUR")],
    income: set500,
    cards: [visa, { id: "c2", name: "Amex", currency: "USD" }],
    amounts: [{ source: "c2", month: "2026-03", amount: 400 }],
    year: 2026,
  });
  for (const m of bars.months) {
    const s = m.segments.find((x) => x.kind === "subscriptions");
    expect(s?.cents).toBe(1000);
  }
  const all = [...bars.months.flatMap((m) => m.segments), ...bars.sources];
  expect(all.some((x) => x.id === "c2" || x.name === "Amex" || x.name === "Zoom")).toBe(false);
  expect(bars.months[2].totalCents).toBe(1000);
  expect(bars.notes).toEqual([
    { kind: "not-included", name: "Amex", currency: "SGD" },
    { kind: "not-included", name: "Zoom", currency: "SGD" },
  ]);
  expect(bars.sources.map((s) => s.name)).toEqual(["Subscriptions", "Visa", "Cash"]);
});

test("E2E-04: no income, unreadable income, unreadable spending and empty years", async () => {
  const march = [{ source: "c1", month: "2026-03", amount: 200 }];
  const a = await build({ subscriptions: [], income: { state: "not-set" }, cards: [visa], amounts: march, year: 2026 });
  expect(a.incomeCents).toBeNull();
  expect(a.notes).toEqual([{ kind: "income-not-set" }]);
  expect(a.currency).toBe("SGD");
  expect(a.months[2].segments.map((s) => [s.kind, s.name, s.cents])).toEqual([["card", "Visa", 20000]]);
  a.months.forEach((m, i) => i !== 2 && expect(m.segments).toEqual([]));

  const b = await build({ subscriptions: [], income: { state: "failed" }, cards: [visa], amounts: march, year: 2026 });
  expect(b.incomeCents).toBeNull();
  expect(b.notes).toEqual([{ kind: "income-unreadable" }]);

  const c = await build({
    subscriptions: [sub("Netflix", 100)],
    income: set500,
    cards: [visa],
    amounts: [{ source: "c1", month: "2026-07", amount: 5500 }],
    year: 2026,
  });
  expect(c.incomeCents).toBe(500000);
  expect(c.months[6].totalCents).toBe(560000);
  expect(c.notes).toEqual([]);

  for (const [cards, amounts] of [[null, []], [[], null]] as [Card[] | null, Amt[] | null][]) {
    const r = await build({ subscriptions: [], income: set500, cards, amounts, year: 2026 });
    expect(r.months).toEqual([]);
    expect(r.sources).toEqual([]);
    expect(r.incomeCents).toBeNull();
    expect(r.notes).toEqual([{ kind: "spending-unreadable" }]);
  }

  const empty = (income: Income) => build({ subscriptions: [], income, cards: [], amounts: [], year: 2026 });
  const f = await empty({ state: "not-set" });
  expect(f.months.length).toBe(12);
  expect(f.months.every((m) => m.segments.length === 0)).toBe(true);
  expect(f.incomeCents).toBeNull();
  expect(f.notes).toEqual([{ kind: "income-not-set" }, { kind: "nothing-to-show-year" }]);
  const g = await empty(set500);
  expect(g.months.length).toBe(12);
  expect(g.months.every((m) => m.segments.length === 0)).toBe(true);
  expect(g.incomeCents).toBe(500000);
  expect(g.notes).toEqual([]);
  const h = await empty({ state: "failed" });
  expect(h.months.length).toBe(12);
  expect(h.incomeCents).toBeNull();
  expect(h.notes).toEqual([{ kind: "income-unreadable" }, { kind: "nothing-to-show-year" }]);
});

test("E2E-05: zero amounts add no segment, source order, and the text helpers", async () => {
  const figures = await load("spendingFigures");
  const bars = await build({
    subscriptions: [],
    income: { state: "not-set" },
    cards: [visa, { id: "c2", name: "Mastercard", currency: "SGD" }],
    amounts: [
      { source: "c2", month: "2026-03", amount: 100 },
      { source: "c1", month: "2026-03", amount: 0 },
      { source: "cash", month: "2026-09", amount: 7.5 },
    ],
    year: 2026,
  });
  expect(bars.months[2].segments.map((s) => [s.kind, s.id, s.cents])).toEqual([["card", "c2", 10000]]);
  expect(bars.months[8].segments.map((s) => [s.kind, s.cents])).toEqual([["cash", 750]]);
  bars.months.forEach((m, i) => i !== 2 && i !== 8 && expect(m.segments).toEqual([]));
  expect(bars.sources.map((s) => [s.name, s.yearCents, s.cardIndex])).toEqual([
    ["Visa", null, 0],
    ["Mastercard", 10000, 1],
    ["Cash", 750, 0],
  ]);
  expect(bars.sources[2].id).toBeNull();

  const full = await build(e01Input());
  expect(full.sources[0]).toMatchObject({ kind: "subscriptions", id: null, cardIndex: 0 });
  expect(full.months[2].segments[0]).toMatchObject({ kind: "subscriptions", id: null, cardIndex: 0 });

  expect(figures.monthLineText(full.months[2] as never, "SGD" as never)).toBe(
    "March: Subscriptions SGD 100.00, Visa SGD 1,200.00, Cash SGD 300.00",
  );
  const emptyMonth = (await build({ ...e01Input(), subscriptions: [], amounts: [] })).months[1];
  expect(figures.monthLineText(emptyMonth as never, "SGD" as never)).toBe("February: Nothing recorded");
  expect(figures.sourceYearText(full.sources[1] as never, "SGD" as never)).toBe("Visa: SGD 6,700.00 for the year");
  expect(figures.sourceYearText({ ...full.sources[2], yearCents: null } as never, "SGD" as never)).toBe("Cash: Not recorded");
  expect(figures.incomeLineText("SGD" as never, 500000 as never)).toBe("Income line: SGD 5,000.00");
  expect(figures.noteText({ kind: "nothing-to-show-year" } as never)).toBe("Nothing to show for this year");
  expect(figures.YEAR_BARS_TEXTS as unknown).toEqual({
    title: "Yearly spending",
    yearLabel: "Chart year",
    amountsLabel: "Yearly spending amounts",
    sourcesLabel: "Yearly spending sources",
    chartLabel: "Bar chart of the year's spending",
    loading: "Loading the year's spending…",
    chartLoading: "Loading chart…",
  });
  expect(figures.sliceColour(full.months[2].segments[1] as never)).toBe("var(--tag-1)");
  expect(figures.sliceColour(full.months[2].segments[2] as never)).toBe("var(--muted-soft)");
});
