import { CASH_SOURCE, cashCurrency, type SpendingAmount, type SpendingCard } from "./spending";
import { amountText, type Subscription, type SubscriptionCurrency } from "./subscriptions";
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

export function sliceColour(slice: { kind: SpendingSourceKind; cardIndex: number }): string {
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
