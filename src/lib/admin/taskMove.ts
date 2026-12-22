import type { Task } from "@/lib/admin/tasks";

export type TaskMove = { id: string; columnId: string; index: number | null };
export type MoveProblem = "invalid" | "not-found";
export type MoveResult =
  | { ok: true; tasks: Task[]; changed: boolean }
  | { ok: false; problem: MoveProblem };
export type MoveAnnouncementKind = "pickup" | "over" | "drop" | "cancel";

// The whole board in board order, and one move. The same rule runs in the browser and on the server.
export function applyMove(tasks: readonly Task[], move: TaskMove): MoveResult {
  const held = tasks.find((task) => task.id === move.id);
  if (held === undefined) return { ok: false, problem: "not-found" };
  const rest = tasks.filter((task) => task.id !== move.id);
  const dest = rest.filter((task) => task.columnId === move.columnId);
  const n = dest.length;
  const index = move.index === null ? n : move.index;
  if (typeof index !== "number" || !Number.isInteger(index) || index < 0 || index > n) {
    return { ok: false, problem: "invalid" };
  }
  const moved: Task = { ...held, columnId: move.columnId };
  let at: number;
  if (n === 0) at = rest.length;
  else if (index < n) at = rest.indexOf(dest[index]);
  else at = rest.indexOf(dest[n - 1]) + 1;
  const next = [...rest.slice(0, at), moved, ...rest.slice(at)];
  const changed = held.columnId !== move.columnId || next.some((task, i) => task.id !== tasks[i].id);
  return { ok: true, tasks: changed ? next : [...tasks], changed };
}

export function columnTasks(tasks: readonly Task[], columnId: string): Task[] {
  return tasks.filter((task) => task.columnId === columnId);
}

export function placeOf(
  tasks: readonly Task[],
  id: string,
): { columnId: string; index: number; count: number } | null {
  const task = tasks.find((entry) => entry.id === id);
  if (task === undefined) return null;
  const inColumn = columnTasks(tasks, task.columnId);
  return { columnId: task.columnId, index: inColumn.findIndex((entry) => entry.id === id), count: inColumn.length };
}

export const TASK_MOVE_MESSAGES = {
  moved: "Task moved",
  failed: "The task could not be moved. It is back where it was.",
  empty: "No tasks here.",
} as const;

export const MOVE_INSTRUCTIONS =
  "To pick up a task, press Space. Then press Up or Down to move it inside its column, Left or Right to move it to another column. Press Space to drop it, or Escape to cancel.";

export function moveAnnouncement(
  kind: MoveAnnouncementKind,
  title: string,
  columnName: string,
  place: number,
  count: number,
): string {
  const where = `${columnName}, place ${place} of ${count}.`;
  if (kind === "pickup") return `Picked up "${title}" from ${where}`;
  if (kind === "over") return `"${title}" is over ${where}`;
  if (kind === "drop") return `"${title}" dropped in ${where}`;
  return `Move cancelled. "${title}" is back in ${where}`;
}
