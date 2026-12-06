// Client-safe types, messages and the question rule of the Ask area.

import { NOTE_LIMITS, courseKey } from "@/lib/admin/notes";

export const ASK_LIMIT = 1000;

export const ASK_MESSAGES = {
  notCovered: "Your notes do not cover this question.",
  unavailable: "Answers are not available right now. Your notes are saved.",
  tooLong: "Enter a question of 1000 characters or fewer",
  waiting: "Looking through your notes…",
  noteGone: "That note no longer exists.",
  allCourses: "All courses",
} as const;

export type AskNoteSource = { id: string; title: string; course: string };
export type AskPostSource = { id: string; title: string; status: "Published" | "Draft" };
export type AskSource = AskNoteSource | AskPostSource;

export function isPostSource(source: AskSource): source is AskPostSource {
  return "status" in source;
}

export type AskAnswer =
  | { kind: "answered"; answer: string; sources: AskSource[] }
  | { kind: "not-covered" }
  | { kind: "course-empty" };
export type QuestionCheck =
  | { ok: true; question: string }
  | { ok: false; reason: "blank" | "too-long" | "invalid" };

export function checkQuestion(input: unknown): QuestionCheck {
  if (typeof input !== "string" || input.includes("\u0000")) return { ok: false, reason: "invalid" };
  const trimmed = input.trim();
  if (trimmed === "") return { ok: false, reason: "blank" };
  if (Array.from(trimmed).length > ASK_LIMIT) return { ok: false, reason: "too-long" };
  return { ok: true, question: trimmed };
}

export type CourseCheck = { ok: true; course: string | null } | { ok: false };

export function checkCourse(input: unknown): CourseCheck {
  if (input === undefined || input === null) return { ok: true, course: null };
  if (typeof input !== "string" || input.includes("\u0000")) return { ok: false };
  const trimmed = input.trim();
  if (trimmed === "") return { ok: false };
  if (Array.from(trimmed).length > NOTE_LIMITS.course) return { ok: false };
  return { ok: true, course: trimmed };
}

export type CoursesCheck = { ok: true; courses: string[] } | { ok: false };

export function checkCourses(input: unknown): CoursesCheck {
  if (input === undefined || input === null) return { ok: true, courses: [] };
  if (!Array.isArray(input)) return { ok: false };
  const courses: string[] = [];
  const seen = new Set<string>();
  for (const item of input) {
    const checked = typeof item === "string" ? checkCourse(item) : { ok: false as const };
    if (!checked.ok || checked.course === null) return { ok: false };
    const key = courseKey(checked.course);
    if (seen.has(key)) continue;
    seen.add(key);
    courses.push(checked.course);
  }
  return { ok: true, courses };
}

export function courseEmptyMessage(courses: readonly string[]): string {
  if (courses.length >= 2) return courses.join(", ") + " have no notes now. Choose other courses.";
  return (courses[0] ?? "") + " has no notes now. Choose another course.";
}

export function askedAboutLine(courses: readonly string[]): string {
  return "Asked about: " + (courses.length === 0 ? ASK_MESSAGES.allCourses : courses.join(", "));
}
