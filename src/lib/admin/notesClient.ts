import type { Note, NoteContent, NoteSummary } from "@/lib/admin/notes";

export type NotesStore = {
  list(): Promise<NoteSummary[]>;
  get(id: string): Promise<Note>;
  add(content: NoteContent): Promise<string>;
  update(id: string, content: NoteContent): Promise<void>;
  remove(id: string): Promise<void>;
};

const DEFAULT_URL = "/api/admin/study-notes/";
const FAILED = "The request failed.";
const TIMEOUT_MS = 15000;

function failure(): Error {
  return new Error(FAILED);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function send(url: string, method: string, body?: unknown): Promise<unknown> {
  const init: RequestInit = {
    method,
    cache: "no-store",
    signal: AbortSignal.timeout(TIMEOUT_MS),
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
          typeof item.course !== "string"
        ) {
          throw failure();
        }
        notes.push({ id: item.id, title: item.title, course: item.course });
      }
      return notes;
    },
    async get(id) {
      const body = await send(withId(id), "GET");
      const note = isObject(body) ? body.note : undefined;
      if (
        !isObject(note) ||
        typeof note.id !== "string" ||
        typeof note.title !== "string" ||
        typeof note.course !== "string" ||
        typeof note.text !== "string"
      ) {
        throw failure();
      }
      return { id: note.id, title: note.title, course: note.course, text: note.text };
    },
    async add(content) {
      const body = await send(url, "POST", { note: content });
      if (!isObject(body) || typeof body.id !== "string") throw failure();
      return body.id;
    },
    async update(id, content) {
      const body = await send(withId(id), "PUT", { note: content });
      if (!isObject(body) || body.updated !== true) throw failure();
    },
    async remove(id) {
      const body = await send(withId(id), "DELETE");
      if (!isObject(body) || body.deleted !== true) throw failure();
    },
  };
}
