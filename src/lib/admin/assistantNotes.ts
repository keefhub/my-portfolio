import type { NoteContent, NoteSummary } from "./notes";
import { joinWith, leftOut as leftOutText, normalise, saidWhole, which as whichText } from "./assistantText";
import { findTarget, message, notFoundText, nothingText, readGuardedAsync, typedChecks } from "./assistantReader";
import type { ReaderContext, ReplyFamily } from "./assistantFamily";
import { checkDraftedText } from "./assistantDraft";
import type { Heard } from "./assistantListFields";
import type { MessageReason } from "./assistant";
import { factQuestion, missingQuestion, pickFrom } from "./assistantQuestion";
import type { PickState } from "./assistantQuestion";
import type { FromEntry, ModelReply } from "./assistantParse";
import { checkNote, courseKey } from "./notes";
import { suggestedKeys } from "./assistantSuggest";
import { marksOf, readFacts, type FactRecord, type FactsOf, type ReadFactsResult, type ReplyMarks, type WorkedMark } from "./assistantWorkedOut";
import { backsName } from "./assistantWordFit";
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
  | { kind: "note-add"; proposal: NoteAddProposal; marks?: ReplyMarks }
  | { kind: "note-edit"; edit: NoteEditProposal; marks?: ReplyMarks }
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
// The owner's words bound a note's text: every word of four letters or more is typed. A new note may have headings of its
// own, whose words are free; a change to a saved note adds no heading unless the owner typed "#". Figures and web
// addresses are the draft check's.
function noteWordsTyped(text: string, instruction: string, newNote: boolean): boolean {
  if (!newNote && !instruction.includes("#") && /^#{1,6} /m.test(text)) return false;
  const said = new Set(instruction.toLowerCase().match(/\p{L}+/gu) ?? []);
  return text
    .split("\n")
    .filter((line) => !newNote || !/^#{1,6}\s+\S/.test(line))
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
  // A null main topic is kept: words the reply quoted beside it were then not understood.
  set: { title?: string; course?: string; text?: string; mainTopic?: string | null };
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

// How each key of a note reply is read from the owner's words.
const ADD_FACTS: FactsOf<typeof ADD> = { leftOut: "plain", title: "name", course: "name", text: "drafted", mainTopic: "target" };
const DELETE_FACTS: FactsOf<typeof DELETE> = { target: "target", targetCourse: "target" };
const EDIT_FACTS: FactsOf<typeof EDIT> = {
  leftOut: "plain",
  target: "target",
  targetCourse: "target",
  set: { title: "name", course: "name", text: "drafted", mainTopic: "target" },
  append: "drafted",
};

function factsRead(facts: FactRecord, values: Record<string, unknown>, heard: Heard): ReadFactsResult {
  const { instruction: ownerWords, today, from, earlier } = heard;
  return readFacts({ facts, values, from, earlier, ownerWords, today, subject: "note" });
}

// A title is the assistant's to word, so the shared rule does not search the owner's words for it. One the reply quoted
// words for, spelled out from a typo or a short form, is still marked with them. Each of its words stands whole in the
// instruction or is backed by the quoted words: nothing else the owner wrote backs one loosely.
function titleMark(title: string, heard: Heard): WorkedMark | null {
  const entry = heard.from.find((item) => item.field === "title" && item.words.trim() !== "" && saidWhole(item.words, heard.instruction));
  if (entry === undefined) return null;
  const rest = (title.match(/[\p{L}\p{N}]+/gu) ?? []).filter((word) => !saidWhole(word, heard.instruction));
  return rest.length > 0 && backsName(rest.join(" "), entry.words) !== null ? { key: "title", words: entry.words } : null;
}

// A drafted figure marks the title; "Suggested" is left off when every other part of the title is the owner's.
function onlyFiguresMarked(title: string, figures: readonly WorkedMark[], instruction: string): boolean {
  if (figures.length === 0) return false;
  return figures
    .reduce((parts, { value }) => parts.flatMap((part) => (value === undefined ? [part] : part.split(value))), [title])
    .map((part) => part.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ""))
    .every((part) => part === "" || saidWhole(part, instruction));
}

// The not-understood sentences, then the one question.
function unreadThen(read: ReadFactsResult, key: string, question: string): string {
  const heard = read.unread.filter((part) => part.key === key).map(({ words }) => `"${words}" was not understood.`);
  return [...new Set(heard), question].join(" ");
}

const isAsked = (read: ReadFactsResult, key: string): boolean => read.absent.includes(key) || read.unread.some((part) => part.key === key);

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
    ...(mainTopic !== undefined && { mainTopic }),
  };
  return { ...out, leftOut: raw.leftOut ?? [], target: raw.target, targetCourse: raw.targetCourse ?? "", set, append: raw.append ?? "" };
}

