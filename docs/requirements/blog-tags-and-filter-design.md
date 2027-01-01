# Design: blog-tags-and-filter

Status: reviewed
Intent: docs/requirements/blog-tags-and-filter-intent.md
Decomposition: docs/requirements/blog-tags-and-filter.md

The goal has two separate halves that share nothing at run time: a server rule in the admin panel (slice 1), and a
browser filter on the kept `/blog/` page with tag links that point to it (slices 2 and 3). Each half has one home for
its rule, so no slice writes a second copy:

- **The publish rule** is one function, `missingPublishTag`, in `src/lib/admin/blogposts.ts`, next to `parseTags`.
  `checkBlogPost` calls it, so the editor (save and autosave), the post store on the server and the assistant's
  proposal all apply the same rule through the check they already run. Nothing new is added to the list kit.
- **The public tag rules** (the case-insensitive key, the list of choices, the posts of one tag, the filter address and
  reading `?tag=`) live in `src/lib/blog/types.ts`, the one blog module a client component may import (Invariant 3,
  intent §8). The filter, the page and the tag links all use them.
- **The kept page stays kept.** `src/app/blog/page.tsx` is not changed. `BlogIndex.tsx` stays a server component: it
  renders every card on the server and passes them, with each post's tags, to one small client component,
  `BlogTagFilter.tsx`, inside a `<Suspense>` whose fallback is the unfiltered view. Only that client component reads
  the address (`useSearchParams`). The cards stay server components, and no post body reaches the browser's payload.

## Modules

- `src/lib/admin/blogposts.ts` (existing): the post rules for the panel, the server and the assistant. Gains
  `missingPublishTag` and `BLOG_MESSAGES.tagRequired`, and `checkBlogPost` reports `errors.tags`. May import: `./list`,
  `../blog/types`, `./calendar` (as today). Must not import: `@/lib/server/*`, React, `next/*`.
- `src/lib/server/postStore.ts` (existing): the only writer of a post through the Blog posts route. Tells the tag
  refusal apart from any other invalid body (`"tag-required"`). May import: `@/lib/admin/blogposts`, `@/lib/admin/list`,
  `@/lib/server/database`. Must not import: React, `next/*`.
- `src/lib/server/historyStore.ts` (existing): the only other writer of a post record (restore). Refuses to restore a
  published version with no tag, through `missingPublishTag`. May import what it imports today plus
  `@/lib/admin/blogposts`.
- `src/app/api/admin/blog-posts/route.ts` (existing): maps `"tag-required"` from the post service to
  `400 { error: "tag-required" }`. The owner check still runs first. May import: `@/lib/auth`, `@/lib/server/postStore`.
- `src/app/components/admin/BlogPostsEditor.tsx` (existing, client): shows `errors.tags` under the Tags field with the
  existing `FieldError` and `fieldProps` of `formParts.tsx`, as it does for every other field.
- `src/lib/admin/assistantPostApprove.ts` (existing): `approvePostEdit` refuses an edit whose result is a published
  post with no tag (`kind: "tag-required"`), before anything is sent.
- `src/app/components/admin/AssistantPostCards.tsx` (existing, client): says `BLOG_MESSAGES.tagRequired` for that result.
- `src/lib/blog/types.ts` (existing, client-safe): the shared blog types, `formatDate` and the public tag rules. May
  import: nothing (it stays a file with no imports). Must not import: anything.
- `src/app/blog/page.tsx` (existing, server, kept): unchanged. Reads the published posts through
  `loadPublishedPosts` and renders `BlogIndex`. Must not read `searchParams`, cookies, headers or `@/lib/auth`.
- `src/app/components/blog/BlogIndex.tsx` (existing, server): builds the choices with `tagChoices`, renders every card
  (`BlogCard`) on the server, and renders `<Suspense fallback={<BlogTagView … selection all />}><BlogTagFilter … /></Suspense>`
  between the page header and the back link. May import: `next/link`, `react` (`Suspense`), `@/lib/blog/types`,
  `./BlogCard`, `./BlogTagFilter`, `./BlogTagView`. Must not import: `next/navigation`, `@/lib/server/*`, `@/lib/admin/*`.
- `src/app/components/blog/BlogTagFilter.tsx` (new, `"use client"`): reads `tag` with `useSearchParams`, resolves it
  with `resolveTagParam` and renders `BlogTagView`. Holds no state of its own and stores nothing. May import: `react`,
  `next/navigation`, `@/lib/blog/types`, `./BlogTagView`. Must not import: any other `@/lib/` module, `./BlogCard`.
