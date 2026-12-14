import type { NoteContent, NoteSummary } from "./notes";
import { joinWith, leftOut as leftOutText, normalise, which as whichText } from "./assistantText";
import { findTarget, message, notFoundText, nothingText, readGuardedAsync, typedChecks } from "./assistantReader";
import type { ReaderContext, ReplyFamily } from "./assistantFamily";
import type { MessageReason } from "./assistant";
import { pickFrom } from "./assistantQuestion";
import type { PickState } from "./assistantQuestion";
import type { ModelReply } from "./assistantParse";
import { checkNote, courseKey } from "./notes";
import { suggestedKeys } from "./assistantSuggest";
import { isObject, isString, isStringList, nullable, oneOf, optional, pick, where } from "./wire";

// Turns the model's reply about one study note into a checked proposal or a plain message.
// Client-safe: it reads nothing, writes nothing and logs nothing. The model never sees a saved note.

export type NoteRecord = { id: string; title: string; course: string; body: string };

export type NoteAddProposal = { content: NoteContent; duplicate: boolean; note: string | null; suggested?: string[] };
export type NoteEditProposal = { entryId: string; before: NoteContent; after: NoteContent; note: string | null };
export type NoteDeletion = { entryId: string; before: NoteContent };

export type NoteMessage = {
  kind: "message";
  reason: Extract<MessageReason, "unclear" | "not-found" | "ambiguous" | "nothing" | "ask">;
  text: string;
};
export type NoteReply =
  | { kind: "note-add"; proposal: NoteAddProposal }
  | { kind: "note-edit"; edit: NoteEditProposal }
  | { kind: "note-delete"; deletion: NoteDeletion }
  | NoteMessage;

export const NOTE_ASSISTANT_MESSAGES = {
  unclear: "The assistant could not prepare a note change from that. Nothing was changed. Try rewording it.",
  nothing: nothingText("note"),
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
    return notFoundText("note", name);
  },
  which(labels: readonly string[]): string {
    return whichText("note", labels, false);
  },
  course(courses: readonly string[]): string {
    if (courses.length === 0) return "Which course does this note belong to?";
    const quoted = courses.map((course) => `"${course}"`);
    return `Which course does this note belong to (your notes use ${joinWith(quoted, "and")})?`;
  },
  needs(parts: readonly string[]): string {
    return `To add a note I also need ${joinWith(parts, "and")}. Nothing was saved.`;
  },
  problem(messages: readonly string[]): string {
    return `The note cannot be saved: ${messages.join("; ")}. Nothing was saved.`;
  },
  leftOut(details: readonly string[]): string {
    return leftOutText(details, "The assistant writes only a note's title, course and text");
  },
  duplicate(title: string, course: string): string {
    return `A note titled "${title}" already exists in the course "${course}". A second note will be added.`;
  },
};

const KINDS = ["note-add", "note-edit", "note-delete"] as const;
type Kind = (typeof KINDS)[number];

export const noteKinds: readonly string[] = KINDS;

export function sameNote(a: NoteContent, b: NoteContent): boolean {
  return a.title.trim() === b.title.trim() && a.course.trim() === b.course.trim() && a.text === b.text;
}

export function needsSearchSetUp(before: NoteContent, after: NoteContent): boolean {
  return before.title.trim() !== after.title.trim() || before.text !== after.text;
}

