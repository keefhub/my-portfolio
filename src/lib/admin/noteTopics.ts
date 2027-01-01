import { deleteQuestion } from "./list";
import { courseKey, groupNotes, type NoteSummary } from "./notes";

export const SUB_TOPIC_LIMIT = 50;

export type TopicProblem = "parent-not-found" | "sub-topic-limit" | "has-sub-topics" | "sub-topics-changed";

export const TOPIC_MESSAGES: { [P in TopicProblem]: (title: string) => string } = {
  "parent-not-found": () => "That main topic no longer exists. Choose another.",
  "sub-topic-limit": () => `A main topic can hold at most ${SUB_TOPIC_LIMIT} sub topics.`,
  "has-sub-topics": () =>
    "This topic holds sub topics, so it cannot be a sub topic itself. Move or delete them first.",
  "sub-topics-changed": (title) => `"${title}" changed, so nothing was deleted.`,
};

export function subTopicCountText(n: number): string {
  return n === 1 ? "1 sub topic" : `${n} sub topics`;
}

export function deleteTopicQuestion(title: string, n: number): string {
  if (n <= 0) return deleteQuestion(title);
  return `Delete "${title}"? ${subTopicCountText(n)} will be deleted with it. This cannot be undone.`;
}

export function isTopicProblem(value: unknown): value is TopicProblem {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(TOPIC_MESSAGES, value);
}

export type TopicRow = { id: string; parentId: string | null };

export function placementProblem(input: {
  noteId: string | null;
  parentId: string | null;
  rows: readonly TopicRow[];
}): TopicProblem | null {
  const { noteId, parentId, rows } = input;
  if (parentId === null) return null;
  const parent = rows.find((row) => row.id === parentId);
  if (parent === undefined || parent.id === noteId || parent.parentId !== null) return "parent-not-found";
  if (noteId !== null && rows.some((row) => row.parentId === noteId)) return "has-sub-topics";
  const held = rows.filter((row) => row.parentId === parentId && row.id !== noteId).length;
  return held >= SUB_TOPIC_LIMIT ? "sub-topic-limit" : null;
}

/** The course a form shows after the parent choice changes, and the typed course to remember (course null: leave as is). */
export function parentChange(input: {
  next: string | null;
  currentParentId: string | null;
  formCourse: string;
  typedCourse: string;
  notes: readonly NoteSummary[];
}): { course: string | null; typedCourse: string } {
  const { next, currentParentId, formCourse, typedCourse, notes } = input;
  if (next === null) return { course: typedCourse, typedCourse };
  const remembered = currentParentId === null ? formCourse : typedCourse;
  const main = notes.find((item) => item.id === next);
  return { course: main === undefined ? null : main.course, typedCourse: remembered };
}

/** The course a saved note shows: its main topic's for a sub topic, else the typed one. */
export function savedCourse(parentId: string | null, typedCourse: string, notes: readonly NoteSummary[]): string {
  if (parentId === null) return typedCourse;
  return notes.find((item) => item.id === parentId)?.course ?? typedCourse;
}

/** Whether a main topic's course changed with a save (its sub topics follow, so the list is read again). */
export function mainCourseChanged(input: {
  noteId: string | null;
  parentId: string | null;
  course: string;
  openedCourse: string;
}): boolean {
  return input.noteId !== null && input.parentId === null && input.course !== input.openedCourse;
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function mainTopicsOf<T extends { parentId: string | null }>(notes: readonly T[]): T[] {
  return notes.filter((note) => note.parentId === null);
}

export function subTopicsOf(notes: readonly NoteSummary[], id: string): NoteSummary[] {
  return notes
    .filter((note) => note.parentId === id)
    .sort(
      (a, b) =>
        compareText(a.title.toLowerCase(), b.title.toLowerCase()) || compareText(a.id, b.id),
    );
}

export function topicChoices(notes: readonly NoteSummary[], noteId: string | null): NoteSummary[] {
  return mainTopicsOf(notes)
    .filter((note) => note.id !== noteId)
    .sort(
      (a, b) =>
        compareText(courseKey(a.course), courseKey(b.course)) ||
        compareText(a.title.toLowerCase(), b.title.toLowerCase()),
    );
}

export type TopicBranch = { note: NoteSummary; subs: NoteSummary[] };
export type TopicGroup = { key: string; label: string; mains: TopicBranch[] };

export function topicTree(notes: readonly NoteSummary[]): TopicGroup[] {
  const ids = new Set(notes.map((note) => note.id));
  const drawnAsMain = notes.filter((note) => note.parentId === null || !ids.has(note.parentId));
  return groupNotes(drawnAsMain).map((group) => ({
    key: group.key,
    label: group.label,
    mains: group.notes.map((note) => ({ note, subs: subTopicsOf(notes, note.id) })),
  }));
}
