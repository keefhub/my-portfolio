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
=====================================================================
Task 3 — The browser store and the checklist part
Completed: 2026-12-08      Commit: fccbb24

Summary: Added src/lib/admin/taskChecklistClient.ts (list, add, change, setDone, remove against /api/admin/tasks/checklist/; no-store; 10 s timeout; strict reply shapes; 400 text problems and 409 too-many throw TaskChecklistRejected; a 404 remove counts as done) and src/app/components/admin/TaskChecklist.tsx (group "Checklist", the count, list "Checklist items", the forms "Add checklist item" and "Change item", group "Confirm item remove"); classes appended to taskBoard.module.css. Wired in Step 4.
Decisions: Focus targets are a descriptor in a ref, resolved by an effect that sets no state, once busy is false; per-item nodes are held in state Maps because react-hooks/refs rejects reading refs during render; a failed remove keeps the confirmation open, focuses its Cancel and shows the alert inside it; one alert at a time, inside the open confirmation or at group level; Escape closes the confirmation only when not busy.
Deviations: None.
Files changed: src/lib/admin/taskChecklistClient.ts (created), src/app/components/admin/TaskChecklist.tsx (created), src/app/components/admin/taskBoard.module.css (modified)
E2E tests written: None (Step 4 tests the part)      Passed before the change: n/a
Manual checks pending: None.

Attempts: 1
Auto-revisions: None
Mechanical gate: PASS (warnings: DOC-DESIGN, cleared: Step 5 adds TaskChecklist to Reference.md)
Tier: high (large-diff 516; taskChecklistClient.ts)
Review: risk reviewer PASS (review 1)
Findings: edge-case | note | follow-up | the focus effect clears its target on the first idle render even if the element is not yet mounted; if E2E-17 flakes in Step 4, clear the target only once an element was found
Findings: edge-case | note | logged | a failed tick while a remove confirmation is open shows its alert inside the confirmation (still one alert)
Findings: nit | note | logged | a client-side refusal of an add or edit moves no focus (consistent with D-15)
=====================================================================
=====================================================================
Task 4 — The board wiring: the opened task's checklist, the card line and the tests of the screens
Completed: 2026-12-08      Commit: 7cb4f83

Summary: TaskBoard.tsx loads the checklist items as a fourth read (a failure shows "The board could not be loaded."), adds four item handlers through one private runItem helper (the board lock, busy while the request runs, mountedRef-guarded finally; rejection messages mapped, else the save or remove failure text) and drops a deleted task's items in confirmDelete. TaskDetails.tsx renders TaskChecklist between the Description region and the Move task group. BoardDnd.tsx's SortableCard shows the "N of M done" line after the due date and before the tag chips, only when the task has items.
Decisions: One runItem helper for the four handlers (it also clears the board notice and the move failure when a handler starts); ItemOutcome is a local type in both files.
Deviations: None. TaskChecklist.tsx unchanged; E2E-17 passed without the focus-effect fix the Step 3 review suggested.
Files changed: src/app/components/admin/TaskBoard.tsx (modified), src/app/components/admin/TaskDetails.tsx (modified), src/app/components/admin/BoardDnd.tsx (modified), e2e/task-checklists.spec.ts (modified)
E2E tests written: E2E-07 to E2E-18      Passed before the change: None (the test author proved all 12 green with a temporary wiring and red without it)
Manual checks pending: None.

Attempts: 1
Auto-revisions: None
Mechanical gate: PASS (no warnings)
Tier: low
Review: none (low tier)
Findings: None. Earlier task specs all green: task-board-columns 22, add-tasks-to-board 21, delete-a-task 15, tag-tasks 21, move-tasks-between-columns 20.
=====================================================================
=====================================================================
Task 5 — Prove the public site is clean and name the checklist in the docs
Completed: 2026-12-08      Commit: 2d5f888

Summary: CLAUDE.md gains the Routes row for /api/admin/tasks/checklist/ (after the tags row) and a Content storage sentence on the task_checklist_items table; Reference.md gains a "Task checklists:" line and the TaskChecklist entry in the component tree after TaskDetails.
Decisions: None.
Deviations: None (the Step's spec-file change was the test author's, already staged).
Files changed: CLAUDE.md (modified), Reference.md (modified), e2e/task-checklists.spec.ts (modified)
E2E tests written: E2E-19, E2E-20      Passed before the change: E2E-19 (a public-isolation proof of Steps 1-4; it fails on a stray importer, a public match, or task text in a public page or script)
Manual checks pending: None.

Attempts: 1
Auto-revisions: None
Mechanical gate: PASS (no warnings)
Tier: low
Review: none (low tier)
Findings: None
=====================================================================
=====================================================================
Completion — task-checklists
Completed: 2026-12-08

Summary: The opened task shows a checklist: the owner adds items (1 to 200 characters, at most 100 a task), ticks and unticks them, changes their text and removes them after a confirmation ("Remove the item "<text>" permanently? This cannot be undone."); the checklist shows "N of M done" and so does the task's card. Items are stored in the private task_checklist_items table (migration and first use, own first-use step, cascading with their task) behind the owner-only route /api/admin/tasks/checklist/ (GET, POST, PUT?id=, PATCH?id=, DELETE?id=). Nothing is published or sent anywhere.
Verification: npm run build ok; npx playwright test e2e/task-checklists.spec.ts 20 passed, 0 failed (.run-logs/task-checklists/completion.txt). Task 4's gate also ran the five earlier task specs alone: 22, 21, 15, 21, 20 passed.
Deviations: None.
Auto-revisions: 0
Feature review: PASS (review 1)
Findings: edge-case | note | logged | remove treats a 404 (item already gone) as success
Findings: edge-case | note | logged | while a remove confirmation is open, other items can still be ticked; a failed tick then shows its alert inside the confirmation
Findings: edge-case | note | logged | OQ-1: the PostgreSQL add (row lock, count, insert) and the migration are not run by the stand-in suite; the owner checks checklists in SIT after the merge
Manual checks pending: None.
=====================================================================
