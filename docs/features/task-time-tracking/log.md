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
=====================================================================
Task 3 — The time client and the TaskTime part
Completed: 2026-12-08      Commit: 2720bca

Summary: Added src/lib/admin/taskTimeClient.ts (list, add, start, stop, remove; strict reply shapes, no-store, 10 s timeout; 409 too-many or timer-running and the 400 minutes and date codes throw TaskTimeRejected, everything else a request failure; remove accepts only 200 {deleted:true}) and src/app/components/admin/TaskTime.tsx (Time tracking group; one Start timer/Stop timer button; elapsed time from elapsedMinutes with the server clock offset, refreshed every 15 s only while a timer runs; Log time by hand form with Minutes spent and Entry date; Time entries newest first list with Delete time entry and a confirmation group; focus target held in a ref and applied by an effect that sets no state). New classes in taskBoard.module.css.
Decisions: The 15 s interval runs only while a timer exists; the alert is shown inside the confirmation while it is open; the minutes field is type text with numeric input mode.
Deviations: None.
Files changed: src/lib/admin/taskTimeClient.ts (created), src/app/components/admin/TaskTime.tsx (created), src/app/components/admin/taskBoard.module.css (modified)
E2E tests written: None (the Step has no rows; Step 4's E2E-08..E2E-18 cover it)      Passed before the change: None
Manual checks pending: None.

Attempts: 1
Auto-revisions: None
Mechanical gate: PASS (warnings: DOC-DESIGN, cleared: Step 5 adds TaskTime to Reference.md)
Tier: high (large-diff 507)
Review: risk reviewer PASS (review 1)
Findings: nit | note | logged | taskTimeClient's date pattern checks shape only ("2026-13-45" would pass); the server writes only valid days
Findings: edge-case | note | logged | an entry that vanishes on a re-read while its confirmation is open leaves a failure alert shown outside the confirmation until the next action
Findings: edge-case | note | logged | Escape while busy is not stopped from bubbling; Step 4's E2E-12 and E2E-17 cover the board's Escape
=====================================================================
=====================================================================
Task 4 — Wire the time into the board, the details and the card
Completed: 2026-12-08      Commit: 0ec45b5

Summary: TaskBoard.tsx reads the time as the sixth load read and adds runTime (the board lock; a refusal returns {ok:false} with the action's own failure text), add, start, stop and remove; start and stop re-read the time once after any failure inside the lock, then rethrow so the alert keeps the failed action's message. TaskDetails.tsx renders <TaskTime key={task.id}> after the notes and before the Move task group. BoardDnd.tsx's SortableCard takes the required prop timeSpent and shows the time-spent line.
Decisions: rereadTime is a then/catch chain so Date.now() sits in a callback (react-hooks/purity); startTimer replaces any existing timer for the same task; add and delete do not re-read.
Deviations: None.
Files changed: src/app/components/admin/TaskBoard.tsx, src/app/components/admin/TaskDetails.tsx, src/app/components/admin/BoardDnd.tsx (modified), e2e/task-time-tracking.spec.ts (modified)
E2E tests written: E2E-08, E2E-09, E2E-10, E2E-11, E2E-12, E2E-13, E2E-14, E2E-15, E2E-16, E2E-17, E2E-18      Passed before the change: None
Manual checks pending: None.

Attempts: 1
Auto-revisions: None
Mechanical gate: PASS (warnings: none)
Tier: low
Review: none (low tier); the implementer also ran task-dated-notes (20 passed) and move-tasks-between-columns (20 passed)
Findings: None.
=====================================================================
=====================================================================
Task 5 — Docs and the private-data checks
Completed: 2026-12-08      Commit: e84cfb6

Summary: CLAUDE.md gains a Routes row for /api/admin/tasks/time/ after the notes row and one Content storage sentence for the task_time_entries and task_timers tables; Reference.md gains a Task time line after Task notes and TaskTime after TaskNotes in the tree. E2E-19 (no public page, feed or sitemap reads the time; runTaskTime's text alone is scanned) and E2E-20 (the docs name the route) added.
Decisions: The storage sentence is appended at the end of the Content storage paragraph.
Deviations: None.
Files changed: CLAUDE.md, Reference.md, e2e/task-time-tracking.spec.ts (modified)
E2E tests written: E2E-19, E2E-20      Passed before the change: E2E-19 (it checks code Steps 1-4 built; Step 5 changes only docs)
Manual checks pending: None.

Attempts: 1
Auto-revisions: None
Mechanical gate: PASS (warnings: none). The first gate run was cut off by the orchestrator's 2-minute limit and left a server on port 3100, so the second run failed with "port already used"; after stopping it the third run passed every listed spec (time 20, dated notes 20, checklists 20, tags 21, move 20, delete 15)
Tier: low
Review: none (low tier)
Findings: None.
=====================================================================
=====================================================================
Completion — task-time-tracking
Completed: 2026-12-08

Summary: A task's time can be logged by hand (1 to 1440 minutes, a Singapore day not in the future) or with one running timer per task; a stop saves one entry dated by the Singapore day of its start; the details list entries newest first with a confirmed delete, and each card shows the total when above zero. Owner-only route /api/admin/tasks/time/; tables task_time_entries and task_timers cascade with the task; nothing is published or sent anywhere.
Verification: npm run build ok; npx playwright test e2e/task-time-tracking.spec.ts --workers=1 → 20 passed of 20 (.run-logs/task-time-tracking/completion.txt). Step 5's gate also ran task-dated-notes 20, task-checklists 20, tag-tasks 21, move-tasks-between-columns 20, delete-a-task 15, all passed.
Deviations: None.
Auto-revisions: None.
Feature review: PASS (review 1)
Findings: non-blocking | src/lib/server/taskTimeStore.ts:128 | a string minutes sent straight to the route answers 400 invalid rather than minutes-not-whole; nothing is stored and the panel never sends it
Findings: non-blocking | src/lib/admin/taskTime.ts:34 | checkEntryDay trims the date (logged in Task 2)
Findings: non-blocking | src/lib/admin/taskTimeClient.ts:23 | the client's date pattern checks shape only (logged in Task 3)
Findings: non-blocking | src/app/components/admin/TaskTime.tsx:178 | Escape while busy is not stopped from bubbling (logged in Task 3)
Findings: non-blocking | OQ-1 | the PostgreSQL transaction path is not run by the stand-in suite; the owner checks it in SIT
Manual checks pending: None.
=====================================================================
