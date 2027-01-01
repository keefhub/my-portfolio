import type { CountedId } from "./sections";

export type HistorySection = Extract<CountedId, "experience" | "projects" | "certifications" | "tech-stack" | "blog-posts">;

export const HISTORY_SECTIONS: readonly HistorySection[] = ["experience", "projects", "certifications", "tech-stack", "blog-posts"];

export function isHistorySection(value: unknown): value is HistorySection {
  return typeof value === "string" && (HISTORY_SECTIONS as readonly string[]).includes(value);
}

export const VERSION_ID_PATTERN: RegExp = /^[0-9]{1,18}$/;
export const POST_SLUG_PATTERN: RegExp = /^[a-z0-9-]+$/;

export type HistoryVersion = {
  id: string;
  savedAt: string;
  title: string;
  status: "Draft" | "Published" | null;
  current: boolean;
};

export const HISTORY_URL: string = "/api/admin/history/";

const MAX_VERSIONS = 20;

export function savedAtLabel(iso: string): string {
  const time = new Date(iso).getTime();
  if (Number.isNaN(time)) return "";
  const normal = new Date(time).toISOString();
  return normal.slice(0, 10) + " " + normal.slice(11, 16) + " UTC";
}

export function parseHistoryReply(body: unknown): HistoryVersion[] | null {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return null;
  const versions = (body as { versions?: unknown }).versions;
  if (!Array.isArray(versions) || versions.length > MAX_VERSIONS) return null;
  const parsed: HistoryVersion[] = [];
  for (const raw of versions) {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
    const item = raw as Record<string, unknown>;
    if (typeof item.id !== "string" || !VERSION_ID_PATTERN.test(item.id)) return null;
    if (typeof item.savedAt !== "string") return null;
    const time = new Date(item.savedAt).getTime();
    if (Number.isNaN(time)) return null;
    if (typeof item.title !== "string") return null;
    if (item.status !== "Draft" && item.status !== "Published" && item.status !== null) return null;
    if (typeof item.current !== "boolean") return null;
    parsed.push({
      id: item.id,
      savedAt: new Date(time).toISOString(),
      title: item.title,
      status: item.status,
      current: item.current,
    });
  }
  return parsed;
}

export const HISTORY_MESSAGES = {
  loading: "Loading history…",
  loadFailed: "The history could not be loaded.",
  empty: "No earlier saves yet.",
  current: "Current",
  restore: "Restore",
  confirmRestore: "Confirm restore",
  cancelRestore: "Cancel restore",
  restored: "Save restored",
  restoreFailed: "The save could not be restored. Try again, and check that you are signed in as the owner.",
  reloadFailed: "The save was restored, but the entry could not be reloaded. Reload the panel.",
  region: "Entry history",
  listLabel: "Saved versions",
  toggle: "History",
  restoreQuestion(unsaved: boolean): string {
    return unsaved
      ? "Restore this save? Your unsaved changes will be lost."
      : "Restore this save? It replaces the current saved content.";
  },
};

export type HistoryTarget = HistorySection | "profile" | "study-notes";

export const PROFILE_HISTORY_URL: string = "/api/admin/history/profile/";

export const NOTE_HISTORY_URL: string = "/api/admin/history/study-notes/";

export const PROFILE_HISTORY_MESSAGES = {
  empty: "No saved versions yet.",
  restored: "Restored",
  restoreFailed: "The version could not be restored.",
  reloadFailed: "The version was restored, but the profile could not be reloaded. Reload the panel.",
  restoreQuestion(unsaved: boolean): string {
    return unsaved
      ? "Restore this version? Your unsaved edits will be replaced."
      : "Restore this version? It replaces the current saved profile.";
  },
};
