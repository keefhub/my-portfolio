import { approveEdit, goneOn, usedStore, type ApproveStore, type EditResult } from "./assistantApproveCore";
import { checkSpendingEntry } from "./spending";
import { checkIncome, type Income } from "./subscriptionIncome";
import type { SubscriptionIncomeStore } from "./subscriptionIncomeClient";
import type { SpendingStore } from "./spendingClient";

// The browser save paths of the monthly income and of a card's or Cash's amount for a month, read as the approve core reads a store.
// Relative imports only; the client is loaded by import() on first use, as it is only loadable in the browser build.

// The income: one record, saved through the income route's client store.
export type IncomeEditSave = { before: Income | null; after: { amount: number; currency: string } };
export type IncomeStoreLike = Pick<SubscriptionIncomeStore, "read" | "save">;

const INCOME_ID = "income";

async function defaultIncomeStore(): Promise<SubscriptionIncomeStore> {
  return (await import("./subscriptionIncomeClient")).createHttpSubscriptionIncomeStore();
}

export function approveIncome(edit: IncomeEditSave, store?: IncomeStoreLike): Promise<EditResult> {
  const used = usedStore<IncomeStoreLike>(store, defaultIncomeStore);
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

// The one loader of the spending client, shared by the amount, card and repayment approve paths.
export async function loadSpendingClient(): Promise<SpendingStore> {
  return (await import("./spendingClient")).createHttpSpendingStore();
}

export function approveSpending(edit: SpendEditSave, store?: SpendingAmountStoreLike): Promise<EditResult> {
  const used = usedStore<SpendingAmountStoreLike>(store, loadSpendingClient);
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
      await goneOn(["SpendingAmountCardGone"], async () => (await used()).saveAmount({ source: edit.source, month: edit.month, amount }));
    },
    remove: async () => undefined,
  };
  if (!checkSpendingEntry({ source: edit.source, month: edit.month, amount: edit.after }).ok) {
    return Promise.resolve({ ok: false, kind: "not-saved" });
  }
  return approveEdit(approveStore, id, edit.before, edit.after, (stored, before) => stored === before);
}
