import type { ApproveStore } from "./assistantApproveCore";
import type { SectionApprove } from "./assistantSectionApprove";
import { checkTagName } from "./taskTags";
import type { SubscriptionTagsStore } from "./subscriptionTagsClient";

// How the assistant saves a tag and a subscription's tag: the tags route's own client store, read as the approve core reads
// a store. Relative imports only; the client is loaded by import() on first use, as it is only loadable in the browser build.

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

// The route answering "the tag is not there" is a gone record to the approve core.
async function orGone<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof Error && error.name === "SubscriptionTagGone") throw Object.assign(new Error("The tag is gone."), { code: "gone" });
    throw error;
  }
}

export function tagApprove(store?: TagStoreLike): SectionApprove<TagContent> {
  const used = async (): Promise<TagStoreLike> => store ?? defaultStore();
  const approveStore: ApproveStore<TagContent> = {
    load: async () => (await (await used()).list()).tags.map((tag) => ({ id: tag.id, content: { name: tag.name } })),
    add: async (content) => (await (await used()).add(content.name.trim())).id,
    change: async (id, content) => {
      await orGone(async () => (await used()).rename(id, content.name.trim()));
    },
    remove: async (id) => orGone(async () => (await used()).remove(id)),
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
