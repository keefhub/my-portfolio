import { CASH_SOURCE, cashCurrency, type SpendingAmount, type SpendingCard } from "./spending";
import { amountText, MONTH_NAMES, type Subscription, type SubscriptionCurrency } from "./subscriptions";
import { monthlyCents } from "./subscriptionTotals";

// The monthly budget pie as plain data: slices, list rows, total and notes. No data access.

export type SpendingSourceKind = "subscriptions" | "card" | "cash" | "left-over";
export type PlainIncome =
  | { state: "set"; cents: number; currency: SubscriptionCurrency }
  | { state: "not-set" }
  | { state: "failed" };
export type PieSlice = {
  kind: SpendingSourceKind;
  id: string | null;
  name: string;
  cents: number;
  share: number;
  cardIndex: number;
};
export type PieRow = {
  kind: SpendingSourceKind;
  id: string | null;
  name: string;
  cents: number | null;
  share: number | null;
  cardIndex: number;
};
export type SpendingNote =
  | { kind: "income-not-set" }
  | { kind: "income-unreadable" }
  | { kind: "over-income"; currency: SubscriptionCurrency; cents: number }
  | { kind: "not-included"; name: string; currency: SubscriptionCurrency }
  | { kind: "nothing-to-show" }
  | { kind: "nothing-to-show-year" }
  | { kind: "spending-unreadable" };
export type MonthPie = {
  currency: SubscriptionCurrency;
  slices: PieSlice[];
  rows: PieRow[];
  totalCents: number;
  notes: SpendingNote[];
};

export const SOURCE_KINDS: Record<
  SpendingSourceKind,
  { label(slice: { name: string }): string; colour(slice: { cardIndex: number }): string }
> = {
  subscriptions: { label: (s) => s.name, colour: () => "var(--accent-secondary)" },
  card: { label: (s) => s.name, colour: (s) => `var(--tag-${(s.cardIndex % 8) + 1})` },
  cash: { label: (s) => s.name, colour: () => "var(--muted-soft)" },
  "left-over": { label: (s) => s.name, colour: () => "var(--accent-primary)" },
};

export const SPENDING_NOTES: {
  [K in SpendingNote["kind"]]: (note: Extract<SpendingNote, { kind: K }>) => string;
} = {
  "income-not-set": () => "Income is not set",
  "income-unreadable": () => "Left over is not shown because your income could not be loaded",
  "over-income": (n) => `Spending is ${amountText(n.currency, n.cents)} over your income`,
  "not-included": (n) => `${n.name} is not included because it is not in ${n.currency}`,
  "nothing-to-show": () => "Nothing to show for this month",
  "nothing-to-show-year": () => "Nothing to show for this year",
  "spending-unreadable": () => "The spending could not be loaded.",
};

export function noteText(note: SpendingNote): string {
  return (SPENDING_NOTES[note.kind] as (n: SpendingNote) => string)(note);
}

export const MONTH_PIE_TEXTS = {
  title: "Monthly budget",
  listLabel: "Monthly budget amounts",
  pieLabel: "Pie chart of the monthly budget",
  loading: "Loading the month's spending…",
  chartLoading: "Loading chart…",
} as const;

export function chartCurrency(income: PlainIncome): SubscriptionCurrency {
  return cashCurrency(income.state === "set" ? { currency: income.currency } : null);
}

export function sliceColour(slice: { kind: BarSegment["kind"] | SpendingSourceKind; cardIndex: number }): string {
  return SOURCE_KINDS[slice.kind].colour(slice);
}

export function rowText(row: { name: string; cents: number | null; share: number | null }, currency: string): string {
  if (row.cents === null) return `${row.name}: Not recorded`;
  return `${row.name}: ${amountText(currency, row.cents)} (${row.share}%)`;
}

export function totalText(currency: string, cents: number): string {
  return `Chart adds up to ${amountText(currency, cents)}`;
}

type Source = { kind: SpendingSourceKind; id: string | null; name: string; cents: number; cardIndex: number };

