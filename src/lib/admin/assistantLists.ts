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
  labelOf,
  namesOf,
  nounOf,
  rulesOf,
  sameSectionContent,
  type ListItem,
  type ListProblems,
  type ListSection,
  type SectionContent,
} from "@/lib/admin/assistantListSections";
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

const HOLDS: Record<ListSection, string> = {
  experience: "only its title, company, months, description and detail lines",
  projects: "only its title, short description, tech names and two links",
  "tech-stack": "only a category name and tool names",
  certifications: "no issue date or other extra detail",
};

function capital(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function LIST_MESSAGES(section: ListSection) {
  const noun = nounOf(section);
  const Noun = capital(noun);
  const article = section === "experience" ? "An" : "A";
  return {
    unclear: `The assistant could not prepare a ${section === "certifications" ? noun : "list"} change from that. Nothing was changed. Try rewording it.`,
    nothing: `That would not change the ${noun}. Nothing was changed.`,
    rejected: "Nothing was changed.",
    cancelled: "Nothing was deleted.",
    rejectedDelete: "Nothing was deleted.",
    added: `${Noun} added.`,
    saved: `${Noun} saved.`,
    deleted: `${Noun} deleted.`,
    changed: `The ${noun} changed since the proposal was made. Nothing was saved. Ask again for a fresh proposal.`,
    gone: `The ${noun} no longer exists. Nothing was saved.`,
    changedDelete: `The ${noun} changed since the proposal was made. Nothing was deleted. Ask again for a fresh proposal.`,
    goneDelete: `The ${noun} no longer exists. Nothing was deleted.`,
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
      return leftOutText(details, `${article} ${noun} holds ${HOLDS[section]}`);
    },
    confirm(label: string): string {
      return deleteQuestion(label);
    },
  };
}

// The model names a certification change with its own kinds (cert-add, cert-edit, cert-delete) and flat keys.
// This is the one place they are read as the list kinds of the certifications section.
const CERT_KINDS = { "cert-add": "list-add", "cert-edit": "list-edit", "cert-delete": "list-delete" } as const;
// The sections the model names itself with section; certifications are named by the cert kinds only.
const NAMED_SECTIONS = LIST_SECTIONS.filter((known) => known !== "certifications");

function parsedReply(parsed: unknown): { body: Record<string, unknown>; certification: boolean } | null {
  if (!isObject(parsed)) return null;
  const kind = parsed.kind;
  if (kind !== "cert-add" && kind !== "cert-edit" && kind !== "cert-delete") return { body: parsed, certification: false };
  const listed = CERT_KINDS[kind];
  if (kind !== "cert-add") return { body: { ...parsed, kind: listed, section: "certifications" }, certification: true };
  const fields: Record<string, unknown> = {};
  for (const key of ["name", "link", "badge"]) {
    if (parsed[key] !== undefined) fields[key] = parsed[key];
  }
  return { body: { kind: listed, section: "certifications", fields, leftOut: parsed.leftOut }, certification: true };
}

// Every kind the model may send for a list change, the certification kinds included.
export const listKinds: readonly string[] = ["list-add", "list-edit", "list-delete", ...Object.keys(CERT_KINDS)];

function listKindOf(parsed: Record<string, unknown>): "list-add" | "list-edit" | "list-delete" | null {
  const kind = parsed.kind;
  return kind === "list-add" || kind === "list-edit" || kind === "list-delete" ? kind : null;
}

function sectionOf(parsed: { body: Record<string, unknown>; certification: boolean }): ListSection | null {
  if (parsed.certification) return "certifications";
  return NAMED_SECTIONS.find((known) => known === parsed.body.section) ?? null;
}

