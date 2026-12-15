import { expect, test } from "@playwright/test";

// Plain Node imports of the figure modules, loaded by a computed path.
type Loose = { [key: string]: Loose } & ((...args: unknown[]) => Loose);
const load = (name: string): Promise<Loose> => import(`../src/lib/admin/${name}`);

type Row = { name: string; cents: number | null; share: number | null };
type Seg = { name: string; cents: number; key: string };
type Month = { month: string; name: string; segments: Seg[] };
type Pie = { rows: Row[]; slices: Row[]; totalCents: number; notes: Record<string, unknown>[] };
type Bars = { months: Month[]; sources: { key: string; yearCents: number | null }[]; notes: Record<string, unknown>[] };

const NOT_SET = { state: "not-set" } as const;
const visa = { id: "c1", name: "Visa", currency: "SGD" };
const netflix = { id: "s1", name: "Netflix", price: 20, currency: "SGD", period: "monthly", month: null };
const pay = (subscriptionId: string, payer: string) => ({ subscriptionId, payer });
const amt = (source: string, month: string, amount: number) => ({ source, month, amount });

async function pie(input: Record<string, unknown>): Promise<{ pie: Pie; lines: string[] }> {
  const f = await load("spendingFigures");
  const result = f.buildMonthPie(input) as unknown as Pie;
  const rowText = f.rowText as unknown as (row: Row, currency: string) => string;
  return { pie: result, lines: result.rows.map((r) => rowText(r, "SGD")) };
}
async function bars(input: Record<string, unknown>): Promise<Bars> {
  const f = await load("spendingFigures");
  return f.buildYearBars(input) as unknown as Bars;
}
async function monthLine(m: Month): Promise<string> {
  const f = await load("spendingFigures");
  return (f.monthLineText as unknown as (m: Month, c: string) => string)(m, "SGD");
}
const base = (over: Record<string, unknown> = {}) => ({
  subscriptions: [netflix],
  income: NOT_SET,
  cards: [visa],
  amounts: [amt("c1", "2026-06", 100)],
  month: "2026-06",
  payments: [pay("s1", "c1")],
  ...over,
});

test("E2E-01: chargeCents", async () => {
  const t = await load("subscriptionTotals");
  const c = t.chargeCents as unknown as (p: unknown, m: string) => number;
  const monthly = { price: 20, period: "monthly", month: null };
  const yearly = { price: 120, period: "yearly", month: 3 };
  expect([c(monthly, "2026-06"), c(monthly, "2026-01")]).toEqual([2000, 2000]);
  expect([c(yearly, "2026-03"), c(yearly, "2026-04"), c(yearly, "2027-03")]).toEqual([12000, 0, 12000]);
  expect(c({ price: 120, period: "yearly", month: null }, "2026-03")).toBe(0);
  expect(c({ price: 9.99, period: "monthly", month: null }, "2026-06")).toBe(999);
});

test("E2E-02: a card paying a subscription is reduced", async () => {
  const { pie: p, lines } = await pie(base());
  expect(lines).toContain("Subscriptions: SGD 20.00 (20%)");
  expect(lines).toContain("Visa: SGD 80.00 (80%)");
  expect(p.totalCents).toBe(10000);
  expect(p.slices.map((s) => [s.name, s.cents])).toEqual([["Subscriptions", 2000], ["Visa", 8000]]);
});

test("E2E-03: Cash paying a subscription is reduced", async () => {
  const { pie: p, lines } = await pie(
    base({ cards: [], amounts: [amt("cash", "2026-06", 50)], payments: [pay("s1", "cash")] }),
  );
  expect(lines).toContain("Subscriptions: SGD 20.00 (40%)");
  expect(lines).toContain("Cash: SGD 30.00 (60%)");
  expect(p.totalCents).toBe(5000);
});

test("E2E-04: a shortfall shows the payer as zero, never negative", async () => {
  const { pie: p, lines } = await pie(base({ amounts: [amt("c1", "2026-06", 10)] }));
  expect(lines).toContain("Subscriptions: SGD 20.00 (100%)");
  expect(lines).toContain("Visa: SGD 0.00 (0%)");
  const row = p.rows.find((r) => r.name === "Visa");
  expect(row?.cents).toBe(0);
  expect(row?.share).toBe(0);
  expect([...p.rows, ...p.slices].every((r) => (r.cents ?? 0) >= 0)).toBe(true);
  expect(p.slices.map((s) => s.name)).toEqual(["Subscriptions"]);
  expect(p.totalCents).toBe(2000);
});

