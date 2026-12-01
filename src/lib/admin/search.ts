import type { CountedId } from "./sections";
import { ADMIN_SECTIONS } from "./sections";
import type { ListEntry } from "./list";
import { experienceFromData, type ExperienceContent } from "./experience";
import { projectFromData, projectLabel } from "./projects";
import { certificationFromData, certificationLabel } from "./certifications";
import { techFromData, techLabel } from "./techstack";
import { blogPostFromData, blogPostLabel } from "./blogposts";

export type SearchStatus = "Draft" | "Published";
export type SearchItem = { section: CountedId; sectionLabel: string; id: string; title: string; status: SearchStatus | null };
export type SearchLists = Record<CountedId, SearchItem[] | null>;
export type SearchIndex = { phase: "loading" } | { phase: "ready"; lists: SearchLists };
export type SearchOpenRequest = { section: CountedId; id: string; nonce: number };
export type ListScreenHooks = { openEntryId?: string | null; onSearchItems?: (section: CountedId, items: SearchItem[]) => void };
export type SearchOutcome = { query: string; results: SearchItem[]; total: number; unavailable: string[] };

export const SEARCH_LIMIT: number = 8;

export const SEARCH_MESSAGES = {
  label: "Search entries",
  openButton: "Search",
  resultsLabel: "Search results",
  searching: "Searching…",
  narrow: "Keep typing to narrow the results",
  notFound: "That entry could not be found.",
  noMatch(text: string): string {
    return `No entries match "${text}"`;
  },
  unavailable(names: readonly string[]): string {
    return `Some sections could not be searched: ${names.join(", ")}`;
  },
};

const MENU_ORDER: readonly CountedId[] = ["experience", "projects", "certifications", "tech-stack", "blog-posts"];

function sectionLabelOf(section: CountedId): string {
  return ADMIN_SECTIONS.find((entry) => entry.id === section)?.label ?? section;
}

export function experienceSearchTitle(content: ExperienceContent): string {
  return `${content.title}, ${content.company}`;
}

export function itemsFromEntries<T>(
  section: CountedId,
  entries: readonly ListEntry<T>[],
  title: (content: T) => string,
  status?: (content: T) => SearchStatus,
): SearchItem[] {
  const sectionLabel = sectionLabelOf(section);
  return entries.map((entry) => ({
    section,
    sectionLabel,
    id: entry.id,
    title: title(entry.content),
    status: status ? status(entry.content) : null,
  }));
}

function isRawEntry(value: unknown): value is { id: string; position: number; content: Record<string, unknown> } {
  if (typeof value !== "object" || value === null) return false;
  const entry = value as { id?: unknown; position?: unknown; content?: unknown };
  return (
    typeof entry.id === "string" &&
    typeof entry.position === "number" &&
    Number.isFinite(entry.position) &&
    typeof entry.content === "object" &&
    entry.content !== null &&
    !Array.isArray(entry.content)
  );
}

export function itemsFromRaw(section: CountedId, entries: unknown[] | null): SearchItem[] | null {
  if (entries === null) return null;
  if (!entries.every(isRawEntry)) return null;
  const typed = entries as { id: string; position: number; content: unknown }[];
  switch (section) {
    case "experience":
      return itemsFromEntries(
        section,
        typed.map((e) => ({ id: e.id, position: e.position, content: experienceFromData(e.content) })),
        experienceSearchTitle,
      );
    case "projects":
      return itemsFromEntries(
        section,
        typed.map((e) => ({ id: e.id, position: e.position, content: projectFromData(e.content) })),
        projectLabel,
      );
    case "certifications":
      return itemsFromEntries(
        section,
        typed.map((e) => ({ id: e.id, position: e.position, content: certificationFromData(e.content) })),
        certificationLabel,
      );
    case "tech-stack":
      return itemsFromEntries(
        section,
        typed.map((e) => ({ id: e.id, position: e.position, content: techFromData(e.content) })),
        techLabel,
      );
    case "blog-posts":
      return itemsFromEntries(
        section,
        typed.map((e) => ({ id: e.id, position: e.position, content: blogPostFromData(e.content) })),
        blogPostLabel,
        (content) => content.status,
      );
  }
}

export function listsFromRaw(raw: Record<CountedId, unknown[] | null>): SearchLists {
  return {
    experience: itemsFromRaw("experience", raw.experience),
    projects: itemsFromRaw("projects", raw.projects),
    certifications: itemsFromRaw("certifications", raw.certifications),
    "tech-stack": itemsFromRaw("tech-stack", raw["tech-stack"]),
    "blog-posts": itemsFromRaw("blog-posts", raw["blog-posts"]),
  };
}

export function runSearch(lists: SearchLists, text: string): SearchOutcome {
  const query = text.trim();
  if (query === "") return { query, results: [], total: 0, unavailable: [] };
  const needle = query.toLowerCase();
  const matches: SearchItem[] = [];
  const unavailable: string[] = [];
  for (const section of MENU_ORDER) {
    const list = lists[section];
    if (list === null) {
      unavailable.push(sectionLabelOf(section));
      continue;
    }
    for (const item of list) {
      if (item.title.toLowerCase().includes(needle)) matches.push(item);
    }
  }
  return { query, results: matches.slice(0, SEARCH_LIMIT), total: matches.length, unavailable };
}
