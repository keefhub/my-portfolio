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
import { incomeCents, type Income } from "./subscriptionIncome";
import { monthlyCents } from "./subscriptionTotals";
import { LEFT_OVER_LABEL, NOTE_TEXTS, SLICE_COLOURS, sliceLine, totalLine } from "./budgetSlices";

export { LEFT_OVER_LABEL };

export type PieSliceKind = "tag" | "untagged" | "left-over";
export type PieSlice = {
  kind: PieSliceKind;
  id: string | null;
  name: string;
  cents: number;
  share: number;
  /** Position of a tag in the full sorted tag list; keeps its colour steady. 0 for other kinds. */
  tagIndex: number;
};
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

export const SLICE_KINDS: Record<PieSliceKind, { label(slice: PieSlice): string; colour(slice: PieSlice): string }> = {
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

export const BUDGET_NOTES: { [K in BudgetNote["kind"]]: (note: Extract<BudgetNote, { kind: K }>) => string } = {
  "income-not-set": () => NOTE_TEXTS.incomeNotSet,
  "income-unreadable": () => NOTE_TEXTS.incomeUnreadable,
  "over-income": (note) => NOTE_TEXTS.overIncome(note.currency, note.cents),
  "nothing-to-chart": () => "Nothing to chart",
  "not-in-chart": (note) =>
    "Not in this chart: " + note.items.map((item) => `${item.name} (${item.currency})`).join(", "),
};

export function budgetNoteText(note: BudgetNote): string {
  switch (note.kind) {
    case "income-not-set":
      return BUDGET_NOTES[note.kind](note);
    case "income-unreadable":
      return BUDGET_NOTES[note.kind](note);
    case "over-income":
      return BUDGET_NOTES[note.kind](note);
    case "nothing-to-chart":
      return BUDGET_NOTES[note.kind](note);
    case "not-in-chart":
      return BUDGET_NOTES[note.kind](note);
  }
}

export function sliceText(slice: PieSlice, currency: string): string {
  return sliceLine({ label: SLICE_KINDS[slice.kind].label(slice), cents: slice.cents, share: slice.share }, currency);
}

export function sliceColour(slice: PieSlice): string {
  return SLICE_KINDS[slice.kind].colour(slice);
}

export function totalText(currency: string, cents: number): string {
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

/** What the section knows about the income load, as the budget needs it. A load still running reads as failed. */
export function incomeStateOf(load: { state: "loading" | "failed" | "not-set" } | { state: "set"; income: Income }): IncomeState {
  if (load.state === "set") return { state: "set", income: load.income };
  return load.state === "not-set" ? { state: "not-set" } : { state: "failed" };
}

function chartCurrency(subscriptions: readonly Subscription[], income: IncomeState): SubscriptionCurrency | null {
  if (income.state === "set") return income.income.currency;
  return SUBSCRIPTION_CURRENCIES.find((c) => subscriptions.some((s) => s.currency === c)) ?? null;
}

type SliceDraft = Omit<PieSlice, "share">;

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

function budgetNotes(args: {
  income: IncomeState;
  currency: SubscriptionCurrency | null;
  spendCents: number;
  incomeCents: number;
  sliceCount: number;
  others: readonly Subscription[];
}): BudgetNote[] {
  const { income, currency, spendCents, others } = args;
  const notes: BudgetNote[] = [];
  if (income.state === "not-set") notes.push({ kind: "income-not-set" });
  if (income.state === "failed") notes.push({ kind: "income-unreadable" });
  if (income.state === "set" && currency !== null && spendCents > args.incomeCents) {
    notes.push({ kind: "over-income", currency, cents: spendCents - args.incomeCents });
  }
  if (args.sliceCount === 0) notes.push({ kind: "nothing-to-chart" });
  if (others.length > 0) {
    notes.push({ kind: "not-in-chart", items: others.map((s) => ({ name: s.name, currency: s.currency })) });
  }
  return notes;
}

export function buildBudget(input: BudgetInput): Budget {
  const { subscriptions, tags, links, income } = input;
  if (subscriptions === null || tags === null) return BUDGET_FAILED;

  const currency = chartCurrency(subscriptions, income);
  const inChart = subscriptions.filter((s) => s.currency === currency);
  const drafts = spendSlices(inChart, tags, links);

  const spendCents = monthlyCents(inChart);
  const incomeTotal = income.state === "set" ? incomeCents(income.income) : 0;
  const hasLeftOver = income.state === "set" && incomeTotal - spendCents > 0;
  if (hasLeftOver) {
    drafts.push({ kind: "left-over", id: null, name: LEFT_OVER_LABEL, cents: incomeTotal - spendCents, tagIndex: 0 });
  }
  const totalCents = hasLeftOver ? incomeTotal : drafts.reduce((sum, d) => sum + d.cents, 0);
  const slices: PieSlice[] = drafts.map((d) => ({ ...d, share: Math.round((d.cents * 100) / totalCents) }));

  const notes = budgetNotes({
    income,
    currency,
    spendCents,
    incomeCents: incomeTotal,
    sliceCount: slices.length,
    others: subscriptions.filter((s) => s.currency !== currency),
  });
  return { kind: "chart", currency, slices, totalCents, notes };
}
