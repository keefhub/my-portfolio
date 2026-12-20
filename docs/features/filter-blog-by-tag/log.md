# Factory log: filter-blog-by-tag

Rendered by `npm run factory -- close` (or `log`) from events.jsonl, the DONE worker reports and completion.md. Do not edit.

## Events

| Time | Type | Step | Station | Attempt | Outcome | Model | Tokens in/out/cache read/cache write | Duration |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2026-12-19T18:55:06.882Z | dispatch | - | story-write | 1 | done | claude-sonnet-5-5 | 14/4483/368487/64098 | 29.8s |
| 2026-12-19T18:56:21.722Z | dispatch | - | story-write | 2 | done | claude-sonnet-5-5 | 10/2066/231976/57667 | 14.5s |
| 2026-12-19T20:20:55.115Z | dispatch | - | spec-write | 1 | done | claude-sonnet-5-5 | 26/22470/1358484/124963 | 139.5s |
| 2026-12-19T20:21:41.475Z | dispatch | - | spec-verify | 1 | pass | claude-sonnet-5-5 | 14/4369/381964/79709 | 31.5s |
| 2026-12-19T20:22:18.027Z | dispatch | - | spec-cold-read | 1 | pass | claude-sonnet-5-5 | 14/4742/350804/67376 | 35.7s |
| 2026-12-19T20:22:52.906Z | dispatch | - | spec-revise | 1 | done | claude-sonnet-5-5 | 14/3532/522183/75490 | 23.6s |
| 2026-12-19T20:23:55.923Z | dispatch | 1 | tests | 1 | done | claude-sonnet-5-5 | 20/8621/711590/79242 | 48.2s |
| 2026-12-19T20:24:36.730Z | red | 1 | - | - | pass | - | - | - |
| 2026-12-19T20:26:37.359Z | dispatch | 1 | implement | 1 | done | claude-sonnet-5-5 | 10/4581/343898/70129 | 119.8s |
| 2026-12-19T20:28:02.815Z | gate | 1 | - | - | pass | - | - | - |
| 2026-12-19T20:28:02.955Z | commit | 1 | - | 1 | committed | - | - | - |
| 2026-12-19T20:29:25.698Z | dispatch | 2 | tests | 1 | done | claude-sonnet-5-5 | 18/12295/626528/80574 | 73.9s |
| 2026-12-19T20:30:48.093Z | red | 2 | - | - | fail | - | - | - |
| 2026-12-19T20:31:06.389Z | dispatch | 2 | tests | 2 | done | claude-sonnet-5-5 | 10/1200/353507/73008 | 17.6s |
| 2026-12-19T20:32:34.588Z | red | 2 | - | - | pass | - | - | - |
| 2026-12-19T20:38:58.421Z | dispatch | 2 | implement | 1 | done | claude-sonnet-5-5 | 46/12417/2096802/90069 | 382.9s |
| 2026-12-19T20:40:23.422Z | gate | 2 | - | - | pass | - | - | - |
| 2026-12-19T20:40:23.563Z | commit | 2 | - | 1 | committed | - | - | - |
| 2026-12-19T20:41:06.811Z | completion | 2 | - | - | e2e-pass | - | - | - |
| 2026-12-19T20:41:22.969Z | dispatch | - | feature-review | 1 | pass | claude-sonnet-5-5 | 6/1879/118212/75059 | 15.5s |
| 2026-12-19T20:41:22.974Z | completion | 2 | - | - | review-pass | - | - | - |
| 2026-12-19T23:33:43.090Z | dispatch | - | spec-revise | 2 | done | claude-sonnet-5-5 | 18/5198/684258/72997 | 31.4s |
| 2026-12-19T23:38:43.701Z | dispatch | 3 | implement | 1 | done | claude-sonnet-5-5 | 20/3508/755324/67626 | 297.9s |
| 2026-12-19T23:40:17.922Z | gate | 3 | - | - | fail | - | - | - |
| 2026-12-19T23:44:19.073Z | dispatch | 3 | fix | 2 | done | claude-sonnet-5-5 | 20/3643/775907/71904 | 240.1s |
| 2026-12-19T23:45:53.774Z | gate | 3 | - | - | fail | - | - | - |
| 2026-12-19T23:45:53.775Z | stop | - | - | - | task-failed-twice | - | - | - |
| 2026-12-19T23:47:12.026Z | dispatch | - | spec-revise | 3 | done | claude-sonnet-5-5 | 18/6475/739115/82635 | 44.0s |
| 2026-12-19T23:49:07.719Z | stop | - | - | - | thermos-fix-refused | - | - | - |
| 2026-12-19T23:49:33.786Z | dispatch | - | spec-revise | 4 | done | claude-sonnet-5-5 | 8/1338/258889/72081 | 10.4s |
| 2026-12-19T23:55:45.764Z | dispatch | 3 | implement | 1 | done | claude-sonnet-5-5 | 24/9942/1032375/21165 | 252.6s |
| 2026-12-19T23:57:21.389Z | gate | 3 | - | - | pass | - | - | - |
| 2026-12-19T23:57:52.958Z | dispatch | 3 | risk-review | 1 | pass | claude-sonnet-5-5 | 8/3737/176736/58828 | 30.9s |
| 2026-12-19T23:57:53.099Z | commit | 3 | - | 1 | committed | - | - | - |
| 2026-12-19T23:58:35.576Z | completion | 3 | - | - | e2e-pass | - | - | - |
| 2026-12-19T23:59:08.017Z | dispatch | - | feature-review | 2 | pass | claude-sonnet-5-5 | 6/3958/119867/79303 | 31.8s |
| 2026-12-19T23:59:08.020Z | completion | 3 | - | - | review-pass | - | - | - |
| 2026-12-20T00:01:37.189Z | dispatch | - | spec-revise | 5 | done | claude-sonnet-5-5 | 18/8076/737390/86812 | 57.2s |
| 2026-12-20T00:03:52.305Z | dispatch | 4 | implement | 1 | done | claude-sonnet-5-5 | 12/3831/437112/71809 | 132.2s |
| 2026-12-20T00:05:37.516Z | gate | 4 | - | - | pass | - | - | - |
| 2026-12-20T00:05:54.497Z | dispatch | 4 | risk-review | 1 | pass | claude-sonnet-5-5 | 8/2230/178246/59822 | 16.4s |
| 2026-12-20T00:05:54.644Z | commit | 4 | - | 1 | committed | - | - | - |
| 2026-12-20T00:06:34.988Z | completion | 4 | - | - | e2e-pass | - | - | - |
| 2026-12-20T00:06:58.018Z | dispatch | - | feature-review | 3 | pass | claude-sonnet-5-5 | 6/2917/121973/85645 | 22.3s |
| 2026-12-20T00:06:58.022Z | completion | 4 | - | - | review-pass | - | - | - |
| 2026-12-20T00:07:48.350Z | dispatch | - | spec-revise | 6 | done | claude-sonnet-5-5 | 20/6846/809949/83240 | 47.5s |
| 2026-12-20T00:10:22.192Z | dispatch | 5 | implement | 1 | done | claude-sonnet-5-5 | 12/3030/427671/68904 | 151.1s |
| 2026-12-20T00:12:14.004Z | gate | 5 | - | - | pass | - | - | - |
| 2026-12-20T00:12:24.071Z | dispatch | 5 | risk-review | 1 | pass | claude-sonnet-5-5 | 8/1215/173905/53493 | 9.2s |
| 2026-12-20T00:12:24.255Z | commit | 5 | - | 1 | committed | - | - | - |
| 2026-12-20T00:13:07.391Z | completion | 5 | - | - | e2e-pass | - | - | - |
| 2026-12-20T00:13:31.101Z | dispatch | - | feature-review | 4 | pass | claude-sonnet-5-5 | 6/3013/123351/88743 | 23.0s |
| 2026-12-20T00:13:31.106Z | completion | 5 | - | - | review-pass | - | - | - |
| 2026-12-20T00:27:31.234Z | dispatch | - | spec-revise | 7 | done | claude-sonnet-5-5 | 20/7195/800315/83010 | 45.7s |
| 2026-12-20T00:28:40.685Z | dispatch | 6 | implement | 1 | blocked | claude-sonnet-5-5 | 12/2820/431987/69969 | 66.7s |
| 2026-12-20T00:28:40.703Z | stop | - | - | - | thermos-fix-refused | - | - | - |
| 2026-12-20T00:29:38.157Z | dispatch | - | spec-revise | 8 | done | claude-sonnet-5-5 | 16/4415/592647/74283 | 28.4s |
| 2026-12-20T00:32:21.927Z | dispatch | 6 | implement | 1 | done | claude-sonnet-5-5 | 12/2882/492831/11430 | 160.4s |
| 2026-12-20T00:34:07.091Z | gate | 6 | - | - | pass | - | - | - |
| 2026-12-20T00:34:18.682Z | dispatch | 6 | risk-review | 1 | pass | claude-sonnet-5-5 | 8/1412/176658/58235 | 10.8s |
| 2026-12-20T00:34:18.821Z | commit | 6 | - | 1 | committed | - | - | - |
| 2026-12-20T00:34:58.085Z | completion | 6 | - | - | e2e-pass | - | - | - |
| 2026-12-20T00:35:21.162Z | dispatch | - | feature-review | 5 | pass | claude-sonnet-5-5 | 6/3003/125897/96353 | 22.3s |
| 2026-12-20T00:35:21.166Z | completion | 6 | - | - | review-pass | - | - | - |

