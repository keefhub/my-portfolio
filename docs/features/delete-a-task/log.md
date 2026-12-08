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
