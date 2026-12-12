import type { Subscription, SubscriptionField, SubscriptionValues } from "./subscriptions";
import { hasForeignEmoji, leftOut as leftOutText, leftOutTyped, normalise, targetTyped, typedInLenient, which as whichText } from "./assistantText";
import { MONTH_NAMES, checkSubscription, periodText, priceText, subscriptionKey, subscriptionProblemMessage } from "./subscriptions";
import { isObject } from "./wire";

// Turns the model's reply about one subscription into a checked proposal or a plain message.
// Client-safe: it reads nothing, writes nothing and logs nothing. The model never sees a saved subscription.

export type SubscriptionDraft = {
  name: string;
  price: number | null;
  currency: string | null;
  period: string | null;
  day: number | null;
  month: number | null;
};
export type SubscriptionProblems = Partial<Record<SubscriptionField, string>>;

export type SubscriptionAddProposal = {
  content: SubscriptionDraft;
  problems: SubscriptionProblems;
  duplicate: boolean;
  note: string | null;
};
export type SubscriptionEditProposal = {
  entryId: string;
  before: SubscriptionValues;
  after: SubscriptionDraft;
  problems: SubscriptionProblems;
  note: string | null;
};
export type SubscriptionDeletion = { entryId: string; before: SubscriptionValues };

export type SubscriptionMessage = {
  kind: "message";
  reason: "unclear" | "not-found" | "ambiguous" | "nothing" | "cannot";
  text: string;
};
export type SubscriptionReply =
  | { kind: "sub-add"; proposal: SubscriptionAddProposal }
  | { kind: "sub-edit"; edit: SubscriptionEditProposal }
  | { kind: "sub-delete"; deletion: SubscriptionDeletion }
  | SubscriptionMessage;

export const SUBSCRIPTION_ASSISTANT_MESSAGES = {
  unclear: "The assistant could not prepare a subscription change from that. Nothing was changed. Try rewording it.",
  nothing: "That would not change the subscription. Nothing was changed.",
  many: "The assistant handles one subscription at a time. Ask for one, then ask for the next. Nothing was changed.",
  added: "Subscription added.",
  saved: "Subscription saved.",
  deleted: "Subscription deleted.",
  rejected: "Nothing was saved.",
  rejectedDelete: "Nothing was deleted.",
  cancelled: "Nothing was deleted.",
  changed: "The subscription changed since the proposal was made. Nothing was saved. Ask again for a fresh proposal.",
  changedDelete: "The subscription changed since the proposal was made. Nothing was deleted. Ask again for a fresh proposal.",
  notSaved: "The subscription was not saved. Try again.",
  notDeleted: "The subscription was not deleted. Try again.",
  notFound(name: string): string {
    return `No subscription matching "${name}" was found. Nothing was changed.`;
  },
  which(labels: readonly string[]): string {
    return whichText("subscription", labels, true);
  },
  leftOut(details: readonly string[]): string {
    return leftOutText(details, "A subscription holds only a name, a price, a currency, a billing period and a renewal day");
  },
  duplicate(name: string): string {
    return `A subscription named "${name}" already exists. A second one will be added.`;
  },
  gone(name: string): string {
    return `"${name}" no longer exists. The change could not be saved and nothing was changed.`;
  },
  goneDelete(name: string): string {
    return `"${name}" no longer exists. Nothing was deleted.`;
  },
};

const KINDS = ["sub-add", "sub-edit", "sub-delete", "sub-many"] as const;
type Kind = (typeof KINDS)[number];

export function subscriptionKind(text: string): Kind | null {
  try {
    const trimmed = text.trim();
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (!isObject(parsed)) return null;
      return KINDS.find((kind) => kind === parsed.kind) ?? null;
    } catch {
      return KINDS.find((kind) => trimmed.startsWith(`{"kind":"${kind}"`)) ?? null;
    }
  } catch {
    return null;
  }
}

