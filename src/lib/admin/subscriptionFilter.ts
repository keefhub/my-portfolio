import type { Subscription } from "@/lib/admin/subscriptions";
import {
  tagOfSubscription,
  type SubscriptionTag,
  type SubscriptionTagLink,
} from "@/lib/admin/subscriptionTags";

export type SubscriptionFilterChoice =
  | { kind: "all" }
  | { kind: "untagged" }
  | { kind: "tag"; tagId: string };

export const ALL_SUBSCRIPTIONS: SubscriptionFilterChoice = { kind: "all" };

export const SUBSCRIPTION_FILTER_TEXTS = {
  groupLabel: "Tag filter",
  untagged: "Untagged",
  clear: "Clear filter",
  noTagMatch: "No subscriptions have this tag",
  noneUntagged: "No subscriptions are untagged",
} as const;

export function effectiveChoice(
  choice: SubscriptionFilterChoice,
  tags: readonly SubscriptionTag[],
  tagsReady: boolean,
): SubscriptionFilterChoice {
  if (!tagsReady || tags.length === 0) return ALL_SUBSCRIPTIONS;
  if (choice.kind === "tag" && !tags.some((t) => t.id === choice.tagId)) {
    return ALL_SUBSCRIPTIONS;
  }
  return choice;
}

export function filterActive(choice: SubscriptionFilterChoice): boolean {
  return choice.kind !== "all";
}

export function filterSubscriptions(
  list: readonly Subscription[],
  choice: SubscriptionFilterChoice,
  tags: readonly SubscriptionTag[],
  links: readonly SubscriptionTagLink[],
): Subscription[] {
  if (choice.kind === "all") return [...list];
  return list.filter((item) => {
    const tag = tagOfSubscription(item.id, tags, links);
    return choice.kind === "untagged" ? tag === null : tag?.id === choice.tagId;
  });
}

export function filterCountText(shown: number, total: number): string {
  return `${shown} of ${total} subscription${total === 1 ? "" : "s"}`;
}