const UNCLEAR: NoteMessage = { kind: "message", reason: "unclear", text: NOTE_ASSISTANT_MESSAGES.unclear };
function proseTyped(text: string, instruction: string): boolean {
  const typed = [...(text.match(/\d+/g) ?? []), ...(text.match(/https?:\/\/\S+/g) ?? [])];
  if (!typed.every((word) => instruction.includes(word))) return false;
  if (!instruction.includes("#") && /^#{1,6} /m.test(text)) return false;
  const said = new Set((instruction.toLowerCase().match(/\p{L}+/gu) ?? []));
  return (text.toLowerCase().match(/\p{L}{4,}/gu) ?? []).every((word) => said.has(word));
}

function figuresTyped(text: string, instruction: string): boolean {
  const typed = [...(text.match(/\d+/g) ?? []), ...(text.match(/https?:\/\/\S+/g) ?? [])];
  return typed.every((word) => instruction.includes(word));
}

// A new note's text: figures and web addresses must be typed; outside headings, so must every word of four letters or more.
function newTextTyped(text: string, instruction: string): boolean {
  if (!figuresTyped(text, instruction)) return false;
  const said = new Set(instruction.toLowerCase().match(/\p{L}+/gu) ?? []);
  return text
    .split("\n")
    .filter((line) => !/^#{1,6}\s+\S/.test(line))
    .every((line) => (line.toLowerCase().match(/\p{L}{4,}/gu) ?? []).every((word) => said.has(word)));
}

// At most 10 courses in use, each once, spelled as the first note that has it.
function coursesInUse(notes: readonly NoteSummary[]): string[] {
  const byKey = new Map<string, string>();
  for (const note of notes) {
    const course = note.course.trim();
    if (course === "") continue;
    const key = courseKey(course);
    if (!byKey.has(key)) byKey.set(key, course);
  }
  return [...byKey.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).slice(0, 10).map(([, course]) => course);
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

const leftOutOf = optional(where(isStringList, (list) => list.length <= 5));
const textOf = optional(nullable(isString));
const isKind = oneOf(KINDS);
const ADD = pick({ leftOut: leftOutOf, title: isString, course: textOf, text: textOf });
const DELETE = pick({ target: isString, targetCourse: textOf });
const EDIT = pick({
  leftOut: leftOutOf,
  target: isString,
  targetCourse: textOf,
  set: optional(pick({ title: optional(isString), course: optional(isString), text: optional(isString) })),
  append: textOf,
});

function parse(raw: unknown): Parsed | null {
  if (!isObject(raw)) return null;
  const kind = raw.kind;
  if (!isKind(kind)) return null;
  const out: Parsed = { kind, target: "", targetCourse: "", title: "", course: "", text: "", set: {}, append: "", leftOut: [] };
  if (kind === "note-add") {
    if (!ADD(raw)) return null;
    return { ...out, leftOut: raw.leftOut ?? [], title: raw.title, course: raw.course ?? "", text: raw.text ?? "" };
  }
  if (kind === "note-delete") {
    return DELETE(raw) ? { ...out, target: raw.target, targetCourse: raw.targetCourse ?? "" } : null;
  }
  if (!EDIT(raw)) return null;
  const { title, course, text } = raw.set ?? {};
  const set: Parsed["set"] = {
    ...(title !== undefined && { title }),
    ...(course !== undefined && { course }),
    ...(text !== undefined && { text }),
  };
  return { ...out, leftOut: raw.leftOut ?? [], target: raw.target, targetCourse: raw.targetCourse ?? "", set, append: raw.append ?? "" };
}

function proposalTyped(parsed: Parsed, instruction: string): boolean {
  const { named, leftOut } = typedChecks(instruction, "strict");
  if (parsed.kind === "note-add") {
    return named(parsed.course) && figuresTyped(parsed.title, instruction) && newTextTyped(parsed.text, instruction) && leftOut(parsed.leftOut);
  }
  const values = [parsed.title, parsed.course, parsed.target, parsed.targetCourse, parsed.set.title ?? "", parsed.set.course ?? ""];
  if (!values.every(named)) return false;
  for (const prose of [parsed.text, parsed.append, parsed.set.text ?? ""]) {
    if (!proseTyped(prose, instruction)) return false;
  }
  return leftOut(parsed.leftOut);
}

function textsOf(parsed: Parsed): string[] {
  const { target, targetCourse, title, course, text, append, leftOut, set } = parsed;
  const setTexts = [set.title, set.course, set.text].filter(isString);
  return [target, targetCourse, title, course, text, append, ...leftOut, ...setTexts];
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

function find(parsed: Parsed, notes: readonly NoteSummary[], state?: PickState) {
  const wantedCourse = parsed.targetCourse.trim() === "" ? null : courseKey(parsed.targetCourse);
  return pickFrom(findTarget(
    notes.filter((note) => wantedCourse === null || courseKey(note.course) === wantedCourse),
    parsed.target,
    {
      names: (note) => [note.title],
      label: (note) => `"${note.title}" (${note.course})`,
      sort: (a, b) => {
        const byCourse = courseKey(a.course).localeCompare(courseKey(b.course));
        return byCourse !== 0 ? byCourse : normalise(a.title).localeCompare(normalise(b.title));
      },
    },
  ), state);
}

// The notes' titles are read for every note reply; a failed read is not an unclear reply.
export const noteFamily: ReplyFamily<NoteReply> = {
  kinds: noteKinds,
  cutOffKinds: noteKinds,
  async read(reply, ctx: ReaderContext) {
    return readNoteReply(reply, await ctx.readNotesForAssistant(), ctx);
  },
};

// The one note a change or delete names is read inside the safety net, so a failed read is the unclear answer.
export function readNoteReply(
  reply: ModelReply,
  notes: readonly NoteSummary[],
  context: { instruction: string; readNoteForAssistant(id: string): Promise<NoteRecord | null> } & Partial<PickState>,
): Promise<NoteReply> {
  return readGuardedAsync(
    {
      parse: (r) => parse(r.value),
      texts: textsOf,
      typed: (parsed, { instruction }) => proposalTyped(parsed, instruction),
      unclear: UNCLEAR,
      build: (parsed, ctx): Promise<NoteReply> => buildReply(parsed, notes, ctx.readNoteForAssistant, ctx, Array.isArray(ctx.candidates) ? { pick: ctx.pick ?? null, candidates: ctx.candidates } : undefined),
    },
    reply,
    context,
  );
}

async function buildReply(
  parsed: Parsed,
  notes: readonly NoteSummary[],
  load: (id: string) => Promise<NoteRecord | null>,
  context: { instruction: string },
  state?: PickState,
): Promise<NoteReply> {
  const note = parsed.leftOut.length > 0 ? NOTE_ASSISTANT_MESSAGES.leftOut(parsed.leftOut) : null;

  if (parsed.kind === "note-add") {
    if (parsed.course.trim() === "") {
      return { kind: "message", reason: "ask", text: NOTE_ASSISTANT_MESSAGES.course(coursesInUse(notes)) };
    }
    const missing: string[] = [];
    if (parsed.title.trim() === "") missing.push("a title");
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
    const suggested = suggestedKeys("note", { title: content.title, text: content.text }, context.instruction);
    return { kind: "note-add", proposal: { content, duplicate, note, ...(suggested.length > 0 && { suggested }) } };
  }

  const target = parsed.target.trim();
  if (target === "") return UNCLEAR;
  const course = parsed.targetCourse.trim() === "" ? null : parsed.targetCourse.trim();
  const notFound = message("not-found", NOTE_ASSISTANT_MESSAGES.notFound(target, course));
  const found = find(parsed, notes, state);
  if (found.kind === "none") return notFound;
  if (found.kind === "many") return message("ambiguous", NOTE_ASSISTANT_MESSAGES.which(found.labels));
  const entryId = found.item.id;
  const record = await load(entryId);
  if (record === null) return notFound;
  const before: NoteContent = { title: record.title, course: record.course, text: record.body };
  if (parsed.kind === "note-delete") return { kind: "note-delete", deletion: { entryId, before } };

  const set = parsed.set;
  const append = parsed.append.trim();
  if (set.title === undefined && set.course === undefined && set.text === undefined && append === "") {
    return message("nothing", NOTE_ASSISTANT_MESSAGES.nothing);
  }
  let body = set.text !== undefined ? set.text.trim() : before.text;
  if (append !== "") body = `${body.trimEnd()}\n\n${append}`;
  const after: NoteContent = {
    title: set.title !== undefined ? set.title.trim() : before.title,
    course: set.course !== undefined ? set.course.trim() : before.course,
    text: body,
  };
  if (sameNote(before, after)) return message("nothing", NOTE_ASSISTANT_MESSAGES.nothing);
  const problem = problemOf(after);
  if (problem !== null) return problem;
  return { kind: "note-edit", edit: { entryId, before, after, note } };
}
