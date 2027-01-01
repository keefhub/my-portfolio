# Link Post Tags To The Blog Filter — Feature Specification

> Story: [story.md](story.md). Impact: [impact.md](impact.md). Design: docs/requirements/blog-tags-and-filter-design.md.
> Version 2 · 2026-12-19

## 1. Scenarios

| Scenario (story.md) | Test rows |
| --- | --- |
| Visitor clicks a tag on a post card | E2E-01, E2E-09 |
| Visitor clicks a tag on a post's own page | E2E-02 |
| Clicking a tag on a card does not open the post | E2E-03 |
| A tag spelled with different capitals opens the same posts | E2E-04 |
| Visitor clicks a tag with punctuation in it | E2E-05 |
| Visitor goes back after following a tag | E2E-06 |
| Posts without tags show no tag links | E2E-07 |
| Following a tag link leaves the feed and the sitemap unchanged | E2E-08 |

## 2. Decisions

- D1 — The design's modules, helpers, extension point and boundaries B1–B7 bind this slice; the filter, its address and its note are the previous slice's and are not touched. [human: intent §5]
- D2 — Cards and post pages draw tags only through the new `PostTagLinks` (one component, two looks from `TAG_LINK_LOOKS`); neither keeps its own tag markup. [auto]
- D3 — A tag link's href is `tagFilterHref(tag)` of the saved spelling; the filter matches by key, so "React" and "react" open the same posts and `C++` reads back as `C++`. No lowercasing in the new files (B4). [auto]
- D4 — On the card the date, reading time and tag links move out of the post link into a sibling `<div>` inside the same `<article>` (no link inside a link); the title, excerpt and cover stay in the post link. The date and reading-time text stay visible in the same order. [auto]
- D5 — Links are ordinary `next/link` links in the same tab, so back returns to the card or post page; no script beyond the existing one, no state. [auto]
- D6 — A post with no non-blank tag draws no tag area: `PostTagLinks` returns nothing and the post page's tag wrapper is not drawn. Blank tags are skipped by `blogTagKey(tag) === ""`. [auto]
- D7 — Looks keep today's appearance: `card` is the existing coloured mono text, `article` the existing pill; links add a hover colour using tokens only, no raw colour, no `dark:`. Long tags keep `[overflow-wrap:anywhere]`. [auto]
- D8 — No change to the feed, the sitemap, `page.tsx`, `BlogIndex`, the filter files, `globals.css`, any route, table, setting or dependency; the admin preview gets no tag links. [human: intent §5]
- D10 — Layout of the moved meta `<div>`: featured card: the post link keeps `px-5 pt-5 sm:px-8 sm:pt-8` (no bottom padding) and the sibling div gets `px-5 pb-5 sm:px-8 sm:pb-8`; list card: the post link keeps `pt-5` (not `py-5`) and the sibling div sits below it with `pb-5`, plus `pl-20 sm:pl-28` when the post has a cover (cover width plus gap). The meta keeps `mt-3` and its flex classes. [auto]
- D11 — A tag link's hover colour is `hover:text-[var(--accent-secondary-ink)]` in both looks; links are keyed by their index in the list, since a post may repeat a tag. [auto]
- D9 — The tag links are server-rendered, so the kept HTML of `/blog/` and of a post page contains them and they work without script. [auto]

## 3. Contract

### Shared pieces
- New `src/app/components/blog/PostTagLinks.tsx` (server component, no hooks): default export `PostTagLinks({ tags, look }: { tags: readonly string[] | undefined; look: TagLinkLook })`; exports `type TagLinkLook = "card" | "article"` and `const TAG_LINK_LOOKS: Record<TagLinkLook, string>` (token class names of each look; a missing look is a compile error). Draws one `<Link href={tagFilterHref(tag)}>` per non-blank tag showing the tag as saved, or nothing. Imports from `@/lib/` only `@/lib/blog/types` (B3).
- `BlogCard.tsx` renders tags only through `<PostTagLinks look="card" />`; `BlogArticle.tsx` only through `<PostTagLinks look="article" />` in the existing header position (above the title).
- Reused unchanged: `tagFilterHref`, `blogTagKey`, `BlogTagView.tsx`, `BlogTagFilter.tsx`.

### Visible text
A tag link's text is the tag exactly as saved. No other new text; no count.

### Must not
No new route, setting, dependency, table or migration; no change to `rss.xml`, `sitemap.ts`, `rss.ts`, `page.tsx`, `BlogIndex.tsx`, `BlogTagFilter.tsx`, `BlogTagView.tsx`, `types.ts` or `PostPreview.tsx`; no `"use client"` or `useSearchParams` in any blog file other than `BlogTagFilter.tsx`; no `/blog/?tag=` text outside `src/lib/blog/types.ts`; no `toLowerCase`/`toUpperCase` in blog files.

## 4. Test rows

Fixtures (seeded as `e2e/filter-blog-by-tag.spec.ts` does: stand-in database file, then owner Publish; each slug is the lowercase hyphenated title): **P1** "Hooks in practice", tags `["React"]`, 2026-05-10, featured; **P2** "State notes", tags `["react"]`; **P3** "Cold brew notes", tags `["Coffee"]`; **P4** "Old note", no tags; **P5** "Pointers", tags `["C++"]`; **D1** draft "Secret plans", tags `["Secret"]`. Every post has title, excerpt, date and body. A "choice" is a link in the `Blog tags` nav.