export function buildMonthPie(input: {
  subscriptions: readonly Pick<Subscription, "name" | "price" | "currency" | "period">[];
  income: PlainIncome;
  cards: readonly SpendingCard[] | null;
  amounts: readonly SpendingAmount[] | null;
  month: string;
}): MonthPie {
  const { subscriptions, income, cards, amounts, month } = input;
  const currency = chartCurrency(income);
  if (cards === null || amounts === null) {
    return { currency, slices: [], rows: [], totalCents: 0, notes: [{ kind: "spending-unreadable" }] };
  }

  const centsOf = (source: string): number => {
    const found = amounts.find((a) => a.source === source && a.month === month);
    return found ? Math.round(found.amount * 100) : 0;
  };

  const sources: Source[] = [];
  const subs = subscriptions.filter((s) => s.currency === currency);
  const subCents = monthlyCents(subs);
  if (subCents > 0) {
    sources.push({ kind: "subscriptions", id: null, name: "Subscriptions", cents: subCents, cardIndex: 0 });
  }
  cards.forEach((card, index) => {
    if (card.currency !== currency) return;
    sources.push({ kind: "card", id: card.id, name: card.name, cents: centsOf(card.id), cardIndex: index });
  });
  sources.push({ kind: "cash", id: null, name: "Cash", cents: centsOf(CASH_SOURCE), cardIndex: 0 });

  const spend = sources.reduce((sum, s) => sum + s.cents, 0);
  const leftOver = income.state === "set" ? income.cents - spend : 0;
  const withLeftOver = [...sources];
  if (leftOver > 0) {
    withLeftOver.push({ kind: "left-over", id: null, name: "Left over", cents: leftOver, cardIndex: 0 });
  }
  const drawnTotal = withLeftOver.reduce((sum, s) => sum + s.cents, 0);
  const totalCents = leftOver > 0 && income.state === "set" ? income.cents : drawnTotal;

  const slices: PieSlice[] = [];
  const rows: PieRow[] = [];
  for (const s of withLeftOver) {
    if (s.cents > 0) {
      const slice: PieSlice = { ...s, share: Math.round((s.cents * 100) / totalCents) };
      slices.push(slice);
      rows.push({ ...slice });
    } else {
      rows.push({ kind: s.kind, id: s.id, name: s.name, cents: null, share: null, cardIndex: s.cardIndex });
    }
  }

  const notes: SpendingNote[] = [];
  if (income.state === "not-set") notes.push({ kind: "income-not-set" });
  if (income.state === "failed") notes.push({ kind: "income-unreadable" });
  if (income.state === "set" && spend > income.cents) {
    notes.push({ kind: "over-income", currency, cents: spend - income.cents });
  }
  if (slices.length === 0) notes.push({ kind: "nothing-to-show" });
  for (const card of cards) {
    if (card.currency !== currency) notes.push({ kind: "not-included", name: card.name, currency });
  }
  for (const sub of subscriptions) {
    if (sub.currency !== currency) notes.push({ kind: "not-included", name: sub.name, currency });
  }
  return { currency, slices, rows, totalCents: slices.length > 0 ? totalCents : 0, notes };
}

// The yearly spending bars as plain data: twelve months of segments, the income line and the per-source totals.

export type BarSegment = {
  key: string;
  kind: "subscriptions" | "card" | "cash";
  id: string | null;
  name: string;
  cents: number;
  cardIndex: number;
};
export type BarMonth = { month: string; name: string; segments: BarSegment[]; totalCents: number };
export type YearSource = {
  key: string;
  kind: "subscriptions" | "card" | "cash";
  id: string | null;
  name: string;
  yearCents: number | null;
  cardIndex: number;
};
export type YearBars = {
  currency: SubscriptionCurrency;
  year: number;
  months: BarMonth[];
  incomeCents: number | null;
  sources: YearSource[];
  notes: SpendingNote[];
};

