import {
  HISTORY_URL,
  NOTE_HISTORY_URL,
  PROFILE_HISTORY_URL,
  parseHistoryReply,
  type HistorySection,
  type HistoryVersion,
} from "./history";
import { announceContentChange } from "./publishStatus";

const FAILED = "The request failed.";
const TIMEOUT_MS = 15000;

async function getHistory(url: string): Promise<HistoryVersion[]> {
  let parsed: HistoryVersion[] | null = null;
  try {
    const response = await fetch(url, { method: "GET", cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok) throw new Error(FAILED);
    parsed = parseHistoryReply(await response.json());
  } catch {
    throw new Error(FAILED);
  }
  if (parsed === null) throw new Error(FAILED);
  return parsed;
}

async function postRestore(url: string, body: Record<string, string>): Promise<void> {
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(FAILED);
  } catch {
    throw new Error(FAILED);
  }
}

export function loadHistory(section: HistorySection, id: string): Promise<HistoryVersion[]> {
  return getHistory(HISTORY_URL + "?section=" + encodeURIComponent(section) + "&id=" + encodeURIComponent(id));
}

export async function restoreVersion(section: HistorySection, id: string, versionId: string): Promise<void> {
  await postRestore(HISTORY_URL, { section, id, versionId });
  announceContentChange();
}

export function loadProfileHistory(): Promise<HistoryVersion[]> {
  return getHistory(PROFILE_HISTORY_URL);
}

export async function restoreProfileVersion(versionId: string): Promise<void> {
  await postRestore(PROFILE_HISTORY_URL, { versionId });
  announceContentChange();
}

export function loadNoteHistory(id: string): Promise<HistoryVersion[]> {
  return getHistory(NOTE_HISTORY_URL + "?id=" + encodeURIComponent(id));
}

export async function restoreNoteVersion(id: string, versionId: string): Promise<void> {
  await postRestore(NOTE_HISTORY_URL, { id, versionId });
}
