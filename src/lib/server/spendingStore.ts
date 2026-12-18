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
import { checkOffset, type OffsetProblem, type SpendingOffset } from "@/lib/admin/spendingOffsets";
import { SUBSCRIPTION_CURRENCIES, type SubscriptionCurrency } from "@/lib/admin/subscriptions";
import { tagKey } from "@/lib/admin/taskTags";
import { hasOnlyKeys, isObject } from "@/lib/admin/wire";
import { clientFor, ownSchemaRunner, standInWriteQueue } from "@/lib/server/database";
import { readStandInList, writeStandInList, writeStandInLists } from "@/lib/server/standin";
import {
  SPENDING_AMOUNT_UPSERT_SQL,
  SPENDING_AMOUNTS_LIST_SQL,
  SPENDING_CARD_DELETE_SQL,
  SPENDING_CARD_INSERT_SQL,
  SPENDING_CARD_UPDATE_SQL,
  SPENDING_CARDS_LIST_SQL,
  SPENDING_OFFSET_DELETE_SQL,
  SPENDING_OFFSET_INSERT_SQL,
  SPENDING_OFFSET_UPDATE_SQL,
  SPENDING_OFFSETS_LIST_SQL,
  SPENDING_SCHEMA_STATEMENTS,
} from "@/lib/server/spendingSql";

// The owner's spending cards and amounts. Talks only to the database.

export type SpendingCardService = {
  list(): Promise<{ cards: SpendingCard[] }>;
  add(body: unknown): Promise<{ card: SpendingCard } | { problem: CardProblem | "invalid" }>;
  change(id: unknown, body: unknown): Promise<{ card: SpendingCard } | { problem: CardProblem | "invalid" | "not-found" }>;
  remove(id: unknown): Promise<"deleted" | "invalid" | "not-found">;
};

const CARDS_KEY = "spending_cards";
const AMOUNTS_KEY = "spending_amounts";
const OFFSETS_KEY = "spending_offsets";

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
  return typeof error === "object" && error !== null && "code" in error && error.code === code;
}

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

// What the two services need from storage; one implementation per backend.
type SpendingStore = {
  // Runs a read-check-write one at a time on the stand-in; the database needs no queue.
  exclusive<T>(work: () => Promise<T>): Promise<T>;
  readCards(): Promise<SpendingCard[]>;
  insertCard(card: SpendingCard): Promise<{ card: SpendingCard } | { problem: "duplicate" }>;
  renameCard(id: string, name: string): Promise<{ card: SpendingCard } | { problem: "duplicate" | "not-found" }>;
  deleteCardWithAmounts(id: string): Promise<boolean>;
  readAmounts(first: string, last: string): Promise<SpendingAmount[]>;
  saveAmount(source: string, month: string, cents: number): Promise<{ ok: true } | { problem: "card-not-found" }>;
  readOffsets(): Promise<SpendingOffset[]>;
  insertOffset(offset: StoredOffset): Promise<{ ok: true } | { problem: "card-not-found" }>;
  updateOffset(offset: StoredOffset): Promise<{ ok: true } | { problem: "card-not-found" | "not-found" }>;
  deleteOffset(id: string): Promise<boolean>;
};

type StoredOffset = { id: string; note: string; source: string; month: string; cents: number };

function standInOffsets(stored: unknown[]): StoredOffset[] {
  const offsets: StoredOffset[] = [];
  for (const element of stored) {
    if (!isObject(element)) continue;
    const { id, note, source, month, cents } = element;
    if (
      typeof id === "string" &&
      typeof note === "string" &&
      typeof source === "string" &&
      typeof month === "string" &&
      typeof cents === "number"
    ) {
      offsets.push({ id, note, source, month, cents });
    }
  }
  return offsets;
}

function shownOffset(offset: StoredOffset): SpendingOffset {
  return { id: offset.id, note: offset.note, amount: offset.cents / 100, source: offset.source, month: offset.month };
}

