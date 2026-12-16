import { leftOut as leftOutText, which as whichText } from "@/lib/admin/assistantText";
import { deleteQuestion } from "@/lib/admin/list";
import {
  LIST_SECTIONS,
  buildAdd,
  buildEdit,
  changedRowKeys,
  sectionOf,
  sameSectionContent,
  type ListItem,
  type ListSection,
  type SectionContent,
} from "@/lib/admin/assistantListSections";
import { isLeftOut, proseSafe, readAddValues, readSetValues, stringsOf, valuesTyped } from "@/lib/admin/assistantListFields";
import { kindSection, listKinds, namedByKind, parsedReply, type ParsedListReply } from "@/lib/admin/assistantListKinds";
import { findTarget, notFoundText, nothingText, readGuarded, type Found } from "@/lib/admin/assistantReader";
import type { ModelReply } from "@/lib/admin/assistantParse";
import type { ReaderContext, ReplyFamily } from "@/lib/admin/assistantFamily";
import { missingQuestion, pickFrom } from "@/lib/admin/assistantQuestion";
import type { PickState } from "@/lib/admin/assistantQuestion";
import { isString } from "@/lib/admin/wire";
import type { PayerCard } from "@/lib/admin/subscriptionPayment";
import { missingFacts, suggestSubject, suggestedKeys } from "@/lib/admin/assistantSuggest";
import type { SuggestValue } from "@/lib/admin/assistantSuggest";
import { DEFAULT_LIST_UNCLEAR } from "@/lib/admin/assistantSectionKit";
import type { ListProblems, ResolveResult } from "@/lib/admin/assistantSectionKit";

// Turns the model's reply about one experience entry, project, tech stack category or certification into a checked
// proposal or a plain message. Client-safe: it reads nothing and writes nothing.

export type ListAddProposal = { content: SectionContent; problems: ListProblems; duplicates: string[]; note: string | null; suggested?: string[] };
export type ListEditProposal = {
  entryId: string;
  before: SectionContent;
  after: SectionContent;
  problems: ListProblems;
  duplicates: string[];
  note: string | null;
};
export type ListDeletion = { entryId: string; before: SectionContent };
export type ListMessage = {
  kind: "message";
  reason: "unclear" | "cannot" | "not-found" | "ambiguous" | "nothing" | "ask";
  text: string;
};
export type ListReply =
  | { kind: "list-add"; section: ListSection; proposal: ListAddProposal }
  | { kind: "list-edit"; section: ListSection; edit: ListEditProposal }
  | { kind: "list-delete"; section: ListSection; deletion: ListDeletion }
  | ListMessage;
export type ListAddReply = Extract<ListReply, { kind: "list-add" }>;
export type ListEditReply = Extract<ListReply, { kind: "list-edit" }>;
export type ListDeleteReply = Extract<ListReply, { kind: "list-delete" }>;

