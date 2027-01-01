import "server-only";
import { randomUUID } from "node:crypto";
import { readFile, rename, writeFile } from "node:fs/promises";

const PREFIX = "stand-in:";

export function standInPath(setting: string | undefined): string | null {
  if (typeof setting !== "string" || !setting.startsWith(PREFIX)) return null;
  const rest = setting.slice(PREFIX.length);
  return rest === "" ? null : rest;
}

function unreachable(): Error {
  return Object.assign(new Error("connect ECONNREFUSED 10.1.2.3:5432 (password-marker-standin)"), {
    code: "ECONNREFUSED",
  });
}

async function readFileObject(filePath: string): Promise<Record<string, unknown> | null> {
  let text: string;
  try {
    text = await readFile(filePath, "utf8");
  } catch (error) {
    if (typeof error === "object" && error !== null && (error as { code?: unknown }).code === "ENOENT") return null;
    throw unreachable();
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw unreachable();
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw unreachable();
  const file = parsed as Record<string, unknown>;
  if (file.unreachable === true) throw unreachable();
  return file;
}

export async function readStandIn(filePath: string): Promise<unknown | null> {
  const file = await readFileObject(filePath);
  if (file === null) return null;
  const profile = file.profile;
  return profile === undefined ? null : profile;
}

async function writeFileObject(filePath: string, next: Record<string, unknown>): Promise<void> {
  const temporary = `${filePath}.${process.pid}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, JSON.stringify(next), "utf8");
    await rename(temporary, filePath);
  } catch {
    throw unreachable();
  }
}

export async function writeStandIn(filePath: string, content: unknown, versions?: unknown[]): Promise<void> {
  const existing = await readFileObject(filePath);
  const next: Record<string, unknown> = {
    ...(existing ?? {}),
    profile: content,
    updatedAt: { ...updatedAtOf(existing), profile: new Date().toISOString() },
  };
  if (versions !== undefined) {
    const all = plainObject(existing?.entryHistory);
    all.profile = { ...plainObject(all.profile), profile: versions };
    next.entryHistory = all;
  }
  await writeFileObject(filePath, next);
}

function updatedAtOf(file: Record<string, unknown> | null): Record<string, unknown> {
  const map = file?.updatedAt;
  return typeof map === "object" && map !== null && !Array.isArray(map) ? (map as Record<string, unknown>) : {};
}

export async function readStandInValue(filePath: string, key: string): Promise<unknown> {
  const file = await readFileObject(filePath);
  if (file === null) return undefined;
  return file[key];
}

export async function writeStandInValue(filePath: string, key: string, value: unknown): Promise<void> {
  const existing = await readFileObject(filePath);
  await writeFileObject(filePath, { ...(existing ?? {}), [key]: value });
}

export async function readStandInImages(filePath: string): Promise<unknown[]> {
  const file = await readFileObject(filePath);
  if (file === null) return [];
  return Array.isArray(file.images) ? file.images : [];
}

export async function writeStandInImages(filePath: string, images: unknown[]): Promise<void> {
  const existing = await readFileObject(filePath);
  await writeFileObject(filePath, { ...(existing ?? {}), images });
}

export async function readStandInList(filePath: string, key: string): Promise<unknown[]> {
  const file = await readFileObject(filePath);
  if (file === null) return [];
  const value = file[key];
  return Array.isArray(value) ? value : [];
}

function plainObject(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? { ...(value as Record<string, unknown>) }
    : {};
}

export async function readStandInHistory(filePath: string, key: string, id: string): Promise<unknown[]> {
  const file = await readFileObject(filePath);
  if (file === null) return [];
  const versions = plainObject(plainObject(file.entryHistory)[key])[id];
  return Array.isArray(versions) ? versions : [];
}

// Replaces each named list in one file write, keeping every other key.
export async function writeStandInLists(filePath: string, lists: Record<string, unknown[]>): Promise<void> {
  const existing = await readFileObject(filePath);
  await writeFileObject(filePath, { ...(existing ?? {}), ...lists });
}

type StandInHistoryEdit = { id: string; versions: unknown[] | null };

// `edits` keeps the edit-time map (`updatedAt[key][id]`) in step with the list in the same file write:
// `stamp` ids get the current time, `remove` ids lose their entry.
export async function writeStandInList(
  filePath: string,
  key: string,
  list: unknown[],
  edits?: {
    stamp?: string[];
    remove?: string[];
    history?: StandInHistoryEdit | StandInHistoryEdit[];
    // Other lists replaced in the same file write.
    lists?: Record<string, unknown[]>;
  },
): Promise<void> {
  const existing = await readFileObject(filePath);
  const next: Record<string, unknown> = { ...(existing ?? {}), ...(edits?.lists ?? {}), [key]: list };
  if (edits !== undefined) {
    const map = updatedAtOf(existing);
    const entries: Record<string, unknown> =
      typeof map[key] === "object" && map[key] !== null && !Array.isArray(map[key])
        ? { ...(map[key] as Record<string, unknown>) }
        : {};
    const now = new Date().toISOString();
    for (const id of edits.stamp ?? []) entries[id] = now;
    for (const id of edits.remove ?? []) delete entries[id];
    next.updatedAt = { ...map, [key]: entries };
    if (edits.history !== undefined) {
      const all = plainObject(existing?.entryHistory);
      const table = plainObject(all[key]);
      for (const change of Array.isArray(edits.history) ? edits.history : [edits.history]) {
        if (change.versions === null) delete table[change.id];
        else table[change.id] = change.versions;
      }
      if (Object.keys(table).length === 0) delete all[key];
      else all[key] = table;
      next.entryHistory = all;
    }
  }
  await writeFileObject(filePath, next);
}
