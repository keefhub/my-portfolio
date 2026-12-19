import { approveStoreFrom, usedStore } from "./assistantApproveCore";
import { loadSpendingClient } from "./assistantMoneyApprove";
import type { SectionApprove } from "./assistantSectionApprove";
import { checkOffset } from "./spendingOffsets";
import type { SpendingStore } from "./spendingClient";

// The browser save path of the friend repayments, read as the approve core reads a store.
// Relative imports only; the client is loaded by import() on first use, as it is only loadable in the browser build.

// The repayments route the repayment store talks to.
export const OFFSETS_ENDPOINT = "/api/admin/subscriptions/spending-offsets/";

// The saved repayment is note, amount, source and month; sourceLabel and currency are for display only and never saved.
export type OffsetContent = { note: string; amount: number; source: string; sourceLabel: string; currency: string | null; month: string };
export type OffsetStoreLike = Pick<SpendingStore, "listOffsets" | "addOffset" | "changeOffset" | "removeOffset">;

function offsetInput(content: OffsetContent): { note: string; amount: number; source: string; month: string } {
  return { note: content.note.trim(), amount: content.amount, source: content.source, month: content.month };
}

export function offsetApprove(store?: OffsetStoreLike): SectionApprove<OffsetContent> {
  const approveStore = approveStoreFrom<OffsetStoreLike, OffsetContent>(
    usedStore<OffsetStoreLike>(store, loadSpendingClient),
    ["SpendingOffsetGone", "SpendingOffsetCardGone"],
    {
      load: async (client) =>
        (await client.listOffsets()).map((offset) => ({
          id: offset.id,
          content: { note: offset.note, amount: offset.amount, source: offset.source, sourceLabel: "", currency: null, month: offset.month },
        })),
      add: async (client, content) => (await client.addOffset(offsetInput(content))).id,
      change: async (client, id, content) => {
        await client.changeOffset(id, offsetInput(content));
      },
      remove: async (client, id) => client.removeOffset(id),
      goneOnAdd: true,
    },
  );
  return {
    store: approveStore,
    // Note, amount, source and month are compared exactly.
    same: (stored, before) =>
      stored.note === before.note && stored.amount === before.amount && stored.source === before.source && stored.month === before.month,
    // The values are checked again before anything is sent.
    saveable: (content) => checkOffset(content).ok,
  };
}
