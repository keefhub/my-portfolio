import { approveEdit, type ApproveStore, type EditResult } from "./assistantApproveCore";
import type { SectionApprove } from "./assistantSectionApprove";
import { checkTagName } from "./taskTags";
import type { SubscriptionTagsStore } from "./subscriptionTagsClient";
import { checkCard, checkSpendingEntry } from "./spending";
import { checkOffset } from "./spendingOffsets";
import { checkIncome, type Income } from "./subscriptionIncome";
import type { SubscriptionIncomeStore } from "./subscriptionIncomeClient";
import type { SpendingStore } from "./spendingClient";

// How the assistant saves a tag and a subscription's tag: the tags route's own client store, read as the approve core reads
// a store. Relative imports only; the client is loaded by import() on first use, as it is only loadable in the browser build.

// The tags route the store talks to.
export const TAGS_ENDPOINT = "/api/admin/subscriptions/tags/";

export type TagContent = { name: string };

export type TagStoreLike = Pick<SubscriptionTagsStore, "list" | "add" | "rename" | "remove">;
export type TagSetterLike = Pick<SubscriptionTagsStore, "list" | "setForSubscription">;
export type TagSetter = {
  set(subscriptionId: string, tagId: string | null): Promise<void>;
  list(): Promise<Awaited<ReturnType<SubscriptionTagsStore["list"]>>>;
};

async function defaultStore(): Promise<SubscriptionTagsStore> {
  return (await import("./subscriptionTagsClient")).createHttpSubscriptionTagsStore();
}

// The route answering "the tag is not there" is a gone record to the approve core.
async function orGone<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof Error && error.name === "SubscriptionTagGone") throw Object.assign(new Error("The tag is gone."), { code: "gone" });
    throw error;
  }
}

export function tagApprove(store?: TagStoreLike): SectionApprove<TagContent> {
  const used = async (): Promise<TagStoreLike> => store ?? defaultStore();
  const approveStore: ApproveStore<TagContent> = {
    load: async () => (await (await used()).list()).tags.map((tag) => ({ id: tag.id, content: { name: tag.name } })),
    add: async (content) => (await (await used()).add(content.name.trim())).id,
    change: async (id, content) => {
      await orGone(async () => (await used()).rename(id, content.name.trim()));
    },
    remove: async (id) => orGone(async () => (await used()).remove(id)),
  };
  return {
    store: approveStore,
    // The stored name is compared exactly: a rename of the capitals only is a change.
    same: (stored, before) => stored.name === before.name,
    // The name is checked again before anything is sent; uniqueness is the route's.
    saveable: (content) => checkTagName(content.name, []).ok,
  };
}

export function subscriptionTagSetter(store?: TagSetterLike): TagSetter {
  const used = async (): Promise<TagSetterLike> => store ?? defaultStore();
  return {
    set: async (subscriptionId, tagId) => {
      await (await used()).setForSubscription(subscriptionId, tagId);
    },
    list: async () => (await used()).list(),
  };
}

// The cards route the card store talks to.
export const CARDS_ENDPOINT = "/api/admin/subscriptions/cards/";

export type CardContent = { name: string; currency: string };
export type CardStoreLike = Pick<SpendingStore, "list" | "addCard" | "renameCard" | "removeCard">;

async function defaultCardStore(): Promise<SpendingStore> {
  return (await import("./spendingClient")).createHttpSpendingStore();
}

// The route answering "the card is not there" is a gone record to the approve core.
async function cardOrGone<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof Error && error.name === "SpendingCardGone") throw Object.assign(new Error("The card is gone."), { code: "gone" });
    throw error;
  }
}

export function cardApprove(store?: CardStoreLike): SectionApprove<CardContent> {
  const used = async (): Promise<CardStoreLike> => store ?? defaultCardStore();
  const approveStore: ApproveStore<CardContent> = {
    load: async () => (await (await used()).list()).map((card) => ({ id: card.id, content: { name: card.name, currency: card.currency } })),
    add: async (content) => (await (await used()).addCard(content.name.trim(), content.currency)).id,
    // A rename sends the name only: a card's currency never changes.
    change: async (id, content) => {
      await cardOrGone(async () => (await used()).renameCard(id, content.name.trim()));
    },
    remove: async (id) => cardOrGone(async () => (await used()).removeCard(id)),
  };
  return {
    store: approveStore,
    // The stored name and currency are compared exactly: a rename of the capitals only is a change.
    same: (stored, before) => stored.name === before.name && stored.currency === before.currency,
    // The card is checked again before anything is sent; uniqueness is the route's.
    saveable: (content) => checkCard(content, []).ok,
  };
}

// The income: one record, saved through the income route's client store.
export type IncomeEditSave = { before: Income | null; after: { amount: number; currency: string } };
export type IncomeStoreLike = Pick<SubscriptionIncomeStore, "read" | "save">;

