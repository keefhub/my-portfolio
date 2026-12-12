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
import { kindSection, namedByKind, parsedReply, type ParsedListReply } from "@/lib/admin/assistantListKinds";
import {
  findTarget,
  hasForeignEmojiIn,
  notFoundText,
  nothingText,
  readSafelyAsync,
  type Found,
} from "@/lib/admin/assistantReader";
import { isString } from "@/lib/admin/wire";
import { DEFAULT_LIST_UNCLEAR } from "@/lib/admin/assistantSectionKit";
import type { ListProblems } from "@/lib/admin/assistantSectionKit";

// Turns the model's reply about one experience entry, project, tech stack category or certification into a checked
// proposal or a plain message. Client-safe: it reads nothing and writes nothing.

export type ListAddProposal = { content: SectionContent; problems: ListProblems; duplicates: string[]; note: string | null };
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
  reason: "unclear" | "not-found" | "ambiguous" | "nothing";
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

export { listKinds } from "@/lib/admin/assistantListKinds";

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
function parseParts(section: ListSection, body: Record<string, unknown> | null, instruction: string): Parts | null {
  const kind = body === null ? null : listKindOf(body);
  if (kind === null || body === null) return null;
  const parts = readParts(kind, section, body);
  if (parts === null) return null;
  const { values, target, leftOut } = parts;
  if (hasForeignEmojiIn([...Object.values(values).flatMap(stringsOf), ...leftOut, ...(target === null ? [] : [target])], instruction)) return null;
  return valuesTyped(section, values, target, leftOut, instruction) ? parts : null;
}

// Step 3, build the answer for an entry or a new one; null when the reply's prose carries numbers or links nobody typed.
function buildReply(section: ListSection, parts: Parts, instruction: string, entries: readonly ListItem[], located: Found<ListItem>): ListReply | null {
  const messages = listMessages(section);
  const { label, prose, disambiguate } = sectionOf(section);
  const { kind, target, values, leftOut } = parts;
  const note = leftOut.length > 0 ? messages.leftOut(leftOut) : null;

  if (target === null) {
    if (!proseSafe(section, values, () => instruction)) return null;
    return { kind: "list-add", section, proposal: { ...buildAdd(section, values, entries), note } };
  }
  if (located.kind === "none") return { kind: "message", reason: "not-found", text: messages.notFound(target.trim()) };
  if (located.kind === "many") {
    const contents = located.items.map((entry) => entry.content);
    return { kind: "message", reason: "ambiguous", text: messages.which(disambiguate?.(contents) ?? contents.map(label)) };
  }
  const entry = located.item;
  if (kind === "list-delete") return { kind: "list-delete", section, deletion: { entryId: entry.id, before: entry.content } };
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

// The entries of a section are read only when the reply names a section; a failed read is not an unclear reply.
export async function readListReply(
  value: unknown,
  load: (section: ListSection) => Promise<readonly ListItem[]>,
  context: { instruction: string; kind?: string },
): Promise<ListReply> {
  const parsed = parsedReply(value);
  const section = parsed === null ? null : replySection(parsed);
  const entries = section === null ? [] : await load(section);
  // A reply cut off after its kind is unclear in the words of the section the kind names.
  const unclearOf = section ?? kindSection(context.kind);
  const unclear: ListMessage = { kind: "message", reason: "unclear", text: unclearOf === null ? DEFAULT_LIST_UNCLEAR : listMessages(unclearOf).unclear };
  return readSafelyAsync(async (): Promise<ListReply> => {
    if (section === null) return unclear;
    const { instruction } = context;
    const parts = parseParts(section, parsed === null ? null : parsed.body, instruction);
    if (parts === null) return unclear;
    // Step 2, locate: the entry a target names (a delete may find differently).
    const located: Found<ListItem> =
      parts.target === null ? { kind: "none" } : findEntry(section, parts.target.trim(), entries, parts.kind === "list-delete");
    return buildReply(section, parts, instruction, entries, located) ?? unclear;
  }, unclear);
}
