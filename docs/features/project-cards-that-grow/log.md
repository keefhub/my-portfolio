=====================================================================
Task 1 — The cards that grow, their tests and the older specs that read the flip cards
Completed: 2026-12-01      Commit: a3583be

Summary: The Projects section is a list of cards that show title, short description, bullet lines, technologies and links at once, with no flip, fixed height or click-to-reveal; one column on a phone, two from 640 px, three from 1024 px. project.tsx is a server component. The older projects and outage specs read the new markup.
Decisions: Link classes are one shared LINK_CLASS constant (with min-w-0 and wrap-anywhere); the description and tag lists carry min-w-0.
Deviations: None.
Files changed: src/app/components/project.tsx (modified); e2e/project-cards-that-grow.spec.ts (created); e2e/owner-publishes-projects.spec.ts, e2e/site-survives-database-outage.spec.ts (modified)
E2E tests written: E2E-01..E2E-14, E2E-17      Passed before the change: E2E-11, E2E-17
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: none)
Tier: high (large-diff 223 non-test lines, test-passed-before-change)
Review: risk reviewer PASS (review 1)
Findings: nit | note | logged | LINK_CLASS has both min-w-11 and min-w-0; harmless (labels wider than 44 px) but redundant
=====================================================================
=====================================================================
Task 2 — The flip rules are deleted and Reference.md describes the cards
Completed: 2026-12-01      Commit: d24ea83

Summary: The flip-card and 3D utility block is deleted from globals.css, and Reference.md describes project cards that grow with their content.
Decisions: Playwright commands run directly with npx because verify mangled the quoted -g alternation; Reference.md line 185 rewritten without column padding.
Deviations: None. Note: in the implementer's first run E2E-01 failed once and passed alone and on rerun (cause not found) — a possible flake; the Completion run is the check.
Files changed: src/app/globals.css (modified), Reference.md (modified), e2e/project-cards-that-grow.spec.ts (modified)
E2E tests written: E2E-15, E2E-16      Passed before the change: None.
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: none)
Tier: low
Review: none (low tier)
Findings: None.
=====================================================================
=====================================================================
Completion
Completed: 2026-12-01

Built: Projects are cards that show title, short description, bullet lines, technologies and visible 44 px links at once, growing with their content; one column on a phone, two from 640 px, three from 1024 px; project.tsx is a server component with no animation library; the flip-card CSS is deleted; the older projects and outage specs read the new markup; Reference.md describes the cards.
Deviations from the spec: None.
[auto] decisions: 15 in spec.md; no auto-revision.
Feature review: PASS
Findings: nit | note | logged | LINK_CLASS has min-w-11 and min-w-0; min-w-0 is redundant (optional fix)
Findings: nit | note | logged | E2E-01 failed once during Task 2 and passed on rerun; if it flakes again, check the seed helper's Publish and marker wait
Final verification: npm run build ok; npx playwright test e2e/project-cards-that-grow.spec.ts 17 passed, 0 failed (of 17).
Manual checks pending: None.
Follow-ups: Possible E2E-01 flake (see above).
=====================================================================
