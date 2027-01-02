import { checkDraftedText, type DraftCheck } from "@/lib/admin/assistantDraft";
import type { FromEntry } from "@/lib/admin/assistantParse";
import { typedChecks } from "@/lib/admin/assistantReader";
import { suggestSubject } from "@/lib/admin/assistantSuggest";
import { CURRENT_WORDS, monthTyped, readFacts, type FactRecord, type ReadFactsResult } from "@/lib/admin/assistantWorkedOut";
import { sectionOf } from "@/lib/admin/assistantListSections";
import type { ListSection } from "@/lib/admin/assistantListSections";
import type { FieldKind, FieldRole, SectionField } from "@/lib/admin/assistantSectionKit";
import { isBoolean, isNumber, isObject, isString, isStringList, nullable, partial, where } from "@/lib/admin/wire";
import type { Guard } from "@/lib/admin/wire";

// The values a list reply carries (fields of an add, set of an edit): which keys each section accepts, what each must look
// like, and the checks of where every value came from. The keys, kinds, roles and fact rules are the section's own (its
// descriptor's fields); nothing here knows a key. Client-safe: it reads nothing and writes nothing.

const LIST_MAX = 50;
export const LEFT_OUT_MAX = 5;

const finite = where(isNumber, Number.isFinite);
const GUARDS: Record<FieldKind, Guard<unknown>> = {
  text: isString,
  month: isString,
  flag: isBoolean,
  list: where(isStringList, (list) => list.length <= LIST_MAX),
  number: finite,
  nullableNumber: nullable(finite),
};

export const isLeftOut = where(isStringList, (list) => list.length <= LEFT_OUT_MAX);

// The keys a section takes on an add or an edit, each with the kind its value must have and whether a null is dropped.
type Taken = { kind: FieldKind; nullable: boolean };

function takenBy(section: ListSection, on: "add" | "set"): Record<string, Taken> {
  const taken: Record<string, Taken> = {};
  for (const field of sectionOf(section).fields) {
    if (field.on !== "both" && field.on !== on) continue;
    taken[field.key] = { kind: on === "set" ? (field.setKind ?? field.kind) : field.kind, nullable: on === "add" && field.nullOnAdd === true };
  }
  return taken;
}

// The values of a reply, or null when it holds a key the section does not take or a value that does not fit its key.
// A null for a key that may be left empty is dropped.
function readValues(source: unknown, taken: Record<string, Taken>): Record<string, unknown> | null {
  const guards: Record<string, Guard<unknown>> = {};
  for (const [key, { kind, nullable: leftEmpty }] of Object.entries(taken)) guards[key] = leftEmpty ? nullable(GUARDS[kind]) : GUARDS[kind];
  if (!partial(guards)(source)) return null;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(source)) {
    if (value === null && taken[key]?.nullable === true) continue;
    out[key] = value;
  }
  return out;
}

// Whether every field of the section says how its value is read from the owner's words.
export function declaresFacts(section: ListSection): boolean {
  return sectionOf(section).fields.every((field) => field.fact !== undefined);
}

// A null the reply explains with quoted words ("said, not understood") is kept for the fact rule, past the shape guards.
function readHeard(source: unknown, taken: Record<string, Taken>, from: readonly FromEntry[]): Record<string, unknown> | null {
  if (!isObject(source)) return readValues(source, taken);
  const unsaid = Object.keys(source).filter(
    (key) => source[key] === null && Object.hasOwn(taken, key) && from.some((entry) => entry.field === key),
  );
  const read = readValues(Object.fromEntries(Object.entries(source).filter(([key]) => !unsaid.includes(key))), taken);
  return read === null ? null : { ...read, ...Object.fromEntries(unsaid.map((key) => [key, null])) };
}

export function readAddValues(section: ListSection, source: unknown, from: readonly FromEntry[] = []): Record<string, unknown> | null {
  const taken = takenBy(section, "add");
  const read = declaresFacts(section) ? readHeard(source, taken, from) : readValues(source, taken);
  const missing = (key: string): boolean => typeof read?.[key] !== "string" && read?.[key] !== null;
  return read === null || sectionOf(section).rules.requiredAdd.some(missing) ? null : read;
}

export function readSetValues(section: ListSection, source: unknown, from: readonly FromEntry[] = []): Record<string, unknown> | null {
  const set = source === undefined ? {} : source;
  const taken = takenBy(section, "set");
  return declaresFacts(section) ? readHeard(set, taken, from) : readValues(set, taken);
}

// What the owner said in this turn and what the reply quoted of it.
export type Heard = { instruction: string; today: string; from: readonly FromEntry[]; earlier: readonly FromEntry[] };

