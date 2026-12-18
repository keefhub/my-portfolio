import { goneOn, type ApproveStore } from "./assistantApproveCore";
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

async function defaultOffsetStore(): Promise<SpendingStore> {
  return (await import("./spendingClient")).createHttpSpendingStore();
}

function offsetInput(content: OffsetContent): { note: string; amount: number; source: string; month: string } {
  return { note: content.note.trim(), amount: content.amount, source: content.source, month: content.month };
}

export function offsetApprove(store?: OffsetStoreLike): SectionApprove<OffsetContent> {
  const used = async (): Promise<OffsetStoreLike> => store ?? defaultOffsetStore();
  const approveStore: ApproveStore<OffsetContent> = {
    load: async () =>
      (await (await used()).listOffsets()).map((offset) => ({
        id: offset.id,
        content: { note: offset.note, amount: offset.amount, source: offset.source, sourceLabel: "", currency: null, month: offset.month },
      })),
    add: async (content) => (await goneOn(["SpendingOffsetGone", "SpendingOffsetCardGone"], async () => (await used()).addOffset(offsetInput(content)))).id,
    change: async (id, content) => {
      await goneOn(["SpendingOffsetGone", "SpendingOffsetCardGone"], async () => (await used()).changeOffset(id, offsetInput(content)));
    },
    remove: async (id) => goneOn(["SpendingOffsetGone", "SpendingOffsetCardGone"], async () => (await used()).removeOffset(id)),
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
