=====================================================================
Task 1 — The rules module, the table, its migration and the notes runner
Completed: 2026-12-08      Commit: e16708c

Summary: Added src/lib/admin/singaporeDay.ts (the one shared Singapore-day helper, fixed +8 h, no imports), src/lib/admin/taskNotes.ts (checkNoteText, messages, notePreview, the delete question; re-exports singaporeDay), src/lib/server/taskNoteSql.ts (three schema statements: task_notes with a cascading foreign key to tasks, a body length 1..5000 check, a note_day date and an edited flag; its index; row level security; six query texts), supabase/migrations/20261208050000_task_notes.sql (the same three statements) and runTaskNotes in database.ts (marker taskNotesUnreachable, code TASK_NOTES).
Decisions: taskNotes.ts re-exports the helper with one export-from line; notePreview collapses white-space runs and counts characters with Array.from.
Deviations: None.
Files changed: src/lib/admin/singaporeDay.ts (created), src/lib/admin/taskNotes.ts (created), src/lib/server/taskNoteSql.ts (created), supabase/migrations/20261208050000_task_notes.sql (created), src/lib/server/database.ts (modified), e2e/task-dated-notes.spec.ts (created)
E2E tests written: E2E-06      Passed before the change: None
Manual checks pending: None.

Attempts: 1
Auto-revisions: None
Mechanical gate: PASS (no warnings)
Tier: high (spec Risk: high; database.ts)
Review: risk reviewer PASS (review 1)
Findings: None
=====================================================================
=====================================================================
Task 2 — The notes service, the cascade on the stand-in and the route
Completed: 2026-12-08      Commit: ce6cdee

Summary: Added src/lib/server/taskNoteStore.ts (list newest first, add, change, remove; checks id, body shape, text, existence, then count; own stand-in write queue; on PostgreSQL add locks the task row, counts and inserts in one transaction, with the Singapore day computed once and passed as a date; edited set only when the trimmed text changes) and src/app/api/admin/tasks/notes/route.ts (GET, POST, PUT?id=, DELETE?id=; owner check first; 400 with the problem, 404 not-found, 409 too-many, 503 unavailable; no-store). taskStore.ts's stand-in remove also drops the task's notes, writing only when it had some.
Decisions: The route is the checklist route without PATCH; the service imports singaporeDay through taskNotes.ts; a private standInClock reads taskNotesNow as standInUsageNow reads usageNow, once per add inside the write queue.
Deviations: None.
Files changed: src/lib/server/taskNoteStore.ts (created), src/app/api/admin/tasks/notes/route.ts (created), src/lib/server/taskStore.ts (modified), e2e/task-dated-notes.spec.ts (modified)
E2E tests written: E2E-01, E2E-02, E2E-03, E2E-04, E2E-05, E2E-07      Passed before the change: None
Manual checks pending: None.

Attempts: 1
Auto-revisions: None
Mechanical gate: PASS (warnings: DOC-CLAUDE, cleared: Step 5 adds the Routes row)
Tier: high (spec Risk: high; large-diff 268; taskStore.ts)
Review: risk reviewer PASS (review 1)
Findings: nit | note | follow-up | a lone UTF-16 surrogate passes checkNoteText; PostgreSQL would likely refuse the insert, so the owner would see a 503 rather than text-bad-character (the Step pins the check to NUL)
Findings: edge-case | note | logged | OQ-1: the PostgreSQL begin, date and edited paths are not run by the stand-in suite
=====================================================================
=====================================================================
Task 3 — The browser store and the notes part
Completed: 2026-12-08      Commit: 20ba286

Summary: Added src/lib/admin/taskNotesClient.ts (list, add, change, remove against /api/admin/tasks/notes/; no-store; 10 s timeout; strict reply shapes and date pattern; 400 text problems and 409 too-many throw TaskNotesRejected; a 404 delete counts as done) and src/app/components/admin/TaskNotes.tsx (group "Dated notes", list "Notes newest first", the forms "Add dated note" and "Change note", group "Confirm note deletion"; textareas; dates through formatDay); classes appended to taskBoard.module.css. Wired in Step 4.
Decisions: The focus target stays in a ref until its element is found, applied by one effect that sets no state, only when not busy; add sets its target before the request, a saved edit and a confirmed delete after it; a failed edit or delete moves no focus; Escape is onKeyDown on the confirmation group with stopPropagation; textareas use inputStyle with a minimum height and vertical resize.
Deviations: None.
Files changed: src/lib/admin/taskNotesClient.ts (created), src/app/components/admin/TaskNotes.tsx (created), src/app/components/admin/taskBoard.module.css (modified)
E2E tests written: None (Step 4 tests the part)      Passed before the change: n/a
Manual checks pending: None.