function standInStore(path: string): SpendingStore {
  const readCards = async () => standInCards(await readStandInList(path, CARDS_KEY)).map(shown);
  return {
    exclusive: (work) => serialise(work),
    readCards,

    async insertCard(card) {
      const stored = standInCards(await readStandInList(path, CARDS_KEY));
      await writeStandInList(path, CARDS_KEY, [...stored, { ...card, key: tagKey(card.name) }]);
      return { card };
    },

    async renameCard(id, name) {
      const stored = standInCards(await readStandInList(path, CARDS_KEY));
      const current = stored.find((card) => card.id === id);
      if (current === undefined) return { problem: "not-found" };
      const key = tagKey(name);
      await writeStandInList(
        path,
        CARDS_KEY,
        stored.map((card) => (card.id === id ? { ...card, name, key } : card)),
      );
      return { card: { id, name, currency: current.currency } };
    },

    async deleteCardWithAmounts(id) {
      const stored = standInCards(await readStandInList(path, CARDS_KEY));
      if (!stored.some((card) => card.id === id)) return false;
      const amounts = await readStandInList(path, AMOUNTS_KEY);
      const offsets = await readStandInList(path, OFFSETS_KEY);
      await writeStandInLists(path, {
        [CARDS_KEY]: stored.filter((card) => card.id !== id),
        [AMOUNTS_KEY]: amounts.filter((element) => !(isObject(element) && element.source === id)),
        [OFFSETS_KEY]: offsets.filter((element) => !(isObject(element) && element.source === id)),
      });
      return true;
    },

    async readAmounts(first, last) {
      const ids = new Set((await readCards()).map((card) => card.id));
      return standInAmounts(await readStandInList(path, AMOUNTS_KEY))
        .filter((a) => a.month >= first && a.month <= last && (a.source === CASH_SOURCE || ids.has(a.source)))
        .sort((a, b) => a.month.localeCompare(b.month))
        .map((a) => shownAmount(a.source, a.month, a.cents));
    },

    async saveAmount(source, month, cents) {
      if (source !== CASH_SOURCE && !(await readCards()).some((card) => card.id === source)) {
        return { problem: "card-not-found" };
      }
      const stored = standInAmounts(await readStandInList(path, AMOUNTS_KEY));
      const kept = stored.filter((a) => !(a.source === source && a.month === month));
      await writeStandInList(path, AMOUNTS_KEY, [...kept, { source, month, cents }]);
      return { ok: true };
    },

    async readOffsets() {
      const ids = new Set((await readCards()).map((card) => card.id));
      return standInOffsets(await readStandInList(path, OFFSETS_KEY))
        .filter((o) => o.source === CASH_SOURCE || ids.has(o.source))
        .map(shownOffset);
    },

    async insertOffset(offset) {
      if (offset.source !== CASH_SOURCE && !(await readCards()).some((card) => card.id === offset.source)) {
        return { problem: "card-not-found" };
      }
      const stored = standInOffsets(await readStandInList(path, OFFSETS_KEY));
      await writeStandInList(path, OFFSETS_KEY, [...stored, offset]);
      return { ok: true };
    },

    async updateOffset(offset) {
      const stored = standInOffsets(await readStandInList(path, OFFSETS_KEY));
      if (!stored.some((o) => o.id === offset.id)) return { problem: "not-found" };
      if (offset.source !== CASH_SOURCE && !(await readCards()).some((card) => card.id === offset.source)) {
        return { problem: "card-not-found" };
      }
      await writeStandInList(
        path,
        OFFSETS_KEY,
        stored.map((o) => (o.id === offset.id ? offset : o)),
      );
      return { ok: true };
    },

    async deleteOffset(id) {
      const stored = standInOffsets(await readStandInList(path, OFFSETS_KEY));
      if (!stored.some((o) => o.id === id)) return false;
      await writeStandInList(
        path,
        OFFSETS_KEY,
        stored.filter((o) => o.id !== id),
      );
      return true;
    },
  };
}