- `src/app/components/blog/BlogTagView.tsx` (new, no hooks, no `"use client"`): draws the row of choices (links: "All"
  to `/blog/`, each tag to `tagFilterHref(choice.key)`, the chosen one marked with `aria-current="page"`), the
  unknown-tag note, the Featured block and the All Posts list from the card nodes it is handed. Rendered both by
  `BlogIndex` (the Suspense fallback, selection all) and by `BlogTagFilter`. Owns the filter's wording ("All", the
  note, the row's label). May import: `next/link`, `react` (types only), `@/lib/blog/types`. Must not import: any other
  `@/lib/` module, `next/navigation`.
- `src/app/components/blog/PostTagLinks.tsx` (new, server component): draws a post's tags as links to
  `tagFilterHref(tag)` (the saved spelling), or nothing when the post has no tag. Takes a `look` from `TAG_LINK_LOOKS`.
  Used by `BlogCard.tsx` and `BlogArticle.tsx`. May import: `next/link`, `@/lib/blog/types`.
- `src/app/components/blog/BlogCard.tsx`, `src/app/components/blog/BlogArticle.tsx` (existing, server): render tags
  only through `PostTagLinks`. On the card the tag links sit outside the card's post link (a link inside a link is not
  valid HTML), so a tag click never opens the post and the rest of the card still does.
- `src/app/rss.xml/route.ts`, `src/app/sitemap.ts`, `src/lib/blog/rss.ts`, `src/lib/server/publicPosts.ts`,
  `src/lib/publicPosts.ts`: unchanged by every slice.

## Shared helpers

- `missingPublishTag(content: BlogPostContent): boolean` in `src/lib/admin/blogposts.ts`: true when
  `content.status === "Published"` and `parseTags(content.tags)` is empty (a tag counts only once trimmed to at least
  one character, so commas and spaces alone are no tag). The only statement of the rule. Called by `checkBlogPost`
  (which sets `errors.tags = BLOG_MESSAGES.tagRequired`), by `historyStore.ts` on a post version and by
  `assistantPostApprove.ts`. Used by: `require-tag-to-publish-post`.
- `BLOG_MESSAGES.tagRequired` in `src/lib/admin/blogposts.ts`: the text "At least one tag is needed to publish a post.",
  written nowhere else. Read by the editor (through `errors.tags`) and the assistant's post cards. Used by:
  `require-tag-to-publish-post`.
- `checkBlogPost` in `src/lib/admin/blogposts.ts` (existing, extended in place): the one check the editor's save, the
  editor's autosave (`ListEditor` runs `check` before both), the post store's `add`/`update` and the assistant's
  `problemsOf` already run. Used by: `require-tag-to-publish-post`.
- `blogTagKey(tag: string): string` in `src/lib/blog/types.ts`: the tag trimmed and lowercased; two tags are one tag
  when their keys match. The only place a blog tag is lowercased. Used by: `filter-blog-by-tag`,
  `link-post-tags-to-filter`.
