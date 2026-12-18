import { goneOn, type ApproveStore } from "./assistantApproveCore";
import type { SectionApprove } from "./assistantSectionApprove";
import { checkTagName } from "./taskTags";
import type { SubscriptionTagsStore } from "./subscriptionTagsClient";

// The browser save paths of the subscription tags and of a subscription's tag, read as the approve core reads a store.
// Relative imports only; the client is loaded by import() on first use, as it is only loadable in the browser build.

// The tags route the store talks to.
export const TAGS_ENDPOINT = "/api/admin/subscriptions/tags/";

export type TagContent = { name: string };

export type TagStoreLike = Pick<SubscriptionTagsStore, "list" | "add" | "rename" | "remove">;
export type TagSetterLike = Pick<SubscriptionTagsStore, "list" | "setForSubscription">;
export type TagSetter = {
  set(subscriptionId: string, tagId: string | null): Promise<void>;
  list(): Promise<Awaited<ReturnType<SubscriptionTagsStore["list"]>>>;
};

async function defaultStore(): Promise<SubscriptionTagsStore> {
  return (await import("./subscriptionTagsClient")).createHttpSubscriptionTagsStore();
}

export function tagApprove(store?: TagStoreLike): SectionApprove<TagContent> {
  const used = async (): Promise<TagStoreLike> => store ?? defaultStore();
  const approveStore: ApproveStore<TagContent> = {
    load: async () => (await (await used()).list()).tags.map((tag) => ({ id: tag.id, content: { name: tag.name } })),
    add: async (content) => (await (await used()).add(content.name.trim())).id,
    change: async (id, content) => {
      await goneOn(["SubscriptionTagGone"], async () => (await used()).rename(id, content.name.trim()));
    },
    remove: async (id) => goneOn(["SubscriptionTagGone"], async () => (await used()).remove(id)),
  };
  return {
    store: approveStore,
    // The stored name is compared exactly: a rename of the capitals only is a change.
    same: (stored, before) => stored.name === before.name,
    // The name is checked again before anything is sent; uniqueness is the route's.
    saveable: (content) => checkTagName(content.name, []).ok,
  };
}

export function subscriptionTagSetter(store?: TagSetterLike): TagSetter {
  const used = async (): Promise<TagSetterLike> => store ?? defaultStore();
  return {
    set: async (subscriptionId, tagId) => {
      await (await used()).setForSubscription(subscriptionId, tagId);
    },
    list: async () => (await used()).list(),
  };
}
