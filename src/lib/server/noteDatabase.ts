import "server-only";
import {
  asStandInPost,
  clientFor,
  POST_PARTS_KEY,
  POSTS_KEY,
  TASK_PARTS_KEY,
  run,
  runSearch,
  standInWriteQueue,
  type NoteMatchQuery,
  type NotePartInput,
} from "@/lib/server/database";
import {
  NOTE_DELETE_VERSIONED_SQL,
  NOTE_INSERT_VERSIONED_SQL,
  NOTE_UPDATE_VERSIONED_SQL,
} from "@/lib/server/historySql";
import { NOTE_LIST_SQL, NOTE_READ_ONE_SQL } from "@/lib/server/noteSql";
import { noteHashOf, postTextOf } from "@/lib/server/noteParts";
import {
  NOTE_MATCHES_SQL,
  NOTE_TASK_MATCHES_SQL,
  NOTE_PARTS_DELETE_SQL,
  NOTE_PARTS_GUARD_SQL,
  NOTE_PARTS_INSERT_SQL,
  NOTE_SEARCH_STATES_SQL,
} from "@/lib/server/noteSearchSql";
import { readStandInTaskOwners } from "@/lib/server/taskSearchDatabase";
import { readStandInHistory, readStandInList, writeStandInList } from "@/lib/server/standin";
import { versionsAfter } from "@/lib/server/standInVersions";
import { placementProblem, type TopicProblem, type TopicRow } from "@/lib/admin/noteTopics";

export type StoredNote = { id: string; title: string; course: string; body: string };
export type StoredNoteSummary = { id: string; title: string; course: string; parentId: string | null };
export type NoteWriteResult =
  | { kind: "done" }
  | { kind: "not-found" }
  | { kind: "refused"; problem: TopicProblem };

const DONE: NoteWriteResult = { kind: "done" };
const NOT_FOUND: NoteWriteResult = { kind: "not-found" };

export type StoredNoteRead = StoredNote & { parentId: string | null };

type StandInNote = StoredNote & { parentId: string | null; savedAt: string };

const NOTES_KEY = "study_notes";
const NOTE_PARTS_KEY = "study_note_parts";

function asStandInPartNoteId(value: unknown): string | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const noteId = (value as Record<string, unknown>).noteId;
  return typeof noteId === "string" ? noteId : null;
}

function asStandInNote(value: unknown): StandInNote | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const item = value as Record<string, unknown>;
  if (
    typeof item.id !== "string" ||
    typeof item.title !== "string" ||
    typeof item.course !== "string" ||
    typeof item.body !== "string"
  ) {
    return null;
  }
  return {
    id: item.id,
    title: item.title,
    course: item.course,
    body: item.body,
    parentId: typeof item.parentId === "string" ? item.parentId : null,
    savedAt: typeof item.savedAt === "string" ? item.savedAt : "",
  };
}

function noteTime(savedAt: string): number {
  const time = Date.parse(savedAt);
  return Number.isNaN(time) ? 0 : time;
}

// The ISO time to store on a save: the later of now and one millisecond after the highest stored time,
// so two saves in the same millisecond keep their order.
function nextNoteTime(stored: unknown[]): string {
  let top = 0;
  for (const element of stored) {
    const note = asStandInNote(element);
    if (note !== null) top = Math.max(top, noteTime(note.savedAt));
  }
  return new Date(Math.max(Date.now(), top + 1)).toISOString();
}

const serialiseNoteWrite = standInWriteQueue();

function topicRowsOf(stored: unknown[]): TopicRow[] {
  const rows: TopicRow[] = [];
  for (const element of stored) {
    const note = asStandInNote(element);
    if (note !== null) rows.push({ id: note.id, parentId: note.parentId });
  }
  return rows;
}

