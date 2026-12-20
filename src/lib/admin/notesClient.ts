import type { Note, NoteContent, NoteSummary } from "@/lib/admin/notes";
import type { NoteSearchState, RebuildOutcome, SetUpOutcome } from "@/lib/admin/noteSearch";
import { isTopicProblem, type TopicProblem } from "@/lib/admin/noteTopics";
import { StoreError } from "@/lib/admin/storeErrors";

export type NotesStore = {
  list(): Promise<NoteSummary[]>;
  get(id: string): Promise<Note>;
  add(content: NoteContent, parentId?: string | null): Promise<string>;
  update(id: string, content: NoteContent, parentId?: string | null): Promise<void>;
  remove(id: string, subTopics?: number): Promise<void>;
};

const DEFAULT_URL = "/api/admin/study-notes/";
const FAILED = "The request failed.";
const TIMEOUT_MS = 15000;
const SEARCH_URL = "/api/admin/study-notes/searching/";
const STATES_TIMEOUT_MS = 15000;
const SET_UP_TIMEOUT_MS = 60000;
const REBUILD_TIMEOUT_MS = 65000;

function failure(): Error {
  return new Error(FAILED);
}

/** The route answered 404: the note is not there any more. */
export class NoteGoneError extends StoreError {
  constructor() {
    super("NoteGoneError", FAILED);
  }
}

/** The route refused the placement of a note under a main topic (409 with a problem code). */
export class NoteTopicError extends StoreError {
  readonly problem: TopicProblem;

  constructor(problem: TopicProblem) {
    super("ListConflictError", FAILED);
    this.problem = problem;
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function send(
  url: string,
  method: string,
  body?: unknown,
  timeoutMs: number = TIMEOUT_MS,
  notFound?: () => Error,
): Promise<unknown> {
  const init: RequestInit = {
    method,
    cache: "no-store",
    signal: AbortSignal.timeout(timeoutMs),
  };
  if (body !== undefined) {
    init.headers = { "content-type": "application/json" };
    init.body = JSON.stringify(body);
  }
  let response: Response;
  try {
    response = await fetch(url, init);
  } catch {
    throw failure();
  }
  if (response.status === 404 && notFound !== undefined) throw notFound();
  if (response.status === 409) {
    let refused: unknown;
    try {
      refused = await response.json();
    } catch {
      throw failure();
    }
    if (isObject(refused) && isTopicProblem(refused.error)) throw new NoteTopicError(refused.error);
    throw failure();
  }
  if (response.status !== 200) throw failure();
  try {
    return await response.json();
  } catch {
    throw failure();
  }
}

export function createHttpNotesStore(url: string = DEFAULT_URL): NotesStore {
  const withId = (id: string): string => `${url}?id=${encodeURIComponent(id)}`;
  return {
    async list() {
      const body = await send(url, "GET");
      if (!isObject(body) || !Array.isArray(body.notes)) throw failure();
      const notes: NoteSummary[] = [];
      for (const item of body.notes as unknown[]) {
        if (
          !isObject(item) ||
          typeof item.id !== "string" ||
          typeof item.title !== "string" ||
          typeof item.course !== "string" ||
          !(item.parentId === null || typeof item.parentId === "string")
        ) {
          throw failure();
        }
        notes.push({ id: item.id, title: item.title, course: item.course, parentId: item.parentId });
      }
      return notes;
    },
    async get(id) {
      const body = await send(withId(id), "GET", undefined, TIMEOUT_MS, () => new NoteGoneError());
      const note = isObject(body) ? body.note : undefined;
      if (
        !isObject(note) ||
        typeof note.id !== "string" ||
        typeof note.title !== "string" ||
        typeof note.course !== "string" ||
        typeof note.text !== "string" ||
        !(note.parentId === null || typeof note.parentId === "string")
      ) {
        throw failure();
      }
      return { id: note.id, title: note.title, course: note.course, text: note.text, parentId: note.parentId };
    },
    async add(content, parentId) {
      const body = await send(url, "POST", parentId === undefined ? { note: content } : { note: content, parentId });
      if (!isObject(body) || typeof body.id !== "string") throw failure();
      return body.id;
    },
    async update(id, content, parentId) {
      const body = await send(withId(id), "PUT", parentId === undefined ? { note: content } : { note: content, parentId });
      if (!isObject(body) || body.updated !== true) throw failure();
    },
    async remove(id, subTopics) {
      const body = await send(subTopics !== undefined && subTopics > 0 ? `${withId(id)}&subTopics=${subTopics}` : withId(id), "DELETE");
      if (!isObject(body) || body.deleted !== true) throw failure();
    },
  };
}

export type SearchStore = {
  states(): Promise<NoteSearchState[]>;
  setUp(id: string): Promise<SetUpOutcome>;
  rebuild(): Promise<RebuildOutcome>;
};

function readStates(value: unknown): NoteSearchState[] {
  if (!Array.isArray(value)) throw failure();
  const states: NoteSearchState[] = [];
  for (const item of value as unknown[]) {
    if (!isObject(item) || typeof item.id !== "string" || typeof item.searchable !== "boolean") throw failure();
    states.push({ id: item.id, searchable: item.searchable });
  }
  return states;
}

export function createHttpSearchStore(url: string = SEARCH_URL): SearchStore {
  return {
    async states() {
      const body = await send(url, "GET", undefined, STATES_TIMEOUT_MS);
      if (!isObject(body)) throw failure();
      return readStates(body.states);
    },
    async setUp(id) {
      const body = await send(`${url}?id=${encodeURIComponent(id)}`, "POST", undefined, SET_UP_TIMEOUT_MS);
      if (!isObject(body)) throw failure();
      if (body.searchable === true) return { searchable: true };
      if (body.searchable === false && (body.cause === "not-set-up" || body.cause === "unreachable" || body.cause === "changed")) {
        return { searchable: false, cause: body.cause };
      }
      throw failure();
    },
    async rebuild() {
      const body = await send(url, "POST", undefined, REBUILD_TIMEOUT_MS);
      if (
        !isObject(body) ||
        typeof body.rebuilt !== "number" ||
        typeof body.failed !== "number" ||
        typeof body.complete !== "boolean"
      ) {
        throw failure();
      }
      const states = readStates(body.states);
      const outcome: RebuildOutcome = { rebuilt: body.rebuilt, failed: body.failed, complete: body.complete, states };
      if (body.cause !== undefined) {
        if (body.cause !== "not-set-up" && body.cause !== "unreachable") throw failure();
        outcome.cause = body.cause;
      }
      return outcome;
    },
  };
}
