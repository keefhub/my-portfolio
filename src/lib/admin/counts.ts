import type { CountedId } from "./sections";

export const COUNT_URLS: Record<CountedId, string> = {
  experience: "/api/admin/experience/",
  projects: "/api/admin/projects/",
  certifications: "/api/admin/certifications/",
  "tech-stack": "/api/admin/tech-stack/",
  "blog-posts": "/api/admin/blog-posts/",
};

export const COUNT_MESSAGES = { unavailable: "The counts could not be loaded." };

export type SectionCounts = Record<CountedId, number | null>;

export type CountsState = { phase: "loading" } | { phase: "ready"; counts: SectionCounts };

const IDS = Object.keys(COUNT_URLS) as CountedId[];

export type RawLists = Record<CountedId, unknown[] | null>;

async function loadOne(url: string): Promise<unknown[] | null> {
  try {
    const response = await fetch(url, {
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });
    if (response.status !== 200) return null;
    const body: unknown = await response.json();
    if (typeof body !== "object" || body === null) return null;
    const entries = (body as { entries?: unknown }).entries;
    return Array.isArray(entries) ? entries : null;
  } catch {
    return null;
  }
}

export async function loadLists(): Promise<RawLists> {
  const values = await Promise.all(IDS.map((id) => loadOne(COUNT_URLS[id])));
  const lists = {} as RawLists;
  IDS.forEach((id, index) => {
    lists[id] = values[index];
  });
  return lists;
}

export function countsOf(lists: RawLists): SectionCounts {
  const counts = {} as SectionCounts;
  IDS.forEach((id) => {
    const list = lists[id];
    counts[id] = list === null ? null : list.length;
  });
  return counts;
}

export async function loadCounts(): Promise<SectionCounts> {
  return countsOf(await loadLists());
}

export function anyUnavailable(state: CountsState): boolean {
  return state.phase === "ready" && IDS.some((id) => state.counts[id] === null);
}

export function countLabel(state: CountsState, id: CountedId): string {
  if (state.phase === "loading") return "…";
  const value = state.counts[id];
  return value === null ? "–" : String(value);
}

export function entriesLabel(state: CountsState, id: CountedId): string {
  return "Entries: " + countLabel(state, id);
}