// The stand-in's course rule: a note under a main topic takes that main topic's course, otherwise it keeps `fallback`.
// SQL twin: NOTE_INSERT_VERSIONED_SQL and NOTE_UPDATE_VERSIONED_SQL (historySql.ts) apply the same rule; change them together.
function standInCourse(stored: unknown[], parentId: string | null, fallback: string): string {
  if (parentId === null) return fallback;
  for (const element of stored) {
    const note = asStandInNote(element);
    if (note !== null && note.id === parentId) return note.course;
  }
  return fallback;
}

const NOTE_TOPIC_LOCK_SQL = "lock table study_notes in share row exclusive mode";
const NOTE_TOPIC_ROWS_SQL = "select id, parent_id from study_notes";

async function topicRowsIn(tx: { unsafe: (sql: string) => PromiseLike<unknown[]> }): Promise<TopicRow[]> {
  await tx.unsafe(NOTE_TOPIC_LOCK_SQL);
  const rows = await tx.unsafe(NOTE_TOPIC_ROWS_SQL);
  return rows.map((row) => {
    const item = row as { id: string; parent_id: string | null };
    return { id: item.id, parentId: item.parent_id ?? null };
  });
}

export async function readNoteSummaries(): Promise<StoredNoteSummary[]> {
  return run("read", async (setting, path) => {
    if (path !== null) {
      const notes: { note: StandInNote; index: number }[] = [];
      (await readStandInList(path, NOTES_KEY)).forEach((element, index) => {
        const note = asStandInNote(element);
        if (note !== null) notes.push({ note, index });
      });
      return notes
        .sort((a, b) => noteTime(b.note.savedAt) - noteTime(a.note.savedAt) || b.index - a.index)
        .map(({ note }) => ({ id: note.id, title: note.title, course: note.course, parentId: note.parentId }));
    }
    const rows = await clientFor(setting).unsafe(NOTE_LIST_SQL);
    return rows.map((row) => {
      const item = row as unknown as { id: string; title: string; course: string; parent_id: string | null };
      return { id: item.id, title: item.title, course: item.course, parentId: item.parent_id ?? null };
    });
  });
}

export async function readNoteRecord(id: string): Promise<StoredNoteRead | null> {
  return run("read", async (setting, path) => {
    if (path !== null) {
      for (const element of await readStandInList(path, NOTES_KEY)) {
        const note = asStandInNote(element);
        if (note !== null && note.id === id) {
          return { id: note.id, title: note.title, course: note.course, body: note.body, parentId: note.parentId };
        }
      }
      return null;
    }
    const rows = await clientFor(setting).unsafe(NOTE_READ_ONE_SQL, [id]);
    if (rows.length === 0) return null;
    const item = rows[0] as unknown as StoredNote & { parent_id: string | null };
    return { id: item.id, title: item.title, course: item.course, body: item.body, parentId: item.parent_id ?? null };
  });
}

// Null when the note was written, else the rule that refused it (nothing is written then).
export async function insertNoteRecord(
  record: StoredNote,
  parentId: string | null = null,
): Promise<TopicProblem | null> {
  return run("write", async (setting, path) => {
    if (path !== null) {
      return serialiseNoteWrite(async () => {
        const stored = await readStandInList(path, NOTES_KEY);
        const problem = placementProblem({ noteId: null, parentId, rows: topicRowsOf(stored) });
        if (problem !== null) return problem;
        const course = standInCourse(stored, parentId, record.course);
        const added = {
          id: record.id,
          title: record.title,
          course,
          body: record.body,
          parentId,
          savedAt: nextNoteTime(stored),
        };
        const versions = versionsAfter(
          await readStandInHistory(path, NOTES_KEY, record.id),
          { title: record.title, course, text: record.body },
          undefined,
          null,
        );
        await writeStandInList(
          path,
          NOTES_KEY,
          [...stored, added],
          versions === null ? undefined : { history: { id: record.id, versions } },
        );
        return null;
      });
    }
    return clientFor(setting).begin(async (tx) => {
      const problem = placementProblem({ noteId: null, parentId, rows: await topicRowsIn(tx) });
      if (problem !== null) return problem;
      await tx.unsafe(NOTE_INSERT_VERSIONED_SQL, [record.id, record.title, record.course, record.body, parentId]);
      return null;
    });
  });
}

