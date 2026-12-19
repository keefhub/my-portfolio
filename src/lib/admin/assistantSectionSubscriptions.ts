import { MONTH_NAMES, SUBSCRIPTION_CURRENCIES, SUBSCRIPTION_FIELDS, checkDraft, periodText, subscriptionKey, subscriptionProblemMessage } from "@/lib/admin/subscriptions";
import { typedInLenient } from "@/lib/admin/assistantText";
import { subscriptionApprove, type DraftPayment, type DraftTag, type SubscriptionDraft } from "@/lib/admin/assistantSubscriptionStore";
import { PAYMENT_TEXTS, draftPaymentProblem, payerCurrencyMessage } from "@/lib/admin/subscriptionPayment";
import { resolveSubscriptionPayment } from "@/lib/admin/assistantSubscriptionPayment";
import { DENIAL, NOT_SET_WORDS, resolveSubscriptionTag, tagTyped, unknownTagMessage } from "@/lib/admin/assistantSubscriptionTag";
import { chainResolvers, keysWithin, namedOrDenied, keepFields, text } from "@/lib/admin/assistantSectionKit";
import type { Checked, Errors, SectionDescriptor, SectionRow } from "@/lib/admin/assistantSectionKit";
import { isObject, listEntryId, requestFailure } from "@/lib/admin/wire";

// The subscriptions section of the assistant. A subscription has its own route and store (assistantSubscriptionStore.ts),
// and its fields can be unset in a proposal, so the draft holds nulls where a stored subscription holds values.

export type { SubscriptionDraft } from "@/lib/admin/assistantSubscriptionStore";

// The reply to a request about more than one subscription: one at a time.
export const SUBSCRIPTIONS_MANY = "The assistant handles one subscription at a time. Ask for one, then ask for the next. Nothing was changed.";

const KEYS = SUBSCRIPTION_FIELDS;
const LABELS: Record<(typeof KEYS)[number], string> = {
  name: "Name",
  price: "Price",
  currency: "Currency",
  period: "Billing period",
  day: "Renewal day",
  month: "Renewal month",
};
const NOT_GIVEN = "Not given";
const ROW_KEYS = [...KEYS, "payment", "tag"] as const;
const TAG_LABEL = "Tag";
const PARTIAL = "The subscription was saved, but its payment or its tag could not be saved. The earlier payment and tag are kept.";

// The value when it is an object with exactly these keys (no other key, none missing), else null.
function exactShape(value: unknown, keys: readonly string[]): Record<string, unknown> | null {
  return isObject(value) && keysWithin(value, keys) && Object.keys(value).length === keys.length ? value : null;
}

// The payment object of a draft, as the model-supplied or wire value holds it, or null when it is not one.
function draftPaymentOf(value: unknown): DraftPayment | null {
  const shaped = exactShape(value, ["payer", "label", "cardCurrency"]);
  if (shaped === null) return null;
  const { payer, label, cardCurrency } = shaped;
  if (typeof payer !== "string" || payer === "" || typeof label !== "string") return null;
  if (cardCurrency === null) return { payer, label, cardCurrency };
  const listed = SUBSCRIPTION_CURRENCIES.find((one) => one === cardCurrency);
  return listed === undefined ? null : { payer, label, cardCurrency: listed };
}

// The tag object of a draft, as the model-supplied or wire value holds it, or null when it is not one.
function draftTagOf(value: unknown): DraftTag | null {
  const shaped = exactShape(value, ["tagId", "label"]);
  if (shaped === null) return null;
  const { tagId, label } = shaped;
  if (typeof label !== "string" || (tagId !== null && typeof tagId !== "string")) return null;
  return { tagId, label };
}

function isListedCurrency(currency: string | null): currency is string {
  return currency !== null && (SUBSCRIPTION_CURRENCIES as readonly string[]).includes(currency);
}

// The payment a working draft keeps once its currency is known: a card of another currency becomes none.
function paymentAfterCurrency(payment: DraftPayment | undefined, currency: string | null): DraftPayment | undefined {
  if (payment === undefined || payment.cardCurrency === null) return payment;
  return isListedCurrency(currency) && draftPaymentProblem(payment, currency) === null ? payment : undefined;
}

function withPayment(draft: SubscriptionDraft, payment: DraftPayment | undefined, tag?: DraftTag): SubscriptionDraft {
  const paid = payment === undefined ? draft : { ...draft, payment };
  return tag === undefined ? paid : { ...paid, tag };
}

