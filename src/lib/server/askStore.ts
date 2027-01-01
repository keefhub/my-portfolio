import "server-only";
import { checkCourse, checkCourses, checkQuestion, checkTurns, type AskAnswer, type AskSource, type AskTurn } from "@/lib/admin/ask";
import { courseKey } from "@/lib/admin/notes";
import { answerFromParts, couldBecomeNotCovered, isNotCovered, streamAnswerFromParts, type AnswerPart, type AnswerResult } from "@/lib/server/answer";
import { readNoteMatches, readNoteSummaries, type StoredNoteSummary } from "@/lib/server/noteDatabase";
import { EMBEDDING_DIMENSIONS, EMBEDDING_MODEL, embedQuestion } from "@/lib/server/embedding";
import { MATCH_LIMIT, MIN_ANSWER_MS, THRESHOLD, TOTAL_MS, takeWithinBudget } from "@/lib/server/passages";
import { readyPostSearch } from "@/lib/server/postSearchStore";
import { readyTaskSearch } from "@/lib/server/taskSearchStore";
import { recentSearchablePassages } from "@/lib/server/recentPassages";
import { recordUse } from "@/lib/server/usageStore";

// One question, answered from the owner's searchable notes. No question, answer or note text is stored; only a per-day count is kept. The question goes to the search
// service, then the matching pieces go to the answer service with the question; a failure anywhere is "unavailable",
// never "not covered" (that is only a successful read that found nothing, or the answer service's own reply).

export type AskOutcome = AskAnswer | { kind: "unavailable" };
export type AskInput = { question: string; courses: string[]; turns: AskTurn[] };
export type AskService = {
  ask(input: AskInput): Promise<AskOutcome>;
  stream(input: AskInput, onText: (text: string) => void): Promise<AskOutcome>;
};

const ANSWER_MS = 6500;
// How many earlier questions, the most recent ones, join the follow-up in the search text.
const SEARCH_TURNS = 3;

const UNAVAILABLE: AskOutcome = { kind: "unavailable" };

type Taken = {
  key: string;
  id: string;
  title: string;
  course: string;
  headingPath: string;
  content: string;
  status?: "Published" | "Draft";
  task?: true;
};

// Sends the prepared pieces to the answer service with the time left until the deadline.
type Answerer = (parts: AnswerPart[], left: number) => Promise<AnswerResult>;

function sourcesOf(taken: Taken[]): AskSource[] {
  const seen = new Set<string>();
  const sources: AskSource[] = [];
  for (const piece of taken) {
    if (seen.has(piece.key)) continue;
    seen.add(piece.key);
    if (piece.task === true) sources.push({ id: piece.id, title: piece.title, kind: "task" });
    else if (piece.status !== undefined) sources.push({ id: piece.id, title: piece.title, status: piece.status });
    else sources.push({ id: piece.id, title: piece.title, course: piece.course });
  }
  return sources;
}

export function readAskInput(body: unknown): AskInput | "invalid" {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return "invalid";
  const record = body as Record<string, unknown>;
  const checked = checkQuestion(record.question);
  if (!checked.ok) return "invalid";
  const single = record.course;
  const several = record.courses;
  if (single !== undefined && single !== null && several !== undefined && several !== null) return "invalid";
  const checkedCourse = checkCourse(single);
  if (!checkedCourse.ok) return "invalid";
  const checkedCourses = checkCourses(several);
  if (!checkedCourses.ok) return "invalid";
  const checkedTurns = checkTurns(record.turns);
  if (!checkedTurns.ok) return "invalid";
  const courses = checkedCourses.courses.length > 0
    ? checkedCourses.courses
    : checkedCourse.course !== null
      ? [checkedCourse.course]
      : [];
  return { question: checked.question, courses, turns: checkedTurns.turns };
}

// The most recent earlier questions, oldest first, then the follow-up; answers are never part of it.
function searchTextOf(input: AskInput): string {
  return [...input.turns.slice(-SEARCH_TURNS).map((turn) => turn.question), input.question].join("\n");
}

