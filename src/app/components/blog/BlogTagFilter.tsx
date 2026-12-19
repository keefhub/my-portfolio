"use client";

import type { MouseEvent } from "react";
import { useSearchParams } from "next/navigation";
import { postHasTag, resolveTagParam, type TagChoice } from "@/lib/blog/types";
import BlogTagView, { type FilterEntry } from "./BlogTagView";

interface BlogTagFilterProps {
  choices: TagChoice[];
  featured: FilterEntry | null;
  rows: FilterEntry[];
  empty?: boolean;
}

export default function BlogTagFilter({
  choices,
  featured,
  rows,
  empty = false,
}: BlogTagFilterProps) {
  const selection = resolveTagParam(useSearchParams().get("tag"), choices);

  // The router would answer a link back to /blog/ from a page that was opened
  // with a tag by reusing that page's kept entry (address unchanged). A choice
  // changes the address in place instead; the address is the only state.
  const choose = (e: MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const link = (e.target as Element).closest("nav a");
    const href = link?.getAttribute("href");
    if (!href) return;
    e.preventDefault();
    e.stopPropagation();
    window.history.pushState(null, "", href);
  };

  if (selection.kind === "tag") {
    const key = selection.choice.key;
    return (
      <div onClickCapture={choose}>
        <BlogTagView
          choices={choices}
          selection={selection}
          featured={featured && postHasTag(featured.post, key) ? featured : null}
          rows={rows.filter((e) => postHasTag(e.post, key))}
          empty={empty}
        />
      </div>
    );
  }

  return (
    <div onClickCapture={choose}>
      <BlogTagView
        choices={choices}
        selection={selection}
        featured={featured}
        rows={rows}
        empty={empty}
      />
    </div>
  );
}
