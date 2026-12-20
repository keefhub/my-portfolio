# Thermos review: blog-tags-and-filter

## Round 1

Reports: `.run-logs/blog-tags-and-filter/reports/thermos-bugs-goal-a1.json` (PASS), `.run-logs/blog-tags-and-filter/reports/thermos-quality-goal-a1.json` (FAIL, 4 blocking).

Input note: files with 3 or fewer changed lines outside `src/` (fixture tag additions in older e2e specs, the CLAUDE.md order table) were given as diff only, not full contents.

| Id | Class | Finding | Reason | Outcome |
| --- | --- | --- | --- | --- |
| Q1 | blocking | `postStore.ts` `checkedContent` infers "tag-required" from the error keys being exactly `["tags"]` and re-reads the slug; the rule has no single home | Logic of one rule spread across modules; brittle | fixed in ecce426 |
| Q2 | blocking | `historyStore.ts` restore re-implements the publish-tag rule inline with shape guards and a cast | Logic duplicated across files the branch adds | fixed in 23e7584 |
| Q3 | blocking | Tag-required reaches the UI by three routes (field error, store reason, ad-hoc `PostEditResult` narrowed with `"kind" in result`) | Duplicated contract; second job for the card | fixed in f31dd1f |
| Q4 | blocking | `BlogTagFilter.tsx` renders the same `<div onClickCapture><BlogTagView/></div>` in two branches; the pushState capture is not isolated or explained | Markup duplicated | fixed in 5cfe73c |
| B1 | note | `?tag=` with an empty value shows 'No posts have the tag ""' | Cosmetic; all posts still shown | note |
| B2 | note | An already published untagged post cannot be saved as published until tagged | Intended by intent §2.4 | note |
| Q5 | note | Blank-tag predicate duplicated in `BlogArticle` and `PostTagLinks`; `key={index}` | Minor | note |
| Q6 | note | `BlogCard` meta offset `pl-20 sm:pl-28` coupled to thumbnail width | Minor | note |
| Q7 | note | Cards passed to both the Suspense fallback and the client filter, doubling HTML | Size, not correctness | fixed with Q4 in 5cfe73c (the double render caused a post-load swap of the blog list that made blog-featured-and-readable-posts E2E-15/16 flaky) |

Fixing round 1 also needed (orchestrator rulings, by plan correction or revision through the conveyor):
- Slice 1's Step 1 left untagged published-post fixtures in 13 older e2e specs, which then failed only on this branch (found by running the older specs on this branch and on origin/develop). Step 4 of require-tag-to-publish-post repaired the test data (a tag added, no assertion changed) and added one `[regression]` test (E2E-13).
- Four other older tests failed only under concurrent load and pass alone (flaky, not caused by this branch).

Result (round 1): all blocking findings fixed; round 2 follows.

## Round 2

Reports: `.run-logs/blog-tags-and-filter/reports/thermos-bugs-goal-a2.json` (PASS), `.run-logs/blog-tags-and-filter/reports/thermos-quality-goal-a2.json` (FAIL, 2 blocking). Same input rule as round 1.

| Id | Class | Finding | Reason | Outcome |
| --- | --- | --- | --- | --- |
| Q8 | blocking | `BlogTagFilter.tsx` `useShowOnly` hides cards by `replaceWith`-ing React-rendered nodes with comment markers and a cached registry, coupled to the server markup only by data attributes (the bugs reviewer raised the same risk as a note) | DOM surgery under React's reconciler can throw or leave stale nodes; a failure state | fixed in 54bd62d |
| Q9 | blocking | `useChooseInPlace` is not a hook; a capture handler on `nav a` calls `history.pushState` instead of the router | Hand-rolls the router; couples to markup in another file | fixed in 61634b5 |
| B3 | note | Comma inside a stored tag splits into two on the next save | Not new behaviour | note |
| Q10 | note | `BlogCard` meta padding still hard-codes the thumbnail width | Minor | note |
| Q11 | note | `BlogIndex` `FilterEntry` and per-card wrapper div exist only for the filter | Goes away with Q8 | note |
| Q12 | note | `postStore.update` narrows `StoreCheck` by an order-sensitive sequence | Minor | note |

Result (round 2): all blocking findings fixed; round 3 follows.
