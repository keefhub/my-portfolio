import { sameSubscription } from "./assistantSubscriptions";
import type { SubscriptionDeletion, SubscriptionDraft, SubscriptionEditProposal } from "./assistantSubscriptions";
import { checkSubscription } from "./subscriptions";
import type { SubscriptionValues } from "./subscriptions";
import type { SubscriptionsStore } from "./subscriptionsClient";

export type SubscriptionStoreLike = Pick<SubscriptionsStore, "list" | "add" | "change" | "remove">;
export type SubscriptionAddResult = { ok: true; id: string } | { ok: false; kind: "not-saved" };
export type SubscriptionEditResult = { ok: true } | { ok: false; kind: "not-saved" | "changed" | "gone" };
export type SubscriptionDeleteResult = { ok: true } | { ok: false; kind: "not-deleted" | "changed" | "gone" };

// Built on first use: subscriptionsClient has runtime "@/" imports that a plain Node load cannot resolve.
async function defaultStore(): Promise<SubscriptionStoreLike> {
  return (await import("./subscriptionsClient")).createHttpSubscriptionsStore();
}

function recheck(draft: SubscriptionDraft): SubscriptionValues | null {
  const checked = checkSubscription({
    name: draft.name,
    price: draft.price,
    currency: draft.currency ?? "",
    period: draft.period ?? "",
    day: draft.day ?? Number.NaN,
    month: draft.month,
  });
  return checked.ok ? checked.values : null;
}

function isGone(error: unknown): boolean {
  return error instanceof Error && error.name === "SubscriptionGone";
}

export async function approveSubscriptionAdd(
  content: SubscriptionDraft,
  store?: SubscriptionStoreLike,
): Promise<SubscriptionAddResult> {
  try {
    const values = recheck(content);
    if (values === null) return { ok: false, kind: "not-saved" };
    const target = store ?? (await defaultStore());
    const saved = await target.add(values);
    return { ok: true, id: saved.id };
  } catch {
    return { ok: false, kind: "not-saved" };
  }
}

export async function approveSubscriptionEdit(
  edit: SubscriptionEditProposal,
  store?: SubscriptionStoreLike,
): Promise<SubscriptionEditResult> {
  try {
    const values = recheck(edit.after);
    if (values === null) return { ok: false, kind: "not-saved" };
    const target = store ?? (await defaultStore());
    const stored = (await target.list()).find((item) => item.id === edit.entryId);
    if (stored === undefined) return { ok: false, kind: "gone" };
    if (!sameSubscription(stored, edit.before)) return { ok: false, kind: "changed" };
    await target.change(edit.entryId, values);
    return { ok: true };
  } catch (error) {
    return { ok: false, kind: isGone(error) ? "gone" : "not-saved" };
  }
}

export async function confirmSubscriptionDelete(
  deletion: SubscriptionDeletion,
  store?: SubscriptionStoreLike,
): Promise<SubscriptionDeleteResult> {
  try {
    const target = store ?? (await defaultStore());
    const stored = (await target.list()).find((item) => item.id === deletion.entryId);
    if (stored === undefined) return { ok: false, kind: "gone" };
    if (!sameSubscription(stored, deletion.before)) return { ok: false, kind: "changed" };
    await target.remove(deletion.entryId);
    return { ok: true };
  } catch (error) {
    return { ok: false, kind: isGone(error) ? "gone" : "not-deleted" };
  }
}
