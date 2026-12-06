import "server-only";
import { checkCourse } from "@/lib/admin/ask";
import { courseKey } from "@/lib/admin/notes";
import { checkTopic, isStudyKind, type StudyItem, type StudyKind } from "@/lib/admin/study";
import { NOT_COVERED_SENTINEL, studyFromParts, type AnswerPart } from "@/lib/server/answer";
import { readNoteMatches, readNoteRecord, readNoteSearchStates, readNoteSummaries } from "@/lib/server/database";
import { EMBEDDING_DIMENSIONS, EMBEDDING_MODEL, embedQuestion } from "@/lib/server/embedding";
import { splitNote } from "@/lib/server/noteParts";
import { recordUse } from "@/lib/server/usageStore";

// One set of quiz questions or flashcards, written from the owner's notes. Nothing is stored. The topic (when there is
// one) goes to the search service; the chosen notes' passages go to the answer service. A failure anywhere is
// "unavailable", never "not covered" (that is only a read that found nothing, or the answer service's own reply).

export type StudyOutcome =
  | { kind: "generated"; mode: StudyKind; items: StudyItem[] }
  | { kind: "not-covered" }
  | { kind: "not-set-up" }
  | { kind: "unavailable" };
export type StudyService = { study(body: unknown): Promise<StudyOutcome | "invalid"> };

const TOTAL_MS = 10000;
const MIN_ANSWER_MS = 1000;
const THRESHOLD = 0.45;
const MATCH_LIMIT = 40;
const MAX_PIECES = 12;
const MAX_NOTES = 5;
const MAX_CHARACTERS = 16000;
const MAX_ITEMS = 10;
const MAX_ITEM_CODE_POINTS = 2000;

const UNAVAILABLE: StudyOutcome = { kind: "unavailable" };
const NOT_COVERED: StudyOutcome = { kind: "not-covered" };
const NOT_SET_UP: StudyOutcome = { kind: "not-set-up" };

const FENCE = /^```[A-Za-z0-9_-]*\r?\n([\s\S]*)\r?\n```$/;

type Passage = {
  key: string;
  id: string;
  title: string;
  course: string;
  headingPath: string;
  content: string;
};

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function takePassages(candidates: Passage[]): Passage[] {
  const taken: Passage[] = [];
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

function validText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed === "" || Array.from(trimmed).length > MAX_ITEM_CODE_POINTS) return null;
  return trimmed;
}

// Reads the reply text strictly. `unavailable` for a reply that cannot be read; `not-covered` for the service's own
// "nothing to write" reply; otherwise the items, each tied to the note of the passage it cites.
function readReply(replyText: string, passages: Passage[]): StudyItem[] | "not-covered" | "unavailable" {
  let text = replyText.trim();
  if (text === "") return "unavailable";
  if (text === NOT_COVERED_SENTINEL || text === NOT_COVERED_SENTINEL + ".") return "not-covered";
  const fenced = FENCE.exec(text);
  if (fenced !== null) text = fenced[1];
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return "unavailable";
  }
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
  return items.slice(0, MAX_ITEMS);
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

    const passages = takePassages(candidates);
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
        try {
          await recordUse("study");
        } catch {
          // A count that cannot be saved never changes the outcome.
        }
      }
      return outcome;
    },
  };
}
