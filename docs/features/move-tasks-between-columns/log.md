=====================================================================
Task 1 — The rule, the stored place, the move service and the route
Completed: 2026-12-08      Commit: f6e61b5

Summary: Added src/lib/admin/taskMove.ts (types, applyMove, announcement texts, MOVE_INSTRUCTIONS, messages), the position column (appended to TASK_SCHEMA_STATEMENTS and in supabase/migrations/20261208030000_task_positions.sql), TASKS_LIST_SQL ordered by coalesce(position, seq), seq, the move SQL, src/lib/server/taskMoveStore.ts (own write queue on the stand-in; one begin transaction with for update and a three-array unnest on PostgreSQL) and the owner-only route src/app/api/admin/tasks/move/route.ts (POST only; 200, 400, 401, 403, 404, 503; no-store).
Decisions: applyMove returns a shallow copy when nothing changed; the route copies refusal(), reply() and readBody() from the tasks route.
Deviations: None.
Files changed: src/lib/admin/taskMove.ts (created), src/lib/server/taskSql.ts (modified), supabase/migrations/20261208030000_task_positions.sql (created), src/lib/server/taskMoveStore.ts (created), src/app/api/admin/tasks/move/route.ts (created), e2e/move-tasks-between-columns.spec.ts (created)
E2E tests written: E2E-10, E2E-11, E2E-15      Passed before the change: None.
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: DOC-CLAUDE, cleared: Step 5 of the spec adds the CLAUDE.md route row)
Tier: high (spec Risk: high, large-diff)
Review: risk reviewer PASS (review 1)
Findings: edge-case | note | logged | the stand-in move writes back only valid stored tasks, so a hand-corrupted stand-in element is dropped (taskStore.ts does the same; tests do not depend on it)
Open: OQ-1, the real PostgreSQL move (begin, for update, text[] unnest) and the migration parse are not run by the stand-in suite; the owner checks moving in SIT after the merge.
=====================================================================
