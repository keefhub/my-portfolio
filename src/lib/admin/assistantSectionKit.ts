import { normalise } from "./assistantText";
import { NONE_TEXT } from "./list";
import type { FieldErrors, ListCheck } from "@/lib/admin/list";
import type { SectionApprove } from "@/lib/admin/assistantSectionApprove";
import type { RecordLoaders } from "@/lib/admin/assistantFamily";
import { isString } from "./wire";
import type { Guard } from "@/lib/admin/wire";
import type { FactDecl } from "@/lib/admin/assistantWorkedOut";

// What every list section's descriptor is made of, and the small helpers the descriptors share.
// Client-safe: it reads nothing and writes nothing.

export type ListProblems = Record<string, string>;
export type Errors = FieldErrors;
export type Checked<C> = { content: C; errors: Errors };

// What the section's reply reading finds a target with.
export type FindOptions = { containsOnly: boolean; blankFindsNothing: boolean };

// How a section's reply is read and shown where sections differ. The shared code calls these and has no section tests of its
// own; a section gives only the ones it changes (DEFAULT_RULES holds the rest).
export type SectionRules<C> = {
  // Typed-in strictness: strict, a name that normalises to nothing counts as typed only when it is blank; lenient, it counts.
  typing: "strict" | "lenient";
  // A delete reply's leftOut is read and checked like an add's.
  leftOutOnDelete: boolean;
  // Add fields that must be present as text (plain data).
  requiredAdd: readonly string[];
  // How a target is found. The default prefers an exact name on a delete too and lets a blank target match every entry.
  findOptions(forDelete: boolean): FindOptions;
  // The guard of a reply's entry id in the browser. The default accepts any text.
  entryId: Guard<string>;
  // Whether the browser accepts a proposal's problems for its content; a reply that breaks it reads as unusable.
  acceptsProblems(problems: ListProblems, content: C): boolean;
  // Whether the browser accepts a stored entry of a reply.
  acceptsStored(content: C): boolean;
  // The problems an edit card shows, given the row keys the change altered. The default shows them all.
  shownProblems(problems: ListProblems, changedKeys: readonly string[]): ListProblems;
  // Whether a name another entry holds (sameEntry, the edited entry excluded) is a problem of the first row.
  uniqueName: boolean;
  // Whether an edit card marks a row as changed. The default marks the rows whose value changed.
  rowChanged(key: string, changedKeys: readonly string[], problems: ListProblems): boolean;
};

export const DEFAULT_RULES: SectionRules<unknown> = {
  typing: "lenient",
  leftOutOnDelete: false,
  requiredAdd: [],
  findOptions: () => ({ containsOnly: false, blankFindsNothing: false }),
  entryId: isString,
  acceptsProblems: () => true,
  acceptsStored: () => true,
  shownProblems: (problems) => problems,
  uniqueName: false,
  rowChanged: (key, changedKeys) => changedKeys.includes(key),
};

// The text of a list reply that says it could not prepare a change: the one every section without its own wording uses, and
// the one a reply that names no section gets.
export const DEFAULT_LIST_UNCLEAR = "The assistant could not prepare a list change from that. Nothing was changed. Try rewording it.";

// How a value of a field must look, wherever the model sends it (fields of an add, set of an edit).
export type FieldKind = "text" | "month" | "flag" | "list" | "number" | "nullableNumber";

// What the typed-in check does with a field's value: a name must be typed in the instruction (every string of it), a link
// must appear in it, a month must be typed as that month, current must be backed by a word like "now", prose may keep only
// the numbers and addresses the instruction or the stored text holds, plain values have no shared check (the section's own
// `typed` extra reads them). The role belongs to the section: two sections may use one key for different things.
export type FieldRole = "name" | "link" | "prose" | "month" | "current" | "plain";

