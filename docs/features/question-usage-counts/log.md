=====================================================================
Task 1 — The counts table, the recorder, the read route and the count in the ask flow
Completed: 2026-12-06      Commit: b60522b

Summary: a usage_counts table (new migration 20261206020000_usage_counts.sql plus its own first-use schema step in database.ts, after run<T>) keeps one number per UTC day and kind. recordUse (usageStore.ts) waits at most one second, never throws and swallows a late rejection; askStore.ts counts one question after an answered or not-covered outcome only (the old flow moved unchanged into answerQuestion). A new owner-only GET route /api/admin/study-notes/usage/ checks the owner first and returns the day and month figures for questions and study requests, computed in UTC in TypeScript. The test stand-in keeps counts in a sibling file (<db file>.usage.json) so the database file is untouched.
Decisions: usage first-use step, runUsage and the two functions sit right after runSearch in database.ts; the stand-in rewrite keeps every other element and extra keys unchanged; the UTC day is passed to SQL as text.
Deviations: None.
Files changed: supabase/migrations/20261206020000_usage_counts.sql (added), src/lib/server/usageSql.ts (added), src/lib/server/usageStore.ts (added), src/lib/server/database.ts (modified), src/lib/server/askStore.ts (modified), src/app/api/admin/study-notes/usage/route.ts (added), e2e/question-usage-counts.spec.ts (added)
E2E tests written: E2E-03, E2E-05, E2E-08, E2E-09, E2E-10, E2E-15, E2E-16, E2E-17, E2E-18, E2E-19, E2E-20, E2E-21      Passed before the change: None.
Manual checks pending: None in this task.
Warning cleared: DOC-CLAUDE (new route with no CLAUDE.md change) is answered by Step 3, which adds the route row and the paragraph (TS-10, E2E-23).

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: 1, DOC-CLAUDE, answered above)
Tier: high
Review: PASS (review 1)
Findings: edge-case | note | logged | the stand-in branch of readUsageSums adds valid rows without a safe-integer check (database.ts:366-372); stand-in only, no row probes it
Findings: nit | note | logged | the header comment of askStore.ts still says "Nothing is stored." although a per-day count is now kept (askStore.ts:11)
=====================================================================
