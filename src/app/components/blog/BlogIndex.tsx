import Link from "next/link";
import type { BlogPostLite } from "@/lib/blog/types";
import BlogCard from "./BlogCard";

interface BlogIndexProps {
  posts: BlogPostLite[];
}

export default function BlogIndex({ posts }: BlogIndexProps) {
  // The list is already sorted newest first; the first marked post is featured.
  const featured = posts.find((p) => p.featured);
  const rows = featured ? posts.filter((p) => p.slug !== featured.slug) : posts;
  const noPosts = posts.length === 0;

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-16 md:py-24">
      {/* Page header */}
      <div className="mb-12">
        <h1 className="text-4xl sm:text-5xl font-extrabold text-[var(--foreground)] mb-4">
          Blog
        </h1>
        <p className="text-lg text-[var(--muted)] max-w-2xl">
          Thoughts on software engineering, plants, coffee, and photography.
        </p>
      </div>

      {/* Featured post */}
      {featured && (
        <section className="mb-16" aria-labelledby="featured-heading">
          <h2
            id="featured-heading"
            className="text-sm font-semibold uppercase tracking-widest text-[var(--accent-primary)] mb-6"
          >
            Featured
          </h2>
          <BlogCard post={featured} featured />
        </section>
      )}

      {/* All posts */}
      {(rows.length > 0 || noPosts) && (
        <section aria-labelledby="all-posts-heading">
          <h2
            id="all-posts-heading"
            className="text-sm font-semibold uppercase tracking-widest text-[var(--muted-soft)] mb-6"
          >
            All Posts
          </h2>
          {noPosts ? (
            <p className="text-[var(--muted)] italic">
              No posts yet — check back soon!
            </p>
          ) : (
            <div className="border-t border-[var(--border)]">
              {rows.map((post) => (
                <BlogCard key={post.slug} post={post} />
              ))}
            </div>
          )}
        </section>
      )}

      {/* Back link */}
      <div className="mt-16 pt-8 border-t border-[var(--border)]">
        <Link
          href="/"
          className="inline-flex items-center gap-2 text-sm text-[var(--muted)] hover:text-[var(--accent-primary)] transition-colors duration-300"
        >
          <svg
            className="w-4 h-4"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M15 19l-7-7 7-7"
            />
          </svg>
          Back to portfolio
        </Link>
      </div>
    </div>
  );
}
