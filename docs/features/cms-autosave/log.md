=====================================================================
Task 1 — The wait constant and the debounce hook
Completed: 2026-11-30      Commit: 53dbb40

Summary: AUTOSAVE_DELAY_MS = 2000 in saveState.ts; useAutosave.ts arms a wait while enabled (also on mount), restarts on a version change, and clears it on cancel, disable or unmount without calling onDue.
Decisions: timer and onDue kept in refs; cancel is a stable callback used as the arming effect's cleanup, so a new onDue per render does not restart the wait.
Deviations: the Step's Stop-if expected e2e/cms-autosave.spec.ts absent; the test author had created it for this Step, as dispatched.
Files changed: src/lib/admin/saveState.ts (modified), src/app/components/admin/useAutosave.ts (added), e2e/cms-autosave.spec.ts (added)
E2E tests written: E2E-18.      Passed before the change: none
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS
Tier: low
Review: none (low tier)
=====================================================================
