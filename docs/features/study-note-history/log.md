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
