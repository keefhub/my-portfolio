"use client";

import { useEffect, useRef, type MouseEvent } from "react";
import { useSearchParams } from "next/navigation";
import {
  postHasTag,
  resolveTagParam,
  type FilterPost,
  type TagChoice,
} from "@/lib/blog/types";
import BlogTagView from "./BlogTagView";

interface BlogTagFilterProps {
  choices: TagChoice[];
  featured: FilterPost | null;
  rows: FilterPost[];
  empty?: boolean;
}

// The router would answer a link back to /blog/ from a page that was opened
// with a tag by reusing that page's kept entry (address unchanged), so a Link
// cannot do the job. A choice changes the address in place instead, and the
// address stays the only state.
function useChooseInPlace() {
  return (e: MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const link = (e.target as Element).closest("nav a");
    const href = link?.getAttribute("href");
    if (!href) return;
    e.preventDefault();
    e.stopPropagation();
    window.history.pushState(null, "", href);
  };
}

// Shows or hides the cards and headings the server drew once. A hidden element
// is taken out of the page and put back as the same node, so a card that stays
// is never re-mounted and the ones that do not match are not on the page.
function useShowOnly(key: string | null, featured: FilterPost | null, rows: FilterPost[]) {
  const registry = useRef<{ el: HTMLElement; slug: string | null; kind: "card" | "featured" | "all" }[] | null>(null);
  const places = useRef(new Map<HTMLElement, Comment>());
  useEffect(() => {
    const root = document.querySelector("[data-blog-list]");
    if (!root) return;
    if (!registry.current) {
      registry.current = [
        ...root.querySelectorAll<HTMLElement>("[data-post-slug]"),
      ].map((el) => ({ el, slug: el.getAttribute("data-post-slug"), kind: "card" as const }));
      const f = root.querySelector<HTMLElement>("[data-featured-section]");
      if (f) registry.current.push({ el: f, slug: null, kind: "featured" });
      const a = root.querySelector<HTMLElement>("[data-all-section]");
      if (a) registry.current.push({ el: a, slug: null, kind: "all" });
    }
    const matches = (p: FilterPost) => key === null || postHasTag(p, key);
    const set = (el: HTMLElement, hide: boolean) => {
      const place = places.current.get(el);
      if (hide && !place) {
        const marker = document.createComment("");
        el.replaceWith(marker);
        places.current.set(el, marker);
      } else if (!hide && place) {
        place.replaceWith(el);
        places.current.delete(el);
      }
    };
    for (const { el, slug, kind } of registry.current) {
      if (kind === "card") {
        const post = featured?.slug === slug ? featured : rows.find((r) => r.slug === slug);
        set(el, post ? !matches(post) : false);
      } else if (kind === "featured") {
        set(el, !!featured && !matches(featured));
      } else {
        set(el, rows.length > 0 && !rows.some(matches));
      }
    }
  }, [key, featured, rows]);
}

export default function BlogTagFilter({
  choices,
  featured,
  rows,
  empty = false,
}: BlogTagFilterProps) {
  const selection = resolveTagParam(useSearchParams().get("tag"), choices);
  const key = selection.kind === "tag" ? selection.choice.key : null;
  const choose = useChooseInPlace();
  useShowOnly(key, featured, rows);

  return (
    <div onClickCapture={choose}>
      <BlogTagView choices={choices} selection={selection} empty={empty} />
    </div>
  );
}
