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
import { LIST_ID_PATTERN } from "@/lib/admin/list";
import { hasOnlyKeys, isObject } from "@/lib/admin/wire";
import { clientFor, ownSchemaRunner, standInWriteQueue } from "@/lib/server/database";
import { readStandInList, writeStandInList } from "@/lib/server/standin";
import {
  SUBSCRIPTION_SCHEMA_STATEMENTS,
  SUBSCRIPTIONS_DELETE_SQL,
  SUBSCRIPTIONS_INSERT_SQL,
  SUBSCRIPTIONS_LIST_SQL,
  SUBSCRIPTIONS_UPDATE_SQL,
} from "@/lib/server/subscriptionSql";

// The owner's subscriptions: list and add. Talks only to its own table.

export type SubscriptionService = {
  list(): Promise<Subscription[]>;
  add(body: unknown): Promise<{ subscription: Subscription } | { problem: SubscriptionProblem | "invalid" }>;
  change(
    id: unknown,
    body: unknown,
  ): Promise<{ subscription: Subscription } | { problem: SubscriptionProblem | "invalid" | "not-found" }>;
  remove(id: unknown): Promise<"deleted" | "invalid" | "not-found">;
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

type Checked = { values: Omit<Subscription, "id"> } | { problem: SubscriptionProblem | "invalid" };

// The body shape, then the rules; shared by add and change.
function checkBody(body: unknown): Checked {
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
  return { values: checked.values };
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
      const checked = checkBody(body);
      if ("problem" in checked) return checked;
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

    async change(id, body) {
      if (typeof id !== "string" || !LIST_ID_PATTERN.test(id)) return { problem: "invalid" };
      const checked = checkBody(body);
      if ("problem" in checked) return checked;
      const { values } = checked;
      const cents = Math.round(values.price * 100);
      return runSubscriptions("write", async (setting, path) => {
        if (path !== null) {
          return serialise(async () => {
            const raw = await readStandInList(path, KEY);
            const index = raw.findIndex((element) => isObject(element) && element.id === id);
            if (index < 0) return { problem: "not-found" as const };
            const next = [...raw];
            next[index] = {
              id,
              name: values.name,
              key: subscriptionKey(values.name),
              priceCents: cents,
              currency: values.currency,
              period: values.period,
              day: values.day,
              month: values.month,
            };
            await writeStandInList(path, KEY, next);
            return { subscription: { id, ...values } };
          });
        }
        const rows = await clientFor(setting).unsafe<unknown[]>(SUBSCRIPTIONS_UPDATE_SQL, [
          id,
          values.name,
          cents,
          values.currency,
          values.period,
          values.day,
          values.month,
        ]);
        if (rows.length === 0) return { problem: "not-found" as const };
        const stored = readStored(rows[0]);
        if (stored === null) throw new Error("The subscription was not stored.");
        return { subscription: toSubscription(stored) };
      });
    },

    async remove(id) {
      if (typeof id !== "string" || !LIST_ID_PATTERN.test(id)) return "invalid";
      return runSubscriptions("write", async (setting, path) => {
        if (path !== null) {
          return serialise(async () => {
            const raw = await readStandInList(path, KEY);
            const kept = raw.filter((element) => !(isObject(element) && element.id === id));
            if (kept.length === raw.length) return "not-found" as const;
            await writeStandInList(path, KEY, kept);
            return "deleted" as const;
          });
        }
        const rows = await clientFor(setting).unsafe<unknown[]>(SUBSCRIPTIONS_DELETE_SQL, [id]);
        return rows.length === 0 ? ("not-found" as const) : ("deleted" as const);
      });
    },
  };
}
