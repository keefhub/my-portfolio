import { STUDY_MAX_ITEMS, isStudyKind, type StudyItem, type StudyKind, type StudyResult } from "@/lib/admin/study";

export type StudyStore = { generate(request: { kind: StudyKind; course?: string; topic?: string }): Promise<StudyResult> };

export class StudyNotSetUpError extends Error {}

const DEFAULT_URL = "/api/admin/study-notes/study/";
const FAILED = "The request failed.";

function failure(): Error {
  return new Error(FAILED);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(value: Record<string, unknown>, keys: string[]): boolean {
  const own = Object.keys(value);
  return own.length === keys.length && keys.every((key) => own.includes(key));
}

function readItem(value: unknown): StudyItem {
  if (!isObject(value) || !hasOnlyKeys(value, ["prompt", "answer", "source"])) throw failure();
  const source = value.source;
  if (
    typeof value.prompt !== "string" ||
    typeof value.answer !== "string" ||
    !isObject(source) ||
    !hasOnlyKeys(source, ["id", "title", "course"]) ||
    typeof source.id !== "string" ||
    typeof source.title !== "string" ||
    typeof source.course !== "string"
  ) {
    throw failure();
  }
  return {
    prompt: value.prompt,
    answer: value.answer,
    source: { id: source.id, title: source.title, course: source.course },
  };
}

function readResult(body: unknown): StudyResult {
  if (!isObject(body)) throw failure();
  if (body.status === "not-covered" && hasOnlyKeys(body, ["status"])) return { kind: "not-covered" };
  if (
    body.status === "generated" &&
    hasOnlyKeys(body, ["status", "kind", "items"]) &&
    isStudyKind(body.kind) &&
    Array.isArray(body.items) &&
    body.items.length >= 1 &&
    body.items.length <= STUDY_MAX_ITEMS
  ) {
    return { kind: "generated", mode: body.kind, items: (body.items as unknown[]).map(readItem) };
  }
  throw failure();
}

export function createHttpStudyStore(url: string = DEFAULT_URL): StudyStore {
  return {
    async generate(request) {
      const payload: { kind: StudyKind; course?: string; topic?: string } = { kind: request.kind };
      if (request.course !== undefined) payload.course = request.course;
      if (request.topic !== undefined) payload.topic = request.topic;
      let response: Response;
      try {
        response = await fetch(url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(payload),
          cache: "no-store",
          signal: AbortSignal.timeout(12000),
        });
      } catch {
        throw failure();
      }
      let body: unknown;
      if (response.status === 200 || response.status === 503) {
        try {
          body = await response.json();
        } catch {
          throw failure();
        }
      } else {
        throw failure();
      }
      if (response.status === 503) {
        if (isObject(body) && hasOnlyKeys(body, ["error"]) && body.error === "not-set-up") throw new StudyNotSetUpError(FAILED);
        throw failure();
      }
      return readResult(body);
    },
  };
}
