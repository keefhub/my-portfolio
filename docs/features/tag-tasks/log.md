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
=====================================================================
Task 3 — The browser store, the colour tokens and the shared tag parts
Completed: 2026-12-08      Commit: f2b180d

Summary: Added --tag-1..8 to the light and dark admin token blocks of globals.css (values of D-07), src/lib/admin/taskTagsClient.ts (the browser store: GET, POST, PUT, DELETE, PATCH, no-store, 10 s timeout, TaskTagRejected for the name problems and duplicate), src/app/components/admin/TagParts.tsx (TagChip, TagChips, TagForm with eight hidden radios and visible swatches) and the chip and colour-picker classes in taskBoard.module.css.
Decisions: TagForm radios are visually hidden inputs stretched over a 44 px label, with the swatch a later sibling styled by :checked ~ .swatch; the radio group name comes from useId.
Deviations: None in the committed result.
Files changed: src/app/globals.css (modified), src/lib/admin/taskTagsClient.ts (created), src/app/components/admin/TagParts.tsx (created), src/app/components/admin/taskBoard.module.css (modified), e2e/tag-tasks.spec.ts (modified)
E2E tests written: E2E-07      Passed before the change: None.
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: DOC-DESIGN, cleared: Step 6 of the spec adds TagParts to Reference.md)
Tier: high (large-diff)
Review: risk reviewer FAIL (review 1), PASS (review 2)
Findings: conformance | blocking | fixed | the checked and focus swatch selectors used `+` and never matched (a hidden span sits between); now `~`
Findings: vacuous-test | note | logged | E2E-07 reads CSS text only; the visible checked state is for Steps 4/5
=====================================================================
=====================================================================
Task 4 — The Manage tags area, the chips on the cards and the board wiring
Completed: 2026-12-08      Commit: 603f013

Summary: Added src/app/components/admin/TagManager.tsx (New tag, the "All tags" list with "On N task(s)", Edit/Delete per tag, the "Confirm tag delete" group) and wired it into TaskBoard.tsx (Manage tags toolbar button, tags loaded with columns and tasks, createTag/changeTag/deleteTag under the board lock, chips on each card after the due-date line, a deleted task's links removed). The base .swatch rule gains `outline: 0 none` so only a checked or focused swatch is outlined.
Decisions: The manager keeps its open part and one message in local state and runs checkTagName before sending; closing the new form focuses "New tag"; "Manage tags" is disabled while busy.
Deviations: None.
Files changed: src/app/components/admin/TagManager.tsx (created), src/app/components/admin/TaskBoard.tsx (modified), src/app/components/admin/taskBoard.module.css (modified), e2e/tag-tasks.spec.ts (modified)
E2E tests written: E2E-08, E2E-09, E2E-10, E2E-11, E2E-12, E2E-13      Passed before the change: None.
Manual checks pending: None.

Attempts: 1 (after one restart for a blocked task)
Auto-revisions: The first implementer was blocked: E2E-13 opened a card with btn(cardButtons(...), title), a button nested in a button that can never match. The spec writer decided D-26 (open a card with cardButtons(page, column).filter({ hasText: title })) in the commit "docs(tag-tasks): revise the spec after a blocked task"; the tests were rewritten and the blocked attempt's code reused.
Mechanical gate: PASS (warnings: DOC-DESIGN, cleared: Step 6 of the spec adds TagManager to Reference.md)
Tier: high (large-diff; attempt-2 was passed to the gate for the restart)
Review: risk reviewer PASS (review 1)
Findings: nit | note | logged | Manage tags is disabled while busy (not required by D-18; harmless)
=====================================================================