export const YEAR_BARS_TEXTS = {
  title: "Yearly spending",
  yearLabel: "Chart year",
  amountsLabel: "Yearly spending amounts",
  sourcesLabel: "Yearly spending sources",
  chartLabel: "Bar chart of the year's spending",
  loading: "Loading the year's spending…",
  chartLoading: "Loading chart…",
} as const;

export function monthLineText(month: BarMonth, currency: string): string {
  if (month.segments.length === 0) return `${month.name}: Nothing recorded`;
  return `${month.name}: ${month.segments.map((s) => `${s.name} ${amountText(currency, s.cents)}`).join(", ")}`;
}

export function sourceYearText(source: YearSource, currency: string): string {
  if (source.yearCents === null) return `${source.name}: Not recorded`;
  return `${source.name}: ${amountText(currency, source.yearCents)} for the year`;
}

export function incomeLineText(currency: string, cents: number): string {
  return `Income line: ${amountText(currency, cents)}`;
}

type BarSource = { key: string; kind: BarSegment["kind"]; id: string | null; name: string; cardIndex: number };

export function buildYearBars(input: {
  subscriptions: readonly Pick<Subscription, "name" | "price" | "currency" | "period">[];
  income: PlainIncome;
  cards: readonly SpendingCard[] | null;
  amounts: readonly SpendingAmount[] | null;
  year: number;
}): YearBars {
  const { subscriptions, income, cards, amounts, year } = input;
  const currency = chartCurrency(income);
  if (cards === null || amounts === null) {
    return { currency, year, months: [], incomeCents: null, sources: [], notes: [{ kind: "spending-unreadable" }] };
  }

  const subCents = monthlyCents(subscriptions.filter((s) => s.currency === currency));
  const sources: BarSource[] = [];
  if (subCents > 0) {
    sources.push({ key: "subscriptions", kind: "subscriptions", id: null, name: "Subscriptions", cardIndex: 0 });
  }
  cards.forEach((card, index) => {
    if (card.currency !== currency) return;
    sources.push({ key: card.id, kind: "card", id: card.id, name: card.name, cardIndex: index });
  });
  sources.push({ key: "cash", kind: "cash", id: null, name: "Cash", cardIndex: 0 });

  const centsOf = (source: BarSource, month: string): number => {
    if (source.kind === "subscriptions") return subCents;
    const id = source.kind === "cash" ? CASH_SOURCE : source.key;
    const found = amounts.find((a) => a.source === id && a.month === month);
    return found ? Math.round(found.amount * 100) : 0;
  };

  const months: BarMonth[] = MONTH_NAMES.map((name, i) => {
    const month = `${year}-${String(i + 1).padStart(2, "0")}`;
    const segments: BarSegment[] = [];
    for (const source of sources) {
      const cents = centsOf(source, month);
      if (cents > 0) segments.push({ ...source, cents });
    }
    return { month, name, segments, totalCents: segments.reduce((sum, s) => sum + s.cents, 0) };
  });

  const yearSources: YearSource[] = sources.map((source) => {
    const total = months.reduce((sum, m) => sum + (m.segments.find((s) => s.key === source.key)?.cents ?? 0), 0);
    return { ...source, yearCents: total > 0 ? total : null };
  });

  const incomeCents = income.state === "set" ? income.cents : null;
  const notes: SpendingNote[] = [];
  if (income.state === "not-set") notes.push({ kind: "income-not-set" });
  if (income.state === "failed") notes.push({ kind: "income-unreadable" });
  if (months.every((m) => m.segments.length === 0) && incomeCents === null) {
    notes.push({ kind: "nothing-to-show-year" });
  }
  for (const card of cards) {
    if (card.currency !== currency) notes.push({ kind: "not-included", name: card.name, currency });
  }
  for (const sub of subscriptions) {
    if (sub.currency !== currency) notes.push({ kind: "not-included", name: sub.name, currency });
  }
  return { currency, year, months, incomeCents, sources: yearSources, notes };
}
