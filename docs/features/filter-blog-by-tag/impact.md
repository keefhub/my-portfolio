# Filter Blog By Tag — Impact

> Spec: [spec.md](spec.md). Date: 2026-12-19.

## Files

| Path | Class | Verified | Callers affected | Why |
| ---- | ----- | -------- | ---------------- | --- |
| src/lib/blog/types.ts | change | opened; no imports today | `BlogCard`, `BlogIndex`, `BlogArticle`, client code importing types | the public tag rules |
| src/app/components/blog/BlogIndex.tsx | change | opened; imported by `src/app/blog/page.tsx` | blog page; `blog-featured-and-readable-posts.spec.ts` E2E-17 reads its source (no `"use client"`, no `@/lib/server`, no `dark:`) | choices, Suspense, view |
| src/app/components/blog/BlogTagView.tsx | add | `ls src/app/components/blog` (absent) | none | shared view |
| src/app/components/blog/BlogTagFilter.tsx | add | `ls` (absent) | none | reads the address |
| e2e/filter-blog-by-tag.spec.ts | add | `git ls-files e2e` (absent) | none | feature spec |
| e2e/blog-featured-and-readable-posts.spec.ts | change | opened; E2E-07 uses `getByText(tag, {exact:true})` on `/blog/` | none | tag text now also in a choice |
| src/app/blog/page.tsx | don't-touch | opened | blog page | D1, B1 |
| src/app/components/blog/BlogCard.tsx, BlogArticle.tsx | don't-touch | opened | cards | next slice |
| src/app/rss.xml/route.ts, src/app/sitemap.ts, src/lib/blog/rss.ts, src/lib/server/publicPosts.ts, src/lib/publicPosts.ts | don't-touch | opened `publicPosts.ts` (published only, tags trimmed) | feeds | D11 |
| e2e/blog-tags-and-filter-design.spec.ts | read-only | opened | runs B1–B7 | boundaries |

## Safety facts

| Change | Safety fact | Level reached (1–5) | Proof |
| ------ | ----------- | ------------------- | ----- |
| `BlogIndex` gains `<Suspense>` and a client child | `/blog/` stays static because only the client child reads the address and the page reads no request | 3 | page.tsx opened (no `searchParams`); Step 2 `npm run build`, E2E-10 |
| Choices built from `posts` | `loadPublishedPosts` returns published posts only, so a draft tag cannot reach the choices | 3 | `publishedPostsFrom` opened (`record.published !== true` skipped); E2E-01, E2E-07 |
| Cards passed as props to a client component | Only server-rendered nodes and `{slug, tags}` cross; no body | 2 | design; `FilterPost` has no body |

**Risks:** the featured spec's tag lookup becomes ambiguous (Step 1 fixes it, D10); a hydration difference between fallback and filtered view when the address has no tag (both render the same view; E2E-01 and E2E-15 watch it).
**Before merge:** `npm run build` lists `/blog` static (Step 2 Verify); E2E-10 and E2E-11 are rows.
