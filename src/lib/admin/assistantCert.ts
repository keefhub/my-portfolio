import { CERT_MESSAGES, checkCertification, type CertificationContent } from "@/lib/admin/certifications";
import { deleteQuestion } from "@/lib/admin/list";
import { isObject } from "@/lib/admin/wire";

// Turns the model's reply about one certification into a checked proposal or a plain message.
// Client-safe: it reads nothing and writes nothing.

export type CertProblems = { name?: string; icon?: string; url?: string };
export type CertEntry = { id: string; content: CertificationContent };

export type CertAddProposal = {
  content: CertificationContent;
  problems: CertProblems;
  duplicate: boolean;
  note: string | null;
};
export type CertEditProposal = {
  entryId: string;
  before: CertificationContent;
  after: CertificationContent;
  problems: CertProblems;
  note: string | null;
};
export type CertDeletion = { entryId: string; before: CertificationContent };

export type CertMessage = {
  kind: "message";
  reason: "unclear" | "not-found" | "ambiguous" | "nothing";
  text: string;
};
export type CertReply =
  | { kind: "cert-add"; proposal: CertAddProposal }
  | { kind: "cert-edit"; edit: CertEditProposal }
  | { kind: "cert-delete"; deletion: CertDeletion }
  | CertMessage;

function quotedList(names: readonly string[]): string {
  return names.map((name) => `"${name}"`).join(", ");
}

function leftOutText(details: readonly string[]): string {
  const quoted = details.map((detail) => `"${detail}"`);
  const list = quoted.length === 1 ? quoted[0] : `${quoted.slice(0, -1).join(", ")} and ${quoted[quoted.length - 1]}`;
  return `A certification holds no issue date or other extra detail, so ${list} ${quoted.length === 1 ? "is" : "are"} left out.`;
}

export const CERT_ASSISTANT_MESSAGES = {
  unclear: "The assistant could not prepare a certification change from that. Nothing was changed. Try rewording it.",
  nothing: "That would not change the certification. Nothing was changed.",
  rejected: "Nothing was changed.",
  cancelled: "Nothing was deleted.",
  rejectedDelete: "Nothing was deleted.",
  added: "Certification added.",
  saved: "Certification saved.",
  deleted: "Certification deleted.",
  changed: "The certification changed since the proposal was made. Nothing was saved. Ask again for a fresh proposal.",
  gone: "The certification no longer exists. Nothing was saved.",
  changedDelete:
    "The certification changed since the proposal was made. Nothing was deleted. Ask again for a fresh proposal.",
  goneDelete: "The certification no longer exists. Nothing was deleted.",
  notSaved: "The certification was not saved. Try again.",
  notDeleted: "The certification was not deleted. Try again.",
  notFound(name: string): string {
    return `No certification matching "${name}" was found. Nothing was changed.`;
  },
  which(names: readonly string[]): string {
    let list: string;
    if (names.length > 5) {
      list = `${quotedList(names.slice(0, 5))} and ${names.length - 5} more`;
    } else if (names.length <= 1) {
      list = quotedList(names);
    } else {
      list = `${quotedList(names.slice(0, -1))} or "${names[names.length - 1]}"`;
    }
    return `Which certification do you mean: ${list}? Nothing was changed.`;
  },
  leftOut: leftOutText,
  confirm(name: string): string {
    return deleteQuestion(name);
  },
};

const MARKS = new Set(["©", "®", "™"]);
const PICTOGRAPH = /\p{Extended_Pictographic}/u;

export function hasForeignEmoji(text: string, instruction: string): boolean {
  for (const char of text) {
    if (MARKS.has(char) || !PICTOGRAPH.test(char)) continue;
    if (!instruction.includes(char)) return true;
  }
  return false;
}

export function certKind(text: string): "cert-add" | "cert-edit" | "cert-delete" | null {
  try {
    const parsed: unknown = JSON.parse(text.trim());
    if (!isObject(parsed)) return null;
    const kind = parsed.kind;
    return kind === "cert-add" || kind === "cert-edit" || kind === "cert-delete" ? kind : null;
  } catch {
    return null;
  }
}

