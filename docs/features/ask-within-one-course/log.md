=====================================================================
Task 1 — The optional course in the ask flow, the read and the route
Completed: 2026-12-05      Commit: 24f3b7d

Summary: The ask route accepts an optional course (absent, null, or one non-blank string of at most 100 characters; anything else is refused before any outside call). A course question reads the notes list first and matches the course the way the notes list does; a course with no notes answers "course-empty" before any search or answer call; a failed list read is unavailable, never "no notes". The search statement gained one condition that limits the parts to the course's notes before ranking and the limit, and the stand-in read filters the same way, so a one-course question never sends another course's text.
Decisions: NOTE_MATCHES_SQL and its comment were moved above NOTE_SEARCH_STATES_SQL so the added condition is the first occurrence E2E-12 reads; no statement text changed apart from the one added line and the comment. The stand-in filter uses a Set of the course's note ids and an empty list matches nothing. checkCourse runs after checkQuestion and before the try; the notes read is inside the try.
Deviations: The statement order change above is the only structural difference from the Step's file layout.
Files changed: src/lib/admin/ask.ts (modified), src/lib/server/noteSearchSql.ts (modified), src/lib/server/database.ts (modified), src/lib/server/askStore.ts (modified), src/app/api/admin/study-notes/ask/route.ts (modified), e2e/ask-within-one-course.spec.ts (created)
E2E tests written: E2E-01 to E2E-12      Passed before the change: E2E-03, E2E-06 (regression guards for behaviour that must stay unchanged).
Manual checks pending: None for this Task (E2E-28 is the Step 3 manual row).

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: none)
Tier: high (spec Risk: high)
Review: risk reviewer PASS (review 1)
Findings: none
=====================================================================

