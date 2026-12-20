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
import { mainTopicsOf, placementProblem, TOPIC_MESSAGES } from "./noteTopics";
import { isObject, isString, isStringList, nullable, oneOf, optional, pick, where } from "./wire";

// Turns the model's reply about one study note into a checked proposal or a plain message.
// Client-safe: it reads nothing, writes nothing and logs nothing. The model never sees a saved note.

export type NoteRecord = { id: string; title: string; course: string; body: string };

export type NoteAddProposal = {
  content: NoteContent;
  duplicate: boolean;
  note: string | null;
  suggested?: string[];
  mainTopic?: { id: string; title: string; course: string };
  placement?: "sub-topic-limit";
};
export type NoteEditProposal = {
  entryId: string;
  before: NoteContent;
  after: NoteContent;
  note: string | null;
  move?: { before: { id: string; title: string } | null; after: { id: string; title: string } };
  placement?: "has-sub-topics" | "sub-topic-limit";
};
export type NoteDeletion = { entryId: string; before: NoteContent; subTopics?: number };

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
  mainTopics(labels: readonly string[]): string {
    return whichText("main topic", labels, false);
  },
  noMainTopic: "You have no main topic yet, so a note cannot be placed under one. Nothing was changed.",
  noMainTopicShown: "None (a main topic)",
  placement: {
    "has-sub-topics": "A main topic that holds sub topics cannot be placed under another main topic",
    "sub-topic-limit": TOPIC_MESSAGES["sub-topic-limit"](""),
  },
  parentGone: "The main topic no longer exists. The note was not saved.",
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
  mainTopic: string;
  set: { title?: string; course?: string; text?: string; mainTopic?: string };
  append: string;
  leftOut: string[];
};

const leftOutOf = optional(where(isStringList, (list) => list.length <= 5));
const textOf = optional(nullable(isString));
const isKind = oneOf(KINDS);
const ADD = pick({ leftOut: leftOutOf, title: isString, course: textOf, text: textOf, mainTopic: textOf });
const DELETE = pick({ target: isString, targetCourse: textOf });
const EDIT = pick({
  leftOut: leftOutOf,
  target: isString,
  targetCourse: textOf,
  set: optional(pick({ title: optional(isString), course: optional(isString), text: optional(isString), mainTopic: textOf })),
  append: textOf,
});

function parse(raw: unknown): Parsed | null {
  if (!isObject(raw)) return null;
  const kind = raw.kind;
  if (!isKind(kind)) return null;
  const out: Parsed = { kind, target: "", targetCourse: "", title: "", course: "", text: "", mainTopic: "", set: {}, append: "", leftOut: [] };
  if (kind === "note-add") {
    if (!ADD(raw)) return null;
    return { ...out, leftOut: raw.leftOut ?? [], title: raw.title, course: raw.course ?? "", text: raw.text ?? "", mainTopic: raw.mainTopic ?? "" };
  }
  if (kind === "note-delete") {
    return DELETE(raw) ? { ...out, target: raw.target, targetCourse: raw.targetCourse ?? "" } : null;
  }
  if (!EDIT(raw)) return null;
  const { title, course, text, mainTopic } = raw.set ?? {};
  const set: Parsed["set"] = {
    ...(title !== undefined && { title }),
    ...(course !== undefined && { course }),
    ...(text !== undefined && { text }),
    ...(typeof mainTopic === "string" && { mainTopic }),
  };
  return { ...out, leftOut: raw.leftOut ?? [], target: raw.target, targetCourse: raw.targetCourse ?? "", set, append: raw.append ?? "" };
}

function proposalTyped(parsed: Parsed, instruction: string): boolean {
  const { named, leftOut } = typedChecks(instruction, "strict");
  if (parsed.kind === "note-add") {
    return named(parsed.course) && named(parsed.mainTopic) && figuresTyped(parsed.title, instruction) && newTextTyped(parsed.text, instruction) && leftOut(parsed.leftOut);
  }
  const values = [parsed.title, parsed.course, parsed.target, parsed.targetCourse, parsed.set.title ?? "", parsed.set.course ?? "", parsed.set.mainTopic ?? ""];
  if (!values.every(named)) return false;
  for (const prose of [parsed.text, parsed.append, parsed.set.text ?? ""]) {
    if (!proseTyped(prose, instruction)) return false;
  }
  return leftOut(parsed.leftOut);
}

