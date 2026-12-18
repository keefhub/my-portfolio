import { amountText } from "@/lib/admin/subscriptions";
import { cashCurrency, currentSpendingMonth } from "@/lib/admin/spending";
import { checkOffset, offsetProblemMessage } from "@/lib/admin/spendingOffsets";
import type { OffsetProblem } from "@/lib/admin/spendingOffsets";
import { isMonthText } from "@/lib/admin/months";
import { monthOfWords, monthText, monthWordTyped, wordTyped } from "@/lib/admin/assistantMonth";
import { matchSource, sourceQuestion } from "@/lib/admin/assistantMoneySource";
import { OFFSETS_ENDPOINT, offsetApprove, type OffsetContent } from "@/lib/admin/assistantMoneyApprove";
import { keepFields, keysWithin, orNone, text } from "@/lib/admin/assistantSectionKit";
import type { Checked, Errors, Resolver, SectionDescriptor } from "@/lib/admin/assistantSectionKit";
import { isObject } from "@/lib/admin/wire";

// The friend repayments section of the assistant: a repayment holds a note, an amount, the card or Cash that received it and a
// month. No currency is typed or stored: it is the card's (Cash takes the income's) and is carried for display only
// (sourceLabel and currency), so toData never holds them.

export type OffsetDraft = OffsetContent;

const KEYS = ["note", "amount", "source", "month"] as const;
const DISPLAY_KEYS = ["sourceLabel", "currency"] as const;

function trim(c: OffsetDraft): OffsetDraft {
  return { ...c, note: c.note.trim() };
}

function cents(amount: number): number {
  return Math.round(amount * 100);
}

function amountShown(c: OffsetDraft): string {
  return Number.isFinite(c.amount) ? amountText(c.currency ?? "SGD", cents(c.amount)) : orNone("");
}

function monthShown(month: string): string {
  return isMonthText(month) ? monthText(month) : orNone(month);
}

function rowOfProblem(problem: OffsetProblem): "note" | "amount" | "month" {
  if (problem.startsWith("note-")) return "note";
  return problem === "month-invalid" ? "month" : "amount";
}

function check(working: OffsetDraft): Checked<OffsetDraft> {
  const errors: Errors = {};
  const result = checkOffset(working);
  if (result.ok) return { content: { ...working, note: result.offset.note, amount: result.offset.amount }, errors };
  errors[rowOfProblem(result.problem)] = offsetProblemMessage(result.problem);
  return { content: trim(working), errors };
}

function blank(fields: Record<string, unknown>): OffsetDraft {
  return {
    note: text(fields.note).trim(),
    amount: typeof fields.amount === "number" ? fields.amount : 0,
    source: text(fields.source).trim(),
    sourceLabel: text(fields.sourceLabel),
    currency: typeof fields.currency === "string" ? fields.currency : null,
    month: text(fields.month).trim(),
  };
}

// A number counts as typed when a number of the instruction (commas removed) has that value; a source or month when the
// instruction holds its words as a whole word; a blank one passes.
function typedValues(values: Record<string, unknown>, instruction: string, isAdd?: boolean): boolean {
  const { amount, source, month } = values;
  if (typeof amount === "number") {
    const numbers = (instruction.replace(/(\d),(?=\d)/g, "$1").match(/\d+(?:\.\d+)?/g) ?? []).map(Number);
    if (!numbers.includes(amount)) return false;
  }
  // An add that lacks its note or amount is only answered with the question about them; its other words are never shown.
  if (isAdd === true && (typeof values.note !== "string" || values.note.trim() === "" || typeof amount !== "number")) return true;
  if (typeof source === "string" && source.trim() !== "" && !wordTyped(source, instruction)) return false;
  if (typeof month === "string" && month.trim() !== "" && !monthWordTyped(month, instruction)) return false;
  return true;
}

// The typed card or Cash becomes its id, its label and its currency; the typed month becomes YYYY-MM (a month the section
// cannot read stays as typed and is a problem of its row). A source that is not one single card or Cash is one question.
const resolve: Resolver<OffsetDraft> = async (values, { stored, loaders, today }) => {
  const out: Record<string, unknown> = { ...values };
  const month = text(values.month).trim();
  if (month !== "") {
    const read = monthOfWords(month, today);
    if (read !== null) out.month = read;
  }
  const typedSource = text(values.source).trim();
  if (stored === null || typedSource !== "") {
    if (loaders.readMoneyData === undefined) throw new Error("The cards could not be read.");
    const data = await loaders.readMoneyData();
    const found = matchSource(typedSource, data.cards);
    if (found.kind !== "one") {
      const note = text(values.note).trim() || stored?.note.trim() || "";
      return { kind: "message", message: { kind: "message", reason: "ask", text: sourceQuestion("repayment", note === "" ? null : note, data.cards) } };
    }
    out.source = found.item.source;
    out.sourceLabel = found.item.label;
    out.currency = found.item.currency ?? cashCurrency(data.income);
  }
  return { kind: "values", values: out };
};

