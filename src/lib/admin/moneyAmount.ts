// The one money-amount rule, shared by the income, the spending form and the server. Client-safe.

export const MONEY_LIMIT = 1000000000;

export type MoneyProblem =
  | "amount-required"
  | "amount-not-number"
  | "amount-negative"
  | "amount-too-large"
  | "amount-decimals";

export type MoneyCheck = { ok: true; amount: number; cents: number } | { ok: false; problem: MoneyProblem };

export function checkMoneyAmount(amount: unknown): MoneyCheck {
  if (amount === null || amount === undefined) return { ok: false, problem: "amount-required" };
  if (typeof amount !== "number" || !Number.isFinite(amount)) return { ok: false, problem: "amount-not-number" };
  if (amount < 0) return { ok: false, problem: "amount-negative" };
  if (amount > MONEY_LIMIT) return { ok: false, problem: "amount-too-large" };
  const scaled = amount * 100;
  if (Math.abs(scaled - Math.round(scaled)) > Math.max(1e-7, scaled * 1e-14)) return { ok: false, problem: "amount-decimals" };
  return { ok: true, amount, cents: Math.round(scaled) };
}

const MONEY_TEXT = /^-?\d+(\.\d+)?$/;

// Typed text to a number: null when empty, "bad" when it is not a plain number.
export function parseMoneyText(text: string): number | null | "bad" {
  const cleaned = text.trim().replace(/,/g, "");
  if (cleaned === "") return null;
  return MONEY_TEXT.test(cleaned) ? Number(cleaned) : "bad";
}
