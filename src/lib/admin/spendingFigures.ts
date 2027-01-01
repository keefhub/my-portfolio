import { CASH_SOURCE, cashCurrency, type SpendingAmount, type SpendingCard } from "./spending";
import {
  incomeNotes,
  LEFT_OVER_LABEL,
  noteText,
  notIncludedNotes,
  SOURCE_KINDS,
  SPENDING_NOTES,
  sliceColour,
  sliceLine,
  totalLine,
  withLeftOver,
  type PlainIncome,
  type SpendingNote,
  type SpendingSourceKind,
} from "./budgetSlices";
import { amountText, MONTH_NAMES, type Subscription, type SubscriptionCurrency } from "./subscriptions";
import { paymentOf, type SubscriptionPayment } from "./subscriptionPayment";
import { offsetCents, type SpendingOffset } from "./spendingOffsets";
import { chargeCents, monthlyCents } from "./subscriptionTotals";

// The monthly budget pie and the yearly bars as plain data. No data access.

export { noteText, sliceColour, SOURCE_KINDS, SPENDING_NOTES };
export type { PlainIncome, SpendingNote, SpendingSourceKind };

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

/** The income load as the figures take it (the shape the income hook's `load` has); null while it is still loading. */
export function plainIncomeOf(
  load:
    | { state: "loading" }
    | { state: "set"; income: { amount: number; currency: SubscriptionCurrency } }
    | { state: "not-set" }
    | { state: "failed" },
): PlainIncome | null {
  if (load.state === "loading") return null;
  if (load.state === "set") {
    return { state: "set", cents: Math.round(load.income.amount * 100), currency: load.income.currency };
  }
  return load.state === "not-set" ? { state: "not-set" } : { state: "failed" };
}

export { sliceLine as rowText };
export const totalText = totalLine.bind(null, "Chart adds up to");

type PlainSubscriptions = readonly Pick<Subscription, "id" | "name" | "price" | "currency" | "period" | "month">[];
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
  payments: readonly SubscriptionPayment[] | null = null,
  offsets: readonly SpendingOffset[] | null = null,
): {
  sources: SpendSource[];
  figureOf(source: SpendSource, month: string): { cents: number; reduced: boolean; recorded: boolean };
} {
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

  const inCurrency = subscriptions.filter((s) => s.currency === currency);
  // The recorded cents of a card or Cash, and what its paid subscriptions charge in the month.
  const figureOf = (source: SpendSource, month: string): { cents: number; reduced: boolean; recorded: boolean } => {
    if (source.kind === "subscriptions") return { cents: subCents, reduced: false, recorded: false };
    const id = source.kind === "cash" ? CASH_SOURCE : source.key;
    const found = amounts.find((a) => a.source === id && a.month === month);
    const recorded = found ? Math.round(found.amount * 100) : 0;
    const stored = found !== undefined;
    if (recorded <= 0) return { cents: recorded, reduced: false, recorded: stored };
    let charge = 0;
    if (payments !== null) {
      for (const sub of inCurrency) {
        if (paymentOf(sub.id, payments) === id) {
          charge += chargeCents({ price: sub.price, period: sub.period, month: sub.month }, month);
        }
      }
    }
    const taken = offsets === null ? 0 : offsetCents(offsets, id, month);
    const cents = Math.max(0, recorded - charge - taken);
    return { cents, reduced: cents === 0 && charge + taken > 0, recorded: true };
  };
  return { sources, figureOf };
}

type PieDraft = Omit<PieSlice, "share"> & { reduced: boolean };

export function buildMonthPie(input: {
  subscriptions: PlainSubscriptions;
  income: PlainIncome;
  cards: readonly SpendingCard[] | null;
  amounts: readonly SpendingAmount[] | null;
  month: string;
  payments?: readonly SubscriptionPayment[] | null;
  paymentsFailed?: boolean;
  offsets?: readonly SpendingOffset[] | null;
  offsetsFailed?: boolean;
}): MonthPie {
  const { subscriptions, income, cards, amounts, month, payments = null, paymentsFailed = false, offsets = null, offsetsFailed = false } = input;
  const currency = chartCurrency(income);
  if (cards === null || amounts === null) {
    return { currency, slices: [], rows: [], totalCents: 0, notes: [{ kind: "spending-unreadable" }] };
  }

  const { sources, figureOf } = spendSources(subscriptions, cards, amounts, currency, payments, offsets);
  const drafts: PieDraft[] = sources.map((s) => {
    const { cents, reduced } = figureOf(s, month);
    return { kind: s.kind, id: s.id, name: s.name, cents, cardIndex: s.cardIndex, reduced };
  });

  const spend = drafts.reduce((sum, s) => sum + s.cents, 0);
  const { items, totalCents } = withLeftOver(drafts, income, spend, (cents) => ({
    kind: "left-over" as const,
    id: null,
    name: LEFT_OVER_LABEL,
    cents,
    cardIndex: 0,
    reduced: false,
  }));

  const slices: PieSlice[] = [];
  const rows: PieRow[] = [];
  items.forEach(({ share, reduced, ...s }) => {
    if (share !== null) {
      const slice: PieSlice = { ...s, share };
      slices.push(slice);
      rows.push({ ...slice });
    } else if (reduced) {
      rows.push({ ...s, cents: 0, share: 0 });
    } else {
      rows.push({ ...s, cents: null, share: null });
    }
  });

  const notes: SpendingNote[] = incomeNotes(income, currency, spend);
  if (slices.length === 0) notes.push({ kind: "nothing-to-show" });
  if (paymentsFailed) notes.push({ kind: "payments-unreadable" });
  if (offsetsFailed) notes.push({ kind: "offsets-unreadable" });
  notes.push(...notIncludedNotes(cards, subscriptions, currency));
  return { currency, slices, rows, totalCents: slices.length > 0 ? totalCents : 0, notes };
}

