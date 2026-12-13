// The owner's monthly income: the one rule, shared by the form and the server. Client-safe.
import { SUBSCRIPTION_CURRENCIES, type SubscriptionCurrency } from "./subscriptions";

export const INCOME_LIMIT = 1000000000;

export type Income = { amount: number; currency: SubscriptionCurrency };
export type IncomeField = "amount" | "currency";
export type IncomeProblem =
  | "amount-required"
  | "amount-not-number"
  | "amount-negative"
  | "amount-too-large"
  | "amount-decimals"
  | "currency-invalid";

export type IncomeCheck = { ok: true; income: Income } | { ok: false; problem: IncomeProblem };

export function incomeCents(income: Income): number {
  return Math.round(income.amount * 100);
}

export function checkIncome(input: { amount: unknown; currency: unknown }): IncomeCheck {
  const { amount, currency } = input;
  if (amount === null || amount === undefined) return { ok: false, problem: "amount-required" };
  if (typeof amount !== "number" || !Number.isFinite(amount)) return { ok: false, problem: "amount-not-number" };
  if (amount < 0) return { ok: false, problem: "amount-negative" };
  if (amount > INCOME_LIMIT) return { ok: false, problem: "amount-too-large" };
  const scaled = amount * 100;
  if (Math.abs(scaled - Math.round(scaled)) > Math.max(1e-7, scaled * 1e-14)) return { ok: false, problem: "amount-decimals" };
  const known = SUBSCRIPTION_CURRENCIES.find((c) => c === currency);
  if (known === undefined) return { ok: false, problem: "currency-invalid" };
  return { ok: true, income: { amount, currency: known } };
}

const PROBLEM_MESSAGES: Record<IncomeProblem, string> = {
  "amount-required": "Enter the monthly income, for example 4200.",
  "amount-not-number": "The income must be a number, for example 4200.",
  "amount-negative": "The income cannot be negative.",
  "amount-too-large": "The income can be at most 1,000,000,000.",
  "amount-decimals": "The income can have at most two decimals.",
  "currency-invalid": "Choose a currency from the list.",
};

export function incomeProblemMessage(problem: IncomeProblem): string {
  return PROBLEM_MESSAGES[problem];
}

export const INCOME_MESSAGES = {
  notSet: "Monthly income is not set",
  saved: "Income saved",
  saveFailed: "The income could not be saved.",
  loadFailed: "The income could not be loaded.",
  loading: "Loading income…",
} as const;
