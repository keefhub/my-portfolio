import "server-only";
import { randomUUID } from "node:crypto";
import { LIST_ID_PATTERN } from "@/lib/admin/list";
import { checkTaskValues, isTaskPriority, readStoredPoints, type Task, type TaskProblem, type TaskValues } from "@/lib/admin/tasks";
import { hasOnlyKeys, isObject } from "@/lib/admin/wire";
import { clientFor, runTasks, standInWriteQueue } from "@/lib/server/database";
import { readStandInList, writeStandInList } from "@/lib/server/standin";
import { TASKS_DELETE_SQL, TASKS_INSERT_SQL, TASKS_LIST_SQL, TASKS_UPDATE_SQL } from "@/lib/server/taskSql";

// The owner's tasks: list, add, change. Talks only to the database.

export type TaskService = {
  list(): Promise<Task[]>;
  add(body: unknown): Promise<{ task: Task } | { problem: TaskProblem | "invalid" | "column-not-found" }>;
  change(id: unknown, body: unknown): Promise<{ task: Task } | { problem: TaskProblem | "invalid" | "not-found" }>;
  remove(id: unknown): Promise<"deleted" | "invalid" | "not-found">;
};

const TASKS_KEY = "tasks";
const COLUMNS_KEY = "task_columns";

type StoredTask = Omit<Task, "points">;

function isTask(value: unknown): value is StoredTask {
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

function withPoints(element: StoredTask): Task {
  return {
    id: element.id,
    columnId: element.columnId,
    title: element.title,
    description: element.description,
    priority: element.priority,
    dueDate: element.dueDate,
    points: readStoredPoints((element as { points?: unknown }).points),
  };
}

function standInTasks(stored: unknown[]): Task[] {
  return stored.filter(isTask).map(withPoints);
}

function isId(value: unknown): value is string {
  return typeof value === "string" && LIST_ID_PATTERN.test(value);
}

// The values of a body that holds the given keys, or "invalid".
function readValues(body: unknown, keys: string[]): { values: TaskValues; columnId: string } | "invalid" {
  if (!isObject(body) || !(hasOnlyKeys(body, keys) || hasOnlyKeys(body, [...keys, "points"]))) return "invalid";
  const { columnId, title, description, priority, dueDate } = body;
  if (keys.includes("columnId") && !isId(columnId)) return "invalid";
  if (typeof title !== "string" || typeof description !== "string") return "invalid";
  if (!isTaskPriority(priority)) return "invalid";
  if (dueDate !== null && typeof dueDate !== "string") return "invalid";
  const values: TaskValues = { title, description, priority, dueDate };
  if (Object.prototype.hasOwnProperty.call(body, "points")) {
    const { points } = body;
    if (points !== null && typeof points !== "number") return "invalid";
    values.points = points;
  }
  return { values, columnId: typeof columnId === "string" ? columnId : "" };
}

function firstProblem(
  problems: Partial<Record<"title" | "description" | "dueDate" | "points", TaskProblem>>,
): TaskProblem {
  return (problems.title ?? problems.description ?? problems.dueDate ?? problems.points) as TaskProblem;
}

function isForeignKeyViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === "23503";
}