test("E2E-05: the year bars show the zero payer", async () => {
  const b = await bars({
    subscriptions: [netflix],
    income: NOT_SET,
    cards: [visa],
    amounts: [amt("c1", "2026-06", 10)],
    year: 2026,
    payments: [pay("s1", "c1")],
  });
  const june = b.months[5];
  expect(june.segments.find((s) => s.name === "Visa")?.cents).toBe(0);
  expect(june.segments.find((s) => s.name === "Subscriptions")?.cents).toBe(2000);
  expect(await monthLine(june)).toBe("June: Subscriptions SGD 20.00, Visa SGD 0.00");
  expect(b.months.every((m) => m.segments.every((s) => s.cents >= 0))).toBe(true);
  expect(b.sources.find((s) => s.key === "c1")?.yearCents).toBe(0);
});

test("E2E-06: no recorded amount stays Not recorded; no payments changes nothing", async () => {
  const first = await pie(base({ amounts: [] }));
  expect(first.lines).toContain("Subscriptions: SGD 20.00 (100%)");
  expect(first.lines).toContain("Visa: Not recorded");
  expect(first.pie.slices.map((s) => s.name)).toEqual(["Subscriptions"]);
  const second = await pie(base({ payments: [] }));
  expect(second.lines).toContain("Subscriptions: SGD 20.00 (17%)");
  expect(second.lines).toContain("Visa: SGD 100.00 (83%)");
});

test("E2E-07: two subscriptions on one card", async () => {
  const spotify = { id: "s2", name: "Spotify", price: 15, currency: "SGD", period: "monthly", month: null };
  const { lines } = await pie(
    base({ subscriptions: [netflix, spotify], payments: [pay("s1", "c1"), pay("s2", "c1")] }),
  );
  expect(lines).toContain("Subscriptions: SGD 35.00 (35%)");
  expect(lines).toContain("Visa: SGD 65.00 (65%)");
});

test("E2E-08: a yearly subscription is taken off in its renewal month only", async () => {
  const domain = { id: "s1", name: "Domain", price: 120, currency: "SGD", period: "yearly", month: 3 };
  const b = await bars({
    subscriptions: [domain],
    income: NOT_SET,
    cards: [visa],
    amounts: [amt("c1", "2026-03", 300), amt("c1", "2026-04", 300)],
    year: 2026,
    payments: [pay("s1", "c1")],
  });
  expect(await monthLine(b.months[2])).toBe("March: Subscriptions SGD 10.00, Visa SGD 180.00");
  expect(await monthLine(b.months[3])).toBe("April: Subscriptions SGD 10.00, Visa SGD 300.00");
  expect(await monthLine(b.months[0])).toBe("January: Subscriptions SGD 10.00");
});

test("E2E-09: unreadable payments take nothing off and add a note", async () => {
  const f = await load("spendingFigures");
  const text = f.noteText as unknown as (n: unknown) => string;
  const failed = { kind: "payments-unreadable" };
  const p1 = await pie(base({ payments: null, paymentsFailed: true }));
  expect(p1.lines).toContain("Visa: SGD 100.00 (83%)");
  expect(p1.pie.notes).toContainEqual(failed);
  expect(text(failed)).toBe("The payments could not be loaded, so nothing is taken off a card or Cash.");
  const b1 = await bars({
    subscriptions: [netflix], income: NOT_SET, cards: [visa], amounts: [amt("c1", "2026-06", 100)],
    year: 2026, payments: null, paymentsFailed: true,
  });
  expect(b1.notes).toContainEqual(failed);
  const p2 = await pie(base({ payments: null }));
  const p3 = await pie(base({ payments: undefined }));
  for (const p of [p2, p3]) {
    expect(p.lines).toContain("Visa: SGD 100.00 (83%)");
    expect(p.pie.notes).not.toContainEqual(failed);
  }
});

test("E2E-10: a subscription of another currency takes nothing off Cash", async () => {
  const hosting = { id: "s1", name: "Hosting", price: 20, currency: "USD", period: "monthly", month: null };
  const { pie: p, lines } = await pie(
    base({ subscriptions: [hosting], cards: [], amounts: [amt("cash", "2026-06", 50)], payments: [pay("s1", "cash")] }),
  );
  expect(lines).toContain("Cash: SGD 50.00 (100%)");
  expect(p.notes).toContainEqual({ kind: "not-included", name: "Hosting", currency: "SGD" });
});

test("E2E-11: Left over and over-income follow the reduced spend", async () => {
  const a = await pie(base({ income: { state: "set", cents: 20000, currency: "SGD" } }));
  expect(a.lines).toContain("Left over: SGD 100.00 (50%)");
  expect(a.pie.totalCents).toBe(20000);
  const b = await pie(base({ income: { state: "set", cents: 5000, currency: "SGD" } }));
  expect(b.pie.notes).toContainEqual({ kind: "over-income", currency: "SGD", cents: 5000 });
});
