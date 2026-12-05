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
