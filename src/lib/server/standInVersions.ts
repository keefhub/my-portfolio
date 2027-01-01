import "server-only";
import { HISTORY_LIMIT } from "@/lib/server/historySql";

export type StandInVersion = { id: string; savedAt: string; status?: "draft" | "published"; data: unknown };

export function asStandInVersion(value: unknown): StandInVersion | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const item = value as Record<string, unknown>;
  if (typeof item.id !== "string" || typeof item.savedAt !== "string" || !("data" in item)) return null;
  const version: StandInVersion = { id: item.id, savedAt: item.savedAt, data: item.data };
  if (item.status === "draft" || item.status === "published") version.status = item.status;
  return version;
}

export function sameStoredJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b)) return false;
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
      if (!sameStoredJson(a[i], b[i])) return false;
    }
    return true;
  }
  if (typeof a === "object" && a !== null && typeof b === "object" && b !== null) {
    const x = a as Record<string, unknown>;
    const y = b as Record<string, unknown>;
    const keys = Object.keys(x);
    if (keys.length !== Object.keys(y).length) return false;
    for (const key of keys) {
      if (!Object.prototype.hasOwnProperty.call(y, key)) return false;
      if (!sameStoredJson(x[key], y[key])) return false;
    }
    return true;
  }
  return false;
}

// The versions to store after a write, or null when the content is unchanged. `before` is the element as stored
// just before the write; it is compared only when the item has no version yet.
export function versionsAfter(
  stored: unknown[],
  data: unknown,
  status: "draft" | "published" | undefined,
  before: { data: unknown; status?: "draft" | "published" } | null,
): unknown[] | null {
  const latest = stored.length > 0 ? asStandInVersion(stored[stored.length - 1]) : null;
  const baseline = latest !== null ? { data: latest.data, status: latest.status } : before;
  if (baseline !== null && sameStoredJson(baseline.data, data) && baseline.status === status) return null;
  let top = 0;
  for (const element of stored) {
    const id = Number.parseInt(asStandInVersion(element)?.id ?? "", 10);
    if (Number.isFinite(id) && id > top) top = id;
  }
  const added: StandInVersion = { id: String(top + 1), savedAt: new Date().toISOString(), data };
  if (status !== undefined) added.status = status;
  return [...stored, added].slice(-HISTORY_LIMIT);
}