## Steps

| Step | Attempts | Outcome |
| --- | --- | --- |
| 1 | 1 | committed |
| 2 | 2 | committed |
| 3 | 2 | committed |
| 4 | 1 | committed |
| 5 | 1 | committed |
| 6 | 1 | committed |

Stops: task-failed-twice, thermos-fix-refused, thermos-fix-refused

## Decisions and deviations

### Step 1

- Decision (implement a1): [auto] BlogTagView takes an optional `empty` prop so the no-posts state (no tag row, the 'No posts yet' line) is drawn by the same component.
- Decision (implement a1): [auto] In `tagChoices`, a post that repeats a tag counts once for that tag.
- Decision (implement a1): [auto] Rows are rendered as keyed Fragments so the cards stay direct children of the bordered list, as before.
- Decision (implement a1): [auto] The tag row's chips use the existing tokens, `--accent-primary` with `--on-accent-primary` when chosen, and have `[overflow-wrap:anywhere]` so a long tag wraps.
- Deviation (implement a1): BlogTagFilter.tsx and the Suspense wrapper are not created, because the Step lists only BlogTagView and BlogIndex and says BlogIndex renders BlogTagView directly in this Step.

### Step 2

- Decision (implement a1): [auto] `BlogTagFilter` also takes an optional `empty` prop and passes it to `BlogTagView`, so the "No posts yet" state still works.
- Decision (implement a1): [auto] `BlogTagFilter` wraps the view in a `<div>` with an `onClickCapture` handler. For a click on a link inside the tag `nav`, it calls `preventDefault` and `stopPropagation`, then `window.history.pushState` with that link's href. Next's `useSearchParams` follows pushState, so the choice changes the address in place. Without this, clicking All on a page opened directly at `/blog/?tag=react` left the address unchanged: the router reused that page's kept entry instead of showing `/blog/`. Back/forward and ctrl- or shift-clicks are unaffected, because only plain left clicks are handled.
- Decision (implement a1): [auto] In `BlogIndex`, the featured entry is `featuredPost` and the rows are all other posts. `BlogCard` is rendered once per post on the server.
- Deviation (implement a1): In `e2e/filter-blog-by-tag.spec.ts`, E2E-11 now polls `/rss.xml` and `/sitemap.xml` until they list the seeded posts before taking the "before" copy. Only how the test runs changed; no title or assertion did. Without it, the first fetch right after Publish returned the previous kept copy (an empty feed), so the before/after comparison failed.
- Deviation (implement a1): D10 asked for `E2E-07` of `blog-featured-and-readable-posts.spec.ts` to be amended, but that file is not in this Step's Files. I left it alone, and the spec passed unchanged in all three full runs.
- Deviation (implement a1): E2E-15 of `blog-featured-and-readable-posts.spec.ts` failed once with "no box". I think this is a race: the server HTML holds the Suspense fallback, and the client then replaces it with the filter's content, so a locator can lose its element between the visibility check and the box read. I did not confirm that. It did not recur in three further runs.

