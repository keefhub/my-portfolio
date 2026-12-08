// The task rules shared by the server and the browser: types, limits, messages and the checks of a task's values.

import { isDayText } from "@/lib/admin/calendar";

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
};

// What the owner can change: the wire shape (a due date is a day text or null).
export type TaskValues = {
  title: string;
  description: string;
  priority: TaskPriority;
  dueDate: string | null;
};

// The form's shape: the due date is text, "" for none.
export type TaskFormValues = {
  title: string;
  description: string;
  priority: TaskPriority;
  dueDate: string;
};

export const TASK_TITLE_LIMIT = 200;
export const TASK_DESCRIPTION_LIMIT = 10000;

export type TaskProblem =
  | "title-required"
  | "title-too-long"
  | "description-too-long"
  | "due-invalid"
  | "bad-character";

export type TaskField = "title" | "description" | "dueDate";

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

  if (Object.keys(problems).length > 0) return { ok: false, problems };
  return {
    ok: true,
    values: {
      title,
      description: input.description.trim() === "" ? "" : input.description,
      priority: input.priority,
      dueDate: input.dueDate,
    },
  };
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
  }
}

export function toTaskValues(form: TaskFormValues): TaskValues {
  return { ...form, dueDate: form.dueDate === "" ? null : form.dueDate };
}

export function fromTask(task: Task): TaskFormValues {
  return {
    title: task.title,
    description: task.description,
    priority: task.priority,
    dueDate: task.dueDate ?? "",
  };
}
