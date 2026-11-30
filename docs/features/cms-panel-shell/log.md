=====================================================================
Task 1 — The section model and the counts loader
Completed: 2026-11-30      Commit: c22bc28

Summary: The admin section list gains an Overview entry and a counted flag; a client loader reads each owner-only list route and returns its entry count or unavailable.
Decisions: loadCounts runs one loader per URL; any failure (non-200, bad shape, invalid JSON, timeout, network) becomes null for that list only. isCounted reads ADMIN_SECTIONS, the single source of the counted flag. A loading state is never "unavailable".
Deviations: None.
Files changed: src/lib/admin/sections.ts (modified), src/lib/admin/counts.ts (created)
E2E tests written: None.      Passed before the change: None.
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: none)
Tier: low
Review: none (low tier)
Findings: None.
=====================================================================
