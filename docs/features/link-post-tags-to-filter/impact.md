# Link Post Tags To The Blog Filter — Impact

> Spec: [spec.md](spec.md). Date: 2026-12-19.

## Files

| Path | Class | Verified | Callers affected | Why |
| ---- | ----- | -------- | ---------------- | --- |
| src/app/components/blog/PostTagLinks.tsx | add | `ls src/app/components/blog` (absent) | `BlogCard`, `BlogArticle` | one tag-link component, two looks |
| src/app/components/blog/BlogCard.tsx | change | opened; tags are `<span>`s inside the post `<Link>` | `BlogIndex`; featured spec reads tag text inside `article` | meta moves out of the link |
| src/app/components/blog/BlogArticle.tsx | change | opened; tags are `<span>` pills in `header` | `src/app/blog/[slug]/page.tsx`; featured spec contrast check reads `article header` tag text | tag links |
| e2e/link-post-tags-to-filter.spec.ts | add | `ls e2e` (absent) | none | feature spec |
| e2e/blog-featured-and-readable-posts.spec.ts | change | opened; lookups are `getByText(tag,{exact:true})` within `article` | none | amend only if a lookup breaks |
| src/lib/blog/types.ts, BlogIndex.tsx, BlogTagFilter.tsx, BlogTagView.tsx | read-only | opened; `tagFilterHref` exists | none | reused |
| src/app/blog/page.tsx, src/app/rss.xml/route.ts, src/app/sitemap.ts, src/lib/blog/rss.ts, PostPreview.tsx | don't-touch | opened | feeds, preview | D8 |
| e2e/blog-tags-and-filter-design.spec.ts | read-only | opened; B3 already names `PostTagLinks.tsx` | runs B1–B7 | boundaries |

## Safety facts

| Change | Safety fact | Level reached (1–5) | Proof |
| ------ | ----------- | ------------------- | ----- |
| Card meta moves out of the post `<Link>` | no `<a>` nested in an `<a>`, and title/cover still open the post | 3 | E2E-03 |
| Tag `<span>` becomes a link | the featured spec's `getByText(tag,{exact})` inside `article` still finds one element | 3 | Step 1 Verify runs that spec |
| Links use `next/link` to `/blog/?tag=` | `/blog/` stays static: only the client filter reads the address | 3 | `npm run build`; E2E-08 |

**Risks:** card layout or contrast assertions of the featured spec shift when the meta line leaves the link (Step 1 Stop-if); a tag with `+` or `&` mis-encoded (E2E-05); a long tag overflowing (E2E-09).
**Before merge:** `npm run build` keeps `/blog` static; E2E-03 and E2E-08 are rows.