// Without a placement the note keeps its link. With one, the note goes under `parentId` (null: a main topic) when the
// placement rules allow it; the rule that refused it is answered and nothing is written then.
export async function updateNoteRecord(
  record: StoredNote,
  placement?: { parentId: string | null },
): Promise<NoteWriteResult> {
  return run("write", async (setting, path) => {
    if (path !== null) {
      return serialiseNoteWrite(async () => {
        const stored = await readStandInList(path, NOTES_KEY);
        const notes = stored.map(asStandInNote);
        const own = notes.find((note) => note?.id === record.id);
        if (own === undefined || own === null) return NOT_FOUND;
        if (placement !== undefined) {
          const problem = placementProblem({ noteId: record.id, parentId: placement.parentId, rows: topicRowsOf(stored) });
          if (problem !== null) return { kind: "refused", problem };
        }
        const course = standInCourse(
          stored,
          placement !== undefined ? placement.parentId : own.parentId,
          placement !== undefined ? own.course : record.course,
        );
        const savedAt = nextNoteTime(stored);
        const before = { title: own.title, course: own.course, text: own.body };
        const next = stored.map((element) => {
          const note = asStandInNote(element);
          if (note === null) return element;
          if (note.id === record.id) {
            return {
              ...(element as Record<string, unknown>),
              title: record.title,
              course,
              body: record.body,
              parentId: placement !== undefined ? placement.parentId : note.parentId,
              savedAt,
            };
          }
          if (note.parentId === record.id && note.course !== course) {
            return { ...(element as Record<string, unknown>), course };
          }
          return element;
        });
        const unchangedText = record.title === own.title && record.body === own.body;
        const versions =
          placement !== undefined && unchangedText
            ? null
            : versionsAfter(
                await readStandInHistory(path, NOTES_KEY, record.id),
                { title: record.title, course, text: record.body },
                undefined,
                { data: before },
              );
        await writeStandInList(
          path,
          NOTES_KEY,
          next,
          versions === null ? undefined : { history: { id: record.id, versions } },
        );
        return DONE;
      });
    }
    const values = [record.id, record.title, record.course, record.body];
    if (placement === undefined) {
      const rows = await clientFor(setting).unsafe(NOTE_UPDATE_VERSIONED_SQL, [...values, false, null]);
      return rows.length > 0 ? DONE : NOT_FOUND;
    }
    return clientFor(setting).begin(async (tx) => {
      const topics = await topicRowsIn(tx);
      if (!topics.some((row) => row.id === record.id)) return NOT_FOUND;
      const problem = placementProblem({ noteId: record.id, parentId: placement.parentId, rows: topics });
      if (problem !== null) return { kind: "refused", problem } as NoteWriteResult;
      const rows = await tx.unsafe(NOTE_UPDATE_VERSIONED_SQL, [...values, true, placement.parentId]);
      return rows.length > 0 ? DONE : NOT_FOUND;
    });
  });
}

