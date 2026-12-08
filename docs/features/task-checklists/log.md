=====================================================================
Task 1 — The rules module, the table, its migration and the checklist runner
Completed: 2026-12-08      Commit: 074346c

Summary: Added src/lib/admin/taskChecklist.ts (checkItemText, messages, the remove question, the "N of M done" count text), src/lib/server/taskChecklistSql.ts (three schema statements: the task_checklist_items table with a cascading foreign key to tasks and a char_length 1..200 check, its index, row level security; seven query constants), supabase/migrations/20261208040000_task_checklist_items.sql (the same three statements) and runChecklist in database.ts (marker checklistUnreachable, code CHECKLIST).
Decisions: Problem messages build the limits from constants; the migration keeps each statement on one line so E2E-06's substring check against the SQL module holds.
Deviations: None.
Files changed: src/lib/admin/taskChecklist.ts (created), src/lib/server/taskChecklistSql.ts (created), supabase/migrations/20261208040000_task_checklist_items.sql (created), src/lib/server/database.ts (modified), e2e/task-checklists.spec.ts (created)
E2E tests written: E2E-06      Passed before the change: None
Manual checks pending: None.

Attempts: 1
Auto-revisions: None
Mechanical gate: PASS (no warnings)
Tier: high (spec Risk: high; database.ts)
Review: risk reviewer PASS (review 1)
Findings: None
=====================================================================
