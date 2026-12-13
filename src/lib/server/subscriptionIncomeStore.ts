import "server-only";
import { checkIncome, type Income, type IncomeProblem } from "@/lib/admin/subscriptionIncome";
import { SUBSCRIPTION_CURRENCIES, type SubscriptionCurrency } from "@/lib/admin/subscriptions";
import { hasOnlyKeys, isObject } from "@/lib/admin/wire";
import { clientFor, ownSchemaRunner, standInWriteQueue } from "@/lib/server/database";
import { readStandInList, writeStandInList } from "@/lib/server/standin";
import {
  SUBSCRIPTION_INCOME_READ_SQL,
  SUBSCRIPTION_INCOME_REPLACE_SQL,
  SUBSCRIPTION_INCOME_SCHEMA_STATEMENTS,
} from "@/lib/server/subscriptionIncomeSql";

// The owner's monthly income. Talks only to the database.

export type SubscriptionIncomeService = {
  read(): Promise<Income | null>;
  replace(body: unknown): Promise<{ income: Income } | { problem: IncomeProblem | "invalid" }>;
};

const INCOME_KEY = "subscription_income";
const MAX_CENTS = 100000000000;

const runIncome = ownSchemaRunner({
  step: "subscriptionIncome",
  statements: SUBSCRIPTION_INCOME_SCHEMA_STATEMENTS,
  marker: "subscriptionIncomeUnreachable",
  message: "The subscription income storage is unavailable.",
  code: "SUBSCRIPTION_INCOME",
});

type Stored = { amountCents: number; currency: SubscriptionCurrency };

function storedOf(value: unknown): Stored | null {
  if (!isObject(value)) return null;
  const raw = value.amountCents;
  if (typeof raw !== "string" && typeof raw !== "number") return null;
  const amountCents = Number(raw);
  const { currency } = value;
  if (!Number.isSafeInteger(amountCents) || amountCents < 0 || amountCents > MAX_CENTS) return null;
  if (typeof currency !== "string" || !(SUBSCRIPTION_CURRENCIES as readonly string[]).includes(currency)) return null;
  return { amountCents, currency: currency as SubscriptionCurrency };
}

function incomeOf(stored: Stored): Income {
  return { amount: stored.amountCents / 100, currency: stored.currency };
}

function firstValid(list: readonly unknown[]): Stored | null {
  for (const element of list) {
    const stored = storedOf(element);
    if (stored !== null) return stored;
  }
  return null;
}

export function createSubscriptionIncomeService(): SubscriptionIncomeService {
  const serialise = standInWriteQueue();

  return {
    async read() {
      return runIncome("read", async (setting, path) => {
        if (path !== null) {
          const stored = firstValid(await readStandInList(path, INCOME_KEY));
          return stored === null ? null : incomeOf(stored);
        }
        const rows = await clientFor(setting).unsafe<unknown[]>(SUBSCRIPTION_INCOME_READ_SQL);
        const stored = firstValid([...rows]);
        return stored === null ? null : incomeOf(stored);
      });
    },

    async replace(body) {
      if (!isObject(body) || !hasOnlyKeys(body, ["amount", "currency"])) return { problem: "invalid" };
      const problem = checkIncome({ amount: body.amount, currency: body.currency });
      if (problem !== null) return { problem };
      const cents = Math.round((body.amount as number) * 100);
      const currency = body.currency as SubscriptionCurrency;
      return runIncome("write", async (setting, path) => {
        if (path !== null) {
          return serialise(async () => {
            await writeStandInList(path, INCOME_KEY, [{ amountCents: cents, currency }]);
            return { income: incomeOf({ amountCents: cents, currency }) };
          });
        }
        const rows = await clientFor(setting).unsafe<unknown[]>(SUBSCRIPTION_INCOME_REPLACE_SQL, [cents, currency]);
        const stored = firstValid([...rows]);
        if (stored === null) throw new Error("The income was not stored.");
        return { income: incomeOf(stored) };
      });
    },
  };
}