// One key the model may send for the section, declared once. add and set say where the key is taken (an add's fields, an
// edit's set); the same key may be declared twice when an add and an edit call it differently (details, addDetails).
export type SectionField = {
  key: string;
  kind: FieldKind;
  role: FieldRole;
  // How the value is read from the owner's words. A section whose every field declares it is read by that rule, not by role.
  fact?: FactDecl;
  on: "add" | "set" | "both";
  // On an add, a null for this key is dropped (the key may be left empty).
  nullOnAdd?: true;
  // The kind of the value on an edit, when it differs from the add's.
  setKind?: FieldKind;
};

// The keys a section takes on an add or on an edit.
export function fieldKeys(fields: readonly SectionField[], on: "add" | "set"): string[] {
  return fields.filter((field) => field.on === "both" || field.on === on).map((field) => field.key);
}

// The read-only loaders a resolver or an extra may call.
export type SectionLoaders = Partial<Pick<RecordLoaders, "readPayersForAssistant" | "readMoneyData">>;

// Runs resolvers in order and stops at the first message; each gets the values the one before it answered.
export function chainResolvers<C>(...resolvers: Resolver<C>[]): Resolver<C> {
  return async (values, ctx) => {
    let current = values;
    let result: ResolveResult = { kind: "values", values };
    for (const resolver of resolvers) {
      result = await resolver(current, ctx);
      if (result.kind === "message") return result;
      current = result.values;
    }
    return result;
  };
}

// The kinds the model names this section's changes with (cert-add, sub-edit, ...) instead of naming it with section.
// The add's fields are read from the section's add keys; flattenSet also reads the edit's set from its set keys.
// cutOff: a reply cut off after one of these kinds is still read as it; many: the kind of a request about more than one
// entry, which is answered with the given text and changes nothing.
export type ModelKinds = {
  add: string;
  edit: string;
  delete: string;
  flattenSet?: true;
  cutOff?: true;
  many?: { kind: string; text: string };
};

// What a section says in its own words where it differs from the shared wording; each is given or left to the default.
export type SectionMessages = {
  rejected?: string;
  gone?(label: string): string;
  goneDelete?(label: string): string;
  // The line shown when the entry was saved but a follow-up part of it was not.
  partial?: string;
};

// What a resolver answers: the values to build with, or a finished reply message (a question to ask).
export type ResolveResult =
  | { kind: "values"; values: Record<string, unknown> }
  | { kind: "message"; message: { kind: "message"; reason: "ask"; text: string } };

// raw is the value the save would store for the row, trimmed as the save trims it; "changed" is decided from it, never from value.
export type SectionRow = { key: string; label: string; value: string; raw: string };
export type DeletionRow = { label: string; value: string };

export type EditWork<C> = { working: C; newFrom: number; duplicates: string[]; missing: string | null };

