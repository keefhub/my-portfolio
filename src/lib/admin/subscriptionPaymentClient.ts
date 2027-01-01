import type { PayerCard, PayerProblem, SubscriptionPayment } from "@/lib/admin/subscriptionPayment";
import { readEnvelope, readList, rejectIfRefused, Rejected, request } from "@/lib/admin/restClient";
import { SUBSCRIPTION_CURRENCIES } from "@/lib/admin/subscriptions";
import { hasOnlyKeys, isObject, requestFailure } from "@/lib/admin/wire";

export class SubscriptionPaymentRejected extends Rejected<PayerProblem> {
  constructor(problem: PayerProblem) {
    super(problem, "SubscriptionPaymentRejected");
  }
}

// The subscription the payment was set for is gone (404 `not-found`).
export class SubscriptionPaymentGone extends Error {
  constructor() {
    super("SubscriptionPaymentGone");
    this.name = "SubscriptionPaymentGone";
  }
}

export type SubscriptionPaymentStore = {
  list(): Promise<{ payments: SubscriptionPayment[]; cards: PayerCard[] }>;
  set(subscriptionId: string, payer: string | null): Promise<string | null>;
};

const DEFAULT_URL = "/api/admin/subscriptions/payment/";

const REFUSALS = {
  400: ["invalid", "payer-currency"] as const,
  404: ["card-not-found"] as const,
};

function readPayment(value: unknown): SubscriptionPayment {
  if (!isObject(value) || !hasOnlyKeys(value, ["subscriptionId", "payer"])) throw requestFailure();
  const { subscriptionId, payer } = value;
  if (typeof subscriptionId !== "string" || typeof payer !== "string") throw requestFailure();
  return { subscriptionId, payer };
}

function readCard(value: unknown): PayerCard {
  if (!isObject(value) || !hasOnlyKeys(value, ["id", "name", "currency"])) throw requestFailure();
  const { id, name, currency } = value;
  if (typeof id !== "string" || typeof name !== "string" || typeof currency !== "string") throw requestFailure();
  const known = SUBSCRIPTION_CURRENCIES.find((one) => one === currency);
  if (known === undefined) throw requestFailure();
  return { id, name, currency: known };
}

export function createHttpSubscriptionPaymentStore(url: string = DEFAULT_URL): SubscriptionPaymentStore {
  return {
    async list() {
      const { status, body } = await request(url, "GET");
      if (status !== 200 || !isObject(body) || !hasOnlyKeys(body, ["payments", "cards"])) throw requestFailure();
      return { payments: readList(body.payments, readPayment), cards: readList(body.cards, readCard) };
    },
    async set(subscriptionId, payer) {
      const reply = await request(`${url}?subscriptionId=${encodeURIComponent(subscriptionId)}`, "PUT", { payer });
      rejectIfRefused<PayerProblem>(reply, REFUSALS, (p) => new SubscriptionPaymentRejected(p));
      if (
        reply.status === 404 &&
        isObject(reply.body) &&
        hasOnlyKeys(reply.body, ["error"]) &&
        reply.body.error === "not-found"
      ) {
        throw new SubscriptionPaymentGone();
      }
      if (reply.status !== 200) throw requestFailure();
      const saved = readEnvelope(reply.body, "payer", (v) => {
        if (v !== null && typeof v !== "string") throw requestFailure();
        return v;
      });
      return saved;
    },
  };
}
