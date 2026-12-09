// The repeat choice of a task: the four values, their labels, the next due date and the stored row's reader.

import { isDayText, shiftDay, shiftMonth } from "@/lib/admin/calendar";

export type TaskRepeat = "none" | "daily" | "weekly" | "monthly";
export type ActiveRepeat = "daily" | "weekly" | "monthly";

export const TASK_REPEATS: readonly TaskRepeat[] = ["none", "daily", "weekly", "monthly"];

export const REPEAT_LABELS: Record<TaskRepeat, string> = { none: "None", daily: "Daily", weekly: "Weekly", monthly: "Monthly" };

export const REPEATS_LABEL = "Repeats";

export function isTaskRepeat(value: unknown): value is TaskRepeat {
  return value === "none" || value === "daily" || value === "weekly" || value === "monthly";
}

export function isActiveRepeat(value: unknown): value is ActiveRepeat {
  return value === "daily" || value === "weekly" || value === "monthly";
}

export function repeatsText(period: ActiveRepeat): string {
  return REPEATS_LABEL + ": " + REPEAT_LABELS[period];
}

// The copy's due date: one period after the old due date, or after the finish day when the task had none.
export function nextDueDate(due: string | null, today: string, period: ActiveRepeat): string {
  const base = typeof due === "string" && isDayText(due) ? due : today;
  if (period === "daily") return shiftDay(base, 1);
  if (period === "weekly") return shiftDay(base, 7);
  return shiftMonth(base, 1);
}

export type StoredRepeat = { taskId: string; period: TaskRepeat; copied: boolean };

export function readStoredRepeat(value: unknown): StoredRepeat | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  if (typeof row.taskId !== "string" || !isTaskRepeat(row.period)) return null;
  return { taskId: row.taskId, period: row.period, copied: row.copied === true };
}
