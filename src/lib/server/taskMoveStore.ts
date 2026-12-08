import "server-only";
import { LIST_ID_PATTERN } from "@/lib/admin/list";
import { applyMove } from "@/lib/admin/taskMove";
import { readStoredTask, type Task } from "@/lib/admin/tasks";
import { hasOnlyKeys, isObject } from "@/lib/admin/wire";
import { clientFor, runTasks, standInWriteQueue } from "@/lib/server/database";
import { readStandInList, writeStandInList } from "@/lib/server/standin";
import { finishDay, standInDoneColumnId } from "@/lib/server/taskFinish";
import { pgMakeCopy, standInMakeCopy, type RepeatTx } from "@/lib/server/taskRepeatStore";
import {
  TASKS_DONE_READ_SQL,
  TASKS_MOVE_COLUMN_SQL,
  TASKS_MOVE_FINISH_SQL,
  TASKS_MOVE_READ_SQL,
  TASKS_MOVE_WRITE_SQL,
} from "@/lib/server/taskSql";

// The owner's move of one task: its column and its place. Writes only column_id and position.

export type TaskMoveService = {
  move(body: unknown): Promise<{ tasks: Task[] } | { problem: "invalid" | "not-found" | "column-not-found" }>;
};

function isId(value: unknown): value is string {
  return typeof value === "string" && LIST_ID_PATTERN.test(value);
}

// The moved task's finish date: kept when it stays in the done column and has one, the day when it enters, null otherwise.
function finishedAfter(before: Task, destination: string, doneId: string | null, day: string): string | null {
  if (doneId === null || destination !== doneId) return null;
  return before.columnId === destination && before.finishedOn !== null ? before.finishedOn : day;
}

export function createTaskMoveService(): TaskMoveService {
  const serialise = standInWriteQueue();

  return {
    async move(body) {
      if (!isObject(body) || !hasOnlyKeys(body, ["id", "columnId", "index"])) return { problem: "invalid" };
      const { id, columnId, index } = body;
      if (!isId(id) || !isId(columnId)) return { problem: "invalid" };
      if (index !== null && typeof index !== "number") return { problem: "invalid" };
      const wanted = { id, columnId, index };

      return runTasks("write", async (setting, path) => {
        if (path !== null) {
          return serialise(async () => {
            const tasks: Task[] = [];
            for (const element of await readStandInList(path, "tasks")) {
              const task = readStoredTask(element);
              if (task !== null) tasks.push(task);
            }
            const columns = await readStandInList(path, "task_columns");
            if (!tasks.some((task) => task.id === id)) return { problem: "not-found" as const };
            if (!columns.some((column) => isObject(column) && column.id === columnId)) {
              return { problem: "column-not-found" as const };
            }
            const result = applyMove(tasks, wanted);
            if (!result.ok) return { problem: "invalid" as const };
            const before = tasks.find((task) => task.id === id) as Task;
            const doneId = await standInDoneColumnId(path);
            const day = await finishDay(path);
            const finishedOn = finishedAfter(before, columnId, doneId, day);
            const next = result.tasks.map((task) => (task.id === id ? { ...task, finishedOn } : task));
            const entering = doneId !== null && columnId === doneId && before.columnId !== doneId;
            const copy = entering ? await standInMakeCopy(path, before, doneId, day) : null;
            if (copy !== null) {
              await writeStandInList(path, "tasks", [...next, copy]);
              return { tasks: [...next, copy] };
            }
            if (result.changed || finishedOn !== before.finishedOn) await writeStandInList(path, "tasks", next);
            return { tasks: next };
          });
        }
        return clientFor(setting).begin(async (tx) => {
          const rows = await tx.unsafe<Task[]>(TASKS_MOVE_READ_SQL);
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
          if (!tasks.some((task) => task.id === id)) return { problem: "not-found" as const };
          const found = await tx.unsafe<{ id: string }[]>(TASKS_MOVE_COLUMN_SQL, [columnId]);
          if (found.length === 0) return { problem: "column-not-found" as const };
          const result = applyMove(tasks, wanted);
          if (!result.ok) return { problem: "invalid" as const };
          const before = tasks.find((task) => task.id === id) as Task;
          const doneRows = await tx.unsafe<{ doneColumnId: string | null }[]>(TASKS_DONE_READ_SQL);
          const doneId = doneRows.length > 0 ? doneRows[0].doneColumnId : null;
          const day = await finishDay(null);
          const finishedOn = finishedAfter(before, columnId, doneId, day);
          const next = result.tasks.map((task) => (task.id === id ? { ...task, finishedOn } : task));
          if (result.changed) {
            await tx.unsafe(TASKS_MOVE_WRITE_SQL, [
              result.tasks.map((task) => task.id),
              result.tasks.map((task) => task.columnId),
              result.tasks.map((_, i) => String(i + 1)),
            ]);
          }
          if (finishedOn !== before.finishedOn) await tx.unsafe(TASKS_MOVE_FINISH_SQL, [id, finishedOn]);
          if (doneId !== null && columnId === doneId && before.columnId !== doneId) {
            const repeatTx: RepeatTx = { unsafe: (text, params) => tx.unsafe(text, params as never) as Promise<unknown[]> };
            const copy = await pgMakeCopy(repeatTx, before, doneId, day);
            if (copy !== null) return { tasks: [...next, copy] };
          }
          return { tasks: next };
        });
      });
    },
  };
}