function normalise(text: string): string {
  return text.replace(/[©®™]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
}

export function findCertification(
  target: string,
  entries: readonly CertEntry[],
):
  | { kind: "one"; entry: CertEntry }
  | { kind: "none" }
  | { kind: "many"; entries: CertEntry[] } {
  const wanted = normalise(target);
  const equal = entries.filter((entry) => normalise(entry.content.name) === wanted);
  const matches = equal.length > 0 ? equal : entries.filter((entry) => normalise(entry.content.name).includes(wanted));
  if (matches.length === 0) return { kind: "none" };
  if (matches.length === 1) return { kind: "one", entry: matches[0] };
  return { kind: "many", entries: matches };
}

export function sameContent(a: CertificationContent, b: CertificationContent): boolean {
  return a.name === b.name && a.icon === b.icon && a.url === b.url;
}

const UNCLEAR: CertMessage = { kind: "message", reason: "unclear", text: CERT_ASSISTANT_MESSAGES.unclear };

function problemsOf(content: CertificationContent, only: (field: keyof CertProblems) => boolean): CertProblems {
  const checked = checkCertification(content);
  if (checked.ok) return {};
  const problems: CertProblems = {};
  for (const field of ["name", "icon", "url"] as const) {
    let message = checked.errors[field];
    if (message === undefined || !only(field)) continue;
    if (field === "icon" && message === CERT_MESSAGES.iconRequired) message = CERT_MESSAGES.iconInvalid;
    problems[field] = message;
  }
  return problems;
}

type Parsed = {
  kind: "cert-add" | "cert-edit" | "cert-delete";
  target: string;
  name: string;
  link: string;
  badge: string;
  set: { name?: string; link?: string; badge?: string };
  leftOut: string[];
};

function optionalText(value: unknown): string | null {
  if (value === undefined || value === null) return "";
  return typeof value === "string" ? value : null;
}

function parse(text: string, instruction: string): Parsed | null {
  const kind = certKind(text);
  if (kind === null) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(text.trim());
  } catch {
    return null;
  }
  if (!isObject(raw)) return null;
  const out: Parsed = { kind, target: "", name: "", link: "", badge: "", set: {}, leftOut: [] };
  const leftOut = raw.leftOut === undefined ? [] : raw.leftOut;
  if (!Array.isArray(leftOut) || leftOut.length > 5) return null;
  if (!leftOut.every((item) => typeof item === "string")) return null;
  out.leftOut = leftOut as string[];
  if (kind === "cert-add") {
    if (typeof raw.name !== "string") return null;
    const link = optionalText(raw.link);
    const badge = optionalText(raw.badge);
    if (link === null || badge === null) return null;
    out.name = raw.name;
    out.link = link;
    out.badge = badge;
  } else {
    if (typeof raw.target !== "string") return null;
    out.target = raw.target;
    if (kind === "cert-edit") {
      const set = raw.set === undefined ? {} : raw.set;
      if (!isObject(set) || !Object.keys(set).every((key) => key === "name" || key === "link" || key === "badge")) return null;
      for (const key of ["name", "link", "badge"] as const) {
        const value = set[key];
        if (value === undefined) continue;
        if (typeof value !== "string") return null;
        out.set[key] = value;
      }
    }
  }
  const shown = [out.name, out.link, out.badge, ...Object.values(out.set), ...out.leftOut];
  if (shown.some((value) => hasForeignEmoji(value, instruction))) return null;
  if (hasForeignEmoji(out.target, instruction)) return null;
  return out;
}

function typedIn(parsed: Parsed, instruction: string): boolean {
  const said = normalise(instruction);
  const named = (value: string): boolean => normalise(value) === "" ? value.trim() === "" : said.includes(normalise(value));
  const exact = (value: string): boolean => value.trim() === "" || instruction.includes(value.trim());
  if (parsed.kind !== "cert-add") {
    const target = parsed.target;
    if (target.length < 1 || target.length > 200 || target.trim() === "" || !named(target)) return false;
  }
  if (!named(parsed.name)) return false;
  if (parsed.set.name !== undefined && !named(parsed.set.name)) return false;
  if (!exact(parsed.link) || !exact(parsed.badge)) return false;
  if (parsed.set.link !== undefined && !exact(parsed.set.link)) return false;
  if (parsed.set.badge !== undefined && !exact(parsed.set.badge)) return false;
  return parsed.leftOut.every((item) => item.length >= 1 && item.length <= 200 && item.trim() !== "" && named(item));
}

export function readCertReply(
  text: string,
  entries: readonly CertEntry[],
  context: { instruction: string },
): CertReply {
  try {
    const { instruction } = context;
    const parsed = parse(text, instruction);
    if (parsed === null || !typedIn(parsed, instruction)) return UNCLEAR;
    const note = parsed.leftOut.length > 0 ? leftOutText(parsed.leftOut) : null;

    if (parsed.kind === "cert-add") {
      const content: CertificationContent = {
        name: parsed.name.trim(),
        icon: parsed.badge.trim(),
        url: parsed.link.trim(),
      };
      const wanted = normalise(content.name);
      const duplicate = entries.some((entry) => normalise(entry.content.name) === wanted);
      return { kind: "cert-add", proposal: { content, problems: problemsOf(content, () => true), duplicate, note } };
    }

    const target = parsed.target.trim();
    const found = findCertification(target, entries);
    if (found.kind === "none") {
      return { kind: "message", reason: "not-found", text: CERT_ASSISTANT_MESSAGES.notFound(target) };
    }
    if (found.kind === "many") {
      const names = found.entries.map((entry) => entry.content.name);
      return { kind: "message", reason: "ambiguous", text: CERT_ASSISTANT_MESSAGES.which(names) };
    }
    const { entry } = found;
    if (parsed.kind === "cert-delete") {
      return { kind: "cert-delete", deletion: { entryId: entry.id, before: entry.content } };
    }
    const before = entry.content;
    const after: CertificationContent = {
      name: parsed.set.name !== undefined ? parsed.set.name.trim() : before.name,
      icon: parsed.set.badge !== undefined ? parsed.set.badge.trim() : before.icon,
      url: parsed.set.link !== undefined ? parsed.set.link.trim() : before.url,
    };
    if (sameContent(before, after)) {
      return { kind: "message", reason: "nothing", text: CERT_ASSISTANT_MESSAGES.nothing };
    }
    const problems = problemsOf(after, (field) => after[field] !== before[field]);
    return { kind: "cert-edit", edit: { entryId: entry.id, before, after, problems, note } };
  } catch {
    return UNCLEAR;
  }
}
