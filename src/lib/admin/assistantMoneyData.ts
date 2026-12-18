import type { Subscription } from "./subscriptions";
import { tagOfSubscription, type SubscriptionTag, type SubscriptionTagLink } from "./subscriptionTags";

// The subscriptions, the tags and the links between them, as the assistant reads them for one request. Client-safe: it
// reads nothing and writes nothing.

export type MoneyData = { subscriptions: Subscription[]; tags: SubscriptionTag[]; tagLinks: SubscriptionTagLink[] };

// The tag a subscription holds, or null.
export function tagOf(subscriptionId: string, data: MoneyData): SubscriptionTag | null {
  return tagOfSubscription(subscriptionId, data.tags, data.tagLinks);
}

// The subscriptions that hold a tag, in the list's own order.
export function subscriptionsOfTag(tagId: string, data: MoneyData): Subscription[] {
  const held = new Set(data.tagLinks.filter((link) => link.tagId === tagId).map((link) => link.subscriptionId));
  return data.subscriptions.filter((subscription) => held.has(subscription.id));
}
