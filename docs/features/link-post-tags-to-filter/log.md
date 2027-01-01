# Factory log: link-post-tags-to-filter

Rendered by `npm run factory -- close` (or `log`) from events.jsonl, the DONE worker reports and completion.md. Do not edit.

## Events

| Time | Type | Step | Station | Attempt | Outcome | Model | Tokens in/out/cache read/cache write | Duration |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2026-12-19T18:55:34.534Z | dispatch | - | story-write | 1 | done | claude-sonnet-5-5 | 12/4084/296843/62588 | 26.7s |
| 2026-12-19T18:56:34.918Z | dispatch | - | story-write | 2 | done | claude-sonnet-5-5 | 10/1727/220861/51901 | 12.2s |
| 2026-12-19T20:43:51.490Z | dispatch | - | spec-write | 1 | done | claude-sonnet-5-5 | 26/14685/1307013/112161 | 88.6s |
| 2026-12-19T20:44:30.703Z | dispatch | - | spec-verify | 1 | pass | claude-sonnet-5-5 | 14/3660/369530/64878 | 24.5s |
| 2026-12-19T20:44:49.435Z | dispatch | - | spec-cold-read | 1 | pass | claude-sonnet-5-5 | 8/2340/161758/56303 | 17.8s |
| 2026-12-19T20:45:26.294Z | dispatch | - | spec-revise | 1 | done | claude-sonnet-5-5 | 14/3320/516674/74947 | 21.3s |
| 2026-12-19T20:46:34.250Z | dispatch | 1 | tests | 1 | done | claude-sonnet-5-5 | 20/10705/732690/81819 | 58.7s |
| 2026-12-19T20:48:14.882Z | red | 1 | - | - | pass | - | - | - |
| 2026-12-19T20:50:24.610Z | dispatch | 1 | implement | 1 | done | claude-sonnet-5-5 | 26/4986/1064182/75872 | 128.9s |
| 2026-12-19T20:51:49.325Z | gate | 1 | - | - | pass | - | - | - |
| 2026-12-19T20:51:49.461Z | commit | 1 | - | 1 | committed | - | - | - |
| 2026-12-19T20:52:28.984Z | completion | 1 | - | - | e2e-pass | - | - | - |
| 2026-12-19T20:52:39.390Z | dispatch | - | feature-review | 1 | pass | claude-sonnet-5-5 | 6/1249/116235/66029 | 9.6s |
| 2026-12-19T20:52:39.393Z | completion | 1 | - | - | review-pass | - | - | - |

## Steps

| Step | Attempts | Outcome |
| --- | --- | --- |
| 1 | 1 | committed |

## Decisions and deviations

### Step 1

- Decision (implement a1): [auto] BlogCard builds its meta block with a small local function that takes the wrapper class, so the featured and list variants share the markup and differ only in padding.
- Decision (implement a1): [auto] BlogArticle draws its tag wrapper only when some tag is non-blank, tested with blogTagKey. PostTagLinks itself returns a fragment of links, or null.
- Decision (implement a1): [auto] The two tag looks are copied from the old card and pill classes and each gains hover:text-[var(--accent-secondary-ink)] and transition-colors.
- Deviation (implement a1): I changed how E2E-08 runs in e2e/link-post-tags-to-filter.spec.ts, not what it checks. Before taking the 'before' snapshot it now polls /rss.xml and /sitemap.xml until they contain the last seeded slug. Without that, the kept feed was still being renewed after Publish, so the before and after snapshots differed whatever the tag links did. No title or assertion changed.

## Totals

- Events: 14
- Wall time: 1h 57m 5s (first to last event)

| Model | In | Out | Cache read | Cache write |
| --- | --- | --- | --- | --- |
| claude-sonnet-5-5 | 136 | 46756 | 4785786 | 646498 |

## Completion

### Summary

Slice 3 (the last) of the goal blog-tags-and-filter. Each tag shown on a blog card on `/blog/` and on a post page is now a link to the tag filter that slice 2 built (`/blog/?tag=...`). The links are drawn by one new server component, `PostTagLinks`, which has two looks, one for cards and one for post pages, and builds each address with `tagFilterHref`. On a card, the date, reading time and tags moved out of the post link into a sibling element, so a link never sits inside another link. A post with no tags, or only blank ones, shows no tag area. The links are in the kept HTML, so they work without script, and the feed, the sitemap and the filter itself are unchanged.

- Steps: 1 of 1, committed in one attempt (`feat(link-post-tags-to-filter): step 1 Tags on cards and post pages are links to the filter`), after the spec commit `docs(link-post-tags-to-filter): add the spec and impact analysis`.
- Auto-revisions: 0. The two spec reviewers both passed the spec with minor notes only, and the spec writer applied those notes once (spec Version 2) before the build.

### Verification

- Build: ok (completion digest).
- The feature's own e2e spec: 9 passed, 0 failed, 0 flaky, 0 skipped (of 9).
- Feature review: PASS on the first review. No completion fix was needed.

### Manual checks pending

None.

### Follow-ups

None.
