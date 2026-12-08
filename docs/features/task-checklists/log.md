=====================================================================
Task 1 — The rules module, the table, its migration and the checklist runner
Completed: 2026-12-08      Commit: 074346c

Summary: Added src/lib/admin/taskChecklist.ts (checkItemText, messages, the remove question, the "N of M done" count text), src/lib/server/taskChecklistSql.ts (three schema statements: the task_checklist_items table with a cascading foreign key to tasks and a char_length 1..200 check, its index, row level security; seven query constants), supabase/migrations/20261208040000_task_checklist_items.sql (the same three statements) and runChecklist in database.ts (marker checklistUnreachable, code CHECKLIST).
Decisions: Problem messages build the limits from constants; the migration keeps each statement on one line so E2E-06's substring check against the SQL module holds.
Deviations: None.
Files changed: src/lib/admin/taskChecklist.ts (created), src/lib/server/taskChecklistSql.ts (created), supabase/migrations/20261208040000_task_checklist_items.sql (created), src/lib/server/database.ts (modified), e2e/task-checklists.spec.ts (created)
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
Task 2 — The checklist service, the cascade on the stand-in and the route
Completed: 2026-12-08      Commit: 0c235a8

Summary: Added src/lib/server/taskChecklistStore.ts (list, add, change, setDone, remove; checks id, body shape, text, existence, then count; own stand-in write queue; on PostgreSQL add locks the task row, counts and inserts in one transaction) and src/app/api/admin/tasks/checklist/route.ts (GET, POST, PUT?id=, PATCH?id=, DELETE?id=; owner check first; 400 with the problem, 404 not-found, 409 too-many, 503 unavailable; no-store). taskStore.ts's stand-in remove also drops the task's items, writing only when it had some.
Decisions: Shared failure() and written() helpers as in the tags route; a missing or empty id is passed as undefined (400 invalid); the stand-in list skips malformed elements.
Deviations: None.
Files changed: src/lib/server/taskChecklistStore.ts (created), src/app/api/admin/tasks/checklist/route.ts (created), src/lib/server/taskStore.ts (modified), e2e/task-checklists.spec.ts (modified)
E2E tests written: E2E-01, E2E-02, E2E-03, E2E-04, E2E-05      Passed before the change: None
Manual checks pending: None.

Attempts: 1
Auto-revisions: None
Mechanical gate: PASS (warnings: DOC-CLAUDE, cleared: Step 5 adds the Routes row)
Tier: high (spec Risk: high; large-diff 284; taskStore.ts)
Review: risk reviewer PASS (review 1)
Findings: vacuous-test | note | logged | no Step 2 row deletes a task with items, so the stand-in cascade is first proved by E2E-07 (Step 4)
Findings: edge-case | note | logged | the checklist and task services use separate stand-in write queues (D-19), so a simultaneous task delete and item add could leave an orphan item on the stand-in only; PostgreSQL uses the foreign key
Findings: edge-case | note | logged | OQ-1: the PostgreSQL begin and empty-result path is not run by the suite
=====================================================================
