import "server-only";
import { checkCourse, checkQuestion, type AskAnswer, type AskSource } from "@/lib/admin/ask";
import { courseKey } from "@/lib/admin/notes";
import { NOT_COVERED_SENTINEL, answerFromParts, type AnswerPart } from "@/lib/server/answer";
import { readNoteMatches, readNoteSummaries } from "@/lib/server/database";
import { EMBEDDING_DIMENSIONS, EMBEDDING_MODEL, embedQuestion } from "@/lib/server/embedding";

// One question, answered from the owner's searchable notes. Nothing is stored. The question goes to the search
// service, then the matching pieces go to the answer service with the question; a failure anywhere is "unavailable",
// never "not covered" (that is only a successful read that found nothing, or the answer service's own reply).

export type AskOutcome = AskAnswer | { kind: "unavailable" };
export type AskService = { ask(body: unknown): Promise<AskOutcome | "invalid"> };

const TOTAL_MS = 10000;
const ANSWER_MS = 6500;
const MIN_ANSWER_MS = 1000;
const THRESHOLD = 0.45;
const MATCH_LIMIT = 40;
const MAX_PIECES = 12;
const MAX_NOTES = 5;
const MAX_CHARACTERS = 16000;

const UNAVAILABLE: AskOutcome = { kind: "unavailable" };

type Taken = { id: string; title: string; course: string; headingPath: string; content: string };

function takePieces(matches: Taken[]): Taken[] {
  const taken: Taken[] = [];
  const notes = new Set<string>();
  let total = 0;
  for (const match of matches) {
    if (taken.length >= MAX_PIECES) break;
    if (!notes.has(match.id) && notes.size >= MAX_NOTES) continue;
    const size = match.headingPath.length + match.content.length;
    if (taken.length > 0 && total + size > MAX_CHARACTERS) continue;
    taken.push(match);
    notes.add(match.id);
    total += size;
  }
  return taken;
}

function sourcesOf(taken: Taken[]): AskSource[] {
  const seen = new Set<string>();
  const sources: AskSource[] = [];
  for (const piece of taken) {
    if (seen.has(piece.id)) continue;
    seen.add(piece.id);
    sources.push({ id: piece.id, title: piece.title, course: piece.course });
  }
  return sources;
}

export function createAskService(): AskService {
  return {
    async ask(body) {
      const deadline = Date.now() + TOTAL_MS;
      if (typeof body !== "object" || body === null || Array.isArray(body)) return "invalid";
      const checked = checkQuestion((body as Record<string, unknown>).question);
      if (!checked.ok) return "invalid";
      const question = checked.question;
      const checkedCourse = checkCourse((body as Record<string, unknown>).course);
      if (!checkedCourse.ok) return "invalid";
      const course = checkedCourse.course;
      try {
        let noteIds: string[] | null = null;
        if (course !== null) {
          const wanted = courseKey(course);
          const summaries = await readNoteSummaries();
          noteIds = summaries.filter((note) => courseKey(note.course) === wanted).map((note) => note.id);
          if (noteIds.length === 0) return { kind: "course-empty" };
        }
        const embedded = await embedQuestion(question);
        if (!embedded.ok || embedded.vectors.length !== 1) return UNAVAILABLE;
        const matches = await readNoteMatches({
          vector: embedded.vectors[0],
          question,
          model: EMBEDDING_MODEL,
          dimensions: EMBEDDING_DIMENSIONS,
          threshold: THRESHOLD,
          limit: MATCH_LIMIT,
          noteIds,
        });
        if (matches.length === 0) return { kind: "not-covered" };
        const taken = takePieces(matches);
        const left = deadline - Date.now();
        if (left < MIN_ANSWER_MS) return UNAVAILABLE;
        const parts: AnswerPart[] = taken.map((piece) => ({ headingPath: piece.headingPath, content: piece.content }));
        const answered = await answerFromParts(question, parts, Math.min(ANSWER_MS, left));
        if (!answered.ok) return UNAVAILABLE;
        const text = answered.text.trim();
        if (text === "") return UNAVAILABLE;
        const bare = text.endsWith(".") ? text.slice(0, -1) : text;
        if (bare === NOT_COVERED_SENTINEL) return { kind: "not-covered" };
        return { kind: "answered", answer: text, sources: sourcesOf(taken) };
      } catch {
        return UNAVAILABLE;
      }
    },
  };
}