Attempts: 1
Auto-revisions: None
Mechanical gate: PASS (warnings: DOC-DESIGN, cleared: Step 5 adds TaskNotes to Reference.md)
Tier: high (large-diff 506; taskNotesClient.ts)
Review: risk reviewer PASS (review 1)
Findings: nit | note | logged | the focus effect keeps its target until the element exists rather than clearing it at once (deliberate, avoids the Step 3 risk of the checklist slice)
Findings: nit | note | follow-up | Step 4: a locked or ignored board call must not return a failure, or a double click would show a stale alert (E2E-14)
Findings: nit | note | follow-up | Step 4: Escape's stopPropagation stops React bubbling only; check no native listener closes the opened task on Escape (E2E-12, E2E-17)
=====================================================================
=====================================================================
Task 4 — The board wiring: the notes in the opened task and the tests of the screens
Completed: 2026-12-08      Commit: 437d441

Summary: TaskBoard.tsx loads the notes as a fifth read (a failure shows "The board could not be loaded."), adds addNote (prepends), changeNote (in place) and removeNote through a private runNote helper that mirrors runItem (the board lock, busy, mountedRef-guarded finally; a call made while the lock is held answers the save failure, as the Step says), and drops a deleted task's notes in confirmDelete. TaskDetails.tsx renders <TaskNotes key={task.id}> after the checklist and before the Move task group.
Decisions: A separate runNote helper beside runItem; the only document keydown listener in TaskBoard.tsx exists only while the task delete confirmation is open, so the notes' own Escape does not close the opened task.
Deviations: None in the commit. On my instruction the implementer first made a locked call answer success; I had it reverted to the Step's failure answer, because a success clears the typed text although nothing was saved. The busy guard in the part already stops a double click (E2E-14 passes).
Files changed: src/app/components/admin/TaskBoard.tsx (modified), src/app/components/admin/TaskDetails.tsx (modified), e2e/task-dated-notes.spec.ts (modified)
E2E tests written: E2E-08 to E2E-18      Passed before the change: None (the test author proved all 11 green with a temporary wiring and red without it)
Manual checks pending: None.

Attempts: 1
Auto-revisions: None
Mechanical gate: PASS (no warnings)
Tier: low
Review: none (low tier)
Findings: test-adaptation | note | logged | E2E-13 (2): while the edit form is open the edited row shows the form, not its text, so the test reads the other note's text and the row count, then both texts after Cancel (consistent with the Step's structure)
Findings: None else. Earlier task specs all green: task-board-columns 22, add-tasks-to-board 21, delete-a-task 15, tag-tasks 21, move-tasks-between-columns 20, task-checklists 20.
=====================================================================
=====================================================================
Task 5 — Prove the public site is clean and name the notes in the docs
Completed: 2026-12-08      Commit: 11f67f7

Summary: CLAUDE.md gains the Routes row for /api/admin/tasks/notes/ (after the checklist row) and a Content storage sentence on the task_notes table; Reference.md gains a "Task notes:" line (TaskBoard -> taskNotesClient -> the notes route -> taskNoteStore -> task_notes, rules in taskNotes.ts re-exporting singaporeDay.ts) and the TaskNotes entry in the component tree after TaskChecklist.
Decisions: None.
Deviations: None.
Files changed: CLAUDE.md (modified), Reference.md (modified), e2e/task-dated-notes.spec.ts (modified)
E2E tests written: E2E-19, E2E-20      Passed before the change: E2E-19 (a public-isolation proof of Steps 1-4; it fails on a stray importer, a public match, task or note text in a public page or script, or an import added to singaporeDay.ts)
Manual checks pending: None.

Attempts: 1
Auto-revisions: None
Mechanical gate: PASS (no warnings)
Tier: low
Review: none (low tier)
Findings: None
=====================================================================
=====================================================================
Completion — task-dated-notes
Completed: 2026-12-08

Summary: The opened task shows its dated notes, newest first: the owner adds a note (1 to 5000 characters, line breaks kept, at most 200 a task), dated with the Singapore day; edits it (it keeps its date and place and is marked Edited when the text changed); and deletes it after a confirmation ("Delete the note "<preview>" permanently? This cannot be undone."). Notes are stored in the private task_notes table (migration and first use, own first-use step, cascading with their task) behind the owner-only route /api/admin/tasks/notes/ (GET, POST, PUT?id=, DELETE?id=). src/lib/admin/singaporeDay.ts is the one shared Singapore-day helper later slices reuse. Nothing is published or sent anywhere.
Verification: npm run build ok; npx playwright test e2e/task-dated-notes.spec.ts 20 passed, 0 failed (.run-logs/task-dated-notes/completion.txt). Task 4's run and Task 5's run also passed the earlier task specs alone: task-board-columns 22, add-tasks-to-board 21, delete-a-task 15, tag-tasks 21, move-tasks-between-columns 20, task-checklists 20.
Deviations: None.
Auto-revisions: 0
Feature review: PASS (review 1)
Findings: conformance | note | logged | a delete answered 404 (note already gone) is treated as success and the note leaves the list quietly; BR-08d names the failed-save message for a note that no longer exists (friendlier for a delete, harmless)
Findings: edge-case | note | logged | a lone UTF-16 surrogate passes the text check; PostgreSQL would likely refuse it as a 503 rather than text-bad-character
Findings: edge-case | note | logged | OQ-1: the PostgreSQL add (row lock, count, date insert) and the cascade are not run by the stand-in suite; the owner checks dated notes in SIT after the merge
Manual checks pending: None.
=====================================================================
