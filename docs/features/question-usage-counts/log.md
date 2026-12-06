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
=====================================================================
Task 2 — The browser reads the figures and the Knowledge base section shows them
Completed: 2026-12-06      Commit: 77db51a

Summary: the Knowledge base section shows a Usage region with the questions asked today and this month (UTC) and the study requests today and this month. It shows "Loading usage…" first, the figures when they are read, or the alert "Usage could not be loaded." when they cannot be; a figure is never shown as 0 when it could not be read. The Ask area tells the section after an answered or not-covered question, so the figures refresh without a reload; an unavailable or invalid reply does not refresh them. usage.ts holds the types, labels, messages and the strict reader; usageClient.ts reads the route with a 12 s limit; UsageLine.tsx renders it.
Decisions: the 12000 ms limit is written inline as AbortSignal.timeout(12000) because E2E-22 matches that text; UsageLine sets state only in the promise callbacks with an active flag (no synchronous setState in the effect); usageClient.ts also exports a UsageStore type.
Deviations: None.
Files changed: src/lib/admin/usage.ts (added), src/lib/admin/usageClient.ts (added), src/app/components/admin/UsageLine.tsx (added), src/app/components/admin/KnowledgeBase.tsx (modified), src/app/components/admin/AskPanel.tsx (modified), e2e/question-usage-counts.spec.ts (modified)
E2E tests written: E2E-01, E2E-02, E2E-04, E2E-06, E2E-07, E2E-11, E2E-12, E2E-13, E2E-14, E2E-22      Passed before the change: None.
Manual checks pending: None in this task.
Warning cleared: DOC-DESIGN (UsageLine not named in Reference.md) is answered by Step 3, which describes it (E2E-23).

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: 1, DOC-DESIGN, answered above)
Tier: high
Review: PASS (review 1)
Findings: nit | note | logged | the if (active) guard against a stale read in UsageLine.tsx is not exercised by any row
=====================================================================
=====================================================================
Task 3 — Describe the usage line in the standing docs
Completed: 2026-12-06      Commit: 34029ec

Summary: CLAUDE.md has a Routes row for /api/admin/study-notes/usage/ and one added Content storage sentence (a per-day count of answered questions is kept, never any wording of a question or an answer); Reference.md describes the usage figures, the read route and how the Knowledge base section and the Ask area refresh the line. OVERVIEW.md and .claude/repo-profile.md were left untouched on purpose (OQ-4: items 12 and 14 stay true).
Decisions: the clauses were placed at the packet's insertion points.
Deviations: None.
Files changed: CLAUDE.md (modified), Reference.md (modified), e2e/question-usage-counts.spec.ts (modified)
E2E tests written: E2E-23      Passed before the change: None.
Manual checks pending: E2E-24 (SIT, real keys: ask two questions, see the questions-today figure rise by two and the month figure with it; never run).

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: none)
Tier: low
Review: none (tier low)
Findings: none
=====================================================================

=====================================================================
Completion — question-usage-counts
Completed: 2026-12-06

Built: the owner now sees how much they have asked. A usage_counts table (new migration plus first-use step) keeps a count per UTC day; each answered or not-covered question adds one, counted after the answer is known, waiting at most one second and never failing or delaying the answer further. A new owner-only GET route reads the day and month figures; the Knowledge base section shows "Questions asked today (UTC)", "Questions asked this month (UTC)" and the study-request figures, refreshed after each question, with a loading state and an alert when the figures cannot be read (never a made-up 0). No wording of a question or an answer is stored. Study requests are stored and read here but counted only by the later study slice. The standing docs describe it.
Deviations from the spec: None.
[auto] decisions: see spec.md; no auto-revision was needed (one review round, spec 0.1.1).
Feature review: PASS (review 1)
Findings: nit | note | logged | the header comment of askStore.ts still says "Nothing is stored." (askStore.ts:11)
Findings: edge-case | note | logged | the stand-in branch of readUsageSums has no safe-integer check on the running sum (database.ts:366-372); test run only
Findings: edge-case | note | logged | on a cold start the shared schema step can use up the one-second cap so the first question may go uncounted (accepted under-counting, D-06 and OQ-3)
Final verification: npm run build ok; e2e/question-usage-counts.spec.ts 23 passed, 0 failed, 0 flaky, 0 skipped (of 23); the older Verify commands passed in each task.
Manual checks still pending: E2E-24 (SIT, real keys: ask two questions and see the figures rise by two; also proves the real SQL and the migration on the owner's Supabase). Never run.
Follow-ups not in scope: fix the askStore.ts header comment; the host function-limit risk (OQ-7).
=====================================================================
