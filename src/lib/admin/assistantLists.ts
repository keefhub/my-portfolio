import {
  hasForeignEmoji,
  leftOut as leftOutText,
  leftOutTyped,
  normalise,
  targetTyped,
  typedIn as typedInStrict,
  typedInLenient,
  which as whichText,
} from "@/lib/admin/assistantText";
import { deleteQuestion } from "@/lib/admin/list";
import { isMonthText } from "@/lib/admin/months";
import {
  LIST_SECTIONS,
  buildAdd,
  buildEdit,
  changedRowKeys,
  sectionOf,
  sameSectionContent,
  type ListItem,
  type ListProblems,
  type ListSection,
  type SectionContent,
} from "@/lib/admin/assistantListSections";
import { kindSection, parsedReply, type ParsedListReply } from "@/lib/admin/assistantListKinds";
import { isObject } from "@/lib/admin/wire";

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

export function LIST_MESSAGES(section: ListSection) {
  const d = sectionOf(section);
  const noun = d.noun;
  const Noun = capital(noun);
  return {
    unclear: d.unclear,
    nothing: `That would not change the ${noun}. Nothing was changed.`,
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
      return `No ${noun} matching "${name}" was found. Nothing was changed.`;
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

// The sections the model names itself with section; certifications and subscriptions are named by their own kinds only.
const NAMED_SECTIONS = LIST_SECTIONS.filter((known) => known !== "certifications" && known !== "subscriptions");

function listKindOf(parsed: Record<string, unknown>): "list-add" | "list-edit" | "list-delete" | null {
  const kind = parsed.kind;
  return kind === "list-add" || kind === "list-edit" || kind === "list-delete" ? kind : null;
}

function replySection(parsed: ParsedListReply): ListSection | null {
  if (parsed.fixed !== null) return parsed.fixed;
  return NAMED_SECTIONS.find((known) => known === parsed.body.section) ?? null;
}

export function findEntry(
  section: ListSection,
  target: string,
  entries: readonly ListItem[],
  forDelete = false,
): { kind: "one"; entry: ListItem } | { kind: "none" } | { kind: "many"; entries: ListItem[] } {
  const wanted = normalise(target);
  const { names: namesOf, rules } = sectionOf(section);
  if (wanted === "" && rules.blankTargetFindsNothing === true) return { kind: "none" };
  const names = (entry: ListItem): string[] => namesOf(entry.content).map(normalise);
  const equal = forDelete && sectionOf(section).rules.containsOnDelete ? [] : entries.filter((entry) => names(entry).includes(wanted));
  const matches = equal.length > 0 ? equal : entries.filter((entry) => names(entry).some((name) => name.includes(wanted)));
  if (matches.length === 0) return { kind: "none" };
  if (matches.length === 1) return { kind: "one", entry: matches[0] };
  return { kind: "many", entries: matches };
}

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
const LEFT_OUT_MAX = 5;

function readValues(
  source: unknown,
  allowed: Record<string, FieldKind>,
  nullable: ReadonlySet<string>,
): Record<string, unknown> | null {
  if (!isObject(source)) return null;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(source)) {
    const kind = allowed[key];
    if (kind === undefined) return null;
    if (value === null && nullable.has(key)) continue;
    if (kind === "text" && typeof value !== "string") return null;
    if (kind === "month" && !(typeof value === "string" && isMonthText(value))) return null;
    if (kind === "flag" && typeof value !== "boolean") return null;
    if (kind === "number" && !(typeof value === "number" && Number.isFinite(value))) return null;
    if (kind === "nullableNumber" && value !== null && !(typeof value === "number" && Number.isFinite(value))) return null;
    if (kind === "list") {
      if (!Array.isArray(value) || value.length > LIST_MAX || !value.every((item) => typeof item === "string")) return null;
    }
    out[key] = value;
  }
  return out;
}

function stringsOf(value: unknown): string[] {
  if (typeof value === "string") return [value];
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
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

function typedIn(
  section: ListSection,
  values: Record<string, unknown>,
  target: string | null,
  leftOut: readonly string[],
  instruction: string,
): boolean {
  const named = sectionOf(section).rules.strictNames ? typedInStrict(instruction) : typedInLenient(instruction);
  if (target !== null && !targetTyped(target, named)) return false;
  for (const [key, value] of Object.entries(values)) {
    if (NAME_KEYS.has(key) && !stringsOf(value).every(named)) return false;
    if (LINK_KEYS.has(key) && typeof value === "string" && value.trim() !== "" && !instruction.includes(value.trim())) return false;
    if ((key === "start" || key === "end") && !monthTyped(value as string, instruction)) return false;
    if (key === "current" && value === true && !CURRENT_WORDS.test(instruction)) return false;
  }
  const { typed } = sectionOf(section);
  if (typed !== undefined && !typed(values, instruction)) return false;
  return leftOutTyped(leftOut, named);
}

function proseSafe(values: Record<string, unknown>, haystackOf: (key: string) => string): boolean {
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
  const unclearOf = section ?? kindSection(context.kind) ?? "projects";
  const unclear: ListMessage = { kind: "message", reason: "unclear", text: LIST_MESSAGES(unclearOf).unclear };
  try {
    const { instruction } = context;
    const raw = parsed?.body ?? null;
    const kind = raw === null ? null : listKindOf(raw);
    if (kind === null || section === null || raw === null) return unclear;
    const messages = LIST_MESSAGES(section);
    const { rules, label, prose, disambiguate } = sectionOf(section);

    let leftOut: string[] = [];
    if ((kind !== "list-delete" || rules.leftOutOnDelete) && raw.leftOut !== undefined) {
      if (!Array.isArray(raw.leftOut) || raw.leftOut.length > LEFT_OUT_MAX || !raw.leftOut.every((item) => typeof item === "string")) {
        return unclear;
      }
      leftOut = raw.leftOut as string[];
    }
    let target: string | null = null;
    if (kind !== "list-add") {
      if (typeof raw.target !== "string") return unclear;
      target = raw.target;
    }
    let values: Record<string, unknown> = {};
    if (kind === "list-add") {
      const read = readValues(raw.fields, ADD_FIELDS[section], NULLABLE_ADD);
      if (read === null || rules.requiredAdd.some((key) => typeof read[key] !== "string")) return unclear;
      values = read;
    } else if (kind === "list-edit") {
      const read = readValues(raw.set === undefined ? {} : raw.set, SET_FIELDS[section], new Set());
      if (read === null) return unclear;
      values = read;
    }

    const shown = [...Object.values(values).flatMap(stringsOf), ...leftOut, ...(target === null ? [] : [target])];
    if (shown.some((value) => hasForeignEmoji(value, instruction))) return unclear;
    if (!typedIn(section, values, target, leftOut, instruction)) return unclear;
    const note = leftOut.length > 0 ? messages.leftOut(leftOut) : null;

    if (kind === "list-add") {
      if (!proseSafe(values, () => instruction)) return unclear;
      const built = buildAdd(section, values, entries);
      return { kind: "list-add", section, proposal: { ...built, note } };
    }

    const wanted = (target as string).trim();
    const found = findEntry(section, wanted, entries, kind === "list-delete");
    if (found.kind === "none") return { kind: "message", reason: "not-found", text: messages.notFound(wanted) };
    if (found.kind === "many") {
      const contents = found.entries.map((entry) => entry.content);
      const labels = disambiguate?.(contents) ?? contents.map(label);
      return { kind: "message", reason: "ambiguous", text: messages.which(labels) };
    }
    const { entry } = found;
    if (kind === "list-delete") {
      return { kind: "list-delete", section, deletion: { entryId: entry.id, before: entry.content } };
    }
    if (!proseSafe(values, (key) => `${instruction} ${prose(entry.content, key)}`)) return unclear;
    const built = buildEdit(section, entry.content, values);
    if (built.missing !== null) {
      return { kind: "message", reason: "not-found", text: messages.missing(built.missing, label(entry.content)) };
    }
    if (sameSectionContent(section, entry.content, built.after) || changedRowKeys(section, entry.content, built.after).length === 0) {
      return { kind: "message", reason: "nothing", text: messages.nothing };
    }
    return {
      kind: "list-edit",
      section,
      edit: {
        entryId: entry.id,
        before: entry.content,
        after: built.after,
        problems: built.problems,
        duplicates: built.duplicates,
        note,
      },
    };
  } catch {
    return unclear;
  }
}
