import { SUMMARY_MAX_SOURCES, type SummaryResult } from "@/lib/admin/summary";
import type { StudySource } from "@/lib/admin/study";

export type SummaryStore = { summarise(request: { course?: string; topic?: string }): Promise<SummaryResult> };

export class SummaryNotSetUpError extends Error {}

const DEFAULT_URL = "/api/admin/study-notes/summary/";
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

function readSource(value: unknown): StudySource {
  if (
    !isObject(value) ||
    !hasOnlyKeys(value, ["id", "title", "course"]) ||
    typeof value.id !== "string" ||
    typeof value.title !== "string" ||
    typeof value.course !== "string"
  ) {
    throw failure();
  }
  return { id: value.id, title: value.title, course: value.course };
}

function readResult(body: unknown): SummaryResult {
  if (!isObject(body)) throw failure();
  if (body.status === "not-covered" && hasOnlyKeys(body, ["status"])) return { kind: "not-covered" };
  if (
    body.status === "summarised" &&
    hasOnlyKeys(body, ["status", "summary", "sources"]) &&
    typeof body.summary === "string" &&
    body.summary.length > 0 &&
    Array.isArray(body.sources) &&
    body.sources.length >= 1 &&
    body.sources.length <= SUMMARY_MAX_SOURCES
  ) {
    return { kind: "summary", text: body.summary, sources: (body.sources as unknown[]).map(readSource) };
  }
  throw failure();
}

export function createHttpSummaryStore(url: string = DEFAULT_URL): SummaryStore {
  return {
    async summarise(request) {
      const payload: { course?: string; topic?: string } = {};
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
        if (isObject(body) && hasOnlyKeys(body, ["error"]) && body.error === "not-set-up") throw new SummaryNotSetUpError(FAILED);
        throw failure();
      }
      return readResult(body);
    },
  };
}
