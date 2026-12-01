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
