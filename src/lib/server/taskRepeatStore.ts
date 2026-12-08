import "server-only";
import { randomUUID } from "node:crypto";
import { isActiveRepeat, nextDueDate, readStoredRepeat, type ActiveRepeat, type TaskRepeat } from "@/lib/admin/taskRepeat";
import type { Task } from "@/lib/admin/tasks";
import { isObject } from "@/lib/admin/wire";
import { clientFor, runTasks } from "@/lib/server/database";
import { readStandInList, writeStandInList } from "@/lib/server/standin";
import {
  TASKS_COPY_COLUMN_SQL,
  TASKS_COPY_INSERT_SQL,
  TASKS_COPY_ITEMS_SQL,
  TASKS_COPY_LINKS_SQL,
  TASKS_COPY_REPEAT_SQL,
  TASKS_COPY_TAGS_SQL,
  TASKS_REPEAT_DONE_SQL,
  TASKS_REPEAT_LIST_SQL,
  TASKS_REPEAT_READ_SQL,
  TASKS_REPEAT_SET_SQL,
} from "@/lib/server/taskSql";

// The tasks that repeat: the read of the choices saved with the tasks.

export type RepeatRow = { taskId: string; period: ActiveRepeat };

export type TaskRepeatService = {
  list(): Promise<RepeatRow[]>;
};

const REPEATS_KEY = "task_repeats";

// What the transaction object of a database `begin` offers; this module never imports the database driver.
export type RepeatTx = { unsafe(text: string, params?: unknown[]): Promise<unknown[]> };

// Saves the choice of a task in the stand-in file; a new element has copied false, an existing one keeps its flag.
export async function standInSetRepeat(path: string, taskId: string, period: TaskRepeat): Promise<void> {
  const list = await readStandInList(path, REPEATS_KEY);
  let found = false;
  const next = list.map((element) => {
    const stored = readStoredRepeat(element);
    if (stored !== null && stored.taskId === taskId) {
      found = true;
      return { taskId, period, copied: stored.copied };
    }
    return element;
  });
  if (!found) next.push({ taskId, period, copied: false });
  await writeStandInList(path, REPEATS_KEY, next);
}

export async function pgSetRepeat(tx: RepeatTx, taskId: string, period: TaskRepeat): Promise<void> {
  await tx.unsafe(TASKS_REPEAT_SET_SQL, [taskId, period]);
}

// Makes the copy of a task that repeats, in the stand-in file. Writes every list but `tasks`, which the caller writes last.
export async function standInMakeCopy(path: string, source: Task, doneColumnId: string, day: string): Promise<Task | null> {
  const repeats = await readStandInList(path, REPEATS_KEY);
  const mine = repeats.map(readStoredRepeat).find((row) => row !== null && row.taskId === source.id);
  if (mine === undefined || mine === null || !isActiveRepeat(mine.period) || mine.copied) return null;
  const period: ActiveRepeat = mine.period;
  const columns = await readStandInList(path, "task_columns");
  const target = columns.find((column) => isObject(column) && typeof column.id === "string" && column.id !== doneColumnId);
  if (target === undefined || !isObject(target) || typeof target.id !== "string") return null;
  const items = await readStandInList(path, "task_checklist_items");
  const links = await readStandInList(path, "task_tag_links");

  const copy: Task = {
    id: randomUUID(),
    columnId: target.id,
    title: source.title,
    description: source.description,
    priority: source.priority,
    dueDate: nextDueDate(source.dueDate, day, period),
    points: source.points,
    finishedOn: null,
  };

  const nextRepeats = repeats.map((element) => {
    const stored = readStoredRepeat(element);
    return stored !== null && stored.taskId === source.id ? { taskId: source.id, period: "none", copied: true } : element;
  });
  nextRepeats.push({ taskId: copy.id, period, copied: false });
  await writeStandInList(path, REPEATS_KEY, nextRepeats);

  const ownItems = items.filter((item) => isObject(item) && item.taskId === source.id);
  if (ownItems.length > 0) {
    const copies = ownItems.map((item) => ({
      id: randomUUID(),
      taskId: copy.id,
      text: (item as { text?: unknown }).text,
      done: false,
    }));
    await writeStandInList(path, "task_checklist_items", [...items, ...copies]);
  }
  const ownLinks = links.filter((link) => isObject(link) && link.taskId === source.id);
  if (ownLinks.length > 0) {
    const copies = ownLinks.map((link) => ({ taskId: copy.id, tagId: (link as { tagId?: unknown }).tagId }));
    await writeStandInList(path, "task_tag_links", [...links, ...copies]);
  }
  const noteLinks = await readStandInList(path, "task_links");
  const ownNoteLinks = noteLinks.filter((row) => isObject(row) && row.taskId === source.id);
  if (ownNoteLinks.length > 0) {
    const copies = ownNoteLinks.map((row) => {
      const stored = row as { kind?: unknown; targetId?: unknown; title?: unknown };
      return { id: randomUUID(), taskId: copy.id, kind: stored.kind, targetId: stored.targetId, title: stored.title };
    });
    await writeStandInList(path, "task_links", [...noteLinks, ...copies]);
  }
  return copy;
}

// Makes the copy inside the caller's transaction. Never catches: a failure rolls the caller's transaction back.
export async function pgMakeCopy(tx: RepeatTx, source: Task, doneColumnId: string, day: string): Promise<Task | null> {
  const rows = (await tx.unsafe(TASKS_REPEAT_READ_SQL, [source.id])) as Array<{ period: string; copied: boolean }>;
  if (rows.length === 0 || !isActiveRepeat(rows[0].period) || rows[0].copied) return null;
  const period: ActiveRepeat = rows[0].period;
  const columns = (await tx.unsafe(TASKS_COPY_COLUMN_SQL, [doneColumnId])) as Array<{ id: string }>;
  if (columns.length === 0) return null;
  const newId = randomUUID();
  const inserted = (await tx.unsafe(TASKS_COPY_INSERT_SQL, [
    source.id,
    newId,
    columns[0].id,
    nextDueDate(source.dueDate, day, period),
  ])) as Task[];
  await tx.unsafe(TASKS_COPY_TAGS_SQL, [source.id, newId]);
  await tx.unsafe(TASKS_COPY_ITEMS_SQL, [source.id, newId]);
  await tx.unsafe(TASKS_COPY_LINKS_SQL, [source.id, newId]);
  await tx.unsafe(TASKS_COPY_REPEAT_SQL, [newId, period]);
  await tx.unsafe(TASKS_REPEAT_DONE_SQL, [source.id]);
  const row = inserted[0];
  return {
    id: row.id,
    columnId: row.columnId,
    title: row.title,
    description: row.description,
    priority: row.priority,
    dueDate: row.dueDate,
    points: row.points,
    finishedOn: row.finishedOn,
  };
}

export function createTaskRepeatService(): TaskRepeatService {
  return {
    async list() {
      return runTasks("read", async (setting, path) => {
        if (path !== null) {
          const rows: RepeatRow[] = [];
          for (const element of await readStandInList(path, REPEATS_KEY)) {
            const stored = readStoredRepeat(element);
            if (stored !== null && isActiveRepeat(stored.period)) rows.push({ taskId: stored.taskId, period: stored.period });
          }
          return rows;
        }
        const found = await clientFor(setting).unsafe<Array<{ taskId: string; period: string }>>(TASKS_REPEAT_LIST_SQL);
        const rows: RepeatRow[] = [];
        for (const row of found) {
          if (isActiveRepeat(row.period)) rows.push({ taskId: row.taskId, period: row.period });
        }
        return rows;
      });
    },
  };
}