function sqlStore(setting: Parameters<typeof clientFor>[0]): SpendingStore {
  const readCards = async () => {
    const rows = await clientFor(setting).unsafe<SpendingCard[]>(SPENDING_CARDS_LIST_SQL);
    return [...rows].map(shown);
  };
  return {
    exclusive: (work) => work(),
    readCards,

    async insertCard(card) {
      try {
        const rows = await clientFor(setting).unsafe<SpendingCard[]>(SPENDING_CARD_INSERT_SQL, [
          card.id,
          card.name,
          tagKey(card.name),
          card.currency,
        ]);
        return { card: shown(rows[0]) };
      } catch (error) {
        if (isCode(error, "23505")) return { problem: "duplicate" };
        throw error;
      }
    },

    async renameCard(id, name) {
      try {
        const rows = await clientFor(setting).unsafe<SpendingCard[]>(SPENDING_CARD_UPDATE_SQL, [
          id,
          name,
          tagKey(name),
        ]);
        if (rows.length === 0) return { problem: "not-found" };
        return { card: shown(rows[0]) };
      } catch (error) {
        if (isCode(error, "23505")) return { problem: "duplicate" };
        throw error;
      }
    },

    // The database removes the card's amounts with it (on delete cascade).
    async deleteCardWithAmounts(id) {
      const rows = await clientFor(setting).unsafe<{ id: string }[]>(SPENDING_CARD_DELETE_SQL, [id]);
      return rows.length > 0;
    },

    async readAmounts(first, last) {
      const rows = await clientFor(setting).unsafe<{ source: string; month: string; cents: string }[]>(
        SPENDING_AMOUNTS_LIST_SQL,
        [first, last],
      );
      return [...rows].map((row) => shownAmount(row.source, row.month, Number(row.cents)));
    },

    async saveAmount(source, month, cents) {
      try {
        await clientFor(setting).unsafe(SPENDING_AMOUNT_UPSERT_SQL, [
          source === CASH_SOURCE ? null : source,
          month,
          String(cents),
        ]);
      } catch (error) {
        if (isCode(error, "23503")) return { problem: "card-not-found" };
        throw error;
      }
      return { ok: true };
    },

    async readOffsets() {
      const rows = await clientFor(setting).unsafe<{ id: string; note: string; source: string; month: string; cents: string }[]>(
        SPENDING_OFFSETS_LIST_SQL,
      );
      return [...rows].map((row) => shownOffset({ ...row, cents: Number(row.cents) }));
    },

    async insertOffset(offset) {
      try {
        await clientFor(setting).unsafe(SPENDING_OFFSET_INSERT_SQL, [
          offset.id,
          offset.source === CASH_SOURCE ? null : offset.source,
          offset.note,
          offset.month,
          String(offset.cents),
        ]);
      } catch (error) {
        if (isCode(error, "23503")) return { problem: "card-not-found" };
        throw error;
      }
      return { ok: true };
    },

    async updateOffset(offset) {
      try {
        const rows = await clientFor(setting).unsafe<{ id: string }[]>(SPENDING_OFFSET_UPDATE_SQL, [
          offset.id,
          offset.source === CASH_SOURCE ? null : offset.source,
          offset.note,
          offset.month,
          String(offset.cents),
        ]);
        if (rows.length === 0) return { problem: "not-found" };
      } catch (error) {
        if (isCode(error, "23503")) return { problem: "card-not-found" };
        throw error;
      }
      return { ok: true };
    },

    async deleteOffset(id) {
      const rows = await clientFor(setting).unsafe<{ id: string }[]>(SPENDING_OFFSET_DELETE_SQL, [id]);
      return rows.length > 0;
    },
  };
}

// Picks the implementation once per call: a stand-in path is the stand-in.
const runStore = <T>(mode: "read" | "write", work: (store: SpendingStore) => Promise<T>): Promise<T> =>
  run(mode, (setting, path) => work(path !== null ? standInStore(path) : sqlStore(setting)));

