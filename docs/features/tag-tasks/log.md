=====================================================================
Task 1 — The rules module, the two tables, their migration and the tag runner
Completed: 2026-12-08      Commit: 7431a5d

Summary: Added src/lib/admin/taskTags.ts (name and colour rules), src/lib/server/taskTagSql.ts (the six schema statements of Section 2.3 and the query texts), supabase/migrations/20261208020000_task_tags.sql (the same six statements, inserts nothing, RLS with no policy on purpose) and runTags in database.ts (own marker tagsUnreachable, chained after the task statements).
Decisions: None beyond the Step.
Deviations: None in the committed result. The first implementation wrote the schema without Section 2.3 (the step packet did not carry it): colour integer and no created_at on task_tag_links. Risk review 1 failed on both; the fix copied Section 2.3 exactly.
Files changed: src/lib/admin/taskTags.ts (created), src/lib/server/taskTagSql.ts (created), supabase/migrations/20261208020000_task_tags.sql (created), src/lib/server/database.ts (modified), e2e/tag-tasks.spec.ts (created)
E2E tests written: E2E-06      Passed before the change: None.
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: none)
Tier: high (spec Risk: high, implementer-deviation)
Review: risk reviewer FAIL (review 1), PASS (review 2)
Findings: conformance | blocking | fixed | colour integer → smallint (Section 2.3)
Findings: conformance | blocking | fixed | task_tag_links gains created_at (Section 2.3)
Follow-up: the step packet did not carry Section 2.3; later Steps' workers are pointed at it.
=====================================================================
