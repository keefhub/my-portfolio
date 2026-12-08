=====================================================================
Task 1 — A task carries its finish date: rules, SQL, services and the two browser readers
Completed: 2026-12-08      Commit: 98803b7

Summary: tasks.ts adds finishedOn to Task and readStoredTask (eight keys; a missing or non-day finishedOn and a missing points read as null; malformed rows are skipped); taskSql.ts appends `alter table tasks add column if not exists finished_on date` and adds finishedOn before points in the list, insert and update texts (neither writes finished_on); taskStore.ts and taskMoveStore.ts read through readStoredTask (the isTask guards and withPoints are gone), add sets finishedOn null and change keeps it; the body check still refuses a finishedOn key with 400; tasksClient.ts and taskMoveClient.ts accept exactly eight keys, finishedOn null or an isDayText day.
Decisions: readStoredTask is hand-checked in tasks.ts so the client-safe module's imports stay unchanged; the stand-in remove goes through the shared standInTasks helper and writes normalised rows back.
Deviations: None.
Files changed: src/lib/admin/tasks.ts, src/lib/server/taskSql.ts, src/lib/server/taskStore.ts, src/lib/server/taskMoveStore.ts, src/lib/admin/tasksClient.ts, src/lib/admin/taskMoveClient.ts (modified), e2e/mark-a-done-column.spec.ts (created), e2e/add-tasks-to-board.spec.ts, e2e/task-estimates-and-points.spec.ts (amended per D-17)
E2E tests written: E2E-01      Passed before the change: None
Manual checks pending: None.

Attempts: 1
Auto-revisions: None
Mechanical gate: PASS (warnings: none); all nine earlier task specs passed
Tier: high (spec Risk: high)
Review: risk reviewer PASS (review 1)
Findings: None.
=====================================================================
=====================================================================
Task 2 — The done column: storage, service, route and browser store
Completed: 2026-12-08      Commit: 6f64e0c

Summary: taskSql.ts adds done_column_id and done_decided to task_board and the decide, read, lock, set, unfinish and finish texts; taskFinish.ts gives finishDay through the shared singaporeDay (stand-in clock key taskFinishNow); taskDoneColumnStore.ts (get runs the one-time default, set locks the board row and sets, unfinishes and finishes in one transaction; the stand-in runs in its own write queue and writes the tasks list only when a task changed); src/app/api/admin/tasks/done-column/route.ts (GET, PUT; owner check first; 400 invalid, 404 column-not-found, 503 unavailable; no-store); taskDoneColumnClient.ts (strict reader, eight-key tasks, 10 s timeout).
Decisions: get and set both run through runTasks("write") because get may write the default; the stand-in default keeps a valid existing mark, else marks the column whose stored key is "done"; on PostgreSQL get runs the decide statement then the read on the plain client.
Deviations: None.
Files changed: src/lib/server/taskSql.ts (modified), src/lib/server/taskFinish.ts, src/lib/server/taskDoneColumnStore.ts, src/app/api/admin/tasks/done-column/route.ts, src/lib/admin/taskDoneColumnClient.ts (created), e2e/mark-a-done-column.spec.ts (modified)
E2E tests written: E2E-02, E2E-03, E2E-04      Passed before the change: None
Manual checks pending: None.

Attempts: 1
Auto-revisions: None
Mechanical gate: PASS (warnings: DOC-CLAUDE, cleared: Step 5 adds the Routes row); all nine earlier task specs passed
Tier: high (spec Risk: high; large-diff 320)
Review: risk reviewer PASS (review 1)
Findings: note | note | logged | the stand-in set writes task_done_column and task_done_decided on every successful call, even when unchanged (the "only when changed" rule covers the tasks list only)
Findings: note | note | logged | the stand-in rewrite drops malformed rows and normalises a bad finishedOn, as taskMoveStore does
Findings: edge-case | note | logged | OQ-1: the PostgreSQL transaction and lock are not run by the stand-in suite; the owner checks it in SIT
=====================================================================
=====================================================================
Task 3 — A task that enters the done column is finished, one that leaves it is not
Completed: 2026-12-08      Commit: 1e110fb

Summary: taskSql.ts adds TASKS_ADD_FINISH_SQL and TASKS_MOVE_FINISH_SQL; taskStore.ts finishes an added task when its column is the done column (stand-in inside the write queue after the column check; PostgreSQL begin, TASKS_DONE_LOCK_SQL, insert, finish; a foreign-key failure still maps to column-not-found); taskMoveStore.ts applies finishedAfter (enter gives the day, staying keeps a date, leaving clears it), writes only when the place or the date changed, and answers in board order.
Decisions: a private finishedAfter helper; the move answer maps applyMove's result and replaces only the moved task's finishedOn; the clock is read after every check.
Deviations: a PostgreSQL add into an unknown column reads the day (finishDay, no side effect) before the foreign-key failure, because the unknown column is only detectable at insert time; nothing is written. The stand-in checks the column first and reads no clock. The risk reviewer judged it acceptable: the packet itself says PostgreSQL reads the day once before the write.
Files changed: src/lib/server/taskSql.ts, src/lib/server/taskStore.ts, src/lib/server/taskMoveStore.ts (modified), e2e/mark-a-done-column.spec.ts (modified)
E2E tests written: E2E-05      Passed before the change: None
Manual checks pending: None.

