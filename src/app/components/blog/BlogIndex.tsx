import { Suspense } from "react";
import Link from "next/link";
import type { BlogPostLite } from "@/lib/blog/types";
import { tagChoices } from "@/lib/blog/types";
import BlogCard from "./BlogCard";
import BlogTagFilter from "./BlogTagFilter";
import BlogTagView, { type FilterEntry } from "./BlogTagView";

interface BlogIndexProps {
  posts: BlogPostLite[];
}

export default function BlogIndex({ posts }: BlogIndexProps) {
  // The list is already sorted newest first; the first marked post is featured.
  const featuredPost = posts.find((p) => p.featured);
  const entry = (post: BlogPostLite, isFeatured = false): FilterEntry => ({
    post: { slug: post.slug, tags: post.tags ?? [] },
    card: <BlogCard post={post} featured={isFeatured} />,
  });
  const featured = featuredPost ? entry(featuredPost, true) : null;
  const rows = posts
    .filter((p) => !featuredPost || p.slug !== featuredPost.slug)
    .map((p) => entry(p));
  const choices = tagChoices(posts);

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

      <Suspense
        fallback={
          <BlogTagView
            choices={choices}
            selection={{ kind: "all" }}
            featured={featured}
            rows={rows}
            empty={posts.length === 0}
          />
        }
      >
        <BlogTagFilter
          choices={choices}
          featured={featured}
          rows={rows}
          empty={posts.length === 0}
        />
      </Suspense>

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
