// The task rules shared by the server and the browser: types, limits, messages and the checks of a task's values.

import { formatDay, isDayText } from "@/lib/admin/calendar";
import type { TaskRepeat } from "@/lib/admin/taskRepeat";

export type TaskPriority = "low" | "medium" | "high" | "urgent";

export const TASK_PRIORITIES: readonly TaskPriority[] = ["low", "medium", "high", "urgent"];

export const DEFAULT_PRIORITY: TaskPriority = "medium";

export const PRIORITY_LABELS: Record<TaskPriority, string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
  urgent: "Urgent",
};

export type Task = {
  id: string;
  columnId: string;
  title: string;
  description: string;
  priority: TaskPriority;
  dueDate: string | null;
  points: number | null;
  finishedOn: string | null;
};

// What the owner can change: the wire shape (a due date is a day text or null). Absent points means send nothing and leave the stored estimate.
export type TaskValues = {
  title: string;
  description: string;
  priority: TaskPriority;
  dueDate: string | null;
  points?: number | null;
  repeats?: TaskRepeat;
  sprintId?: string | null;
};

// The form's shape: the due date is text, "" for none.
export type TaskFormValues = {
  title: string;
  description: string;
  priority: TaskPriority;
  dueDate: string;
  points: string;
  repeats: TaskRepeat;
  sprintId: string;
};

export const TASK_TITLE_LIMIT = 200;
export const TASK_DESCRIPTION_LIMIT = 10000;
export const POINTS_LIMIT = 999;

export function isPointsValue(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= POINTS_LIMIT;
}

export function readStoredPoints(value: unknown): number | null {
  return isPointsValue(value) ? value : null;
}

export function readStoredFinishedOn(value: unknown): string | null {
  return typeof value === "string" && isDayText(value) ? value : null;
}

export function readStoredTask(value: unknown): Task | null {
  if (typeof value !== "object" || value === null) return null;
  const v = value as Record<string, unknown>;
  if (
    typeof v.id !== "string" ||
    typeof v.columnId !== "string" ||
    typeof v.title !== "string" ||
    typeof v.description !== "string" ||
    !isTaskPriority(v.priority) ||
    !(v.dueDate === null || typeof v.dueDate === "string")
  ) {
    return null;
  }
  return {
    id: v.id,
    columnId: v.columnId,
    title: v.title,
    description: v.description,
    priority: v.priority,
    dueDate: v.dueDate,
    points: readStoredPoints(v.points),
    finishedOn: readStoredFinishedOn(v.finishedOn),
  };
}

export function pointsFromText(text: string): { ok: true; points: number | null } | { ok: false } {
  const trimmed = text.trim();
  if (trimmed === "") return { ok: true, points: null };
  if (!/^\d+$/.test(trimmed)) return { ok: false };
  const points = Number(trimmed);
  if (points > POINTS_LIMIT) return { ok: false };
  return { ok: true, points };
}

export function pointsText(points: number): string {
  return points === 1 ? "1 point" : `${points} points`;
}

export function columnPoints(tasks: readonly Task[], columnId: string): number {
  let sum = 0;
  for (const task of tasks) if (task.columnId === columnId) sum += task.points ?? 0;
  return sum;
}

export const TASK_PROBLEMS = [
  "title-required",
  "title-too-long",
  "description-too-long",
  "due-invalid",
  "bad-character",
  "points-invalid",
] as const;

export type TaskProblem = (typeof TASK_PROBLEMS)[number];

export type TaskField = "title" | "description" | "dueDate" | "points";

export const TASK_MESSAGES: {
  saveFailed: string;
  added: string;
  saved: string;
  deleted: string;
  deleteFailed: string;
} = {
  saveFailed: "The task could not be saved. Try again.",
  added: "Task added",
  saved: "Task saved",
  deleted: "Task deleted",
  deleteFailed: "The task could not be deleted. Try again.",
};

export function taskDeleteQuestion(title: string): string {
  return `Delete the task "${title}" permanently? This cannot be undone.`;
}

export function isTaskPriority(value: unknown): value is TaskPriority {
  return typeof value === "string" && (TASK_PRIORITIES as readonly string[]).includes(value);
}

export function checkTaskValues(
  input: TaskValues,
): { ok: true; values: TaskValues } | { ok: false; problems: Partial<Record<TaskField, TaskProblem>> } {
  const problems: Partial<Record<TaskField, TaskProblem>> = {};

  const title = input.title.trim();
  if (title === "") problems.title = "title-required";
  else if (Array.from(title).length > TASK_TITLE_LIMIT) problems.title = "title-too-long";
  else if (title.includes("\u0000")) problems.title = "bad-character";

  if (Array.from(input.description).length > TASK_DESCRIPTION_LIMIT) problems.description = "description-too-long";
  else if (input.description.includes("\u0000")) problems.description = "bad-character";

  if (input.dueDate !== null && !isDayText(input.dueDate)) problems.dueDate = "due-invalid";

  if (input.points !== undefined && input.points !== null && !isPointsValue(input.points)) {
    problems.points = "points-invalid";
  }

  if (Object.keys(problems).length > 0) return { ok: false, problems };
  const values: TaskValues = {
    title,
    description: input.description.trim() === "" ? "" : input.description,
    priority: input.priority,
    dueDate: input.dueDate,
  };
  if (input.points !== undefined) values.points = input.points;
  return { ok: true, values };
}

export function taskProblemMessage(problem: TaskProblem): string {
  switch (problem) {
    case "title-required":
      return "A task needs a title.";
    case "title-too-long":
      return "A task title can have at most 200 characters.";
    case "description-too-long":
      return "A description can have at most 10000 characters.";
    case "due-invalid":
      return "Choose a real date for the due date.";
    case "bad-character":
      return "Remove the character that cannot be saved.";
    case "points-invalid":
      return "Points must be a whole number from 0 to 999";
  }
}

export function problemField(problem: TaskProblem): TaskField {
  switch (problem) {
    case "title-required":
    case "title-too-long":
    case "bad-character":
      return "title";
    case "description-too-long":
      return "description";
    case "due-invalid":
      return "dueDate";
    case "points-invalid":
      return "points";
  }
}

export function toTaskValues(form: TaskFormValues): TaskValues {
  const read = pointsFromText(form.points);
  return {
    title: form.title,
    description: form.description,
    priority: form.priority,
    dueDate: form.dueDate === "" ? null : form.dueDate,
    points: read.ok ? read.points : null,
  };
}

export function fromTask(task: Task, repeats: TaskRepeat = "none", sprintId: string = ""): TaskFormValues {
  return {
    title: task.title,
    description: task.description,
    priority: task.priority,
    dueDate: task.dueDate ?? "",
    points: task.points === null ? "" : String(task.points),
    repeats,
    sprintId,
  };
}

export function finishedCardText(day: string): string {
  return `Finished ${formatDay(day)}`;
}

export function finishedDetailsText(day: string): string {
  return `Finished: ${formatDay(day)}`;
}
