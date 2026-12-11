import type { NoteContent, NoteSummary } from "./notes";
import { checkNote, courseKey } from "./notes";

// Turns the model's reply about one study note into a checked proposal or a plain message.
// Client-safe: it reads nothing, writes nothing and logs nothing. The model never sees a saved note.

export type NoteRecord = { id: string; title: string; course: string; body: string };

export type NoteAddProposal = { content: NoteContent; duplicate: boolean; note: string | null };
export type NoteEditProposal = { entryId: string; before: NoteContent; after: NoteContent; note: string | null };
export type NoteDeletion = { entryId: string; before: NoteContent };

export type NoteMessage = {
  kind: "message";
  reason: "unclear" | "not-found" | "ambiguous" | "nothing";
  text: string;
};
export type NoteReply =
  | { kind: "note-add"; proposal: NoteAddProposal }
  | { kind: "note-edit"; edit: NoteEditProposal }
  | { kind: "note-delete"; deletion: NoteDeletion }
  | NoteMessage;

function joinWith(items: readonly string[], last: string): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} ${last} ${items[items.length - 1]}`;
}

export const NOTE_ASSISTANT_MESSAGES = {
  unclear: "The assistant could not prepare a note change from that. Nothing was changed. Try rewording it.",
  nothing: "That would not change the note. Nothing was changed.",
  saved: "Note saved.",
  notSearchable: "The note is saved but is not yet searchable.",
  deleted: "Note deleted.",
  rejected: "Nothing was saved.",
  cancelled: "Nothing was saved. The note was not deleted.",
  changed:
    "The note changed since the proposal was made. The change could not be saved and nothing was changed. Ask again for a fresh proposal.",
  gone: "The note no longer exists. The change could not be saved and nothing was changed.",
  changedDelete: "The note changed since the proposal was made. Nothing was deleted. Ask again for a fresh proposal.",
  goneDelete: "The note no longer exists. Nothing was deleted.",
  notSaved: "The note was not saved. Try again.",
  notDeleted: "The note was not deleted. Try again.",
  notFound(name: string, course: string | null): string {
    if (course !== null && course.trim() !== "") {
      return `No note matching "${name}" in the course "${course}" was found. Nothing was changed.`;
    }
    return `No note matching "${name}" was found. Nothing was changed.`;
  },
  which(labels: readonly string[]): string {
    const list =
      labels.length > 5 ? `${labels.slice(0, 5).join(", ")} and ${labels.length - 5} more` : joinWith(labels, "or");
    return `Which note do you mean: ${list}? Nothing was changed.`;
  },
  needs(parts: readonly string[]): string {
    return `To add a note I also need ${joinWith(parts, "and")}. Nothing was saved.`;
  },
  problem(messages: readonly string[]): string {
    return `The note cannot be saved: ${messages.join("; ")}. Nothing was saved.`;
  },
  leftOut(details: readonly string[]): string {
    const marked = details.map((detail) => `"${detail}"`);
    return `The assistant writes only a note's title, course and text, so ${joinWith(marked, "and")} ${marked.length === 1 ? "is" : "are"} left out.`;
  },
  duplicate(title: string, course: string): string {
    return `A note titled "${title}" already exists in the course "${course}". A second note will be added.`;
  },
};

const KINDS = ["note-add", "note-edit", "note-delete"] as const;
type Kind = (typeof KINDS)[number];

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function noteKind(text: string): Kind | null {
  try {
    const trimmed = text.trim();
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (!isObject(parsed)) return null;
      return KINDS.find((kind) => kind === parsed.kind) ?? null;
    } catch {
      return KINDS.find((kind) => trimmed.startsWith(`{"kind":"${kind}"`)) ?? null;
    }
  } catch {
    return null;
  }
}

export function sameNote(a: NoteContent, b: NoteContent): boolean {
  return a.title.trim() === b.title.trim() && a.course.trim() === b.course.trim() && a.text === b.text;
}

export function needsSearchSetUp(before: NoteContent, after: NoteContent): boolean {
  return before.title.trim() !== after.title.trim() || before.text !== after.text;
}

const UNCLEAR: NoteMessage = { kind: "message", reason: "unclear", text: NOTE_ASSISTANT_MESSAGES.unclear };
const PICTOGRAPH = /\p{Extended_Pictographic}/u;

