import type { AskAnswer, AskSource } from "@/lib/admin/ask";

export type AskStore = { ask(question: string, course?: string): Promise<AskAnswer> };

const DEFAULT_URL = "/api/admin/study-notes/ask/";
const FAILED = "The request failed.";
const TIMEOUT_MS = 12000;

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

function readSource(value: unknown): AskSource {
  if (!isObject(value) || typeof value.id !== "string" || typeof value.title !== "string") throw failure();
  if (hasOnlyKeys(value, ["id", "title", "course"]) && typeof value.course === "string") {
    return { id: value.id, title: value.title, course: value.course };
  }
  if (hasOnlyKeys(value, ["id", "title", "status"]) && (value.status === "Published" || value.status === "Draft")) {
    return { id: value.id, title: value.title, status: value.status };
  }
  throw failure();
}

function readAnswer(body: unknown): AskAnswer {
  if (!isObject(body)) throw failure();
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
  throw failure();
}

export function createHttpAskStore(url: string = DEFAULT_URL): AskStore {
  return {
    async ask(question, course) {
      let response: Response;
      try {
        response = await fetch(url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(course === undefined ? { question } : { question, course }),
          cache: "no-store",
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
      } catch {
        throw failure();
      }
      if (response.status !== 200) throw failure();
      let body: unknown;
      try {
        body = await response.json();
      } catch {
        throw failure();
      }
      return readAnswer(body);
    },
  };
}