// The yearly spending bars as plain data: twelve months of segments, the income line and the per-source totals.

export type BarSegment = SpendSource & { cents: number };
export type BarMonth = { month: string; name: string; segments: BarSegment[]; totalCents: number; recorded: boolean };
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

// The month choice's words; kept apart so the yearly chart's older text set stays as it was.
export const YEAR_MONTH_TEXTS = {
  nothingRecorded: "Nothing recorded",
  showAll: "Show all months",
  monthsLabel: "Months of the year",
  breakdownLabel: "Month breakdown",
} as const;

export function detailTotalText(currency: string, cents: number): string {
  return `Total: ${amountText(currency, cents)}`;
}

export function detailIncomeText(currency: string, cents: number): string {
  return `Income: ${amountText(currency, cents)}`;
}

export function detailLeftOverText(currency: string, cents: number): string {
  return cents < 0 ? `Over income by ${amountText(currency, Math.abs(cents))}` : `Left over: ${amountText(currency, cents)}`;
}

/** The month the yearly chart opens on: the current month when recorded, else the last recorded month, else a fallback. */
export function openingMonthIndex(bars: YearBars, currentMonth: string): number {
  const [year, month] = currentMonth.split("-").map(Number);
  const currentIndex = month - 1;
  if (bars.year === year && bars.months[currentIndex]?.recorded) return currentIndex;
  for (let i = bars.months.length - 1; i >= 0; i--) {
    if (bars.months[i].recorded) return i;
  }
  return bars.year === year ? currentIndex : 0;
}

export function monthIndexAfterKey(index: number, key: string): number | null {
  if (key === "ArrowLeft" || key === "ArrowUp") return Math.max(0, index - 1);
  if (key === "ArrowRight" || key === "ArrowDown") return Math.min(11, index + 1);
  return null;
}

export function yearMonthDetail(
  bars: YearBars,
  index: number,
): {
  name: string;
  segments: BarSegment[];
  totalCents: number;
  incomeCents: number | null;
  leftOverCents: number | null;
  recorded: boolean;
} {
  const m = bars.months[index];
  const totalCents = m?.totalCents ?? 0;
  return {
    name: m?.name ?? MONTH_NAMES[index],
    segments: m?.segments ?? [],
    totalCents,
    incomeCents: bars.incomeCents,
    leftOverCents: bars.incomeCents === null ? null : bars.incomeCents - totalCents,
    recorded: m?.recorded ?? false,
  };
}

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
  payments?: readonly SubscriptionPayment[] | null;
  paymentsFailed?: boolean;
  offsets?: readonly SpendingOffset[] | null;
  offsetsFailed?: boolean;
}): YearBars {
  const { subscriptions, income, cards, amounts, year, payments = null, paymentsFailed = false, offsets = null, offsetsFailed = false } = input;
  const currency = chartCurrency(income);
  if (cards === null || amounts === null) {
    return { currency, year, months: [], incomeCents: null, sources: [], notes: [{ kind: "spending-unreadable" }] };
  }

  const { sources, figureOf } = spendSources(subscriptions, cards, amounts, currency, payments, offsets);
  const months: BarMonth[] = MONTH_NAMES.map((name, i) => {
    const month = `${year}-${String(i + 1).padStart(2, "0")}`;
    const segments: BarSegment[] = [];
    let recorded = false;
    for (const source of sources) {
      const figure = figureOf(source, month);
      if (figure.recorded) recorded = true;
      if (figure.cents > 0 || figure.reduced) segments.push({ ...source, cents: figure.cents });
    }
    return { month, name, segments, totalCents: segments.reduce((sum, s) => sum + s.cents, 0), recorded };
  });

  const yearSources: YearSource[] = sources.map((source) => {
    const own = months.flatMap((m) => m.segments.filter((s) => s.key === source.key));
    return { ...source, yearCents: own.length > 0 ? own.reduce((sum, s) => sum + s.cents, 0) : null };
  });

  const incomeCents = income.state === "set" ? income.cents : null;
  const notes: SpendingNote[] = incomeNotes(income, currency, 0);
  if (months.every((m) => m.segments.length === 0) && incomeCents === null) {
    notes.push({ kind: "nothing-to-show-year" });
  }
  if (paymentsFailed) notes.push({ kind: "payments-unreadable" });
  if (offsetsFailed) notes.push({ kind: "offsets-unreadable" });
  notes.push(...notIncludedNotes(cards, subscriptions, currency));
  return { currency, year, months, incomeCents, sources: yearSources, notes };
}
