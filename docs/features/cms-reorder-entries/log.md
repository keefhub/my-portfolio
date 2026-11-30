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
