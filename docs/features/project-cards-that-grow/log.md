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
