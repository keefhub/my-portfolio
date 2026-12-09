import "server-only";
import { noteHashOf, splitNote, type NotePart } from "@/lib/server/noteParts";

// The text of a task for Ask: only its title, description, checklist items and notes, with no label, tick, date or id.

export type TaskSearchText = { title: string; description: string; items: string[]; notes: string[] };

export const TASK_PIECE_CAP = 32;

export function taskTextOf(task: TaskSearchText): string {
  return task.description + "\n" + task.items.join("\n") + "\n" + task.notes.join("\n");
}

export function taskHashOf(task: TaskSearchText): string {
  return noteHashOf(task.title, taskTextOf(task));
}

export function taskPartsOf(task: TaskSearchText): NotePart[] {
  const text = taskTextOf(task);
  if (text.trim() === "") {
    if (task.title.trim() === "") return [];
    return [{ ordinal: 0, headingPath: task.title, content: task.title }];
  }
  return splitNote(task.title, text).slice(0, TASK_PIECE_CAP);
}
