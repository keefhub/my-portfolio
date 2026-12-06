import { SUMMARY_MAX_SOURCES, type SummaryResult } from "@/lib/admin/summary";
import { hasOnlyKeys, isNotSetUpReply, isObject, readNoteSource, requestFailure } from "@/lib/admin/wire";

export type SummaryStore = { summarise(request: { course?: string; topic?: string }): Promise<SummaryResult> };

export class SummaryNotSetUpError extends Error {}

const DEFAULT_URL = "/api/admin/study-notes/summary/";

function readResult(body: unknown): SummaryResult {
  if (!isObject(body)) throw requestFailure();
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
    return { kind: "summary", text: body.summary, sources: (body.sources as unknown[]).map(readNoteSource) };
  }
  throw requestFailure();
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
        if (isNotSetUpReply(body)) throw new SummaryNotSetUpError(requestFailure().message);
        throw requestFailure();
      }
      return readResult(body);
    },
  };
}
