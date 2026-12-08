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
