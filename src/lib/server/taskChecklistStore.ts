import "server-only";
import { randomUUID } from "node:crypto";
import { LIST_ID_PATTERN } from "@/lib/admin/list";
import {
  CHECKLIST_ITEM_LIMIT,
  checkItemText,
  type ChecklistItem,
  type ChecklistProblem,
  type ChecklistTextProblem,
} from "@/lib/admin/taskChecklist";
import { hasOnlyKeys, isObject } from "@/lib/admin/wire";
import { clientFor, runChecklist, standInWriteQueue } from "@/lib/server/database";
import { readStandInList, writeStandInList } from "@/lib/server/standin";
import {
  ITEM_DELETE_SQL,
  ITEM_DONE_SQL,
  ITEM_INSERT_SQL,
  ITEM_TEXT_SQL,
  ITEMS_COUNT_SQL,
  ITEMS_LIST_SQL,
  TASK_LOCK_SQL,
} from "@/lib/server/taskChecklistSql";

// The owner's checklist items. Talks only to the database.

export type TaskChecklistService = {
  list(): Promise<ChecklistItem[]>;
  add(body: unknown): Promise<{ item: ChecklistItem } | { problem: ChecklistProblem | "invalid" | "not-found" }>;
  change(
    id: unknown,
    body: unknown,
  ): Promise<{ item: ChecklistItem } | { problem: ChecklistTextProblem | "invalid" | "not-found" }>;
  setDone(id: unknown, body: unknown): Promise<{ item: ChecklistItem } | { problem: "invalid" | "not-found" }>;
  remove(id: unknown): Promise<"deleted" | "invalid" | "not-found">;
};

const ITEMS_KEY = "task_checklist_items";
const TASKS_KEY = "tasks";

function standInItems(stored: unknown[]): ChecklistItem[] {
  const items: ChecklistItem[] = [];
  for (const element of stored) {
    if (!isObject(element)) continue;
    const { id, taskId, text, done } = element;
    if (typeof id === "string" && typeof taskId === "string" && typeof text === "string" && typeof done === "boolean") {
      items.push({ id, taskId, text, done });
    }
  }
  return items;
}

function checkedId(id: unknown): string | null {
  return typeof id === "string" && LIST_ID_PATTERN.test(id) ? id : null;
}

function shown(row: ChecklistItem): ChecklistItem {
  return { id: row.id, taskId: row.taskId, text: row.text, done: row.done };
}

export function createTaskChecklistService(): TaskChecklistService {
  const serialise = standInWriteQueue();

  return {
    async list() {
      return runChecklist("read", async (setting, path) => {
        if (path !== null) return standInItems(await readStandInList(path, ITEMS_KEY));
        const rows = await clientFor(setting).unsafe<ChecklistItem[]>(ITEMS_LIST_SQL);
        return [...rows].map(shown);
      });
    },

    async add(body) {
      if (!isObject(body) || !hasOnlyKeys(body, ["taskId", "text"])) return { problem: "invalid" };
      const taskId = checkedId(body.taskId);
      if (taskId === null || typeof body.text !== "string") return { problem: "invalid" };
      const checked = checkItemText(body.text);
      if (!checked.ok) return { problem: checked.problem };
      const text = checked.text;
      return runChecklist("write", async (setting, path) => {
        const id = randomUUID();
        if (path !== null) {
          return serialise(async () => {
            const tasks = await readStandInList(path, TASKS_KEY);
            if (!tasks.some((task) => isObject(task) && task.id === taskId)) return { problem: "not-found" as const };
            const stored = standInItems(await readStandInList(path, ITEMS_KEY));
            if (stored.filter((item) => item.taskId === taskId).length >= CHECKLIST_ITEM_LIMIT) {
              return { problem: "too-many" as const };
            }
            const item: ChecklistItem = { id, taskId, text, done: false };
            await writeStandInList(path, ITEMS_KEY, [...stored, item]);
            return { item };
          });
        }
        return clientFor(setting).begin(async (tx) => {
          const task = await tx.unsafe<{ id: string }[]>(TASK_LOCK_SQL, [taskId]);
          if (task.length === 0) return { problem: "not-found" as const };
          const counted = await tx.unsafe<{ count: number }[]>(ITEMS_COUNT_SQL, [taskId]);
          if (Number(counted[0]?.count ?? 0) >= CHECKLIST_ITEM_LIMIT) return { problem: "too-many" as const };
          const rows = await tx.unsafe<ChecklistItem[]>(ITEM_INSERT_SQL, [id, taskId, text]);
          return { item: shown(rows[0]) };
        });
      });
    },

    async change(id, body) {
      const itemId = checkedId(id);
      if (itemId === null || !isObject(body) || !hasOnlyKeys(body, ["text"]) || typeof body.text !== "string") {
        return { problem: "invalid" };
      }
      const checked = checkItemText(body.text);
      if (!checked.ok) return { problem: checked.problem };
      const text = checked.text;
      return runChecklist("write", async (setting, path) => {
        if (path !== null) {
          return serialise(async () => {
            const stored = standInItems(await readStandInList(path, ITEMS_KEY));
            const current = stored.find((item) => item.id === itemId);
            if (current === undefined) return { problem: "not-found" as const };
            const item: ChecklistItem = { ...current, text };
            await writeStandInList(
              path,
              ITEMS_KEY,
              stored.map((entry) => (entry.id === itemId ? item : entry)),
            );
            return { item };
          });
        }
        const rows = await clientFor(setting).unsafe<ChecklistItem[]>(ITEM_TEXT_SQL, [itemId, text]);
        if (rows.length === 0) return { problem: "not-found" as const };
        return { item: shown(rows[0]) };
      });
    },

    async setDone(id, body) {
      const itemId = checkedId(id);
      if (itemId === null || !isObject(body) || !hasOnlyKeys(body, ["done"]) || typeof body.done !== "boolean") {
        return { problem: "invalid" };
      }
      const done = body.done;
      return runChecklist("write", async (setting, path) => {
        if (path !== null) {
          return serialise(async () => {
            const stored = standInItems(await readStandInList(path, ITEMS_KEY));
            const current = stored.find((item) => item.id === itemId);
            if (current === undefined) return { problem: "not-found" as const };
            const item: ChecklistItem = { ...current, done };
            await writeStandInList(
              path,
              ITEMS_KEY,
              stored.map((entry) => (entry.id === itemId ? item : entry)),
            );
            return { item };
          });
        }
        const rows = await clientFor(setting).unsafe<ChecklistItem[]>(ITEM_DONE_SQL, [itemId, done]);
        if (rows.length === 0) return { problem: "not-found" as const };
        return { item: shown(rows[0]) };
      });
    },

    async remove(id) {
      const itemId = checkedId(id);
      if (itemId === null) return "invalid";
      return runChecklist("write", async (setting, path) => {
        if (path !== null) {
          return serialise(async () => {
            const stored = standInItems(await readStandInList(path, ITEMS_KEY));
            if (!stored.some((item) => item.id === itemId)) return "not-found" as const;
            await writeStandInList(
              path,
              ITEMS_KEY,
              stored.filter((item) => item.id !== itemId),
            );
            return "deleted" as const;
          });
        }
        const rows = await clientFor(setting).unsafe<{ id: string }[]>(ITEM_DELETE_SQL, [itemId]);
        return rows.length > 0 ? ("deleted" as const) : ("not-found" as const);
      });
    },
  };
}