// Deletes a note and its sub topics when their stored count equals `subTopics`; `not-found` for an unknown note,
// a refusal `sub-topics-changed` for a different count, nothing deleted then.
export async function deleteNoteRecord(id: string, subTopics: number): Promise<NoteWriteResult> {
  return run("write", async (setting, path) => {
    if (path !== null) {
      return serialiseNoteWrite(async () => {
        const stored = await readStandInList(path, NOTES_KEY);
        const rows = topicRowsOf(stored);
        if (!rows.some((row) => row.id === id)) return NOT_FOUND;
        const gone = new Set([id, ...rows.filter((row) => row.parentId === id).map((row) => row.id)]);
        if (gone.size - 1 !== subTopics) return { kind: "refused", problem: "sub-topics-changed" } as NoteWriteResult;
        const keptNotes = stored.filter((element) => !gone.has(asStandInNote(element)?.id ?? ""));
        const parts = await readStandInList(path, NOTE_PARTS_KEY);
        const keptParts = parts.filter((element) => !gone.has(asStandInPartNoteId(element) ?? ""));
        await writeStandInList(path, NOTES_KEY, keptNotes, {
          history: [...gone].map((goneId) => ({ id: goneId, versions: null })),
          ...(keptParts.length !== parts.length ? { lists: { [NOTE_PARTS_KEY]: keptParts } } : {}),
        });
        return DONE;
      });
    }
    return clientFor(setting).begin(async (tx) => {
      const topics = await topicRowsIn(tx);
      if (!topics.some((row) => row.id === id)) return NOT_FOUND;
      if (topics.filter((row) => row.parentId === id).length !== subTopics) {
        return { kind: "refused", problem: "sub-topics-changed" } as NoteWriteResult;
      }
      const rows = await tx.unsafe(NOTE_DELETE_VERSIONED_SQL, [id]);
      return rows.length > 0 ? DONE : NOT_FOUND;
    });
  });
}

export type NoteSearchRow = { id: string; searchable: boolean };

// A note is searchable only when stored parts exist for its current title and text with the current model and size.
export async function readNoteSearchStates(model: string, dimensions: number): Promise<NoteSearchRow[]> {
  return runSearch("read", async (setting, path) => {
    if (path !== null) {
      const notes: { note: StandInNote; index: number }[] = [];
      (await readStandInList(path, NOTES_KEY)).forEach((element, index) => {
        const note = asStandInNote(element);
        if (note !== null) notes.push({ note, index });
      });
      const parts = await readStandInList(path, NOTE_PARTS_KEY);
      return notes
        .sort((a, b) => noteTime(b.note.savedAt) - noteTime(a.note.savedAt) || b.index - a.index)
        .map(({ note }) => {
          const hash = noteHashOf(note.title, note.body);
          const searchable = parts.some((element) => {
            if (typeof element !== "object" || element === null || Array.isArray(element)) return false;
            const part = element as Record<string, unknown>;
            return (
              part.noteId === note.id && part.model === model && part.dimensions === dimensions && part.noteHash === hash
            );
          });
          return { id: note.id, searchable };
        });
    }
    const rows = await clientFor(setting).unsafe(NOTE_SEARCH_STATES_SQL, [model, dimensions]);
    return rows.map((row) => {
      const item = row as unknown as { id: string; searchable: unknown };
      return { id: item.id, searchable: item.searchable === true };
    });
  });
}

export type NoteMatch = {
  id: string;
  title: string;
  course: string;
  ordinal: number;
  headingPath: string;
  content: string;
  post?: { status: "Published" | "Draft" };
  task?: true;
};

const MATCH_STOP_WORDS = new Set(
  "a an and are as at be by do does for from how in is it of on or the to was what when where which who with".split(" "),
);

function matchWords(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter((word) => word !== "" && !MATCH_STOP_WORDS.has(word)),
  );
}

function cosineOf(a: unknown, b: number[]): number {
  if (!Array.isArray(a) || a.length === 0 || b.length === 0) return 0;
  const size = Math.min(a.length, b.length);
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let index = 0; index < size; index += 1) {
    const x = typeof a[index] === "number" ? (a[index] as number) : 0;
    const y = b[index];
    dot += x * y;
    normA += x * x;
    normB += y * y;
  }
  return normA === 0 || normB === 0 ? 0 : dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

type StandInPart = Record<string, unknown> & { ordinal: number; headingPath: string; content: string };

// A stored piece counts only for the current text of its owner (the fingerprint), the current model and size.
function isCurrentPart(
  part: Record<string, unknown>,
  input: NoteMatchQuery,
  hashField: string,
  hash: string,
): part is StandInPart {
  return (
    part.model === input.model &&
    part.dimensions === input.dimensions &&
    part[hashField] === hash &&
    typeof part.ordinal === "number" &&
    typeof part.headingPath === "string" &&
    typeof part.content === "string"
  );
}

