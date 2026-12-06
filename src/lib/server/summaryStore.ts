import "server-only";
import { checkCourse } from "@/lib/admin/ask";
import { courseKey } from "@/lib/admin/notes";
import { checkTopic, type StudySource } from "@/lib/admin/study";
import { SUMMARY_MAX_CODE_POINTS } from "@/lib/admin/summary";
import { NOT_COVERED_SENTINEL, summaryFromParts, type AnswerPart } from "@/lib/server/answer";
import { readNoteMatches, readNoteRecord, readNoteSearchStates, readNoteSummaries } from "@/lib/server/database";
import { EMBEDDING_DIMENSIONS, EMBEDDING_MODEL, embedQuestion } from "@/lib/server/embedding";
import { splitNote } from "@/lib/server/noteParts";
import { recordUse } from "@/lib/server/usageStore";

// One summary of a course or topic, written from the owner's notes. Nothing is stored. The topic (when there is one)
// goes to the search service; the chosen notes' passages go to the answer service. A failure anywhere is
// "unavailable", never "not covered" (that is only a read that found nothing, or the answer service's own reply).

export type SummaryOutcome =
  | { kind: "summarised"; text: string; sources: StudySource[] }
  | { kind: "not-covered" }
  | { kind: "not-set-up" }
  | { kind: "unavailable" };
export type SummaryService = { summarise(body: unknown): Promise<SummaryOutcome | "invalid"> };

const TOTAL_MS = 10000;
const MIN_ANSWER_MS = 1000;
const THRESHOLD = 0.45;
const MATCH_LIMIT = 40;
const MAX_PIECES = 12;
const MAX_NOTES = 5;
const MAX_CHARACTERS = 16000;

const UNAVAILABLE: SummaryOutcome = { kind: "unavailable" };
const NOT_COVERED: SummaryOutcome = { kind: "not-covered" };
const NOT_SET_UP: SummaryOutcome = { kind: "not-set-up" };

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

// Reads the reply text strictly. `unavailable` for a reply that cannot be read; `not-covered` for the service's own
// "nothing to write" reply; otherwise the summary and the notes of the passages it cites, each once, in order of citation.
function readReply(
  replyText: string,
  passages: Passage[],
): { text: string; sources: StudySource[] } | "not-covered" | "unavailable" {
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
  if (!isPlainObject(parsed)) return "unavailable";
  if (typeof parsed.summary !== "string") return "unavailable";
  const summary = parsed.summary.trim();
  if (summary === "" || Array.from(summary).length > SUMMARY_MAX_CODE_POINTS) return "unavailable";
  const cited = parsed.sources;
  if (!Array.isArray(cited) || cited.length === 0) return "unavailable";
  const seen = new Set<string>();
  const sources: StudySource[] = [];
  for (const number of cited as unknown[]) {
    if (typeof number !== "number" || !Number.isInteger(number) || number < 1 || number > passages.length) return "unavailable";
    const passage = passages[number - 1];
    if (seen.has(passage.id)) continue;
    seen.add(passage.id);
    sources.push({ id: passage.id, title: passage.title, course: passage.course });
  }
  return { text: summary, sources };
}

async function write(body: unknown): Promise<{ outcome: SummaryOutcome | "invalid"; counted: boolean }> {
  if (!isPlainObject(body)) return { outcome: "invalid", counted: false };
  const checkedCourse = checkCourse(body.course);
  if (!checkedCourse.ok) return { outcome: "invalid", counted: false };
  const checkedTopic = checkTopic(body.topic);
  if (!checkedTopic.ok) return { outcome: "invalid", counted: false };
  const course = checkedCourse.course;
  const topic = checkedTopic.topic;
  if (course === null && topic === null) return { outcome: "invalid", counted: false };
  const decided = (outcome: SummaryOutcome) => ({ outcome, counted: false });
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
    const written = await summaryFromParts(topic, parts, left);
    if (!written.ok) return decided(written.kind === "not-set-up" ? NOT_SET_UP : UNAVAILABLE);
    const read = readReply(written.text, passages);
    if (read === "unavailable") return decided(UNAVAILABLE);
    if (read === "not-covered") return { outcome: NOT_COVERED, counted: true };
    return { outcome: { kind: "summarised", text: read.text, sources: read.sources }, counted: true };
  } catch {
    return decided(UNAVAILABLE);
  }
}

export function createSummaryService(): SummaryService {
  return {
    async summarise(body) {
      const { outcome, counted } = await write(body);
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
