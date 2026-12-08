=====================================================================
Task 1 — The rules, the tables, the column service and the owner-only route
Completed: 2026-12-08      Commit: 6df4a9c

Summary: Added the task_columns and task_board tables (migration and first use through an own runner, runTasks), the column service with the three starting columns set up once, the name rules, and the owner-only route /api/admin/tasks/columns/.
Decisions: An empty ?id= is treated as absent (the service answers invalid). A private written() helper maps add and rename results to the wire. Stand-in set-up and writes share one standInWriteQueue. The PostgreSQL add and rename catch 23505 inside the work function.
Deviations: None.
Files changed: src/lib/admin/taskColumns.ts (created), src/lib/server/taskSql.ts (created), supabase/migrations/20261208000000_task_columns.sql (created), src/lib/server/database.ts (modified), src/lib/server/taskColumnStore.ts (created), src/app/api/admin/tasks/columns/route.ts (created), e2e/task-board-columns.spec.ts (created)
E2E tests written: E2E-13, E2E-14, E2E-17, E2E-20      Passed before the change: None.
Manual checks pending: None.

Attempts: 2 (attempt 1 edited the locked test file; discarded)
Auto-revisions: None.
Mechanical gate: PASS (warnings: DOC-CLAUDE for the new route — cleared: Step 3 of this spec adds the CLAUDE.md § Routes row)
Tier: high (large-diff, attempt-2)
Review: risk reviewer PASS (review 1)
Findings: doc | note | logged | CLAUDE.md § Routes row for the new route belongs to Step 3
=====================================================================
=====================================================================
Task 2 — The section, the browser store, the board screen and the earlier specs
Completed: 2026-12-08      Commit: 3e2d2f5

Summary: Added the Tasks entry to the panel sections, the browser column store, the TaskBoard screen (list, add, rename, remove with confirmation, failure states) and updated eight earlier specs for the extra menu row and Overview card.
Decisions: NameForm is an inner component of TaskBoard.tsx; the add form sits above the list and the rename form inside its row. The client store reads 400/409 bodies through response.clone().
Deviations: While the first read runs, only the "Loading the board…" status line renders; the "Tasks board" section and its heading appear once the read settles (the spec put the loading line inside the section). This stops locked tests E2E-10/E2E-11 racing their database break against the first read.
Files changed: src/lib/admin/sections.ts (modified), src/lib/admin/taskColumnsClient.ts (created), src/app/components/admin/TaskBoard.tsx (created), src/app/components/admin/taskBoard.module.css (created), src/app/components/admin/AdminPanel.tsx (modified), e2e/task-board-columns.spec.ts and eight earlier e2e specs (modified)
E2E tests written: E2E-01..E2E-12, E2E-16, E2E-18, E2E-19      Passed before the change: None.
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: DOC-DESIGN TaskBoard not in Reference.md — cleared: Step 3 adds the Reference.md entry)
Tier: high (large-diff, implementer-deviation)
Review: risk reviewer PASS (review 1)
Findings: spec-defect | note | logged | the loading-line placement differs from the spec text; behaviour otherwise as specified
=====================================================================
=====================================================================
Task 3 — Prove the public site is clean and name the feature in the docs
Completed: 2026-12-08      Commit: 37467b5

Summary: Added the CLAUDE.md Routes row and Content storage sentence and the Reference.md TaskBoard entry and data-flow note; tests prove public pages load no task code and the route checks the owner first.
Decisions: The Reference.md TaskBoard entry sits after StudyPanel as a sibling of KnowledgeBase; the data-flow note sits before "Key Architectural Decisions".
Deviations: None.
Files changed: CLAUDE.md (modified), Reference.md (modified), e2e/task-board-columns.spec.ts (modified)
E2E tests written: E2E-15, E2E-21, E2E-22      Passed before the change: E2E-15, E2E-21 (they check code Steps 1 and 2 already wrote)
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: none)
Tier: high (test-passed-before-change)
Review: risk reviewer PASS (review 1)
Findings: None.
=====================================================================
=====================================================================
Completion
Completed: 2026-12-08

Built: the private Tasks section in the admin panel with its column board. Two new tables (columns and a one-time set-up marker) are created by a migration and on first use through an own runner; the board starts with three columns set up once; the owner can add, rename and remove columns through the owner-only route /api/admin/tasks/columns/; names are checked in the browser and on the server; failures keep the owner's input; eight earlier specs expect the extra menu row and Overview card; CLAUDE.md and Reference.md name the feature.
Deviations from the spec: the loading status line renders outside the "Tasks board" section (Task 2), to stop locked tests racing a database break against the first read.
[auto] decisions in the spec: 19 (no auto-revisions during the run).
Feature review: PASS
Findings: nit | note | logged | loading line placement differs from the spec text; recorded and justified
Final verification: npm run build ok; npx playwright test e2e/task-board-columns.spec.ts → 22 passed, 0 failed.
Manual checks pending: None.
Follow-ups: OQ-1 — the real PostgreSQL path (the one-time set-up statement and the duplicate refusal through the driver) is not exercised by the suite; open Tasks once in SIT and check the three starting columns appear once and rename, remove and a duplicate refusal behave.
=====================================================================
