import "server-only";
import { LIST_ID_PATTERN } from "@/lib/admin/list";
import { readStoredTask, type Task } from "@/lib/admin/tasks";
import { hasOnlyKeys, isObject } from "@/lib/admin/wire";
import { clientFor, standInWriteQueue } from "@/lib/server/database";
import { runTasks } from "@/lib/server/taskRunners";
import { readStandInList, readStandInValue, writeStandInList, writeStandInValue } from "@/lib/server/standin";
import { finishDay, standInDoneColumnId } from "@/lib/server/taskFinish";
import {
  TASKS_DONE_DECIDE_SQL,
  TASKS_DONE_FINISH_SQL,
  TASKS_DONE_LOCK_SQL,
  TASKS_DONE_READ_SQL,
  TASKS_DONE_SET_SQL,
  TASKS_DONE_UNFINISH_SQL,
  TASKS_LIST_SQL,
  TASKS_MOVE_COLUMN_SQL,
} from "@/lib/server/taskSql";

// The done column of the board: the starting default, the read, and the mark or clear with the finish dates.

export type DoneColumnService = {
  get(): Promise<{ doneColumnId: string | null }>;
  set(body: unknown): Promise<{ doneColumnId: string | null; tasks: Task[] } | { problem: "invalid" | "column-not-found" }>;
};

const MARK_KEY = "task_done_column";
const DECIDED_KEY = "task_done_decided";

async function readTasks(path: string): Promise<Task[]> {
  const tasks: Task[] = [];
  for (const element of await readStandInList(path, "tasks")) {
    const task = readStoredTask(element);
    if (task !== null) tasks.push(task);
  }
  return tasks;
}

export function createTaskDoneColumnService(): DoneColumnService {
  const serialise = standInWriteQueue();

  return {
    async get() {
      return runTasks("write", async (setting, path) => {
        if (path !== null) {
          return serialise(async () => {
            if ((await readStandInValue(path, "task_board_seeded")) !== true) return { doneColumnId: null };
            if ((await readStandInValue(path, DECIDED_KEY)) !== true) {
              let mark = await standInDoneColumnId(path);
              if (mark === null) {
                const columns = await readStandInList(path, "task_columns");
                const found = columns.find((column) => isObject(column) && column.key === "done");
                if (found !== undefined && isObject(found) && typeof found.id === "string") mark = found.id;
              }
              if (mark !== null) {
                const day = await finishDay(path);
                const tasks = await readTasks(path);
                let changed = false;
                const next = tasks.map((task) => {
                  if (task.columnId === mark && task.finishedOn === null) {
                    changed = true;
                    return { ...task, finishedOn: day };
                  }
                  return task;
                });
                if (changed) await writeStandInList(path, "tasks", next);
                await writeStandInValue(path, MARK_KEY, mark);
              }
              await writeStandInValue(path, DECIDED_KEY, true);
            }
            return { doneColumnId: await standInDoneColumnId(path) };
          });
        }
        const client = clientFor(setting);
        await client.unsafe(TASKS_DONE_DECIDE_SQL, [await finishDay(null)]);
        const rows = await client.unsafe<{ doneColumnId: string | null }[]>(TASKS_DONE_READ_SQL);
        return { doneColumnId: rows.length === 0 ? null : rows[0].doneColumnId };
      });
    },

    async set(body) {
      if (!isObject(body) || !hasOnlyKeys(body, ["columnId"])) return { problem: "invalid" };
      const { columnId } = body;
      if (columnId !== null && !(typeof columnId === "string" && LIST_ID_PATTERN.test(columnId))) {
        return { problem: "invalid" };
      }
      const wanted: string | null = columnId;

      return runTasks("write", async (setting, path) => {
        if (path !== null) {
          return serialise(async () => {
            if ((await readStandInValue(path, "task_board_seeded")) !== true) {
              return wanted === null ? { doneColumnId: null, tasks: [] } : { problem: "column-not-found" as const };
            }
            const columns = await readStandInList(path, "task_columns");
            if (wanted !== null && !columns.some((column) => isObject(column) && column.id === wanted)) {
              return { problem: "column-not-found" as const };
            }
            const day = wanted === null ? null : await finishDay(path);
            await writeStandInValue(path, MARK_KEY, wanted);
            await writeStandInValue(path, DECIDED_KEY, true);
            const tasks = await readTasks(path);
            let changed = false;
            const next = tasks.map((task) => {
              if (task.columnId !== wanted) {
                if (task.finishedOn === null) return task;
                changed = true;
                return { ...task, finishedOn: null };
              }
              if (task.finishedOn === null && day !== null) {
                changed = true;
                return { ...task, finishedOn: day };
              }
              return task;
            });
            if (changed) await writeStandInList(path, "tasks", next);
            return { doneColumnId: wanted, tasks: next };
          });
        }
        const day = wanted === null ? null : await finishDay(null);
        return clientFor(setting).begin(async (tx) => {
          const board = await tx.unsafe<{ doneColumnId: string | null }[]>(TASKS_DONE_LOCK_SQL);
          if (board.length === 0) {
            return wanted === null ? { doneColumnId: null, tasks: [] } : { problem: "column-not-found" as const };
          }
          if (wanted !== null) {
            const found = await tx.unsafe<{ id: string }[]>(TASKS_MOVE_COLUMN_SQL, [wanted]);
            if (found.length === 0) return { problem: "column-not-found" as const };
          }
          await tx.unsafe(TASKS_DONE_SET_SQL, [wanted]);
          await tx.unsafe(TASKS_DONE_UNFINISH_SQL, [wanted]);
          if (wanted !== null) await tx.unsafe(TASKS_DONE_FINISH_SQL, [wanted, day]);
          const rows = await tx.unsafe<Task[]>(TASKS_LIST_SQL);
          const tasks: Task[] = [...rows].map((row) => ({
            id: row.id,
            columnId: row.columnId,
            title: row.title,
            description: row.description,
            priority: row.priority,
            dueDate: row.dueDate,
            points: row.points,
            finishedOn: row.finishedOn,
          }));
          return { doneColumnId: wanted, tasks };
        });
      });
    },
  };
}
