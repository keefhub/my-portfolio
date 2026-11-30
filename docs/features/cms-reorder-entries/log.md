=====================================================================
Task 1 — The drop rule, the reorder helper and the handle name
Completed: 2026-11-30      Commit: b3611fb

Summary: Three pure helpers added to src/lib/admin/list.ts: dropIndex, reorderEntry and dragHandleLabel.
Decisions: reorderEntry returns null for an unknown id, an out-of-range or non-integer index, or an unchanged order; it renumbers positions 0..n-1 without mutating its input. No new imports.
Deviations: None.
Files changed: src/lib/admin/list.ts (modified)
E2E tests written: None.      Passed before the change: None.
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: none)
Tier: low
Review: none (low tier)
Findings: None.
=====================================================================
=====================================================================
Task 2 — One commit path for a reorder, with focus return, and the control tests
Completed: 2026-11-30      Commit: 03a9900

Summary: A private commitReorder in ListEditor shows the new order optimistically, saves only changed positions, restores on failure and returns focus to the control used (or the other move control when it is gone).
Decisions: pendingFocus is a ref consumed by an effect keyed on busy (a state version tripped react-hooks/set-state-in-effect); rows carry data-entry-id, move buttons data-reorder-control; the restart began from the first attempt's ListEditor.tsx unchanged.
Deviations: None.
Files changed: src/app/components/admin/ListEditor.tsx (modified), e2e/cms-reorder-entries.spec.ts (created)
E2E tests written: E2E-03, 04, 05, 06, 12, 18, 24      Passed before the change: E2E-03, 05, 06, 12, 24 (existing behaviour; regression guards)
Manual checks pending: None.

Attempts: 1 (restarted once by an auto-revision)
Auto-revisions: E2E-18's final assertion contradicted the same-control focus rule (and E2E-04); Decision 22 keeps the rule and corrects the row.
Mechanical gate: PASS (warnings: none)
Tier: high (test-passed-before-change)
Review: risk reviewer PASS (review 1)
Findings: vacuous-test | note | logged | E2E-03/05/06/24 guard existing behaviour, not the optimistic path itself; E2E-12, 04, 18 are real guards
Findings: vacuous-test | note | logged | "one save at a time" is probed only by E2E-22 in a later Step
=====================================================================
