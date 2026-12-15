import "server-only";
import { randomUUID } from "node:crypto";
import { LIST_ID_PATTERN } from "@/lib/admin/list";
import {
  CASH_SOURCE,
  checkCard,
  checkCardRename,
  checkSpendingEntry,
  SPENDING_YEARS,
  type CardProblem,
  type SpendingAmount,
  type SpendingCard,
  type SpendingEntryProblem,
} from "@/lib/admin/spending";
import { SUBSCRIPTION_CURRENCIES, type SubscriptionCurrency } from "@/lib/admin/subscriptions";
import { tagKey } from "@/lib/admin/taskTags";
import { hasOnlyKeys, isObject } from "@/lib/admin/wire";
import { clientFor, ownSchemaRunner, standInWriteQueue } from "@/lib/server/database";
import { readStandInList, writeStandInList } from "@/lib/server/standin";
import {
  SPENDING_AMOUNT_UPSERT_SQL,
  SPENDING_AMOUNTS_LIST_SQL,
  SPENDING_CARD_DELETE_SQL,
  SPENDING_CARD_INSERT_SQL,
  SPENDING_CARD_UPDATE_SQL,
  SPENDING_CARDS_LIST_SQL,
  SPENDING_SCHEMA_STATEMENTS,
} from "@/lib/server/spendingSql";

// The owner's spending cards. Talks only to the database.

export type SpendingCardService = {
  list(): Promise<{ cards: SpendingCard[] }>;
  add(body: unknown): Promise<{ card: SpendingCard } | { problem: CardProblem | "invalid" }>;
  change(id: unknown, body: unknown): Promise<{ card: SpendingCard } | { problem: CardProblem | "invalid" | "not-found" }>;
  remove(id: unknown): Promise<"deleted" | "invalid" | "not-found">;
};

const CARDS_KEY = "spending_cards";
const AMOUNTS_KEY = "spending_amounts";

// One queue for every stand-in write, so a card delete and an amount save never interleave.
const serialise = standInWriteQueue();

const run = ownSchemaRunner({
  step: "spending",
  statements: SPENDING_SCHEMA_STATEMENTS,
  marker: "spendingUnreachable",
  message: "The spending storage is unavailable.",
  code: "SPENDING",
});

type StandInCard = SpendingCard & { key: string };

function isCurrency(value: unknown): value is SubscriptionCurrency {
  return SUBSCRIPTION_CURRENCIES.some((code) => code === value);
}

function standInCards(stored: unknown[]): StandInCard[] {
  const cards: StandInCard[] = [];
  for (const element of stored) {
    if (!isObject(element)) continue;
    const { id, name, currency, key } = element;
    if (typeof id === "string" && typeof name === "string" && typeof key === "string" && isCurrency(currency)) {
      cards.push({ id, name, currency, key });
    }
  }
  return cards;
}

function shown(card: SpendingCard): SpendingCard {
  return { id: card.id, name: card.name, currency: card.currency };
}

function checkedId(id: unknown): string | null {
  return typeof id === "string" && LIST_ID_PATTERN.test(id) ? id : null;
}

function isCode(error: unknown, code: string): boolean {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === code;
}

type Setting = Parameters<typeof clientFor>[0];

async function readCards(setting: Setting, path: string | null): Promise<SpendingCard[]> {
  if (path !== null) return standInCards(await readStandInList(path, CARDS_KEY)).map(shown);
  const rows = await clientFor(setting).unsafe<SpendingCard[]>(SPENDING_CARDS_LIST_SQL);
  return [...rows].map(shown);
}

