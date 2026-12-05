// Client-safe types, messages and the question rule of the Ask area.

export const ASK_LIMIT = 1000;

export const ASK_MESSAGES = {
  notCovered: "Your notes do not cover this question.",
  unavailable: "Answers are not available right now. Your notes are saved.",
  tooLong: "Enter a question of 1000 characters or fewer",
  waiting: "Looking through your notes…",
  noteGone: "That note no longer exists.",
} as const;

export type AskSource = { id: string; title: string; course: string };
export type AskAnswer = { kind: "answered"; answer: string; sources: AskSource[] } | { kind: "not-covered" };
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