| ID | Scenario | Method | Start | Action | Expected |
| --- | --- | --- | --- | --- | --- |
| E2E-01 | Visitor clicks a tag on a post card | e2e | P1 (`["React"]`), P2 seeded with `["React"]` for this row only, P3 published | GET `/blog/` raw HTML; open `/blog/`; click the link `React` inside the card of "Hooks in practice" | Raw HTML contains `href="/blog/?tag=React"`; after the click the URL is `/blog/?tag=React`, "Hooks in practice" and "State notes" are shown, "Cold brew notes" is not, and the nav choice `React` has `aria-current="page"` |
| E2E-02 | Visitor clicks a tag on a post's own page | e2e | P1, P3 published | Open `/blog/hooks-in-practice/`, click the tag `React` in the article header | URL is `/blog/?tag=React`; "Hooks in practice" is shown; "Cold brew notes" is not |
| E2E-03 | Clicking a tag on a card does not open the post | e2e | P1, P3 published | On `/blog/` click the tag `React` on the card of "Hooks in practice"; then click that card's title | After the tag click the path is `/blog/` and no article page is shown; no `<a>` is nested in another `<a>` (`article a a` count 0); the title click opens `/blog/hooks-in-practice/` |
| E2E-04 | A tag spelled with different capitals opens the same posts | e2e | P1 (`["React"]`), P2 (`["react"]`), P3 published | On `/blog/` click `React` on the card of "Hooks in practice"; then on a fresh `/blog/` click `react` on the card of "State notes" | Each time both "Hooks in practice" and "State notes" are shown and "Cold brew notes" is not; the first href is `/blog/?tag=React`, the second `/blog/?tag=react` |
| E2E-05 | Visitor clicks a tag with punctuation in it | e2e | P5, P3 published | Open `/blog/pointers/`, click the tag `C++` | The link's href is `/blog/?tag=C%2B%2B`; "Pointers" is shown, "Cold brew notes" is not; no text containing `No posts have the tag` is on the page |
| E2E-06 | Visitor goes back after following a tag | e2e | P1, P3 published | Open `/blog/hooks-in-practice/`, click `React`, browser back | URL is `/blog/hooks-in-practice/` and the heading "Hooks in practice" is shown |
| E2E-07 | Posts without tags show no tag links | e2e | P4 and P1 published | Open `/blog/` and `/blog/old-note/` | The card of "Old note" and its page contain no link whose href contains `?tag=` (the card of P1 does); the article header of "Old note" has no element before its `h1` |
| E2E-08 | Following a tag link leaves the feed and the sitemap unchanged | e2e | P1, P2, P3 published, D1 draft | GET `/rss.xml` and `/sitemap.xml`; click a card tag in a browser; GET both again | `[guard]` Each body is identical before and after (compare with any time-varying field removed); neither mentions `Secret` or `?tag=` |
| E2E-09 | Visitor clicks a tag on a post card (long tag) | e2e | One published post (title "Long tag", slug `long-tag`) tagged with `T` repeated 60 times; viewport 360×800 | Open `/blog/` and its post page | `scrollWidth` ≤ 360 on both; the tag link is visible with its right edge ≤ 360 |

## 8. Steps

### Step 1 — Tags on cards and post pages are links to the filter

- **Tests:** E2E-01, E2E-02, E2E-03, E2E-04, E2E-05, E2E-06, E2E-07, E2E-08, E2E-09
- **Depends on:** none
- **Files:**
  - add `src/app/components/blog/PostTagLinks.tsx`
  - change `src/app/components/blog/BlogCard.tsx`
  - change `src/app/components/blog/BlogArticle.tsx`
  - add `e2e/link-post-tags-to-filter.spec.ts`
  - change `e2e/blog-featured-and-readable-posts.spec.ts`
- **Risk:** low — a rendering change on kept pages; no data and no permission.
- **Verify:**
  - `npx playwright test e2e/link-post-tags-to-filter.spec.ts` → 9 passed
  - `npx playwright test e2e/blog-featured-and-readable-posts.spec.ts e2e/filter-blog-by-tag.spec.ts e2e/blog-tags-and-filter-design.spec.ts --workers=1` → existing specs pass
  - `npm run build` → `/blog` and `/blog/[slug]` are not dynamic
- **Stop-if:** an existing featured-spec assertion on card layout fails only because the meta line left the post link and cannot be fixed by amending its lookup.
- **Reuse:** `tagFilterHref` and `blogTagKey` of `src/lib/blog/types.ts`; the card and pill classes move from `BlogCard`/`BlogArticle` into `TAG_LINK_LOOKS`, not copied. The seeding helpers follow `e2e/filter-blog-by-tag.spec.ts`.
- **Notes:** E2E-08 is a `[guard]` row (the feed and sitemap are already unchanged by tag links). The `BlogCard` meta `<div>` (date, reading time, tags) becomes a sibling of the post link in both the featured and list variants, keeping the layout as today.