function normalise(text: string): string {
  return text.replace(/[©®™]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
}

function hasForeignEmoji(text: string, instruction: string): boolean {
  for (const char of text) {
    if (char === "©" || char === "®" || char === "™" || !PICTOGRAPH.test(char)) continue;
    if (!instruction.includes(char)) return true;
  }
  return false;
}

function proseTyped(text: string, instruction: string): boolean {
  const typed = [...(text.match(/\d+/g) ?? []), ...(text.match(/https?:\/\/\S+/g) ?? [])];
  if (!typed.every((word) => instruction.includes(word))) return false;
  if (!instruction.includes("#") && /^#{1,6} /m.test(text)) return false;
  const said = new Set((instruction.toLowerCase().match(/\p{L}+/gu) ?? []));
  return (text.toLowerCase().match(/\p{L}{4,}/gu) ?? []).every((word) => said.has(word));
}

type Parsed = {
  kind: Kind;
  target: string;
  targetCourse: string;
  title: string;
  course: string;
  text: string;
  set: { title?: string; course?: string; text?: string };
  append: string;
  leftOut: string[];
};

function optionalText(value: unknown): string | null {
  if (value === undefined || value === null) return "";
  return typeof value === "string" ? value : null;
}

function parse(text: string): Parsed | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text.trim());
  } catch {
    return null;
  }
  if (!isObject(raw)) return null;
  const kind = KINDS.find((candidate) => candidate === raw.kind);
  if (kind === undefined) return null;
  const out: Parsed = { kind, target: "", targetCourse: "", title: "", course: "", text: "", set: {}, append: "", leftOut: [] };
  if (kind !== "note-delete") {
    const leftOut = raw.leftOut === undefined ? [] : raw.leftOut;
    if (!Array.isArray(leftOut) || leftOut.length > 5 || !leftOut.every((item) => typeof item === "string")) return null;
    out.leftOut = leftOut as string[];
  }
  if (kind === "note-add") {
    if (typeof raw.title !== "string") return null;
    const course = optionalText(raw.course);
    const body = optionalText(raw.text);
    if (course === null || body === null) return null;
    Object.assign(out, { title: raw.title, course, text: body });
    return out;
  }
  if (typeof raw.target !== "string") return null;
  const targetCourse = optionalText(raw.targetCourse);
  if (targetCourse === null) return null;
  out.target = raw.target;
  out.targetCourse = targetCourse;
  if (kind === "note-delete") return out;
  const set = raw.set === undefined ? {} : raw.set;
  if (!isObject(set)) return null;
  for (const key of ["title", "course", "text"] as const) {
    const value = set[key];
    if (value === undefined) continue;
    if (typeof value !== "string") return null;
    out.set[key] = value;
  }
  const append = optionalText(raw.append);
  if (append === null) return null;
  out.append = append;
  return out;
}

function typedIn(parsed: Parsed, instruction: string): boolean {
  const said = normalise(instruction);
  const named = (value: string): boolean => {
    const wanted = normalise(value);
    return wanted === "" ? value.trim() === "" : said.includes(wanted);
  };
  const values = [parsed.title, parsed.course, parsed.target, parsed.targetCourse, parsed.set.title ?? "", parsed.set.course ?? ""];
  if (!values.every(named)) return false;
  for (const prose of [parsed.text, parsed.append, parsed.set.text ?? ""]) {
    if (!proseTyped(prose, instruction)) return false;
  }
  return parsed.leftOut.every((item) => item.length >= 1 && item.length <= 200 && item.trim() !== "" && named(item));
}

function hasEmoji(parsed: Parsed, instruction: string): boolean {
  const strings = [
    parsed.target,
    parsed.targetCourse,
    parsed.title,
    parsed.course,
    parsed.text,
    parsed.append,
    ...parsed.leftOut,
    ...Object.values(parsed.set),
  ];
  return strings.some((value) => hasForeignEmoji(value, instruction));
}

function problemOf(content: NoteContent): NoteMessage | null {
  const checked = checkNote(content);
  if (checked.ok) return null;
  const messages = (["title", "course", "text"] as const).flatMap((field) => {
    const message = checked.errors[field];
    return message === undefined ? [] : [message];
  });
  return { kind: "message", reason: "unclear", text: NOTE_ASSISTANT_MESSAGES.problem(messages) };
}

