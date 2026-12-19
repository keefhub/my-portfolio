import { Fragment, type ReactNode } from "react";
import Link from "next/link";
import {
  tagFilterHref,
  type FilterPost,
  type TagChoice,
  type TagSelection,
} from "@/lib/blog/types";

export interface FilterEntry {
  post: FilterPost;
  card: ReactNode;
}

interface BlogTagViewProps {
  choices: TagChoice[];
  selection: TagSelection;
  featured: FilterEntry | null;
  rows: FilterEntry[];
  /** True when there are no published posts at all. */
  empty?: boolean;
}

const chipBase =
  "inline-block max-w-full [overflow-wrap:anywhere] rounded-full border px-3 py-1 text-sm transition-colors duration-300";
const chipOn =
  "border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--on-accent-primary)]";
const chipOff =
  "border-[var(--border)] text-[var(--muted)] hover:text-[var(--accent-primary)]";

export default function BlogTagView({
  choices,
  selection,
  featured,
  rows,
  empty = false,
}: BlogTagViewProps) {
  let chosenKey: string | null;
  switch (selection.kind) {
    case "all":
    case "unknown":
      chosenKey = null;
      break;
    case "tag":
      chosenKey = selection.choice.key;
      break;
    default: {
      const never: never = selection;
      return never;
    }
  }

  return (
    <>
      {!empty && (
        <nav aria-label="Blog tags" className="mb-10">
          <ul className="flex flex-wrap gap-2 list-none p-0 m-0">
            <li className="max-w-full">
              <Link
                href="/blog/"
                aria-current={chosenKey === null ? "page" : undefined}
                className={`${chipBase} ${chosenKey === null ? chipOn : chipOff}`}
              >
                All
              </Link>
            </li>
            {choices.map((c) => (
              <li key={c.key} className="max-w-full">
                <Link
                  href={tagFilterHref(c.key)}
                  aria-current={chosenKey === c.key ? "page" : undefined}
                  className={`${chipBase} ${chosenKey === c.key ? chipOn : chipOff}`}
                >
                  {c.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}

      {selection.kind === "unknown" && (
        <p className="mb-10 text-[var(--muted)] [overflow-wrap:anywhere]">
          {`No posts have the tag "${selection.typed}". Showing all posts.`}
        </p>
      )}

      {featured && (
        <section className="mb-16" aria-labelledby="featured-heading">
          <h2
            id="featured-heading"
            className="text-sm font-semibold uppercase tracking-widest text-[var(--accent-primary)] mb-6"
          >
            Featured
          </h2>
          {featured.card}
        </section>
      )}

      {(rows.length > 0 || empty) && (
        <section aria-labelledby="all-posts-heading">
          <h2
            id="all-posts-heading"
            className="text-sm font-semibold uppercase tracking-widest text-[var(--muted-soft)] mb-6"
          >
            All Posts
          </h2>
          {empty ? (
            <p className="text-[var(--muted)] italic">
              No posts yet — check back soon!
            </p>
          ) : (
            <div className="border-t border-[var(--border)]">
              {rows.map((e) => (
                <Fragment key={e.post.slug}>{e.card}</Fragment>
              ))}
            </div>
          )}
        </section>
      )}
    </>
  );
}
