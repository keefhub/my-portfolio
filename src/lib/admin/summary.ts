import type { StudySource } from "@/lib/admin/study";

// The limits, messages and result shape of a summary written from the owner's notes. Client-safe: no server code.

export const SUMMARY_MAX_CODE_POINTS = 6000;
export const SUMMARY_MAX_SOURCES = 5;

export const SUMMARY_MESSAGES = {
  waiting: "Writing a summary from your notes…",
  notCovered: "Your notes do not cover this.",
  notSetUp: "The summary could not be written. Summaries are not set up yet.",
  failed: "The summary could not be written. Try again in a moment.",
} as const;

export type SummaryResult = { kind: "summary"; text: string; sources: StudySource[] } | { kind: "not-covered" };
