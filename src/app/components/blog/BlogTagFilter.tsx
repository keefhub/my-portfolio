"use client";

import {
  useEffect,
  useSyncExternalStore,
  type MouseEvent,
  type ReactNode,
} from "react";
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

// The one selection store: the chosen tag key, or null for no filter. The
// server snapshot is null, so the static HTML and the first client render show
// every card; BlogTagFilter publishes the key once the address is known.
let selectedKey: string | null = null;
const listeners = new Set<() => void>();

function publish(key: string | null) {
  if (selectedKey === key) return;
  selectedKey = key;
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function useSelectedKey() {
  return useSyncExternalStore(
    subscribe,
    () => selectedKey,
    () => null,
  );
}

// Returns the server-drawn children when the post has the chosen tag (or no
// tag is chosen), and nothing otherwise.
export function ShowWhen({
  tags,
  children,
}: {
  tags: string[];
  children: ReactNode;
}) {
  const key = useSelectedKey();
  if (key !== null && !postHasTag({ tags }, key)) return null;
  return <>{children}</>;
}

// Like ShowWhen for a section: shown while no tag is chosen or at least one of
// its posts has the chosen tag.
export function ShowSectionWhen({
  posts,
  children,
}: {
  posts: FilterPost[];
  children: ReactNode;
}) {
  const key = useSelectedKey();
  if (key !== null && !posts.some((p) => postHasTag(p, key))) return null;
  return <>{children}</>;
}

export default function BlogTagFilter({
  choices,
  empty = false,
}: BlogTagFilterProps) {
  const selection = resolveTagParam(useSearchParams().get("tag"), choices);
  const key = selection.kind === "tag" ? selection.choice.key : null;
  const choose = useChooseInPlace();
  useEffect(() => {
    publish(key);
    return () => publish(null);
  }, [key]);

  return (
    <div onClickCapture={choose}>
      <BlogTagView choices={choices} selection={selection} empty={empty} />
    </div>
  );
}
