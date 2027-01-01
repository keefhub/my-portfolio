import type { FieldErrors, ListCheck } from "@/lib/admin/list";

export type NoteContent = { title: string; course: string; text: string };
export type Note = NoteContent & { id: string; parentId: string | null };
export type NoteSummary = { id: string; title: string; course: string; parentId: string | null };
export type CourseGroup = { key: string; label: string; notes: NoteSummary[] };

export const NOTE_LIMITS = { title: 200, course: 100, text: 100000 } as const;

export const NOTE_MESSAGES = {
  titleRequired: "Enter a title",
  titleTooLong: "Enter a title of 200 characters or fewer",
  courseRequired: "Enter a course",
  courseTooLong: "Enter a course of 100 characters or fewer",
  textRequired: "Enter the note text",
  textTooLong: "Enter note text of 100,000 characters or fewer",
  badCharacter: "Remove the character that cannot be saved",
  empty: "No notes yet.",
  loadFailed: "The notes could not be loaded.",
  retry: "Try again",
  openFailed: "The note could not be loaded.",
  saved: "Note saved",
  deleted: "Note deleted",
  saveFailed: "The note could not be saved. Try again, and check that you are signed in as the owner.",
  deleteFailed: "The note could not be deleted. Try again, and check that you are signed in as the owner.",
} as const;

export function emptyNote(): NoteContent {
  return { title: "", course: "", text: "" };
}

function stringOrEmpty(value: unknown): string | null {
  if (value === undefined) return "";
  return typeof value === "string" ? value : null;
}

export function noteShape(input: unknown): NoteContent | null {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return null;
  const object = input as Record<string, unknown>;
  const title = stringOrEmpty(object.title);
  const course = stringOrEmpty(object.course);
  const text = stringOrEmpty(object.text);
  if (title === null || course === null || text === null) return null;
  return { title, course, text };
}

function fieldError(
  value: string,
  empty: boolean,
  limit: number,
  messages: { required: string; tooLong: string },
): string | undefined {
  if (empty) return messages.required;
  if (Array.from(value).length > limit) return messages.tooLong;
  if (value.includes("\u0000")) return NOTE_MESSAGES.badCharacter;
  return undefined;
}

export function checkNote(input: NoteContent): ListCheck<NoteContent> {
  const title = input.title.trim();
  const course = input.course.trim();
  const text = input.text;
  const errors: FieldErrors = {};
  const titleError = fieldError(title, title === "", NOTE_LIMITS.title, {
    required: NOTE_MESSAGES.titleRequired,
    tooLong: NOTE_MESSAGES.titleTooLong,
  });
  const courseError = fieldError(course, course === "", NOTE_LIMITS.course, {
    required: NOTE_MESSAGES.courseRequired,
    tooLong: NOTE_MESSAGES.courseTooLong,
  });
  const textError = fieldError(text, text.trim() === "", NOTE_LIMITS.text, {
    required: NOTE_MESSAGES.textRequired,
    tooLong: NOTE_MESSAGES.textTooLong,
  });
  if (titleError !== undefined) errors.title = titleError;
  if (courseError !== undefined) errors.course = courseError;
  if (textError !== undefined) errors.text = textError;
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, content: { title, course, text } };
}

export function courseKey(course: string): string {
  return course.trim().toLowerCase();
}

export function groupNotes(notes: readonly NoteSummary[]): CourseGroup[] {
  const groups = new Map<string, CourseGroup>();
  for (const note of notes) {
    const key = courseKey(note.course);
    const existing = groups.get(key);
    if (existing === undefined) {
      groups.set(key, { key, label: note.course.trim(), notes: [note] });
    } else {
      existing.notes.push(note);
    }
  }
  return [...groups.values()].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}
