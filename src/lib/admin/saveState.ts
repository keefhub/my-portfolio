export type SaveState = "saved" | "unsaved";

export const SAVE_STATE_TEXT: Record<SaveState, string> = {
  saved: "Saved",
  unsaved: "Unsaved changes",
};

export const LEAVE_MESSAGES = {
  title: "Leave without saving?",
  body: "Your edits have not been saved. If you leave now they will be lost.",
  stay: "Stay",
  leave: "Leave without saving",
} as const;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function sameContent(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b)) return false;
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
      if (!sameContent(a[i], b[i])) return false;
    }
    return true;
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const keysA = Object.keys(a);
    const keysB = Object.keys(b);
    if (keysA.length !== keysB.length) return false;
    for (const key of keysA) {
      if (!Object.prototype.hasOwnProperty.call(b, key)) return false;
      if (!sameContent(a[key], b[key])) return false;
    }
    return true;
  }
  return false;
}

export function saveStateOf(saved: unknown, current: unknown): SaveState {
  return sameContent(saved, current) ? "saved" : "unsaved";
}

export const AUTOSAVE_DELAY_MS = 2000;
