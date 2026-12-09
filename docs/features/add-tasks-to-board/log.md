=====================================================================
Task 1 — The task rules, the table, the task service and the owner-only route
Completed: 2026-12-08      Commit: ea413e6

Summary: Added the task rules (tasks.ts), the tasks table (migration and first use through runTasks, foreign key to task_columns on delete restrict), the task service (list, add, change; stand-in skips invalid entries) and the owner-only route /api/admin/tasks/ (GET, POST, PUT).
Decisions: Task types inferred from the Step text; PostgreSQL rows copied field by field; stand-in list() skips invalid entries with an isTask guard.
Deviations: None.
Files changed: src/lib/admin/tasks.ts (created), src/lib/server/taskSql.ts (modified), supabase/migrations/20261208010000_tasks.sql (created), src/lib/server/taskStore.ts (created), src/app/api/admin/tasks/route.ts (created), e2e/add-tasks-to-board.spec.ts (created)
E2E tests written: E2E-08, E2E-14, E2E-18, E2E-21      Passed before the change: None.
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: DOC-CLAUDE new route — cleared: Step 4 adds the CLAUDE.md § Routes row)
Tier: high (large-diff)
Review: risk reviewer PASS (review 1)
Findings: None.
=====================================================================
=====================================================================
Task 2 — A column that holds tasks cannot be removed
Completed: 2026-12-08      Commit: 0f66212

Summary: The column delete now answers 409 has-tasks when the column holds tasks: on PostgreSQL the foreign key (23503) refuses it inside the work function; in the stand-in the tasks list is checked inside the write queue.
Decisions: A private isForeignKeyViolation (code 23503) sits next to isUniqueViolation; the stand-in check reads the tasks list with readStandInList and isObject.
Deviations: None.
Files changed: src/lib/server/taskColumnStore.ts (modified), src/app/api/admin/tasks/columns/route.ts (modified), src/lib/admin/taskColumns.ts (modified), e2e/add-tasks-to-board.spec.ts (modified)
E2E tests written: E2E-12      Passed before the change: None.
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: none)
Tier: high
Review: risk reviewer PASS (review 1)
Findings: None.
=====================================================================
=====================================================================
Task 3 — The browser store, the task form and details, and the board with tasks
Completed: 2026-12-08      Commit: 14b8380

Summary: Added the browser task store, TaskForm and TaskDetails, and extended TaskBoard to load columns and tasks together, show cards per column, open a task's details, add and edit tasks, and show the has-tasks refusal on column removal.
Decisions: The task message and field errors live in TaskBoard (formMessage reused plus a taskErrors state); CSS adds only classes on existing tokens; a client-side check failure shows every field's message at once.
Deviations: None.
Files changed: src/lib/admin/tasksClient.ts (created), src/lib/admin/taskColumnsClient.ts (modified), src/app/components/admin/TaskForm.tsx (created), src/app/components/admin/TaskDetails.tsx (created), src/app/components/admin/TaskBoard.tsx (modified), src/app/components/admin/taskBoard.module.css (modified), e2e/add-tasks-to-board.spec.ts (modified)
E2E tests written: E2E-01..E2E-07, E2E-09, E2E-10, E2E-11, E2E-13, E2E-16, E2E-17      Passed before the change: None.
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: DOC-DESIGN TaskForm and TaskDetails not in Reference.md — cleared: Step 4 adds the Reference.md entries)
Tier: high (large-diff)
Review: risk reviewer PASS (review 1)
Findings: nit | note | logged | the card button is not disabled during a save (harmless; re-opens the task's view on success)
=====================================================================
=====================================================================
Task 4 — Prove the public site is clean and name the feature in the docs
Completed: 2026-12-08      Commit: 0ee5566

Summary: Added the CLAUDE.md Routes row and Content storage sentence for tasks and the Reference.md TaskForm/TaskDetails entries and data-flow note; tests prove the public site loads no task code.
Decisions: Routes row after the tasks/columns row; Content storage sentence appended; Reference.md data-flow line after the columns line; TaskForm and TaskDetails as TaskBoard children.
Deviations: None.
Files changed: CLAUDE.md (modified), Reference.md (modified), e2e/add-tasks-to-board.spec.ts (modified)
E2E tests written: E2E-15, E2E-19, E2E-20      Passed before the change: E2E-15, E2E-19 (read-only checks of code from Steps 1-3)
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: none)
Tier: high (test-passed-before-change)
Review: risk reviewer PASS (review 1)
Findings: doc | note | logged | Reference.md:76 the new Tasks line has no blank line before it (renders as one paragraph; cosmetic)
=====================================================================
=====================================================================
Completion
Completed: 2026-12-08

Built: the tasks table (migration and first use, foreign key to columns on delete restrict), the owner-only route /api/admin/tasks/ (list, add, change), server and browser rules for title, markdown description, priority and due date, task cards per column, a details view, add and edit forms that keep the owner's input on refusal or failure, and the refusal to remove a column that still holds tasks (409 has-tasks, enforced by the database). CLAUDE.md and Reference.md name the feature.
Deviations from the spec: None.
[auto] decisions in the spec: 21 (no auto-revisions during the run).
Feature review: PASS
Findings: nit | note | logged | card button not disabled during a save (harmless)
Findings: doc | note | logged | Reference.md:76 missing blank line before the Tasks note (cosmetic)
Final verification: npm run build ok; npx playwright test e2e/add-tasks-to-board.spec.ts → 21 passed, 0 failed. (Run together with e2e/task-board-columns.spec.ts in one command, 9 tests failed because both specs share one stand-in database file and Playwright ran them in parallel; each spec passes on its own.)
Manual checks pending: None.
Follow-ups: OQ-1 — the real PostgreSQL driver path (the due date cast with null, 23503 read from the error) is not exercised by the suite; check adding, editing and a refused column removal once in SIT.
=====================================================================
