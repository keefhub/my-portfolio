=====================================================================
Task 1 — About appears only when there is About text
Completed: 2026-12-01      Commit: a80b060

Summary: showsAbout now returns profile.about.length > 0, so a photo-only profile has no About section, menu link or hero About button; the photo moves to the hero polaroid in Task 2.
Decisions: showsAbout never reads photo; the spec file holds only the Step 1 helpers and fixture P5.
Deviations: None.
Files changed: src/lib/publicProfile.ts (modified), e2e/hero-polaroid-and-about.spec.ts (created)
E2E tests written: E2E-11      Passed before the change: None.
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: none)
Tier: high (spec Risk: high)
Review: risk reviewer PASS (review 1)
Findings: None.
=====================================================================
