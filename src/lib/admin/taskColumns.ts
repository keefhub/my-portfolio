// The rules for a task board column's name, shared by the server and the browser. Client-safe: no server code.

export type TaskColumn = { id: string; name: string };

export const COLUMN_NAME_LIMIT = 60;
export const START_COLUMN_NAMES: readonly string[] = ["To do", "In progress", "Done"];

export const COLUMN_NAME_PROBLEMS = ["name-required", "name-too-long", "name-bad-character"] as const;
export type ColumnNameProblem = (typeof COLUMN_NAME_PROBLEMS)[number] | "duplicate";

// What two names are compared by: the same name in other capitals is the same name.
export function columnKey(name: string): string {
  return name.trim().toLowerCase();
}

export function checkColumnName(
  input: string,
  columns: readonly TaskColumn[],
  selfId?: string,
): { ok: true; name: string } | { ok: false; problem: ColumnNameProblem } {
  const name = input.trim();
  if (name === "") return { ok: false, problem: "name-required" };
  if (Array.from(name).length > COLUMN_NAME_LIMIT) return { ok: false, problem: "name-too-long" };
  if (name.includes("\u0000")) return { ok: false, problem: "name-bad-character" };
  const key = columnKey(name);
  if (columns.some((column) => column.id !== selfId && columnKey(column.name) === key)) {
    return { ok: false, problem: "duplicate" };
  }
  return { ok: true, name };
}

export function columnProblemMessage(problem: ColumnNameProblem): string {
  switch (problem) {
    case "name-required":
      return "A column needs a name.";
    case "name-too-long":
      return `A column name can have at most ${COLUMN_NAME_LIMIT} characters.`;
    case "name-bad-character":
      return "Remove the character that cannot be saved.";
    case "duplicate":
      return "A column with this name already exists.";
  }
}

export function columnRemoveQuestion(name: string): string {
  return `Delete the column "${name}"?`;
}

export const DONE_COLUMN_LABEL = "Done column";
export const MARK_DONE_LABEL = "Mark as done column";
export const CLEAR_DONE_LABEL = "Clear done column";

export const TASK_COLUMN_MESSAGES: {
  saveFailed: string;
  removeFailed: string;
  loadFailed: string;
  loading: string;
  empty: string;
  added: string;
  renamed: string;
  removed: string;
  hasTasks: string;
  doneSaved: string;
  doneFailed: string;
} = {
  saveFailed: "The column could not be saved. Try again.",
  removeFailed: "The column could not be deleted. Try again.",
  loadFailed: "The board could not be loaded.",
  loading: "Loading the board…",
  empty: "No columns yet",
  added: "Column added",
  renamed: "Column renamed",
  removed: "Column deleted.",
  hasTasks: "This column still holds tasks. Move them to another column first.",
  doneSaved: "Done column saved",
  doneFailed: "The done column could not be saved. Try again.",
};
