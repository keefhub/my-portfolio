=====================================================================
Task 1 — The pure UTC calendar module and the new-post date
Completed: 2026-12-01      Commit: 77e641d

Summary: src/lib/admin/calendar.ts (no imports; Date.UTC/getUTC* only; isDayText, todayUtc, shiftDay/Month/Year with clamping and 1000–9999 bounds, monthCells Monday-first 42 cells); blogposts.ts gains newBlogPost(now?) and isRealDate delegates to isDayText (DATE_SHAPE removed); emptyBlogPost and blogPostShape unchanged. E2E-01, E2E-02 pass.
Decisions: private helpers pad, isLeapYear, daysInMonth, partsOf, textOf; shiftMonth by month index with day clamping.
Deviations: None.
Files changed: src/lib/admin/calendar.ts (added), src/lib/admin/blogposts.ts (modified), e2e/cms-post-date-calendar.spec.ts (added)
E2E tests written: E2E-01, E2E-02.      Passed before the change: none
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS
Tier: high (spec Risk: high)
Review: PASS (pipeline-risk-reviewer) — isRealDate accepts and refuses exactly what the old rule did
Findings: edge-case | note | carried to Step 2 | monthCells at the extremes yields cells outside 1000–9999 ("10000-01-0x", "0999-12-xx"); the picker must disable those cells or make choosing them a no-op
=====================================================================
