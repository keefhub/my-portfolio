import "server-only";
import { randomUUID } from "node:crypto";
import { LIST_ID_PATTERN } from "@/lib/admin/list";
import { checkTaskValues, isTaskPriority, readStoredTask, type Task, type TaskProblem, type TaskValues } from "@/lib/admin/tasks";
import { isTaskRepeat, type TaskRepeat } from "@/lib/admin/taskRepeat";
import { isObject } from "@/lib/admin/wire";
import { clientFor, runTasks, standInWriteQueue } from "@/lib/server/database";
import { readStandInList, writeStandInList } from "@/lib/server/standin";
import { finishDay, standInDoneColumnId } from "@/lib/server/taskFinish";
import { pgSetSprint, pgSprintExists, standInSetSprint, standInSprintExists } from "@/lib/server/taskSprintStore";
import { pgSetRepeat, standInSetRepeat, type RepeatTx } from "@/lib/server/taskRepeatStore";
import { TASKS_ADD_FINISH_SQL, TASKS_DELETE_SQL, TASKS_DONE_LOCK_SQL, TASKS_INSERT_SQL, TASKS_LIST_SQL, TASKS_UPDATE_SQL } from "@/lib/server/taskSql";

// The owner's tasks: list, add, change. Talks only to the database.

export type TaskService = {
  list(): Promise<Task[]>;
  add(body: unknown): Promise<{ task: Task } | { problem: TaskProblem | "invalid" | "column-not-found" | "sprint-not-found" }>;
  change(id: unknown, body: unknown): Promise<{ task: Task } | { problem: TaskProblem | "invalid" | "not-found" | "sprint-not-found" }>;
  remove(id: unknown): Promise<"deleted" | "invalid" | "not-found">;
};

const TASKS_KEY = "tasks";
const COLUMNS_KEY = "task_columns";

function standInTasks(stored: unknown[]): Task[] {
  const tasks: Task[] = [];
  for (const element of stored) {
    const task = readStoredTask(element);
    if (task !== null) tasks.push(task);
  }
  return tasks;
}

function isId(value: unknown): value is string {
  return typeof value === "string" && LIST_ID_PATTERN.test(value);
}

// The values of a body that holds the given keys, or "invalid".
function readValues(
  body: unknown,
  keys: string[],
): { values: TaskValues; columnId: string; repeats: TaskRepeat | undefined; sprintId: string | null | undefined } | "invalid" {
  if (
    !isObject(body) ||
    !keys.every((key) => Object.prototype.hasOwnProperty.call(body, key)) ||
    !Object.keys(body).every((key) => keys.includes(key) || key === "points" || key === "repeats" || key === "sprintId")
  ) {
    return "invalid";
  }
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
  let repeats: TaskRepeat | undefined;
  if (Object.prototype.hasOwnProperty.call(body, "repeats")) {
    if (!isTaskRepeat(body.repeats)) return "invalid";
    repeats = body.repeats;
  }
  let sprintId: string | null | undefined;
  if (Object.prototype.hasOwnProperty.call(body, "sprintId")) {
    if (body.sprintId !== null && !isId(body.sprintId)) return "invalid";
    sprintId = body.sprintId;
  }
  return { values, columnId: typeof columnId === "string" ? columnId : "", repeats, sprintId };
}

function firstProblem(
  problems: Partial<Record<"title" | "description" | "dueDate" | "points", TaskProblem>>,
): TaskProblem {
  return (problems.title ?? problems.description ?? problems.dueDate ?? problems.points) as TaskProblem;
}

