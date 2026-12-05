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

export async function loadHistory(
  section: HistorySection,
  id: string,
): Promise<HistoryVersion[]> {
  let parsed: HistoryVersion[] | null = null;
  try {
    const response = await fetch(
      HISTORY_URL +
        "?section=" +
        encodeURIComponent(section) +
        "&id=" +
        encodeURIComponent(id),
      { method: "GET", cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) },
    );
    if (!response.ok) throw new Error(FAILED);
    parsed = parseHistoryReply(await response.json());
  } catch {
    throw new Error(FAILED);
  }
  if (parsed === null) throw new Error(FAILED);
  return parsed;
}

export async function restoreVersion(
  section: HistorySection,
  id: string,
  versionId: string,
): Promise<void> {
  try {
    const response = await fetch(HISTORY_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ section, id, versionId }),
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(FAILED);
  } catch {
    throw new Error(FAILED);
  }
  announceContentChange();
}

export async function loadProfileHistory(): Promise<HistoryVersion[]> {
  let parsed: HistoryVersion[] | null = null;
  try {
    const response = await fetch(PROFILE_HISTORY_URL, {
      method: "GET",
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(FAILED);
    parsed = parseHistoryReply(await response.json());
  } catch {
    throw new Error(FAILED);
  }
  if (parsed === null) throw new Error(FAILED);
  return parsed;
}

export async function restoreProfileVersion(versionId: string): Promise<void> {
  try {
    const response = await fetch(PROFILE_HISTORY_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ versionId }),
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(FAILED);
  } catch {
    throw new Error(FAILED);
  }
  announceContentChange();
}

export async function loadNoteHistory(id: string): Promise<HistoryVersion[]> {
  let parsed: HistoryVersion[] | null = null;
  try {
    const response = await fetch(NOTE_HISTORY_URL + "?id=" + encodeURIComponent(id), {
      method: "GET",
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(FAILED);
    parsed = parseHistoryReply(await response.json());
  } catch {
    throw new Error(FAILED);
  }
  if (parsed === null) throw new Error(FAILED);
  return parsed;
}

export async function restoreNoteVersion(id: string, versionId: string): Promise<void> {
  try {
    const response = await fetch(NOTE_HISTORY_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id, versionId }),
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(FAILED);
  } catch {
    throw new Error(FAILED);
  }
}
