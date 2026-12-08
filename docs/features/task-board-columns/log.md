=====================================================================
Task 1 — The rules, the tables, the column service and the owner-only route
Completed: 2026-12-08      Commit: 6df4a9c

Summary: Added the task_columns and task_board tables (migration and first use through an own runner, runTasks), the column service with the three starting columns set up once, the name rules, and the owner-only route /api/admin/tasks/columns/.
Decisions: An empty ?id= is treated as absent (the service answers invalid). A private written() helper maps add and rename results to the wire. Stand-in set-up and writes share one standInWriteQueue. The PostgreSQL add and rename catch 23505 inside the work function.
Deviations: None.
Files changed: src/lib/admin/taskColumns.ts (created), src/lib/server/taskSql.ts (created), supabase/migrations/20261208000000_task_columns.sql (created), src/lib/server/database.ts (modified), src/lib/server/taskColumnStore.ts (created), src/app/api/admin/tasks/columns/route.ts (created), e2e/task-board-columns.spec.ts (created)
E2E tests written: E2E-13, E2E-14, E2E-17, E2E-20      Passed before the change: None.
Manual checks pending: None.

Attempts: 2 (attempt 1 edited the locked test file; discarded)
Auto-revisions: None.
Mechanical gate: PASS (warnings: DOC-CLAUDE for the new route — cleared: Step 3 of this spec adds the CLAUDE.md § Routes row)
Tier: high (large-diff, attempt-2)
Review: risk reviewer PASS (review 1)
Findings: doc | note | logged | CLAUDE.md § Routes row for the new route belongs to Step 3
=====================================================================
