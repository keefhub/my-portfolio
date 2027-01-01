import { isDayText } from "@/lib/admin/calendar";
import type { Task } from "@/lib/admin/tasks";

export type DueState = "overdue" | "due-today" | null;

export const DUE_LABELS = { overdue: "Overdue", dueToday: "Due today" } as const;

// Day texts are YYYY-MM-DD, so a plain string comparison is a day comparison. Today is handed in.
export function dueState(
  task: Pick<Task, "dueDate" | "columnId" | "finishedOn">,
  doneColumnId: string | null,
  today: string | null,
): DueState {
  if (today === null || !isDayText(today)) return null;
  if (task.dueDate === null || !isDayText(task.dueDate)) return null;
  if (task.finishedOn !== null) return null;
  if (doneColumnId !== null && task.columnId === doneColumnId) return null;
  if (task.dueDate < today) return "overdue";
  if (task.dueDate === today) return "due-today";
  return null;
}

export function dueLabel(state: DueState): string | null {
  if (state === "overdue") return DUE_LABELS.overdue;
  if (state === "due-today") return DUE_LABELS.dueToday;
  return null;
}