- `tagChoices(posts: readonly { tags?: string[] }[]): TagChoice[]` in `src/lib/blog/types.ts`: one `{ key, label, count }`
  per distinct key of the posts handed in (the published posts only, so a draft's tag can never be a choice), `label`
  the first spelling met in the posts' order, ordered by `count` (most first) then `label` alphabetically; blank tags
  skipped. Used by: `filter-blog-by-tag`.
- `postHasTag(post: { tags?: string[] }, key: string): boolean` in `src/lib/blog/types.ts`: whether any of the post's
  tags has that key. The filter's only matching rule. Used by: `filter-blog-by-tag`.
- `resolveTagParam(raw: string | null, choices: readonly TagChoice[]): TagSelection` in `src/lib/blog/types.ts`:
  `{ kind: "all" }` when `raw` is null (no `tag` in the address); `{ kind: "tag", choice }` when `blogTagKey(raw)`
  matches a choice; otherwise `{ kind: "unknown", typed: raw }` (an empty, misspelled, unknown or draft-only tag), which
  the view shows as every post with the note and "All" chosen. Used by: `filter-blog-by-tag`.
- `tagFilterHref(tag: string): string` in `src/lib/blog/types.ts`: `/blog/?tag=` followed by
  `encodeURIComponent(tag)`, the slashed address (Invariant 2), so `C++`, spaces and other punctuation read back as the
  same tag. The only builder of a filter address. The choices pass the key; the tag links pass the saved spelling.
  Used by: `filter-blog-by-tag`, `link-post-tags-to-filter`.
- `FilterPost` type in `src/lib/blog/types.ts`: `{ slug: string; tags: string[] }`, the only post data the client
  filter receives besides the server-rendered card node (no body, no excerpt). Used by: `filter-blog-by-tag`.

## Extension points

- Published-post tag rule: `src/lib/admin/blogposts.ts` `missingPublishTag`, applied through `checkBlogPost`. A writer
  of a post record (a new route, a restore, an assistant save) calls `checkBlogPost` or `missingPublishTag` before it
  writes; it never states the rule again. Used by: `require-tag-to-publish-post`.
- Public blog tag rules: `src/lib/blog/types.ts` (`blogTagKey`, `tagChoices`, `postHasTag`, `resolveTagParam`,
  `tagFilterHref`, `TagChoice`, `TagSelection`, `FilterPost`). A public feature that groups, matches or links posts by
  tag calls these; `TagSelection` is a union, so a view that switches on `kind` with an exhaustive `never` check is a
  compile error when a kind is added. Used by: `filter-blog-by-tag`, `link-post-tags-to-filter`.
- Tag link looks: `src/app/components/blog/PostTagLinks.tsx` `TAG_LINK_LOOKS` (`Record<TagLinkLook, string>`, the token
  class names of each place a tag link is drawn: `card`, `article`). A new place that shows a post's tags adds its look
  to `TagLinkLook` and its classes; a look left out is a compile error. Used by: `link-post-tags-to-filter`.

## Boundaries

- B1: `src/app/blog/page.tsx` and `src/app/components/blog/BlogIndex.tsx` contain none of `useSearchParams`, `searchParams`, `cookies(`, `headers(` or `@/lib/auth`, and `src/app/blog/page.tsx` still contains `export const revalidate = false`.
- B2: Under `src/app/blog/` and `src/app/components/blog/`, `useSearchParams` appears only in `src/app/components/blog/BlogTagFilter.tsx`, and the only file there that starts with `"use client"` is `src/app/components/blog/BlogTagFilter.tsx`.
- B3: `src/app/components/blog/BlogTagFilter.tsx`, `src/app/components/blog/BlogTagView.tsx` and `src/app/components/blog/PostTagLinks.tsx`, where they exist, import from `@/lib/` only `@/lib/blog/types`, and `src/lib/blog/types.ts` has no import statement.
- B4: No file under `src/app/blog/` or `src/app/components/blog/` calls `.toLowerCase(` or `.toUpperCase(`; blog tag keys come only from `blogTagKey` in `src/lib/blog/types.ts`.
- B5: The text `/blog/?tag=` appears under `src/` only in `src/lib/blog/types.ts`.
- B6: The text `At least one tag is needed to publish a post.` appears under `src/` only in `src/lib/admin/blogposts.ts`.
- B7: `src/app/rss.xml/route.ts`, `src/app/sitemap.ts` and `src/lib/blog/rss.ts` name none of `blogTagKey`, `tagChoices`, `postHasTag`, `resolveTagParam` or `tagFilterHref`.

## Slices

### require-tag-to-publish-post
Adds:
Changes:
- `src/lib/admin/blogposts.ts`
- `src/lib/server/postStore.ts`
- `src/app/api/admin/blog-posts/route.ts`
- `src/lib/server/historyStore.ts`
- `src/app/components/admin/BlogPostsEditor.tsx`
- `src/lib/admin/assistantPostApprove.ts`
- `src/app/components/admin/AssistantPostCards.tsx`
Uses: `missingPublishTag`, `BLOG_MESSAGES.tagRequired`, `checkBlogPost` (extended in place), the published-post tag
rule extension point.

Notes for the spec writer:
- `checkBlogPost` adds `errors.tags` only through `missingPublishTag`; a draft with no tag passes as today, so a fresh
  draft's save and autosave are untouched. `ListEditor` already runs `check` before a save and before an autosave and
  shows `errors`, so an untagged published post is neither saved nor autosaved and the message shows under Tags; the
  form keeps everything typed. No change to `ListEditor.tsx` or `listClient.ts`.
- `BlogPostsEditor.tsx` gives the Tags input `fieldProps("blog-tags-error", errors.tags)` and a
  `<FieldError id="blog-tags-error" text={errors.tags} />`, the pattern every other field of the form already uses.
- `postStore.ts`: the private `checkedContent` answers the content, `"invalid"` or `"tag-required"` (the check failed on
  `tags` alone); `add` answers `{ ok: false, reason: "tag-required" }` and `update` answers `"tag-required"`, nothing is
  written and no saved version is added. The route maps both to `400 { error: "tag-required" }`, after the owner check.
- `historyStore.ts` `restore`: for `blog-posts`, a version that is published and fails `missingPublishTag` (read through
  `blogPostFromData`) answers `"invalid"` and writes nothing; the history route's existing 400 and the panel's existing
  restore-failure message stand. No change to the history route.
- The assistant: `problemsOf` in `assistantPosts.ts` is not changed (the proposal card stays approvable, as the story's
  last scenario needs). `approvePostEdit` returns `{ ok: false, kind: "tag-required" }` when `missingPublishTag(edit.after)`
  holds, before any load or save; its result type is `EditResult | { ok: false; kind: "tag-required" }` declared in
  `assistantPostApprove.ts`, and `postEditSpec` in `AssistantPostCards.tsx` says `BLOG_MESSAGES.tagRequired` for it
  and leaves the card open. The server rule still refuses the same edit if it is sent another way.
- No load is added to the panel; the editor's list load and its retry are unchanged.

### filter-blog-by-tag
Adds:
- `src/app/components/blog/BlogTagFilter.tsx`
- `src/app/components/blog/BlogTagView.tsx`
Changes:
- `src/lib/blog/types.ts`
- `src/app/components/blog/BlogIndex.tsx`
Uses: `blogTagKey`, `tagChoices`, `postHasTag`, `resolveTagParam`, `tagFilterHref`, `FilterPost`, `TagChoice`,
`TagSelection`, the public blog tag rules extension point.

Notes for the spec writer:
- `src/app/blog/page.tsx` is not changed: it stays a kept static page that never reads the request (B1). The filter
  reads the address only in the browser, in `BlogTagFilter.tsx` under the `<Suspense>` in `BlogIndex.tsx`; the first
  paint and the kept HTML are the unfiltered view (story assumption 9).
- `BlogIndex.tsx` keeps the header, the "No posts yet" text and the back link, and keeps today's featured rule (the
  first post marked featured). It hands `BlogTagView`/`BlogTagFilter` the choices, the featured post as
  `{ post: FilterPost, card: ReactNode } | null` and the other posts as `{ post: FilterPost, card: ReactNode }[]`, each
  card a server-rendered `BlogCard`. Under a chosen tag the featured block shows only if the featured post has the tag;
  the list shows the matching others (story assumption 6). Under "All" or an unknown tag, every post shows.