export function sameSubscription(a: SubscriptionValues, b: SubscriptionValues): boolean {
  return (
    a.name.trim() === b.name.trim() &&
    a.price === b.price &&
    a.currency === b.currency &&
    a.period === b.period &&
    a.day === b.day &&
    a.month === b.month
  );
}

const LABELS: Record<SubscriptionField, string> = {
  name: "Name",
  price: "Price",
  currency: "Currency",
  period: "Billing period",
  day: "Renewal day",
  month: "Renewal month",
};
const NOT_GIVEN = "Not given";

function priceValue(price: number | null | undefined): string {
  if (price === null || price === undefined) return NOT_GIVEN;
  return Math.abs(price * 100 - Math.round(price * 100)) < 1e-7 ? price.toFixed(2) : String(price);
}

function periodValue(period: string | null | undefined): string {
  if (period === null || period === undefined || period === "") return NOT_GIVEN;
  if (period === "monthly" || period === "yearly") return periodText(period);
  return period;
}

export function subscriptionRows(
  values: SubscriptionDraft | SubscriptionValues,
): { key: SubscriptionField; label: string; value: string }[] {
  const month = values.month === null ? "None" : (MONTH_NAMES[values.month - 1] ?? String(values.month));
  const texts: Record<SubscriptionField, string> = {
    name: values.name.trim() === "" ? NOT_GIVEN : values.name,
    price: priceValue(values.price),
    currency: values.currency === null || values.currency === "" ? NOT_GIVEN : values.currency,
    period: periodValue(values.period),
    day: values.day === null || values.day === undefined ? NOT_GIVEN : String(values.day),
    month,
  };
  return (["name", "price", "currency", "period", "day", "month"] as const).map((key) => ({
    key,
    label: LABELS[key],
    value: texts[key],
  }));
}

const UNCLEAR: SubscriptionMessage = { kind: "message", reason: "unclear", text: SUBSCRIPTION_ASSISTANT_MESSAGES.unclear };

type Set = {
  name?: string;
  price?: number;
  currency?: string;
  period?: string;
  day?: number;
  month?: number | null;
};

type Parsed = {
  kind: Kind;
  name: string;
  price: number | null;
  currency: string | null;
  period: string | null;
  day: number | null;
  month: number | null;
  target: string;
  set: Set;
  leftOut: string[];
};

function optional<T>(value: unknown, test: (v: unknown) => v is T): T | null | undefined {
  if (value === undefined || value === null) return null;
  return test(value) ? value : undefined;
}
const isNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isString = (v: unknown): v is string => typeof v === "string";

function parse(text: string): Parsed | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text.trim());
  } catch {
    return null;
  }
  if (!isObject(raw)) return null;
  const kind = KINDS.find((candidate) => candidate === raw.kind);
  if (kind === undefined) return null;
  const out: Parsed = {
    kind,
    name: "",
    price: null,
    currency: null,
    period: null,
    day: null,
    month: null,
    target: "",
    set: {},
    leftOut: [],
  };
  if (kind === "sub-many") return out;
  if (kind !== "sub-delete") {
    const leftOut = raw.leftOut === undefined ? [] : raw.leftOut;
    if (!Array.isArray(leftOut) || leftOut.length > 5 || !leftOut.every(isString)) return null;
    out.leftOut = leftOut as string[];
  }
  if (kind === "sub-add") {
    if (typeof raw.name !== "string") return null;
    const price = optional(raw.price, isNumber);
    const currency = optional(raw.currency, isString);
    const period = optional(raw.period, isString);
    const day = optional(raw.day, isNumber);
    const month = optional(raw.month, isNumber);
    if ([price, currency, period, day, month].includes(undefined)) return null;
    Object.assign(out, { name: raw.name, price, currency, period, day, month });
    return out;
  }
  if (typeof raw.target !== "string") return null;
  out.target = raw.target;
  if (kind === "sub-delete") return out;
  const set = raw.set === undefined ? {} : raw.set;
  if (!isObject(set)) return null;
  for (const key of ["name", "currency", "period"] as const) {
    const value = set[key];
    if (value === undefined) continue;
    if (typeof value !== "string") return null;
    out.set[key] = value;
  }
  for (const key of ["price", "day"] as const) {
    const value = set[key];
    if (value === undefined) continue;
    if (!isNumber(value)) return null;
    out.set[key] = value;
  }
  if (set.month !== undefined) {
    if (set.month !== null && !isNumber(set.month)) return null;
    out.set.month = set.month as number | null;
  }
  return out;
}