// What nobody typed is asked about; only a change's own wording is refused here.
function proposalTyped(parsed: Parsed, instruction: string): boolean {
  if (parsed.kind === "note-add") return noteWordsTyped(parsed.text, instruction, true);
  return [parsed.append, parsed.set.text ?? ""].every((prose) => noteWordsTyped(prose, instruction, false));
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
      sort: byCourseThenTitle,
    },
  );
}

const byCourseThenTitle = (a: NoteSummary, b: NoteSummary): number => {
  const byCourse = courseKey(a.course).localeCompare(courseKey(b.course));
  return byCourse !== 0 ? byCourse : normalise(a.title).localeCompare(normalise(b.title));
};

const noteLabel = (note: NoteSummary): string => `"${note.title}" (${note.course})`;

// The course a change or delete looks in. One the owner's words do not give is never dropped to widen the search: it
// stands when every note the title fits is in it, and else the course is asked about.
function targetCourseOf(
  named: string,
  target: string,
  read: ReadFactsResult,
  notes: readonly NoteSummary[],
): { kind: "message"; message: NoteMessage } | { kind: "course"; course: string } {
  const heard = read.values.targetCourse;
  const backed = isString(heard) && (heard === named || backsName(named, heard) !== null);
  const unread = read.unread.some((part) => part.key === "targetCourse");
  if (!unread && (named === "" || backed)) return { kind: "course", course: named };
  const fitting = notes.filter((note) => normalise(note.title).includes(normalise(target)));
  if (fitting.length === 0) return { kind: "course", course: "" };
  if (!unread && fitting.every((note) => courseKey(note.course) === courseKey(named))) return { kind: "course", course: named };
  const question = NOTE_ASSISTANT_MESSAGES.course(coursesInUse(fitting));
  return { kind: "message", message: message("ask", unreadThen(read, "targetCourse", question)) };
}

// The existing question of a main topic that names none.
function mainTopicQuestion(mains: readonly NoteSummary[]): string {
  return mains.length === 0 ? NOTE_ASSISTANT_MESSAGES.noMainTopic : NOTE_ASSISTANT_MESSAGES.mainTopics(mains.slice(0, 10).map(noteLabel));
}

const mainsBut = (notes: readonly NoteSummary[], exceptId: string | null): NoteSummary[] =>
  mainTopicsOf(notes).filter((note) => note.id !== exceptId);

// The main topic a note is placed under: never a sub topic, never the note itself. A typed course only breaks a tie.
function findMainTopic(
  name: string,
  typedCourse: string,
  notes: readonly NoteSummary[],
  exceptId: string | null,
  state?: PickState,
): { kind: "one"; item: NoteSummary } | { kind: "message"; message: NoteMessage } {
  const mains = mainsBut(notes, exceptId);
  const found = findTarget(mains, name, { names: (note) => [note.title], label: noteLabel, sort: byCourseThenTitle });
  if (found.kind === "none") return { kind: "message", message: message("ask", mainTopicQuestion(mains)) };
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
  facts: { "note-add": ADD_FACTS, "note-edit": EDIT_FACTS, "note-delete": DELETE_FACTS },
  async read(reply, ctx: ReaderContext) {
    return readNoteReply(reply, await ctx.readNotesForAssistant(), ctx);
  },
};

// The one note a change or delete names is read inside the safety net, so a failed read is the unclear answer.
export function readNoteReply(
  reply: ModelReply,
  notes: readonly NoteSummary[],
  context: {
    instruction: string;
    today?: string;
    earlierFrom?: readonly FromEntry[];
    readNoteForAssistant(id: string): Promise<NoteRecord | null>;
  } & Partial<PickState>,
): Promise<NoteReply> {
  return readGuardedAsync(
    {
      parse: (r) => parse(r.value),
      texts: textsOf,
      typed: (parsed, { instruction }) => proposalTyped(parsed, instruction),
      unclear: UNCLEAR,
      build: (parsed, ctx): Promise<NoteReply> => {
        const heard: Heard = { instruction: ctx.instruction, today: ctx.today ?? "", from: reply.from ?? [], earlier: ctx.earlierFrom ?? [] };
        // A left-out detail the owner did not type is dropped.
        const typed = typedChecks(ctx.instruction, "strict");
        const given: Parsed = { ...parsed, leftOut: parsed.leftOut.filter((item) => typed.leftOut([item])) };
        const state = Array.isArray(ctx.candidates) ? { pick: ctx.pick ?? null, candidates: ctx.candidates } : undefined;
        return buildReply(given, notes, ctx.readNoteForAssistant, heard, state);
      },
    },
    reply,
    context,
  );
}

