import "server-only";
import { randomUUID } from "node:crypto";
import { LIST_ID_PATTERN } from "@/lib/admin/list";
import {
  NOTE_LIMIT,
  checkNoteText,
  singaporeDay,
  type NoteProblem,
  type NoteTextProblem,
  type TaskNote,
} from "@/lib/admin/taskNotes";
import { hasOnlyKeys, isObject } from "@/lib/admin/wire";
import { clientFor, runTaskNotes, standInWriteQueue } from "@/lib/server/database";
import { readStandInList, readStandInValue, writeStandInList } from "@/lib/server/standin";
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
const TASKS_KEY = "tasks";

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

function checkedId(id: unknown): string | null {
  return typeof id === "string" && LIST_ID_PATTERN.test(id) ? id : null;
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
  const serialise = standInWriteQueue();

  return {
    async list() {
      return runTaskNotes("read", async (setting, path) => {
        if (path !== null) return newestFirst(standInNotes(await readStandInList(path, NOTES_KEY)));
        const rows = await clientFor(setting).unsafe<TaskNote[]>(NOTES_LIST_SQL);
        return [...rows].map(shown);
      });
    },

    async add(body) {
      if (!isObject(body) || !hasOnlyKeys(body, ["taskId", "text"])) return { problem: "invalid" };
      const taskId = checkedId(body.taskId);
      if (taskId === null || typeof body.text !== "string") return { problem: "invalid" };
      const checked = checkNoteText(body.text);
      if (!checked.ok) return { problem: checked.problem };
      const text = checked.text;
      return runTaskNotes("write", async (setting, path) => {
        const id = randomUUID();
        if (path !== null) {
          return serialise(async () => {
            const tasks = await readStandInList(path, TASKS_KEY);
            if (!tasks.some((task) => isObject(task) && task.id === taskId)) return { problem: "not-found" as const };
            const stored = standInNotes(await readStandInList(path, NOTES_KEY));
            if (stored.filter((note) => note.taskId === taskId).length >= NOTE_LIMIT) {
              return { problem: "too-many" as const };
            }
            const date = singaporeDay(await standInClock(path));
            const note: TaskNote = { id, taskId, text, date, edited: false };
            await writeStandInList(path, NOTES_KEY, [...stored, note]);
            return { note };
          });
        }
        const date = singaporeDay(new Date());
        return clientFor(setting).begin(async (tx) => {
          const task = await tx.unsafe<{ id: string }[]>(NOTE_TASK_LOCK_SQL, [taskId]);
          if (task.length === 0) return { problem: "not-found" as const };
          const counted = await tx.unsafe<{ count: number }[]>(NOTES_COUNT_SQL, [taskId]);
          if (Number(counted[0]?.count ?? 0) >= NOTE_LIMIT) return { problem: "too-many" as const };
          const rows = await tx.unsafe<TaskNote[]>(NOTE_INSERT_SQL, [id, taskId, text, date]);
          return { note: shown(rows[0]) };
        });
      });
    },

    async change(id, body) {
      const noteId = checkedId(id);
      if (noteId === null || !isObject(body) || !hasOnlyKeys(body, ["text"]) || typeof body.text !== "string") {
        return { problem: "invalid" };
      }
      const checked = checkNoteText(body.text);
      if (!checked.ok) return { problem: checked.problem };
      const text = checked.text;
      return runTaskNotes("write", async (setting, path) => {
        if (path !== null) {
          return serialise(async () => {
            const stored = standInNotes(await readStandInList(path, NOTES_KEY));
            const current = stored.find((note) => note.id === noteId);
            if (current === undefined) return { problem: "not-found" as const };
            const note: TaskNote = { ...current, text, edited: current.edited || current.text !== text };
            await writeStandInList(
              path,
              NOTES_KEY,
              stored.map((entry) => (entry.id === noteId ? note : entry)),
            );
            return { note };
          });
        }
        const rows = await clientFor(setting).unsafe<TaskNote[]>(NOTE_UPDATE_SQL, [noteId, text]);
        if (rows.length === 0) return { problem: "not-found" as const };
        return { note: shown(rows[0]) };
      });
    },

    async remove(id) {
      const noteId = checkedId(id);
      if (noteId === null) return "invalid";
      return runTaskNotes("write", async (setting, path) => {
        if (path !== null) {
          return serialise(async () => {
            const stored = standInNotes(await readStandInList(path, NOTES_KEY));
            if (!stored.some((note) => note.id === noteId)) return "not-found" as const;
            await writeStandInList(
              path,
              NOTES_KEY,
              stored.filter((note) => note.id !== noteId),
            );
            return "deleted" as const;
          });
        }
        const rows = await clientFor(setting).unsafe<{ id: string }[]>(NOTE_DELETE_SQL, [noteId]);
        return rows.length > 0 ? ("deleted" as const) : ("not-found" as const);
      });
    },
  };
}