function priceValue(price: number | null): string {
  if (price === null) return NOT_GIVEN;
  return Math.abs(price * 100 - Math.round(price * 100)) < 1e-7 ? price.toFixed(2) : String(price);
}

function periodValue(period: string | null): string {
  if (period === null || period === "") return NOT_GIVEN;
  if (period === "monthly" || period === "yearly") return periodText(period);
  return period;
}

function monthValue(month: number | null): string {
  return month === null ? "None" : (MONTH_NAMES[month - 1] ?? String(month));
}

function numberOrNullValue(value: unknown): number | null | undefined {
  if (value === null) return null;
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function textOrNullValue(value: unknown): string | null | undefined {
  if (value === null) return null;
  return typeof value === "string" ? value : undefined;
}

// A wire or stored draft, or null when a field is not what a draft holds.
function parseDraft(value: unknown): SubscriptionDraft | null {
  if (!isObject(value) || !keysWithin(value, ROW_KEYS) || typeof value.name !== "string") return null;
  const price = numberOrNullValue(value.price);
  const currency = textOrNullValue(value.currency);
  const period = textOrNullValue(value.period);
  const day = numberOrNullValue(value.day);
  const month = numberOrNullValue(value.month);
  if (price === undefined || currency === undefined || period === undefined || day === undefined || month === undefined) return null;
  const draft: SubscriptionDraft = { name: value.name, price, currency, period, day, month };
  const payment = value.payment === undefined ? undefined : draftPaymentOf(value.payment);
  const tag = value.tag === undefined ? undefined : draftTagOf(value.tag);
  if (payment === null || tag === null) return null;
  return withPayment(draft, payment, tag);
}

function numberText(value: number | null): string {
  return value === null ? "" : String(value);
}

function rows(c: SubscriptionDraft): SectionRow[] {
  const values: Record<(typeof KEYS)[number], { value: string; raw: string }> = {
    name: { value: c.name.trim() === "" ? NOT_GIVEN : c.name, raw: c.name.trim() },
    price: { value: priceValue(c.price), raw: numberText(c.price) },
    currency: { value: c.currency === null || c.currency === "" ? NOT_GIVEN : c.currency, raw: c.currency ?? "" },
    period: { value: periodValue(c.period), raw: c.period ?? "" },
    day: { value: c.day === null ? NOT_GIVEN : String(c.day), raw: numberText(c.day) },
    month: { value: monthValue(c.month), raw: numberText(c.month) },
  };
  return [
    ...KEYS.map((key) => ({ key: key as string, label: LABELS[key], ...values[key] })),
    { key: "payment", label: PAYMENT_TEXTS.field, value: c.payment?.label ?? PAYMENT_TEXTS.notSet, raw: c.payment?.payer ?? "" },
    { key: "tag", label: TAG_LABEL, value: c.tag?.label ?? PAYMENT_TEXTS.notSet, raw: c.tag === undefined ? "" : (c.tag.tagId ?? `?${c.tag.label}`) },
  ];
}

function trim(c: SubscriptionDraft): SubscriptionDraft {
  return { ...c, name: c.name.trim() };
}

function numberOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function upper(value: unknown): string | null {
  const t = text(value).trim();
  return t === "" ? null : t.toUpperCase();
}

function lower(value: unknown): string | null {
  const t = text(value).trim();
  return t === "" ? null : t.toLowerCase();
}

const MONTH_REGEX = /\bmonth(?:ly|s)?\b|\/\s*mo\b/i;
const YEAR_REGEX = /\b(?:year|yearly|annual|annually|annum)\b|\/\s*yr\b/i;

// A number counts as typed when the instruction holds it; a month also when its name or three-letter name is typed.
function typedValues(values: Record<string, unknown>, instruction: string, isAdd?: boolean): boolean {
  const named = typedInLenient(instruction);
  const numbers = (instruction.match(/\d+(?:\.\d+)?/g) ?? []).map(Number);
  const numberTyped = (value: unknown): boolean => typeof value !== "number" || numbers.includes(Math.abs(value));
  const words: string[] = instruction.toLowerCase().match(/[a-z]+/g) ?? [];
  const monthTyped = (value: unknown): boolean => {
    if (typeof value !== "number" || numberTyped(value)) return true;
    const name: string | undefined = MONTH_NAMES[value - 1];
    return name !== undefined && (words.includes(name.toLowerCase()) || words.includes(name.slice(0, 3).toLowerCase()));
  };
  const periodTyped = (value: unknown): boolean => {
    const period = text(value);
    const key = period.trim().toLowerCase();
    if (key === "") return true;
    // The monthly default belongs to an add the owner did not state as yearly; a change needs a month word.
    if (key === "monthly") return isAdd === true ? !YEAR_REGEX.test(instruction) : MONTH_REGEX.test(instruction);
    if (key === "yearly") return YEAR_REGEX.test(instruction);
    return named(period);
  };
  const paymentTyped = (value: unknown): boolean => namedOrDenied(value, instruction, { notSet: NOT_SET_WORDS, denial: DENIAL, named });
  const tagOk = tagTyped(values, instruction, named);
  // A Cash the owner's words never name is dropped, so the rest of the reply stands and the stored payer is kept.
  if (text(values.payment).trim().toLowerCase() === "cash" && !named("cash")) delete values.payment;
  return (
    tagOk &&
    paymentTyped(values.payment) &&
    named(text(values.name)) &&
    named(text(values.currency)) &&
    periodTyped(values.period) &&
    numberTyped(values.price) &&
    numberTyped(values.day) &&
    monthTyped(values.month)
  );
}

function check(working: SubscriptionDraft): Checked<SubscriptionDraft> {
  const result = checkDraft(working);
  const errors: Errors = {};
  if (!result.ok) {
    for (const field of KEYS) {
      const problem = result.problems[field];
      if (problem !== undefined) errors[field] = subscriptionProblemMessage(problem);
    }
  }
  const payment = working.payment;
  const currency = working.currency;
  if (payment !== undefined && currency !== null && draftPaymentProblem(payment, currency) !== null) {
    errors.payment = payerCurrencyMessage(payment.label, currency);
  }
  if (working.tag !== undefined && working.tag.tagId === null) errors.tag = unknownTagMessage(working.tag.label);
  return { content: trim(working), errors };
}

// The fields the section's own check rejects, sorted.
function rejectedFields(content: SubscriptionDraft): string[] {
  return Object.entries(check(content).errors)
    .filter(([, message]) => message !== undefined)
    .map(([key]) => key)
    .sort();
}

function sameKeys(keys: readonly string[], expected: readonly string[]): boolean {
  const sorted = [...keys].sort();
  return sorted.length === expected.length && sorted.every((key, index) => key === expected[index]);
}

export const subscriptionsSection: SectionDescriptor<SubscriptionDraft> = {
  noun: "subscription",
  article: "a",
  holds: "only a name, a price, a currency, a billing period and a renewal day",
  unclear: "The assistant could not prepare a subscription change from that. Nothing was changed. Try rewording it.",
  endpoint: "/api/admin/subscriptions/",
  fields: [
    { key: "name", kind: "text", role: "name", on: "both" },
    { key: "price", kind: "number", role: "plain", on: "both", nullOnAdd: true },
    { key: "currency", kind: "text", role: "plain", on: "both", nullOnAdd: true },
    { key: "period", kind: "text", role: "plain", on: "both", nullOnAdd: true },
    { key: "day", kind: "number", role: "plain", on: "both", nullOnAdd: true },
    // The renewal month is a number here; an edit may also clear it with null.
    { key: "month", kind: "number", role: "plain", on: "both", nullOnAdd: true, setKind: "nullableNumber" },
    // How it is paid, as the owner's words; the server turns it into a draft payment.
    { key: "payment", kind: "text", role: "plain", on: "both", nullOnAdd: true },
    // Its tag, as the owner's words; the server turns it into a draft tag.
    { key: "tag", kind: "text", role: "plain", on: "both", nullOnAdd: true },
  ],
  rowKeys: ROW_KEYS,
  label: (c) => c.name,
  name: (c) => c.name,
  names: (c) => [c.name],
  rows,
  // A monthly subscription has no renewal month to show on a deletion.
  deletionRows: (c) => rows(c).filter((row) => row.key !== "payment" && row.key !== "tag" && (row.key !== "month" || c.month !== null)).map(({ label, value }) => ({ label, value })),
  toData: (c) => ({
    name: c.name.trim(),
    price: c.price,
    currency: c.currency,
    period: c.period,
    day: c.day,
    month: c.month,
    ...(c.payment === undefined ? {} : { payment: c.payment.payer }),
    ...(c.tag === undefined ? {} : { tag: c.tag }),
  }),
  // A record that is not a draft is a failed read, as the list store treats a record it cannot read; it is never shown as a blank draft.
  fromData: (data) => {
    const draft = parseDraft(data);
    if (draft === null) throw requestFailure();
    return draft;
  },
  parse: parseDraft,
  trim,
  check,
  blank: (fields) => {
    const payment = draftPaymentOf(fields.payment);
    return withPayment(
      {
        name: text(fields.name).trim(),
        price: numberOrNull(fields.price),
        currency: upper(fields.currency),
        period: lower(fields.period),
        day: numberOrNull(fields.day),
        month: numberOrNull(fields.month),
      },
      payment ?? undefined,
      draftTagOf(fields.tag) ?? undefined,
    );
  },
  sameEntry: (a, b) => subscriptionKey(b.name) !== "" && subscriptionKey(a.name) === subscriptionKey(b.name),
  edit: (c, set) => {
    const currency = set.currency !== undefined ? text(set.currency).trim().toUpperCase() : c.currency;
    const named = set.payment !== undefined;
    const typed = draftPaymentOf(set.payment);
    // A payment the edit names is kept as typed (a card of another currency is then the marked row problem); the stored one
    // goes when the new currency is not the card's.
    const payment = named ? (typed ?? undefined) : paymentAfterCurrency(c.payment, currency);
    return {
      working: withPayment(
        {
          name: set.name !== undefined ? text(set.name).trim() : c.name,
          price: set.price !== undefined ? numberOrNull(set.price) : c.price,
          currency,
          period: set.period !== undefined ? text(set.period).trim().toLowerCase() : c.period,
          day: set.day !== undefined ? numberOrNull(set.day) : c.day,
          month: set.month !== undefined ? numberOrNull(set.month) : c.month,
        },
        payment,
        set.tag !== undefined ? (draftTagOf(set.tag) ?? undefined) : c.tag,
      ),
      newFrom: 0,
      duplicates: [],
      missing: null,
    };
  },
  prose: () => "",
  keepStored: (before, after, baseline) => keepFields(before, after, baseline, KEYS),
  extras: {
    rules: {
      // A subscription needs a name on add.
      requiredAdd: ["name"],
      // A delete finds the entries whose name contains the target and never prefers an exact name, so "Netflix" with
      // "Netflix Kids" saved asks which one; a target that normalises to nothing (such as a lone (c) mark) finds no entry.
      findOptions: (forDelete) => ({ containsOnly: forDelete, blankFindsNothing: true }),
      // The entry id of a reply must look like an id of the section's list route.
      entryId: listEntryId,
      // The problems of a proposal are exactly the fields the section's own check rejects, and a stored entry passes the
      // check; the browser reads a reply that breaks either as unusable.
      acceptsProblems: (problems, content) => sameKeys(Object.keys(problems), rejectedFields(content)),
      acceptsStored: (content) => rejectedFields(content).length === 0,
      // A row with a problem is shown as changed on an edit card even when its value did not change (a yearly period with
      // no month leaves the month "None" and still needs the owner's eye).
      rowChanged: (key, changedKeys, problems) => changedKeys.includes(key) || problems[key] !== undefined,
    },
    modelKinds: {
      add: "sub-add",
      edit: "sub-edit",
      delete: "sub-delete",
      flattenSet: true,
      cutOff: true,
      many: { kind: "sub-many", text: SUBSCRIPTIONS_MANY },
    },
    suggestDefaults: { period: "monthly", currency: "SGD" },
    askAmong: (values) => [
      "price",
      "day",
      ...(typeof values.period === "string" && values.period.trim().toLowerCase() === "yearly" ? ["month"] : []),
    ],
    approve: () => subscriptionApprove(),
    resolve: chainResolvers(resolveSubscriptionPayment, resolveSubscriptionTag),
    typed: typedValues,
    disambiguate: (contents) =>
      contents.map((c) =>
        contents.filter((other) => other.name === c.name).length > 1
          ? `${c.name} (${c.currency ?? ""} ${(c.price ?? 0).toFixed(2)}, ${periodValue(c.period)})`
          : c.name,
      ),
    duplicate: (c) => `A subscription named "${c.name.trim()}" already exists. A second one will be added.`,
    messages: {
      rejected: "Nothing was saved.",
      gone: (label) => `"${label}" no longer exists. The change could not be saved and nothing was changed.`,
      goneDelete: (label) => `"${label}" no longer exists. Nothing was deleted.`,
      partial: PARTIAL,
    },
  },
};
