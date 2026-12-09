=====================================================================
Task 1 — The delete statement, the service operation, the route handler and the replaced earlier assertions
Completed: 2026-12-08      Commit: c7ec506

Summary: Added TASKS_DELETE_SQL (delete one task by primary key), the service's remove (stand-in inside the write queue), and the owner-only DELETE ?id= on /api/admin/tasks/ (200 deleted, 404 not-found, 400 invalid, 503); two add-tasks-to-board assertions updated (PATCH probe for 405; DELETE in the export list).
Decisions: None beyond the Step.
Deviations: None.
Files changed: src/lib/server/taskSql.ts (modified), src/lib/server/taskStore.ts (modified), src/app/api/admin/tasks/route.ts (modified), e2e/delete-a-task.spec.ts (created), e2e/add-tasks-to-board.spec.ts (modified)
E2E tests written: E2E-09, E2E-10      Passed before the change: None.
Manual checks pending: None.

Attempts: 1
Auto-revisions: The first implementer was blocked: E2E-10 required no-store on the framework's own 405 for PATCH, which the route cannot set without a PATCH export the spec forbids. The spec writer decided D-17 (E2E-10 excludes the PATCH 405 from its no-store check) in the spec revision commit "docs(delete-a-task): revise the spec after a blocked task".
Mechanical gate: PASS (warnings: none)
Tier: high
Review: risk reviewer PASS (review 1)
Findings: nit | note | logged | UI helpers are added by the later Step that writes the UI tests
=====================================================================
=====================================================================
Task 2 — The Delete button, the confirmation and the delete flow
Completed: 2026-12-08      Commit: 21f6f99

Summary: Added the Delete button to the task details, the confirmation group (Confirm delete / Cancel, Escape and outside press cancel when not busy), the browser store's remove (accepts only 200 {deleted:true} or 404 {error:"not-found"}), focus return through a pending-focus ref, and the "Task deleted" notice; a failed delete keeps the task and shows the failure alert.
Decisions: Focus is applied by an effect once busy is false (no state set in an effect); Cancel is disabled while busy; deleteFailed is its own flag, cleared on start, cancel and a new delete.
Deviations: The failure alert inside the confirmation is a <p role="alert"> with errorStyle and color var(--foreground), weight 600, instead of <Notice kind="alert">: Notice's --accent-secondary-ink measured 1.97 contrast on the admin light background and E2E-12 requires 4.5. The risk reviewer judged it acceptable (a token, no raw colour). Follow-up: other Notice alerts in the admin light theme may share the low contrast (not caused by this diff).
Files changed: src/lib/admin/tasks.ts (modified), src/lib/admin/tasksClient.ts (modified), src/app/components/admin/TaskDetails.tsx (modified), src/app/components/admin/TaskBoard.tsx (modified), e2e/delete-a-task.spec.ts (modified)
E2E tests written: E2E-01, E2E-02, E2E-03, E2E-04, E2E-05, E2E-06, E2E-07, E2E-08, E2E-11, E2E-12, E2E-15      Passed before the change: None.
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: none)
Tier: high (large-diff, implementer-deviation)
Review: risk reviewer PASS (review 1)
Findings: spec-defect | note | logged | Step names Notice kind="alert", which cannot meet E2E-12's contrast; the --foreground alert stands
Findings: nit | note | logged | inline alert style built each render
=====================================================================
=====================================================================
Task 3 — Prove the public site is clean and name the delete in the docs
Completed: 2026-12-08      Commit: 4356c09

Summary: CLAUDE.md's /api/admin/tasks/ row now lists DELETE?id= (the "no delete" clause replaced as the Step says) and Reference.md's Tasks line gains the Deleting sentence. E2E-13 checks that deleting a task changes no public page, script, publish status or import boundary; E2E-14 checks the docs.
Decisions: None.
Deviations: None.
Files changed: CLAUDE.md (modified), Reference.md (modified), e2e/delete-a-task.spec.ts (modified)
E2E tests written: E2E-13, E2E-14      Passed before the change: E2E-13 (a regression guard: Steps 1 and 2 built what it checks; the risk reviewer confirmed it is not vacuous).
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: none)
Tier: high (test-passed-before-change)
Review: risk reviewer PASS (review 1)
Findings: None.
=====================================================================
=====================================================================
Completion — delete-a-task
Completed: 2026-12-08

Summary: The owner can delete one task from its details after a confirmation; the owner-only DELETE ?id= on /api/admin/tasks/ removes it by id (404 when unknown), the task leaves the board only after the server confirms, a failure keeps it and shows an alert, and nothing public changes.
Verification: npm run build ok; npx playwright test e2e/delete-a-task.spec.ts 15 passed, 0 failed (.run-logs/delete-a-task/completion.txt). Gates of Tasks 1-3 also ran e2e/add-tasks-to-board.spec.ts alone: 21 passed.
Deviations: Task 2's failure alert inside the confirmation uses --foreground on a <p role="alert"> instead of Notice kind="alert" (Notice measured 1.97 contrast; E2E-12 needs 4.5).
Auto-revisions: 1 (D-17: the framework's own PATCH 405 is excluded from E2E-10's no-store check).
Feature review: PASS (review 1)
Findings: edge-case | note | logged | after a failed delete focus lands on the body (not required by BR-11c)
Findings: nit | note | logged | other Notice alerts in the admin light theme may share the low contrast (outside this diff)
Findings: doc | note | logged | OQ-1: the real PostgreSQL delete path is not run by the stand-in suite; the owner deletes one task in SIT after the merge and reloads
Manual checks pending: None.
=====================================================================
