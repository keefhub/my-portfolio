import { draftMarks } from "@/lib/admin/assistantDraft";
import type { Heard } from "@/lib/admin/assistantReader";
import type { FromEntry } from "@/lib/admin/assistantParse";
import type { SuggestSubject } from "@/lib/admin/assistantSuggest";
import { readFacts, type FactDecl, type FactRecord, type ReadFactsResult, type WorkedMark } from "@/lib/admin/assistantWorkedOut";
import { sectionOf } from "@/lib/admin/assistantListSections";
import type { ListSection } from "@/lib/admin/assistantListSections";
import type { FieldKind } from "@/lib/admin/assistantSectionKit";
import { isBoolean, isNumber, isObject, isString, isStringList, nullable, partial, where } from "@/lib/admin/wire";
import type { Guard } from "@/lib/admin/wire";

// The values a list reply carries (fields of an add, set of an edit): which keys each section accepts, what each must look
// like, and the checks of where every value came from. The keys, kinds and fact rules are the section's own (its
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
  const read = readHeard(source, taken, from);
  const missing = (key: string): boolean => typeof read?.[key] !== "string" && read?.[key] !== null;
  return read === null || sectionOf(section).rules.requiredAdd.some(missing) ? null : read;
}

export function readSetValues(section: ListSection, source: unknown, from: readonly FromEntry[] = []): Record<string, unknown> | null {
  const set = source === undefined ? {} : source;
  const taken = takenBy(section, "set");
  return readHeard(set, taken, from);
}

function factsOn(section: ListSection, on: "add" | "set"): FactRecord {
  return Object.fromEntries(
    sectionOf(section).fields.flatMap((field) => (field.on === "both" || field.on === on ? [[field.key, field.fact]] : [])),
  );
}

function factsRead(section: ListSection, facts: FactRecord, values: Record<string, unknown>, heard: Heard): ReadFactsResult {
  const subject: SuggestSubject = section;
  const { instruction: ownerWords, today, from, earlier } = heard;
  return readFacts({ facts, values, from, earlier, ownerWords, today, subject });
}

// The values of a section, each read by its rule. A null nobody explained is dropped, unless it clears a stored value. A
// key the section's resolver asks about keeps the reply's words when nothing backs them.
export function readSectionFacts(section: ListSection, on: "add" | "set", values: Record<string, unknown>, heard: Heard): ReadFactsResult {
  const record = factsOn(section, on);
  // What stands under `set` changes an existing entry.
  const read = on === "add" ? factsRead(section, record, values, heard) : factsRead(section, { set: record }, { set: values }, heard);
  const held = on === "add" ? read.values : (read.values.set as Record<string, unknown>);
  const { fields, resolverAsks = [] } = sectionOf(section);
  const clears = (key: string): boolean => on === "set" && fields.some((field) => field.key === key && field.setKind === "nullableNumber");
  const left = read.absent.filter((key) => resolverAsks.includes(key));
  return {
    ...read,
    absent: read.absent.filter((key) => !left.includes(key)),
    values: {
      ...Object.fromEntries(Object.entries(held).filter(([key, value]) => value !== null || clears(key))),
      ...Object.fromEntries(left.map((key) => [key, values[key]])),
    },
  };
}

// The words a target is found by: the owner's own, else the ones the reply quoted for it; null when neither names it.
export function readTarget(section: ListSection, target: string, heard: Heard): string | null {
  const read = factsRead(section, { target: "target" }, { target }, heard);
  return read.absent.length > 0 ? null : String(read.values.target);
}

const declaredOf = (fact: FactDecl) => (typeof fact === "string" ? { fact, row: undefined } : fact);

// The values of a section under the card row each marks.
export function rowValues(section: ListSection, values: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    sectionOf(section).fields.flatMap((field) =>
      values[field.key] === undefined ? [] : [[declaredOf(field.fact).row ?? field.key, values[field.key]]],
    ),
  );
}

// The marks of the drafted texts and of the web addresses of the lists of names, checked against the owner's words and the
// stored entry; null when one has no basis.
export function sectionDraftMarks(section: ListSection, values: Record<string, unknown>, backing: string, heard: Heard): WorkedMark[] | null {
  const drafts = sectionOf(section).fields.flatMap((field) => {
    const declared = declaredOf(field.fact);
    const linksOnly = declared.fact === "name" && field.kind === "list";
    if (declared.fact !== "drafted" && !linksOnly) return [];
    const texts = stringsOf(values[field.key]).map((text) => ({ key: field.key, text, linksOnly }));
    return texts.map((draft) => ({ draft, row: declared.row ?? field.key }));
  });
  const marks = draftMarks(drafts.map(({ draft }) => draft), backing, heard);
  const rowOf = (key: string): string => drafts.find(({ draft }) => draft.key === key)?.row ?? key;
  return marks === null ? null : marks.map((mark) => ({ ...mark, key: rowOf(mark.key) }));
}

export function stringsOf(value: unknown): string[] {
  if (typeof value === "string") return [value];
  return Array.isArray(value) ? value.filter(isString) : [];
}
