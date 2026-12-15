import { checkMoneyAmount, type MoneyProblem } from "./moneyAmount";
import { isMonthText } from "./months";
import { singaporeDay } from "./singaporeDay";
import { SUBSCRIPTION_CURRENCIES, type SubscriptionCurrency } from "./subscriptions";
import { checkTagName, tagKey, type TagNameProblem } from "./taskTags";

// The rules of the owner's spending cards, run by the form and by the server. Cash is a constant, never a stored card.

export type SpendingCard = { id: string; name: string; currency: SubscriptionCurrency };

export const CASH_SOURCE = "cash";
export const CARD_NAME_LIMIT = 60;

export type CardProblem = TagNameProblem | "name-reserved" | "currency-invalid";
export const CARD_PROBLEMS: readonly CardProblem[] = [
  "name-required",
  "name-too-long",
  "name-bad-character",
  "duplicate",
  "name-reserved",
  "currency-invalid",
];

export type CardOutcome = { ok: true } | { ok: false; message: string; gone: boolean };

type Named = readonly { id: string; name: string }[];

function checkName(
  name: string,
  cards: Named,
  selfId: string | undefined,
): { ok: true; name: string } | { ok: false; problem: CardProblem } {
  const checked = checkTagName(name, cards, selfId, CARD_NAME_LIMIT);
  if (!checked.ok) return checked;
  if (tagKey(checked.name) === CASH_SOURCE) return { ok: false, problem: "name-reserved" };
  return checked;
}

export function checkCard(
  input: { name: string; currency: string },
  cards: Named,
): { ok: true; name: string; currency: SubscriptionCurrency } | { ok: false; problem: CardProblem } {
  const checked = checkName(input.name, cards, undefined);
  if (!checked.ok) return checked;
  const currency = SUBSCRIPTION_CURRENCIES.find((code) => code === input.currency);
  if (currency === undefined) return { ok: false, problem: "currency-invalid" };
  return { ok: true, name: checked.name, currency };
}

export function checkCardRename(
  name: string,
  cards: Named,
  selfId: string,
): { ok: true; name: string } | { ok: false; problem: CardProblem } {
  return checkName(name, cards, selfId);
}

export function cardProblemMessage(problem: CardProblem): string {
  switch (problem) {
    case "name-required":
      return "Give the card a name.";
    case "name-too-long":
      return `A card name can be at most ${CARD_NAME_LIMIT} characters.`;
    case "name-bad-character":
      return "Remove the character that cannot be saved.";
    case "duplicate":
      return "A card with that name already exists.";
    case "name-reserved":
      return "Cash is always listed; use another name.";
    case "currency-invalid":
      return "Choose one of the supported currencies.";
  }
}

export function cardDeleteQuestion(name: string): string {
  return `Delete the card "${name}"? Its monthly amounts will be removed. This cannot be undone.`;
}

export function cardGoneMessage(name: string): string {
  return `The card "${name}" was already removed.`;
}

export const CARD_MESSAGES: {
  loading: string;
  loadFailed: string;
  saveFailed: string;
  deleteFailed: string;
  noCards: string;
  added: string;
  saved: string;
  deleted: string;
} = {
  loading: "Loading cards…",
  loadFailed: "The cards could not be loaded.",
  saveFailed: "The card could not be saved.",
  deleteFailed: "The card could not be deleted. Try again.",
  noCards: "No cards yet",
  added: "Card added",
  saved: "Card saved",
  deleted: "Card deleted",
};

// Monthly amounts: one total per source (Cash or a card) and month.

export type SpendingAmount = { source: string; month: string; amount: number };

export const SPENDING_YEARS = { first: 2000, last: 2100 } as const;

export type SpendingEntryProblem = MoneyProblem | "month-invalid";
export const SPENDING_ENTRY_PROBLEMS: readonly SpendingEntryProblem[] = [
  "amount-required",
  "amount-not-number",
  "amount-negative",
  "amount-too-large",
  "amount-decimals",
  "month-invalid",
];

export type AmountOutcome = { ok: true } | { ok: false; message: string; gone: boolean };

export function isSpendingMonth(text: string): boolean {
  if (!isMonthText(text)) return false;
  const year = Number(text.slice(0, 4));
  return year >= SPENDING_YEARS.first && year <= SPENDING_YEARS.last;
}

const MONTH_RANGE_TEXT = "Choose a month from January 2000 to December 2100.";

export function spendingMonthReason(month: string): string | null {
  return isSpendingMonth(month) ? null : MONTH_RANGE_TEXT;
}

export function currentSpendingMonth(today: string | null): string {
  const day = today !== null && /^\d{4}-\d{2}-\d{2}$/.test(today) ? today : singaporeDay(new Date());
  const month = day.slice(0, 7);
  if (month < "2000-01") return "2000-01";
  if (month > "2100-12") return "2100-12";
  return month;
}

export function cashCurrency(income: { currency: SubscriptionCurrency } | null | undefined): SubscriptionCurrency {
  return income?.currency ?? "SGD";
}

export function checkSpendingEntry(input: { source: unknown; month: unknown; amount: unknown }):
  | { ok: true; entry: { source: string; month: string; amount: number; cents: number } }
  | { ok: false; problem: SpendingEntryProblem } {
  const { source, month, amount } = input;
  if (typeof month !== "string" || !isSpendingMonth(month)) return { ok: false, problem: "month-invalid" };
  const money = checkMoneyAmount(amount);
  if (!money.ok) return { ok: false, problem: money.problem };
  return {
    ok: true,
    entry: { source: typeof source === "string" ? source : "", month, amount: money.amount, cents: money.cents },
  };
}

export function spendingProblemMessage(problem: SpendingEntryProblem): string {
  if (problem === "month-invalid") return MONTH_RANGE_TEXT;
  return "The amount is not valid. Use a number from 0 to 1,000,000,000 with at most two decimals.";
}

export const SPENDING_MESSAGES = {
  loading: "Loading amounts…",
  loadFailed: "The amounts could not be loaded.",
  saveFailed: "The amount could not be saved.",
  saved: "Amount saved",
  notRecorded: "Not recorded",
} as const;
