import { approveStoreFrom, usedStore } from "./assistantApproveCore";
import { loadSpendingClient } from "./assistantMoneyApprove";
import type { SectionApprove } from "./assistantSectionApprove";
import { checkCard } from "./spending";
import type { SpendingStore } from "./spendingClient";

// The browser save path of the spending cards, read as the approve core reads a store.
// Relative imports only; the client is loaded by import() on first use, as it is only loadable in the browser build.

// The cards route the card store talks to.
export const CARDS_ENDPOINT = "/api/admin/subscriptions/cards/";

export type CardContent = { name: string; currency: string };
export type CardStoreLike = Pick<SpendingStore, "list" | "addCard" | "renameCard" | "removeCard">;

export function cardApprove(store?: CardStoreLike): SectionApprove<CardContent> {
  const approveStore = approveStoreFrom<CardStoreLike, CardContent>(usedStore<CardStoreLike>(store, loadSpendingClient), ["SpendingCardGone"], {
    load: async (client) => (await client.list()).map((card) => ({ id: card.id, content: { name: card.name, currency: card.currency } })),
    add: async (client, content) => (await client.addCard(content.name.trim(), content.currency)).id,
    // A rename sends the name only: a card's currency never changes.
    change: async (client, id, content) => {
      await client.renameCard(id, content.name.trim());
    },
    remove: async (client, id) => client.removeCard(id),
  });
  return {
    store: approveStore,
    // The stored name and currency are compared exactly: a rename of the capitals only is a change.
    same: (stored, before) => stored.name === before.name && stored.currency === before.currency,
    // The card is checked again before anything is sent; uniqueness is the route's.
    saveable: (content) => checkCard(content, []).ok,
  };
}