### Step 3

- Decision (implement a1): [auto] Hiding takes a card or section out of the page and puts the same DOM node back later, leaving a comment node in its place. It is not CSS or the `hidden` attribute, because the locked E2E tests expect `toHaveCount(0)` for non-matching titles. A card that stays is never re-mounted.
- Decision (implement a1): [auto] The show/hide logic lives in a `useShowOnly` hook in BlogTagFilter.tsx. It records the marked nodes once and works from that record, so a node already taken out can be put back.
- Decision (implement a1): [auto] The click-capture handler that calls `pushState` moved into a named hook, `useChooseInPlace`, with the comment saying why a `Link` cannot be used. Its guards are unchanged.
- Decision (implement a1): [auto] The Suspense fallback is the tag row with All chosen, without any cards, so the kept HTML and a visitor without script see the unfiltered view. The Featured and All Posts sections and the cards sit outside the Suspense, so they are rendered only once.
- Decision (implement a1): [auto] `FilterEntry` is now a private type inside BlogIndex.tsx. The client component receives only `FilterPost` objects (slug and tags), and no card is passed to it as a prop.
- Deviation (implement a1): The Step suggests marking non-matching cards hidden. I removed them from the DOM instead, because the locked E2E tests expect `toHaveCount(0)` for the titles of non-matching posts, and a hidden element still counts. I did not change any test.
- Deviation (implement a1): BlogTagView no longer takes `featured` and `rows` and no longer draws the two sections, which differs from the Contract. The sections now sit in BlogIndex, in the same order with the same markup and classes. Each card is wrapped in one extra div that carries `data-post-slug`.

