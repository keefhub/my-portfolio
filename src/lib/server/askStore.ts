import "server-only";
import { checkCourse, checkQuestion, type AskAnswer, type AskSource } from "@/lib/admin/ask";
import { courseKey } from "@/lib/admin/notes";
import { NOT_COVERED_SENTINEL, answerFromParts, type AnswerPart } from "@/lib/server/answer";
import { readNoteMatches, readNoteSummaries } from "@/lib/server/database";
import { EMBEDDING_DIMENSIONS, EMBEDDING_MODEL, embedQuestion } from "@/lib/server/embedding";
import { readyPostSearch } from "@/lib/server/postSearchStore";
import { recordUse } from "@/lib/server/usageStore";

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

type Taken = {
  key: string;
  id: string;
  title: string;
  course: string;
  headingPath: string;
  content: string;
  status?: "Published" | "Draft";
};

function takePieces(matches: Taken[]): Taken[] {
  const taken: Taken[] = [];
  const kept = new Set<string>();
  let total = 0;
  for (const match of matches) {
    if (taken.length >= MAX_PIECES) break;
    if (!kept.has(match.key) && kept.size >= MAX_NOTES) continue;
    const size = match.headingPath.length + match.content.length;
    if (taken.length > 0 && total + size > MAX_CHARACTERS) continue;
    taken.push(match);
    kept.add(match.key);
    total += size;
  }
  return taken;
}

function sourcesOf(taken: Taken[]): AskSource[] {
  const seen = new Set<string>();
  const sources: AskSource[] = [];
  for (const piece of taken) {
    if (seen.has(piece.key)) continue;
    seen.add(piece.key);
    if (piece.status !== undefined) sources.push({ id: piece.id, title: piece.title, status: piece.status });
    else sources.push({ id: piece.id, title: piece.title, course: piece.course });
  }
  return sources;
}

async function answerQuestion(body: unknown): Promise<AskOutcome | "invalid"> {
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
    } else if (!(await readyPostSearch(deadline))) {
      return UNAVAILABLE;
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
      includePosts: course === null,
    });
    if (matches.length === 0) return { kind: "not-covered" };
    const taken = takePieces(
      matches.map((match) => ({
        key: (match.post === undefined ? "n:" : "p:") + match.id,
        id: match.id,
        title: match.title,
        course: match.course,
        headingPath: match.headingPath,
        content: match.content,
        status: match.post?.status,
      })),
    );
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
}

export function createAskService(): AskService {
  return {
    async ask(body) {
      const outcome = await answerQuestion(body);
      if (typeof outcome === "object" && (outcome.kind === "answered" || outcome.kind === "not-covered")) {
        try {
          await recordUse("question");
        } catch {
          // A count that cannot be saved never changes the outcome.
        }
      }
      return outcome;
    },
  };
}
