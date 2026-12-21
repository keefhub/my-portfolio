// Calm UI system: the shared words. Build every label from here so the same idea reads the same everywhere.
// Add the product's own things to `Thing`.

export type Thing = "task" | "note" | "entry" | "card" | "tag" | "column";

export const CANCEL_LABEL = "Cancel";
export const KEEP_EDITING_LABEL = "Keep editing";
export const LEAVE_LABEL = "Leave without saving";
export const LEAVE_QUESTION = "Leave without saving?";
export const TRY_AGAIN = "Try again.";

export const addLabel = (thing: Thing): string => `Add ${thing}`;
export const saveLabel = (thing: Thing): string => `Save ${thing}`;
export const deleteLabel = (thing: Thing): string => `Delete ${thing}`;

/** "The task could not be saved. Try again." */
export function failedSentence(theThing: string, done: string, canRetry = true): string {
  const sentence = `${theThing.charAt(0).toUpperCase()}${theThing.slice(1)} could not be ${done}.`;
  return canRetry ? `${sentence} ${TRY_AGAIN}` : sentence;
}

/** "Delete Netflix? This cannot be undone." */
export function deleteQuestion(name: string): string {
  return `Delete ${name}? This cannot be undone.`;
}

/** "No notes yet." Empty states are sentences, so they end with a full stop. */
export function emptySentence(plural: string): string {
  return `No ${plural} yet.`;
}