// How many question words the piece holds and how close its meaning is; null when it matches neither way.
function scoreOf(
  part: StandInPart,
  questionWords: Set<string>,
  input: NoteMatchQuery,
): { words: number; similarity: number } | null {
  const held = matchWords(part.headingPath + " " + part.content);
  let words = 0;
  for (const word of questionWords) if (held.has(word)) words += 1;
  const similarity = cosineOf(part.embedding, input.vector);
  return words === 0 && similarity < input.threshold ? null : { words, similarity };
}

type StandInOwner = {
  title: string;
  course: string;
  hash: string;
  post?: { status: "Published" | "Draft" };
  task?: true;
};
// kind: note 0, post 1, task 2
type StandInFound = { match: NoteMatch; words: number; similarity: number; kind: number };

// The matching stored pieces of one kind of owner (notes, posts or tasks); `wanted` limits the owners when it is set.
function standInMatches(
  parts: unknown[],
  idField: string,
  hashField: string,
  owners: Map<string, StandInOwner>,
  wanted: Set<string> | null,
  questionWords: Set<string>,
  input: NoteMatchQuery,
): StandInFound[] {
  const found: StandInFound[] = [];
  for (const element of parts) {
    if (typeof element !== "object" || element === null || Array.isArray(element)) continue;
    const part = element as Record<string, unknown>;
    const id = part[idField];
    if (typeof id !== "string") continue;
    if (wanted !== null && !wanted.has(id)) continue;
    const owner = owners.get(id);
    if (owner === undefined) continue;
    if (!isCurrentPart(part, input, hashField, owner.hash)) continue;
    const score = scoreOf(part, questionWords, input);
    if (score === null) continue;
    found.push({
      match: {
        id,
        title: owner.title,
        course: owner.course,
        ordinal: part.ordinal,
        headingPath: part.headingPath,
        content: part.content,
        ...(owner.post === undefined ? {} : { post: owner.post }),
        ...(owner.task === undefined ? {} : { task: true as const }),
      },
      ...score,
      kind: owner.task !== undefined ? 2 : owner.post !== undefined ? 1 : 0,
    });
  }
  return found;
}

