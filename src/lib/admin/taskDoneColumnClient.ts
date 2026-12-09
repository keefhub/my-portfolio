import type { Task } from "@/lib/admin/tasks";
import { readTask } from "@/lib/admin/taskWire";
import { readList, request } from "@/lib/admin/restClient";
import { hasOnlyKeys, isObject, requestFailure } from "@/lib/admin/wire";

export type TaskDoneColumnStore = {
  get(): Promise<string | null>;
  set(columnId: string | null): Promise<{ doneColumnId: string | null; tasks: Task[] }>;
};

const DEFAULT_URL = "/api/admin/tasks/done-column/";

function readMark(value: unknown): string | null {
  if (value !== null && typeof value !== "string") throw requestFailure();
  return value;
}

export function createHttpTaskDoneColumnStore(url: string = DEFAULT_URL): TaskDoneColumnStore {
  return {
    async get() {
      const { status, body } = await request(url, "GET");
      if (status !== 200 || !isObject(body) || !hasOnlyKeys(body, ["doneColumnId"])) throw requestFailure();
      return readMark(body.doneColumnId);
    },
    async set(columnId) {
      const { status, body } = await request(url, "PUT", { columnId });
      if (status !== 200 || !isObject(body) || !hasOnlyKeys(body, ["doneColumnId", "tasks"])) throw requestFailure();
      if (!Array.isArray(body.tasks)) throw requestFailure();
      return { doneColumnId: readMark(body.doneColumnId), tasks: readList(body.tasks, readTask) };
    },
  };
}
