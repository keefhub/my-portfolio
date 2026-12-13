import {
  SUBSCRIPTION_CURRENCIES,
  SUBSCRIPTION_PERIODS,
  type Subscription,
  type SubscriptionProblem,
  type SubscriptionValues,
} from "@/lib/admin/subscriptions";
import { readEnvelope, readList, rejectIfRefused, Rejected, request } from "@/lib/admin/restClient";
import { hasOnlyKeys, isObject, requestFailure } from "@/lib/admin/wire";
import { StoreError } from "@/lib/admin/storeErrors";

export class SubscriptionRejected extends Rejected<SubscriptionProblem> {
  constructor(problem: SubscriptionProblem) {
    super(problem, "SubscriptionRejected");
  }
}

export class SubscriptionGone extends StoreError {
  constructor() {
    super("SubscriptionGone", "SubscriptionGone");
  }
}

export type SubscriptionsStore = {
  list(): Promise<Subscription[]>;
  add(input: SubscriptionValues): Promise<Subscription>;
  change(id: string, input: SubscriptionValues): Promise<Subscription>;
  remove(id: string): Promise<void>;
};

function isGone(reply: { status: number; body: unknown }): boolean {
  return (
    reply.status === 404 && isObject(reply.body) && hasOnlyKeys(reply.body, ["error"]) && reply.body.error === "not-found"
  );
}

const DEFAULT_URL = "/api/admin/subscriptions/";

const PROBLEMS: readonly SubscriptionProblem[] = [
  "name-required",
  "name-too-long",
  "name-bad-character",
  "price-required",
  "price-negative",
  "price-too-large",
  "price-decimals",
  "currency-invalid",
  "period-invalid",
  "day-invalid",
  "month-required",
  "month-invalid",
  "month-unexpected",
];

function readSubscription(value: unknown): Subscription {
  if (!isObject(value) || !hasOnlyKeys(value, ["id", "name", "price", "currency", "period", "day", "month"])) {
    throw requestFailure();
  }
  const { id, name, price, currency, period, day, month } = value;
  if (typeof id !== "string" || typeof name !== "string") throw requestFailure();
  if (typeof price !== "number" || typeof day !== "number") throw requestFailure();
  if (typeof currency !== "string" || !(SUBSCRIPTION_CURRENCIES as readonly string[]).includes(currency)) throw requestFailure();
  if (typeof period !== "string" || !(SUBSCRIPTION_PERIODS as readonly string[]).includes(period)) throw requestFailure();
  if (month !== null && typeof month !== "number") throw requestFailure();
  return {
    id,
    name,
    price,
    currency: currency as Subscription["currency"],
    period: period as Subscription["period"],
    day,
    month,
  };
}

export function createHttpSubscriptionsStore(url: string = DEFAULT_URL): SubscriptionsStore {
  return {
    async list() {
      const { status, body } = await request(url, "GET");
      if (status !== 200 || !isObject(body) || !hasOnlyKeys(body, ["subscriptions"])) throw requestFailure();
      return readList(body.subscriptions, readSubscription);
    },
    async add(input) {
      const reply = await request(url, "POST", {
        name: input.name,
        price: input.price,
        currency: input.currency,
        period: input.period,
        day: input.day,
        month: input.month,
      });
      rejectIfRefused<SubscriptionProblem>(reply, { 400: PROBLEMS }, (p) => new SubscriptionRejected(p));
      if (reply.status !== 200) throw requestFailure();
      return readEnvelope(reply.body, "subscription", readSubscription);
    },
    async change(id, input) {
      const reply = await request(`${url}?id=${encodeURIComponent(id)}`, "PUT", {
        name: input.name,
        price: input.price,
        currency: input.currency,
        period: input.period,
        day: input.day,
        month: input.month,
      });
      rejectIfRefused<SubscriptionProblem>(reply, { 400: PROBLEMS }, (p) => new SubscriptionRejected(p));
      if (isGone(reply)) throw new SubscriptionGone();
      if (reply.status !== 200) throw requestFailure();
      return readEnvelope(reply.body, "subscription", readSubscription);
    },
    async remove(id) {
      const reply = await request(`${url}?id=${encodeURIComponent(id)}`, "DELETE");
      if (isGone(reply)) throw new SubscriptionGone();
      if (
        reply.status !== 200 ||
        !isObject(reply.body) ||
        !hasOnlyKeys(reply.body, ["deleted"]) ||
        reply.body.deleted !== true
      ) {
        throw requestFailure();
      }
    },
  };
}
