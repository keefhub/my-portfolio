import {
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
import { monthlyCents } from "./subscriptionTotals";
import {
  incomeNotes,
  LEFT_OVER_LABEL,
  SLICE_COLOURS,
  sliceLine,
  totalLine,
  withLeftOver,
  type PlainIncome,
  type SpendingNote,
} from "./budgetSlices";

export { LEFT_OVER_LABEL };

export type TagSliceKind = "tag" | "untagged" | "left-over";
/** A slice of the tag pie (spend by tag); the month pie has its own `PieSlice` in `spendingFigures.ts`. */
export type TagSlice = {
  kind: TagSliceKind;
  id: string | null;
  name: string;
  cents: number;
  share: number;
  /** Position of a tag in the full sorted tag list; keeps its colour steady. 0 for other kinds. */
  tagIndex: number;
};
export type BudgetInput = {
  subscriptions: readonly Subscription[] | null;
  tags: readonly SubscriptionTag[] | null;
  links: readonly SubscriptionTagLink[];
  income: PlainIncome;
};
export type Budget =
  | { kind: "failed" }
  | { kind: "chart"; currency: SubscriptionCurrency | null; slices: TagSlice[]; totalCents: number; notes: SpendingNote[] };

export const SLICE_KINDS: Record<TagSliceKind, { label(slice: TagSlice): string; colour(slice: TagSlice): string }> = {
  tag: {
    label: (slice) => slice.name,
    colour: (slice) => SLICE_COLOURS.tag(slice.tagIndex),
  },
  untagged: {
    label: (slice) => slice.name,
    colour: () => SLICE_COLOURS.cash,
  },
  "left-over": {
    label: () => LEFT_OVER_LABEL,
    colour: () => SLICE_COLOURS.leftOver,
  },
};

export function tagSliceText(slice: TagSlice, currency: string): string {
  return sliceLine({ name: SLICE_KINDS[slice.kind].label(slice), cents: slice.cents, share: slice.share }, currency);
}

/** The colour of a tag pie slice; the month and year charts use `sliceColour` of `budgetSlices.ts`. */
export function tagSliceColour(slice: TagSlice): string {
  return SLICE_KINDS[slice.kind].colour(slice);
}

/** The tag pie's "Total:" line; the month pie has its own `totalText` in `spendingFigures.ts`. */
export function tagTotalText(currency: string, cents: number): string {
  return totalLine("Total:", currency, cents);
}

export const BUDGET_TEXTS = {
  title: "Spend by tag",
  slicesLabel: "Spend by tag slices",
  pieLabel: "Pie chart of monthly spend by tag",
  failed: "The chart could not be loaded.",
  chartLoading: "Loading chart…",
} as const;

export const BUDGET_FAILED: Budget = { kind: "failed" };

function tagChartCurrency(subscriptions: readonly Subscription[], income: PlainIncome): SubscriptionCurrency | null {
  if (income.state === "set") return income.currency;
  return SUBSCRIPTION_CURRENCIES.find((c) => subscriptions.some((s) => s.currency === c)) ?? null;
}

type SliceDraft = Omit<TagSlice, "share">;

function spendSlices(
  inChart: readonly Subscription[],
  tags: readonly SubscriptionTag[],
  links: readonly SubscriptionTagLink[],
): SliceDraft[] {
  const groups = new Map<string | null, Subscription[]>();
  for (const sub of inChart) {
    const id = tagOfSubscription(sub.id, tags, links)?.id ?? null;
    const group = groups.get(id);
    if (group) group.push(sub);
    else groups.set(id, [sub]);
  }
  const drafts: SliceDraft[] = [];
  sortTags(tags).forEach((tag, tagIndex) => {
    const group = groups.get(tag.id);
    if (!group) return;
    const cents = monthlyCents(group);
    if (cents > 0) drafts.push({ kind: "tag", id: tag.id, name: tag.name, cents, tagIndex });
  });
  const untagged = groups.get(null);
  if (untagged) {
    const cents = monthlyCents(untagged);
    if (cents > 0) {
      drafts.push({ kind: "untagged", id: null, name: SUBSCRIPTION_TAG_MESSAGES.untagged, cents, tagIndex: 0 });
    }
  }
  return drafts;
}

export function buildBudget(input: BudgetInput): Budget {
  const { subscriptions, tags, links, income } = input;
  if (subscriptions === null || tags === null) return BUDGET_FAILED;

  const currency = tagChartCurrency(subscriptions, income);
  const inChart = subscriptions.filter((s) => s.currency === currency);
  const spendCents = monthlyCents(inChart);
  const { items, totalCents } = withLeftOver(spendSlices(inChart, tags, links), income, spendCents, (cents) => ({
    kind: "left-over" as const,
    id: null,
    name: LEFT_OVER_LABEL,
    cents,
    tagIndex: 0,
  }));
  const slices = items.map(({ share, ...d }) => ({ ...d, share: share ?? 0 }));

  const notes: SpendingNote[] = incomeNotes(income, currency ?? "SGD", spendCents);
  if (slices.length === 0) notes.push({ kind: "nothing-to-chart" });
  const others = subscriptions.filter((s) => s.currency !== currency);
  if (others.length > 0) {
    notes.push({ kind: "not-in-chart", items: others.map((s) => ({ name: s.name, currency: s.currency })) });
  }
  return { kind: "chart", currency, slices, totalCents, notes };
}
