import { isPointsValue, isTaskPriority, type Task } from "@/lib/admin/tasks";
import type { TaskMove } from "@/lib/admin/taskMove";
import { isDayText } from "@/lib/admin/calendar";
import { hasOnlyKeys, isObject, requestFailure } from "@/lib/admin/wire";

export type TaskMoveStore = { move(move: TaskMove): Promise<Task[]> };

const DEFAULT_URL = "/api/admin/tasks/move/";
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

export function createHttpTaskMoveStore(url: string = DEFAULT_URL): TaskMoveStore {
  return {
    async move(move) {
      let response: Response;
      try {
        response = await fetch(url, {
          method: "POST",
          cache: "no-store",
          signal: AbortSignal.timeout(TIMEOUT_MS),
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ id: move.id, columnId: move.columnId, index: move.index }),
        });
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
      if (!isObject(body) || !hasOnlyKeys(body, ["tasks"]) || !Array.isArray(body.tasks)) throw requestFailure();
      return (body.tasks as unknown[]).map(readTask);
    },
  };
}
