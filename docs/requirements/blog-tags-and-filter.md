# Blog tags and filter: decomposition

- **Intent:** `docs/requirements/blog-tags-and-filter-intent.md`
- **Date:** 2026-12-19

## Restatement

A post can be published only with at least one tag, and a visitor can narrow the static blog to one tag (case-insensitive) from a row of choices or from a tag on a post, at a shareable `/blog/?tag=` address, with the blog staying a kept static page.

## Impact analysis

### Touched modules

| Path | read / write | Why |
| --- | --- | --- |
| `src/lib/server/postStore.ts` | write | `add` and `update` refuse a published post with no tags (`invalid`), whatever the client sends |
| `src/lib/admin/blogposts.ts` | write | `parseTags`/post rules: the shared published-needs-a-tag rule; the editor's message |
| `src/app/api/admin/blog-posts/route.ts` | read | Reply already maps `invalid`; check the panel can tell the tag problem apart |
| `src/lib/admin/assistantPosts.ts` | read/write | A proposed change must not save a published post with no tags (check; the assistant never publishes) |
| Blog post editor component(s) under `src/app/components/admin/` | write | Show "at least one tag is needed" and keep the post unpublished; drafts and autosave unchanged |
| `src/app/blog/page.tsx` | write | Hand the published posts to the filter inside a Suspense boundary; stays static (`revalidate = false`) |
| `src/app/components/blog/BlogIndex.tsx` | write | Becomes the client filter (reads `?tag=` in the browser), tag choices, unknown-tag note |
| `src/app/components/blog/BlogCard.tsx`, `BlogArticle.tsx` | write | Tags become links to `/blog/?tag=<tag>` |
| `src/lib/blog/types.ts` | write | Client-safe tag helpers (case-insensitive key, distinct tag list) |
| `src/app/globals.css` | write | Token-based styling for the choices (no raw colours) |
| `src/app/rss.xml/route.ts`, `src/app/sitemap.ts` | read | Must be unchanged |

### New surface

No storage, endpoint, dependency, setting or migration. New: a shared tag helper in `@/lib/blog/types`, a tag-choice row and `?tag=` handling in the blog index, tag links on cards and post pages, and a server check in the post store. Tags are already persisted in each post's content (`tags`).

### Migration risk

None for stored data: published untagged posts stay as they are and show under "All". Their next save as published needs a tag (intent §2.4).

### What already covers part of this

`parseTags` and stored tags; `BlogCard` and `BlogArticle` already show tags (plain text); `assistantPosts` already suggests tags for drafts and never publishes; `publicPosts.ts` already returns published posts only.

## Slices

| Slug | Title | User goal | Intent lines served | Scenarios (est.) | Depends on | Needs (intent §4) |
| --- | --- | --- | --- | --- | --- | --- |
| require-tag-to-publish-post | A published post needs a tag | Owner cannot publish an untagged post, drafts still save | §1, §2.4 rules 1-3, §5 bullets 1, 2; DoD 1, 2 | 6 | none | None |
| filter-blog-by-tag | Narrow the blog to one tag | Visitor picks a tag or All, shares the address, unknown tag falls back | §1, §2.4 rules 4-8, §5 bullets 3-7; DoD 3, 4, 5, 7, 8, 9 | 9 | none | None |
| link-post-tags-to-filter | Tags on posts open the filtered blog | Visitor clicks a tag on a card or post page | §1, §2.4 rule 6; DoD 6 | 4 | filter-blog-by-tag | None |

## Run order

| # | Slug | Why here | Status |
| --- | --- | --- | --- |
| 1 | require-tag-to-publish-post | Independent and server-side; owner can act it out in the panel | pending |
| 2 | filter-blog-by-tag | Carries the tag helper, the choices and the `?tag=` handling that the links use | pending |
| 3 | link-post-tags-to-filter | Needs the filtered view to point to | pending |

## Coverage of the intent

| Intent line (§5 constraint or §6 definition of done) | Slice(s) |
| --- | --- |
| §5 Published with no tags refused by the server, panel says a tag is needed | require-tag-to-publish-post |
| §5 Draft with no tags still saves, autosave included | require-tag-to-publish-post |
| §5 No draft or draft-only tag on any public page, choices or filtered view | filter-blog-by-tag, link-post-tags-to-filter |
| §5 `/blog/` stays kept static, no cookies/headers/request | filter-blog-by-tag |
| §5 Unknown/empty/misspelled tag shows all posts with a note | filter-blog-by-tag |
| §5 RSS and sitemap unchanged | filter-blog-by-tag, link-post-tags-to-filter (each asserts it) |
| §5 Published untagged posts stay under All | filter-blog-by-tag |
| §5 No new dependency | all |
| DoD 1, 2 | require-tag-to-publish-post |
| DoD 3, 4, 5, 7, 8, 9 | filter-blog-by-tag |
| DoD 6 | link-post-tags-to-filter |

## Decisions

1. [auto] Slice count: three slices, with card and page links separate from the filter. Why: each is actable alone, and the links need the filtered view.
2. [auto] The assistant's rule is a check inside slice 1: it never publishes, so the shared server rule covers any change it proposes; a proposal that would set a published post's tags empty is refused by the same rule. Why: one server rule, no assistant code unless a gap is found.
3. [human: intent §8] The `?tag=` is read in the browser by a client component under Suspense; the server page never reads the request.
4. [auto] Case-insensitive matching: the helper compares lowercased, trimmed tags; the choice shows the first spelling seen. Why: simple and stable.
5. [auto] Tag choices are built from the published posts passed to the page, so draft-only tags can never appear.
6. [auto] Tag links use `/blog/?tag=<encoded tag>` with the trailing slash, matching `trailingSlash: true`.

## Human-only

- Adding tags to already published untagged posts, if the owner wants them to show under a tag filter.
- Pressing Publish after merge so the live blog shows the filter with the current posts.

## Rejected splits

- One slice per layer (server rule, then UI): rejected, nobody could act out the server rule alone; slice 1 includes the panel message.
- Merging all into one slice: rejected, the publish rule and the filter are independent and separately demonstrable.

## Open findings

None.
