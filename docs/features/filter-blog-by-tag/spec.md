# Filter Blog By Tag — Feature Specification

> Story: [story.md](story.md). Impact: [impact.md](impact.md). Design: docs/requirements/blog-tags-and-filter-design.md.
> Version 3 · 2026-12-19

## 1. Scenarios

| Scenario (story.md) | Test rows |
| --- | --- |
| Visitor sees All and one choice per tag of the published posts | E2E-01, E2E-12, E2E-13 |
| Visitor chooses a tag and sees only its posts | E2E-02, E2E-14 |
| Tags that differ only in capital letters are one choice | E2E-03, E2E-04 |
| Visitor opens a shared address that carries a tag | E2E-05 |
| Visitor opens the blog with a tag no published post has | E2E-06 |
| A tag used only by drafts is not a known tag | E2E-07 |
| Visitor chooses All and sees every post including untagged ones | E2E-08 |
| Visitor goes back after choosing a tag | E2E-09 |
| The blog stays a kept page that is the same for every visitor | E2E-10, E2E-15 |
| The feed and the sitemap are the same with or without a tag | E2E-11 |

## 2. Decisions

- D1 — The design's modules, helpers, extension point and boundaries B1–B7 bind this slice; `src/app/blog/page.tsx` is not changed and the address is read only in `BlogTagFilter.tsx` under a `<Suspense>` in `BlogIndex.tsx` (Invariant 1, intent §5, §8). [human: intent §5]
- D2 — Only published posts feed the choices and the view (`loadPublishedPosts` already returns published posts only), so a draft's tag can never be offered. [human: intent §5]
- D3 — The first paint (kept HTML, the `<Suspense>` fallback, and a visitor without script) is the unfiltered view with "All" chosen; a tag address narrows it after hydration (story assumption 9). [human: intent §5]
- D4 — The choices and cards are server-rendered once in `BlogIndex`; the client component receives each card as a ReactNode plus `{ slug, tags }` and never a body or excerpt. [auto]
- D5 — Order of choices: "All" first, then by number of published posts using the tag (most first), then label by `localeCompare` (default locale); the label is the first spelling met. The count is not shown (story Deferred). [auto]
- D6 — With posts but no tag anywhere, the row holds only "All". With no published posts at all there is no row and no note, only "No posts yet — check back soon!" as today. [auto]
- D7 — The row is `<nav aria-label="Blog tags">` holding a list of `next/link` links; the chosen link has `aria-current="page"`; "All" is chosen for the `all` and `unknown` kinds. [auto]
- D8 — Under a chosen tag: Featured shows only when the featured post has the tag; All Posts lists the matching others; a section with nothing to list is left out (story assumption 6). [auto]
- D9 — The note for an unknown tag is one line above the Featured block, with the typed text as given (an empty address tag gives `""`), wrapped with `[overflow-wrap:anywhere]`. [auto]
- D10 — The existing `E2E-07` of `blog-featured-and-readable-posts.spec.ts` looks up a tag text on `/blog/` with `getByText`, which now also matches the choice; it is amended to look inside the cards only. [auto]
- D11 — No change to `globals.css`, `CLAUDE.md`, the feed, the sitemap, the admin panel, any route, table, setting or dependency. [auto]

## 3. Contract

### Shared pieces
`src/lib/blog/types.ts` gains, with no import statement (B3), the design's signatures:
- `blogTagKey(tag: string): string` — trimmed and lowercased; the only lowercasing of a blog tag (B4).
- `interface TagChoice { key: string; label: string; count: number }`
- `tagChoices(posts: readonly { tags?: string[] }[]): TagChoice[]` — distinct keys, blank tags skipped, order per D5.
- `postHasTag(post: { tags?: string[] }, key: string): boolean`
- `type TagSelection = { kind: "all" } | { kind: "tag"; choice: TagChoice } | { kind: "unknown"; typed: string }`
- `resolveTagParam(raw: string | null, choices: readonly TagChoice[]): TagSelection` — null gives `all`; a `blogTagKey(raw)` that matches a choice gives `tag`; anything else (including `""`) gives `unknown` with `typed: raw`.
- `tagFilterHref(tag: string): string` — `"/blog/?tag=" + encodeURIComponent(tag)`; the only builder (B5).
- `interface FilterPost { slug: string; tags: string[] }`

