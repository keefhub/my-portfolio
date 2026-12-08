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
=====================================================================
Task 2 — The tag service, the cascade on the stand-in and the route
Completed: 2026-12-08      Commit: 4dda4a0

Summary: Added src/lib/server/taskTagStore.ts (list, add, change, remove, setForTask; stand-in in a write queue, PostgreSQL setForTask in one transaction), the owner-only route src/app/api/admin/tasks/tags/route.ts (GET, POST, PUT?id=, DELETE?id=, PATCH?taskId=, no-store, 503 unavailable on failure), and the stand-in cascade in taskStore.ts remove (drops the deleted task's links).
Decisions: PATCH decides taskId after refusal() and before the body; a shape pre-check returns before any database call; 23503 on the link insert maps to not-found.
Deviations: None.
Files changed: src/lib/server/taskTagStore.ts (created), src/app/api/admin/tasks/tags/route.ts (created), src/lib/server/taskStore.ts (modified), e2e/tag-tasks.spec.ts (modified)
E2E tests written: E2E-01, E2E-02, E2E-03, E2E-04, E2E-05      Passed before the change: None.
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: DOC-CLAUDE, cleared: Step 6 of the spec adds the CLAUDE.md route row)
Tier: high (spec Risk: high, large-diff)
Review: risk reviewer PASS (review 1)
Findings: edge-case | note | logged | PostgreSQL: a tag deleted between the exists check and the link insert is skipped silently (owner is the only user; Step prescribes this order)
Findings: edge-case | note | logged | PostgreSQL: a 23503 caught inside begin leaves COMMIT to become ROLLBACK; unproven by the suite (OQ-1)
Note: the verify wrapper may mangle a -g pattern with pipes; the five ids were re-run directly with npx playwright: 5 passed.
=====================================================================