function factsOn(section: ListSection, on: "add" | "set"): FactRecord {
  return Object.fromEntries(
    sectionOf(section).fields.flatMap((field) =>
      field.fact !== undefined && (field.on === "both" || field.on === on) ? [[field.key, field.fact]] : [],
    ),
  );
}

function factsRead(section: ListSection, facts: FactRecord, values: Record<string, unknown>, heard: Heard): ReadFactsResult | null {
  const subject = suggestSubject(section);
  if (subject === null) return null;
  const { instruction: ownerWords, today, from, earlier } = heard;
  return readFacts({ facts, values, from, earlier, ownerWords, today, subject });
}

// The values of a section that declares facts, each read by its rule; a null nobody explained is dropped.
export function readSectionFacts(section: ListSection, on: "add" | "set", values: Record<string, unknown>, heard: Heard): ReadFactsResult | null {
  const record = factsOn(section, on);
  // What stands under `set` changes an existing entry.
  const read = on === "add" ? factsRead(section, record, values, heard) : factsRead(section, { set: record }, { set: values }, heard);
  if (read === null) return null;
  const held = on === "add" ? read.values : (read.values.set as Record<string, unknown>);
  return { ...read, values: Object.fromEntries(Object.entries(held).filter(([, value]) => value !== null)) };
}

// The words a target is found by: the owner's own, else the ones the reply quoted for it; null when neither names it.
export function readTarget(section: ListSection, target: string, heard: Heard): string | null {
  const read = factsRead(section, { target: "target" }, { target }, heard);
  return read === null || read.absent.length > 0 ? null : String(read.values.target);
}

// The drafted texts, and the web addresses of the lists of names, checked against the owner's words and the stored entry.
export function checkSectionDrafts(
  section: ListSection,
  values: Record<string, unknown>,
  backing: string,
  heard: Heard,
): DraftCheck {
  const drafts = sectionOf(section).fields.flatMap((field) => {
    const declared = typeof field.fact === "string" ? { fact: field.fact, row: undefined } : field.fact;
    const linksOnly = declared?.fact === "name" && field.kind === "list";
    if (declared?.fact !== "drafted" && !linksOnly) return [];
    const texts = stringsOf(values[field.key]).map((text) => ({ key: field.key, text, linksOnly }));
    return texts.map((draft) => ({ draft, row: declared.row ?? field.key }));
  });
  const check = checkDraftedText({ texts: drafts.map(({ draft }) => draft), from: heard.from, backing, ownerWords: heard.instruction });
  const rowOf = (key: string): string => drafts.find(({ draft }) => draft.key === key)?.row ?? key;
  return { worked: check.worked.map((mark) => ({ ...mark, key: rowOf(mark.key) })), unbacked: check.unbacked };
}

// What the section says a key is for; a key it does not declare has no shared check.
function roleOf(fields: readonly SectionField[], key: string): FieldRole {
  return fields.find((field) => field.key === key)?.role ?? "plain";
}

export function stringsOf(value: unknown): string[] {
  if (typeof value === "string") return [value];
  return Array.isArray(value) ? value.filter(isString) : [];
}

// Whether every value, the target and the left-out details were typed in the instruction.
export function valuesTyped(
  section: ListSection,
  values: Record<string, unknown>,
  target: string | null,
  leftOut: readonly string[],
  instruction: string,
): boolean {
  const { named, target: targetIsTyped, leftOut: leftOutIsTyped } = typedChecks(instruction, sectionOf(section).rules.typing);
  if (target !== null && !targetIsTyped(target)) return false;
  const { fields } = sectionOf(section);
  for (const [key, value] of Object.entries(values)) {
    const role = roleOf(fields, key);
    if (role === "name" && !stringsOf(value).every(named)) return false;
    if (role === "link" && typeof value === "string" && value.trim() !== "" && !instruction.includes(value.trim())) return false;
    if (role === "month" && typeof value === "string" && !monthTyped(value, instruction)) return false;
    if (role === "current" && value === true && !CURRENT_WORDS.test(instruction)) return false;
  }
  const { typed } = sectionOf(section);
  if (typed !== undefined && !typed(values, instruction, target === null)) return false;
  return leftOutIsTyped(leftOut);
}

// Whether the numbers and web addresses of the section's prose values appear in the haystack.
export function proseSafe(section: ListSection, values: Record<string, unknown>, haystackOf: (key: string) => string): boolean {
  const { fields } = sectionOf(section);
  for (const [key, value] of Object.entries(values)) {
    const role = roleOf(fields, key);
    if (role !== "prose" && role !== "plain") continue;
    const haystack = haystackOf(key);
    for (const prose of stringsOf(value)) {
      const tokens = [...(role === "prose" ? (prose.match(/\d+/g) ?? []) : []), ...(prose.match(/https?:\/\/\S+/gi) ?? [])];
      if (!tokens.every((token) => haystack.includes(token))) return false;
    }
  }
  return true;
}