Attempts: 1
Auto-revisions: None
Mechanical gate: PASS (warnings: none); all nine earlier task specs passed
Tier: high (spec Risk: high)
Review: risk reviewer PASS (review 1)
Findings: note | note | logged | the deviation above; kept in the PR
Findings: edge-case | note | logged | OQ-1: E2E-05 runs on the stand-in only, so the PostgreSQL lock order and the two finish texts are untested; the owner checks them in SIT
Findings: note | note | logged | the PostgreSQL move reads the mark with a plain select; the task rows are already locked for update, so a concurrent mark waits
=====================================================================
=====================================================================
Task 4 — The control, the label, the finished lines and the alert
Completed: 2026-12-08      Commit: 5bcf70a

Summary: TaskBoard.tsx loads the done column with the columns, adds markDone (board lock; finally sets pendingFocusRef, then setBusy(false), then releases the lock), the mark and clear buttons after the points group and the "Done column" label, and the doneFailed alert in --foreground; taskColumns.ts adds the doneSaved and doneFailed messages (type and value); tasks.ts adds the finished-line texts; BoardDnd.tsx shows the card's finished line; TaskDetails.tsx shows the finished line and gives TaskTime the key `time-<id>`; taskBoard.module.css adds .doneLabel (tokens only).
Decisions: markDone takes the clicked column id so focus has a target when clearing; the done read rides inside the existing Promise.all; the new focus branch sits before the final column-id branch.
Deviations: TaskTime's key in TaskDetails.tsx became `time-${task.id}`: TaskNotes and TaskTime were siblings with the same key, and the new conditional Finished line made React duplicate the Dated notes group (7 task-dated-notes tests failed). Accepted in spec v0.3.0 as D-25.
Files changed: src/lib/admin/tasks.ts, src/lib/admin/taskColumns.ts, src/app/components/admin/TaskBoard.tsx, src/app/components/admin/BoardDnd.tsx, src/app/components/admin/TaskDetails.tsx, src/app/components/admin/taskBoard.module.css (modified), e2e/mark-a-done-column.spec.ts, e2e/task-checklists.spec.ts, e2e/task-dated-notes.spec.ts (modified)
E2E tests written: E2E-06, E2E-07, E2E-08, E2E-09, E2E-10, E2E-11, E2E-12, E2E-13, E2E-14      Passed before the change: None
Manual checks pending: None.

Attempts: 2 (the first was BLOCKED: task-checklists.spec.ts:1205 and task-dated-notes.spec.ts:1247, both E2E-18, compared a task GET from before the board loaded with one from after; the board's first done-column read runs the one-time default and gives tasks already in Done today's day)
Auto-revisions: 1 (spec v0.3.0, D-24 [auto]: amend exactly those two assertions to compare without finishedOn; D-08 unchanged; D-25 [auto]: accept the TaskTime key change)
Mechanical gate: PASS (warnings: none); all nine earlier task specs passed
Tier: low
Review: none (low tier)
Findings: None.
=====================================================================
=====================================================================
Task 5 — The migration, the isolation proofs and the docs
Completed: 2026-12-08      Commit: a46a241

Summary: Added supabase/migrations/20261208080000_task_done_column.sql (three add column if not exists statements, identical to taskSql.ts after whitespace collapse; no seed). CLAUDE.md gains a Routes row for /api/admin/tasks/done-column/ after the move row (the tasks row is untouched) and a Content storage sentence; Reference.md gains a "Done column: " line after "Task points: ".
Decisions: the storage sentence also names the stand-in value task_done_column and the migration file.
Deviations: None.
Files changed: supabase/migrations/20261208080000_task_done_column.sql (created), CLAUDE.md, Reference.md, e2e/mark-a-done-column.spec.ts (modified)
E2E tests written: E2E-15, E2E-16, E2E-17      Passed before the change: E2E-16 (isolation proofs that Steps 1 to 4 already satisfy)
Manual checks pending: None.

Attempts: 1
Auto-revisions: None
Mechanical gate: PASS (warnings: none); all nine earlier task specs and this spec (17) passed
Tier: high (spec Risk: high)
Review: risk reviewer PASS (review 1)
Findings: wording | note | logged | CLAUDE.md says a task has a finish date exactly when it is in the done column; before an older board's first done-column read nothing is marked yet, which the same sentence's done_decided clause covers
Findings: test-strength | note | logged | E2E-15's extra textual checks of taskSql.ts are brittle but harmless
=====================================================================
