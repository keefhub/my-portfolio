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
