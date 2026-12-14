import type { Income, IncomeProblem } from "@/lib/admin/subscriptionIncome";
import { SUBSCRIPTION_CURRENCIES, type SubscriptionCurrency } from "@/lib/admin/subscriptions";
import { readEnvelope, rejectIfRefused, Rejected, request } from "@/lib/admin/restClient";
import { hasOnlyKeys, isObject, requestFailure } from "@/lib/admin/wire";

export class SubscriptionIncomeRejected extends Rejected<IncomeProblem> {
  constructor(problem: IncomeProblem) {
    super(problem, "SubscriptionIncomeRejected");
  }
}

export type SubscriptionIncomeStore = {
  read(): Promise<Income | null>;
  save(amount: number, currency: string): Promise<Income>;
};

const DEFAULT_URL = "/api/admin/subscriptions/income/";

const PROBLEMS: readonly IncomeProblem[] = [
  "amount-required",
  "amount-not-number",
  "amount-negative",
  "amount-too-large",
  "amount-decimals",
  "currency-invalid",
];

function readIncome(value: unknown): Income {
  if (!isObject(value) || !hasOnlyKeys(value, ["amount", "currency"])) throw requestFailure();
  const { amount, currency } = value;
  if (typeof amount !== "number" || !Number.isFinite(amount)) throw requestFailure();
  if (typeof currency !== "string" || !(SUBSCRIPTION_CURRENCIES as readonly string[]).includes(currency)) {
    throw requestFailure();
  }
  return { amount, currency: currency as SubscriptionCurrency };
}

export function createHttpSubscriptionIncomeStore(url: string = DEFAULT_URL): SubscriptionIncomeStore {
  return {
    async read() {
      const reply = await request(url, "GET");
      if (reply.status !== 200) throw requestFailure();
      return readEnvelope(reply.body, "income", (value) => (value === null ? null : readIncome(value)));
    },
    async save(amount, currency) {
      const reply = await request(url, "PUT", { amount, currency });
      if (reply.status === 400) {
        rejectIfRefused(reply, { 400: PROBLEMS }, (problem) => new SubscriptionIncomeRejected(problem));
        throw requestFailure();
      }
      if (reply.status !== 200) throw requestFailure();
      return readEnvelope(reply.body, "income", readIncome);
    },
  };
}