const INCOME_ID = "income";

async function defaultIncomeStore(): Promise<SubscriptionIncomeStore> {
  return (await import("./subscriptionIncomeClient")).createHttpSubscriptionIncomeStore();
}

export function approveIncome(edit: IncomeEditSave, store?: IncomeStoreLike): Promise<EditResult> {
  const used = async (): Promise<IncomeStoreLike> => store ?? defaultIncomeStore();
  const approveStore: ApproveStore<Income | null, { amount: number; currency: string }> = {
    load: async () => [{ id: INCOME_ID, content: await (await used()).read() }],
    add: async () => INCOME_ID,
    change: async (_id, content) => {
      await (await used()).save(content.amount, content.currency);
    },
    remove: async () => undefined,
  };
  // The new value is checked again before anything is sent.
  if (!checkIncome(edit.after).ok) return Promise.resolve({ ok: false, kind: "not-saved" });
  const same = (stored: Income | null, before: Income | null): boolean =>
    stored === null || before === null
      ? stored === before
      : stored.amount === before.amount && stored.currency === before.currency;
  return approveEdit(approveStore, INCOME_ID, edit.before, edit.after, same);
}

// A card's or Cash's amount for one month: keyed by the source and the month.
export type SpendEditSave = { source: string; month: string; before: number | null; after: number };
export type SpendingAmountStoreLike = Pick<SpendingStore, "listAmounts" | "saveAmount">;

export function approveSpending(edit: SpendEditSave, store?: SpendingAmountStoreLike): Promise<EditResult> {
  const used = async (): Promise<SpendingAmountStoreLike> => store ?? defaultCardStore();
  const id = `${edit.source}:${edit.month}`;
  const approveStore: ApproveStore<number | null, number> = {
    load: async () => {
      const year = Number(edit.month.slice(0, 4));
      const amounts = await (await used()).listAmounts(year);
      const found = amounts.find((entry) => entry.source === edit.source && entry.month === edit.month);
      return [{ id, content: found === undefined ? null : found.amount }];
    },
    add: async () => id,
    change: async (_id, amount) => {
      try {
        await (await used()).saveAmount({ source: edit.source, month: edit.month, amount });
      } catch (error) {
        if (error instanceof Error && error.name === "SpendingAmountCardGone") throw Object.assign(new Error("The card is gone."), { code: "gone" });
        throw error;
      }
    },
    remove: async () => undefined,
  };
  if (!checkSpendingEntry({ source: edit.source, month: edit.month, amount: edit.after }).ok) {
    return Promise.resolve({ ok: false, kind: "not-saved" });
  }
  return approveEdit(approveStore, id, edit.before, edit.after, (stored, before) => stored === before);
}

// The repayments route the repayment store talks to.
export const OFFSETS_ENDPOINT = "/api/admin/subscriptions/spending-offsets/";

// The saved repayment is note, amount, source and month; sourceLabel and currency are for display only and never saved.
export type OffsetContent = { note: string; amount: number; source: string; sourceLabel: string; currency: string | null; month: string };
export type OffsetStoreLike = Pick<SpendingStore, "listOffsets" | "addOffset" | "changeOffset" | "removeOffset">;

// The route answering "the repayment is not there" or "the card is not there" is a gone record to the approve core.
async function offsetOrGone<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof Error && (error.name === "SpendingOffsetGone" || error.name === "SpendingOffsetCardGone")) {
      throw Object.assign(new Error("The repayment is gone."), { code: "gone" });
    }
    throw error;
  }
}

function offsetInput(content: OffsetContent): { note: string; amount: number; source: string; month: string } {
  return { note: content.note.trim(), amount: content.amount, source: content.source, month: content.month };
}

export function offsetApprove(store?: OffsetStoreLike): SectionApprove<OffsetContent> {
  const used = async (): Promise<OffsetStoreLike> => store ?? defaultCardStore();
  const approveStore: ApproveStore<OffsetContent> = {
    load: async () =>
      (await (await used()).listOffsets()).map((offset) => ({
        id: offset.id,
        content: { note: offset.note, amount: offset.amount, source: offset.source, sourceLabel: "", currency: null, month: offset.month },
      })),
    add: async (content) => (await offsetOrGone(async () => (await used()).addOffset(offsetInput(content)))).id,
    change: async (id, content) => {
      await offsetOrGone(async () => (await used()).changeOffset(id, offsetInput(content)));
    },
    remove: async (id) => offsetOrGone(async () => (await used()).removeOffset(id)),
  };
  return {
    store: approveStore,
    // Note, amount, source and month are compared exactly.
    same: (stored, before) =>
      stored.note === before.note && stored.amount === before.amount && stored.source === before.source && stored.month === before.month,
    // The values are checked again before anything is sent.
    saveable: (content) => checkOffset(content).ok,
  };
}
