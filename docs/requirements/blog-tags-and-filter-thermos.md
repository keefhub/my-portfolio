# Thermos review: blog-tags-and-filter

## Round 1

Reports: `.run-logs/blog-tags-and-filter/reports/thermos-bugs-goal-a1.json` (PASS), `.run-logs/blog-tags-and-filter/reports/thermos-quality-goal-a1.json` (FAIL, 4 blocking).

Input note: files with 3 or fewer changed lines outside `src/` (fixture tag additions in older e2e specs, the CLAUDE.md order table) were given as diff only, not full contents.

| Id | Class | Finding | Reason | Outcome |
| --- | --- | --- | --- | --- |
| Q1 | blocking | `postStore.ts` `checkedContent` infers "tag-required" from the error keys being exactly `["tags"]` and re-reads the slug; the rule has no single home | Logic of one rule spread across modules; brittle | open |
| Q2 | blocking | `historyStore.ts` restore re-implements the publish-tag rule inline with shape guards and a cast | Logic duplicated across files the branch adds | open |
| Q3 | blocking | Tag-required reaches the UI by three routes (field error, store reason, ad-hoc `PostEditResult` narrowed with `"kind" in result`) | Duplicated contract; second job for the card | open |
| Q4 | blocking | `BlogTagFilter.tsx` renders the same `<div onClickCapture><BlogTagView/></div>` in two branches; the pushState capture is not isolated or explained | Markup duplicated | open |
| B1 | note | `?tag=` with an empty value shows 'No posts have the tag ""' | Cosmetic; all posts still shown | note |
| B2 | note | An already published untagged post cannot be saved as published until tagged | Intended by intent §2.4 | note |
| Q5 | note | Blank-tag predicate duplicated in `BlogArticle` and `PostTagLinks`; `key={index}` | Minor | note |
| Q6 | note | `BlogCard` meta offset `pl-20 sm:pl-28` coupled to thumbnail width | Minor | note |
| Q7 | note | Cards passed to both the Suspense fallback and the client filter, doubling HTML | Size, not correctness | note |