function buildAdd(parsed: Parsed, notes: readonly NoteSummary[], heard: Heard, note: string | null, state?: PickState): NoteReply {
  const texts = [{ key: "title", text: parsed.title }, { key: "text", text: parsed.text }];
  const drafted = checkDraftedText({ texts, from: heard.from, backing: "", ownerWords: heard.instruction });
  if (drafted.unbacked.length > 0) return UNCLEAR;
  const read = factsRead(
    ADD_FACTS,
    { title: parsed.title, course: parsed.course || null, text: parsed.text, mainTopic: parsed.mainTopic || null },
    heard,
  );
  if (isAsked(read, "mainTopic")) return message("ask", unreadThen(read, "mainTopic", mainTopicQuestion(mainsBut(notes, null))));
  const topicName = isString(read.values.mainTopic) ? read.values.mainTopic.trim() : "";
  const courseName = isString(read.values.course) ? read.values.course.trim() : "";
  let main: NoteSummary | null = null;
  if (topicName !== "") {
    const topic = findMainTopic(topicName, courseName, notes, null, state);
    if (topic.kind === "message") return topic.message;
    main = topic.item;
  }
  if (main === null && courseName === "") {
    return message("ask", unreadThen(read, "course", NOTE_ASSISTANT_MESSAGES.course(coursesInUse(notes))));
  }
  const missing: string[] = [];
  if (parsed.title.trim() === "") missing.push("a title");
  if (parsed.text.trim() === "") missing.push("the note text");
  if (missing.length > 0) {
    return { kind: "message", reason: "unclear", text: NOTE_ASSISTANT_MESSAGES.needs(missing) };
  }
  const content: NoteContent = { title: parsed.title.trim(), course: main !== null ? main.course.trim() : courseName, text: parsed.text.trim() };
  const problem = problemOf(content);
  if (problem !== null) return problem;
  const duplicate = notes.some(
    (stored) =>
      stored.title.trim().toLowerCase() === content.title.toLowerCase() &&
      courseKey(stored.course) === courseKey(content.course),
  );
  const mark = read.suggested.includes("title") ? titleMark(content.title, heard) : null;
  // The main topic's course stands, whatever the course was worked out from.
  const heardMarks = read.worked.filter((item) => main === null || item.key !== "course");
  const worked = [...heardMarks, ...(mark === null ? [] : [mark]), ...drafted.worked];
  // A value carries the worked mark or "Suggested", never both; a mark of one figure leaves the rest as it is.
  const figures = drafted.worked.filter((item) => item.key === "title");
  const suggested = suggestedKeys("note", { title: content.title, text: content.text }, heard.instruction).filter(
    (key) =>
      !worked.some((item) => item.key === key && item.value === undefined) &&
      !(key === "title" && onlyFiguresMarked(content.title, figures, heard.instruction)),
  );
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
    ...marksOf(worked),
  };
}

type EditRead = { set: Parsed["set"]; title: string | undefined; main: NoteSummary | null; worked: WorkedMark[] };

