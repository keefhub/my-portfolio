import { expect, test } from "@playwright/test";

// Loaded by a computed path so the file type-checks before the modules exist.
type Loose = { [key: string]: Loose } & ((...args: unknown[]) => Loose);
const load = (name: string): Promise<Loose> => import(`../src/lib/admin/${name}`);

test("E2E-01: the money rule parses typed text and checks amounts", async () => {
  const money = await load("moneyAmount");
  expect(money.MONEY_LIMIT).toBe(1000000000);

  const texts = ["", "   ", "1,250.40", " 980 ", "-5", "abc", "12.345", "1,000,000,000.01", ".5", "5.", "1e3", "1,2,5"];
  expect(texts.map((t) => money.parseMoneyText(t))).toEqual([null, null, 1250.4, 980, -5, "bad", 12.345, 1000000000.01, "bad", "bad", "bad", 125]);

  const inputs: unknown[] = [null, undefined, "abc", NaN, -0.01, 0, 0.01, 1250.4, 1000000000, 1000000000.01, 12.345, 1.005, 19.99];
  const results = inputs.map((v) => money.checkMoneyAmount(v));
  const shape = results.map((r) => (r.ok ? r.cents : r.problem));
  expect(shape).toEqual([
    "amount-required",
    "amount-required",
    "amount-not-number",
    "amount-not-number",
    "amount-negative",
    0,
    1,
    125040,
    100000000000,
    "amount-too-large",
    "amount-decimals",
    "amount-decimals",
    1999,
  ]);
});

test("E2E-02: the income rule keeps its order and texts after delegating", async () => {
  const income = await load("subscriptionIncome");
  const inputs = [
    { amount: null, currency: "SGD" },
    { amount: "x", currency: "SGD" },
    { amount: -1, currency: "SGD" },
    { amount: 1000000000.01, currency: "SGD" },
    { amount: 12.345, currency: "SGD" },
    { amount: 5, currency: "CHF" },
    { amount: -1, currency: "CHF" },
    { amount: 4200, currency: "USD" },
  ];
  const results = inputs.map((i) => income.checkIncome(i as never));
  const shape = results.map((r) => (r.ok ? { amount: r.income.amount, currency: r.income.currency } : r.problem));
  expect(shape).toEqual([
    "amount-required",
    "amount-not-number",
    "amount-negative",
    "amount-too-large",
    "amount-decimals",
    "currency-invalid",
    "amount-negative",
    { amount: 4200, currency: "USD" },
  ]);
  expect(income.incomeProblemMessage("amount-too-large")).toBe("The income can be at most 1,000,000,000.");
  expect(income.INCOME_LIMIT).toBe(1000000000);
  // The delegation: the income module must use the shared money rule.
  const money = await load("moneyAmount");
  expect(money.MONEY_LIMIT).toBe(income.INCOME_LIMIT);
});

test("E2E-03: the spending entry rules", async () => {
  const spending = await load("spending");
  const months = ["2000-01", "2100-12", "1999-12", "2101-01", "2026-13", "2026-6", ""];
  expect(months.map((m) => spending.isSpendingMonth(m))).toEqual([true, true, false, false, false, false, false]);

  expect(spending.currentSpendingMonth("2026-06-15")).toBe("2026-06");
  expect(spending.currentSpendingMonth("1999-03-01")).toBe("2000-01");
  expect(spending.currentSpendingMonth("2150-01-01")).toBe("2100-12");
  const { singaporeDay } = await load("singaporeDay");
  const before = singaporeDay(new Date()).slice(0, 7);
  const got = spending.currentSpendingMonth(null);
  const after = singaporeDay(new Date()).slice(0, 7);
  expect([before, after]).toContain(got);

  expect(spending.cashCurrency(null)).toBe("SGD");
  expect(spending.cashCurrency(undefined)).toBe("SGD");
  expect(spending.cashCurrency({ currency: "USD" })).toBe("USD");

  const problem = (r: Loose) => (r.ok ? "ok" : r.problem);
  const a = spending.checkSpendingEntry({ source: "cash", month: "2026-06", amount: 12.345 });
  const b = spending.checkSpendingEntry({ source: "cash", month: "2026-13", amount: "x" });
  const c = spending.checkSpendingEntry({ source: "cash", month: "2026-06", amount: 5 });
  expect(problem(a)).toBe("amount-decimals");
  expect(problem(b)).toBe("month-invalid");
  expect(c.ok).toBe(true);
  if (c.ok) expect(c.entry.cents).toBe(500);

  expect(spending.spendingMonthReason("1999-12")).toBe("Choose a month from January 2000 to December 2100.");
  expect(spending.spendingMonthReason("2026-06")).toBeNull();
  expect(spending.spendingProblemMessage("amount-negative")).toBe(
    "The amount is not valid. Use a number from 0 to 1,000,000,000 with at most two decimals.",
  );
});
