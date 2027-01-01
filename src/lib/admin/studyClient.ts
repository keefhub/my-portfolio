import { STUDY_MAX_ITEMS, isStudyKind, type StudyItem, type StudyRequest, type StudyResult } from "@/lib/admin/study";
import { hasOnlyKeys, isNotSetUpReply, isObject, readNoteSource, requestFailure } from "@/lib/admin/wire";

export type StudyStore = { generate(request: StudyRequest): Promise<StudyResult> };

export class StudyNotSetUpError extends Error {}

const DEFAULT_URL = "/api/admin/study-notes/study/";

function readItem(value: unknown): StudyItem {
  if (!isObject(value) || !hasOnlyKeys(value, ["prompt", "answer", "source"])) throw requestFailure();
  if (typeof value.prompt !== "string" || typeof value.answer !== "string") throw requestFailure();
  return { prompt: value.prompt, answer: value.answer, source: readNoteSource(value.source) };
}

function readResult(body: unknown): StudyResult {
  if (!isObject(body)) throw requestFailure();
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
  throw requestFailure();
}

export function createHttpStudyStore(url: string = DEFAULT_URL): StudyStore {
  return {
    async generate(request) {
      const payload: StudyRequest = { kind: request.kind };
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
        throw requestFailure();
      }
      let body: unknown;
      if (response.status === 200 || response.status === 503) {
        try {
          body = await response.json();
        } catch {
          throw requestFailure();
        }
      } else {
        throw requestFailure();
      }
      if (response.status === 503) {
        if (isNotSetUpReply(body)) throw new StudyNotSetUpError(requestFailure().message);
        throw requestFailure();
      }
      return readResult(body);
    },
  };
}
