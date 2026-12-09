// Client-safe reader of one task as the owner-only task routes answer it.

import { isDayText } from "@/lib/admin/calendar";
import { isPointsValue, isTaskPriority, type Task } from "@/lib/admin/tasks";
import { hasOnlyKeys, isObject, requestFailure } from "@/lib/admin/wire";

export function readTask(value: unknown): Task {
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