### Step 4

- Decision (implement a1): [auto] The selection store is a module-level variable with a listener set, read through `useSyncExternalStore`. `BlogTagFilter` publishes the key in a `useEffect` and resets it to null on unmount. The effect, not the render, publishes it, so the static HTML and the first client render show every card.
- Decision (implement a1): [auto] `BlogTagFilter` no longer takes `featured` or `rows` props, since the cards are shown or hidden by the wrappers.
- Decision (implement a1): [auto] The 'All Posts' section is one element built once in `BlogIndex`. With no posts it renders directly; with posts it is wrapped in `ShowSectionWhen`, which hides the section when no row matches.
- Decision (implement a1): [auto] An unknown tag publishes a null key, so every card shows, as before.
- Decision (implement a1): [auto] I ran prettier on `BlogIndex.tsx` after editing it.

### Step 5

- Decision (implement a1): [auto] The handler type is MouseEvent<HTMLElement>, so it fits the nav element.
- Decision (implement a1): [auto] BlogTagFilter creates the handler with inPlaceClick() on each render. It is a plain function with no hooks, so no memoisation is needed.
- Decision (implement a1): [auto] The factory comment names the router limitation: the router reuses the kept entry with the address unchanged, so router.push/replace and Link cannot make the address and the list change in place.

### Step 6

- Decision (implement a1): [auto] BlogTagProvider takes only children. The choices and empty props stay on the row component, because the provider has no use for them.
- Decision (implement a1): [auto] The row's effect has no cleanup that resets the key. It reports on every change of the resolved key, and the provider outlives the row.

## Totals

- Events: 64
- Wall time: 5h 40m 14s (first to last event)

| Model | In | Out | Cache read | Cache write |
| --- | --- | --- | --- | --- |
| claude-sonnet-5-5 | 488 | 173339 | 17636838 | 2455671 |

## Completion

### Summary

Visitors to `/blog/` can now filter the published posts by one tag. A row of tag choices sits above the list. Choosing a tag narrows the list in the browser, and the address carries the tag, so the filtered view can be shared as a link. The page stays a static kept copy. Built in 2 steps, each committed at its first attempt: step 1 (57ac553) added the tag rules, the choices row and the shared view; step 2 (7ee87f7) made the address narrow the list in the browser. The spec was reviewed once (the verifier passed it with no findings; the cold reader passed it with 6 findings, which the writer applied) and committed as 203448e. No automatic spec revisions were needed and no completion fix was made.

### Verification

- Feature e2e spec: 15 passed, 0 failed, 0 flaky, 0 skipped (of 15).
- Production build: ok.
- Feature review: PASS.

### Manual checks pending

None.

### Follow-ups

- Audit the spec's `[auto]` decisions (D4 to D11) in the pull request. They cover the choice order (by post count, then alphabetical, with no count shown), the Featured block under a chosen tag, the note shown for an unknown tag, the row's accessible label, and the change to the blog-featured spec's E2E-07 tag lookup.
