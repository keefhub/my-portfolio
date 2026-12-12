// Client-safe checks shared by the browser stores of the owner-only routes: the study notes, the task board and the reminders.

import type { StudySource } from "@/lib/admin/study";

const REQUEST_FAILED = "The request failed.";

export function requestFailure(): Error {
  return new Error(REQUEST_FAILED);
}

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isStringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

export function hasOnlyKeys(value: Record<string, unknown>, keys: string[]): boolean {
  const own = Object.keys(value);
  return own.length === keys.length && keys.every((key) => own.includes(key));
}

export function readNoteSource(value: unknown): StudySource {
  if (
    !isObject(value) ||
    !hasOnlyKeys(value, ["id", "title", "course"]) ||
    typeof value.id !== "string" ||
    typeof value.title !== "string" ||
    typeof value.course !== "string"
  ) {
    throw requestFailure();
  }
  return { id: value.id, title: value.title, course: value.course };
}

export function isNotSetUpReply(body: unknown): boolean {
  return isObject(body) && hasOnlyKeys(body, ["error"]) && body.error === "not-set-up";
}
