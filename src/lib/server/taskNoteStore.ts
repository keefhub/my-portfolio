import "server-only";
import {
  NOTE_LIMIT,
  checkNoteText,
  singaporeDay,
  type NoteProblem,
  type NoteTextProblem,
  type TaskNote,
} from "@/lib/admin/taskNotes";
import { hasOnlyKeys, isObject } from "@/lib/admin/wire";
import { runTaskNotes } from "@/lib/server/taskRunners";
import { readStandInValue } from "@/lib/server/standin";
import { checkedChildId, createTaskChildService } from "@/lib/server/taskChildService";
import {
  NOTE_DELETE_SQL,
  NOTE_INSERT_SQL,
  NOTE_TASK_LOCK_SQL,
  NOTE_UPDATE_SQL,
  NOTES_COUNT_SQL,
  NOTES_LIST_SQL,
} from "@/lib/server/taskNoteSql";

// The owner's dated task notes. Talks only to the database.

export type TaskNoteService = {
  list(): Promise<TaskNote[]>;
  add(body: unknown): Promise<{ note: TaskNote } | { problem: NoteProblem | "invalid" | "not-found" }>;
  change(
    id: unknown,
    body: unknown,
  ): Promise<{ note: TaskNote } | { problem: NoteTextProblem | "invalid" | "not-found" }>;
  remove(id: unknown): Promise<"deleted" | "invalid" | "not-found">;
};

const NOTES_KEY = "task_notes";

function standInNotes(stored: unknown[]): TaskNote[] {
  const notes: TaskNote[] = [];
  for (const element of stored) {
    if (!isObject(element)) continue;
    const { id, taskId, text, date, edited } = element;
    if (
      typeof id === "string" &&
      typeof taskId === "string" &&
      typeof text === "string" &&
      typeof date === "string" &&
      typeof edited === "boolean"
    ) {
      notes.push({ id, taskId, text, date, edited });
    }
  }
  return notes;
}

function shown(row: TaskNote): TaskNote {
  return { id: row.id, taskId: row.taskId, text: row.text, date: row.date, edited: row.edited };
}

// Newest first: the stored order reversed, then a stable sort by date descending.
function newestFirst(notes: TaskNote[]): TaskNote[] {
  return [...notes].reverse().sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

async function standInClock(path: string): Promise<Date> {
  const value = await readStandInValue(path, "taskNotesNow");
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return new Date(parsed);
  }
  return new Date();
}

export function createTaskNoteService(): TaskNoteService {
  const children = createTaskChildService<TaskNote>({
    run: runTaskNotes,
    key: NOTES_KEY,
    limit: NOTE_LIMIT,
    fromStored: standInNotes,
    order: newestFirst,
    show: shown,
    listSql: NOTES_LIST_SQL,
    lockSql: NOTE_TASK_LOCK_SQL,
    countSql: NOTES_COUNT_SQL,
    deleteSql: NOTE_DELETE_SQL,
  });

  return {
    list: () => children.list(),

    async add(body) {
      if (!isObject(body) || !hasOnlyKeys(body, ["taskId", "text"])) return { problem: "invalid" };
      const taskId = checkedChildId(body.taskId);
      if (taskId === null || typeof body.text !== "string") return { problem: "invalid" };
      const checked = checkNoteText(body.text);
      if (!checked.ok) return { problem: checked.problem };
      const text = checked.text;
      const date = singaporeDay(new Date());
      const added = await children.add(taskId, {
        standIn: async (id, path) => ({ id, taskId, text, date: singaporeDay(await standInClock(path)), edited: false }),
        sql: NOTE_INSERT_SQL,
        params: (id) => [id, taskId, text, date],
      });
      return "row" in added ? { note: added.row } : added;
    },

    async change(id, body) {
      const noteId = checkedChildId(id);
      if (noteId === null || !isObject(body) || !hasOnlyKeys(body, ["text"]) || typeof body.text !== "string") {
        return { problem: "invalid" };
      }
      const checked = checkNoteText(body.text);
      if (!checked.ok) return { problem: checked.problem };
      const text = checked.text;
      const changed = await children.change(noteId, {
        standIn: (current) => ({ ...current, text, edited: current.edited || current.text !== text }),
        sql: NOTE_UPDATE_SQL,
        params: [noteId, text],
      });
      return "row" in changed ? { note: changed.row } : changed;
    },

    async remove(id) {
      const noteId = checkedChildId(id);
      if (noteId === null) return "invalid";
      return children.remove(noteId);
    },
  };
}
