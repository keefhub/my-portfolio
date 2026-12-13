import {
  amountText,
  SUBSCRIPTION_CURRENCIES,
  type Subscription,
  type SubscriptionCurrency,
} from "./subscriptions";
import {
  sortTags,
  SUBSCRIPTION_TAG_MESSAGES,
  tagOfSubscription,
  type SubscriptionTag,
  type SubscriptionTagLink,
} from "./subscriptionTags";
import type { Income } from "./subscriptionIncome";
import { monthlyCents } from "./subscriptionTotals";

export type PieSliceKind = "tag" | "untagged" | "left-over";
export type PieSlice = { kind: PieSliceKind; id: string | null; name: string; cents: number; share: number };
export type BudgetNote =
  | { kind: "income-not-set" }
  | { kind: "income-unreadable" }
  | { kind: "over-income"; currency: SubscriptionCurrency; cents: number }
  | { kind: "nothing-to-chart" }
  | { kind: "not-in-chart"; items: { name: string; currency: SubscriptionCurrency }[] };
export type IncomeState =
  | { state: "set"; income: Income }
  | { state: "not-set" }
  | { state: "failed" };
export type BudgetInput = {
  subscriptions: readonly Subscription[] | null;
  tags: readonly SubscriptionTag[] | null;
  links: readonly SubscriptionTagLink[];
  income: IncomeState;
};
export type Budget =
  | { kind: "failed" }
  | { kind: "chart"; currency: SubscriptionCurrency | null; slices: PieSlice[]; totalCents: number; notes: BudgetNote[] };

export const SLICE_KINDS: Record<PieSliceKind, { label(slice: PieSlice): string; colour(index: number): string }> = {
  tag: {
    label: (slice) => slice.name,
    colour: (index) => `var(--tag-${(index % 8) + 1})`,
  },
  untagged: {
    label: (slice) => slice.name,
    colour: () => "var(--muted-soft)",
  },
  "left-over": {
    label: () => "Left over",
    colour: () => "var(--accent-primary)",
  },
};

export const BUDGET_NOTES: { [K in BudgetNote["kind"]]: (note: Extract<BudgetNote, { kind: K }>) => string } = {
  "income-not-set": () => "Income is not set",
  "income-unreadable": () => "Left over is not shown because your income could not be loaded",
  "over-income": (note) => `Spending is ${amountText(note.currency, note.cents)} over your income`,
  "nothing-to-chart": () => "Nothing to chart",
  "not-in-chart": (note) =>
    "Not in this chart: " + note.items.map((item) => `${item.name} (${item.currency})`).join(", "),
};

export function budgetNoteText(note: BudgetNote): string {
  return (BUDGET_NOTES[note.kind] as (n: BudgetNote) => string)(note);
}

export function sliceText(slice: PieSlice, currency: string): string {
  return `${SLICE_KINDS[slice.kind].label(slice)}: ${amountText(currency, slice.cents)} (${slice.share}%)`;
}

export function sliceColour(slice: PieSlice, index: number): string {
  return SLICE_KINDS[slice.kind].colour(index);
}

export function totalText(currency: string, cents: number): string {
  return `Total: ${amountText(currency, cents)}`;
}

export const BUDGET_TEXTS = {
  title: "Spend by tag",
  slicesLabel: "Spend by tag slices",
  pieLabel: "Pie chart of monthly spend by tag",
  failed: "The chart could not be loaded.",
  chartLoading: "Loading chart…",
} as const;

export function buildBudget(input: BudgetInput): Budget {
  const { subscriptions, tags, links, income } = input;
  if (subscriptions === null || tags === null) return { kind: "failed" };

  let currency: SubscriptionCurrency | null = null;
  if (income.state === "set") currency = income.income.currency;
  else {
    currency = SUBSCRIPTION_CURRENCIES.find((c) => subscriptions.some((s) => s.currency === c)) ?? null;
  }

  const inChart = subscriptions.filter((s) => s.currency === currency);
  const groups = new Map<string | null, Subscription[]>();
  for (const sub of inChart) {
    const id = tagOfSubscription(sub.id, tags, links)?.id ?? null;
    const group = groups.get(id);
    if (group) group.push(sub);
    else groups.set(id, [sub]);
  }

  const drafts: Omit<PieSlice, "share">[] = [];
  for (const tag of sortTags(tags)) {
    const group = groups.get(tag.id);
    if (!group) continue;
    const cents = monthlyCents(group);
    if (cents > 0) drafts.push({ kind: "tag", id: tag.id, name: tag.name, cents });
  }
  const untagged = groups.get(null);
  if (untagged) {
    const cents = monthlyCents(untagged);
    if (cents > 0) {
      drafts.push({ kind: "untagged", id: null, name: SUBSCRIPTION_TAG_MESSAGES.untagged, cents });
    }
  }
  const spendCents = monthlyCents(inChart);
  const incomeCents = income.state === "set" ? Math.round(income.income.amount * 100) : 0;
  const hasLeftOver = income.state === "set" && incomeCents - spendCents > 0;
  if (hasLeftOver) drafts.push({ kind: "left-over", id: null, name: "Left over", cents: incomeCents - spendCents });
  const totalCents = hasLeftOver ? incomeCents : drafts.reduce((sum, d) => sum + d.cents, 0);
  const slices: PieSlice[] = drafts.map((d) => ({
    ...d,
    share: Math.round((d.cents * 100) / totalCents),
  }));

  const notes: BudgetNote[] = [];
  if (income.state === "not-set") notes.push({ kind: "income-not-set" });
  if (income.state === "failed") notes.push({ kind: "income-unreadable" });
  if (income.state === "set" && currency !== null && spendCents > incomeCents) {
    notes.push({ kind: "over-income", currency, cents: spendCents - incomeCents });
  }
  if (slices.length === 0) notes.push({ kind: "nothing-to-chart" });
  const others = subscriptions.filter((s) => s.currency !== currency);
  if (others.length > 0) {
    notes.push({
      kind: "not-in-chart",
      items: others.map((s) => ({ name: s.name, currency: s.currency })),
    });
  }
  return { kind: "chart", currency, slices, totalCents, notes };
}
