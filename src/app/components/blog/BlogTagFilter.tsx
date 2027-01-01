"use client";

import {
  createContext,
  useContext,
  useEffect,
  useState,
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
// with a tag by reusing that page's kept entry (address unchanged), so
// router.push/replace and a Link cannot make the address and the list change
// in place on this kept static page. A choice changes the address in place
// instead, and the address stays the only state. A plain factory (no hook): it
// is attached to the choices row by BlogTagView.
function inPlaceClick() {
  return (e: MouseEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const link = (e.target as Element).closest("a");
    const href = link?.getAttribute("href");
    if (!href) return;
    e.preventDefault();
    e.stopPropagation();
    window.history.pushState(null, "", href);
  };
}

// The chosen tag key, or null for no filter. The provider starts at null, so
// the static HTML and the first client render show every card; the choices row
// reports the key once the address is known.
interface TagSelectionContext {
  key: string | null;
  setKey: (key: string | null) => void;
}

const SelectionContext = createContext<TagSelectionContext>({
  key: null,
  setKey: () => {},
});

// Sits outside the Suspense boundary and wraps the choices row and the
// server-drawn cards (children), so the cards stay in the static HTML.
export function BlogTagProvider({ children }: { children: ReactNode }) {
  const [key, setKey] = useState<string | null>(null);
  return (
    <SelectionContext.Provider value={{ key, setKey }}>
      {children}
    </SelectionContext.Provider>
  );
}

function useSelectedKey() {
  return useContext(SelectionContext).key;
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
  const { setKey } = useContext(SelectionContext);
  useEffect(() => {
    setKey(key);
  }, [key, setKey]);

  return (
    <BlogTagView
      choices={choices}
      selection={selection}
      empty={empty}
      onChoose={inPlaceClick()}
    />
  );
}
