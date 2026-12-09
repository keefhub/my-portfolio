import "server-only";
import { randomUUID } from "node:crypto";
import { LIST_ID_PATTERN } from "@/lib/admin/list";
import {
  checkColumnName,
  columnKey,
  START_COLUMN_NAMES,
  type ColumnNameProblem,
  type TaskColumn,
} from "@/lib/admin/taskColumns";
import { hasOnlyKeys, isObject } from "@/lib/admin/wire";
import { clientFor, standInWriteQueue } from "@/lib/server/database";
import { runTasks } from "@/lib/server/taskRunners";
import { readStandInList, readStandInValue, writeStandInList, writeStandInValue } from "@/lib/server/standin";
import {
  TASK_DELETE_SQL,
  TASK_INSERT_SQL,
  TASK_LIST_SQL,
  TASK_RENAME_SQL,
  TASK_SEED_SQL,
} from "@/lib/server/taskSql";

// The owner's task board columns: list, add, rename, remove. Talks only to the database.

export type ColumnFailure = ColumnNameProblem | "invalid" | "not-found";

export type TaskColumnService = {
  list(): Promise<TaskColumn[]>;
  add(body: unknown): Promise<{ column: TaskColumn } | { problem: ColumnNameProblem | "invalid" }>;
  rename(id: unknown, body: unknown): Promise<{ column: TaskColumn } | { problem: ColumnFailure }>;
  remove(id: unknown): Promise<"deleted" | "invalid" | "not-found" | "has-tasks">;
};

const COLUMNS_KEY = "task_columns";
const SEEDED_KEY = "task_board_seeded";

type StandInColumn = { id: string; name: string; key: string };

function asStandInColumn(value: unknown): StandInColumn | null {
  if (!isObject(value)) return null;
  const { id, name, key } = value;
  if (typeof id !== "string" || typeof name !== "string" || typeof key !== "string") return null;
  return { id, name, key };
}

function standInColumns(stored: unknown[]): StandInColumn[] {
  const columns: StandInColumn[] = [];
  for (const element of stored) {
    const column = asStandInColumn(element);
    if (column !== null) columns.push(column);
  }
  return columns;
}

function shown(columns: StandInColumn[]): TaskColumn[] {
  return columns.map((column) => ({ id: column.id, name: column.name }));
}

function checkedId(id: unknown): string | null {
  return typeof id === "string" && LIST_ID_PATTERN.test(id) ? id : null;
}

// The name of a body, checked for its shape and its own rules (no columns yet, so no duplicate), or the problem.
function checkedName(body: unknown): { name: string } | { problem: ColumnNameProblem | "invalid" } {
  if (!isObject(body) || !hasOnlyKeys(body, ["name"]) || typeof body.name !== "string") {
    return { problem: "invalid" };
  }
  const checked = checkColumnName(body.name, []);
  return checked.ok ? { name: checked.name } : { problem: checked.problem };
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === "23505";
}

function isForeignKeyViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === "23503";
}

