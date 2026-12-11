import { deleteQuestion } from "@/lib/admin/list";
import { isMonthText } from "@/lib/admin/months";
import {
  LIST_SECTIONS,
  buildAdd,
  buildEdit,
  labelOf,
  namesOf,
  nounOf,
  sameSectionContent,
  type ListItem,
  type ListProblems,
  type ListSection,
  type SectionContent,
} from "@/lib/admin/assistantListSections";
import { isObject } from "@/lib/admin/wire";

// Turns the model's reply about one experience entry, project or tech stack category into a checked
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

function quoted(names: readonly string[]): string {
  return names.map((name) => `"${name}"`).join(", ");
}

const HOLDS: Record<ListSection, string> = {
  experience: "its title, company, months, description and detail lines",
  projects: "its title, short description, tech names and two links",
  "tech-stack": "a category name and tool names",
};

function capital(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function LIST_MESSAGES(section: ListSection) {
  const noun = nounOf(section);
  const Noun = capital(noun);
  const article = section === "experience" ? "An" : "A";
  return {
    unclear: "The assistant could not prepare a list change from that. Nothing was changed. Try rewording it.",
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
      let list: string;
      if (labels.length > 5) {
        list = `${quoted(labels.slice(0, 5))} and ${labels.length - 5} more`;
      } else if (labels.length <= 1) {
        list = quoted(labels);
      } else {
        list = `${quoted(labels.slice(0, -1))} or "${labels[labels.length - 1]}"`;
      }
      return `Which ${noun} do you mean: ${list}? Nothing was changed.`;
    },
    missing(name: string, label: string): string {
      return `"${name}" is not in the ${noun} "${label}". Nothing was changed.`;
    },
    leftOut(details: readonly string[]): string {
      const items = details.map((detail) => `"${detail}"`);
      const list = items.length === 1 ? items[0] : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
      return `${article} ${noun} holds only ${HOLDS[section]}, so ${list} ${items.length === 1 ? "is" : "are"} left out.`;
    },
    confirm(label: string): string {
      return deleteQuestion(label);
    },
  };
}

const MARKS = new Set(["©", "®", "™"]);
const PICTOGRAPH = /\p{Extended_Pictographic}/u;

export function hasForeignEmoji(text: string, instruction: string): boolean {
  for (const char of text) {
    if (MARKS.has(char) || !PICTOGRAPH.test(char)) continue;
    if (!instruction.includes(char)) return true;
  }
  return false;
}

export function normalise(text: string): string {
  return text.replace(/[©®™]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
}

function parsedObject(text: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(text.trim());
    return isObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function listKind(text: string): "list-add" | "list-edit" | "list-delete" | null {
  const kind = parsedObject(text)?.kind;
  return kind === "list-add" || kind === "list-edit" || kind === "list-delete" ? kind : null;
}

export function listSection(text: string): ListSection | null {
  const section = parsedObject(text)?.section;
  return LIST_SECTIONS.find((known) => known === section) ?? null;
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
  experience: { title: "text", company: "text", start: "month", end: "month", current: "flag", description: "text", details: "list" },
  projects: { title: "text", description: "text", tech: "list", github: "text", demo: "text" },
  "tech-stack": { category: "text", tools: "list" },
};
const NULLABLE_ADD = new Set(["end", "github", "demo"]);

const SET_FIELDS: Record<ListSection, Record<string, FieldKind>> = {
  experience: { title: "text", company: "text", description: "text", start: "month", end: "month", current: "flag", addDetails: "list" },
  projects: { title: "text", description: "text", github: "text", demo: "text", addTech: "list", removeTech: "list" },
  "tech-stack": { category: "text", addTools: "list", removeTools: "list" },
};

const NAME_KEYS = new Set(["title", "company", "category", "tech", "tools", "addTech", "removeTech", "addTools", "removeTools"]);
const LINK_KEYS = new Set(["github", "demo"]);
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

function typedIn(values: Record<string, unknown>, target: string | null, leftOut: readonly string[], instruction: string): boolean {
  const said = normalise(instruction);
  const named = (value: string): boolean => value.trim() === "" || said.includes(normalise(value));
  if (target !== null && (target.length < 1 || target.length > 200 || target.trim() === "" || !named(target))) return false;
  for (const [key, value] of Object.entries(values)) {
    if (NAME_KEYS.has(key) && !stringsOf(value).every(named)) return false;
    if (LINK_KEYS.has(key) && typeof value === "string" && value.trim() !== "" && !instruction.includes(value.trim())) return false;
    if ((key === "start" || key === "end") && !monthTyped(value as string, instruction)) return false;
    if (key === "current" && value === true && !CURRENT_WORDS.test(instruction)) return false;
  }
  return leftOut.every((item) => item.length >= 1 && item.length <= 200 && item.trim() !== "" && named(item));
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

export function readListReply(text: string, entries: readonly ListItem[], context: { instruction: string }): ListReply {
  const unclear: ListMessage = { kind: "message", reason: "unclear", text: LIST_MESSAGES("projects").unclear };
  try {
    const { instruction } = context;
    const kind = listKind(text);
    const section = listSection(text);
    const raw = parsedObject(text);
    if (kind === null || section === null || raw === null) return unclear;
    const messages = LIST_MESSAGES(section);

    let leftOut: string[] = [];
    if (kind !== "list-delete" && raw.leftOut !== undefined) {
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
      if (read === null) return unclear;
      values = read;
    } else if (kind === "list-edit") {
      const read = readValues(raw.set === undefined ? {} : raw.set, SET_FIELDS[section], new Set());
      if (read === null) return unclear;
      values = read;
    }

    const shown = [...Object.values(values).flatMap(stringsOf), ...leftOut, ...(target === null ? [] : [target])];
    if (shown.some((value) => hasForeignEmoji(value, instruction))) return unclear;
    if (!typedIn(values, target, leftOut, instruction)) return unclear;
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