function textsOf(parsed: Parsed): string[] {
  const { target, targetCourse, title, course, text, mainTopic, append, leftOut, set } = parsed;
  const setTexts = [set.title, set.course, set.text, set.mainTopic].filter(isString);
  return [target, targetCourse, title, course, text, mainTopic, append, ...leftOut, ...setTexts];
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

function findRaw(parsed: Parsed, notes: readonly NoteSummary[]) {
  const wantedCourse = parsed.targetCourse.trim() === "" ? null : courseKey(parsed.targetCourse);
  return findTarget(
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
  );
}

const byCourseThenTitle = (a: NoteSummary, b: NoteSummary): number => {
  const byCourse = courseKey(a.course).localeCompare(courseKey(b.course));
  return byCourse !== 0 ? byCourse : normalise(a.title).localeCompare(normalise(b.title));
};

// The main topic a note is placed under: never a sub topic, never the note itself. A typed course only breaks a tie.
function findMainTopic(
  name: string,
  typedCourse: string,
  notes: readonly NoteSummary[],
  exceptId: string | null,
  state?: PickState,
): { kind: "one"; item: NoteSummary } | { kind: "message"; message: NoteMessage } {
  const mains = mainTopicsOf(notes).filter((note) => note.id !== exceptId);
  const label = (note: NoteSummary): string => `"${note.title}" (${note.course})`;
  const found = findTarget(mains, name, { names: (note) => [note.title], label, sort: byCourseThenTitle });
  if (found.kind === "none") {
    const text = mains.length === 0 ? NOTE_ASSISTANT_MESSAGES.noMainTopic : NOTE_ASSISTANT_MESSAGES.mainTopics(mains.slice(0, 10).map(label));
    return { kind: "message", message: message("ask", text) };
  }
  let result = found;
  if (found.kind === "many" && typedCourse.trim() !== "") {
    const narrowed = found.items.filter((note) => courseKey(note.course) === courseKey(typedCourse));
    if (narrowed.length === 1) result = { kind: "one", item: narrowed[0] };
  }
  const picked = pickFrom(result, state);
  if (picked.kind === "one") return { kind: "one", item: picked.item };
  if (picked.kind === "many") return { kind: "message", message: message("ambiguous", NOTE_ASSISTANT_MESSAGES.mainTopics(picked.labels)) };
  return { kind: "message", message: message("ask", NOTE_ASSISTANT_MESSAGES.noMainTopic) };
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

function buildAdd(
  parsed: Parsed,
  notes: readonly NoteSummary[],
  context: { instruction: string },
  note: string | null,
  state?: PickState,
): NoteReply {
  let main: NoteSummary | null = null;
  if (parsed.mainTopic.trim() !== "") {
    const topic = findMainTopic(parsed.mainTopic, parsed.course, notes, null, state);
    if (topic.kind === "message") return topic.message;
    main = topic.item;
  }
  if (main === null && parsed.course.trim() === "") {
    return { kind: "message", reason: "ask", text: NOTE_ASSISTANT_MESSAGES.course(coursesInUse(notes)) };
  }
  const missing: string[] = [];
  if (parsed.title.trim() === "") missing.push("a title");
  if (parsed.text.trim() === "") missing.push("the note text");
  if (missing.length > 0) {
    return { kind: "message", reason: "unclear", text: NOTE_ASSISTANT_MESSAGES.needs(missing) };
  }
  const content: NoteContent = { title: parsed.title.trim(), course: main !== null ? main.course.trim() : parsed.course.trim(), text: parsed.text.trim() };
  const problem = problemOf(content);
  if (problem !== null) return problem;
  const duplicate = notes.some(
    (stored) =>
      stored.title.trim().toLowerCase() === content.title.toLowerCase() &&
      courseKey(stored.course) === courseKey(content.course),
  );
  const suggested = suggestedKeys("note", { title: content.title, text: content.text }, context.instruction);
  const placement =
    main === null
      ? null
      : placementProblem({ noteId: null, parentId: main.id, rows: notes.map(({ id, parentId }) => ({ id, parentId })) });
  return {
    kind: "note-add",
    proposal: {
      content,
      duplicate,
      note,
      ...(suggested.length > 0 && { suggested }),
      ...(main !== null && { mainTopic: { id: main.id, title: main.title, course: main.course } }),
      ...(placement === "sub-topic-limit" && { placement }),
    },
  };
}

function buildEdit(
  parsed: Parsed,
  notes: readonly NoteSummary[],
  found: { item: NoteSummary },
  before: NoteContent,
  note: string | null,
  state: PickState | undefined,
  targetMany: boolean,
): NoteReply {
  const entryId = found.item.id;
  const set = parsed.set;
  const append = parsed.append.trim();
  const named = (set.mainTopic ?? "").trim();
  if (set.title === undefined && set.course === undefined && set.text === undefined && append === "" && named === "") {
    return message("nothing", NOTE_ASSISTANT_MESSAGES.nothing);
  }
  let main: NoteSummary | null = null;
  if (named !== "") {
    // One pick state serves one question: it is handed on only when the target step was not a many result.
    const topic = findMainTopic(named, set.course ?? "", notes, entryId, targetMany ? undefined : state);
    if (topic.kind === "message") return topic.message;
    if (topic.item.id !== found.item.parentId) main = topic.item;
  }
  let body = set.text !== undefined ? set.text.trim() : before.text;
  if (append !== "") body = `${body.trimEnd()}\n\n${append}`;
  const after: NoteContent = {
    title: set.title !== undefined ? set.title.trim() : before.title,
    course: main !== null ? main.course.trim() : set.course !== undefined ? set.course.trim() : before.course,
    text: body,
  };
  if (main === null && sameNote(before, after)) return message("nothing", NOTE_ASSISTANT_MESSAGES.nothing);
  const problem = problemOf(after);
  if (problem !== null) return problem;
  if (main === null) return { kind: "note-edit", edit: { entryId, before, after, note } };
  const present = notes.find((stored) => stored.id === found.item.parentId);
  const placement = placementProblem({ noteId: entryId, parentId: main.id, rows: notes.map(({ id, parentId }) => ({ id, parentId })) });
  return {
    kind: "note-edit",
    edit: {
      entryId,
      before,
      after,
      note,
      move: { before: present === undefined ? null : { id: present.id, title: present.title }, after: { id: main.id, title: main.title } },
      ...((placement === "has-sub-topics" || placement === "sub-topic-limit") && { placement }),
    },
  };
}

async function buildReply(
  parsed: Parsed,
  notes: readonly NoteSummary[],
  load: (id: string) => Promise<NoteRecord | null>,
  context: { instruction: string },
  state?: PickState,
): Promise<NoteReply> {
  const note = parsed.leftOut.length > 0 ? NOTE_ASSISTANT_MESSAGES.leftOut(parsed.leftOut) : null;

  if (parsed.kind === "note-add") return buildAdd(parsed, notes, context, note, state);

  const target = parsed.target.trim();
  if (target === "") return UNCLEAR;
  const course = parsed.targetCourse.trim() === "" ? null : parsed.targetCourse.trim();
  const notFound = message("not-found", NOTE_ASSISTANT_MESSAGES.notFound(target, course));
  const raw = findRaw(parsed, notes);
  const found = pickFrom(raw, state);
  if (found.kind === "none") return notFound;
  if (found.kind === "many") return message("ambiguous", NOTE_ASSISTANT_MESSAGES.which(found.labels));
  const entryId = found.item.id;
  const record = await load(entryId);
  if (record === null) return notFound;
  const before: NoteContent = { title: record.title, course: record.course, text: record.body };
  if (parsed.kind === "note-delete") {
    const subTopics = notes.filter((stored) => stored.parentId === entryId).length;
    return { kind: "note-delete", deletion: { entryId, before, ...(subTopics > 0 && { subTopics }) } };
  }

  return buildEdit(parsed, notes, found, before, note, state, raw.kind === "many");
}
