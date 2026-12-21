import { expect, test } from "@playwright/test";

// Loaded by a computed path so the file type-checks before the module exports exist.
type Loose = { [key: string]: Loose } & ((...args: unknown[]) => Loose);
const load = (name: string): Promise<Loose> => import(`../src/lib/admin/${name}`);

type Income = { state: "set"; cents: number; currency: string } | { state: "not-set" } | { state: "failed" };
type Amt = { source: string; month: string; amount: number };
type Detail = {
  name: string;
  segments: unknown[];
  totalCents: number;
  incomeCents: number | null;
  leftOverCents: number | null;
  recorded: boolean;
};

async function bars(input: {
  subscriptions?: { name: string; price: number; currency: string; period: string }[];
  income?: Income;
  cards?: { id: string; name: string; currency: string }[] | null;
  amounts: Amt[] | null;
  year?: number;
}) {
  const figures = await load("spendingFigures");
  return figures.buildYearBars({
    subscriptions: [],
    income: { state: "not-set" },
    cards: [],
    year: 2026,
    ...input,
  }) as unknown as { year: number; months: { recorded: boolean }[] };
}

const cash = (month: string, amount: number): Amt => ({ source: "cash", month, amount });

test("E2E-01: the yearly chart opens on the right month", async () => {
  const figures = await load("spendingFigures");
  const open = (b: unknown, current: string) => figures.openingMonthIndex(b as never, current as never) as unknown as number;

  const all = await bars({ amounts: [cash("2026-03", 10), cash("2026-06", 10), cash("2026-12", 10)] });
  expect(open(all, "2026-12")).toBe(11);

  const two = await bars({ amounts: [cash("2026-03", 10), cash("2026-06", 10)] });
  expect(open(two, "2026-12")).toBe(5);

  expect(open(all, "2026-06")).toBe(5);

  const none = await bars({ amounts: [] });
  expect(open(none, "2026-12")).toBe(11);
  expect(open(none, "2027-03")).toBe(0);

  const unreadable = await bars({ cards: null, amounts: null });
  expect(unreadable.months.length).toBe(0);
  expect(open(unreadable, "2026-04")).toBe(3);
});

test("E2E-02: arrow keys move the chosen month and stop at the ends", async () => {
  const figures = await load("spendingFigures");
  const after = (i: number, key: string) => figures.monthIndexAfterKey(i as never, key as never) as unknown as number | null;
  expect(after(5, "ArrowRight")).toBe(6);
  expect(after(5, "ArrowDown")).toBe(6);
  expect(after(5, "ArrowLeft")).toBe(4);
  expect(after(5, "ArrowUp")).toBe(4);
  expect(after(0, "ArrowLeft")).toBe(0);
  expect(after(0, "ArrowUp")).toBe(0);
  expect(after(11, "ArrowRight")).toBe(11);
  expect(after(11, "ArrowDown")).toBe(11);
  expect(after(5, "Enter")).toBeNull();
});

test("E2E-03: a month with nothing recorded is told apart, and the detail figures", async () => {
  const figures = await load("spendingFigures");
  const income: Income = { state: "set", cents: 300000, currency: "SGD" };
  const subscriptions = [{ name: "Netflix", price: 15, currency: "SGD", period: "monthly" }];
  const detail = (b: unknown, i: number) => figures.yearMonthDetail(b as never, i as never) as unknown as Detail;

  const b = await bars({ subscriptions, income, amounts: [cash("2026-06", 20)] });
  expect(b.months[5].recorded).toBe(true);
  expect(b.months[3].recorded).toBe(false);
  const june = detail(b, 5);
  expect(june.totalCents).toBe(3500);
  expect(june.incomeCents).toBe(300000);
  expect(june.leftOverCents).toBe(296500);
  expect(june.recorded).toBe(true);
  expect(june.segments.length).toBe(2);
  expect(detail(b, 3).recorded).toBe(false);

  const over = await bars({ subscriptions, income, amounts: [cash("2026-06", 3515)] });
  const overJune = detail(over, 5);
  expect(overJune.totalCents).toBe(353000);
  expect(overJune.leftOverCents).toBe(-53000);
  expect(figures.detailLeftOverText("SGD" as never, -53000 as never) as unknown).toBe("Over income by SGD 530.00");
});
