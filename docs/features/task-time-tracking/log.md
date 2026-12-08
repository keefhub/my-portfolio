=====================================================================
Task 1 — The rules module, the two tables, their migration and the time runner
Completed: 2026-12-08      Commit: 43b323a

Summary: Added src/lib/admin/taskTime.ts (elapsedMinutes from the stored start and a server-clock offset with Math.max(nowMs, clock.clientMs), floored, never below 0; checkMinutes and minutesFromText; the duration and total formats; messages; the delete question; placeEntry; dayOfMs through the shared singaporeDay), src/lib/server/taskTimeSql.ts (five schema statements: task_time_entries and task_timers, both cascading on tasks, task_timers keyed by task_id, a minutes >= 0 check, an entry_day date, row level security on both; nine query texts), supabase/migrations/20261208060000_task_time.sql (the same five statements) and runTaskTime in database.ts (marker taskTimeUnreachable, code TASK_TIME).
Decisions: timeProblemMessage is a switch over the nine problem codes; formatDay and isDayText come from calendar.ts.
Deviations: None.
Files changed: src/lib/admin/taskTime.ts (created), src/lib/server/taskTimeSql.ts (created), supabase/migrations/20261208060000_task_time.sql (created), src/lib/server/database.ts (modified), e2e/task-time-tracking.spec.ts (created)
E2E tests written: E2E-06      Passed before the change: None
Manual checks pending: None.

Attempts: 1
Auto-revisions: None
Mechanical gate: PASS (no warnings)
Tier: high (spec Risk: high; large-diff 184; database.ts)
Review: risk reviewer PASS (review 1)
Findings: None
=====================================================================
=====================================================================
Task 2 — The time service, the cascade on the stand-in and the route
Completed: 2026-12-08      Commit: 15cb3e4

Summary: Added src/lib/server/taskTimeStore.ts (list with the server now; add by hand; start; stop; remove; checks ids, body shape, minutes, date, existence, then count; own stand-in write queue; on PostgreSQL every write runs in one transaction under the task-row lock, start uses on conflict do nothing, stop locks, counts, inserts the entry dated by the Singapore day of the start and deletes the timer; minutes are max(0, floor)) and src/app/api/admin/tasks/time/route.ts (GET, POST, PUT?taskId= start, DELETE?taskId= stop, DELETE?id= delete; both or neither DELETE parameter is 400 invalid; owner check first; 409 too-many or timer-running, 404 not-found, 400 otherwise, 503 unavailable; no-store). taskStore.ts's stand-in remove also drops the task's entries and timer, writing each list only when it had rows of the task.
Decisions: The stand-in list, add, start and stop read the clock through taskTimeNow (falling back to the real clock); the future-date check uses the server clock inside the queued write.
Deviations: None.
Files changed: src/lib/server/taskTimeStore.ts (created), src/app/api/admin/tasks/time/route.ts (created), src/lib/server/taskStore.ts (modified), e2e/task-time-tracking.spec.ts (modified)
E2E tests written: E2E-01, E2E-02, E2E-03, E2E-04, E2E-05, E2E-07      Passed before the change: None
Manual checks pending: None.

Attempts: 1
Auto-revisions: None
Mechanical gate: PASS (warnings: DOC-CLAUDE, cleared: Step 5 adds the Routes row)
Tier: high (spec Risk: high; large-diff 371; taskStore.ts)
Review: risk reviewer PASS (review 1)
Findings: nit | note | logged | checkEntryDay trims the date, so " 2026-12-08 " is accepted and stored trimmed; no row covers it
Findings: process | note | logged | the implementer once started a whole-suite run by mistake (an empty argument) and killed it, and killed a stale next start on port 3100; nothing in the repo was affected
Findings: edge-case | note | logged | OQ-1: the PostgreSQL transactions and the timestamptz and date parameters are not run by the stand-in suite
=====================================================================
