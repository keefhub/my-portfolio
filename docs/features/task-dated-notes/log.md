=====================================================================
Task 1 — The rules module, the table, its migration and the notes runner
Completed: 2026-12-08      Commit: e16708c

Summary: Added src/lib/admin/singaporeDay.ts (the one shared Singapore-day helper, fixed +8 h, no imports), src/lib/admin/taskNotes.ts (checkNoteText, messages, notePreview, the delete question; re-exports singaporeDay), src/lib/server/taskNoteSql.ts (three schema statements: task_notes with a cascading foreign key to tasks, a body length 1..5000 check, a note_day date and an edited flag; its index; row level security; six query texts), supabase/migrations/20261208050000_task_notes.sql (the same three statements) and runTaskNotes in database.ts (marker taskNotesUnreachable, code TASK_NOTES).
Decisions: taskNotes.ts re-exports the helper with one export-from line; notePreview collapses white-space runs and counts characters with Array.from.
Deviations: None.
Files changed: src/lib/admin/singaporeDay.ts (created), src/lib/admin/taskNotes.ts (created), src/lib/server/taskNoteSql.ts (created), supabase/migrations/20261208050000_task_notes.sql (created), src/lib/server/database.ts (modified), e2e/task-dated-notes.spec.ts (created)
E2E tests written: E2E-06      Passed before the change: None
Manual checks pending: None.

Attempts: 1
Auto-revisions: None
Mechanical gate: PASS (no warnings)
Tier: high (spec Risk: high; database.ts)
Review: risk reviewer PASS (review 1)
Findings: None
=====================================================================
=====================================================================
Task 2 — The notes service, the cascade on the stand-in and the route
Completed: 2026-12-08      Commit: ce6cdee

Summary: Added src/lib/server/taskNoteStore.ts (list newest first, add, change, remove; checks id, body shape, text, existence, then count; own stand-in write queue; on PostgreSQL add locks the task row, counts and inserts in one transaction, with the Singapore day computed once and passed as a date; edited set only when the trimmed text changes) and src/app/api/admin/tasks/notes/route.ts (GET, POST, PUT?id=, DELETE?id=; owner check first; 400 with the problem, 404 not-found, 409 too-many, 503 unavailable; no-store). taskStore.ts's stand-in remove also drops the task's notes, writing only when it had some.
Decisions: The route is the checklist route without PATCH; the service imports singaporeDay through taskNotes.ts; a private standInClock reads taskNotesNow as standInUsageNow reads usageNow, once per add inside the write queue.
Deviations: None.
Files changed: src/lib/server/taskNoteStore.ts (created), src/app/api/admin/tasks/notes/route.ts (created), src/lib/server/taskStore.ts (modified), e2e/task-dated-notes.spec.ts (modified)
E2E tests written: E2E-01, E2E-02, E2E-03, E2E-04, E2E-05, E2E-07      Passed before the change: None
Manual checks pending: None.

Attempts: 1
Auto-revisions: None
Mechanical gate: PASS (warnings: DOC-CLAUDE, cleared: Step 5 adds the Routes row)
Tier: high (spec Risk: high; large-diff 268; taskStore.ts)
Review: risk reviewer PASS (review 1)
Findings: nit | note | follow-up | a lone UTF-16 surrogate passes checkNoteText; PostgreSQL would likely refuse the insert, so the owner would see a 503 rather than text-bad-character (the Step pins the check to NUL)
Findings: edge-case | note | logged | OQ-1: the PostgreSQL begin, date and edited paths are not run by the stand-in suite
=====================================================================
