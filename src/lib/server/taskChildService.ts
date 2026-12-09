import "server-only";
import { randomUUID } from "node:crypto";
import { LIST_ID_PATTERN } from "@/lib/admin/list";
import { isObject } from "@/lib/admin/wire";
import { clientFor, query, standInWriteQueue } from "@/lib/server/database";
import { readStandInList, writeStandInList } from "@/lib/server/standin";
import type { runTasks } from "@/lib/server/taskRunners";

// The shared body of a list of rows that each belong to one task (checklist items, dated notes): the stand-in or
// database branch, the id check, the lock/count/limit insert, find-or-not-found change and the delete.

export type TaskChild = { id: string; taskId: string };

export type TaskChildConfig<T extends TaskChild> = {
  run: typeof runTasks;
  key: string; // the stand-in list
  limit: number; // rows one task may hold
  fromStored(stored: unknown[]): T[];
  order?(rows: T[]): T[]; // the order of the stand-in list answer
  show(row: T): T;
  listSql: string;
  lockSql: string;
  countSql: string;
  deleteSql: string;
};

export type TaskChildChange<T extends TaskChild> = {
  standIn(current: T): T;
  sql: string;
  params: unknown[];
};

export type TaskChildInsert<T extends TaskChild> = {
  standIn(id: string, path: string): Promise<T>;
  sql: string;
  params(id: string): unknown[];
};

export function checkedChildId(id: unknown): string | null {
  return typeof id === "string" && LIST_ID_PATTERN.test(id) ? id : null;
}

const TASKS_KEY = "tasks";

// The number a count query answered. A missing row or a value that is not a finite non-negative number is never read
// as zero: it throws, so the surrounding transaction rolls back and the call takes the unreachable-database path.
export function countedRows(counted: { count: unknown }[]): number {
  const count = Number(counted[0]?.count);
  if (counted.length === 0 || !Number.isFinite(count) || count < 0) throw new Error("The row count could not be read.");
  return count;
}

export function createTaskChildService<T extends TaskChild>(config: TaskChildConfig<T>) {
  const serialise = standInWriteQueue();
  const { run, key } = config;

  return {
    async list(): Promise<T[]> {
      return run("read", async (setting, path) => {
        if (path !== null) {
          const rows = config.fromStored(await readStandInList(path, key));
          return config.order === undefined ? rows : config.order(rows);
        }
        const rows = await query<T>(clientFor(setting), config.listSql);
        return [...rows].map(config.show);
      });
    },

    async add(taskId: string, insert: TaskChildInsert<T>): Promise<{ row: T } | { problem: "not-found" | "too-many" }> {
      return run("write", async (setting, path) => {
        const id = randomUUID();
        if (path !== null) {
          return serialise(async () => {
            const tasks = await readStandInList(path, TASKS_KEY);
            if (!tasks.some((task) => isObject(task) && task.id === taskId)) return { problem: "not-found" as const };
            const stored = config.fromStored(await readStandInList(path, key));
            if (stored.filter((row) => row.taskId === taskId).length >= config.limit) {
              return { problem: "too-many" as const };
            }
            const row = await insert.standIn(id, path);
            await writeStandInList(path, key, [...stored, row]);
            return { row };
          });
        }
        return clientFor(setting).begin(async (tx) => {
          const task = await query<{ id: string }>(tx, config.lockSql, [taskId]);
          if (task.length === 0) return { problem: "not-found" as const };
          const counted = await query<{ count: number }>(tx, config.countSql, [taskId]);
          if (countedRows(counted) >= config.limit) return { problem: "too-many" as const };
          const rows = await query<T>(tx, insert.sql, insert.params(id));
          return { row: config.show(rows[0]) };
        });
      });
    },

    async change(id: string, change: TaskChildChange<T>): Promise<{ row: T } | { problem: "not-found" }> {
      return run("write", async (setting, path) => {
        if (path !== null) {
          return serialise(async () => {
            const stored = config.fromStored(await readStandInList(path, key));
            const current = stored.find((row) => row.id === id);
            if (current === undefined) return { problem: "not-found" as const };
            const row = change.standIn(current);
            await writeStandInList(
              path,
              key,
              stored.map((entry) => (entry.id === id ? row : entry)),
            );
            return { row };
          });
        }
        const rows = await query<T>(clientFor(setting), change.sql, change.params);
        if (rows.length === 0) return { problem: "not-found" as const };
        return { row: config.show(rows[0]) };
      });
    },

    async remove(id: string): Promise<"deleted" | "not-found"> {
      return run("write", async (setting, path) => {
        if (path !== null) {
          return serialise(async () => {
            const stored = config.fromStored(await readStandInList(path, key));
            if (!stored.some((row) => row.id === id)) return "not-found" as const;
            await writeStandInList(
              path,
              key,
              stored.filter((row) => row.id !== id),
            );
            return "deleted" as const;
          });
        }
        const rows = await query<{ id: string }>(clientFor(setting), config.deleteSql, [id]);
        return rows.length > 0 ? ("deleted" as const) : ("not-found" as const);
      });
    },
  };
}
