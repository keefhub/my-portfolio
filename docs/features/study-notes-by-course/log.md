=====================================================================
Task 1 — The rules, the table and the owner-only route
Completed: 2026-12-05      Commit: 09262e7

Summary: Added the note rules and one shared check, the study_notes table (migration and first-use creation), the stand-in backend for notes, and the owner-only route /api/admin/study-notes/ that refuses before any body, query or database call.
Decisions: The stand-in reads treat a missing or non-string savedAt as time 0 instead of skipping the element (savedAt is not one of the string fields whose absence skips an element). The route's PUT reads the body after the owner check, whether or not the id is valid. The stand-in insert, update and delete are queued in the process through one serialiseNoteWrite, modelled on serialisePostWrite.
Deviations: None.
Files changed: src/lib/admin/notes.ts (created), src/lib/server/noteSql.ts (created), src/lib/server/noteStore.ts (created), src/lib/server/database.ts (modified), src/app/api/admin/study-notes/route.ts (created), supabase/migrations/20261205000000_study_notes.sql (created), e2e/study-notes-by-course.spec.ts (created)
E2E tests written: E2E-01, E2E-02, E2E-03, E2E-04, E2E-05, E2E-06      Passed before the change: None.
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: DOC-CLAUDE, new route with no CLAUDE.md Routes row; answered: the spec adds the Routes row in Task 3 (D-27), and editing CLAUDE.md here would leave this Step's file list)
Tier: high (spec Risk: high; large-diff, 432 non-test lines)
Review: risk reviewer PASS (review 1)
Findings: test-coverage | note | logged | E2E-02 probes only the over-limit side (201, 101, 100001); an off-by-one from > to >= in fieldError would still pass; the Step's rows do not ask for the exact-limit case
Findings: docs | note | logged | The DOC-CLAUDE warning is expected; the docs edit is in Task 3
=====================================================================

=====================================================================
Task 2 — The section, the browser store, the notes screen and the older specs
Completed: 2026-12-05      Commit: a337cef

Summary: Added the Knowledge base section (last, not counted, not on the bar), the browser store for notes, and the notes screen (notes grouped by course, title and text boxes, confirm-before-delete), rendered by the panel. Older specs that list the panel's sections were updated.
Decisions: Title and text boxes grow to scrollHeight plus the border width. A field error clears when that field is edited. A failed delete keeps the delete question open. The title button's padding and the Delete colour are set inline, because the inline button style would beat the CSS-module class. A busy ref guards a second submit (D-29).
Deviations: None.
Files changed: src/lib/admin/sections.ts (modified), src/lib/admin/notesClient.ts (created), src/app/components/admin/NotesEditor.tsx (created), src/app/components/admin/notes.module.css (created), src/app/components/admin/AdminPanel.tsx (modified), e2e/study-notes-by-course.spec.ts (modified), e2e/cms-panel-shell.spec.ts, e2e/cms-admin-redesign-acceptance.spec.ts, e2e/hosting-and-backend-migration-acceptance.spec.ts, e2e/owner-google-sign-in.spec.ts, e2e/owner-edits-profile.spec.ts, e2e/owner-manages-blog-posts.spec.ts, e2e/owner-uploads-images.spec.ts (modified)
E2E tests written: E2E-07 to E2E-26      Passed before the change: None.
Manual checks pending: None.

Attempts: 1 (after an auto-revision)
Auto-revisions: 1 (E2E-23 banner locator, D-34)
Mechanical gate: PASS (warnings: DOC-DESIGN, NotesEditor not in Reference.md; answered: Task 3 adds it to Reference.md's Component Tree)
Tier: high (large-diff, 587 non-test lines)
Review: risk reviewer PASS (review 1)
Findings: ux | note | logged | A pasted line break in the title box can move the caret (NotesEditor.tsx:294)
Findings: ux | note | logged | Enter is blocked in the title box without an isComposing check (NotesEditor.tsx:295-297)
Findings: docs | note | logged | The DOC-DESIGN warning is expected; the docs edit is in Task 3
=====================================================================

=====================================================================
Task 3 — Name the feature in the docs and prove the public site is clean
Completed: 2026-12-05      Commit: 86eedc1

Summary: Added the study notes route row and a storage sentence to CLAUDE.md, and the NotesEditor node, a Backend / API paragraph and the study_notes row to Reference.md. Added the public-site and layering checks.
Decisions: The Routes row sits directly after the /api/admin/history/profile/ row; the NotesEditor node is the last top-level child of the Component Tree.
Deviations: None. The implementer left the spec file's tests untouched because the test author had already written E2E-27 to E2E-29.
Files changed: CLAUDE.md (modified), Reference.md (modified), e2e/study-notes-by-course.spec.ts (modified)
E2E tests written: E2E-27, E2E-28, E2E-29      Passed before the change: E2E-27, E2E-28 (they check the public site and layers, which Step 2 already kept clean; E2E-29 failed until the docs edit)
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (no warnings)
Tier: low
Review: none (low tier)
Findings: none
=====================================================================

=====================================================================
Completion — study-notes-by-course
Completed: 2026-12-05

Built: the owner-only study notes store and route (/api/admin/study-notes/), the study_notes table and migration, the Knowledge base section and notes screen (create, edit, confirm-before-delete, grouped by course), and the docs entries.
Deviations: None.
Auto decisions: 33 [auto] lines in spec.md; one auto-revision (D-34, the top bar locator for E2E-23).
Feature review: PASS
Findings: ux | note | logged | A pasted line break in the title box can move the caret (NotesEditor.tsx:294)
Findings: ux | note | logged | Enter is blocked in the title box during IME composition (NotesEditor.tsx:295)
Findings: edge-case | note | logged | Deleting a note already deleted in another tab keeps the delete question open with an error until reload (NotesEditor.tsx:134)
Findings: doc | note | fixed | Task 2 log wording said "course filter"; corrected
Verification: build ok; study-notes-by-course spec 29 passed, 0 failed
Manual checks pending: None.
Follow-ups: the three notes above.
=====================================================================
