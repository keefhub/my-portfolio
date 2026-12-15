import { CASH_SOURCE, cashCurrency, type SpendingAmount, type SpendingCard } from "./spending";
import {
  LEFT_OVER_LABEL,
  noteText,
  notIncludedNotes,
  SOURCE_KINDS,
  SPENDING_NOTES,
  sliceColour,
  sliceLine,
  totalLine,
  type SpendingNote,
  type SpendingSourceKind,
} from "./budgetSlices";
import { amountText, MONTH_NAMES, type Subscription, type SubscriptionCurrency } from "./subscriptions";
import { monthlyCents } from "./subscriptionTotals";

// The monthly budget pie and the yearly bars as plain data. No data access.

export { noteText, sliceColour, SOURCE_KINDS, SPENDING_NOTES };
export type { SpendingNote, SpendingSourceKind };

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
export type PieRow = Omit<PieSlice, "cents" | "share"> & { cents: number | null; share: number | null };
export type MonthPie = {
  currency: SubscriptionCurrency;
  slices: PieSlice[];
  rows: PieRow[];
  totalCents: number;
  notes: SpendingNote[];
};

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

export function rowText(row: { name: string; cents: number | null; share: number | null }, currency: string): string {
  return sliceLine({ label: row.name, cents: row.cents, share: row.share }, currency);
}

export function totalText(currency: string, cents: number): string {
  return totalLine("Chart adds up to", currency, cents);
}

type PlainSubscriptions = readonly Pick<Subscription, "name" | "price" | "currency" | "period">[];
type SpendSource = {
  key: string;
  kind: "subscriptions" | "card" | "cash";
  id: string | null;
  name: string;
  cardIndex: number;
};

/** The sources a chart draws, in stack order (Subscriptions, each card in the currency, Cash), and their cents for a month. */
function spendSources(
  subscriptions: PlainSubscriptions,
  cards: readonly SpendingCard[],
  amounts: readonly SpendingAmount[],
  currency: SubscriptionCurrency,
): { sources: SpendSource[]; centsOf(source: SpendSource, month: string): number } {
  const subCents = monthlyCents(subscriptions.filter((s) => s.currency === currency));
  const sources: SpendSource[] = [];
  if (subCents > 0) {
    sources.push({ key: "subscriptions", kind: "subscriptions", id: null, name: "Subscriptions", cardIndex: 0 });
  }
  cards.forEach((card, index) => {
    if (card.currency !== currency) return;
    sources.push({ key: card.id, kind: "card", id: card.id, name: card.name, cardIndex: index });
  });
  sources.push({ key: "cash", kind: "cash", id: null, name: "Cash", cardIndex: 0 });

  const centsOf = (source: SpendSource, month: string): number => {
    if (source.kind === "subscriptions") return subCents;
    const id = source.kind === "cash" ? CASH_SOURCE : source.key;
    const found = amounts.find((a) => a.source === id && a.month === month);
    return found ? Math.round(found.amount * 100) : 0;
  };
  return { sources, centsOf };
}

function incomeNotes(income: PlainIncome): SpendingNote[] {
  if (income.state === "not-set") return [{ kind: "income-not-set" }];
  if (income.state === "failed") return [{ kind: "income-unreadable" }];
  return [];
}

type PieDraft = Omit<PieSlice, "share">;

export function buildMonthPie(input: {
  subscriptions: PlainSubscriptions;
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

  const { sources, centsOf } = spendSources(subscriptions, cards, amounts, currency);
  const drafts: PieDraft[] = sources.map((s) => ({
    kind: s.kind,
    id: s.id,
    name: s.name,
    cents: centsOf(s, month),
    cardIndex: s.cardIndex,
  }));

  const spend = drafts.reduce((sum, s) => sum + s.cents, 0);
  const leftOver = income.state === "set" ? income.cents - spend : 0;
  if (leftOver > 0) {
    drafts.push({ kind: "left-over", id: null, name: LEFT_OVER_LABEL, cents: leftOver, cardIndex: 0 });
  }
  const drawnTotal = drafts.reduce((sum, s) => sum + s.cents, 0);
  const totalCents = leftOver > 0 && income.state === "set" ? income.cents : drawnTotal;

  const slices: PieSlice[] = [];
  const rows: PieRow[] = [];
  for (const s of drafts) {
    if (s.cents > 0) {
      const slice: PieSlice = { ...s, share: Math.round((s.cents * 100) / totalCents) };
      slices.push(slice);
      rows.push({ ...slice });
    } else {
      rows.push({ kind: s.kind, id: s.id, name: s.name, cents: null, share: null, cardIndex: s.cardIndex });
    }
  }

  const notes: SpendingNote[] = incomeNotes(income);
  if (income.state === "set" && spend > income.cents) {
    notes.push({ kind: "over-income", currency, cents: spend - income.cents });
  }
  if (slices.length === 0) notes.push({ kind: "nothing-to-show" });
  notes.push(...notIncludedNotes(cards, subscriptions, currency));
  return { currency, slices, rows, totalCents: slices.length > 0 ? totalCents : 0, notes };
}

// The yearly spending bars as plain data: twelve months of segments, the income line and the per-source totals.

export type BarSegment = SpendSource & { cents: number };
export type BarMonth = { month: string; name: string; segments: BarSegment[]; totalCents: number };
export type YearSource = SpendSource & { yearCents: number | null };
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

export function buildYearBars(input: {
  subscriptions: PlainSubscriptions;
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

  const { sources, centsOf } = spendSources(subscriptions, cards, amounts, currency);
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
  const notes: SpendingNote[] = incomeNotes(income);
  if (months.every((m) => m.segments.length === 0) && incomeCents === null) {
    notes.push({ kind: "nothing-to-show-year" });
  }
  notes.push(...notIncludedNotes(cards, subscriptions, currency));
  return { currency, year, months, incomeCents, sources: yearSources, notes };
}