export function findEntry(
  section: ListSection,
  target: string,
  entries: readonly ListItem[],
): { kind: "one"; entry: ListItem } | { kind: "none" } | { kind: "many"; entries: ListItem[] } {
  const wanted = normalise(target);
  const names = (entry: ListItem): string[] => namesOf(section, entry.content).map(normalise);
  const equal = entries.filter((entry) => names(entry).includes(wanted));
  const matches = equal.length > 0 ? equal : entries.filter((entry) => names(entry).some((name) => name.includes(wanted)));
  if (matches.length === 0) return { kind: "none" };
  if (matches.length === 1) return { kind: "one", entry: matches[0] };
  return { kind: "many", entries: matches };
}

type FieldKind = "text" | "month" | "flag" | "list";

const ADD_FIELDS: Record<ListSection, Record<string, FieldKind>> = {
  certifications: { name: "text", link: "text", badge: "text" },
  experience: { title: "text", company: "text", start: "month", end: "month", current: "flag", description: "text", details: "list" },
  projects: { title: "text", description: "text", tech: "list", github: "text", demo: "text" },
  "tech-stack": { category: "text", tools: "list" },
};
const NULLABLE_ADD = new Set(["end", "github", "demo", "link", "badge"]);

const SET_FIELDS: Record<ListSection, Record<string, FieldKind>> = {
  certifications: { name: "text", link: "text", badge: "text" },
  experience: { title: "text", company: "text", description: "text", start: "month", end: "month", current: "flag", addDetails: "list" },
  projects: { title: "text", description: "text", github: "text", demo: "text", addTech: "list", removeTech: "list" },
  "tech-stack": { category: "text", addTools: "list", removeTools: "list" },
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
  const named = rulesOf(section).strictNames ? typedInStrict(instruction) : typedInLenient(instruction);
  if (target !== null && !targetTyped(target, named)) return false;
  for (const [key, value] of Object.entries(values)) {
    if (NAME_KEYS.has(key) && !stringsOf(value).every(named)) return false;
    if (LINK_KEYS.has(key) && typeof value === "string" && value.trim() !== "" && !instruction.includes(value.trim())) return false;
    if ((key === "start" || key === "end") && !monthTyped(value as string, instruction)) return false;
    if (key === "current" && value === true && !CURRENT_WORDS.test(instruction)) return false;
  }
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

function oldProse(before: SectionContent, key: string): string {
  const old = before as unknown as Record<string, unknown>;
  if (key === "description") return stringsOf(old.shortDesc ?? old.description).join(" ");
  return stringsOf(old.details).join(" ");
}

// The entries of a section are read only when the reply names a section; a failed read is not an unclear reply.
export async function readListReply(
  value: unknown,
  load: (section: ListSection) => Promise<readonly ListItem[]>,
  context: { instruction: string },
): Promise<ListReply> {
  const parsed = parsedReply(value);
  const section = parsed === null ? null : sectionOf(parsed);
  const entries = section === null ? [] : await load(section);
  const unclear: ListMessage = { kind: "message", reason: "unclear", text: LIST_MESSAGES(section ?? "projects").unclear };
  try {
    const { instruction } = context;
    const raw = parsed?.body ?? null;
    const kind = raw === null ? null : listKindOf(raw);
    if (kind === null || section === null || raw === null) return unclear;
    const messages = LIST_MESSAGES(section);
    const rules = rulesOf(section);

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
    const found = findEntry(section, wanted, entries);
    if (found.kind === "none") return { kind: "message", reason: "not-found", text: messages.notFound(wanted) };
    if (found.kind === "many") {
      const labels = found.entries.map((entry) => labelOf(section, entry.content));
      return { kind: "message", reason: "ambiguous", text: messages.which(labels) };
    }
    const { entry } = found;
    if (kind === "list-delete") {
      return { kind: "list-delete", section, deletion: { entryId: entry.id, before: entry.content } };
    }
    if (!proseSafe(values, (key) => `${instruction} ${oldProse(entry.content, key)}`)) return unclear;
    const built = buildEdit(section, entry.content, values);
    if (built.missing !== null) {
      return { kind: "message", reason: "not-found", text: messages.missing(built.missing, labelOf(section, entry.content)) };
    }
    if (sameSectionContent(section, entry.content, built.after)) {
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
