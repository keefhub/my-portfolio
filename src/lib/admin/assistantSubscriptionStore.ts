import { checkPayer } from "./subscriptionPayment";
import type { SubscriptionPaymentStore } from "./subscriptionPaymentClient";
import { checkDraft } from "./subscriptions";
import type { Subscription, SubscriptionCurrency, SubscriptionValues } from "./subscriptions";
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

export type DraftPayment = { payer: string; label: string; cardCurrency: string | null };

export type PaymentSetter = Pick<SubscriptionPaymentStore, "set">;

export type SubscriptionStoreLike = Pick<SubscriptionsStore, "list" | "add" | "change" | "remove">;

// Built on first use, as the client store is only loadable in the browser build.
async function defaultStore(): Promise<SubscriptionStoreLike> {
  return (await import("./subscriptionsClient")).createHttpSubscriptionsStore();
}

export function sameSubscription(a: SubscriptionDraft, b: SubscriptionDraft): boolean {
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

function saveableDraft(draft: SubscriptionDraft): boolean {
  if (!checkDraft(draft).ok) return false;
  const payment = draft.payment;
  if (payment === undefined || payment.cardCurrency === null) return true;
  return checkPayer(payment.payer, draft.currency ?? "", [{ id: payment.payer, name: payment.label, currency: payment.cardCurrency as SubscriptionCurrency }]).ok;
}

export function subscriptionApprove(store?: SubscriptionStoreLike, payments?: PaymentSetter): SectionApprove<SubscriptionDraft> {
  const used = async (): Promise<SubscriptionStoreLike> => store ?? defaultStore();
  const setter = async (): Promise<PaymentSetter> => payments ?? defaultPayments();
  return {
    store: {
      load: async () => (await (await used()).list()).map((item) => ({ id: item.id, content: draftOf(item) })),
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