// What every section must give: the minimum a new section's author writes.
export type SectionRequired<C> = {
  // "experience entry", "project", ...; article is "a" or "an" before it.
  noun: string;
  article: "a" | "an";
  // What the section's entry holds, said in the reply that leaves details out.
  holds: string;
  // The text of the unclear reply message.
  unclear: string;
  // The list route the approve store talks to.
  endpoint: string;
  // The keys the model may send (see SectionField).
  fields: readonly SectionField[];
  // The row keys a problem can be shown on.
  rowKeys: readonly string[];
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

// What a section may add where it differs; the shared code does not know which section it is.
export type SectionExtras<C> = {
  rules?: Partial<SectionRules<C>>;
  // The row a section's own check error belongs to, or null when it shows on no row; the default is the error's own key
  // when it is one of rowKeys. newFrom is the first new item of a list the edit grew.
  problemRow?(errorKey: string, newFrom: number): string | null;
  // How the section approves: its own store and compare. Without it the position-based list route of `endpoint` is used.
  approve?(): SectionApprove<C>;
  // Whether the typed values (as the reply gave them) are in the instruction, beyond the shared name and link checks.
  typed?(values: Record<string, unknown>, instruction: string, isAdd?: boolean): boolean;
  // The lines that tell entries of one name apart when the owner is asked which one is meant.
  disambiguate?(contents: readonly C[]): string[];
  // The line shown when an add repeats an entry already in the list.
  duplicate?(content: C): string;
  messages?: SectionMessages;
  // Set when the model names this section's changes with kinds of its own.
  modelKinds?: ModelKinds;
  // The text a key takes on an add when the model's reply left it null, absent or blank (the shared mark rule marks it).
  suggestDefaults?: Readonly<Record<string, string>> | ((today: string) => Readonly<Record<string, string>>);
  // The needed-fact keys an add may ask about; absent means every needed-fact key of the section's suggestion block.
  askAmong?(values: Record<string, unknown>): readonly string[];
  // When the first asked fact is missing, every asked fact is asked in one question, the ones given included.
  askTogether?: boolean;
  // Turns the typed words of a reply's values into what they name, once per located entry (stored is null on an add); the
  // loaders are the turn's read-only loaders, called only when the section needs one.
  resolve?(...args: Parameters<Resolver<C>>): ReturnType<Resolver<C>>;
  // The lines that say what goes with a deleted entry, shown before Approve.
  dependents?(entry: { id: string; content: C }, loaders: SectionLoaders): Promise<string[]>;
};

// instruction is the owner's typed instruction of the turn.
export type Resolver<C> = (
  values: Record<string, unknown>,
  ctx: { stored: C | null; loaders: SectionLoaders; today: string; instruction: string },
) => Promise<ResolveResult>;

// Whether a typed value was typed. Blank passes; a not-set word passes only when the instruction holds the denial pattern; any
// other words must satisfy named. Both lists are the section's.
export function namedOrDenied(
  value: unknown,
  instruction: string,
  rules: { notSet: readonly string[]; denial: RegExp; named: (words: string) => boolean },
): boolean {
  const words = typeof value === "string" ? value.trim() : "";
  if (words === "") return true;
  if (rules.notSet.includes(words.toLowerCase())) return rules.denial.test(instruction);
  return rules.named(words);
}

// What a section's match says about the typed words: the value to store, no match, or several matches (the items to ask about).
export type NamedMatch<T> = { kind: "pick"; value: unknown } | { kind: "none" } | { kind: "many"; items: readonly T[] };

// Turns the typed words of one key into the stored item they name: a blank key is dropped, the items are loaded only when words
// were typed, the section's match picks a value, and several matches (or none, when the section has no value for them) give the
// one ask message.
export async function resolveNamedItem<T>(job: {
  values: Record<string, unknown>;
  key: string;
  load(): Promise<readonly T[]>;
  match(words: string, items: readonly T[]): NamedMatch<T>;
  question(items: readonly T[]): string;
  unmatched?(words: string): unknown;
}): Promise<ResolveResult> {
  const { [job.key]: given, ...rest } = job.values;
  const words = typeof given === "string" ? given.trim() : "";
  if (words === "") return { kind: "values", values: rest };
  const items = await job.load();
  const found = job.match(words, items);
  if (found.kind === "pick") return { kind: "values", values: { ...rest, [job.key]: found.value } };
  if (found.kind === "none" && job.unmatched !== undefined) return { kind: "values", values: { ...rest, [job.key]: job.unmatched(words) } };
  return { kind: "message", message: { kind: "message", reason: "ask", text: job.question(found.kind === "many" ? found.items : items) } };
}

// A section's descriptor: the required members, and the optional extras apart.
export type SectionDescriptor<C> = SectionRequired<C> & { extras?: SectionExtras<C> };

export function orNone(text: string): string {
  return text.trim() === "" ? NONE_TEXT : text;
}

const NAMES_LISTED = 10;

// The first 10 names joined by ", ", then " and N more" when there are more.
export function cappedNames(names: string[]): string {
  const more = names.length > NAMES_LISTED ? ` and ${names.length - NAMES_LISTED} more` : "";
  return names.slice(0, NAMES_LISTED).join(", ") + more;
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

// Whether a value has no key outside the list (a subset check; wire.ts's hasOnlyKeys is the exact-key check: no other key and none missing).
export function keysWithin(value: Record<string, unknown>, keys: readonly string[]): boolean {
  return Object.keys(value).every((key) => keys.includes(key));
}