function asRepeatTx(tx: { unsafe(text: string, params?: never): PromiseLike<unknown> }): RepeatTx {
  return { unsafe: (text, params) => tx.unsafe(text, params as never) as Promise<unknown[]> };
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
          finishedOn: row.finishedOn,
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
        const task: Task = { id: randomUUID(), columnId, ...values, points: values.points ?? null, finishedOn: null };
        if (path !== null) {
          return serialise(async () => {
            const columns = await readStandInList(path, COLUMNS_KEY);
            if (!columns.some((column) => isObject(column) && column.id === columnId)) {
              return { problem: "column-not-found" as const };
            }
            if (typeof read.sprintId === "string" && !(await standInSprintExists(path, read.sprintId))) {
              return { problem: "sprint-not-found" as const };
            }
            const stored = standInTasks(await readStandInList(path, TASKS_KEY));
            if ((await standInDoneColumnId(path)) === columnId) task.finishedOn = await finishDay(path);
            await writeStandInList(path, TASKS_KEY, [...stored, task]);
            if (read.repeats !== undefined) await standInSetRepeat(path, task.id, read.repeats);
            if (typeof read.sprintId === "string") await standInSetSprint(path, task.id, read.sprintId);
            return { task };
          });
        }
        const day = await finishDay(null);
        try {
          return await clientFor(setting).begin(async (tx) => {
            await tx.unsafe(TASKS_DONE_LOCK_SQL);
            if (typeof read.sprintId === "string" && !(await pgSprintExists(asRepeatTx(tx), read.sprintId))) {
              return { problem: "sprint-not-found" as const };
            }
            const rows = await tx.unsafe<Task[]>(TASKS_INSERT_SQL, [
              task.id,
              columnId,
              values.title,
              values.description,
              values.priority,
              values.dueDate,
              values.points ?? null,
            ]);
            const row = rows[0];
            const finished = await tx.unsafe<{ finishedOn: string }[]>(TASKS_ADD_FINISH_SQL, [task.id, day]);
            if (read.repeats !== undefined) await pgSetRepeat(asRepeatTx(tx), task.id, read.repeats);
            if (typeof read.sprintId === "string") await pgSetSprint(asRepeatTx(tx), task.id, read.sprintId);
            return {
              task: {
                id: row.id,
                columnId: row.columnId,
                title: row.title,
                description: row.description,
                priority: row.priority,
                dueDate: row.dueDate,
                points: row.points,
                finishedOn: finished.length > 0 ? finished[0].finishedOn : null,
              },
            };
          });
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
            if (typeof read.sprintId === "string" && !(await standInSprintExists(path, read.sprintId))) {
              return { problem: "sprint-not-found" as const };
            }
            const stored = standInTasks(await readStandInList(path, TASKS_KEY));
            const current = stored.find((task) => task.id === id);
            if (current === undefined) return { problem: "not-found" as const };
            const task: Task = {
              id,
              columnId: current.columnId,
              ...values,
              points: values.points === undefined ? current.points : values.points,
              finishedOn: current.finishedOn,
            };
            await writeStandInList(
              path,
              TASKS_KEY,
              stored.map((entry) => (entry.id === id ? task : entry)),
            );
            if (read.repeats !== undefined) await standInSetRepeat(path, id, read.repeats);
            if (read.sprintId !== undefined) await standInSetSprint(path, id, read.sprintId);
            return { task };
          });
        }
        const updateParams = (): unknown[] => [
          id,
          values.title,
          values.description,
          values.priority,
          values.dueDate,
          values.points !== undefined,
          values.points ?? null,
        ];
        const period = read.repeats;
        const sprint = read.sprintId;
        let rows: Task[];
        if (period === undefined && sprint === undefined) {
          rows = await clientFor(setting).unsafe<Task[]>(TASKS_UPDATE_SQL, updateParams() as never);
        } else {
          const outcome = await clientFor(setting).begin(async (tx) => {
            if (typeof sprint === "string" && !(await pgSprintExists(asRepeatTx(tx), sprint))) return "sprint-not-found" as const;
            const updated = await tx.unsafe<Task[]>(TASKS_UPDATE_SQL, updateParams() as never);
            if (updated.length > 0) {
              if (period !== undefined) await pgSetRepeat(asRepeatTx(tx), id, period);
              if (sprint !== undefined) await pgSetSprint(asRepeatTx(tx), id, sprint);
            }
            return updated;
          });
          if (outcome === "sprint-not-found") return { problem: "sprint-not-found" as const };
          rows = outcome;
        }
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
            finishedOn: row.finishedOn,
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
            const repeats = await readStandInList(path, "task_repeats");
            if (repeats.some((row) => isObject(row) && row.taskId === id)) {
              await writeStandInList(
                path,
                "task_repeats",
                repeats.filter((row) => !(isObject(row) && row.taskId === id)),
              );
            }
            for (const key of ["task_time_entries", "task_timers", "task_sprint_links", "task_links"]) {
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
