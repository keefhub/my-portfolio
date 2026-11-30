=====================================================================
Task 1 — Pure search logic and the shell's list read
Completed: 2026-11-30      Commit: 6fca003

Summary: New src/lib/admin/search.ts (items per section, trimmed case-insensitive matching, first 8 results, unreadable sections listed); counts.ts keeps the entries via loadLists()/countsOf() so no new request is made.
Decisions: itemsFromRaw maps through each section's fromData (content only) then itemsFromEntries; a local menu-order constant for runSearch; loadCounts is countsOf(await loadLists()) with an unchanged result type.
Deviations: None.
Files changed: src/lib/admin/search.ts (created), src/lib/admin/counts.ts (modified)
E2E tests written: None (the packet's E2E-24 tests the Step 3 field; its early draft was set aside for Step 3).      Passed before the change: None.
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: none)
Tier: high (large-diff)
Review: risk reviewer PASS (review 1)
Findings: None.
=====================================================================
