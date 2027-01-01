// The rules for a task's dated notes, shared by the server and the browser. Client-safe: no server code.
export type TaskNote = { id: string; taskId: string; text: string; date: string; edited: boolean };

export const NOTE_TEXT_PROBLEMS = ["text-required", "text-too-long", "text-bad-character"] as const;

export type NoteTextProblem = (typeof NOTE_TEXT_PROBLEMS)[number];

export type NoteProblem = NoteTextProblem | "too-many";

export const NOTE_TEXT_LIMIT = 5000;

export const NOTE_LIMIT = 200;

export function checkNoteText(
  input: string,
): { ok: true; text: string } | { ok: false; problem: NoteTextProblem } {
  const text = input.trim();
  if (text === "") return { ok: false, problem: "text-required" };
  if (Array.from(text).length > NOTE_TEXT_LIMIT) return { ok: false, problem: "text-too-long" };
  if (text.includes("\u0000")) return { ok: false, problem: "text-bad-character" };
  return { ok: true, text };
}

export function noteProblemMessage(problem: NoteProblem): string {
  switch (problem) {
    case "text-required":
      return "Write something for the note.";
    case "text-too-long":
      return `A note can be at most ${NOTE_TEXT_LIMIT} characters long.`;
    case "text-bad-character":
      return "Remove the character that cannot be saved.";
    case "too-many":
      return `A task can hold at most ${NOTE_LIMIT} notes.`;
  }
}

export const NOTE_MESSAGES: { saveFailed: string; deleteFailed: string; empty: string; edited: string } = {
  saveFailed: "The note could not be saved. Try again.",
  deleteFailed: "The note could not be deleted. Try again.",
  empty: "No notes yet.",
  edited: "Edited",
};

export function notePreview(text: string, limit: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  const chars = Array.from(flat);
  return chars.length > limit ? `${chars.slice(0, limit).join("")}…` : flat;
}

export function noteDeleteQuestion(text: string): string {
  return `Delete the note "${notePreview(text, 60)}" permanently? This cannot be undone.`;
}

export function notesOfTask(notes: readonly TaskNote[], taskId: string): TaskNote[] {
  return notes.filter((note) => note.taskId === taskId);
}

export { singaporeDay } from "./singaporeDay";
