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
=====================================================================
Task 2 — The "Points" field, the card and details lines and the column total
Completed: 2026-12-08      Commit: 8a7b3df

Summary: tasks.ts gives the form a points text and builds toTaskValues explicitly (no spread of the form); TaskForm.tsx adds the Points text input (inputMode numeric) after Priority with its own p role="alert" in styles.fieldAlert; TaskBoard.tsx refuses a bad estimate before the lock with no request and adds the column total group "Points in <name>" after the h3; TaskDetails.tsx shows "Points: N" or "Points: not set"; BoardDnd.tsx adds the card line through pointsText; taskBoard.module.css adds .columnPoints and .fieldAlert (tokens only).
Decisions: saveTask merges the check problems with points-invalid into one error set; the group div carries no class, its p carries columnPoints.
Deviations: None.
Files changed: src/lib/admin/tasks.ts, src/app/components/admin/TaskForm.tsx, src/app/components/admin/TaskBoard.tsx, src/app/components/admin/TaskDetails.tsx, src/app/components/admin/BoardDnd.tsx, src/app/components/admin/taskBoard.module.css (modified), e2e/task-estimates-and-points.spec.ts (modified)
E2E tests written: E2E-04, E2E-05, E2E-06, E2E-07, E2E-08, E2E-09, E2E-10, E2E-11      Passed before the change: None
Manual checks pending: None.

Attempts: 1
Auto-revisions: None
Mechanical gate: PASS (warnings: none); all eight earlier task specs passed
Tier: low
Review: none (low tier)
Findings: None.
=====================================================================
=====================================================================
Task 3 — The migration, the isolation proofs and the docs
Completed: 2026-12-08      Commit: 6fb9669

Summary: Added supabase/migrations/20261208070000_task_points.sql (one statement, character-identical to the points statement of TASK_SCHEMA_STATEMENTS; header after the task_positions pattern). CLAUDE.md's tasks Routes row is edited in place (still one line, DELETE?id= kept) and a Content storage sentence names the points column of the tasks table; Reference.md gains a Task points line after Task time and ", with the Points field" on the TaskForm line.
Decisions: The storage sentence is appended at the end of the Content storage paragraph.
Deviations: None.
Files changed: supabase/migrations/20261208070000_task_points.sql (created), CLAUDE.md, Reference.md, e2e/task-estimates-and-points.spec.ts (modified)
E2E tests written: E2E-12, E2E-13, E2E-14      Passed before the change: E2E-13 (isolation proofs that already held)
Manual checks pending: None.

Attempts: 1
Auto-revisions: None
Mechanical gate: PASS (warnings: none); all eight earlier task specs and this spec (14) passed
Tier: high (spec Risk: high)
Review: risk reviewer PASS (review 1)
Findings: test-strength | note | logged | E2E-13 checks only the runTasks, runTaskNotes and runTaskTime text of database.ts for "points", weaker than its row ("database.ts must not contain points"); the whole file has no "points" today (grep, 0 hits); the narrow read follows the run's rule of never scanning database.ts whole
Findings: wording | note | logged | the CLAUDE.md tasks row now reads "an optional due date and an optional points estimate (...) and sits in a column": accurate, a little clumsy
=====================================================================
=====================================================================
Completion — task-estimates-and-points
Completed: 2026-12-08

Summary: A task carries an optional points estimate (a whole number 0 to 999, or none), entered in the Points field after Priority; cards show "1 point" or "N points" when estimated, the details "Points: N" or "Points: not set", and each column shows its total, worked out in the browser. The tasks table gains a nullable points column (migration 20261208070000_task_points.sql and the first-use step); older tasks read as no estimate. Nothing is published, versioned or sent anywhere.
Verification: npm run build ok; npx playwright test e2e/task-estimates-and-points.spec.ts --workers=1 → 14 passed of 14 (.run-logs/task-estimates-and-points/completion.txt). Every step's gate also re-ran the eight earlier task specs, all passed (columns 22, add 21, delete 15, tags 21, move 20, checklists 20, dated notes 20, time 20).
Deviations: None from spec v0.3.0.
Auto-revisions: 1 (v0.3.0, D-23 [auto]: two six-key task assertions in add-tasks-to-board.spec.ts amended to expect points: null)
Feature review: PASS (review 1)
Findings: non-blocking | supabase/migrations/20261208070000_task_points.sql:5 | OQ-1: the PostgreSQL path ($6::boolean, $7::integer, reading points back) is not run by the stand-in suite; the owner checks it in SIT
Findings: non-blocking | e2e/task-estimates-and-points.spec.ts:961 | E2E-13 reads only three runner functions of database.ts for "points", weaker than its row
Findings: non-blocking | CLAUDE.md tasks Routes row | wording accurate but clumsy
Manual checks pending: None.
=====================================================================