// What a change's own values are read as, or the one question or refusal they get instead. A move under another main
// topic takes that topic's course, so its course is not asked about.
function readEdit(
  parsed: Parsed,
  notes: readonly NoteSummary[],
  found: NoteSummary,
  before: NoteContent,
  heard: Heard,
  state: PickState | undefined,
): { kind: "message"; message: NoteMessage } | ({ kind: "read" } & EditRead) {
  const ask = (reply: NoteMessage) => ({ kind: "message" as const, message: reply });
  const read = factsRead({ set: EDIT_FACTS.set as FactRecord }, { set: parsed.set }, heard);
  if (isAsked(read, "mainTopic")) return ask(message("ask", unreadThen(read, "mainTopic", mainTopicQuestion(mainsBut(notes, found.id)))));
  const set = read.values.set as Parsed["set"];
  const named = (set.mainTopic ?? "").trim();
  const topic = named === "" ? null : findMainTopic(named, set.course ?? "", notes, found.id, state);
  const main = topic?.kind === "one" && topic.item.id !== found.parentId ? topic.item : null;
  const courseAsked = main === null && isAsked(read, "course");
  const newTitle = parsed.set.title?.trim() ?? "";
  const mark = read.absent.includes("title") ? titleMark(newTitle, heard) : null;
  if (mark === null && read.absent.includes("title")) {
    const unread = read.unread.filter((part) => main === null || part.key !== "course");
    return ask(message("ask", factQuestion("note", before.title, unread, courseAsked ? ["title", "course"] : ["title"])));
  }
  if (courseAsked) return ask(message("ask", unreadThen(read, "course", NOTE_ASSISTANT_MESSAGES.course(coursesInUse(notes)))));
  const texts = [{ key: "text", text: parsed.set.text ?? "" }, { key: "text", text: parsed.append }];
  const backing = `${before.title}\n${before.text}`;
  const drafted = checkDraftedText({ texts, from: heard.from, backing, ownerWords: heard.instruction });
  if (drafted.unbacked.length > 0) return ask(UNCLEAR);
  if (topic?.kind === "message") return ask(topic.message);
  const heardMarks = read.worked.filter((item) => main === null || item.key !== "course");
  const worked = [...heardMarks, ...(mark === null ? [] : [mark]), ...drafted.worked];
  return { kind: "read", set, title: mark !== null ? newTitle : set.title?.trim(), main, worked };
}

function buildEdit(
  parsed: Parsed,
  notes: readonly NoteSummary[],
  found: NoteSummary,
  before: NoteContent,
  note: string | null,
  heard: Heard,
  state: PickState | undefined,
): NoteReply {
  const entryId = found.id;
  const read = readEdit(parsed, notes, found, before, heard, state);
  if (read.kind === "message") return read.message;
  const { set, title, main } = read;
  const append = parsed.append.trim();
  const named = (set.mainTopic ?? "").trim();
  if (title === undefined && set.course === undefined && set.text === undefined && append === "" && named === "") {
    return message("nothing", NOTE_ASSISTANT_MESSAGES.nothing);
  }
  let body = set.text !== undefined ? set.text.trim() : before.text;
  if (append !== "") body = `${body.trimEnd()}\n\n${append}`;
  const after: NoteContent = {
    title: title ?? before.title,
    course: main !== null ? main.course.trim() : set.course !== undefined ? set.course.trim() : before.course,
    text: body,
  };
  if (main === null && sameNote(before, after)) return message("nothing", NOTE_ASSISTANT_MESSAGES.nothing);
  const problem = problemOf(after);
  if (problem !== null) return problem;
  const marks = marksOf(read.worked);
  if (main === null) return { kind: "note-edit", edit: { entryId, before, after, note }, ...marks };
  const present = notes.find((stored) => stored.id === found.parentId);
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
    ...marks,
  };
}

async function buildReply(
  parsed: Parsed,
  notes: readonly NoteSummary[],
  load: (id: string) => Promise<NoteRecord | null>,
  heard: Heard,
  state?: PickState,
): Promise<NoteReply> {
  const note = parsed.leftOut.length > 0 ? NOTE_ASSISTANT_MESSAGES.leftOut(parsed.leftOut) : null;

  if (parsed.kind === "note-add") return buildAdd(parsed, notes, heard, note, state);

  if (parsed.target.trim() === "" || parsed.target.length > 200) return UNCLEAR;
  // The target is the owner's own words or quoted ones.
  const heardTarget = factsRead(
    { target: "target", targetCourse: "target" },
    { target: parsed.target, targetCourse: parsed.targetCourse || null },
    heard,
  );
  if (heardTarget.absent.includes("target")) return message("ask", missingQuestion("note", null, ["name"]));
  const target = String(heardTarget.values.target).trim();
  const searched = targetCourseOf(parsed.targetCourse.trim(), target, heardTarget, notes);
  if (searched.kind === "message") return searched.message;
  const targetCourse = searched.course;
  const course = targetCourse === "" ? null : targetCourse;
  const notFound = message("not-found", NOTE_ASSISTANT_MESSAGES.notFound(target, course));
  const raw = findRaw({ ...parsed, target, targetCourse }, notes);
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

  // One pick state serves one question: it is handed on only when the target step was not a many result.
  return buildEdit(parsed, notes, found.item, before, note, heard, raw.kind === "many" ? undefined : state);
}
