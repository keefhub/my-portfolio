import type { Subscription } from "./subscriptions";
import type { SubscriptionTag, SubscriptionTagLink } from "./subscriptionTags";

// The subscriptions, the tags and the links between them, as the assistant reads them for one request. Client-safe: it
// reads nothing and writes nothing.

export type MoneyData = { subscriptions: Subscription[]; tags: SubscriptionTag[]; tagLinks: SubscriptionTagLink[] };

// The tag a subscription holds, or null.
export function tagOf(subscriptionId: string, data: MoneyData): SubscriptionTag | null {
  // The same lookup as tagOfSubscription of subscriptionTags.ts, which plain Node cannot load (it imports through the alias).
  const link = data.tagLinks.find((candidate) => candidate.subscriptionId === subscriptionId);
  return link === undefined ? null : (data.tags.find((tag) => tag.id === link.tagId) ?? null);
}

// The subscriptions that hold a tag, in the list's own order.
export function subscriptionsOfTag(tagId: string, data: MoneyData): Subscription[] {
  const held = new Set(data.tagLinks.filter((link) => link.tagId === tagId).map((link) => link.subscriptionId));
  return data.subscriptions.filter((subscription) => held.has(subscription.id));
}
