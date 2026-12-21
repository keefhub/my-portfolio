// The owner's subscriptions: the types, the one shared check and the display text. Client-safe: the server service and
// the browser both call it.

export const SUBSCRIPTION_CURRENCIES = ["SGD", "USD", "EUR", "GBP", "MYR", "AUD", "JPY"] as const;
export const SUBSCRIPTION_PERIODS = ["monthly", "yearly"] as const;
export const SUBSCRIPTION_FIELDS = ["name", "price", "currency", "period", "day", "month"] as const;

export type SubscriptionCurrency = (typeof SUBSCRIPTION_CURRENCIES)[number];
export type SubscriptionPeriod = (typeof SUBSCRIPTION_PERIODS)[number];
export type SubscriptionField = (typeof SUBSCRIPTION_FIELDS)[number];

export const NAME_LIMIT = 100;
export const PRICE_LIMIT = 1000000;

export type Subscription = {
  id: string;
  name: string;
  price: number;
  currency: SubscriptionCurrency;
  period: SubscriptionPeriod;
  day: number;
  month: number | null;
};

export type SubscriptionValues = Omit<Subscription, "id">;

export type SubscriptionInput = {
  name: string;
  price: number | null;
  currency: string;
  period: string;
  day: number;
  month: number | null;
};

export type SubscriptionProblem =
  | "name-required"
  | "name-too-long"
  | "name-bad-character"
  | "price-required"
  | "price-negative"
  | "price-too-large"
  | "price-decimals"
  | "currency-invalid"
  | "period-invalid"
  | "day-invalid"
  | "month-required"
  | "month-invalid"
  | "month-unexpected";

export const MONTH_NAMES: readonly string[] = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

function isWhole(value: unknown, low: number, high: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= low && value <= high;
}

export function checkSubscription(
  input: SubscriptionInput,
):
  | { ok: true; values: SubscriptionValues }
  | { ok: false; problems: Partial<Record<SubscriptionField, SubscriptionProblem>> } {
  const problems: Partial<Record<SubscriptionField, SubscriptionProblem>> = {};

  const name = input.name.trim();
  if (name === "") problems.name = "name-required";
  else if (Array.from(name).length > NAME_LIMIT) problems.name = "name-too-long";
  else if (name.includes("\u0000")) problems.name = "name-bad-character";

  let cents = 0;
  const price = input.price;
  if (price === null || typeof price !== "number" || !Number.isFinite(price)) problems.price = "price-required";
  else if (price < 0) problems.price = "price-negative";
  else if (price > PRICE_LIMIT) problems.price = "price-too-large";
  else {
    cents = Math.round(price * 100);
    if (Math.abs(price * 100 - cents) > 1e-7) problems.price = "price-decimals";
  }

  const currency = (SUBSCRIPTION_CURRENCIES as readonly string[]).includes(input.currency)
    ? (input.currency as SubscriptionCurrency)
    : null;
  if (currency === null) problems.currency = "currency-invalid";

  const period = (SUBSCRIPTION_PERIODS as readonly string[]).includes(input.period)
    ? (input.period as SubscriptionPeriod)
    : null;
  if (period === null) problems.period = "period-invalid";

  if (!isWhole(input.day, 1, 31)) problems.day = "day-invalid";

  if (period === "yearly") {
    if (input.month === null) problems.month = "month-required";
    else if (!isWhole(input.month, 1, 12)) problems.month = "month-invalid";
  } else if (period === "monthly" && input.month !== null) {
    problems.month = "month-unexpected";
  }

  if (Object.keys(problems).length > 0 || currency === null || period === null) return { ok: false, problems };
  return {
    ok: true,
    values: {
      name,
      price: cents / 100,
      currency,
      period,
      day: input.day,
      month: period === "monthly" ? null : input.month,
    },
  };
}

const PROBLEM_MESSAGES: Record<SubscriptionProblem, string> = {
  "name-required": "A subscription needs a name.",
  "name-too-long": "A name can have at most 100 characters.",
  "name-bad-character": "Remove the character that cannot be saved.",
  "price-required": "Enter a price, for example 15.90.",
  "price-negative": "The price cannot be negative.",
  "price-too-large": "The price can be at most 1,000,000.",
  "price-decimals": "The price can have at most two decimals.",
  "currency-invalid": "Choose a currency from the list.",
  "period-invalid": "Choose Monthly or Yearly.",
  "day-invalid": "The renewal day must be a whole number from 1 to 31.",
  "month-required": "Choose the month of the renewal.",
  "month-invalid": "Choose the month of the renewal.",
  "month-unexpected": "A monthly subscription has no renewal month.",
};

// The rules applied to an assistant draft, whose unset fields count as empty.
export function checkDraft(draft: {
  name: string;
  price: number | null;
  currency: string | null;
  period: string | null;
  day: number | null;
  month: number | null;
}): ReturnType<typeof checkSubscription> {
  return checkSubscription({
    name: draft.name,
    price: draft.price,
    currency: draft.currency ?? "",
    period: draft.period ?? "",
    day: draft.day ?? Number.NaN,
    month: draft.month,
  });
}

export function subscriptionProblemMessage(problem: SubscriptionProblem): string {
  return PROBLEM_MESSAGES[problem];
}

export const SUBSCRIPTION_MESSAGES = {
  saveFailed: "The subscription could not be saved.",
  loadFailed: "The subscriptions could not be loaded.",
  loading: "Loading subscriptions…",
  empty: "No subscriptions yet.",
  added: "Subscription added",
  saved: "Subscription saved",
  deleted: "Subscription deleted",
  deleteFailed: "The subscription could not be deleted.",
  priceNotNumber: "The price must be a number, for example 15.90.",
} as const;

export function subscriptionGoneMessage(name: string): string {
  return `"${name}" no longer exists.`;
}

export function subscriptionDeleteQuestion(name: string): string {
  return `Delete "${name}"? This cannot be undone.`;
}

export function parsePriceText(text: string): number | null | "bad" {
  const trimmed = text.trim();
  if (trimmed === "") return null;
  return /^-?\d+(\.\d+)?$/.test(trimmed) ? Number(trimmed) : "bad";
}

export function parseDayText(text: string): number {
  const trimmed = text.trim();
  return /^\d+$/.test(trimmed) ? Number(trimmed) : NaN;
}

export function subscriptionKey(name: string): string {
  return name.trim().toLowerCase();
}

export function sortSubscriptions<T extends { name: string }>(list: readonly T[]): T[] {
  const keyed = list.map((item, index) => ({ item, index, key: subscriptionKey(item.name) }));
  keyed.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : a.index - b.index));
  return keyed.map((entry) => entry.item);
}

export function priceText(subscription: Pick<Subscription, "currency" | "price">): string {
  return `${subscription.currency} ${subscription.price.toFixed(2)}`;
}

export function periodText(period: SubscriptionPeriod): string {
  return period === "monthly" ? "Monthly" : "Yearly";
}

export function renewalText(subscription: Pick<Subscription, "period" | "day" | "month">): string {
  if (subscription.period === "monthly") return `Renews on day ${subscription.day}`;
  const month = subscription.month === null ? "" : (MONTH_NAMES[subscription.month - 1] ?? "");
  return `Renews on ${subscription.day} ${month}`;
}

// "SGD 4,200.00": whole cents, grouped by threes, by integer arithmetic (no locale).
export function amountText(currency: string, cents: number): string {
  const whole = String(Math.floor(cents / 100));
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const fraction = String(cents % 100).padStart(2, "0");
  return `${currency} ${grouped}.${fraction}`;
}
