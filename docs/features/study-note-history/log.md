=====================================================================
Task 1 — Saves are recorded with every note write, and the owner-only route lists and restores them
Completed: 2026-12-05      Commit: d68d75e

Summary: Every note write now records its version in the existing history table in the same statement (the last 20 per note, nothing for an unchanged save), the three unversioned note statements were removed, and the owner-only /api/admin/history/study-notes/ route lists a note's saves and restores one through the normal note write. CLAUDE.md gained the route row and a storage sentence.
Decisions: In the stand-in, a note write passes the history edit only when the version comparison finds a change, so an unchanged save writes no updatedAt entry either. The restore writes the values the note rules return (trimmed title and course), as D-22 says.
Deviations: None.
Files changed: src/lib/server/historySql.ts (modified), src/lib/server/noteSql.ts (modified), src/lib/server/database.ts (modified), src/lib/server/historyStore.ts (modified), src/app/api/admin/history/study-notes/route.ts (created), CLAUDE.md (modified), e2e/study-note-history.spec.ts (created)
E2E tests written: E2E-01, E2E-02, E2E-03, E2E-04, E2E-05      Passed before the change: None.
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: none)
Tier: high (spec Risk: high; large-diff, 165 non-test lines)
Review: risk reviewer PASS (review 1)
Findings: nit | note | logged | In the stand-in update branch, before is assigned inside the map callback and read after it; TypeScript narrows it to null but the typecheck passes (database.ts:830)
=====================================================================

=====================================================================
Task 2 — The History control and the restore flow on the notes screen
Completed: 2026-12-05      Commit: 1a98783

Summary: An open note has a History button that lists its saved versions with their times; a chosen save is restored after a confirmation, the form stays open on the restored content, the list is refreshed and the note moves first. The browser functions for the history route were added and never announce a Publish change.
Decisions: The notes screen owns the history open and refresh state and closes the history when a note is added or opened, on leaving the form and after a successful save. The restore flow is a local function named after the list editor's handler. The History button is disabled while busy. No set-up or status read is started after a restore: that is Step 3.
Deviations: None.
Files changed: src/lib/admin/history.ts (modified), src/lib/admin/historyClient.ts (modified), src/app/components/admin/HistoryPanel.tsx (modified), src/app/components/admin/NotesEditor.tsx (modified), e2e/study-note-history.spec.ts (modified)
E2E tests written: E2E-06, E2E-08, E2E-09, E2E-10, E2E-11, E2E-12, E2E-13, E2E-14, E2E-15, E2E-18, E2E-19, E2E-20, E2E-21      Passed before the change: None.
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: none)
Tier: low
Review: none (low tier)
Findings: None.
=====================================================================

=====================================================================
Task 3 — Searching is set up again after a restore; the docs say it
Completed: 2026-12-05      Commit: 1f41a15

Summary: After a restore the screen reads the note's search status (without waiting) and sets the note up again only when the stored pieces no longer match the restored text; a course-only restore sends nothing. "Save restored" stays on screen if a set-up fails and the row shows "Not yet searchable". Reference.md describes the history route and the restore flow.
Decisions: After a successful restore the code advances the save counter, records the saved-notice number, takes a set-up call number and marks the note pending. The status read is not awaited; a late answer is ignored unless the editor is still mounted and the call number is unchanged. A searchable answer marks the row searchable; a not-searchable, missing or failed read starts the set-up. The notice stays "Save restored" because set-up replaces only "Note saved".
Deviations: None.
Files changed: src/app/components/admin/NotesEditor.tsx (modified), Reference.md (modified), e2e/study-note-history.spec.ts (modified)
E2E tests written: E2E-07, E2E-16, E2E-17, E2E-22, E2E-23, E2E-24      Passed before the change: E2E-23, E2E-24 (E2E-23 is a source check that Steps 1 and 2 already satisfy; E2E-24 guards against an over-eager set-up on a course-only restore)
Manual checks pending: None.

Attempts: 1 (after an auto-revision)
Auto-revisions: 1 (E2E-24 counted a status word across the whole screen while the second seeded note was never set up; D-25, spec 0.3.0; E2E-16 and E2E-17 were row-scoped the same way)
Mechanical gate: PASS (warnings: none)
Tier: high (spec Risk: high; test-passed-before-change)
Review: risk reviewer PASS (review 1)
Findings: edge-case | note | logged | If the owner leaves the screen before the status read answers, the restored note stays "Not yet searchable" until "Rebuild searching"; the data is correct and D-06 accepts it (NotesEditor.tsx:321-334)
Findings: nit | note | logged | holdSearchRequests takes one argument where the packet wording had two; the behaviour is right (study-note-history.spec.ts:1100)
=====================================================================

=====================================================================
Completion — study-note-history
Completed: 2026-12-05

Built: every note save is recorded with its version in the existing history table (last 20 per note, nothing for an unchanged save); the owner-only /api/admin/history/study-notes/ route lists a note's saves and restores one through the normal note write; the notes screen has a History button, a confirmed restore and a restored note that is set up for searching again only when its stored pieces no longer match.
Deviations: None.
Auto decisions: 25 [auto] lines in spec.md; one review round (spec 0.2.0) and one auto-revision (D-25, spec 0.3.0: status words asserted inside the restored note's row). D-05 reads story assumption 20 ("restoring again records a new save") as restoring a save whose content now differs from the current content; restoring identical content records nothing, so a double tap records one save; no story scenario restores identical content.
Feature review: PASS
Findings: edge-case | note | logged | If the owner leaves the screen before the status read answers, the restored note stays "Not yet searchable" until "Rebuild searching"; the data is correct and D-06 accepts it (NotesEditor.tsx:321-334)
Findings: nit | note | logged | In the stand-in update branch, before is assigned inside a map callback and read after it; it typechecks (database.ts:830)
Findings: spec-defect | note | logged | The versioned SQL was proved on PostgreSQL 16, not on Supabase's transaction pooler (OQ-1); the owner's SIT check after merging into develop settles it
Verification: build ok; study-note-history spec 24 passed, 0 failed; study-notes-by-course 29 passed and notes-searchable-by-meaning 27 passed in Task 3's checks
Manual checks pending: None.
Follow-ups: the notes above; E2E-57 and E2E-61 of retire-firebase and the baseline-diff tests stay red as before this run.
=====================================================================
