import { approveAdd, approveEdit, confirmDelete } from "./assistantApproveCore";
import type { AddResult, ApproveStore, DeleteResult, EditResult } from "./assistantApproveCore";
import { sameSubscription } from "./assistantSubscriptions";
import type { SubscriptionDeletion, SubscriptionDraft, SubscriptionEditProposal } from "./assistantSubscriptions";
import { checkDraft } from "./subscriptions";
import type { Subscription, SubscriptionValues } from "./subscriptions";
import type { SubscriptionsStore } from "./subscriptionsClient";

export type SubscriptionStoreLike = Pick<SubscriptionsStore, "list" | "add" | "change" | "remove">;

// Built on first use: subscriptionsClient has runtime "@/" imports that a plain Node load cannot resolve.
async function defaultStore(): Promise<SubscriptionStoreLike> {
  return (await import("./subscriptionsClient")).createHttpSubscriptionsStore();
}

function adapt(store: SubscriptionStoreLike | undefined): ApproveStore<Subscription, SubscriptionValues> {
  const used = async (): Promise<SubscriptionStoreLike> => store ?? defaultStore();
  return {
    load: async () => (await (await used()).list()).map((item) => ({ id: item.id, content: item })),
    add: async (values) => (await (await used()).add(values)).id,
    change: async (id, values) => {
      await (await used()).change(id, values);
    },
    remove: async (id) => (await used()).remove(id),
  };
}

// The values are checked again before anything is read or sent.
function recheck(draft: SubscriptionDraft): SubscriptionValues | null {
  const checked = checkDraft(draft);
  return checked.ok ? checked.values : null;
}

export async function approveSubscriptionAdd(content: SubscriptionDraft, store?: SubscriptionStoreLike): Promise<AddResult> {
  const values = recheck(content);
  if (values === null) return { ok: false, kind: "not-saved" };
  return approveAdd(adapt(store), values);
}

export async function approveSubscriptionEdit(edit: SubscriptionEditProposal, store?: SubscriptionStoreLike): Promise<EditResult> {
  const values = recheck(edit.after);
  if (values === null) return { ok: false, kind: "not-saved" };
  return approveEdit(adapt(store), edit.entryId, edit.before, values, sameSubscription);
}

export function confirmSubscriptionDelete(deletion: SubscriptionDeletion, store?: SubscriptionStoreLike): Promise<DeleteResult> {
  return confirmDelete(adapt(store), deletion.entryId, deletion.before, sameSubscription);
}