async function insertCard(
  setting: Setting,
  path: string | null,
  card: SpendingCard,
): Promise<{ card: SpendingCard } | { problem: "duplicate" }> {
  const key = tagKey(card.name);
  if (path !== null) {
    const stored = standInCards(await readStandInList(path, CARDS_KEY));
    await writeStandInList(path, CARDS_KEY, [...stored, { ...card, key }]);
    return { card };
  }
  try {
    const rows = await clientFor(setting).unsafe<SpendingCard[]>(SPENDING_CARD_INSERT_SQL, [
      card.id,
      card.name,
      key,
      card.currency,
    ]);
    return { card: shown(rows[0]) };
  } catch (error) {
    if (isCode(error, "23505")) return { problem: "duplicate" };
    throw error;
  }
}

async function renameCard(
  setting: Setting,
  path: string | null,
  id: string,
  name: string,
): Promise<{ card: SpendingCard } | { problem: "duplicate" | "not-found" }> {
  const key = tagKey(name);
  if (path !== null) {
    const stored = standInCards(await readStandInList(path, CARDS_KEY));
    const current = stored.find((card) => card.id === id);
    if (current === undefined) return { problem: "not-found" };
    await writeStandInList(
      path,
      CARDS_KEY,
      stored.map((card) => (card.id === id ? { ...card, name, key } : card)),
    );
    return { card: { id, name, currency: current.currency } };
  }
  try {
    const rows = await clientFor(setting).unsafe<SpendingCard[]>(SPENDING_CARD_UPDATE_SQL, [id, name, key]);
    if (rows.length === 0) return { problem: "not-found" };
    return { card: shown(rows[0]) };
  } catch (error) {
    if (isCode(error, "23505")) return { problem: "duplicate" };
    throw error;
  }
}

async function deleteCard(setting: Setting, path: string | null, id: string): Promise<boolean> {
  if (path !== null) {
    const stored = standInCards(await readStandInList(path, CARDS_KEY));
    if (!stored.some((card) => card.id === id)) return false;
    await writeStandInList(
      path,
      CARDS_KEY,
      stored.filter((card) => card.id !== id),
    );
    const amounts = await readStandInList(path, AMOUNTS_KEY);
    await writeStandInList(
      path,
      AMOUNTS_KEY,
      amounts.filter((element) => !(isObject(element) && element.source === id)),
    );
    return true;
  }
  const rows = await clientFor(setting).unsafe<{ id: string }[]>(SPENDING_CARD_DELETE_SQL, [id]);
  return rows.length > 0;
}

export function createSpendingCardService(): SpendingCardService {
  // The stand-in's read-check-write runs one at a time; the database needs no queue.
  const exclusive = <T>(path: string | null, work: () => Promise<T>): Promise<T> =>
    path !== null ? serialise(work) : work();

  return {
    async list() {
      return run("read", async (setting, path) => ({ cards: await readCards(setting, path) }));
    },

    async add(body) {
      if (
        !isObject(body) ||
        !hasOnlyKeys(body, ["name", "currency"]) ||
        typeof body.name !== "string" ||
        typeof body.currency !== "string"
      ) {
        return { problem: "invalid" };
      }
      const { name, currency } = body;
      return run("write", (setting, path) =>
        exclusive(path, async () => {
          const checked = checkCard({ name, currency }, await readCards(setting, path));
          if (!checked.ok) return { problem: checked.problem };
          return insertCard(setting, path, { id: randomUUID(), name: checked.name, currency: checked.currency });
        }),
      );
    },

    async change(id, body) {
      const cardId = checkedId(id);
      if (cardId === null || !isObject(body) || !hasOnlyKeys(body, ["name"]) || typeof body.name !== "string") {
        return { problem: "invalid" };
      }
      const name = body.name;
      return run("write", (setting, path) =>
        exclusive(path, async () => {
          const current = await readCards(setting, path);
          if (!current.some((card) => card.id === cardId)) return { problem: "not-found" as const };
          const checked = checkCardRename(name, current, cardId);
          if (!checked.ok) return { problem: checked.problem };
          return renameCard(setting, path, cardId, checked.name);
        }),
      );
    },

    async remove(id) {
      const cardId = checkedId(id);
      if (cardId === null) return "invalid";
      return run("write", (setting, path) =>
        exclusive(path, async () => ((await deleteCard(setting, path, cardId)) ? ("deleted" as const) : ("not-found" as const))),
      );
    },
  };
}

