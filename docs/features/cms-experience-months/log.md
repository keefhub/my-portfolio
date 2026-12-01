=====================================================================
Task 1 — The pure month module, the text rules and the stored shape
Completed: 2026-12-01      Commit: c0fe4c4

Summary: src/lib/admin/months.ts (pure UTC month logic; imports ./calendar); experience.ts gains the optional month keys, experienceDurationText, the panel-shape check (startMonth defined) beside the unchanged legacy check, month keys written only for a non-empty startMonth, and experienceEditorFromData recognition. E2E-01..03 pass; owner-manages-experience E2E-02 (legacy check) passes.
Decisions: legacy vs panel shape by startMonth === undefined; year and duration are never errors in panel shape; month texts compared as strings.
Deviations: None.
Files changed: src/lib/admin/months.ts (added), src/lib/admin/experience.ts (modified), e2e/cms-experience-months.spec.ts (added)
E2E tests written: E2E-01..E2E-03.      Passed before the change: none
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS
Tier: high (spec Risk: high; large diff, 214 non-test lines)
Review: PASS (pipeline-risk-reviewer) — no path stores month keys without matching generated text; legacy entries unchanged
=====================================================================