function capital(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function listMessages(section: ListSection) {
  const d = sectionOf(section);
  const noun = d.noun;
  const Noun = capital(noun);
  return {
    unclear: d.unclear,
    nothing: nothingText(noun),
    rejected: d.messages?.rejected ?? "Nothing was changed.",
    cancelled: "Nothing was deleted.",
    rejectedDelete: "Nothing was deleted.",
    added: `${Noun} added.`,
    saved: `${Noun} saved.`,
    partial: d.messages?.partial ?? `The ${noun} was saved, but one part of it was not. Check the list.`,
    deleted: `${Noun} deleted.`,
    changed: `The ${noun} changed since the proposal was made. Nothing was saved. Ask again for a fresh proposal.`,
    gone: (label: string): string => d.messages?.gone?.(label) ?? `The ${noun} no longer exists. Nothing was saved.`,
    changedDelete: `The ${noun} changed since the proposal was made. Nothing was deleted. Ask again for a fresh proposal.`,
    goneDelete: (label: string): string => d.messages?.goneDelete?.(label) ?? `The ${noun} no longer exists. Nothing was deleted.`,
    notSaved: `The ${noun} was not saved. Try again.`,
    notDeleted: `The ${noun} was not deleted. Try again.`,
    notFound(name: string): string {
      return notFoundText(noun, name);
    },
    which(labels: readonly string[]): string {
      return whichText(noun, labels, true);
    },
    missing(name: string, label: string): string {
      return `"${name}" is not in the ${noun} "${label}". Nothing was changed.`;
    },
    leftOut(details: readonly string[]): string {
      return leftOutText(details, `${capital(d.article)} ${noun} holds ${d.holds}`);
    },
    confirm(label: string): string {
      return deleteQuestion(label);
    },
  };
}

// The sections the model names itself with section; the ones with kinds of their own are named by those kinds only.
const NAMED_SECTIONS = LIST_SECTIONS.filter((known) => !namedByKind(known));

function listKindOf(parsed: Record<string, unknown>): "list-add" | "list-edit" | "list-delete" | null {
  const kind = parsed.kind;
  return kind === "list-add" || kind === "list-edit" || kind === "list-delete" ? kind : null;
}

function replySection(parsed: ParsedListReply): ListSection | null {
  if (parsed.fixed !== null) return parsed.fixed;
  return NAMED_SECTIONS.find((known) => known === parsed.body.section) ?? null;
}

export function findEntry(section: ListSection, target: string, entries: readonly ListItem[], forDelete = false): Found<ListItem> {
  const { names, label, rules } = sectionOf(section);
  return findTarget(entries, target, {
    names: (entry) => names(entry.content),
    label: (entry) => label(entry.content),
    ...rules.findOptions(forDelete),
  });
}

type SectionParts = Parts & { section: ListSection };
type Parts = { kind: "list-add" | "list-edit" | "list-delete"; target: string | null; values: Record<string, unknown>; leftOut: string[] };

// The left-out details, the target and the values of a reply, or null when any of them does not fit.
function readParts(kind: Parts["kind"], section: ListSection, raw: Record<string, unknown>): Parts | null {
  const { leftOutOnDelete } = sectionOf(section).rules;
  let leftOut: string[] = [];
  if ((kind !== "list-delete" || leftOutOnDelete) && raw.leftOut !== undefined) {
    if (!isLeftOut(raw.leftOut)) return null;
    leftOut = raw.leftOut;
  }
  if (kind === "list-add") {
    const values = readAddValues(section, raw.fields);
    return values === null ? null : { kind, target: null, values, leftOut };
  }
  if (!isString(raw.target)) return null;
  const values = kind === "list-edit" ? readSetValues(section, raw.set) : {};
  return values === null ? null : { kind, target: raw.target, values, leftOut };
}

// Step 1, parse: the parts of a reply that was typed in the instruction, or null when the reply is unclear.
function listParts(section: ListSection | null, body: Record<string, unknown> | null): SectionParts | null {
  const kind = body === null ? null : listKindOf(body);
  if (section === null || kind === null || body === null) return null;
  const parts = readParts(kind, section, body);
  return parts === null ? null : { ...parts, section };
}

function partsTexts({ values, leftOut, target }: SectionParts): string[] {
  return [...Object.values(values).flatMap(stringsOf), ...leftOut, ...(target === null ? [] : [target])];
}

// The words of a list, joined as a sentence: "a, b or c".
function orList(items: readonly string[]): string {
  return items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} or ${items[items.length - 1]}`;
}

// The reply's values with every blank resolvable key dropped (a blank text is "not named"), run through the section's resolver when
// some resolvable key holds typed text; the values come back as they are cleaned when there is nothing to resolve.
function resolveValues(section: ListSection, values: Record<string, unknown>, payers: readonly PayerCard[], stored: SectionContent | null): ResolveResult {
  const { resolve, resolves } = sectionOf(section);
  const cleaned: Record<string, unknown> = { ...values };
  for (const key of resolves ?? []) {
    const value = cleaned[key];
    if (typeof value === "string" && value.trim() === "") delete cleaned[key];
  }
  if (resolve === undefined || !holdsResolvable(section, cleaned)) return { kind: "values", values: cleaned };
  return resolve(cleaned, { payers, stored });
}

function askReply(section: ListSection, ask: Extract<ResolveResult, { kind: "ask" }>): ListReply {
  const d = sectionOf(section);
  const key = d.resolves?.[0] ?? "";
  return { kind: "message", reason: "ask", text: missingQuestion(d.noun, ask.label ?? "", [`${key} (${orList(ask.options)})`]) };
}

// Whether a reply's values hold non-blank text for a key the section resolves.
function holdsResolvable(section: ListSection, values: Record<string, unknown>): boolean {
  return (sectionOf(section).resolves ?? []).some((key) => typeof values[key] === "string" && (values[key] as string).trim() !== "");
}

// Step 3, build the answer for an entry or a new one; null when the reply's prose carries numbers or links nobody typed.
function buildReply(
  section: ListSection,
  parts: Parts,
  instruction: string,
  entries: readonly ListItem[],
  located: Found<ListItem>,
  payers: readonly PayerCard[],
): ListReply | null {
  const messages = listMessages(section);
  const { label, prose, disambiguate } = sectionOf(section);
  const { kind, target, leftOut } = parts;
  let { values } = parts;
  const note = leftOut.length > 0 ? messages.leftOut(leftOut) : null;

  if (target === null) {
    const subject = suggestSubject(section);
    const { suggestDefaults, askAmong } = sectionOf(section);
    const withDefaults: Record<string, unknown> = { ...values };
    for (const [key, text] of Object.entries(suggestDefaults ?? {})) {
      const value = withDefaults[key];
      if (value === undefined || value === null || (typeof value === "string" && value.trim() === "")) withDefaults[key] = text;
    }
    const reduced: Record<string, SuggestValue> = {};
    for (const [key, value] of Object.entries(withDefaults)) {
      if (value === null || typeof value === "string" || typeof value === "number" || (Array.isArray(value) && value.every(isString))) {
        reduced[key] = value as SuggestValue;
      }
    }
    if (subject !== null) {
      const facts = missingFacts(subject, reduced, askAmong?.(withDefaults));
      if (facts.length > 0) {
        const d = sectionOf(section);
        const name = d.name(d.blank(withDefaults)).trim();
        return { kind: "message", reason: "ask", text: missingQuestion(d.noun, name === "" ? null : name, facts) };
      }
    }
    const resolved = resolveValues(section, withDefaults, payers, null);
    if (resolved.kind === "ask") return askReply(section, resolved);
    const built = resolved.values;
    if (!proseSafe(section, built, () => instruction)) return null;
    const proposal: ListAddProposal = { ...buildAdd(section, built, entries), note };
    const suggested = subject === null ? [] : suggestedKeys(subject, reduced, instruction);
    if (suggested.length > 0) proposal.suggested = suggested;
    return { kind: "list-add", section, proposal };
  }
  if (located.kind === "none") return { kind: "message", reason: "not-found", text: messages.notFound(target.trim()) };
  if (located.kind === "many") {
    const contents = located.items.map((entry) => entry.content);
    return { kind: "message", reason: "ambiguous", text: messages.which(disambiguate?.(contents) ?? contents.map(label)) };
  }
  const entry = located.item;
  if (kind === "list-delete") return { kind: "list-delete", section, deletion: { entryId: entry.id, before: entry.content } };
  const resolved = resolveValues(section, values, payers, entry.content);
  if (resolved.kind === "ask") return askReply(section, resolved);
  values = resolved.values;
  if (!proseSafe(section, values, (key) => `${instruction} ${prose(entry.content, key)}`)) return null;
  const built = buildEdit(section, entry.content, values);
  if (built.missing !== null) {
    return { kind: "message", reason: "not-found", text: messages.missing(built.missing, label(entry.content)) };
  }
  if (sameSectionContent(section, entry.content, built.after) || changedRowKeys(section, entry.content, built.after).length === 0) {
    return { kind: "message", reason: "nothing", text: messages.nothing };
  }
  const { problems, duplicates } = built;
  return { kind: "list-edit", section, edit: { entryId: entry.id, before: entry.content, after: built.after, problems, duplicates, note } };
}

// The sections that answer a request about more than one entry with a text of their own.
const MANY = LIST_SECTIONS.flatMap((section) => {
  const many = sectionOf(section).modelKinds?.many;
  return many === undefined ? [] : [{ section, ...many }];
});

// The kinds the sections name their changes with.
const modelKinds = LIST_SECTIONS.flatMap((section) => sectionOf(section).modelKinds ?? []);

export const listFamily: ReplyFamily<ListReply> = {
  kinds: [...listKinds, ...MANY.map((many) => many.kind)],
  cutOffKinds: modelKinds.flatMap((kinds) =>
    kinds.cutOff === true ? [kinds.add, kinds.edit, kinds.delete, ...(kinds.many === undefined ? [] : [kinds.many.kind])] : [],
  ),
  async read(reply, ctx: ReaderContext) {
    // More than one entry is asked for one at a time; a reply cut off after its kind is unclear.
    const many = MANY.find((item) => item.kind === reply.kind);
    if (many !== undefined) {
      return reply.value === undefined
        ? { kind: "message", reason: "unclear", text: sectionOf(many.section).unclear }
        : { kind: "message", reason: "cannot", text: many.text };
    }
    return readListReply(reply, ctx);
  },
};

// The entries of a section are read only when the reply names a section; a failed read is not an unclear reply.
export async function readListReply(
  reply: ModelReply,
  context: {
    instruction: string;
    readListEntries(section: ListSection): Promise<readonly ListItem[]>;
    readPayersForAssistant?(): Promise<readonly PayerCard[]>;
  } & Partial<PickState>,
): Promise<ListReply> {
  const parsed = parsedReply(reply.value);
  const section = parsed === null ? null : replySection(parsed);
  const entries = section === null ? [] : await context.readListEntries(section);
  const early = section === null || parsed === null ? null : listParts(section, parsed.body);
  const payers: readonly PayerCard[] =
    early !== null && context.readPayersForAssistant !== undefined && holdsResolvable(early.section, early.values) ? await context.readPayersForAssistant() : [];
  // A reply cut off after its kind is unclear in the words of the section the kind names.
  const unclearOf = section ?? kindSection(reply.kind);
  const unclear: ListMessage = { kind: "message", reason: "unclear", text: unclearOf === null ? DEFAULT_LIST_UNCLEAR : listMessages(unclearOf).unclear };
  return readGuarded(
    {
      parse: () => listParts(section, parsed === null ? null : parsed.body),
      texts: partsTexts,
      typed: ({ section, values, target, leftOut }, ctx) => valuesTyped(section, values, target, leftOut, ctx.instruction),
      unclear,
      build: ({ section, ...parts }, ctx): ListReply => {
        // Step 2, locate: the entry a target names (a delete may find differently).
        const state = Array.isArray(context.candidates) ? { pick: context.pick ?? null, candidates: context.candidates } : undefined;
        const located: Found<ListItem> =
          parts.target === null ? { kind: "none" } : pickFrom(findEntry(section, parts.target.trim(), entries, parts.kind === "list-delete"), state);
        return buildReply(section, parts, ctx.instruction, entries, located, payers) ?? unclear;
      },
    },
    reply,
    context,
  );
}
