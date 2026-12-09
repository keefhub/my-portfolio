// Client-safe types, messages and the question rule of the Ask area.

import { NOTE_LIMITS, courseKey } from "@/lib/admin/notes";

export const ASK_LIMIT = 1000;
export const ASK_TURN_CAP = 10;
export const ASK_ANSWER_LIMIT = 10000;

export const ASK_MESSAGES = {
  notCovered: "Your notes do not cover this question.",
  unavailable: "Answers are not available right now. Your notes are saved.",
  tooLong: "Enter a question of 1000 characters or fewer",
  waiting: "Looking through your notes…",
  noteGone: "That note no longer exists.",
  allCourses: "All courses",
  unfinished: "The answer could not be finished. Your notes are saved.",
} as const;

export type AskNoteSource = { id: string; title: string; course: string };
export type AskPostSource = { id: string; title: string; status: "Published" | "Draft" };
export type AskTaskSource = { id: string; title: string; kind: "task" };
export type AskSource = AskNoteSource | AskPostSource | AskTaskSource;

export const TASK_SOURCE_LABEL = "Task";

export function isTaskSource(source: AskSource): source is AskTaskSource {
  return "kind" in source;
}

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

// One finished turn of a chat: what was asked and what was said (a not-covered turn carries ASK_MESSAGES.notCovered).
export type AskTurn = { question: string; answer: string };
export type TurnsCheck = { ok: true; turns: AskTurn[] } | { ok: false };

export function checkAnswerText(input: unknown): string | null {
  if (typeof input !== "string" || input.includes("\u0000")) return null;
  const trimmed = input.trim();
  if (trimmed === "" || Array.from(trimmed).length > ASK_ANSWER_LIMIT) return null;
  return trimmed;
}

export function checkTurns(input: unknown): TurnsCheck {
  if (input === undefined || input === null) return { ok: true, turns: [] };
  if (!Array.isArray(input) || input.length > ASK_TURN_CAP) return { ok: false };
  const turns: AskTurn[] = [];
  for (const item of input) {
    if (typeof item !== "object" || item === null || Array.isArray(item)) return { ok: false };
    const keys = Object.keys(item).sort();
    if (keys.length !== 2 || keys[0] !== "answer" || keys[1] !== "question") return { ok: false };
    const record = item as Record<string, unknown>;
    const question = checkQuestion(record.question);
    if (!question.ok) return { ok: false };
    const answer = checkAnswerText(record.answer);
    if (answer === null) return { ok: false };
    turns.push({ question: question.question, answer });
  }
  return { ok: true, turns };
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
