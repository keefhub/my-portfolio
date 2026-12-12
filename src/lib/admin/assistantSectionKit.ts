import { normalise } from "@/lib/admin/assistantText";
import { NONE_TEXT } from "@/lib/admin/list";
import type { FieldErrors, ListCheck } from "@/lib/admin/list";

// What every list section's descriptor is made of, and the small helpers the descriptors share.
// Client-safe: it reads nothing and writes nothing.

export type ListProblems = Record<string, string>;
export type Errors = FieldErrors;
export type Checked<C> = { content: C; errors: Errors };

// How a section's reply is read where the sections differ; the reader in assistantLists.ts has no section tests of its own.
export type SectionRules = {
  // A name that normalises to nothing counts as typed only when it is blank.
  strictNames: boolean;
  // A delete reply's leftOut is read and checked like an add's.
  leftOutOnDelete: boolean;
  // Add fields that must be present as text.
  requiredAdd: readonly string[];
  // An edit shows a problem only on a field the change altered.
  problemsOnChangedOnly: boolean;
};

// raw is the value the save would store for the row, trimmed as the save trims it; "changed" is decided from it, never from value.
export type SectionRow = { key: string; label: string; value: string; raw: string };
export type DeletionRow = { label: string; value: string };

export type EditWork<C> = { working: C; newFrom: number; duplicates: string[]; missing: string | null };

export type SectionDescriptor<C> = {
  // "experience entry", "project", ...; article is "a" or "an" before it.
  noun: string;
  article: "a" | "an";
  // What the section's entry holds, said in the reply that leaves details out.
  holds: string;
  // The text of the unclear reply message.
  unclear: string;
  // The list route the approve store talks to.
  endpoint: string;
  rules: SectionRules;
  // The row keys a problem can be shown on.
  rowKeys: readonly string[];
  // Whether a tool error (tools.N.name) is shown on the tools row.
  toolProblems: boolean;
  label(content: C): string;
  name(content: C): string;
  names(content: C): string[];
  rows(content: C): SectionRow[];
  deletionRows(content: C): DeletionRow[];
  toData(content: C): Record<string, unknown>;
  fromData(data: unknown): C;
  // The stored shape of a model-supplied or wire value, or null when it is not this section's.
  parse(value: unknown): C | null;
  trim(content: C): C;
  check(working: C): Checked<C>;
  // The content an add reply's fields build, before the check.
  blank(fields: Record<string, unknown>): C;
  // Two entries of the same list that the owner would call the same.
  sameEntry(a: C, b: C): boolean;
  // The content an edit's set fields build from the stored one, before the check.
  edit(before: C, set: Record<string, unknown>): EditWork<C>;
  // The stored prose a reply's description or detail lines may keep numbers and links from: the key is description or details.
  prose(content: C, key: string): string;
  // The checked content with the stored value of every field that only differs from the stored one by spacing.
  keepStored(before: C, after: C, baseline: C): C;
};

export function orNone(text: string): string {
  return text.trim() === "" ? NONE_TEXT : text;
}

export function lines(items: readonly string[]): string {
  return JSON.stringify(items.map((item) => item.trim()).filter((item) => item !== ""));
}

export function sameName(a: string, b: string): boolean {
  return normalise(a) === normalise(b);
}

export function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

export function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function removeNames<T>(items: readonly T[], names: readonly string[], nameOfItem: (item: T) => string): { kept: T[]; missing: string | null } {
  const missing = names.find((name) => !items.some((item) => sameName(nameOfItem(item), name))) ?? null;
  const kept = items.filter((item) => !names.some((name) => sameName(nameOfItem(item), name)));
  return { kept, missing };
}

// A section's own check, its failure keeping the trimmed working content.
export function checked<C>(result: ListCheck<C>, working: C, trim: (content: C) => C): Checked<C> {
  return result.ok ? { content: result.content, errors: {} } : { content: trim(working), errors: result.errors };
}

// The value the save would store for each listed field, unless the field only differs from the stored one by spacing.
export function keepFields<C extends object, K extends keyof C>(before: C, after: C, baseline: C, keys: readonly K[]): C {
  const out = { ...after };
  for (const key of keys) {
    if (key in before && JSON.stringify(after[key]) === JSON.stringify(baseline[key])) out[key] = before[key];
  }
  return out;
}

// A value with only the listed keys, or null when it has another.
export function hasOnlyKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  return Object.keys(value).every((key) => keys.includes(key));
}
