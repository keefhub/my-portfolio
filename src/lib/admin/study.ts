// Client-safe kinds, messages and the topic rule of the Study area.

export const STUDY_TOPIC_LIMIT = 200;
export const STUDY_MAX_ITEMS = 10;

export type StudyKind = "quiz" | "flashcards";

export type StudyRequest = { kind: StudyKind; course?: string; topic?: string };

export const STUDY_KINDS: readonly StudyKind[] = ["quiz", "flashcards"];

export const STUDY_KIND_LABELS: Record<StudyKind, string> = {
  quiz: "Quiz questions",
  flashcards: "Flashcards",
};

export function isStudyKind(value: unknown): value is StudyKind {
  return value === "quiz" || value === "flashcards";
}

export const STUDY_MESSAGES = {
  needInput: "Choose a course or type a topic.",
  topicTooLong: "Keep the topic to 200 characters or fewer.",
  notCovered: "Your notes do not cover this.",
  notSetUp: "Study material is not set up yet.",
  failed: "Study material could not be generated. Try again in a moment.",
  waiting: "Generating from your notes…",
} as const;

export type TopicCheck = { ok: true; topic: string | null } | { ok: false; reason: "invalid" | "too-long" };

export function checkTopic(input: unknown): TopicCheck {
  if (input === undefined || input === null) return { ok: true, topic: null };
  if (typeof input !== "string" || input.includes("\u0000")) return { ok: false, reason: "invalid" };
  const trimmed = input.trim();
  if (trimmed === "") return { ok: true, topic: null };
  if (Array.from(trimmed).length > STUDY_TOPIC_LIMIT) return { ok: false, reason: "too-long" };
  return { ok: true, topic: trimmed };
}

export type StudySource = { id: string; title: string; course: string };
export type StudyItem = { prompt: string; answer: string; source: StudySource };
export type StudyResult = { kind: "generated"; mode: StudyKind; items: StudyItem[] } | { kind: "not-covered" };
