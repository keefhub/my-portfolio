import "server-only";

// What the three question-style stores (ask, study material, summary) share: the limits on what is read, the choice of
// the pieces that go to the answer service, and the strict first reading of a reply that should be JSON.

export const TOTAL_MS = 10000;
export const MIN_ANSWER_MS = 1000;
export const THRESHOLD = 0.45;
export const MATCH_LIMIT = 40;
export const MAX_PIECES = 12;
export const MAX_NOTES = 5;
export const MAX_CHARACTERS = 16000;

export type Passage = {
  key: string;
  id: string;
  title: string;
  course: string;
  headingPath: string;
  content: string;
};

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// Keeps candidates in order: at most MAX_PIECES pieces, from at most MAX_NOTES different keys, within MAX_CHARACTERS
// (the first piece is always kept).
export function takeWithinBudget<T extends { key: string; headingPath: string; content: string }>(candidates: T[]): T[] {
  const taken: T[] = [];
  const kept = new Set<string>();
  let total = 0;
  for (const candidate of candidates) {
    if (taken.length >= MAX_PIECES) break;
    if (!kept.has(candidate.key) && kept.size >= MAX_NOTES) continue;
    const size = candidate.headingPath.length + candidate.content.length;
    if (taken.length > 0 && total + size > MAX_CHARACTERS) continue;
    taken.push(candidate);
    kept.add(candidate.key);
    total += size;
  }
  return taken;
}

const FENCE = /^```[A-Za-z0-9_-]*\r?\n([\s\S]*)\r?\n```$/;

export type ModelJson = { kind: "json"; value: unknown } | { kind: "not-covered" } | { kind: "unavailable" };

// Reads a reply text strictly: `unavailable` for an empty reply or text that is not JSON (one code fence around it is
// allowed), `not-covered` for the service's own "nothing to write" reply, otherwise the parsed value.
export function parseModelJson(replyText: string, sentinel: string): ModelJson {
  let text = replyText.trim();
  if (text === "") return { kind: "unavailable" };
  if (text === sentinel || text === sentinel + ".") return { kind: "not-covered" };
  const fenced = FENCE.exec(text);
  if (fenced !== null) text = fenced[1];
  try {
    return { kind: "json", value: JSON.parse(text) as unknown };
  } catch {
    return { kind: "unavailable" };
  }
}
