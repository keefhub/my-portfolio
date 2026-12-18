import { checkMoneyAmount } from "./moneyAmount";
import { isSpendingMonth, spendingMonthReason } from "./spending";
import { checkTagName } from "./taskTags";

// The rules of the owner's repayments (money friends paid back toward a card or Cash), run by the form and the server.
// The word "offset" is the code's name for a repayment.

export type SpendingOffset = { id: string; note: string; amount: number; source: string; month: string };
export type OffsetInput = { note: string; amount: number; source: string; month: string };
export type { AmountOutcome as OffsetOutcome } from "./spending";

export const OFFSET_NOTE_LIMIT = 100;

export const OFFSET_PROBLEMS = [
  "note-required",
  "note-too-long",
  "note-bad-character",
  "amount-required",
  "amount-not-number",
  "amount-negative",
  "amount-too-large",
  "amount-decimals",
  "amount-zero",
  "month-invalid",
] as const;
export type OffsetProblem = (typeof OFFSET_PROBLEMS)[number];

export function checkOffset(input: { note: unknown; amount: unknown; source: unknown; month: unknown }):
  | { ok: true; offset: { note: string; amount: number; cents: number; source: string; month: string } }
  | { ok: false; problem: OffsetProblem } {
  const note = checkTagName(typeof input.note === "string" ? input.note : "", [], undefined, OFFSET_NOTE_LIMIT);
  if (!note.ok) {
    const problem = note.problem === "name-too-long" ? "note-too-long" : note.problem === "name-bad-character" ? "note-bad-character" : "note-required";
    return { ok: false, problem };
  }
  const money = checkMoneyAmount(input.amount);
  if (!money.ok) return { ok: false, problem: money.problem };
  if (money.cents <= 0) return { ok: false, problem: "amount-zero" };
  if (typeof input.month !== "string" || !isSpendingMonth(input.month)) return { ok: false, problem: "month-invalid" };
  return {
    ok: true,
    offset: {
      note: note.name,
      amount: money.amount,
      cents: money.cents,
      source: typeof input.source === "string" ? input.source : "",
      month: input.month,
    },
  };
}

export function offsetProblemMessage(problem: OffsetProblem): string {
  switch (problem) {
    case "note-required":
    case "note-too-long":
      return `The note is required. Use 1 to ${OFFSET_NOTE_LIMIT} characters.`;
    case "note-bad-character":
      return "Remove the character that cannot be saved.";
    case "month-invalid":
      return spendingMonthReason("") ?? "";
    default:
      return "The amount is not valid. Use a number above 0 up to 1,000,000,000 with at most two decimals.";
  }
}

export function offsetsOfMonth(offsets: readonly SpendingOffset[], month: string): SpendingOffset[] {
  return offsets.filter((offset) => offset.month === month);
}

// Whole cents one source paid back in one month; each amount is rounded once.
export function offsetCents(offsets: readonly SpendingOffset[], source: string, month: string): number {
  let total = 0;
  for (const offset of offsets) {
    if (offset.source === source && offset.month === month) total += Math.round(offset.amount * 100);
  }
  return total;
}

export function offsetDeleteQuestion(note: string): string {
  return `Delete the repayment "${note}"? This cannot be undone.`;
}

export const OFFSET_MESSAGES = {
  loading: "Loading repayments…",
  loadFailed: "The repayments could not be loaded.",
  saveFailed: "The repayment could not be saved.",
  deleteFailed: "The repayment could not be deleted. Try again.",
  goneMessage: "The repayment was already removed.",
  empty: "No repayments recorded for this month.",
  saved: "Repayment saved",
  deleted: "Repayment deleted",
  add: "Add repayment",
  retry: "Try again",
} as const;
