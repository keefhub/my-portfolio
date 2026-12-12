import "server-only";
import { randomUUID } from "node:crypto";
import {
  checkSubscription,
  SUBSCRIPTION_CURRENCIES,
  SUBSCRIPTION_FIELDS,
  SUBSCRIPTION_PERIODS,
  sortSubscriptions,
  subscriptionKey,
  type Subscription,
  type SubscriptionCurrency,
  type SubscriptionPeriod,
  type SubscriptionProblem,
} from "@/lib/admin/subscriptions";
import { hasOnlyKeys, isObject } from "@/lib/admin/wire";
import { clientFor, ownSchemaRunner, standInWriteQueue } from "@/lib/server/database";
import { readStandInList, writeStandInList } from "@/lib/server/standin";
import {
  SUBSCRIPTION_SCHEMA_STATEMENTS,
  SUBSCRIPTIONS_INSERT_SQL,
  SUBSCRIPTIONS_LIST_SQL,
} from "@/lib/server/subscriptionSql";

// The owner's subscriptions: list and add. Talks only to its own table.

export type SubscriptionService = {
  list(): Promise<Subscription[]>;
  add(body: unknown): Promise<{ subscription: Subscription } | { problem: SubscriptionProblem | "invalid" }>;
};

const KEY = "subscriptions";

const runSubscriptions = ownSchemaRunner({
  step: "subscriptions",
  statements: SUBSCRIPTION_SCHEMA_STATEMENTS,
  marker: "subscriptionsUnreachable",
  message: "The subscription storage is unavailable.",
  code: "SUBSCRIPTIONS",
});

type StoredRow = {
  id: string;
  name: string;
  priceCents: number;
  currency: SubscriptionCurrency;
  period: SubscriptionPeriod;
  day: number;
  month: number | null;
};

function readStored(element: unknown): StoredRow | null {
  if (!isObject(element)) return null;
  const { id, name, priceCents, currency, period, day, month } = element;
  if (typeof id !== "string" || typeof name !== "string") return null;
  if (typeof priceCents !== "number" || !Number.isFinite(priceCents)) return null;
  if (!(SUBSCRIPTION_CURRENCIES as readonly string[]).includes(currency as string)) return null;
  if (!(SUBSCRIPTION_PERIODS as readonly string[]).includes(period as string)) return null;
  if (typeof day !== "number") return null;
  if (month !== null && typeof month !== "number") return null;
  return {
    id,
    name,
    priceCents,
    currency: currency as SubscriptionCurrency,
    period: period as SubscriptionPeriod,
    day,
    month: month as number | null,
  };
}

function toSubscription(row: StoredRow): Subscription {
  return {
    id: row.id,
    name: row.name,
    price: row.priceCents / 100,
    currency: row.currency,
    period: row.period,
    day: row.day,
    month: row.month,
  };
}

export function createSubscriptionService(): SubscriptionService {
  const serialise = standInWriteQueue();

  return {
    async list() {
      return runSubscriptions("read", async (setting, path) => {
        let rows: StoredRow[] = [];
        if (path !== null) {
          for (const element of await readStandInList(path, KEY)) {
            const row = readStored(element);
            if (row !== null) rows.push(row);
          }
        } else {
          const found = await clientFor(setting).unsafe<unknown[]>(SUBSCRIPTIONS_LIST_SQL);
          rows = [...found].map(readStored).filter((row): row is StoredRow => row !== null);
        }
        return sortSubscriptions(rows.map(toSubscription));
      });
    },

    async add(body) {
      if (
        !isObject(body) ||
        !hasOnlyKeys(body, [...SUBSCRIPTION_FIELDS]) ||
        typeof body.name !== "string" ||
        (body.price !== null && typeof body.price !== "number") ||
        typeof body.currency !== "string" ||
        typeof body.period !== "string" ||
        typeof body.day !== "number" ||
        (body.month !== null && typeof body.month !== "number")
      ) {
        return { problem: "invalid" };
      }
      const checked = checkSubscription({
        name: body.name,
        price: body.price,
        currency: body.currency,
        period: body.period,
        day: body.day,
        month: body.month,
      });
      if (!checked.ok) {
        for (const field of SUBSCRIPTION_FIELDS) {
          const problem = checked.problems[field];
          if (problem !== undefined) return { problem };
        }
        return { problem: "invalid" };
      }
      const { values } = checked;
      const id = randomUUID();
      const cents = Math.round(values.price * 100);
      return runSubscriptions("write", async (setting, path) => {
        if (path !== null) {
          return serialise(async () => {
            const raw = await readStandInList(path, KEY);
            await writeStandInList(path, KEY, [
              ...raw,
              {
                id,
                name: values.name,
                key: subscriptionKey(values.name),
                priceCents: cents,
                currency: values.currency,
                period: values.period,
                day: values.day,
                month: values.month,
              },
            ]);
            return { subscription: { id, ...values } };
          });
        }
        const rows = await clientFor(setting).unsafe<unknown[]>(SUBSCRIPTIONS_INSERT_SQL, [
          id,
          values.name,
          cents,
          values.currency,
          values.period,
          values.day,
          values.month,
        ]);
        const stored = readStored(rows[0]);
        if (stored === null) throw new Error("The subscription was not stored.");
        return { subscription: toSubscription(stored) };
      });
    },
  };
}
