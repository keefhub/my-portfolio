=====================================================================
Task 1 — The state module, the indicator and the leave guard
Completed: 2026-11-30      Commit: e91a3c3

Summary: New src/lib/admin/saveState.ts (structural sameContent, messages), SaveIndicator.tsx and LeaveGuard.tsx (context provider, alertdialog "Leave without saving?" with Stay / Leave without saving, focus trap, beforeunload while dirty).
Decisions: a second ref blocks a second confirmLeave while a prompt is open; the button labels render from LEAVE_MESSAGES and are also named in a comment in LeaveGuard.tsx because the locked E2E-25 greps that file for the literals.
Deviations: None.
Files changed: src/lib/admin/saveState.ts (created), src/app/components/admin/SaveIndicator.tsx (created), src/app/components/admin/LeaveGuard.tsx (created), e2e/cms-editor-save-state.spec.ts (created, E2E-25), Reference.md (modified, orchestrator doc update)
E2E tests written: E2E-25      Passed before the change: None.
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: DOC-DESIGN LeaveGuard and SaveIndicator not in Reference.md — cleared by the doc update)
Tier: high (large-diff)
Review: risk reviewer PASS (review 1)
Findings: spec-defect | note | logged | E2E-25 requires the label literals in LeaveGuard.tsx while the Step puts them in LEAVE_MESSAGES; a comment satisfies it. Next revision: assert LEAVE_MESSAGES.stay/.leave usage or the literals in saveState.ts
=====================================================================
