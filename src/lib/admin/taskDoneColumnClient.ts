import { isPointsValue, isTaskPriority, type Task } from "@/lib/admin/tasks";
import { isDayText } from "@/lib/admin/calendar";
import { hasOnlyKeys, isObject, requestFailure } from "@/lib/admin/wire";

export type TaskDoneColumnStore = {
  get(): Promise<string | null>;
  set(columnId: string | null): Promise<{ doneColumnId: string | null; tasks: Task[] }>;
};

const DEFAULT_URL = "/api/admin/tasks/done-column/";
const TIMEOUT_MS = 10000;

function readTask(value: unknown): Task {
  if (!isObject(value) || !hasOnlyKeys(value, ["id", "columnId", "title", "description", "priority", "dueDate", "points", "finishedOn"])) {
    throw requestFailure();
  }
  const { id, columnId, title, description, priority, dueDate, points, finishedOn } = value;
  if (
    typeof id !== "string" ||
    typeof columnId !== "string" ||
    typeof title !== "string" ||
    typeof description !== "string" ||
    !isTaskPriority(priority) ||
    (dueDate !== null && typeof dueDate !== "string") ||
    (points !== null && !isPointsValue(points)) ||
    (finishedOn !== null && !(typeof finishedOn === "string" && isDayText(finishedOn)))
  ) {
    throw requestFailure();
  }
  return { id, columnId, title, description, priority, dueDate, points, finishedOn };
}

async function readReply(request: () => Promise<Response>): Promise<Record<string, unknown>> {
  let response: Response;
  try {
    response = await request();
  } catch {
    throw requestFailure();
  }
  if (response.status !== 200) throw requestFailure();
  let body: unknown;
  try {
    body = (await response.json()) as unknown;
  } catch {
    throw requestFailure();
  }
  if (!isObject(body)) throw requestFailure();
  return body;
}

function readMark(value: unknown): string | null {
  if (value !== null && typeof value !== "string") throw requestFailure();
  return value;
}

export function createHttpTaskDoneColumnStore(url: string = DEFAULT_URL): TaskDoneColumnStore {
  return {
    async get() {
      const body = await readReply(() => fetch(url, { method: "GET", cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) }));
      if (!hasOnlyKeys(body, ["doneColumnId"])) throw requestFailure();
      return readMark(body.doneColumnId);
    },
    async set(columnId) {
      const body = await readReply(() =>
        fetch(url, {
          method: "PUT",
          cache: "no-store",
          signal: AbortSignal.timeout(TIMEOUT_MS),
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ columnId }),
        }),
      );
      if (!hasOnlyKeys(body, ["doneColumnId", "tasks"]) || !Array.isArray(body.tasks)) throw requestFailure();
      return { doneColumnId: readMark(body.doneColumnId), tasks: (body.tasks as unknown[]).map(readTask) };
    },
  };
}
