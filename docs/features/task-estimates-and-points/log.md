=====================================================================
Task 1 — The estimate on the task: rules, SQL, services and the two browser readers
Completed: 2026-12-08      Commit: 10d26b0

Summary: tasks.ts adds points to Task and TaskValues with isPointsValue, pointsFromText, pointsText, columnPoints and the points-invalid problem; taskSql.ts appends `alter table tasks add column if not exists points integer` with the 0 to 999 check to TASK_SCHEMA_STATEMENTS and adds points to the list, insert and update texts (update keeps the stored estimate when the flag $6 is false); taskStore.ts accepts the required keys alone or plus points, checks points last, sets points explicitly on add and change, and maps stand-in rows through readStoredPoints; taskMoveStore.ts carries points through a move; tasksClient.ts and taskMoveClient.ts read exactly seven keys.
Decisions: StoredTask = Omit<Task,"points"> keeps the isTask guard on the six old fields; a withPoints mapper serves every stand-in read; hasOwnProperty detects the points key.
Deviations: None from spec v0.3.0.
Files changed: src/lib/admin/tasks.ts, src/lib/server/taskSql.ts, src/lib/server/taskStore.ts, src/lib/server/taskMoveStore.ts, src/lib/admin/tasksClient.ts, src/lib/admin/taskMoveClient.ts (modified), e2e/task-estimates-and-points.spec.ts (created), e2e/add-tasks-to-board.spec.ts (two assertions)
E2E tests written: E2E-01, E2E-02, E2E-03      Passed before the change: None
Manual checks pending: None.

Attempts: 2 (the first was BLOCKED: two six-key toEqual assertions in add-tasks-to-board.spec.ts at lines 241 and 614 failed against the seven-key task; the spec said no earlier spec pinned a six-key task)
Auto-revisions: 1 (spec v0.3.0, D-23 [auto]: amend exactly those two assertions to expect points: null)
Mechanical gate: PASS (warnings: none); all eight earlier task specs and the new spec passed
Tier: high (spec Risk: high; large-diff 162)
Review: risk reviewer PASS (review 1)
Findings: edge-case | note | logged | OQ-1: the PostgreSQL path ($6::boolean, $7::integer, reading the column back) is not run by the stand-in suite; the owner checks it in SIT
=====================================================================
