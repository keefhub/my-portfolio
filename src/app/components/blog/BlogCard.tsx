import Image from "next/image";
import Link from "next/link";
import type { BlogPostLite } from "@/lib/blog/types";
import { formatDate } from "@/lib/blog/types";
import PostTagLinks from "./PostTagLinks";

interface BlogCardProps {
  post: BlogPostLite;
  featured?: boolean;
}

export default function BlogCard({ post, featured }: BlogCardProps) {
  const hasCover = Boolean(post.coverImage);
  const hasExcerpt = Boolean(post.excerpt);

  const meta = (wrapperClass: string) => (
    <div className={wrapperClass}>
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-xs text-[var(--muted)]">
        <time dateTime={post.date}>{formatDate(post.date)}</time>
        {(post.readingTime ?? 0) > 0 && <span>{post.readingTime} min read</span>}
        <PostTagLinks tags={post.tags} look="card" />
      </div>
    </div>
  );

  if (featured) {
    return (
      <article className="min-w-0 [overflow-wrap:anywhere] rounded-[var(--radius-xl)] border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-md)] transition-shadow duration-300 hover:shadow-[var(--shadow-lg)]">
        <Link
          href={`/blog/${post.slug}`}
          className="block min-h-11 min-w-0 px-5 pt-5 sm:px-8 sm:pt-8"
          aria-label={`Read "${post.title}"`}
        >
          {hasCover ? (
            <Image
              src={post.coverImage as string}
              alt={post.coverAlt ?? ""}
              width={640}
              height={336}
              className="mb-5 h-auto w-full rounded-[var(--radius-lg)]"
            />
          ) : null}
          <h2 className="min-w-0 [overflow-wrap:anywhere] text-2xl sm:text-3xl font-semibold leading-snug text-[var(--foreground)]">
            {post.title}
          </h2>
          {hasExcerpt && (
            <p className="mt-3 min-w-0 [overflow-wrap:anywhere] text-base leading-relaxed text-[var(--muted)]">
              {post.excerpt}
            </p>
          )}
        </Link>
        {meta("px-5 pb-5 sm:px-8 sm:pb-8")}
      </article>
    );
  }

  return (
    <article className="min-w-0 [overflow-wrap:anywhere] border-b border-[var(--border)]">
      <Link
        href={`/blog/${post.slug}`}
        className="group flex min-h-11 min-w-0 items-start gap-4 pt-5"
        aria-label={`Read "${post.title}"`}
      >
        {hasCover ? (
          <Image
            src={post.coverImage as string}
            alt={post.coverAlt ?? ""}
            width={96}
            height={96}
            className="h-16 w-16 sm:h-24 sm:w-24 shrink-0 rounded-[var(--radius-md)] object-cover"
          />
        ) : null}
        <div className="min-w-0 flex-1">
          <h2 className="min-w-0 [overflow-wrap:anywhere] text-lg sm:text-xl font-semibold leading-snug text-[var(--foreground)] transition-colors duration-300 group-hover:text-[var(--accent-primary)]">
            {post.title}
          </h2>
          {hasExcerpt && (
            <p className="mt-1 min-w-0 [overflow-wrap:anywhere] text-sm sm:text-base leading-relaxed text-[var(--muted)]">
              {post.excerpt}
            </p>
          )}
        </div>
      </Link>
      {meta(hasCover ? "pb-5 pl-20 sm:pl-28" : "pb-5")}
    </article>
  );
}
