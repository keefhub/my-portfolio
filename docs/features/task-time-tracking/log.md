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
