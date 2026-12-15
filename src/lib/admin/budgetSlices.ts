import { amountText, type SubscriptionCurrency } from "./subscriptions";

// The one home of what the tag pie, the month pie and the year bars share: slice colours, note texts and
// the slice, row, share and total texts. Plain data and text only; no data access.

export type SpendingSourceKind = "subscriptions" | "card" | "cash" | "left-over";

export type SpendingNote =
  | { kind: "income-not-set" }
  | { kind: "income-unreadable" }
  | { kind: "over-income"; currency: SubscriptionCurrency; cents: number }
  | { kind: "not-included"; name: string; currency: SubscriptionCurrency }
  | { kind: "nothing-to-show" }
  | { kind: "nothing-to-show-year" }
  | { kind: "spending-unreadable" };

export const LEFT_OVER_LABEL = "Left over";

const TAG_COLOURS = [
  "var(--tag-1)",
  "var(--tag-2)",
  "var(--tag-3)",
  "var(--tag-4)",
  "var(--tag-5)",
  "var(--tag-6)",
  "var(--tag-7)",
  "var(--tag-8)",
] as const;

/** The colour tokens every chart draws from. */
export const SLICE_COLOURS = {
  subscriptions: "var(--accent-secondary)",
  cash: "var(--muted-soft)",
  leftOver: "var(--accent-primary)",
  tag: (index: number): string => TAG_COLOURS[index % TAG_COLOURS.length],
} as const;

export const SOURCE_KINDS: Record<SpendingSourceKind, { colour(slice: { cardIndex: number }): string }> = {
  subscriptions: { colour: () => SLICE_COLOURS.subscriptions },
  card: { colour: (s) => SLICE_COLOURS.tag(s.cardIndex) },
  cash: { colour: () => SLICE_COLOURS.cash },
  "left-over": { colour: () => SLICE_COLOURS.leftOver },
};

export function sliceColour(slice: { kind: SpendingSourceKind; cardIndex: number }): string {
  return SOURCE_KINDS[slice.kind].colour(slice);
}

export const NOTE_TEXTS = {
  incomeNotSet: "Income is not set",
  incomeUnreadable: "Left over is not shown because your income could not be loaded",
  overIncome: (currency: string, cents: number): string => `Spending is ${amountText(currency, cents)} over your income`,
} as const;

export const SPENDING_NOTES: {
  [K in SpendingNote["kind"]]: (note: Extract<SpendingNote, { kind: K }>) => string;
} = {
  "income-not-set": () => NOTE_TEXTS.incomeNotSet,
  "income-unreadable": () => NOTE_TEXTS.incomeUnreadable,
  "over-income": (n) => NOTE_TEXTS.overIncome(n.currency, n.cents),
  "not-included": (n) => `${n.name} is not included because it is not in ${n.currency}`,
  "nothing-to-show": () => "Nothing to show for this month",
  "nothing-to-show-year": () => "Nothing to show for this year",
  "spending-unreadable": () => "The spending could not be loaded.",
};

export function noteText(note: SpendingNote): string {
  switch (note.kind) {
    case "income-not-set":
      return SPENDING_NOTES[note.kind](note);
    case "income-unreadable":
      return SPENDING_NOTES[note.kind](note);
    case "over-income":
      return SPENDING_NOTES[note.kind](note);
    case "not-included":
      return SPENDING_NOTES[note.kind](note);
    case "nothing-to-show":
      return SPENDING_NOTES[note.kind](note);
    case "nothing-to-show-year":
      return SPENDING_NOTES[note.kind](note);
    case "spending-unreadable":
      return SPENDING_NOTES[note.kind](note);
  }
}

/** One note for each card and subscription whose currency is not the chart's: cards first, then subscriptions. */
export function notIncludedNotes(
  cards: readonly { name: string; currency: SubscriptionCurrency }[],
  subscriptions: readonly { name: string; currency: SubscriptionCurrency }[],
  currency: SubscriptionCurrency,
): SpendingNote[] {
  const notes: SpendingNote[] = [];
  for (const card of cards) {
    if (card.currency !== currency) notes.push({ kind: "not-included", name: card.name, currency });
  }
  for (const sub of subscriptions) {
    if (sub.currency !== currency) notes.push({ kind: "not-included", name: sub.name, currency });
  }
  return notes;
}

/** `<label>: <amount> (<share>%)`, or `<label>: Not recorded` when there is no amount. */
export function sliceLine(
  row: { label: string; cents: number | null; share: number | null },
  currency: string,
): string {
  if (row.cents === null) return `${row.label}: Not recorded`;
  return `${row.label}: ${amountText(currency, row.cents)} (${row.share}%)`;
}

export function totalLine(prefix: string, currency: string, cents: number): string {
  return `${prefix} ${amountText(currency, cents)}`;
}
