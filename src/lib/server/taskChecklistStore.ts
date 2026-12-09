import "server-only";
import {
  CHECKLIST_ITEM_LIMIT,
  checkItemText,
  type ChecklistItem,
  type ChecklistProblem,
  type ChecklistTextProblem,
} from "@/lib/admin/taskChecklist";
import { hasOnlyKeys, isObject } from "@/lib/admin/wire";
import { runChecklist } from "@/lib/server/taskRunners";
import { checkedChildId, createTaskChildService } from "@/lib/server/taskChildService";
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

function shown(row: ChecklistItem): ChecklistItem {
  return { id: row.id, taskId: row.taskId, text: row.text, done: row.done };
}

export function createTaskChecklistService(): TaskChecklistService {
  const children = createTaskChildService<ChecklistItem>({
    run: runChecklist,
    key: ITEMS_KEY,
    limit: CHECKLIST_ITEM_LIMIT,
    fromStored: standInItems,
    show: shown,
    listSql: ITEMS_LIST_SQL,
    lockSql: TASK_LOCK_SQL,
    countSql: ITEMS_COUNT_SQL,
    deleteSql: ITEM_DELETE_SQL,
  });

  return {
    list: () => children.list(),

    async add(body) {
      if (!isObject(body) || !hasOnlyKeys(body, ["taskId", "text"])) return { problem: "invalid" };
      const taskId = checkedChildId(body.taskId);
      if (taskId === null || typeof body.text !== "string") return { problem: "invalid" };
      const checked = checkItemText(body.text);
      if (!checked.ok) return { problem: checked.problem };
      const text = checked.text;
      const added = await children.add(taskId, {
        standIn: async (id) => ({ id, taskId, text, done: false }),
        sql: ITEM_INSERT_SQL,
        params: (id) => [id, taskId, text],
      });
      return "row" in added ? { item: added.row } : added;
    },

    async change(id, body) {
      const itemId = checkedChildId(id);
      if (itemId === null || !isObject(body) || !hasOnlyKeys(body, ["text"]) || typeof body.text !== "string") {
        return { problem: "invalid" };
      }
      const checked = checkItemText(body.text);
      if (!checked.ok) return { problem: checked.problem };
      const text = checked.text;
      const changed = await children.change(itemId, {
        standIn: (current) => ({ ...current, text }),
        sql: ITEM_TEXT_SQL,
        params: [itemId, text],
      });
      return "row" in changed ? { item: changed.row } : changed;
    },

    async setDone(id, body) {
      const itemId = checkedChildId(id);
      if (itemId === null || !isObject(body) || !hasOnlyKeys(body, ["done"]) || typeof body.done !== "boolean") {
        return { problem: "invalid" };
      }
      const done = body.done;
      const changed = await children.change(itemId, {
        standIn: (current) => ({ ...current, done }),
        sql: ITEM_DONE_SQL,
        params: [itemId, done],
      });
      return "row" in changed ? { item: changed.row } : changed;
    },

    async remove(id) {
      const itemId = checkedChildId(id);
      if (itemId === null) return "invalid";
      return children.remove(itemId);
    },
  };
}
