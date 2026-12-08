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
=====================================================================
Task 2 — The browser store, the move handler and the controls of the opened task
Completed: 2026-12-08      Commit: 552e4cd

Summary: Added src/lib/admin/taskMoveClient.ts (POST {id, columnId, index}; accepts only 200 {tasks} with exact task shapes), the board's moveTask (moves first, asks, restores and shows one --foreground alert on failure, under the lock; no request for a no-op), the "Move task" group in TaskDetails.tsx (Move up, Move down, Move to with the "Move to column" list; disabled rules; focus back to Move to), "No tasks here" for an empty column, and the .moveGroup disabled-button override on tokens so contrast stays at 4.5 or more.
Decisions: pendingFocusRef "move-to" only for a controls move, cleared when no task is open; every setNotice clears the move alert; the column list sits inside the Move task group.
Deviations: None in the code. The implementer ran git stash / stash pop, which unstaged the locked spec; the orchestrator verified it byte-identical to the staged version (sha256 match against the stash's index commit) and re-staged it before the gate. The gate's LOCKED check passed.
Files changed: src/lib/admin/taskMoveClient.ts (created), src/app/components/admin/TaskBoard.tsx (modified), src/app/components/admin/TaskDetails.tsx (modified), src/app/components/admin/taskBoard.module.css (modified), e2e/move-tasks-between-columns.spec.ts (modified)
E2E tests written: E2E-04, E2E-07, E2E-08, E2E-09, E2E-13, E2E-14      Passed before the change: None.
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: none)
Tier: high (spec Risk: high, large-diff, implementer-deviation)
Review: risk reviewer PASS (review 1)
Findings: None.
=====================================================================