`src/app/components/blog/BlogTagView.tsx` (no `"use client"`, no hooks): default export taking `{ choices: TagChoice[]; selection: TagSelection; featured: FilterEntry | null; rows: FilterEntry[] }` where `FilterEntry = { post: FilterPost; card: ReactNode }`. It draws, in order, the row, the unknown note, the Featured section (`aria-labelledby="featured-heading"`, heading "Featured") and the All Posts section (`aria-labelledby="all-posts-heading"`, heading "All Posts"), keeping the current markup and token classes of `BlogIndex`. It switches on `selection.kind` with an exhaustive `never` default.

`src/app/components/blog/BlogTagFilter.tsx` (`"use client"`): same props; reads `useSearchParams().get("tag")`, calls `resolveTagParam`, filters `featured` and `rows` with `postHasTag(post, choice.key)` for kind `tag`, and renders `BlogTagView`. No state, no storage.

`BlogIndex.tsx` (server): keeps the page header, the back link and the featured rule (first post marked featured); builds `tagChoices(posts)`, one `BlogCard` per post, and renders `<Suspense fallback={<BlogTagView … selection all />}><BlogTagFilter … /></Suspense>` between the header and the back link.

### Visible text
- Row label (`aria-label`): `Blog tags`. First choice: `All` (href `/blog/`). Other choices: the label, href `/blog/?tag=<key>` encoded.
- Note: `No posts have the tag "<typed>". Showing all posts.`
- Unchanged: `Featured`, `All Posts`, `No posts yet — check back soon!`.

### Must not
`src/app/blog/page.tsx`, `rss.xml/route.ts`, `sitemap.ts`, `src/lib/blog/rss.ts`, `BlogCard.tsx` and `BlogArticle.tsx` are not changed (tag links on cards are the next slice). No raw colour, no `dark:`, no `toLowerCase`/`toUpperCase` in blog files, no second statement of the filter address.

## 4. Test rows

