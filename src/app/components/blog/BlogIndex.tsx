import { Suspense } from "react";
import Link from "next/link";
import type { BlogPostLite, FilterPost } from "@/lib/blog/types";
import { tagChoices } from "@/lib/blog/types";
import BlogCard from "./BlogCard";
import BlogTagFilter from "./BlogTagFilter";
import BlogTagView from "./BlogTagView";
import type { ReactNode } from "react";

interface FilterEntry {
  post: FilterPost;
  card: ReactNode;
}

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

      <div data-blog-list>
        <Suspense
          fallback={
            <BlogTagView
              choices={choices}
              selection={{ kind: "all" }}
              empty={posts.length === 0}
            />
          }
        >
          <BlogTagFilter
            choices={choices}
            featured={featured?.post ?? null}
            rows={rows.map((r) => r.post)}
            empty={posts.length === 0}
          />
        </Suspense>

        {featured && (
          <section
            className="mb-16"
            aria-labelledby="featured-heading"
            data-featured-section
          >
            <h2
              id="featured-heading"
              className="text-sm font-semibold uppercase tracking-widest text-[var(--accent-primary)] mb-6"
            >
              Featured
            </h2>
            <div data-post-slug={featured.post.slug}>{featured.card}</div>
          </section>
        )}

        {(rows.length > 0 || posts.length === 0) && (
          <section aria-labelledby="all-posts-heading" data-all-section>
            <h2
              id="all-posts-heading"
              className="text-sm font-semibold uppercase tracking-widest text-[var(--muted-soft)] mb-6"
            >
              All Posts
            </h2>
            {posts.length === 0 ? (
              <p className="text-[var(--muted)] italic">
                No posts yet — check back soon!
              </p>
            ) : (
              <div className="border-t border-[var(--border)]">
                {rows.map((e) => (
                  <div key={e.post.slug} data-post-slug={e.post.slug}>
                    {e.card}
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
      </div>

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
