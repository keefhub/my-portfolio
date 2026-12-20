import "server-only";
import { LIST_ID_PATTERN } from "@/lib/admin/list";
import { checkNote, noteShape, type Note, type NoteContent, type NoteSummary } from "@/lib/admin/notes";
import { isTopicProblem, type TopicProblem } from "@/lib/admin/noteTopics";
import {
  deleteNoteRecord,
  insertNoteRecord,
  readNoteRecord,
  readNoteSummaries,
  updateNoteRecord,
} from "@/lib/server/noteDatabase";

export type NoteService = {
  list(): Promise<NoteSummary[]>;
  get(id: unknown): Promise<Note | "invalid" | "not-found">;
  add(body: unknown): Promise<{ ok: true; id: string } | { ok: false; problem?: TopicProblem }>;
  update(id: unknown, body: unknown): Promise<"updated" | "not-found" | "invalid" | { problem: TopicProblem }>;
  remove(id: unknown): Promise<"deleted" | "not-found" | "invalid" | { problem: TopicProblem }>;
};

function validId(value: unknown): value is string {
  return typeof value === "string" && LIST_ID_PATTERN.test(value);
}

function checkedContent(body: unknown): NoteContent | null {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return null;
  const shaped = noteShape((body as Record<string, unknown>).note);
  if (shaped === null) return null;
  const checked = checkNote(shaped);
  return checked.ok ? checked.content : null;
}

export function createNoteService(): NoteService {
  return {
    async list() {
      return readNoteSummaries();
    },

    async get(id) {
      if (!validId(id)) return "invalid";
      const record = await readNoteRecord(id);
      if (record === null) return "not-found";
      return { id: record.id, title: record.title, course: record.course, text: record.body, parentId: record.parentId };
    },

    async add(body) {
      const content = checkedContent(body);
      if (content === null) return { ok: false };
      const parentId = (body as Record<string, unknown>).parentId;
      if (parentId !== undefined && parentId !== null && !validId(parentId)) return { ok: false };
      const id = crypto.randomUUID();
      const problem = await insertNoteRecord(
        { id, title: content.title, course: content.course, body: content.text },
        parentId ?? null,
      );
      return problem === null ? { ok: true, id } : { ok: false, problem };
    },

    async update(id, body) {
      if (!validId(id)) return "invalid";
      const content = checkedContent(body);
      if (content === null) return "invalid";
      const record = { id, title: content.title, course: content.course, body: content.text };
      if ((await readNoteRecord(id)) === null) return "not-found";
      const sent = body as Record<string, unknown>;
      if (!("parentId" in sent)) {
        return (await updateNoteRecord(record)) ? "updated" : "not-found";
      }
      const parentId = sent.parentId;
      if (parentId !== null && !validId(parentId)) return "invalid";
      const result = await updateNoteRecord(record, { parentId });
      if (isTopicProblem(result)) return { problem: result };
      return result ? "updated" : "not-found";
    },

    async remove(id) {
      if (!validId(id)) return "invalid";
      const deleted = await deleteNoteRecord(id);
      if (isTopicProblem(deleted)) return { problem: deleted };
      return deleted ? "deleted" : "not-found";
    },
  };
}