const MONTH_REGEX = /\bmonth(?:ly|s)?\b|\/\s*mo\b/i;
const YEAR_REGEX = /\b(?:year|yearly|annual|annually|annum)\b|\/\s*yr\b/i;

function numbersTyped(instruction: string): (value: number) => boolean {
  const numbers = (instruction.match(/\d+(?:\.\d+)?/g) ?? []).map(Number);
  return (value) => numbers.includes(Math.abs(value));
}

function monthTyped(instruction: string, numberTyped: (value: number) => boolean): (month: number) => boolean {
  return (month) => {
    if (numberTyped(month)) return true;
    const name: string | undefined = MONTH_NAMES[month - 1];
    if (name === undefined) return false;
    const lower = instruction.toLowerCase();
    const words: string[] = lower.match(/[a-z]+/g) ?? [];
    return words.includes(name.toLowerCase()) || words.includes(name.slice(0, 3).toLowerCase());
  };
}

function proposalTyped(parsed: Parsed, instruction: string): boolean {
  const named = typedInLenient(instruction);
  const numberTyped = numbersTyped(instruction);
  const monthOk = monthTyped(instruction, numberTyped);
  const periodOk = (period: string): boolean => {
    const key = period.trim().toLowerCase();
    if (key === "") return true;
    if (key === "monthly") return MONTH_REGEX.test(instruction);
    if (key === "yearly") return YEAR_REGEX.test(instruction);
    return named(period);
  };
  const numeric = (value: number | null | undefined): boolean => value === null || value === undefined || numberTyped(value);
  const monthly = (value: number | null | undefined): boolean => value === null || value === undefined || monthOk(value);
  const { set } = parsed;
  const texts = [parsed.name, parsed.currency ?? "", set.name ?? "", set.currency ?? ""];
  if (!texts.every(named)) return false;
  if (parsed.target !== "" && !targetTyped(parsed.target, named)) return false;
  if (!numeric(parsed.price) || !numeric(parsed.day) || !numeric(set.price) || !numeric(set.day)) return false;
  if (!monthly(parsed.month) || !monthly(set.month)) return false;
  if (!periodOk(parsed.period ?? "") || !periodOk(set.period ?? "")) return false;
  return leftOutTyped(parsed.leftOut, named);
}

function hasEmoji(parsed: Parsed, instruction: string): boolean {
  const strings = [
    parsed.name,
    parsed.currency ?? "",
    parsed.period ?? "",
    parsed.target,
    ...parsed.leftOut,
    parsed.set.name ?? "",
    parsed.set.currency ?? "",
    parsed.set.period ?? "",
  ];
  return strings.some((value) => hasForeignEmoji(value, instruction));
}

function problemsOf(draft: SubscriptionDraft): SubscriptionProblems {
  const checked = checkSubscription({
    name: draft.name,
    price: draft.price,
    currency: draft.currency ?? "",
    period: draft.period ?? "",
    day: draft.day ?? Number.NaN,
    month: draft.month,
  });
  if (checked.ok) return {};
  const out: SubscriptionProblems = {};
  for (const field of ["name", "price", "currency", "period", "day", "month"] as const) {
    const problem = checked.problems[field];
    if (problem !== undefined) out[field] = subscriptionProblemMessage(problem);
  }
  return out;
}

