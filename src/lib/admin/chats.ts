// Client-safe types, messages and checks of the saved Ask chats.

import {
  ASK_MESSAGES,
  checkAnswerText,
  checkCourses,
  checkQuestion,
  type AskSource,
  type AskTurn,
} from "@/lib/admin/ask";
import { LIST_ID_PATTERN } from "@/lib/admin/list";
import { hasOnlyKeys, isObject } from "@/lib/admin/wire";

export type SavedTurn =
  | { question: string; courses: string[]; status: "answered"; answer: string; sources: AskSource[] }
  | { question: string; courses: string[]; status: "not-covered" };
export type ShownSource = AskSource & { available: boolean };
export type ShownTurn =
  | { question: string; courses: string[]; status: "answered"; answer: string; sources: ShownSource[] }
  | { question: string; courses: string[]; status: "not-covered" };
export type ChatSummary = { id: string; title: string };
export type SavedChat = { id: string; title: string; turns: ShownTurn[] };

export const CHAT_TITLE_LIMIT = 60;
export const CHAT_SOURCE_LIMIT = 50;

export const CHAT_MESSAGES = {
  listButton: "Past chats",
  empty: "No past chats yet.",
  loadFailed: "The chats could not be loaded.",
  saveFailed: "The chat could not be saved.",
  deleteFailed: "The chat could not be deleted.",
  notFound: "This chat no longer exists.",
  sourceGone: "No longer available",
} as const;

export class ChatNotFoundError extends Error {
  constructor() {
    super(CHAT_MESSAGES.notFound);
    this.name = "ChatNotFoundError";
  }
}

const SOURCE_ID_LIMIT = 200;
const SOURCE_TITLE_LIMIT = 1000;
const SOURCE_COURSE_LIMIT = 100;

function codePoints(value: string): number {
  return Array.from(value).length;
}

export function checkChatId(input: unknown): string | null {
  return typeof input === "string" && LIST_ID_PATTERN.test(input) ? input : null;
}

export function chatTitleOf(question: string): string {
  const trimmed = question.trim();
  const points = Array.from(trimmed);
  if (points.length <= CHAT_TITLE_LIMIT) return trimmed;
  return points.slice(0, CHAT_TITLE_LIMIT - 1).join("").trimEnd() + "…";
}

// A non-blank string of at most `limit` code points with no NUL.
function boundedText(input: unknown, limit: number): string | null {
  if (typeof input !== "string" || input.includes("\u0000")) return null;
  if (input.trim() === "" || codePoints(input) > limit) return null;
  return input;
}

function checkSource(input: unknown): AskSource | null {
  if (!isObject(input)) return null;
  const id = boundedText(input.id, SOURCE_ID_LIMIT);
  const title = boundedText(input.title, SOURCE_TITLE_LIMIT);
  if (id === null || title === null) return null;
  if (hasOnlyKeys(input, ["id", "title", "course"])) {
    const course = boundedText(input.course, SOURCE_COURSE_LIMIT);
    return course === null ? null : { id, title, course };
  }
  if (hasOnlyKeys(input, ["id", "title", "status"])) {
    const status = input.status;
    return status === "Published" || status === "Draft" ? { id, title, status } : null;
  }
  if (hasOnlyKeys(input, ["id", "title", "kind"])) {
    return input.kind === "task" ? { id, title, kind: "task" } : null;
  }
  return null;
}

// A source of a shown turn: a saved source plus whether the note or post it names still exists.
export function checkShownSource(input: unknown): ShownSource | null {
  if (!isObject(input) || typeof input.available !== "boolean") return null;
  const { available, ...rest } = input;
  const source = checkSource(rest);
  return source === null ? null : { ...source, available };
}

export function checkSavedTurn(input: unknown): SavedTurn | null {
  return checkTurnWith(input, checkSource);
}

export function checkShownTurn(input: unknown): ShownTurn | null {
  return checkTurnWith(input, checkShownSource);
}

function checkTurnWith<S>(input: unknown, checkOne: (source: unknown) => S | null):
  | { question: string; courses: string[]; status: "answered"; answer: string; sources: S[] }
  | { question: string; courses: string[]; status: "not-covered" }
  | null {
  if (!isObject(input)) return null;
  const status = input.status;
  if (status === "answered") {
    if (!hasOnlyKeys(input, ["question", "courses", "status", "answer", "sources"])) return null;
  } else if (status === "not-covered") {
    if (!hasOnlyKeys(input, ["question", "courses", "status"])) return null;
  } else {
    return null;
  }
  const question = checkQuestion(input.question);
  if (!question.ok) return null;
  if (!Array.isArray(input.courses)) return null;
  const courses = checkCourses(input.courses);
  if (!courses.ok) return null;
  if (status === "not-covered") {
    return { question: question.question, courses: courses.courses, status: "not-covered" };
  }
  const answer = checkAnswerText(input.answer);
  if (answer === null) return null;
  if (!Array.isArray(input.sources) || input.sources.length > CHAT_SOURCE_LIMIT) return null;
  const sources: S[] = [];
  for (const item of input.sources) {
    const source = checkOne(item);
    if (source === null) return null;
    sources.push(source);
  }
  return { question: question.question, courses: courses.courses, status: "answered", answer, sources };
}

export function turnOfSaved(turn: SavedTurn): AskTurn {
  return turn.status === "answered"
    ? { question: turn.question, answer: turn.answer }
    : { question: turn.question, answer: ASK_MESSAGES.notCovered };
}
