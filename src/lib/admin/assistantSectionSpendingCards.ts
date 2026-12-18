import { SUBSCRIPTION_CURRENCIES } from "@/lib/admin/subscriptions";
import { cardProblemMessage, checkCardRename } from "@/lib/admin/spending";
import { tagKey } from "@/lib/admin/taskTags";
import { CARDS_ENDPOINT, cardApprove, type CardContent } from "@/lib/admin/assistantMoneyApprove";
import { cardDependents } from "@/lib/admin/assistantMoneyData";
import { cappedNames, keepFields, keysWithin, orNone, text } from "@/lib/admin/assistantSectionKit";
import type { Checked, Errors, SectionDescriptor } from "@/lib/admin/assistantSectionKit";
import { hasOnlyKeys, isObject } from "@/lib/admin/wire";

// The spending cards section of the assistant: a card holds a name and one currency, and the currency is set on add and never
// changed. An edit that names another currency remembers it (typedCurrency) only so the problem can be shown on its row.

export type CardDraft = CardContent & { typedCurrency?: string };

const KEYS = ["name", "currency"] as const;
const CHANGE_REFUSED = "A card's currency cannot be changed.";

function trim(c: CardDraft): CardDraft {
  return { ...c, name: c.name.trim() };
}

function upper(value: unknown): string {
  return text(value).trim().toUpperCase();
}

function shownCurrency(c: CardDraft): string {
  return c.typedCurrency ?? c.currency;
}

function check(working: CardDraft): Checked<CardDraft> {
  const errors: Errors = {};
  const name = checkCardRename(working.name, [], "");
  if (!name.ok) errors.name = cardProblemMessage(name.problem);
  if (working.typedCurrency !== undefined) errors.currency = CHANGE_REFUSED;
  else if (!SUBSCRIPTION_CURRENCIES.some((code) => code === working.currency)) errors.currency = cardProblemMessage("currency-invalid");
  return { content: name.ok ? { ...working, name: name.name } : trim(working), errors };
}

// A currency counts as typed when the instruction holds it as a whole word; a blank one passes.
function typedValues(values: Record<string, unknown>, instruction: string): boolean {
  const currency = text(values.currency).trim();
  if (currency === "") return true;
  return new RegExp("(?<![\\p{L}\\p{N}])" + currency.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?![\\p{L}\\p{N}])", "iu").test(instruction);
}

export const spendingCardsSection: SectionDescriptor<CardDraft> = {
  noun: "card",
  article: "a",
  holds: "only a name and one currency",
  unclear: "The assistant could not prepare a card change from that. Nothing was changed. Try rewording it.",
  endpoint: CARDS_ENDPOINT,
  fields: [
    { key: "name", kind: "text", role: "name", on: "both", nullOnAdd: true },
    { key: "currency", kind: "text", role: "plain", on: "both", nullOnAdd: true },
  ],
  rowKeys: KEYS,
  label: (c) => c.name,
  name: (c) => c.name,
  names: (c) => [c.name],
  rows: (c) => [
    { key: "name", label: "Name", value: orNone(c.name), raw: c.name.trim() },
    { key: "currency", label: "Currency", value: orNone(shownCurrency(c)), raw: shownCurrency(c) },
  ],
  deletionRows: (c) => [
    { label: "Name", value: orNone(c.name) },
    { label: "Currency", value: orNone(c.currency) },
  ],
  toData: (c) => ({ name: c.name.trim(), currency: c.currency }),
  fromData: (data) => {
    if (!isObject(data) || typeof data.name !== "string" || typeof data.currency !== "string") throw new Error("A card is not readable.");
    return { name: data.name, currency: data.currency };
  },
  parse: (value) => {
    if (!isObject(value) || !keysWithin(value, [...KEYS, "typedCurrency"]) || typeof value.name !== "string" || typeof value.currency !== "string") return null;
    if (value.typedCurrency === undefined) return hasOnlyKeys(value, [...KEYS]) ? { name: value.name, currency: value.currency } : null;
    return typeof value.typedCurrency === "string" ? { name: value.name, currency: value.currency, typedCurrency: value.typedCurrency } : null;
  },
  trim,
  check,
  blank: (fields) => ({ name: text(fields.name).trim(), currency: upper(fields.currency) }),
  sameEntry: (a, b) => tagKey(b.name) !== "" && tagKey(a.name) === tagKey(b.name),
  edit: (c, set) => {
    const named = set.currency === undefined ? "" : upper(set.currency);
    const refused = named !== "" && named !== c.currency.toUpperCase();
    return {
      working: {
        name: set.name !== undefined ? text(set.name).trim() : c.name,
        currency: c.currency,
        ...(refused ? { typedCurrency: named } : {}),
      },
      newFrom: 0,
      duplicates: [],
      missing: null,
    };
  },
  prose: () => "",
  keepStored: (before, after, baseline) => keepFields(before, after, baseline, KEYS),
  extras: {
    modelKinds: { add: "card-add", edit: "card-edit", delete: "card-delete", flattenSet: true, cutOff: true },
    rules: {
      findOptions: () => ({ containsOnly: false, blankFindsNothing: true }),
      blankTargetFindsNothing: true,
      uniqueName: true,
      acceptsProblems: (problems) => keysWithin(problems, KEYS),
    },
    suggestDefaults: { currency: "SGD" },
    typed: typedValues,
    duplicate: () => cardProblemMessage("duplicate"),
    approve: () => cardApprove(),
    dependents: async (entry, loaders) => {
      if (loaders.readMoneyData === undefined) throw new Error("The cards could not be read.");
      const { subscriptions, repayments } = cardDependents(entry.id, await loaders.readMoneyData());
      const names = subscriptions.map((subscription) => subscription.name);
      const count = names.length;
      return [
        "Its monthly amounts will be removed.",
        repayments === 0 ? "No repayments are recorded on it." : `${repayments} ${repayments === 1 ? "repayment" : "repayments"} will be removed.`,
        count === 0
          ? "No subscription is paid by this card."
          : `The payment ${count === 1 ? "link" : "links"} of ${count} ${count === 1 ? "subscription" : "subscriptions"} will be removed: ${cappedNames(names)}.`,
        "The subscriptions are kept.",
      ];
    },
  },
};
