import { typedChecks } from "@/lib/admin/assistantReader";
import { sectionOf } from "@/lib/admin/assistantListSections";
import type { ListSection } from "@/lib/admin/assistantListSections";
import type { FieldKind, FieldRole, SectionField } from "@/lib/admin/assistantSectionKit";
import { isMonthText } from "@/lib/admin/months";
import { isBoolean, isNumber, isString, isStringList, nullable, partial, where } from "@/lib/admin/wire";
import type { Guard } from "@/lib/admin/wire";

// The values a list reply carries (fields of an add, set of an edit): which keys each section accepts, what each must look
// like, and the checks that every value was typed in the instruction. The keys, kinds and roles are the section's own
// (its descriptor's fields); nothing here knows a key. Client-safe: it reads nothing and writes nothing.

const LIST_MAX = 50;
export const LEFT_OUT_MAX = 5;

const finite = where(isNumber, Number.isFinite);
const GUARDS: Record<FieldKind, Guard<unknown>> = {
  text: isString,
  month: where(isString, isMonthText),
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

export function readAddValues(section: ListSection, source: unknown): Record<string, unknown> | null {
  const read = readValues(source, takenBy(section, "add"));
  return read === null || sectionOf(section).rules.requiredAdd.some((key) => typeof read[key] !== "string") ? null : read;
}

export function readSetValues(section: ListSection, source: unknown): Record<string, unknown> | null {
  return readValues(source === undefined ? {} : source, takenBy(section, "set"));
}

// What the section says a key is for; a key it does not declare has no shared check.
function roleOf(fields: readonly SectionField[], key: string): FieldRole {
  return fields.find((field) => field.key === key)?.role ?? "plain";
}

export function stringsOf(value: unknown): string[] {
  if (typeof value === "string") return [value];
  return Array.isArray(value) ? value.filter(isString) : [];
}

const CURRENT_WORDS = /\b(?:now|present|current|currently|today|ongoing|to date|still)\b/i;
const MONTH_FULL = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

function monthTyped(month: string, instruction: string): boolean {
  if (instruction.includes(month)) return true;
  const year = month.slice(0, 4);
  const number = Number(month.slice(5, 7));
  const full = MONTH_FULL[number - 1];
  const name = `(?:${full}|${full.slice(0, 3)})`;
  const gap = "[\\s.,]*(?:of\\s+)?";
  const padded = String(number).padStart(2, "0");
  const dated = [
    `\\b${name}${gap}${year}\\b`,
    `\\b${year}${gap}${name}\\b`,
    `\\b0?${number}\\s*/\\s*${year}\\b`,
    `\\b${year}\\s*/\\s*${padded}\\b`,
  ];
  return dated.some((pattern) => new RegExp(pattern, "i").test(instruction));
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
