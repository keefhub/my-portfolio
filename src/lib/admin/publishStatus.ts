import { ADMIN_SECTIONS, type CountedId } from "@/lib/admin/sections";

export type NotLiveSection = "profile" | CountedId;
export type NotLiveChange = { section: NotLiveSection; id: string; title: string };
export type PublishStatus = { lastPublishedAt: string | null; changes: NotLiveChange[] };
export type PublishStatusState =
  | { phase: "loading" }
  | { phase: "ready"; status: PublishStatus }
  | { phase: "failed" };

export const PUBLISH_STATUS_URL: string = "/api/admin/publish/status/";
export const CONTENT_CHANGED_EVENT: string = "admin-content-changed";

export const PUBLISH_STATUS_MESSAGES = {
  none: "No changes waiting",
  neverPublished: "Not published since this update",
  unavailable: "The not-live count could not be loaded",
  heading: "Not live",
  listLabel: "Not live changes",
};

const SECTIONS: readonly string[] = ["profile", "experience", "projects", "certifications", "tech-stack", "blog-posts"];

export function notLiveLabel(count: number): string {
  if (count <= 0) return PUBLISH_STATUS_MESSAGES.none;
  if (count === 1) return "1 change not live";
  return `${count} changes not live`;
}

export function lastPublishedLabel(at: string | null): string {
  if (at === null) return PUBLISH_STATUS_MESSAGES.neverPublished;
  const time = new Date(at);
  if (Number.isNaN(time.getTime())) return PUBLISH_STATUS_MESSAGES.neverPublished;
  const iso = time.toISOString();
  return "Last published " + iso.slice(0, 10) + " " + iso.slice(11, 16) + " UTC";
}

export function changeLabel(change: NotLiveChange): string {
  if (change.section === "profile") return "Profile";
  const label = ADMIN_SECTIONS.find((section) => section.id === change.section)?.label ?? change.section;
  return `${label}: ${change.title}`;
}

export function parsePublishStatus(body: unknown): PublishStatus | null {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return null;
  const item = body as Record<string, unknown>;
  let lastPublishedAt: string | null = null;
  if (item.lastPublishedAt !== null) {
    if (typeof item.lastPublishedAt !== "string") return null;
    const time = new Date(item.lastPublishedAt);
    if (Number.isNaN(time.getTime())) return null;
    lastPublishedAt = time.toISOString();
  }
  if (!Array.isArray(item.changes)) return null;
  const changes: NotLiveChange[] = [];
  for (const entry of item.changes) {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) return null;
    const change = entry as Record<string, unknown>;
    if (typeof change.section !== "string" || !SECTIONS.includes(change.section)) return null;
    if (typeof change.id !== "string" || change.id === "") return null;
    if (typeof change.title !== "string") return null;
    changes.push({ section: change.section as NotLiveSection, id: change.id, title: change.title });
  }
  return { lastPublishedAt, changes };
}

export async function fetchPublishStatus(): Promise<PublishStatus | null> {
  try {
    const response = await fetch(PUBLISH_STATUS_URL, {
      method: "GET",
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });
    if (response.status !== 200) return null;
    return parsePublishStatus(await response.json());
  } catch {
    return null;
  }
}

export function announceContentChange(): void {
  try {
    if (typeof window === "undefined") return;
    window.dispatchEvent(new Event(CONTENT_CHANGED_EVENT));
  } catch {
    // Announcing is best effort; a failure must never break a save.
  }
}