// The pieces of current, searchable notes that match a question by words or by meaning, best first.
export async function readNoteMatches(input: NoteMatchQuery): Promise<NoteMatch[]> {
  const wanted = input.noteIds === undefined || input.noteIds === null ? null : new Set(input.noteIds);
  return runSearch("read", async (setting, path) => {
    if (path !== null) {
      const noteOwners = new Map<string, StandInOwner>();
      for (const element of await readStandInList(path, NOTES_KEY)) {
        const note = asStandInNote(element);
        if (note !== null) {
          noteOwners.set(note.id, { title: note.title, course: note.course, hash: noteHashOf(note.title, note.body) });
        }
      }
      const questionWords = matchWords(input.question);
      const found = standInMatches(
        await readStandInList(path, NOTE_PARTS_KEY),
        "noteId",
        "noteHash",
        noteOwners,
        wanted,
        questionWords,
        input,
      );
      if (input.includePosts === true) {
        const postOwners = new Map<string, StandInOwner>();
        for (const element of await readStandInList(path, POSTS_KEY)) {
          const post = asStandInPost(element);
          if (post === null) continue;
          const text = postTextOf(post.data);
          postOwners.set(post.slug, {
            title: text.title,
            course: "",
            hash: noteHashOf(text.title, text.body),
            post: { status: post.status === "published" ? "Published" : "Draft" },
          });
        }
        found.push(
          ...standInMatches(
            await readStandInList(path, POST_PARTS_KEY),
            "postSlug",
            "postHash",
            postOwners,
            null,
            questionWords,
            input,
          ),
        );
      }
      if (input.includeTasks === true) {
        const taskOwners = new Map<string, StandInOwner>();
        for (const [id, owner] of await readStandInTaskOwners(path)) {
          taskOwners.set(id, { title: owner.title, course: "", hash: owner.hash, task: true });
        }
        found.push(
          ...standInMatches(
            await readStandInList(path, TASK_PARTS_KEY),
            "taskId",
            "taskHash",
            taskOwners,
            null,
            questionWords,
            input,
          ),
        );
      }
      found.sort(
        (a, b) =>
          b.words - a.words ||
          b.similarity - a.similarity ||
          a.kind - b.kind ||
          (a.match.id < b.match.id ? -1 : a.match.id > b.match.id ? 1 : 0) ||
          a.match.ordinal - b.match.ordinal,
      );
      return found.slice(0, input.limit).map((entry) => entry.match);
    }
    const parameters: (string | number | boolean | null)[] = [
      "[" + input.vector.join(",") + "]",
      input.question,
      input.model,
      input.dimensions,
      input.threshold,
      input.limit,
      input.noteIds === undefined || input.noteIds === null ? null : JSON.stringify(input.noteIds),
      input.includePosts === true,
    ];
    const withTasks = input.includeTasks === true;
    if (withTasks) parameters.push(true);
    const rows = await clientFor(setting).unsafe(withTasks ? NOTE_TASK_MATCHES_SQL : NOTE_MATCHES_SQL, parameters);
    return rows.map((row) => {
      const item = row as unknown as {
        kind: string;
        id: string;
        title: string;
        course: string;
        status: string;
        ordinal: number | string;
        heading_path: string;
        content: string;
      };
      const match: NoteMatch = {
        id: item.id,
        title: item.title,
        course: item.course,
        ordinal: Number(item.ordinal),
        headingPath: item.heading_path,
        content: item.content,
      };
      if (item.kind === "p") {
        match.course = "";
        match.post = { status: item.status === "published" ? "Published" : "Draft" };
      }
      if (item.kind === "t") {
        match.course = "";
        match.task = true;
      }
      return match;
    });
  });
}

// Replaces a note's parts, only while the note still has the title and text the parts were made from.
export async function writeNoteParts(input: {
  id: string;
  title: string;
  body: string;
  hash: string;
  model: string;
  dimensions: number;
  parts: NotePartInput[];
}): Promise<"written" | "gone"> {
  return runSearch("write", async (setting, path) => {
    if (path !== null) {
      return serialiseNoteWrite(async () => {
        const notes = await readStandInList(path, NOTES_KEY);
        const current = notes.some((element) => {
          const note = asStandInNote(element);
          return note !== null && note.id === input.id && note.title === input.title && note.body === input.body;
        });
        if (!current) return "gone" as const;
        const stored = await readStandInList(path, NOTE_PARTS_KEY);
        const createdAt = new Date().toISOString();
        const next = [
          ...stored.filter((element) => asStandInPartNoteId(element) !== input.id),
          ...input.parts.map((part) => ({
            noteId: input.id,
            ordinal: part.ordinal,
            headingPath: part.headingPath,
            content: part.content,
            noteHash: input.hash,
            model: input.model,
            dimensions: input.dimensions,
            embedding: part.embedding,
            createdAt,
          })),
        ];
        await writeStandInList(path, NOTE_PARTS_KEY, next);
        return "written" as const;
      });
    }
    return clientFor(setting).begin(async (tx) => {
      const found = await tx.unsafe(NOTE_PARTS_GUARD_SQL, [input.id, input.title, input.body]);
      if (found.length === 0) return "gone" as const;
      await tx.unsafe(NOTE_PARTS_DELETE_SQL, [input.id]);
      await tx.unsafe(NOTE_PARTS_INSERT_SQL, [
        input.id,
        input.hash,
        input.model,
        input.dimensions,
        JSON.stringify(
          input.parts.map((part) => ({
            ordinal: part.ordinal,
            headingPath: part.headingPath,
            content: part.content,
            embedding: part.embedding,
          })),
        ),
      ]);
      return "written" as const;
    });
  });
}
