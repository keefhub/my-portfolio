import { findTarget, type Found } from "./assistantReader";
import { missingQuestion } from "./assistantQuestion";
import { joinWith } from "./assistantText";
import { CASH_SOURCE, type SpendingCard } from "./spending";
import type { SubscriptionCurrency } from "./subscriptions";

// Finds the spending card or Cash an owner's words name, and builds the question when none is named. Relative imports only.

export type Source = { source: string; label: string; currency: SubscriptionCurrency | null };

const CASH: Source = { source: CASH_SOURCE, label: "Cash", currency: null };

function sources(cards: readonly SpendingCard[]): Source[] {
  return [...cards.map((card) => ({ source: card.id, label: card.name, currency: card.currency })), CASH];
}

// A card or Cash by its name, ignoring capitals: an exact name first, else a name that contains the words.
export function matchSource(typed: string, cards: readonly SpendingCard[]): Found<Source> {
  return findTarget(sources(cards), typed, { label: (item) => item.label, names: (item) => [item.label], blankFindsNothing: true });
}

export function sourceQuestion(noun: string, label: string | null, cards: readonly SpendingCard[]): string {
  const names = sources(cards).map((item) => item.label);
  return missingQuestion(noun, label, [`card (${joinWith(names, "or")})`]);
}
