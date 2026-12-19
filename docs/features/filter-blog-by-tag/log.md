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

## Steps

| Step | Attempts | Outcome |
| --- | --- | --- |
| 1 | 1 | committed |
| 2 | 2 | committed |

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

## Totals

- Events: 21
- Wall time: 1h 46m 16s (first to last event)

| Model | In | Out | Cache read | Cache write |
| --- | --- | --- | --- | --- |
| claude-sonnet-5-5 | 202 | 82655 | 7464435 | 937384 |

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