export function createSpendingCardService(): SpendingCardService {
  return {
    async list() {
      return runStore("read", async (store) => ({ cards: await store.readCards() }));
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
      return runStore("write", (store) =>
        store.exclusive(async () => {
          const checked = checkCard({ name, currency }, await store.readCards());
          if (!checked.ok) return { problem: checked.problem };
          return store.insertCard({ id: randomUUID(), name: checked.name, currency: checked.currency });
        }),
      );
    },

    async change(id, body) {
      const cardId = checkedId(id);
      if (cardId === null || !isObject(body) || !hasOnlyKeys(body, ["name"]) || typeof body.name !== "string") {
        return { problem: "invalid" };
      }
      const name = body.name;
      return runStore("write", (store) =>
        store.exclusive(async () => {
          const current = await store.readCards();
          if (!current.some((card) => card.id === cardId)) return { problem: "not-found" as const };
          const checked = checkCardRename(name, current, cardId);
          if (!checked.ok) return { problem: checked.problem };
          return store.renameCard(cardId, checked.name);
        }),
      );
    },

    async remove(id) {
      const cardId = checkedId(id);
      if (cardId === null) return "invalid";
      return runStore("write", (store) =>
        store.exclusive(async () => ((await store.deleteCardWithAmounts(cardId)) ? ("deleted" as const) : ("not-found" as const))),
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
      return runStore("read", async (store) => ({ amounts: await store.readAmounts(`${value}-01`, `${value}-12`) }));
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
      return runStore("write", (store) =>
        store.exclusive(async () => {
          const saved = await store.saveAmount(source, month, cents);
          if ("problem" in saved) return { problem: saved.problem };
          return { amount: shownAmount(source, month, cents) };
        }),
      );
    },
  };
}

export type SpendingOffsetService = {
  list(): Promise<{ offsets: SpendingOffset[] }>;
  add(body: unknown): Promise<{ offset: SpendingOffset } | { problem: OffsetProblem | "invalid" | "card-not-found" }>;
  change(
    id: unknown,
    body: unknown,
  ): Promise<{ offset: SpendingOffset } | { problem: OffsetProblem | "invalid" | "card-not-found" | "not-found" }>;
  remove(id: unknown): Promise<"deleted" | "invalid" | "not-found">;
};

// A body of exactly the four keys, each a string except the amount; the amount and the rest are checked by checkOffset.
function offsetBody(body: unknown): { note: string; amount: unknown; source: string; month: string } | null {
  if (
    !isObject(body) ||
    !hasOnlyKeys(body, ["note", "amount", "source", "month"]) ||
    !("note" in body) ||
    !("amount" in body) ||
    !("source" in body) ||
    !("month" in body) ||
    typeof body.note !== "string" ||
    typeof body.source !== "string" ||
    typeof body.month !== "string" ||
    (body.source !== CASH_SOURCE && !LIST_ID_PATTERN.test(body.source))
  ) {
    return null;
  }
  return { note: body.note, amount: body.amount, source: body.source, month: body.month };
}

export function createSpendingOffsetService(): SpendingOffsetService {
  return {
    async list() {
      return runStore("read", async (store) => ({ offsets: await store.readOffsets() }));
    },

    async add(body) {
      const given = offsetBody(body);
      if (given === null) return { problem: "invalid" };
      const checked = checkOffset(given);
      if (!checked.ok) return { problem: checked.problem };
      const { note, cents, source, month } = checked.offset;
      const id = randomUUID();
      return runStore("write", (store) =>
        store.exclusive(async () => {
          const saved = await store.insertOffset({ id, note, source, month, cents });
          if ("problem" in saved) return { problem: saved.problem };
          return { offset: shownOffset({ id, note, source, month, cents }) };
        }),
      );
    },

    async change(id, body) {
      const offsetId = checkedId(id);
      const given = offsetBody(body);
      if (offsetId === null || given === null) return { problem: "invalid" };
      const checked = checkOffset(given);
      if (!checked.ok) return { problem: checked.problem };
      const { note, cents, source, month } = checked.offset;
      return runStore("write", (store) =>
        store.exclusive(async () => {
          // An unknown id is not-found before a deleted card is card-not-found: the stand-in tests the id
          // before the card, and the SQL update of an unknown id returns no row and raises no foreign-key error.
          const saved = await store.updateOffset({ id: offsetId, note, source, month, cents });
          if ("problem" in saved) return { problem: saved.problem };
          return { offset: shownOffset({ id: offsetId, note, source, month, cents }) };
        }),
      );
    },

    async remove(id) {
      const offsetId = checkedId(id);
      if (offsetId === null) return "invalid";
      return runStore("write", (store) =>
        store.exclusive(async () => ((await store.deleteOffset(offsetId)) ? ("deleted" as const) : ("not-found" as const))),
      );
    },
  };
}
