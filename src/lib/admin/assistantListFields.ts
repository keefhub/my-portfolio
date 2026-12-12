import { typedChecks } from "@/lib/admin/assistantReader";
import { sectionOf } from "@/lib/admin/assistantListSections";
import type { ListSection } from "@/lib/admin/assistantListSections";
import { isMonthText } from "@/lib/admin/months";
import { isBoolean, isNumber, isString, isStringList, nullable, partial, where } from "@/lib/admin/wire";
import type { Guard } from "@/lib/admin/wire";

// The values a list reply carries (fields of an add, set of an edit): which keys each section accepts, what each must look
// like, and the checks that every value was typed in the instruction. Client-safe: it reads nothing and writes nothing.

type FieldKind = "text" | "month" | "flag" | "list" | "number" | "nullableNumber";

const ADD_FIELDS: Record<ListSection, Record<string, FieldKind>> = {
  certifications: { name: "text", link: "text", badge: "text" },
  experience: { title: "text", company: "text", start: "month", end: "month", current: "flag", description: "text", details: "list" },
  projects: { title: "text", description: "text", tech: "list", github: "text", demo: "text" },
  "tech-stack": { category: "text", tools: "list" },
  subscriptions: { name: "text", price: "number", currency: "text", period: "text", day: "number", month: "number" },
};
const NULLABLE_ADD = new Set(["end", "github", "demo", "link", "badge", "price", "currency", "period", "day", "month"]);

const SET_FIELDS: Record<ListSection, Record<string, FieldKind>> = {
  certifications: { name: "text", link: "text", badge: "text" },
  experience: { title: "text", company: "text", description: "text", start: "month", end: "month", current: "flag", addDetails: "list" },
  projects: { title: "text", description: "text", github: "text", demo: "text", addTech: "list", removeTech: "list" },
  "tech-stack": { category: "text", addTools: "list", removeTools: "list" },
  subscriptions: { name: "text", price: "number", currency: "text", period: "text", day: "number", month: "nullableNumber" },
};

const NAME_KEYS = new Set(["name", "title", "company", "category", "tech", "tools", "addTech", "removeTech", "addTools", "removeTools"]);
const LINK_KEYS = new Set(["github", "demo", "link", "badge"]);
const PROSE_KEYS = new Set(["description", "details", "addDetails"]);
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

// The values of a reply, or null when it holds a key the section does not take or a value that does not fit its key.
// A null for a key that may be left empty is dropped.
function readValues(source: unknown, allowed: Record<string, FieldKind>, nullableKeys: ReadonlySet<string>): Record<string, unknown> | null {
  const guards: Record<string, Guard<unknown>> = {};
  for (const [key, kind] of Object.entries(allowed)) guards[key] = nullableKeys.has(key) ? nullable(GUARDS[kind]) : GUARDS[kind];
  if (!partial(guards)(source)) return null;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(source)) {
    if (value === null && nullableKeys.has(key)) continue;
    out[key] = value;
  }
  return out;
}

export function readAddValues(section: ListSection, source: unknown): Record<string, unknown> | null {
  const read = readValues(source, ADD_FIELDS[section], NULLABLE_ADD);
  return read === null || sectionOf(section).rules.requiredAdd.some((key) => typeof read[key] !== "string") ? null : read;
}

export function readSetValues(section: ListSection, source: unknown): Record<string, unknown> | null {
  return readValues(source === undefined ? {} : source, SET_FIELDS[section], new Set());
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
  const { named, target: targetIsTyped, leftOut: leftOutIsTyped } = typedChecks(instruction, sectionOf(section).rules.strictNames ? "strict" : "lenient");
  if (target !== null && !targetIsTyped(target)) return false;
  for (const [key, value] of Object.entries(values)) {
    if (NAME_KEYS.has(key) && !stringsOf(value).every(named)) return false;
    if (LINK_KEYS.has(key) && typeof value === "string" && value.trim() !== "" && !instruction.includes(value.trim())) return false;
    if ((key === "start" || key === "end") && typeof value === "string" && !monthTyped(value, instruction)) return false;
    if (key === "current" && value === true && !CURRENT_WORDS.test(instruction)) return false;
  }
  const { typed } = sectionOf(section);
  if (typed !== undefined && !typed(values, instruction)) return false;
  return leftOutIsTyped(leftOut);
}

// Whether the numbers and web addresses of the prose values appear in the haystack.
export function proseSafe(values: Record<string, unknown>, haystackOf: (key: string) => string): boolean {
  for (const [key, value] of Object.entries(values)) {
    if (!PROSE_KEYS.has(key)) continue;
    const haystack = haystackOf(key);
    for (const prose of stringsOf(value)) {
      const tokens = [...(prose.match(/\d+/g) ?? []), ...(prose.match(/https?:\/\/\S+/gi) ?? [])];
      if (!tokens.every((token) => haystack.includes(token))) return false;
    }
  }
  return true;
}
