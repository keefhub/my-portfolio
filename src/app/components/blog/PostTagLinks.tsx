import Link from "next/link";
import { blogTagKey, tagFilterHref } from "@/lib/blog/types";

export type TagLinkLook = "card" | "article";

export const TAG_LINK_LOOKS: Record<TagLinkLook, string> = {
  card: "min-w-0 [overflow-wrap:anywhere] text-[var(--accent-primary)] transition-colors hover:text-[var(--accent-secondary-ink)]",
  article:
    "min-w-0 [overflow-wrap:anywhere] font-mono text-xs font-medium px-2.5 py-1 rounded-full bg-[var(--accent-primary-subtle)] text-[var(--accent-primary)] transition-colors hover:text-[var(--accent-secondary-ink)]",
};

interface PostTagLinksProps {
  tags: readonly string[] | undefined;
  look: TagLinkLook;
}

export default function PostTagLinks({ tags, look }: PostTagLinksProps) {
  const shown = (tags ?? []).filter((tag) => blogTagKey(tag) !== "");
  if (shown.length === 0) return null;
  return (
    <>
      {shown.map((tag, index) => (
        <Link key={index} href={tagFilterHref(tag)} className={TAG_LINK_LOOKS[look]}>
          {tag}
        </Link>
      ))}
    </>
  );
}
