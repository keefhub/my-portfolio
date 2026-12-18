import { draftPaymentProblem, type DraftPayment } from "./subscriptionPayment";
import type { SubscriptionPaymentStore } from "./subscriptionPaymentClient";
import { checkDraft } from "./subscriptions";
import type { Subscription, SubscriptionValues } from "./subscriptions";
import type { SubscriptionsStore } from "./subscriptionsClient";
import type { SectionApprove } from "./assistantSectionApprove";
import { subscriptionTagSetter, type TagSetter } from "./assistantMoneyApprove";

// What the subscriptions section of the assistant saves through: the subscriptions route's own store, read as the approve
// core reads a store. Relative imports only and no runtime import of the client store (it has "@/" imports a plain
// Node load cannot resolve), so the specs load this module by path.

// The assistant's draft of a subscription: any field may still be unset. A stored subscription fits it.
export type SubscriptionDraft = {
  name: string;
  price: number | null;
  currency: string | null;
  period: string | null;
  day: number | null;
  month: number | null;
  // Present only for Cash or a card; absent is Not set.
  payment?: DraftPayment;
  // The subscription's tag; absent is Not set. tagId null: the typed words matched no tag.
  tag?: DraftTag;
};

export type DraftTag = { tagId: string | null; label: string };

export type { DraftPayment };

export type PaymentSetter = Pick<SubscriptionPaymentStore, "set"> & Partial<Pick<SubscriptionPaymentStore, "list">>;

export type SubscriptionStoreLike = Pick<SubscriptionsStore, "list" | "add" | "change" | "remove">;

// Built on first use, as the client store is only loadable in the browser build.
async function defaultStore(): Promise<SubscriptionStoreLike> {
  return (await import("./subscriptionsClient")).createHttpSubscriptionsStore();
}

// Stored drafts and what was read for them (the payer from the payments store, the tag from the tag links): only what was
// read is compared.
const readMarks = new WeakMap<SubscriptionDraft, Set<"payer" | "tag">>();

function mark(draft: SubscriptionDraft, what: "payer" | "tag"): void {
  const marks = readMarks.get(draft) ?? new Set();
  marks.add(what);
  readMarks.set(draft, marks);
}

// a is the stored draft, b the proposal's before. The payer is compared (absent equals null) only when it was read.
export function sameSubscription(a: SubscriptionDraft, b: SubscriptionDraft): boolean {
  const marks = readMarks.get(a);
  if (marks?.has("payer") === true && (a.payment?.payer ?? null) !== (b.payment?.payer ?? null)) return false;
  if (marks?.has("tag") === true && (a.tag?.tagId ?? null) !== (b.tag?.tagId ?? null)) return false;
  return (
    a.name.trim() === b.name.trim() &&
    a.price === b.price &&
    a.currency === b.currency &&
    a.period === b.period &&
    a.day === b.day &&
    a.month === b.month
  );
}

// The values the route takes, or a refusal: the draft is checked again before anything is sent.
function valuesOf(draft: SubscriptionDraft): SubscriptionValues {
  const checked = checkDraft(draft);
  if (!checked.ok) throw new Error("The subscription does not pass its rules.");
  return checked.values;
}

function draftOf(item: Subscription): SubscriptionDraft {
  return { name: item.name, price: item.price, currency: item.currency, period: item.period, day: item.day, month: item.month };
}

async function defaultPayments(): Promise<PaymentSetter> {
  return (await import("./subscriptionPaymentClient")).createHttpSubscriptionPaymentStore();
}

// The stored payer of each subscription, or null when the payments store cannot list them.
async function storedPayers(payments?: PaymentSetter): Promise<Map<string, string> | null> {
  try {
    const store = payments ?? (await defaultPayments());
    if (store.list === undefined) return null;
    const { payments: rows } = await store.list();
    return new Map(rows.map((row) => [row.subscriptionId, row.payer as string]));
  } catch {
    return null;
  }
}

function withPayer(draft: SubscriptionDraft, payers: Map<string, string> | null, id: string): SubscriptionDraft {
  if (payers === null) return draft;
  const payer = payers.get(id);
  const read: SubscriptionDraft = payer === undefined ? draft : { ...draft, payment: { payer, label: "", cardCurrency: null } };
  mark(read, "payer");
  return read;
}

async function defaultTags(): Promise<TagSetter> {
  return subscriptionTagSetter();
}

// The stored tag of each subscription (id and name), or null when the tag links cannot be listed.
async function storedTags(tags: TagSetter): Promise<Map<string, DraftTag> | null> {
  try {
    const { tags: all, links } = await tags.list();
    const map = new Map<string, DraftTag>();
    for (const link of links) {
      const tag = all.find((one) => one.id === link.tagId);
      if (tag !== undefined) map.set(link.subscriptionId, { tagId: tag.id, label: tag.name });
    }
    return map;
  } catch {
    return null;
  }
}

function withTag(draft: SubscriptionDraft, tags: Map<string, DraftTag> | null, id: string): SubscriptionDraft {
  if (tags === null) return draft;
  const tag = tags.get(id);
  const read: SubscriptionDraft = tag === undefined ? { ...draft } : { ...draft, tag };
  readMarks.get(draft)?.forEach((what) => mark(read, what));
  mark(read, "tag");
  return read;
}

function saveableDraft(draft: SubscriptionDraft): boolean {
  if (!checkDraft(draft).ok) return false;
  if (draft.tag !== undefined && draft.tag.tagId === null) return false;
  const payment = draft.payment;
  return payment === undefined || draftPaymentProblem(payment, draft.currency) === null;
}

export function subscriptionApprove(store?: SubscriptionStoreLike, payments?: PaymentSetter, tags?: TagSetter): SectionApprove<SubscriptionDraft> {
  const used = async (): Promise<SubscriptionStoreLike> => store ?? defaultStore();
  const setter = async (): Promise<PaymentSetter> => payments ?? defaultPayments();
  const tagSetter = async (): Promise<TagSetter> => tags ?? defaultTags();
  return {
    store: {
      load: async () => {
        const items = await (await used()).list();
        const payers = await storedPayers(payments);
        const stored = await storedTags(await tagSetter());
        return items.map((item) => ({ id: item.id, content: withTag(withPayer(draftOf(item), payers, item.id), stored, item.id) }));
      },
      add: async (draft) => (await (await used()).add(valuesOf(draft))).id,
      change: async (id, draft) => {
        await (await used()).change(id, valuesOf(draft));
      },
      remove: async (id) => (await used()).remove(id),
    },
    same: sameSubscription,
    saveable: saveableDraft,
    followUp: {
      add: async (id, draft) => {
        if (draft.payment !== undefined) await (await setter()).set(id, draft.payment.payer);
        if (draft.tag?.tagId != null) await (await tagSetter()).set(id, draft.tag.tagId);
      },
      change: async (id, before, after) => {
        const next = after.payment?.payer ?? null;
        if (next !== (before.payment?.payer ?? null)) await (await setter()).set(id, next);
        const nextTag = after.tag?.tagId ?? null;
        if (nextTag !== (before.tag?.tagId ?? null)) await (await tagSetter()).set(id, nextTag);
      },
    },
  };
}
