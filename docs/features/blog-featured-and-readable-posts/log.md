=====================================================================
Task 1 — The blog list shows one featured post, then rows
Completed: 2026-12-01      Commit: cd2380b

Summary: The blog list shows the newest featured post as one large card, then every other post as a row with excerpt, meta and a square thumbnail; the Featured chip and the excerpt clamp are gone; "All Posts" and the empty message appear only when they apply.
Decisions: BlogCard builds the meta line once and picks the featured or row markup from the featured prop; BlogIndex takes posts.find(p => p.featured) and the rows by slug, with no re-sort. Test author copied only the helpers Step 1's rows use (Step 2 adds the rest).
Deviations: None.
Files changed: src/app/blog/page.tsx, src/app/components/blog/BlogIndex.tsx, src/app/components/blog/BlogCard.tsx (modified); e2e/blog-featured-and-readable-posts.spec.ts (created)
E2E tests written: E2E-01..E2E-07, E2E-15, E2E-16      Passed before the change: E2E-05, E2E-07, E2E-16
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: none)
Tier: high (large-diff 176 non-test lines, test-passed-before-change)
Review: risk reviewer PASS (review 1)
Findings: None.
=====================================================================
=====================================================================
Task 2 — Posts stay readable: tables scroll in a box on public pages, the preview keeps today's look, Reference.md updated
Completed: 2026-12-01      Commit: 02d20b1

Summary: A rehype plugin wraps every post table in div.table-scroll; on public pages the wrapper scrolls sideways and pre keeps scrolling; in the admin panel the wrapper is display: contents and no new rule reaches .prose, so the preview renders as today. Reference.md updated.
Decisions: Plugin rehypeWrapTables with local structural types, element variable el (no "node:" text), skips a table already inside div.table-scroll, inserted right after rehypeRaw; CSS rules placed after .prose thead, existing rules unchanged.
Deviations: None.
Files changed: src/lib/markdown.ts, src/app/globals.css, Reference.md (modified); e2e/blog-featured-and-readable-posts.spec.ts (modified)
E2E tests written: E2E-08..E2E-14, E2E-17, E2E-18      Passed before the change: E2E-08, E2E-09, E2E-12
Manual checks pending: None.

Attempts: 1
Auto-revisions: E2E-11's no-wrap check compared height with 1.5x font size, but prose-lg's line-height makes one line taller; decided as Decision 17 (compare with 1.5x the computed line-height) — commit "docs(blog-featured-and-readable-posts): revise the spec after a blocked task".
Mechanical gate: PASS (warnings: none)
Tier: high (test-passed-before-change; spec Risk: high)
Review: risk reviewer PASS (review 1)
Findings: edge-case | note | logged | a table that is the first or last child of a public post gets 2em margin where Typography used to zero it; per Decision 9, optional polish later
=====================================================================
=====================================================================
Completion
Completed: 2026-12-01

Built: The blog list shows the newest featured post as one large card and every other post as a row with excerpt, meta and a square thumbnail; "All Posts" and the empty message appear only when they apply; nothing is clamped. Post tables are wrapped in div.table-scroll and scroll in their own box on public pages; code blocks keep scrolling; the admin preview keeps today's rendering (intent §5 ruling). Reference.md updated.
Deviations from the spec: None.
[auto] decisions: 16 in spec.md, including Decision 17 (E2E-11 no-wrap threshold) added by the one auto-revision; Decision 9 is [human: intent §5] (admin preview unchanged).
Feature review: PASS
Findings: edge-case | note | logged | a table first or last in a public post gets 2em margin (spec TS-09); optional polish
Final verification: npm run build ok; npx playwright test e2e/blog-featured-and-readable-posts.spec.ts 21 passed, 0 failed (of 21).
Manual checks pending: None.
Follow-ups: optional first/last-child margin polish for public tables.
=====================================================================
