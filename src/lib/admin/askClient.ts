import type { AskAnswer, AskSource } from "@/lib/admin/ask";
import { hasOnlyKeys, isObject, requestFailure } from "@/lib/admin/wire";

export type AskStore = { ask(question: string, courses?: readonly string[]): Promise<AskAnswer> };

const DEFAULT_URL = "/api/admin/study-notes/ask/";
const TIMEOUT_MS = 12000;

function readSource(value: unknown): AskSource {
  if (!isObject(value) || typeof value.id !== "string" || typeof value.title !== "string") throw requestFailure();
  if (hasOnlyKeys(value, ["id", "title", "course"]) && typeof value.course === "string") {
    return { id: value.id, title: value.title, course: value.course };
  }
  if (hasOnlyKeys(value, ["id", "title", "status"]) && (value.status === "Published" || value.status === "Draft")) {
    return { id: value.id, title: value.title, status: value.status };
  }
  throw requestFailure();
}

function readAnswer(body: unknown): AskAnswer {
  if (!isObject(body)) throw requestFailure();
  if (body.status === "not-covered" && hasOnlyKeys(body, ["status"])) return { kind: "not-covered" };
  if (body.status === "course-empty" && hasOnlyKeys(body, ["status"])) return { kind: "course-empty" };
  if (
    body.status === "answered" &&
    hasOnlyKeys(body, ["status", "answer", "sources"]) &&
    typeof body.answer === "string" &&
    Array.isArray(body.sources)
  ) {
    return { kind: "answered", answer: body.answer, sources: (body.sources as unknown[]).map(readSource) };
  }
  throw requestFailure();
}

export function createHttpAskStore(url: string = DEFAULT_URL): AskStore {
  return {
    async ask(question, courses) {
      let response: Response;
      try {
        response = await fetch(url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(courses === undefined || courses.length === 0 ? { question } : { question, courses }),
          cache: "no-store",
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
      } catch {
        throw requestFailure();
      }
      if (response.status !== 200) throw requestFailure();
      let body: unknown;
      try {
        body = await response.json();
      } catch {
        throw requestFailure();
      }
      return readAnswer(body);
    },
  };
}