- The row of choices is links, so the address, sharing and the back button work with no state of the filter's own;
  "All" is `/blog/` and comes first; with no tag on any published post only "All" shows. The row wraps and a long tag
  wraps inside its choice (`[overflow-wrap:anywhere]`, as the cards already do). Style with the tokens of `globals.css`
  only; no `globals.css` change is needed.
- `BlogTagView` switches on `TagSelection["kind"]` with an exhaustive `never` default.
- No new read: the posts come from the existing kept read (`loadPublishedPosts`), whose failure keeps the page's last
  good copy as today. Nothing about the filter is stored or sent anywhere.

### link-post-tags-to-filter
Adds:
- `src/app/components/blog/PostTagLinks.tsx`
Changes:
- `src/app/components/blog/BlogCard.tsx`
- `src/app/components/blog/BlogArticle.tsx`
Uses: `tagFilterHref`, `blogTagKey` (through the filter it links to), the tag link looks extension point.

Notes for the spec writer:
- Both the card and the post page draw tags only through `PostTagLinks` (one component, two looks); neither keeps its
  own tag markup. A post with no tag draws no tag area.
- On the card, the date, reading time and tag links move out of the card's post link into a sibling element inside the
  same `<article>`, so there is no link inside a link; the title, excerpt and cover still open the post.
- A tag link carries the saved spelling (`tagFilterHref(tag)`); the filter matches it by key, so "React" and "react"
  open the same posts and `C++` reads back as `C++`. Ordinary `next/link` links in the same tab, so the back button
  returns to the card or post.
- The admin preview (`PostPreview.tsx`) uses `PostBody` only and gets no tag links.
