import "server-only";
import { LIST_ID_PATTERN } from "@/lib/admin/list";
import { applyMove } from "@/lib/admin/taskMove";
import { isTaskPriority, type Task } from "@/lib/admin/tasks";
import { hasOnlyKeys, isObject } from "@/lib/admin/wire";
import { clientFor, runTasks, standInWriteQueue } from "@/lib/server/database";
import { readStandInList, writeStandInList } from "@/lib/server/standin";
import { TASKS_MOVE_COLUMN_SQL, TASKS_MOVE_READ_SQL, TASKS_MOVE_WRITE_SQL } from "@/lib/server/taskSql";

// The owner's move of one task: its column and its place. Writes only column_id and position.

export type TaskMoveService = {
  move(body: unknown): Promise<{ tasks: Task[] } | { problem: "invalid" | "not-found" | "column-not-found" }>;
};

function isTask(value: unknown): value is Task {
  return (
    isObject(value) &&
    typeof value.id === "string" &&
    typeof value.columnId === "string" &&
    typeof value.title === "string" &&
    typeof value.description === "string" &&
    isTaskPriority(value.priority) &&
    (value.dueDate === null || typeof value.dueDate === "string")
  );
}

function isId(value: unknown): value is string {
  return typeof value === "string" && LIST_ID_PATTERN.test(value);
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
            const tasks = (await readStandInList(path, "tasks")).filter(isTask);
            const columns = await readStandInList(path, "task_columns");
            if (!tasks.some((task) => task.id === id)) return { problem: "not-found" as const };
            if (!columns.some((column) => isObject(column) && column.id === columnId)) {
              return { problem: "column-not-found" as const };
            }
            const result = applyMove(tasks, wanted);
            if (!result.ok) return { problem: "invalid" as const };
            if (result.changed) await writeStandInList(path, "tasks", result.tasks);
            return { tasks: result.tasks };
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
          }));
          if (!tasks.some((task) => task.id === id)) return { problem: "not-found" as const };
          const found = await tx.unsafe<{ id: string }[]>(TASKS_MOVE_COLUMN_SQL, [columnId]);
          if (found.length === 0) return { problem: "column-not-found" as const };
          const result = applyMove(tasks, wanted);
          if (!result.ok) return { problem: "invalid" as const };
          if (result.changed) {
            await tx.unsafe(TASKS_MOVE_WRITE_SQL, [
              result.tasks.map((task) => task.id),
              result.tasks.map((task) => task.columnId),
              result.tasks.map((_, i) => String(i + 1)),
            ]);
          }
          return { tasks: result.tasks };
        });
      });
    },
  };
}