export const spendingOffsetsSection: SectionDescriptor<OffsetDraft> = {
  noun: "repayment",
  article: "a",
  holds: "only a note, an amount, a card or Cash and a month",
  unclear: "The assistant could not prepare a repayment change from that. Nothing was changed. Try rewording it.",
  endpoint: OFFSETS_ENDPOINT,
  fields: [
    { key: "note", kind: "text", role: "name", on: "both", nullOnAdd: true },
    { key: "amount", kind: "number", role: "plain", on: "both", nullOnAdd: true },
    { key: "source", kind: "text", role: "plain", on: "both", nullOnAdd: true },
    { key: "month", kind: "text", role: "plain", on: "both", nullOnAdd: true },
  ],
  rowKeys: KEYS,
  label: (c) => c.note,
  name: (c) => c.note,
  names: (c) => [c.note],
  rows: (c) => [
    { key: "note", label: "Note", value: orNone(c.note), raw: c.note.trim() },
    { key: "amount", label: "Amount", value: amountShown(c), raw: `${c.currency ?? ""} ${c.amount}` },
    { key: "source", label: "Source", value: orNone(c.sourceLabel), raw: c.source },
    { key: "month", label: "Month", value: monthShown(c.month), raw: c.month },
  ],
  deletionRows: (c) => [
    { label: "Note", value: orNone(c.note) },
    { label: "Amount", value: amountShown(c) },
    { label: "Source", value: orNone(c.sourceLabel) },
    { label: "Month", value: monthShown(c.month) },
  ],
  toData: (c) => ({ note: c.note.trim(), amount: c.amount, source: c.source, month: c.month }),
  fromData: (data) => {
    if (!isObject(data) || typeof data.note !== "string" || typeof data.amount !== "number" || typeof data.source !== "string" || typeof data.month !== "string") {
      throw new Error("A repayment is not readable.");
    }
    return { note: data.note, amount: data.amount, source: data.source, sourceLabel: "", currency: null, month: data.month };
  },
  parse: (value) => {
    if (!isObject(value) || !keysWithin(value, [...KEYS, ...DISPLAY_KEYS])) return null;
    const { note, amount, source, month, sourceLabel = "", currency = null } = value;
    if (typeof note !== "string" || typeof amount !== "number" || typeof source !== "string" || typeof month !== "string") return null;
    if (typeof sourceLabel !== "string" || (currency !== null && typeof currency !== "string")) return null;
    return { note, amount, source, sourceLabel, currency, month };
  },
  trim,
  check,
  blank,
  sameEntry: () => false,
  edit: (c, set) => {
    const moved = set.source !== undefined;
    return {
      working: {
        note: set.note !== undefined ? text(set.note).trim() : c.note,
        amount: typeof set.amount === "number" ? set.amount : c.amount,
        source: moved ? text(set.source).trim() : c.source,
        sourceLabel: set.sourceLabel !== undefined ? text(set.sourceLabel) : c.sourceLabel,
        currency: typeof set.currency === "string" ? set.currency : c.currency,
        month: set.month !== undefined ? text(set.month).trim() : c.month,
      },
      newFrom: 0,
      duplicates: [],
      missing: null,
    };
  },
  prose: () => "",
  keepStored: (before, after, baseline) => keepFields(before, after, baseline, [...KEYS, ...DISPLAY_KEYS]),
  extras: {
    modelKinds: { add: "repay-add", edit: "repay-edit", delete: "repay-delete", flattenSet: true, cutOff: true },
    rules: {
      findOptions: () => ({ containsOnly: false, blankFindsNothing: true }),
      blankTargetFindsNothing: true,
      acceptsProblems: (problems) => keysWithin(problems, KEYS),
    },
    suggestDefaults: (today) => ({ month: currentSpendingMonth(today) }),
    askAmong: () => ["note", "amount"],
    askTogether: true,
    resolve,
    typed: typedValues,
    // The lines that tell repayments of one note apart: the owner's reply is read against them.
    disambiguate: (contents) => contents.map((c) => `${c.note.trim()} (${monthShown(c.month)}, ${amountShown(c)})`),
    approve: () => offsetApprove(),
  },
};