function valuesOf(subscription: Subscription): SubscriptionValues {
  return {
    name: subscription.name,
    price: subscription.price,
    currency: subscription.currency,
    period: subscription.period,
    day: subscription.day,
    month: subscription.month,
  };
}

function find(parsed: Parsed, subscriptions: readonly Subscription[]): Subscription[] {
  const wanted = normalise(parsed.target);
  if (wanted === "") return [];
  const contains = subscriptions.filter((item) => normalise(item.name).includes(wanted));
  if (parsed.kind === "sub-delete") return contains;
  const equal = subscriptions.filter((item) => normalise(item.name) === wanted);
  return equal.length > 0 ? equal : contains;
}

function labelsOf(matches: readonly Subscription[]): string[] {
  return matches.map((match) =>
    matches.filter((other) => other.name === match.name).length > 1
      ? `${match.name} (${priceText(match)}, ${periodText(match.period)})`
      : match.name,
  );
}

export function readSubscriptionReply(
  text: string,
  subscriptions: readonly Subscription[],
  context: { instruction: string },
): SubscriptionReply {
  try {
    const { instruction } = context;
    const parsed = parse(text);
    if (parsed === null || hasEmoji(parsed, instruction) || !proposalTyped(parsed, instruction)) return UNCLEAR;
    if (parsed.kind === "sub-many") {
      return { kind: "message", reason: "cannot", text: SUBSCRIPTION_ASSISTANT_MESSAGES.many };
    }
    const note = parsed.leftOut.length > 0 ? SUBSCRIPTION_ASSISTANT_MESSAGES.leftOut(parsed.leftOut) : null;

    if (parsed.kind === "sub-add") {
      const currency = (parsed.currency ?? "").trim();
      const period = (parsed.period ?? "").trim();
      const content: SubscriptionDraft = {
        name: parsed.name.trim(),
        price: parsed.price,
        currency: currency === "" ? null : currency.toUpperCase(),
        period: period === "" ? null : period.toLowerCase(),
        day: parsed.day,
        month: parsed.month,
      };
      const key = subscriptionKey(content.name);
      const duplicate = key !== "" && subscriptions.some((item) => subscriptionKey(item.name) === key);
      return { kind: "sub-add", proposal: { content, problems: problemsOf(content), duplicate, note } };
    }

    const target = parsed.target.trim();
    if (target === "") return UNCLEAR;
    const matches = find(parsed, subscriptions);
    if (matches.length === 0) {
      return { kind: "message", reason: "not-found", text: SUBSCRIPTION_ASSISTANT_MESSAGES.notFound(target) };
    }
    if (matches.length > 1) {
      return { kind: "message", reason: "ambiguous", text: SUBSCRIPTION_ASSISTANT_MESSAGES.which(labelsOf(matches)) };
    }
    const entryId = matches[0].id;
    const before = valuesOf(matches[0]);
    if (parsed.kind === "sub-delete") return { kind: "sub-delete", deletion: { entryId, before } };

    const changes = parsed.set;
    const nothing: SubscriptionMessage = { kind: "message", reason: "nothing", text: SUBSCRIPTION_ASSISTANT_MESSAGES.nothing };
    if (Object.keys(changes).length === 0) return nothing;
    const after: SubscriptionDraft = { ...before };
    if (changes.name !== undefined) after.name = changes.name.trim();
    if (changes.price !== undefined) after.price = changes.price;
    if (changes.currency !== undefined) after.currency = changes.currency.trim().toUpperCase();
    if (changes.period !== undefined) after.period = changes.period.trim().toLowerCase();
    if (changes.day !== undefined) after.day = changes.day;
    if (changes.month !== undefined) after.month = changes.month;
    const problems = problemsOf(after);
    if (Object.keys(problems).length === 0 && sameSubscription(before, after as SubscriptionValues)) return nothing;
    return { kind: "sub-edit", edit: { entryId, before, after, problems, note } };
  } catch {
    return UNCLEAR;
  }
}
