import { CASH_SOURCE, type SpendingCard } from "./spending";
import type { SpendingOffset } from "./spendingOffsets";
import type { SubscriptionPayment } from "./subscriptionPayment";
import type { Income } from "./subscriptionIncome";
import type { Subscription } from "./subscriptions";
import { tagOfSubscription, type SubscriptionTag, type SubscriptionTagLink } from "./subscriptionTags";

// The subscriptions, the tags and the links between them, as the assistant reads them for one request. Client-safe: it
// reads nothing and writes nothing.

export type MoneyData = { subscriptions: Subscription[]; tags: SubscriptionTag[]; tagLinks: SubscriptionTagLink[];
  cards: SpendingCard[];
  payments: SubscriptionPayment[];
  offsets: SpendingOffset[];
  income: Income | null;
};

// The tag a subscription holds, or null.
export function tagOf(subscriptionId: string, data: Pick<MoneyData, "tags" | "tagLinks">): SubscriptionTag | null {
  return tagOfSubscription(subscriptionId, data.tags, data.tagLinks);
}

// The subscriptions that hold a tag, in the list's own order.
export function subscriptionsOfTag(tagId: string, data: MoneyData): Subscription[] {
  const held = new Set(data.tagLinks.filter((link) => link.tagId === tagId).map((link) => link.subscriptionId));
  return data.subscriptions.filter((subscription) => held.has(subscription.id));
}

// What goes with a card when it is deleted: the subscriptions it pays (in the list's own order) and the repayments on it.
export function cardDependents(cardId: string, data: MoneyData): { subscriptions: Subscription[]; repayments: number } {
  // Cash is not a stored card, so nothing goes with it.
  if (cardId === CASH_SOURCE) return { subscriptions: [], repayments: 0 };
  const paid = new Set(data.payments.filter((payment) => payment.payer === cardId).map((payment) => payment.subscriptionId));
  return {
    subscriptions: data.subscriptions.filter((subscription) => paid.has(subscription.id)),
    repayments: data.offsets.filter((offset) => offset.source === cardId).length,
  };
}
