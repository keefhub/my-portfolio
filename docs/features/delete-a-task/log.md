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