export function createTaskService(): TaskService {
  const serialise = standInWriteQueue();

  return {
    async list() {
      return runTasks("read", async (setting, path) => {
        if (path !== null) return standInTasks(await readStandInList(path, TASKS_KEY));
        return [...(await clientFor(setting).unsafe<Task[]>(TASKS_LIST_SQL))].map((row) => ({
          id: row.id,
          columnId: row.columnId,
          title: row.title,
          description: row.description,
          priority: row.priority,
          dueDate: row.dueDate,
          points: row.points,
        }));
      });
    },

    async add(body) {
      const read = readValues(body, ["columnId", "title", "description", "priority", "dueDate"]);
      if (read === "invalid") return { problem: "invalid" };
      const checked = checkTaskValues(read.values);
      if (!checked.ok) return { problem: firstProblem(checked.problems) };
      const { values } = checked;
      const columnId = read.columnId;
      return runTasks("write", async (setting, path) => {
        const task: Task = { id: randomUUID(), columnId, ...values, points: values.points ?? null };
        if (path !== null) {
          return serialise(async () => {
            const columns = await readStandInList(path, COLUMNS_KEY);
            if (!columns.some((column) => isObject(column) && column.id === columnId)) {
              return { problem: "column-not-found" as const };
            }
            const stored = standInTasks(await readStandInList(path, TASKS_KEY));
            await writeStandInList(path, TASKS_KEY, [...stored, task]);
            return { task };
          });
        }
        try {
          const rows = await clientFor(setting).unsafe<Task[]>(TASKS_INSERT_SQL, [
            task.id,
            columnId,
            values.title,
            values.description,
            values.priority,
            values.dueDate,
            values.points ?? null,
          ]);
          const row = rows[0];
          return {
            task: {
              id: row.id,
              columnId: row.columnId,
              title: row.title,
              description: row.description,
              priority: row.priority,
              dueDate: row.dueDate,
              points: row.points,
            },
          };
        } catch (error) {
          if (isForeignKeyViolation(error)) return { problem: "column-not-found" as const };
          throw error;
        }
      });
    },

    async change(id, body) {
      const read = readValues(body, ["title", "description", "priority", "dueDate"]);
      if (!isId(id) || read === "invalid") return { problem: "invalid" };
      const checked = checkTaskValues(read.values);
      if (!checked.ok) return { problem: firstProblem(checked.problems) };
      const { values } = checked;
      return runTasks("write", async (setting, path) => {
        if (path !== null) {
          return serialise(async () => {
            const stored = standInTasks(await readStandInList(path, TASKS_KEY));
            const current = stored.find((task) => task.id === id);
            if (current === undefined) return { problem: "not-found" as const };
            const task: Task = {
              id,
              columnId: current.columnId,
              ...values,
              points: values.points === undefined ? current.points : values.points,
            };
            await writeStandInList(
              path,
              TASKS_KEY,
              stored.map((entry) => (entry.id === id ? task : entry)),
            );
            return { task };
          });
        }
        const rows = await clientFor(setting).unsafe<Task[]>(TASKS_UPDATE_SQL, [
          id,
          values.title,
          values.description,
          values.priority,
          values.dueDate,
          values.points !== undefined,
          values.points ?? null,
        ]);
        if (rows.length === 0) return { problem: "not-found" as const };
        const row = rows[0];
        return {
          task: {
            id: row.id,
            columnId: row.columnId,
            title: row.title,
            description: row.description,
            priority: row.priority,
            dueDate: row.dueDate,
            points: row.points,
          },
        };
      });
    },

    async remove(id) {
      if (!isId(id)) return "invalid";
      return runTasks("write", async (setting, path) => {
        if (path !== null) {
          return serialise(async () => {
            const stored = standInTasks(await readStandInList(path, TASKS_KEY));
            if (!stored.some((task) => task.id === id)) return "not-found" as const;
            await writeStandInList(
              path,
              TASKS_KEY,
              stored.filter((task) => task.id !== id),
            );
            const links = await readStandInList(path, "task_tag_links");
            if (links.some((link) => isObject(link) && link.taskId === id)) {
              await writeStandInList(
                path,
                "task_tag_links",
                links.filter((link) => !(isObject(link) && link.taskId === id)),
              );
            }
            const items = await readStandInList(path, "task_checklist_items");
            if (items.some((item) => isObject(item) && item.taskId === id)) {
              await writeStandInList(
                path,
                "task_checklist_items",
                items.filter((item) => !(isObject(item) && item.taskId === id)),
              );
            }
            const notes = await readStandInList(path, "task_notes");
            if (notes.some((note) => isObject(note) && note.taskId === id)) {
              await writeStandInList(
                path,
                "task_notes",
                notes.filter((note) => !(isObject(note) && note.taskId === id)),
              );
            }
            for (const key of ["task_time_entries", "task_timers"]) {
              const time = await readStandInList(path, key);
              if (time.some((row) => isObject(row) && row.taskId === id)) {
                await writeStandInList(
                  path,
                  key,
                  time.filter((row) => !(isObject(row) && row.taskId === id)),
                );
              }
            }
            return "deleted" as const;
          });
        }
        const rows = await clientFor(setting).unsafe<{ id: string }[]>(TASKS_DELETE_SQL, [id]);
        return rows.length === 0 ? ("not-found" as const) : ("deleted" as const);
      });
    },
  };
}