Fixtures (seeded through the owner's blog-posts route and Publish, as `blog-featured-and-readable-posts.spec.ts` does; a complete post has title, excerpt, date, body): **P1** "Hooks in practice", tags `["React"]`, 2026-05-10; **P2** "Reducers explained", tags `["React"]`, 2026-05-09; **P3** "Cold brew notes", tags `["Coffee"]`, 2026-05-08; **P4** "Untagged musings", no tags; **D1** draft "Secret plans", tags `["Secret"]`. Visitors use a fresh browser, no sign-in.

| ID | Scenario | Method | Start | Action | Expected |
| --- | --- | --- | --- | --- | --- |
| E2E-01 | Visitor sees All and one choice per tag of the published posts | e2e | P1, P2, P3 published, D1 draft | GET `/blog/` raw HTML, then open `/blog/` | Raw HTML contains all three titles, `Blog tags` and `/blog/?tag=react`; links in the `Blog tags` nav read `All`, `React`, `Coffee` in that order with hrefs `/blog/`, `/blog/?tag=react`, `/blog/?tag=coffee`; `All` alone has `aria-current="page"`; neither HTML nor page contains `Secret` |
| E2E-02 | Visitor chooses a tag and sees only its posts | e2e | P1, P2, P3 published | Open `/blog/`, click `React` | URL is `/blog/?tag=react`; titles shown: Hooks in practice, Reducers explained; Cold brew notes not on the page; `React` has `aria-current="page"`, `All` has not |
| E2E-03 | Tags that differ only in capital letters are one choice | e2e | P1 tagged `["React"]`, P2 tagged `["react"]` | Open `/blog/` | Exactly two links in the nav (`All`, `React`); label `React` (P1 is first); href `/blog/?tag=react` |
| E2E-04 | Tags that differ only in capital letters are one choice | e2e | same as E2E-03 | Click `React` | Both titles shown |
| E2E-05 | Visitor opens a shared address that carries a tag | e2e | P1, P2, P3 published | Open `/blog/?tag=REACT` directly | Only P1 and P2 shown (P3 absent); `React` has `aria-current="page"`; no note |
| E2E-06 | Visitor opens the blog with a tag no published post has | e2e | P1, P2, P3 published | Open `/blog/?tag=Rust`, `/blog/?tag=Reakt`, `/blog/?tag=` in turn | Each shows all three titles with `All` chosen, and the lines `No posts have the tag "Rust". Showing all posts.`, `No posts have the tag "Reakt". Showing all posts.`, `No posts have the tag "". Showing all posts.` |
| E2E-07 | A tag used only by drafts is not a known tag | e2e | P1, P2, P3 published, D1 draft | Open `/blog/?tag=Secret` | All three published titles shown; line `No posts have the tag "Secret". Showing all posts.`; `Secret plans` not on the page; `All` chosen |
| E2E-08 | Visitor chooses All and sees every post including untagged ones | e2e | P1, P2, P4 published | Open `/blog/?tag=react`, click `All` | URL is `/blog/` with no query; P1, P2 and P4 shown |
| E2E-09 | Visitor goes back after choosing a tag | e2e | P1, P2, P3 published | Open `/blog/`, click `React`, browser back | URL `/blog/`; all three titles shown; `All` has `aria-current="page"` |
| E2E-10 | The blog stays a kept page that is the same for every visitor | e2e | P1, P2, P3 published, D1 draft | GET `/blog/` and `/blog/?tag=react`; read the build output | `[guard]` Both bodies are byte-identical; the prerendered `.next/server/app/blog.html` exists |
| E2E-11 | The feed and the sitemap are the same with or without a tag | e2e | P1, P2, P3 published, D1 draft | GET `/rss.xml` and `/sitemap.xml`, open `/blog/?tag=React` in a browser, GET both again | `[guard]` Each body is identical before and after; the feed lists the three published titles and neither file mentions `Secret` |
| E2E-12 | Visitor sees All and one choice per tag of the published posts | e2e | (a) only P4 published; (b) nothing published | Open `/blog/` in each | (a) nav holds only `All`, chosen, and P4 is shown; (b) no `Blog tags` nav and no note, text `No posts yet — check back soon!` |
| E2E-13 | Visitor sees All and one choice per tag of the published posts | e2e | One post tagged with 60 `T` characters and 8 other posts each with its own 12-letter tag (`tagaaaaaaaaa`, `tagbbbbbbbbb`, `tagccccccccc`, `tagddddddddd`, `tageeeeeeeee`, `tagfffffffff`, `taggggggggg`, `taghhhhhhhhh`); viewport 360×800 | Open `/blog/` | No sideways scroll (`scrollWidth` ≤ 360); the 60-character choice has `scrollWidth` ≤ `clientWidth`+1; the distinct `offsetTop` values of the nav's links number more than 1 |
| E2E-14 | Visitor chooses a tag and sees only its posts | e2e | P1 marked featured; P1, P2, P3 published | Click `Coffee`, then `React` | Coffee: no `Featured` region, `All Posts` lists only Cold brew notes. React: `Featured` holds Hooks in practice, `All Posts` holds only Reducers explained |
| E2E-15 | The blog stays a kept page that is the same for every visitor | e2e | P1, P2, P3 published; browser with JavaScript off | Open `/blog/?tag=react` | `[guard]` All three titles shown, `All` chosen, no note |

## 8. Steps

### Step 1 — Tag rules, the choices row and the shared view

- **Tests:** E2E-01, E2E-03, E2E-12, E2E-13
- **Depends on:** none
- **Files:**
  - change `src/lib/blog/types.ts`
  - add `src/app/components/blog/BlogTagView.tsx`
  - change `src/app/components/blog/BlogIndex.tsx`
  - add `e2e/filter-blog-by-tag.spec.ts`
  - change `e2e/blog-featured-and-readable-posts.spec.ts`
- **Risk:** low — a rendering change on a kept page; no data, no permission.
- **Verify:**
  - `npx playwright test e2e/filter-blog-by-tag.spec.ts -g "E2E-01|E2E-03|E2E-12|E2E-13"` → 4 passed
  - `npx playwright test e2e/blog-featured-and-readable-posts.spec.ts e2e/blog-tags-and-filter-design.spec.ts --workers=1` → existing specs pass
- **Stop-if:** `npm run build` fails because `BlogCard` cannot be rendered from `BlogIndex`.
- **Reuse:** `BlogCard`, `BlogPostLite` and `formatDate` from `src/lib/blog/types.ts`; the Featured and All Posts markup of `BlogIndex` moves into `BlogTagView`.
- **Notes:** Move the Featured and All Posts markup of `BlogIndex` into `BlogTagView`; do not copy it. `BlogIndex` renders `BlogTagView` directly with selection `all` in this Step. Amend `E2E-07` of the featured spec per D10 (for the tag strings only, use `articles(page).getByText(text, { exact: true })` in place of `page.getByText`); `git grep -n "getByText" e2e` on specs that open `/blog/` finds any other ambiguous tag lookup, and the specs that open `/blog/` (site-smoke, golden-pothos-site-frame, greenhouse-redesign-acceptance) are run to catch any break.

### Step 2 — The address narrows the list in the browser

- **Tests:** E2E-02, E2E-04, E2E-05, E2E-06, E2E-07, E2E-08, E2E-09, E2E-10, E2E-11, E2E-14, E2E-15
- **Depends on:** Step 1
- **Files:**
  - add `src/app/components/blog/BlogTagFilter.tsx`
  - change `src/app/components/blog/BlogIndex.tsx`
  - change `e2e/filter-blog-by-tag.spec.ts`
- **Risk:** low — the page stays kept; the filter reads only the browser's address.
- **Verify:**
  - `npx playwright test e2e/filter-blog-by-tag.spec.ts` → 15 passed
  - `npx playwright test e2e/blog-featured-and-readable-posts.spec.ts e2e/blog-tags-and-filter-design.spec.ts --workers=1` → existing specs pass
  - `npm run build` → `/blog` listed as static
- **Stop-if:** `npm run build` lists `/blog` as dynamic after the change (the `<Suspense>` boundary is missing or `useSearchParams` leaked outside `BlogTagFilter.tsx`).
- **Notes:** The Suspense fallback is the same `BlogTagView` with selection `all` that Step 1 renders. E2E-10, E2E-11 and E2E-15 are `[guard]` rows: they already hold and must keep holding.

### Step 3 — thermos fix (Q4): render the filtered view once

This Step also settles thermos note Q7.

- **Tests:** none new (structure only); the E2E rows of Steps 1 and 2 must keep passing, and `e2e/blog-featured-and-readable-posts.spec.ts` must pass again (its card-holding checks).
- **Depends on:** Step 2
- **Files:**
  - change `src/app/components/blog/BlogTagFilter.tsx`
  - change `src/app/components/blog/BlogIndex.tsx`
  - change `src/app/components/blog/BlogTagView.tsx`
- **Risk:** high — behaviour must not change on a kept page.
- **Reuse:** `BlogTagView`, `FilterEntry`, `postHasTag` and `resolveTagParam` stay the shared pieces; nothing is copied.
- **Done when:**
  - The published cards are rendered once, on the server, and are never replaced after load: no card is passed to a client component as a prop, none is rendered as a `<Suspense>` fallback and again inside the client filter, and nothing in the list is re-mounted when the page loads with no tag. A card held by a test before hydration is still attached afterwards.
  - The client part reads the tag from the address (the sole `useSearchParams` use, under a `<Suspense>` whose fallback is not a second copy of the list) and only shows or hides: the cards that do or do not match (for example by marking non-matching cards hidden), the "Featured" and "All Posts" headings, the empty-result note, the chosen tag's state (`aria-current`) and the unknown-tag note. The unfiltered first paint and the no-script view stay as D3 says.
  - Behaviour is exactly the slice's scenarios (choices row, filtered view, address, unknown-tag note, "All", static page, no draft tags); the Contract's row, texts and markup are unchanged.
  - The client file has one render branch (no `selection.kind === "tag"` branch with its own copy of the markup); the key is computed once as `selection.kind === "tag" ? selection.choice.key : null`.
  - The click-capture handler that calls `window.history.pushState` is isolated in a small named hook or wrapper in the same file (for example `useChooseInPlace`), not written inline in the component body.
  - A comment on that hook or wrapper says why a `Link` cannot do the job: the router would answer a link back to `/blog/` from a page opened with a tag by reusing that page's kept entry with the address unchanged, so a choice changes the address in place and the address stays the only state.
  - The handler's guards are unchanged: primary button only, no meta/ctrl/shift/alt key, only an `a` inside a `nav`, with `preventDefault`, `stopPropagation` and `pushState(null, "", href)`.
  - `"use client"` and the sole `useSearchParams` use stay in `BlogTagFilter.tsx`; only the three files above change and no e2e file is added, changed or deleted.
- **Verify:**
  - `npm run typecheck`
  - `npm run lint:new`
  - `npx playwright test e2e/filter-blog-by-tag.spec.ts` → 15 passed
  - `npx playwright test e2e/blog-featured-and-readable-posts.spec.ts e2e/blog-tags-and-filter-design.spec.ts --workers=1` → existing specs pass
  - `npm run build` → `/blog` listed as static
- **Stop-if:** `npm run build` lists `/blog` as dynamic, or any E2E row of `filter-blog-by-tag.spec.ts` fails after the change.
- **Notes:** [auto: orchestrator] The first version of this Step only de-duplicated `BlogTagFilter.tsx`; the post-load swap of the whole list (Q7) broke `blog-featured-and-readable-posts.spec.ts`, so the Step now also removes it. D4's "client component receives each card as a ReactNode" is superseded by this Step.

### Step 4 — thermos fix (Q8): show or hide the server-drawn cards inside React

- **Tests:** none new (structure only); the E2E rows of Steps 1 and 2 must keep passing, and `e2e/link-post-tags-to-filter.spec.ts`, `e2e/blog-featured-and-readable-posts.spec.ts` and `e2e/blog-tags-and-filter-acceptance.spec.ts` must pass.
- **Depends on:** Step 3
- **Files:**
  - change `src/app/components/blog/BlogTagFilter.tsx`
  - change `src/app/components/blog/BlogIndex.tsx`
- **Risk:** high — behaviour must not change on a kept page.
- **Reuse:** `resolveTagParam`, `postHasTag`, `FilterPost` and `BlogTagView` (the row and the unknown note) stay the shared pieces; `useChooseInPlace` stays as it is. No new file: DESIGN-B2 allows `"use client"` and `useSearchParams` in `BlogTagFilter.tsx` only, so the new small client wrappers are named exports of that file.
- **Done when:**
  - The function `useShowOnly` no longer exists; nothing in the blog files calls `replaceWith`, `document.createComment`, `querySelector` or `querySelectorAll`, and no `useRef` registry of elements is kept.
  - `BlogIndex.tsx` has no `data-blog-list`, `data-post-slug`, `data-featured-section` or `data-all-section` attribute and no other attribute that exists for the filter to find a node by; `git grep` for the four names finds nothing under `src`.
  - Each card and each section (the "Featured" and "All Posts" blocks with their headings) is drawn once, on the server, in `BlogIndex.tsx` and passed as `children` to a small client wrapper exported by `BlogTagFilter.tsx` (for example `ShowWhen`, given the post's `tags` or the posts of the section); the wrapper returns its children when the selection matches and `null` when it does not (a `hidden` attribute is not enough: E2E-02 and E2E-14 count a non-matching title as 0, and `getByText` counts hidden elements). The "All Posts" section wrapper hides the section when none of its posts match, as today.
  - No node is removed or re-inserted outside React; no wrapper holds a copy of a card, and no card is passed as a prop (only as `children`).
  - The selection reaches the wrappers without any of them calling `useSearchParams` (a wrapper that suspended would leave the cards out of the static HTML): the one `useSearchParams` use stays in `BlogTagFilter.tsx` under a `<Suspense>` whose fallback is the row only (no cards), and publishes the resolved key to the wrappers through one small selection store in the same file (read with `useSyncExternalStore`, server snapshot "no filter", so the static HTML and the first client render show every card). The cards are in the static HTML, and a card held by a test before hydration is still attached afterwards.
  - The row, the `aria-current` state, the unknown-tag note, the "No posts yet — check back soon!" text, the click-capture hook with its comment and guards and the tag links are unchanged; behaviour is exactly the slice's scenarios and `/blog/` stays a static page.
  - Only the two files above change; no e2e file is added, changed or deleted.
- **Verify:**
  - `npm run typecheck`
  - `npm run lint:new`
  - `npx playwright test e2e/filter-blog-by-tag.spec.ts` → 15 passed
  - `npx playwright test e2e/link-post-tags-to-filter.spec.ts e2e/blog-featured-and-readable-posts.spec.ts e2e/blog-tags-and-filter-acceptance.spec.ts e2e/blog-tags-and-filter-design.spec.ts --workers=1` → existing specs pass
  - `npm run build` → `/blog` listed as static
- **Stop-if:** `npm run build` lists `/blog` as dynamic or fails with a missing-Suspense error, or a card is missing from the static HTML.
- **Notes:** [auto] Supersedes the DOM-surgery approach of Step 3 (`useShowOnly`); D4 and Step 3's "only shows or hides" still hold, now done by React returning `null` for a non-matching child rather than by moving nodes.

### Step 5 — thermos fix (Q9): the in-place click handler belongs to the choices row

- **Tests:** none new (structure only); the E2E rows of Steps 1 and 2 must keep passing, and the existing blog specs must pass.
- **Depends on:** Step 4
- **Files:**
  - change `src/app/components/blog/BlogTagFilter.tsx`
  - change `src/app/components/blog/BlogTagView.tsx`
- **Risk:** high — behaviour must not change on a kept page.
- **Reuse:** `BlogTagView` (the row, already the one owner of the `nav` and its links) hosts the handler's attachment point; the handler body is the existing one, moved not rewritten. No new file. Not the Next router: a choice from a page opened with a tag back to `/blog/` is answered by reusing that page's kept entry with the address unchanged (the limitation of Step 3), so `router.push`/`router.replace` and `Link` cannot make the address and the list change in place.
- **Done when:**
  - The name `useChooseInPlace` no longer exists under `src`, and no function with a `use` name is a plain function that calls no hook; the handler is a plain factory with a non-`use` name (for example `inPlaceClick`) in `BlogTagFilter.tsx`.
  - `BlogTagFilter.tsx` no longer wraps `BlogTagView` in a `<div onClickCapture>` and no handler there matches markup with `closest("nav a")`; `BlogTagView.tsx` takes an optional `onChoose` prop (a mouse-event handler, no hooks, no `"use client"` added) and puts it on its own `<nav aria-label="Blog tags">` as `onClickCapture`, so the handler is attached to the choices row it belongs to; the server-drawn fallback row in `BlogIndex.tsx` passes none and is unchanged.
  - The handler only reacts to a click on an `a` inside that `nav` (`closest("a")` from the target), with the unchanged guards: primary button only, no meta/ctrl/shift/alt key, `preventDefault`, `stopPropagation` and `pushState(null, "", href)`.
  - A comment on the factory names the limitation above (why the router or a `Link` cannot do the job on this kept static page, so the address stays the only state).
  - Behaviour is unchanged: picking a tag or All updates the address and the list in place, back/forward work, and the choices stay real links (`href` kept, no-script and modified clicks fall through).
  - Only the two files above change; the Step 4 selection store, `ShowWhen`, `ShowSectionWhen` and `BlogIndex.tsx` are untouched; no e2e file is added, changed or deleted.
- **Verify:**
  - `npm run typecheck`
  - `npm run lint:new`
  - `npx playwright test e2e/filter-blog-by-tag.spec.ts` → 15 passed
  - `npx playwright test e2e/link-post-tags-to-filter.spec.ts e2e/blog-featured-and-readable-posts.spec.ts e2e/blog-tags-and-filter-acceptance.spec.ts e2e/blog-tags-and-filter-design.spec.ts --workers=1` → existing specs pass
  - `npm run build` → `/blog` listed as static
- **Stop-if:** `npm run build` lists `/blog` as dynamic, or any E2E row of `filter-blog-by-tag.spec.ts` fails after the change.
- **Notes:** [auto] Router rejected for the reason Step 3 recorded; the brief's fallback (one plain factory attached to its own row, with a comment) is used. Supersedes Step 3's "small named hook or wrapper" wording only for the name and the attachment point.

### Step 6 — thermos fix (Q14): a context provider replaces the module-level selection store

- **Tests:** none new (structure only); the E2E rows of Steps 1 and 2 must keep passing, and `e2e/link-post-tags-to-filter.spec.ts`, `e2e/blog-featured-and-readable-posts.spec.ts` and `e2e/blog-tags-and-filter-acceptance.spec.ts` must pass.
- **Depends on:** Step 5
- **Files:**
  - change `src/app/components/blog/BlogTagFilter.tsx`
  - change `src/app/components/blog/BlogIndex.tsx`
  - change `CLAUDE.md`
- **Risk:** high — behaviour must not change on a kept page.
- **Reuse:** `resolveTagParam`, `postHasTag`, `FilterPost`, `BlogTagView` (the row and the unknown note) and `inPlaceClick` stay as they are; React's own `createContext`/`useContext` replaces the hand-made store. No new file: DESIGN-B2 allows `"use client"` and `useSearchParams` in `BlogTagFilter.tsx` only, so the provider is a named export of that file.
- **Done when:**
  - `BlogTagFilter.tsx` has no `selectedKey`, `listeners`, `publish`, `subscribe`, `useSelectedKey`, `useSyncExternalStore` or `publish(null)` cleanup, and no server-snapshot trick; no module-level mutable variable remains in the file. The one `useEffect` allowed is the row's report of the resolved selection to the provider's setter.
  - A client context provider exported by `BlogTagFilter.tsx` (for example `BlogTagProvider`, given `choices`, `empty` and `children`) sits OUTSIDE the Suspense boundary and wraps both the choices row and the server-drawn cards (passed as `children`, so they stay in the static HTML). It owns the selection in React state (`useState`), initially "no tag", so the prerendered HTML shows every post, and provides the selection (the key, or null for no filter) and a setter through a context. The choices row (a component of the same file, `BlogTagView` with `onChoose={inPlaceClick()}`) stays inside the Suspense boundary and is the one place that calls `useSearchParams`: it resolves the value with `resolveTagParam` and reports the result to the provider through the context's setter, in an effect keyed on the search value. No module-level variable, no listener set, no publish/subscribe, no server-snapshot trick.
  - `ShowWhen` and `ShowSectionWhen` read that context with `useContext` and nothing else; neither calls `useSearchParams`; their output (the children, or `null` when no tag matches) is unchanged. Outside a provider the context reads "no filter".
  - The cards stay drawn once, on the server, in `BlogIndex.tsx` and are passed to the provider as `children` (never as a prop other than `children`); no second copy of the list is rendered as a `<Suspense>` fallback or after load, and nothing is re-mounted when the page loads with no tag: the cards are in the static HTML and a card held by a test before hydration is still attached afterwards (Q7, Q8).
  - `BlogIndex.tsx` places the provider (with the cards inside it) outside the `<Suspense>` boundary, with the choices row (the only reader of `useSearchParams`) inside it, so the page does not read the request on the server, the cards are never replaced by the fallback at prerender, and `/blog/` stays a static page; the fallback is the choices row only, as before.
  - The in-place click handling of Q9 is unchanged: `inPlaceClick`, its comment and guards, and its attachment to the row's own `nav` through `BlogTagView`'s `onChoose`.
  - The row, `aria-current`, the unknown-tag note, "No posts yet — check back soon!", the tag links and the Contract's texts are unchanged; behaviour is exactly the slice's scenarios.
  - The `/blog/` row of the Routes table in `CLAUDE.md` says that the page filters by one tag from the `?tag=` address in the browser (a client part under a Suspense boundary), with the page still static (`revalidate = false`, drafts never listed); no other row or paragraph of `CLAUDE.md` changes.
  - Only the three files above change; no e2e file is added, changed or deleted.
- **Verify:**
  - `npm run typecheck`
  - `npm run lint:new`
  - `npx playwright test e2e/filter-blog-by-tag.spec.ts` → 15 passed
  - `npx playwright test e2e/link-post-tags-to-filter.spec.ts e2e/blog-featured-and-readable-posts.spec.ts e2e/blog-tags-and-filter-acceptance.spec.ts e2e/blog-tags-and-filter-design.spec.ts --workers=1` → existing specs pass
  - `npm run build` → `/blog` listed as static
- **Stop-if:** `npm run build` lists `/blog` as dynamic or fails with a missing-Suspense error, a card is missing from the static HTML, or a card held before hydration is detached afterwards (the provider cannot sit under a boundary without leaving the cards out or re-mounting them: report BLOCKED with the evidence).
- **Notes:** [auto: orchestrator] The provider sits outside Suspense and the row reports the selection to it: a `useSearchParams` reader above the cards leaves only the fallback in the static HTML and the cards vanish (E2E-15). Supersedes Step 4's "one small selection store ... read with `useSyncExternalStore`" wording only; the wrappers' behaviour (return children or `null`) and Step 5's handler placement hold. The `CLAUDE.md` edit follows thermos round 3 notes B5/Q20.

## Version history

| Version | Date | Change |
| ------- | ---- | ------ |
| 2 | 2026-12-19 | Step 3: thermos fix Q4, render the filtered view once in `BlogTagFilter.tsx` |
| 3 | 2026-12-19 | Step 3 widened (plan correction): cards rendered once on the server and never swapped after load (Q7); Files gain `BlogIndex.tsx`, `BlogTagView.tsx` |
| 4 | 2026-12-19 | Step 3 heading restored to "thermos fix (Q4)" (plan correction, [auto: orchestrator]); Q7 mentioned in the body |
| 5 | 2026-12-20 | Step 4: thermos fix Q8, React-owned show/hide of the server-drawn cards replaces `useShowOnly` |
| 6 | 2026-12-20 | Step 5: thermos fix Q9, in-place click handler becomes a plain factory attached to the choices row |
| 7 | 2026-12-20 | Step 6: thermos fix Q14, a context provider replaces the module-level selection store; CLAUDE.md `/blog/` row |
| 8 | 2026-12-20 | Step 6 plan correction ([auto: orchestrator]): provider outside Suspense holds the selection in state; the row reports it from `useSearchParams` |
