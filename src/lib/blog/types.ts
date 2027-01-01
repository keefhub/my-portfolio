/** Shared frontmatter shape — safe to import from any component */
export interface BlogFrontmatter {
  title: string;
  excerpt: string;
  date: string;
  slug: string;
  updated?: string;
  tags?: string[];
  draft?: boolean;
  featured?: boolean;
  coverImage?: string;
  coverAlt?: string;
  readingTime?: number;
}

/** Parsed blog post with frontmatter + raw markdown body */
export interface BlogPost extends BlogFrontmatter {
  content: string;
}

/**
 * A post without its markdown body — what list views receive.
 * Declared here rather than alongside the loader so components can import it
 * without reaching into a module that pulls in `fs`.
 */
export type BlogPostLite = Omit<BlogPost, "content">;

/**
 * Format an ISO date string for display.
 *
 * `timeZone: "UTC"` is required, not cosmetic: "2026-05-15" parses as UTC
 * midnight, so formatting in the local zone renders a different day either
 * side of UTC. Without it, HTML baked at build time disagrees with a client
 * re-render in another timezone and React reports a hydration mismatch.
 */
export function formatDate(dateStr: string): string {
  return new Date(dateStr).toLocaleDateString("en-SG", {
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });
}

/** The one key a blog tag is compared by: trimmed and lowercased. */
export function blogTagKey(tag: string): string {
  return tag.trim().toLowerCase();
}

/** One choice of the blog's tag row. `label` is the first spelling met. */
export interface TagChoice {
  key: string;
  label: string;
  count: number;
}

/**
 * The distinct tags of the given posts, blank tags skipped, most used first,
 * then by label. A post counts once for a tag it repeats.
 */
export function tagChoices(posts: readonly { tags?: string[] }[]): TagChoice[] {
  const byKey = new Map<string, TagChoice>();
  for (const post of posts) {
    const seen = new Set<string>();
    for (const raw of post.tags ?? []) {
      const key = blogTagKey(raw);
      if (key === "" || seen.has(key)) continue;
      seen.add(key);
      const existing = byKey.get(key);
      if (existing) existing.count += 1;
      else byKey.set(key, { key, label: raw.trim(), count: 1 });
    }
  }
  return [...byKey.values()].sort(
    (a, b) => b.count - a.count || a.label.localeCompare(b.label),
  );
}

/** Whether the post carries the tag with this key. */
export function postHasTag(post: { tags?: string[] }, key: string): boolean {
  return (post.tags ?? []).some((t) => blogTagKey(t) === key);
}

export type TagSelection =
  | { kind: "all" }
  | { kind: "tag"; choice: TagChoice }
  | { kind: "unknown"; typed: string };

/** Reads the `tag` address value against the known choices. */
export function resolveTagParam(
  raw: string | null,
  choices: readonly TagChoice[],
): TagSelection {
  if (raw === null) return { kind: "all" };
  const key = blogTagKey(raw);
  const choice = choices.find((c) => c.key === key);
  return choice ? { kind: "tag", choice } : { kind: "unknown", typed: raw };
}

/** The only builder of a tag filter address. */
export function tagFilterHref(tag: string): string {
  return "/blog/?tag=" + encodeURIComponent(tag);
}

/** What the client filter needs of a post: never a body or excerpt. */
export interface FilterPost {
  slug: string;
  tags: string[];
}