export type SpendingAmountService = {
  list(year: unknown): Promise<{ amounts: SpendingAmount[] } | { problem: "invalid" }>;
  save(
    body: unknown,
  ): Promise<{ amount: SpendingAmount } | { problem: SpendingEntryProblem | "invalid" | "card-not-found" }>;
};

type StandInAmount = { source: string; month: string; cents: number };

function standInAmounts(stored: unknown[]): StandInAmount[] {
  const amounts: StandInAmount[] = [];
  for (const element of stored) {
    if (!isObject(element)) continue;
    const { source, month, cents } = element;
    if (typeof source === "string" && typeof month === "string" && typeof cents === "number") {
      amounts.push({ source, month, cents });
    }
  }
  return amounts;
}

function shownAmount(source: string, month: string, cents: number): SpendingAmount {
  return { source, month, amount: cents / 100 };
}

function checkedYear(year: unknown): number | null {
  if (typeof year !== "string" || !/^\d{4}$/.test(year)) return null;
  const value = Number(year);
  return value >= SPENDING_YEARS.first && value <= SPENDING_YEARS.last ? value : null;
}

export function createSpendingAmountService(): SpendingAmountService {
  return {
    async list(year) {
      const value = checkedYear(year);
      if (value === null) return { problem: "invalid" };
      const first = `${value}-01`;
      const last = `${value}-12`;
      return run("read", async (setting, path) => {
        if (path !== null) {
          const ids = new Set((await readCards(setting, path)).map((card) => card.id));
          const amounts = standInAmounts(await readStandInList(path, AMOUNTS_KEY))
            .filter((a) => a.month >= first && a.month <= last && (a.source === CASH_SOURCE || ids.has(a.source)))
            .sort((a, b) => a.month.localeCompare(b.month))
            .map((a) => shownAmount(a.source, a.month, a.cents));
          return { amounts };
        }
        const rows = await clientFor(setting).unsafe<{ source: string; month: string; cents: string }[]>(
          SPENDING_AMOUNTS_LIST_SQL,
          [first, last],
        );
        return { amounts: [...rows].map((row) => shownAmount(row.source, row.month, Number(row.cents))) };
      });
    },

    async save(body) {
      if (
        !isObject(body) ||
        !hasOnlyKeys(body, ["source", "month", "amount"]) ||
        !("source" in body) ||
        !("month" in body) ||
        !("amount" in body) ||
        typeof body.source !== "string" ||
        typeof body.month !== "string" ||
        (body.source !== CASH_SOURCE && !LIST_ID_PATTERN.test(body.source))
      ) {
        return { problem: "invalid" };
      }
      const checked = checkSpendingEntry({ source: body.source, month: body.month, amount: body.amount });
      if (!checked.ok) return { problem: checked.problem };
      const { source, month, cents } = checked.entry;
      return run("write", async (setting, path) => {
        if (path !== null) {
          return serialise(async () => {
            if (source !== CASH_SOURCE) {
              const cards = await readCards(setting, path);
              if (!cards.some((card) => card.id === source)) return { problem: "card-not-found" as const };
            }
            const stored = standInAmounts(await readStandInList(path, AMOUNTS_KEY));
            const kept = stored.filter((a) => !(a.source === source && a.month === month));
            await writeStandInList(path, AMOUNTS_KEY, [...kept, { source, month, cents }]);
            return { amount: shownAmount(source, month, cents) };
          });
        }
        try {
          await clientFor(setting).unsafe(SPENDING_AMOUNT_UPSERT_SQL, [
            source === CASH_SOURCE ? null : source,
            month,
            String(cents),
          ]);
        } catch (error) {
          if (isCode(error, "23503")) return { problem: "card-not-found" as const };
          throw error;
        }
        return { amount: shownAmount(source, month, cents) };
      });
    },
  };
}