export function createTaskColumnService(): TaskColumnService {
  const serialise = standInWriteQueue();

  // Sets up the three starting columns once: a no-op when the marker is already there.
  function setUp(): Promise<void> {
    return runTasks("write", async (setting, path) => {
      if (path !== null) {
        await serialise(async () => {
          if ((await readStandInValue(path, SEEDED_KEY)) === true) return;
          const stored = await readStandInList(path, COLUMNS_KEY);
          if (stored.length === 0) {
            const starting: StandInColumn[] = START_COLUMN_NAMES.map((name) => ({
              id: randomUUID(),
              name,
              key: columnKey(name),
            }));
            await writeStandInList(path, COLUMNS_KEY, starting);
          }
          await writeStandInValue(path, SEEDED_KEY, true);
        });
        return;
      }
      await clientFor(setting).unsafe(TASK_SEED_SQL, [randomUUID(), randomUUID(), randomUUID()]);
    });
  }

  return {
    async list() {
      await setUp();
      return runTasks("read", async (setting, path) => {
        if (path !== null) return shown(standInColumns(await readStandInList(path, COLUMNS_KEY)));
        return [...(await clientFor(setting).unsafe<TaskColumn[]>(TASK_LIST_SQL))].map((row) => ({
          id: row.id,
          name: row.name,
        }));
      });
    },

    async add(body) {
      const checked = checkedName(body);
      if ("problem" in checked) return checked;
      await setUp();
      return runTasks("write", async (setting, path) => {
        const id = randomUUID();
        const key = columnKey(checked.name);
        if (path !== null) {
          return serialise(async () => {
            const stored = standInColumns(await readStandInList(path, COLUMNS_KEY));
            const again = checkColumnName(checked.name, shown(stored));
            if (!again.ok) return { problem: again.problem };
            await writeStandInList(path, COLUMNS_KEY, [...stored, { id, name: checked.name, key }]);
            return { column: { id, name: checked.name } };
          });
        }
        const sql = clientFor(setting);
        const current = await sql.unsafe<TaskColumn[]>(TASK_LIST_SQL);
        const again = checkColumnName(checked.name, current);
        if (!again.ok) return { problem: again.problem };
        try {
          const rows = await sql.unsafe<TaskColumn[]>(TASK_INSERT_SQL, [id, checked.name, key]);
          return { column: { id: rows[0].id, name: rows[0].name } };
        } catch (error) {
          if (isUniqueViolation(error)) return { problem: "duplicate" as const };
          throw error;
        }
      });
    },

    async rename(id, body) {
      const columnId = checkedId(id);
      if (columnId === null) return { problem: "invalid" };
      const checked = checkedName(body);
      if ("problem" in checked) return checked;
      return runTasks("write", async (setting, path) => {
        const key = columnKey(checked.name);
        if (path !== null) {
          return serialise(async () => {
            const stored = standInColumns(await readStandInList(path, COLUMNS_KEY));
            if (!stored.some((column) => column.id === columnId)) return { problem: "not-found" as const };
            const again = checkColumnName(checked.name, shown(stored), columnId);
            if (!again.ok) return { problem: again.problem };
            await writeStandInList(
              path,
              COLUMNS_KEY,
              stored.map((column) => (column.id === columnId ? { id: columnId, name: checked.name, key } : column)),
            );
            return { column: { id: columnId, name: checked.name } };
          });
        }
        const sql = clientFor(setting);
        const current = await sql.unsafe<TaskColumn[]>(TASK_LIST_SQL);
        if (!current.some((column) => column.id === columnId)) return { problem: "not-found" as const };
        const again = checkColumnName(checked.name, current, columnId);
        if (!again.ok) return { problem: again.problem };
        try {
          const rows = await sql.unsafe<TaskColumn[]>(TASK_RENAME_SQL, [columnId, checked.name, key]);
          if (rows.length === 0) return { problem: "not-found" as const };
          return { column: { id: rows[0].id, name: rows[0].name } };
        } catch (error) {
          if (isUniqueViolation(error)) return { problem: "duplicate" as const };
          throw error;
        }
      });
    },

    async remove(id) {
      const columnId = checkedId(id);
      if (columnId === null) return "invalid";
      return runTasks("write", async (setting, path) => {
        if (path !== null) {
          return serialise(async () => {
            const stored = standInColumns(await readStandInList(path, COLUMNS_KEY));
            if (!stored.some((column) => column.id === columnId)) return "not-found" as const;
            const tasks = await readStandInList(path, "tasks");
            if (tasks.some((task) => isObject(task) && task.columnId === columnId)) return "has-tasks" as const;
            await writeStandInList(
              path,
              COLUMNS_KEY,
              stored.filter((column) => column.id !== columnId),
            );
            return "deleted" as const;
          });
        }
        try {
          const rows = await clientFor(setting).unsafe<{ id: string }[]>(TASK_DELETE_SQL, [columnId]);
          return rows.length > 0 ? ("deleted" as const) : ("not-found" as const);
        } catch (error) {
          if (isForeignKeyViolation(error)) return "has-tasks" as const;
          throw error;
        }
      });
    },
  };
}
