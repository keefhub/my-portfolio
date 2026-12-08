import { formatDay, isDayText } from "@/lib/admin/calendar";
import type { TaskMove } from "@/lib/admin/taskMove";
import type { Task } from "@/lib/admin/tasks";

// The rules, texts, ordering and view helpers of the task board's sprints. Client-safe: shared by server and browser.

export type TaskSprint = { id: string; name: string; startDate: string; endDate: string };
export type TaskSprintLink = { taskId: string; sprintId: string };
export type SprintValues = { name: string; startDate: string; endDate: string };
export type SprintProblem =
  | "name-required"
  | "name-too-long"
  | "name-bad-character"
  | "duplicate"
  | "start-required"
  | "start-invalid"
  | "end-required"
  | "end-invalid"
  | "end-before-start";
export type SprintField = "name" | "startDate" | "endDate";

export const SPRINT_NAME_LIMIT = 100;

export const SPRINT_PROBLEMS: readonly SprintProblem[] = [
  "name-required",
  "name-too-long",
  "name-bad-character",
  "duplicate",
  "start-required",
  "start-invalid",
  "end-required",
  "end-invalid",
  "end-before-start",
];

export function isSprintProblem(value: unknown): value is SprintProblem {
  return typeof value === "string" && (SPRINT_PROBLEMS as readonly string[]).includes(value);
}

export function sprintKey(name: string): string {
  return name.trim().toLowerCase();
}

export function checkSprintValues(
  input: SprintValues,
  sprints: readonly TaskSprint[],
): { ok: true; values: SprintValues } | { ok: false; problems: Partial<Record<SprintField, SprintProblem>> } {
  const problems: Partial<Record<SprintField, SprintProblem>> = {};
  const name = input.name.trim();
  if (name === "") problems.name = "name-required";
  else if (Array.from(name).length > SPRINT_NAME_LIMIT) problems.name = "name-too-long";
  else if (name.includes("\u0000")) problems.name = "name-bad-character";
  else if (sprints.some((sprint) => sprintKey(sprint.name) === sprintKey(name))) problems.name = "duplicate";

  const { startDate, endDate } = input;
  if (startDate === "") problems.startDate = "start-required";
  else if (!isDayText(startDate)) problems.startDate = "start-invalid";
  if (endDate === "") problems.endDate = "end-required";
  else if (!isDayText(endDate)) problems.endDate = "end-invalid";
  if (problems.startDate === undefined && problems.endDate === undefined && endDate < startDate) {
    problems.endDate = "end-before-start";
  }

  if (Object.keys(problems).length > 0) return { ok: false, problems };
  return { ok: true, values: { name, startDate, endDate } };
}

export function sprintField(problem: SprintProblem): SprintField {
  if (problem.startsWith("start-")) return "startDate";
  if (problem.startsWith("end-")) return "endDate";
  return "name";
}

export function sprintProblemMessage(problem: SprintProblem): string {
  switch (problem) {
    case "name-required":
      return "A sprint needs a name.";
    case "name-too-long":
      return "A sprint name can have at most 100 characters.";
    case "name-bad-character":
      return "Remove the character that cannot be saved.";
    case "duplicate":
      return "A sprint with this name already exists.";
    case "start-required":
      return "Choose a start date.";
    case "start-invalid":
      return "Choose a real date for the start date.";
    case "end-required":
      return "Choose an end date.";
    case "end-invalid":
      return "Choose a real date for the end date.";
    case "end-before-start":
      return "The end date cannot be before the start date.";
  }
}

export const SPRINT_MESSAGES = {
  saveFailed: "The sprint could not be saved. Try again.",
  deleteFailed: "The sprint could not be deleted. Try again.",
  added: "Sprint added",
  deleted: "Sprint deleted",
  empty: "No sprints yet.",
  noTasks: "No tasks in this sprint.",
  showingAll: "Showing all tasks",
};

export const ALL_TASKS_LABEL = "All tasks";
export const NO_SPRINT_LABEL = "No sprint";
export const SHOW_SPRINT_LABEL = "Show sprint";
export const SPRINT_FIELD_LABEL = "Sprint";

export function showingText(name: string): string {
  return `Showing ${name}`;
}

export function sprintCardText(name: string): string {
  return `Sprint: ${name}`;
}

export function sprintRangeText(sprint: TaskSprint): string {
  return formatDay(sprint.startDate) + " to " + formatDay(sprint.endDate);
}

export function sprintDeleteQuestion(name: string, taskCount: number): string {
  const held = taskCount === 0 ? "no tasks" : taskCount === 1 ? "1 task" : `${taskCount} tasks`;
  return `Delete the sprint "${name}"? It holds ${held}. The tasks stay on the board; only the sprint is removed.`;
}

// Newest start first; the same start keeps the given order.
export function sortSprints(sprints: readonly TaskSprint[]): TaskSprint[] {
  return sprints
    .map((sprint, index) => ({ sprint, index }))
    .sort((a, b) => (a.sprint.startDate === b.sprint.startDate ? a.index - b.index : a.sprint.startDate < b.sprint.startDate ? 1 : -1))
    .map((entry) => entry.sprint);
}

export function readStoredSprint(value: unknown): (TaskSprint & { key: string }) | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const { id, name, key, startDate, endDate } = value as Record<string, unknown>;
  if (typeof id !== "string" || typeof name !== "string") return null;
  if (typeof startDate !== "string" || !isDayText(startDate)) return null;
  if (typeof endDate !== "string" || !isDayText(endDate)) return null;
  return { id, name, startDate, endDate, key: typeof key === "string" ? key : sprintKey(name) };
}

export function readStoredLink(value: unknown): TaskSprintLink | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const { taskId, sprintId } = value as Record<string, unknown>;
  if (typeof taskId !== "string" || typeof sprintId !== "string") return null;
  return { taskId, sprintId };
}

export function sprintOfTask(
  sprints: readonly TaskSprint[],
  links: readonly TaskSprintLink[],
  taskId: string,
): TaskSprint | null {
  const link = links.find((item) => item.taskId === taskId);
  if (link === undefined) return null;
  return sprints.find((sprint) => sprint.id === link.sprintId) ?? null;
}

export function tasksInView(tasks: readonly Task[], links: readonly TaskSprintLink[], sprintId: string | null): Task[] {
  if (sprintId === null) return [...tasks];
  const members = new Set(links.filter((link) => link.sprintId === sprintId).map((link) => link.taskId));
  return tasks.filter((task) => members.has(task.id));
}

// A move made while a sprint is shown speaks in places among the shown tasks; the server only knows all tasks.
export function translateMove(tasks: readonly Task[], shown: readonly Task[], move: TaskMove): TaskMove {
  if (shown.length === tasks.length || move.index === null) return move;
  const others = shown.filter((task) => task.columnId === move.columnId && task.id !== move.id);
  if (others.length === 0) return { ...move, index: null };
  const all = tasks.filter((task) => task.columnId === move.columnId && task.id !== move.id);
  if (move.index < others.length) {
    return { ...move, index: all.findIndex((task) => task.id === others[move.index as number].id) };
  }
  return { ...move, index: all.findIndex((task) => task.id === others[others.length - 1].id) + 1 };
}