function find(parsed: Parsed, notes: readonly NoteSummary[]): NoteSummary[] {
  const wanted = normalise(parsed.target);
  const wantedCourse = parsed.targetCourse.trim() === "" ? null : courseKey(parsed.targetCourse);
  const pool = notes.filter((note) => wantedCourse === null || courseKey(note.course) === wantedCourse);
  const equal = pool.filter((note) => normalise(note.title) === wanted);
  const matches = equal.length > 0 ? equal : pool.filter((note) => normalise(note.title).includes(wanted));
  return matches.sort((a, b) => {
    const byCourse = courseKey(a.course).localeCompare(courseKey(b.course));
    return byCourse !== 0 ? byCourse : normalise(a.title).localeCompare(normalise(b.title));
  });
}

export async function readNoteReply(
  text: string,
  notes: readonly NoteSummary[],
  context: { instruction: string },
  load: (id: string) => Promise<NoteRecord | null>,
): Promise<NoteReply> {
  try {
    const { instruction } = context;
    const parsed = parse(text);
    if (parsed === null || hasEmoji(parsed, instruction) || !typedIn(parsed, instruction)) return UNCLEAR;
    const note = parsed.leftOut.length > 0 ? NOTE_ASSISTANT_MESSAGES.leftOut(parsed.leftOut) : null;

    if (parsed.kind === "note-add") {
      const missing: string[] = [];
      if (parsed.title.trim() === "") missing.push("a title");
      if (parsed.course.trim() === "") missing.push("a course");
      if (parsed.text.trim() === "") missing.push("the note text");
      if (missing.length > 0) {
        return { kind: "message", reason: "unclear", text: NOTE_ASSISTANT_MESSAGES.needs(missing) };
      }
      const content: NoteContent = { title: parsed.title.trim(), course: parsed.course.trim(), text: parsed.text.trim() };
      const problem = problemOf(content);
      if (problem !== null) return problem;
      const duplicate = notes.some(
        (stored) =>
          stored.title.trim().toLowerCase() === content.title.toLowerCase() &&
          courseKey(stored.course) === courseKey(content.course),
      );
      return { kind: "note-add", proposal: { content, duplicate, note } };
    }

    const target = parsed.target.trim();
    if (target === "") return UNCLEAR;
    const course = parsed.targetCourse.trim() === "" ? null : parsed.targetCourse.trim();
    const notFound: NoteMessage = {
      kind: "message",
      reason: "not-found",
      text: NOTE_ASSISTANT_MESSAGES.notFound(target, course),
    };
    const matches = find(parsed, notes);
    if (matches.length === 0) return notFound;
    if (matches.length > 1) {
      const labels = matches.map((match) => `"${match.title}" (${match.course})`);
      return { kind: "message", reason: "ambiguous", text: NOTE_ASSISTANT_MESSAGES.which(labels) };
    }
    const entryId = matches[0].id;
    const record = await load(entryId);
    if (record === null) return notFound;
    const before: NoteContent = { title: record.title, course: record.course, text: record.body };
    if (parsed.kind === "note-delete") return { kind: "note-delete", deletion: { entryId, before } };

    const set = parsed.set;
    const append = parsed.append.trim();
    if (set.title === undefined && set.course === undefined && set.text === undefined && append === "") {
      return { kind: "message", reason: "nothing", text: NOTE_ASSISTANT_MESSAGES.nothing };
    }
    let body = set.text !== undefined ? set.text.trim() : before.text;
    if (append !== "") body = `${body.trimEnd()}\n\n${append}`;
    const after: NoteContent = {
      title: set.title !== undefined ? set.title.trim() : before.title,
      course: set.course !== undefined ? set.course.trim() : before.course,
      text: body,
    };
    if (sameNote(before, after)) return { kind: "message", reason: "nothing", text: NOTE_ASSISTANT_MESSAGES.nothing };
    const problem = problemOf(after);
    if (problem !== null) return problem;
    return { kind: "note-edit", edit: { entryId, before, after, note } };
  } catch {
    return UNCLEAR;
  }
}