async function answerQuestion(input: AskInput, deadline: number, answer: Answerer): Promise<AskOutcome> {
  const { courses } = input;
  try {
    let noteIds: string[] | null = null;
    let courseNotes: StoredNoteSummary[] = [];
    if (courses.length > 0) {
      const wanted = new Set(courses.map(courseKey));
      const summaries = await readNoteSummaries();
      courseNotes = summaries.filter((note) => wanted.has(courseKey(note.course)));
      noteIds = courseNotes.map((note) => note.id);
      if (noteIds.length === 0) return { kind: "course-empty" };
    } else if (!(await readyPostSearch(deadline)) || !(await readyTaskSearch(deadline))) {
      return UNAVAILABLE;
    }
    const searchText = searchTextOf(input);
    const embedded = await embedQuestion(searchText);
    if (!embedded.ok || embedded.vectors.length !== 1) return UNAVAILABLE;
    const matches = await readNoteMatches({
      vector: embedded.vectors[0],
      question: searchText,
      model: EMBEDDING_MODEL,
      dimensions: EMBEDDING_DIMENSIONS,
      threshold: THRESHOLD,
      limit: MATCH_LIMIT,
      noteIds,
      includePosts: courses.length === 0,
      includeTasks: courses.length === 0,
    });
    // With a course picked and no close match (a broad request such as "summarise this"), the course's most recent
    // searchable notes go to the answer service, which decides whether they cover the question.
    const candidates: Taken[] =
      matches.length === 0 && courses.length > 0
        ? await recentSearchablePassages(courseNotes)
        : matches.map((match) => ({
            key: (match.task === true ? "t:" : match.post === undefined ? "n:" : "p:") + match.id,
            id: match.id,
            title: match.title,
            course: match.course,
            headingPath: match.headingPath,
            content: match.content,
            status: match.post?.status,
            task: match.task,
          }));
    if (candidates.length === 0) return { kind: "not-covered" };
    const taken = takeWithinBudget(candidates);
    const left = deadline - Date.now();
    if (left < MIN_ANSWER_MS) return UNAVAILABLE;
    const parts: AnswerPart[] = taken.map((piece) => ({ headingPath: piece.headingPath, content: piece.content }));
    const answered = await answer(parts, left);
    if (!answered.ok) return UNAVAILABLE;
    const text = answered.text.trim();
    if (text === "") return UNAVAILABLE;
    if (isNotCovered(text)) return { kind: "not-covered" };
    return { kind: "answered", answer: text, sources: sourcesOf(taken) };
  } catch {
    return UNAVAILABLE;
  }
}

// The one place a question is counted: only a finished turn (answered or not covered) counts, once.
async function counted(outcome: AskOutcome): Promise<AskOutcome> {
  if (outcome.kind === "answered" || outcome.kind === "not-covered") {
    await recordUse("question");
  }
  return outcome;
}

// Forwards nothing while the text so far could still be the bare not-covered reply; then everything held at once,
// then each piece as it arrives.
function holdBack(onText: (text: string) => void): (piece: string) => void {
  let received = "";
  let open = false;
  return (piece) => {
    if (open) {
      onText(piece);
      return;
    }
    received += piece;
    if (couldBecomeNotCovered(received)) return;
    open = true;
    onText(received);
  };
}

export function createAskService(): AskService {
  return {
    async ask(input) {
      const deadline = Date.now() + TOTAL_MS;
      return counted(
        await answerQuestion(input, deadline, (parts, left) =>
          answerFromParts(input.question, parts, Math.min(ANSWER_MS, left), input.turns),
        ),
      );
    },
    async stream(input, onText) {
      const deadline = Date.now() + TOTAL_MS;
      const forward = holdBack(onText);
      return counted(
        await answerQuestion(input, deadline, (parts, left) =>
          streamAnswerFromParts(input.question, parts, input.turns, left, forward),
        ),
      );
    },
  };
}
