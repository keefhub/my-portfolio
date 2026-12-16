import { CASH_SOURCE, type SpendingCard } from "./spending";
import { SUBSCRIPTION_CURRENCIES, type SubscriptionCurrency } from "./subscriptions";
import { tagKey } from "./taskTags";

// The rules about a subscription's payer: Not set (null), Cash or one card of the subscription's currency.

export type SubscriptionPayment = { subscriptionId: string; payer: string };
export type PayerCard = Pick<SpendingCard, "id" | "name" | "currency">;
export type PayerProblem = "invalid" | "card-not-found" | "payer-currency";
export type PayerChoice = { value: string; label: string };

export const PAYMENT_TEXTS = {
  notSet: "Not set",
  cash: "Cash",
  field: "Payment",
  linePrefix: "Payment: ",
  loadFailed: "The payments could not be loaded.",
  loading: "Loading payments…",
  saveFailed: "The subscription was saved, but its payment could not be saved. The earlier payment is kept.",
} as const;

export function payerChoices(currency: string, cards: readonly PayerCard[]): PayerChoice[] {
  return [
    { value: "", label: PAYMENT_TEXTS.notSet },
    { value: CASH_SOURCE, label: PAYMENT_TEXTS.cash },
    ...cards.filter((card) => card.currency === currency).map((card) => ({ value: card.id, label: card.name })),
  ];
}

export function checkPayer(
  payer: unknown,
  currency: string,
  cards: readonly PayerCard[],
): { ok: true; payer: string | null } | { ok: false; problem: PayerProblem } {
  if (payer === null) return { ok: true, payer: null };
  if (typeof payer !== "string" || payer === "") return { ok: false, problem: "invalid" };
  if (payer === CASH_SOURCE) return { ok: true, payer };
  const card = cards.find((one) => one.id === payer);
  if (!card) return { ok: false, problem: "card-not-found" };
  if (!(SUBSCRIPTION_CURRENCIES as readonly string[]).includes(currency) || card.currency !== currency) {
    return { ok: false, problem: "payer-currency" };
  }
  return { ok: true, payer };
}

export type DraftPaymentInput = { payer: string; label: string; cardCurrency: SubscriptionCurrency | null };

// The problem of a draft's payment against the draft's currency, or null: Cash is always fine, a card must share the currency once it is known.
export function draftPaymentProblem(payment: DraftPaymentInput, currency: string | null): PayerProblem | null {
  if (payment.cardCurrency === null || currency === null) return null;
  if (!(SUBSCRIPTION_CURRENCIES as readonly string[]).includes(currency)) return null;
  const checked = checkPayer(payment.payer, currency, [
    { id: payment.payer, name: payment.label, currency: payment.cardCurrency },
  ]);
  return checked.ok ? null : checked.problem;
}

export function paymentOf(subscriptionId: string, payments: readonly SubscriptionPayment[]): string | null {
  return payments.find((payment) => payment.subscriptionId === subscriptionId)?.payer ?? null;
}

export function paymentLabel(payer: string | null, cards: readonly PayerCard[]): string {
  if (payer === null) return PAYMENT_TEXTS.notSet;
  if (payer === CASH_SOURCE) return PAYMENT_TEXTS.cash;
  return cards.find((card) => card.id === payer)?.name ?? PAYMENT_TEXTS.notSet;
}

export function paymentLineText(payer: string | null, cards: readonly PayerCard[]): string {
  return PAYMENT_TEXTS.linePrefix + paymentLabel(payer, cards);
}

export function payerAfterCurrency(payer: string | null, cards: readonly PayerCard[], currency: string): string | null {
  if (payer === null || payer === CASH_SOURCE) return payer;
  return cards.some((card) => card.id === payer && card.currency === currency) ? payer : null;
}

export type PayerMatch = { kind: "payer"; payer: string | null } | { kind: "ask"; cards: readonly PayerCard[] };

// Reads the owner's typed payment against the cards: a card's name, Cash, or Not set.
export function matchPayer(typed: string, cards: readonly PayerCard[]): PayerMatch {
  const key = tagKey(typed);
  if (key === "") return { kind: "ask", cards };
  if (key === CASH_SOURCE) return { kind: "payer", payer: CASH_SOURCE };
  const named = cards.filter((card) => tagKey(card.name) === key);
  if (named.length === 1) return { kind: "payer", payer: named[0].id };
  if (named.length === 0 && (key === "not set" || key === "none")) return { kind: "payer", payer: null };
  return { kind: "ask", cards };
}

export function payerCurrencyMessage(label: string, currency: string): string {
  return `${label} is not in ${currency}. Use Cash or a card in ${currency}.`;
}
