import "server-only";
import { checkCourse } from "@/lib/admin/ask";
import { courseKey } from "@/lib/admin/notes";
import { STUDY_MAX_ITEMS, checkTopic, isStudyKind, type StudyItem, type StudyKind } from "@/lib/admin/study";
import { NOT_COVERED_SENTINEL, studyFromParts, type AnswerPart } from "@/lib/server/answer";
import { readNoteMatches, readNoteRecord, readNoteSearchStates, readNoteSummaries } from "@/lib/server/noteDatabase";
import { EMBEDDING_DIMENSIONS, EMBEDDING_MODEL, embedQuestion } from "@/lib/server/embedding";
import { splitNote } from "@/lib/server/noteParts";
import {
  MATCH_LIMIT,
  MAX_NOTES,
  MIN_ANSWER_MS,
  THRESHOLD,
  TOTAL_MS,
  isPlainObject,
  parseModelJson,
  takeWithinBudget,
  type Passage,
} from "@/lib/server/passages";
import { recordUse } from "@/lib/server/usageStore";

// One set of quiz questions or flashcards, written from the owner's notes. No question, answer or note text is stored; only a per-day count is kept. The topic (when there is
// one) goes to the search service; the chosen notes' passages go to the answer service. A failure anywhere is
// "unavailable", never "not covered" (that is only a read that found nothing, or the answer service's own reply).

export type StudyOutcome =
  | { kind: "generated"; mode: StudyKind; items: StudyItem[] }
  | { kind: "not-covered" }
  | { kind: "not-set-up" }
  | { kind: "unavailable" };
export type StudyService = { study(body: unknown): Promise<StudyOutcome | "invalid"> };

const MAX_ITEM_CODE_POINTS = 2000;

const UNAVAILABLE: StudyOutcome = { kind: "unavailable" };
const NOT_COVERED: StudyOutcome = { kind: "not-covered" };
const NOT_SET_UP: StudyOutcome = { kind: "not-set-up" };

function validText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed === "" || Array.from(trimmed).length > MAX_ITEM_CODE_POINTS) return null;
  return trimmed;
}

// Reads the reply text strictly. `unavailable` for a reply that cannot be read; `not-covered` for the service's own
// "nothing to write" reply; otherwise the items, each tied to the note of the passage it cites.
function readReply(replyText: string, passages: Passage[]): StudyItem[] | "not-covered" | "unavailable" {
  const reply = parseModelJson(replyText, NOT_COVERED_SENTINEL);
  if (reply.kind !== "json") return reply.kind;
  const parsed = reply.value;
  if (!isPlainObject(parsed) || !Array.isArray(parsed.items)) return "unavailable";
  const raw: unknown[] = parsed.items;
  if (raw.length === 0) return "not-covered";
  const items: StudyItem[] = [];
  for (const element of raw) {
    if (!isPlainObject(element)) return "unavailable";
    const prompt = validText(element.prompt);
    const answer = validText(element.answer);
    const source = element.source;
    if (prompt === null || answer === null) return "unavailable";
    if (typeof source !== "number" || !Number.isInteger(source) || source < 1 || source > passages.length) return "unavailable";
    const passage = passages[source - 1];
    items.push({ prompt, answer, source: { id: passage.id, title: passage.title, course: passage.course } });
  }
  return items.slice(0, STUDY_MAX_ITEMS);
}

async function generate(body: unknown): Promise<{ outcome: StudyOutcome | "invalid"; counted: boolean }> {
  if (!isPlainObject(body)) return { outcome: "invalid", counted: false };
  const kind = body.kind;
  if (!isStudyKind(kind)) return { outcome: "invalid", counted: false };
  const checkedCourse = checkCourse(body.course);
  if (!checkedCourse.ok) return { outcome: "invalid", counted: false };
  const checkedTopic = checkTopic(body.topic);
  if (!checkedTopic.ok) return { outcome: "invalid", counted: false };
  const course = checkedCourse.course;
  const topic = checkedTopic.topic;
  if (course === null && topic === null) return { outcome: "invalid", counted: false };
  const decided = (outcome: StudyOutcome) => ({ outcome, counted: false });
  const deadline = Date.now() + TOTAL_MS;
  try {
    const summaries = await readNoteSummaries();
    const wanted = course === null ? null : courseKey(course);
    const kept = summaries.filter((note) => wanted === null || courseKey(note.course) === wanted);
    if (kept.length === 0) return decided(NOT_COVERED);

    let candidates: Passage[] = [];
    if (topic !== null) {
      const embedded = await embedQuestion(topic);
      if (!embedded.ok) return decided(embedded.kind === "not-set-up" ? NOT_SET_UP : UNAVAILABLE);
      if (embedded.vectors.length !== 1) return decided(UNAVAILABLE);
      const matches = await readNoteMatches({
        vector: embedded.vectors[0],
        question: topic,
        model: EMBEDDING_MODEL,
        dimensions: EMBEDDING_DIMENSIONS,
        threshold: THRESHOLD,
        limit: MATCH_LIMIT,
        noteIds: course === null ? null : kept.map((note) => note.id),
      });
      if (matches.length === 0) return decided(NOT_COVERED);
      candidates = matches.map((match) => ({
        key: "n:" + match.id,
        id: match.id,
        title: match.title,
        course: match.course,
        headingPath: match.headingPath,
        content: match.content,
      }));
    } else {
      const states = await readNoteSearchStates(EMBEDDING_MODEL, EMBEDDING_DIMENSIONS);
      const searchable = new Set(states.filter((state) => state.searchable).map((state) => state.id));
      const chosen = kept.filter((note) => searchable.has(note.id)).slice(0, MAX_NOTES);
      if (chosen.length === 0) return decided(NOT_COVERED);
      for (const note of chosen) {
        const record = await readNoteRecord(note.id);
        if (record === null) continue;
        for (const part of splitNote(record.title, record.body)) {
          candidates.push({
            key: "n:" + record.id,
            id: record.id,
            title: record.title,
            course: record.course,
            headingPath: part.headingPath,
            content: part.content,
          });
        }
      }
    }

    const passages = takeWithinBudget(candidates);
    if (passages.length === 0) return decided(NOT_COVERED);
    const left = deadline - Date.now();
    if (left < MIN_ANSWER_MS) return decided(UNAVAILABLE);
    const parts: AnswerPart[] = passages.map((passage) => ({ headingPath: passage.headingPath, content: passage.content }));
    const written = await studyFromParts(kind, topic, parts, left);
    if (!written.ok) return decided(written.kind === "not-set-up" ? NOT_SET_UP : UNAVAILABLE);
    const read = readReply(written.text, passages);
    if (read === "unavailable") return decided(UNAVAILABLE);
    if (read === "not-covered") return { outcome: NOT_COVERED, counted: true };
    return { outcome: { kind: "generated", mode: kind, items: read }, counted: true };
  } catch {
    return decided(UNAVAILABLE);
  }
}

export function createStudyService(): StudyService {
  return {
    async study(body) {
      const { outcome, counted } = await generate(body);
      if (counted) {
        await recordUse("study");
      }
      return outcome;
    },
  };
}
