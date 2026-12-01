import Image from "next/image";
import Link from "next/link";
import type { BlogPostLite } from "@/lib/blog/types";
import { formatDate } from "@/lib/blog/types";

interface BlogCardProps {
  post: BlogPostLite;
  featured?: boolean;
}

export default function BlogCard({ post, featured }: BlogCardProps) {
  return (
    <article
      className={`group relative min-w-0 [overflow-wrap:anywhere] rounded-[var(--radius-xl)] border border-[var(--border)] bg-[var(--surface)] transition-all duration-300 hover:shadow-[var(--shadow-md)] hover:-translate-y-0.5 ${
        featured ? "ring-2 ring-[var(--accent-primary)]/30" : ""
      }`}
    >
      <Link
        href={`/blog/${post.slug}`}
        className="block min-w-0 p-6 sm:p-8"
        aria-label={`Read "${post.title}"`}
      >
        {post.coverImage ? (
          <Image
            src={post.coverImage}
            alt={post.coverAlt ?? ""}
            width={640}
            height={336}
            className="mb-4 h-auto w-full rounded-[var(--radius-lg)]"
          />
        ) : null}
        {/* Tags */}
        {post.tags && post.tags.length > 0 && (
          <div className="flex flex-wrap gap-2 mb-3">
            {post.tags.map((tag) => (
              <span
                key={tag}
                className="min-w-0 [overflow-wrap:anywhere] font-mono text-xs font-medium px-2.5 py-1 rounded-full bg-[var(--accent-primary-subtle)] text-[var(--accent-primary)]"
              >
                {tag}
              </span>
            ))}
            {featured && (
              <span className="text-xs font-medium px-2.5 py-1 rounded-full bg-[var(--accent-secondary-subtle)] text-[var(--accent-secondary-ink)]">
                Featured
              </span>
            )}
          </div>
        )}

        {/* Title */}
        <h2 className="min-w-0 [overflow-wrap:anywhere] text-xl sm:text-2xl font-bold text-[var(--foreground)] mb-2 group-hover:text-[var(--accent-primary)] transition-colors duration-300">
          {post.title}
        </h2>

        {/* Excerpt */}
        <p className="min-w-0 [overflow-wrap:anywhere] text-[var(--muted)] text-sm sm:text-base leading-relaxed mb-4 line-clamp-3">
          {post.excerpt}
        </p>

        {/* Meta */}
        <div className="flex items-center gap-3 text-xs text-[var(--muted-soft)]">
          <time dateTime={post.date}>{formatDate(post.date)}</time>
          {(post.readingTime ?? 0) > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span>{post.readingTime} min read</span>
            </>
          )}
        </div>
      </Link>
    </article>
  );
}
