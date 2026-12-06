=====================================================================
Task 1 — The summary messages, the generation function, the summary flow and the owner-only route
Completed: 2026-12-06      Commit: 1b45ac7

Summary: an owner-only POST route /api/admin/study-notes/summary/ takes {course?, topic?}, checks the owner first, and writes a summary only from the owner's notes (never posts), listing the notes it used: a topic request searches the notes and sends only the matching pieces, a course-only request uses the course's newest searchable notes; no notes or no match answers "Your notes do not cover this." with no service call. The reply is read strictly (a summary and its cited passage numbers, sources mapped to notes and listed once in order of first citation; an empty or malformed citation list is a plain failure). One study request is counted through recordUse("study") only when the answer service's reply was read; refused, blank, search-decided not-covered and failed requests add nothing, and the question figures never move.
Decisions: summaryStore.ts is a private copy of studyStore's flow (passage budget, fence reading, deadline handling), as D-09 says; counting sits in createSummaryService.summarise after write returns a counted flag, so recordUse appears once; the route has the same structure as the study route.
Deviations: None.
Files changed: src/lib/admin/summary.ts (added), src/lib/server/answer.ts (modified), src/lib/server/summaryStore.ts (added), src/app/api/admin/study-notes/summary/route.ts (added), e2e/summaries-from-notes.spec.ts (added)
E2E tests written: E2E-01 to E2E-13      Passed before the change: None.
Manual checks pending: None in this task.
Warning cleared: DOC-CLAUDE (new route with no CLAUDE.md change) is deferred to Step 3, which adds the Routes row and paragraph (E2E-23).

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: 1, DOC-CLAUDE, answered above)
Tier: high
Review: PASS (review 1)
Findings: none
=====================================================================
