import "server-only";
import { LIST_ID_PATTERN } from "@/lib/admin/list";
import { CASH_SOURCE } from "@/lib/admin/spending";
import {
  checkPayer,
  type PayerCard,
  type PayerProblem,
  type SubscriptionPayment,
} from "@/lib/admin/subscriptionPayment";
import { hasOnlyKeys, isObject } from "@/lib/admin/wire";
import { clientFor, ownSchemaRunner, standInWriteQueue } from "@/lib/server/database";
import { readStandInList, writeStandInList } from "@/lib/server/standin";
import { createSpendingCardService } from "@/lib/server/spendingStore";
import {
  SPENDING_SCHEMA_STATEMENTS,
  SUBSCRIPTION_CURRENCY_SQL,
  SUBSCRIPTION_PAYMENT_DELETE_SQL,
  SUBSCRIPTION_PAYMENT_LIST_SQL,
  SUBSCRIPTION_PAYMENT_SCHEMA_STATEMENTS,
  SUBSCRIPTION_PAYMENT_UPSERT_SQL,
} from "@/lib/server/spendingSql";
import { SUBSCRIPTION_SCHEMA_STATEMENTS } from "@/lib/server/subscriptionSql";

// The owner's subscription payers. Talks only to the database.

export type SubscriptionPaymentService = {
  list(): Promise<{ payments: SubscriptionPayment[]; cards: PayerCard[] }>;
  set(
    subscriptionId: unknown,
    body: unknown,
  ): Promise<{ payer: string | null } | { problem: PayerProblem | "not-found" }>;
};

const PAYMENTS_KEY = "subscription_payments";
const SUBSCRIPTIONS_KEY = "subscriptions";

// The subscriptions and cards tables come first because the link references both.
const runPayments = ownSchemaRunner({
  step: "subscriptionPayments",
  statements: [
    ...SUBSCRIPTION_SCHEMA_STATEMENTS,
    ...SPENDING_SCHEMA_STATEMENTS,
    ...SUBSCRIPTION_PAYMENT_SCHEMA_STATEMENTS,
  ],
  marker: "subscriptionPaymentsUnreachable",
  message: "The subscription payment storage is unavailable.",
  code: "SUBSCRIPTION_PAYMENTS",
});

type Setting = Parameters<typeof clientFor>[0];

function isCode(error: unknown, code: string): boolean {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === code;
}

function standInPayments(stored: unknown[]): SubscriptionPayment[] {
  const payments: SubscriptionPayment[] = [];
  for (const element of stored) {
    if (!isObject(element)) continue;
    const { subscriptionId, payer } = element;
    if (typeof subscriptionId === "string" && typeof payer === "string") payments.push({ subscriptionId, payer });
  }
  return payments;
}

async function standInCurrencies(path: string): Promise<Map<string, string | null>> {
  const currencies = new Map<string, string | null>();
  for (const element of await readStandInList(path, SUBSCRIPTIONS_KEY)) {
    if (isObject(element) && typeof element.id === "string") {
      currencies.set(element.id, typeof element.currency === "string" ? element.currency : null);
    }
  }
  return currencies;
}

async function currencyOf(setting: Setting, path: string | null, id: string): Promise<string | null | undefined> {
  if (path !== null) return (await standInCurrencies(path)).get(id) ?? undefined;
  const rows = await clientFor(setting).unsafe<{ currency: string }[]>(SUBSCRIPTION_CURRENCY_SQL, [id]);
  return rows.length === 0 ? undefined : rows[0].currency;
}

function payerShapeOk(body: unknown): body is { payer: string | null } {
  if (!isObject(body) || !hasOnlyKeys(body, ["payer"])) return false;
  const { payer } = body;
  return payer === null || (typeof payer === "string" && (payer === CASH_SOURCE || LIST_ID_PATTERN.test(payer)));
}

export function createSubscriptionPaymentService(): SubscriptionPaymentService {
  const serialise = standInWriteQueue();
  const exclusive = <T>(path: string | null, work: () => Promise<T>): Promise<T> =>
    path !== null ? serialise(work) : work();
  const cardService = createSpendingCardService();

  async function cardsOf(): Promise<PayerCard[]> {
    const { cards } = await cardService.list();
    return cards.map((card) => ({ id: card.id, name: card.name, currency: card.currency }));
  }

  return {
    async list() {
      const cards = await cardsOf();
      const payments = await runPayments("read", async (setting, path) => {
        let rows: { subscriptionId: string; payer: string; currency: string | null }[];
        if (path !== null) {
          const currencies = await standInCurrencies(path);
          rows = standInPayments(await readStandInList(path, PAYMENTS_KEY))
            .filter((link) => currencies.has(link.subscriptionId))
            .map((link) => ({ ...link, currency: currencies.get(link.subscriptionId) ?? null }));
        } else {
          rows = [...(await clientFor(setting).unsafe<{ subscriptionId: string; payer: string; currency: string }[]>(
            SUBSCRIPTION_PAYMENT_LIST_SQL,
          ))];
        }
        return rows
          .filter(
            (row) =>
              row.payer === CASH_SOURCE ||
              cards.some((card) => card.id === row.payer && card.currency === row.currency),
          )
          .map((row) => ({ subscriptionId: row.subscriptionId, payer: row.payer }));
      });
      return { payments, cards };
    },

    async set(subscriptionId, body) {
      if (typeof subscriptionId !== "string" || !LIST_ID_PATTERN.test(subscriptionId) || !payerShapeOk(body)) {
        return { problem: "invalid" };
      }
      const id = subscriptionId;
      const payer = body.payer;
      const cards = await cardsOf();
      return runPayments("write", (setting, path) =>
        exclusive(path, async () => {
          const currency = await currencyOf(setting, path, id);
          if (currency === undefined) return { problem: "not-found" as const };
          const sql = path === null ? clientFor(setting) : null;
          if (payer === null) {
            if (path !== null) {
              const kept = standInPayments(await readStandInList(path, PAYMENTS_KEY)).filter(
                (link) => link.subscriptionId !== id,
              );
              await writeStandInList(path, PAYMENTS_KEY, kept);
            } else {
              await sql!.unsafe(SUBSCRIPTION_PAYMENT_DELETE_SQL, [id]);
            }
            return { payer: null };
          }
          const checked = checkPayer(payer, currency ?? "", cards);
          if (!checked.ok) return { problem: checked.problem };
          if (path !== null) {
            const kept = standInPayments(await readStandInList(path, PAYMENTS_KEY)).filter(
              (link) => link.subscriptionId !== id,
            );
            await writeStandInList(path, PAYMENTS_KEY, [...kept, { subscriptionId: id, payer }]);
            return { payer };
          }
          try {
            const rows = await sql!.unsafe<{ payer: string }[]>(SUBSCRIPTION_PAYMENT_UPSERT_SQL, [
              id,
              payer === CASH_SOURCE ? null : payer,
            ]);
            return { payer: rows[0].payer };
          } catch (error) {
            if (!isCode(error, "23503")) throw error;
            const still = await currencyOf(setting, path, id);
            return { problem: still === undefined ? ("not-found" as const) : ("card-not-found" as const) };
          }
        }),
      );
    },
  };
}
