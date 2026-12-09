// The rules for a task's checklist items, shared by the server and the browser. Client-safe: no server code.

export type ChecklistItem = { id: string; taskId: string; text: string; done: boolean };

export const CHECKLIST_TEXT_PROBLEMS = ["text-required", "text-too-long", "text-bad-character"] as const;

export type ChecklistTextProblem = (typeof CHECKLIST_TEXT_PROBLEMS)[number];

export type ChecklistProblem = ChecklistTextProblem | "too-many";

export const CHECKLIST_TEXT_LIMIT = 200;

export const CHECKLIST_ITEM_LIMIT = 100;

export function checkItemText(
  input: string,
): { ok: true; text: string } | { ok: false; problem: ChecklistTextProblem } {
  const text = input.trim();
  if (text === "") return { ok: false, problem: "text-required" };
  if (Array.from(text).length > CHECKLIST_TEXT_LIMIT) return { ok: false, problem: "text-too-long" };
  if (text.includes("\u0000")) return { ok: false, problem: "text-bad-character" };
  return { ok: true, text };
}

export function checklistProblemMessage(problem: ChecklistProblem): string {
  switch (problem) {
    case "text-required":
      return "Write something for the item.";
    case "text-too-long":
      return `An item can be at most ${CHECKLIST_TEXT_LIMIT} characters long.`;
    case "text-bad-character":
      return "Remove the character that cannot be saved.";
    case "too-many":
      return `A task can hold at most ${CHECKLIST_ITEM_LIMIT} checklist items.`;
  }
}

export const CHECKLIST_MESSAGES: { saveFailed: string; removeFailed: string; empty: string } = {
  saveFailed: "The item could not be saved. Try again.",
  removeFailed: "The item could not be removed. Try again.",
  empty: "No checklist items yet",
};

export function checklistRemoveQuestion(text: string): string {
  return `Remove the item "${text}" permanently? This cannot be undone.`;
}

export function itemsOfTask(items: readonly ChecklistItem[], taskId: string): ChecklistItem[] {
  return items.filter((item) => item.taskId === taskId);
}

export function checklistCount(items: readonly ChecklistItem[]): { done: number; total: number } {
  return { done: items.filter((item) => item.done).length, total: items.length };
}

export function checklistCountText(count: { done: number; total: number }): string {
  return `${count.done} of ${count.total} done`;
}
