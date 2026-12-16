import { draftPaymentProblem, type DraftPayment } from "./subscriptionPayment";
import type { SubscriptionPaymentStore } from "./subscriptionPaymentClient";
import { checkDraft } from "./subscriptions";
import type { Subscription, SubscriptionValues } from "./subscriptions";
import type { SubscriptionsStore } from "./subscriptionsClient";
import type { SectionApprove } from "./assistantSectionApprove";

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
};

export type { DraftPayment };

export type PaymentSetter = Pick<SubscriptionPaymentStore, "set"> & Partial<Pick<SubscriptionPaymentStore, "list">>;

export type SubscriptionStoreLike = Pick<SubscriptionsStore, "list" | "add" | "change" | "remove">;

// Built on first use, as the client store is only loadable in the browser build.
async function defaultStore(): Promise<SubscriptionStoreLike> {
  return (await import("./subscriptionsClient")).createHttpSubscriptionsStore();
}

// Stored drafts whose payer was read from the payments store: only those are compared by payer.
const payerRead = new WeakSet<SubscriptionDraft>();

// a is the stored draft, b the proposal's before. The payer is compared (absent equals null) only when it was read.
export function sameSubscription(a: SubscriptionDraft, b: SubscriptionDraft): boolean {
  if (payerRead.has(a) && (a.payment?.payer ?? null) !== (b.payment?.payer ?? null)) return false;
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
  payerRead.add(read);
  return read;
}

function saveableDraft(draft: SubscriptionDraft): boolean {
  if (!checkDraft(draft).ok) return false;
  const payment = draft.payment;
  return payment === undefined || draftPaymentProblem(payment, draft.currency) === null;
}

export function subscriptionApprove(store?: SubscriptionStoreLike, payments?: PaymentSetter): SectionApprove<SubscriptionDraft> {
  const used = async (): Promise<SubscriptionStoreLike> => store ?? defaultStore();
  const setter = async (): Promise<PaymentSetter> => payments ?? defaultPayments();
  return {
    store: {
      load: async () => {
        const items = await (await used()).list();
        const payers = await storedPayers(payments);
        return items.map((item) => ({ id: item.id, content: withPayer(draftOf(item), payers, item.id) }));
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
      },
      change: async (id, before, after) => {
        const next = after.payment?.payer ?? null;
        if (next !== (before.payment?.payer ?? null)) await (await setter()).set(id, next);
      },
    },
  };
}
