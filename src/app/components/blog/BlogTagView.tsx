import type { MouseEvent } from "react";
import Link from "next/link";
import {
  tagFilterHref,
  type TagChoice,
  type TagSelection,
} from "@/lib/blog/types";

interface BlogTagViewProps {
  choices: TagChoice[];
  selection: TagSelection;
  /** True when there are no published posts at all. */
  empty?: boolean;
  /** Click handler for the choices row (capture phase); none on the server-drawn fallback. */
  onChoose?: (e: MouseEvent<HTMLElement>) => void;
}

const chipBase =
  "inline-block max-w-full [overflow-wrap:anywhere] rounded-full border px-3 py-1 text-sm transition-colors duration-300";
const chipOn =
  "border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--on-accent-primary)]";
const chipOff =
  "border-[var(--border)] text-[var(--muted)] hover:text-[var(--accent-primary)]";

// The tag row and the unknown-tag note. The post cards are not here: they are
// drawn once by the server in BlogIndex and only shown or hidden.
export default function BlogTagView({
  choices,
  selection,
  empty = false,
  onChoose,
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
        <nav
          aria-label="Blog tags"
          className="mb-10"
          onClickCapture={onChoose}
        >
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
    </>
  );
}
