=====================================================================
Task 1 — Certifications show their link at all times, in a tappable card, with the certification rows
Completed: 2026-12-01      Commit: 15dd1da

Summary: Certification cards are solid surface cards in a 2/3/4-column grid; a linked card is the whole link with "View Credential ↗" always visible and at least 44 px tall; an unlinked card is a plain div with no hover; the glass and glow layers and outline-none are gone.
Decisions: Class strings split into CARD, LINK_CARD, BADGE, BADGE_LINK constants built from Decision 6 verbatim; a linked boolean replaces repeated url checks.
Deviations: None.
Files changed: src/app/components/certifications.tsx (modified), e2e/certifications-and-tech-stack-readable.spec.ts (created)
E2E tests written: E2E-01, 02, 03, 04, 08, 09, 12      Passed before the change: E2E-02, 03, 04, 08, 09
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: none)
Tier: high (test-passed-before-change)
Review: risk reviewer PASS (review 1)
Findings: None.
=====================================================================
=====================================================================
Task 2 — Tech stack as solid cards of always-visible chips, with the tech stack and two-section rows
Completed: 2026-12-01      Commit: 1bd4ce7

Summary: The tech stack is a list of solid surface category cards, each with a Fraunces title and mono chips whose icon and name are visible at load; no animation, glass or hover lift; one column then two from 640 px. techstack.tsx is a server component.
Decisions: Decision 7 class strings verbatim; index keys; tool li as inline-flex chips; ids tech-category-<i>.
Deviations: None.
Files changed: src/app/components/techstack.tsx (modified), e2e/certifications-and-tech-stack-readable.spec.ts (modified)
E2E tests written: E2E-05, 06, 07, 10, 11, 13, 14, 15      Passed before the change: E2E-14, E2E-15
Manual checks pending: None.

Attempts: 1
Auto-revisions: E2E-07's computed-overflow walk failed on img (UA stylesheet gives img overflow: clip) while the Step bans overflow-* classes; decided as Decision 18: the walk skips img elements — commit "docs(certifications-and-tech-stack-readable): revise the spec after a blocked task".
Mechanical gate: PASS (warnings: none)
Tier: high (test-passed-before-change)
Review: risk reviewer PASS (review 1)
Findings: None.
=====================================================================
=====================================================================
Task 3 — Reference.md describes the sections, with the two file-read rows
Completed: 2026-12-01      Commit: a9b9266

Summary: Reference.md describes the tech stack category cards with chips and the certification cards with an always-visible "View Credential" link; the hover-only rows are gone.
Decisions: The "Hover cert badge" row is reworded and the "Hover tech icon" row deleted, as Decision 16 says.
Deviations: None.
Files changed: Reference.md (modified), e2e/certifications-and-tech-stack-readable.spec.ts (modified)
E2E tests written: E2E-16, E2E-17      Passed before the change: E2E-16
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: none)
Tier: high (test-passed-before-change)
Review: risk reviewer PASS (review 1)
Findings: None.
=====================================================================
=====================================================================
Completion
Completed: 2026-12-01

Built: Certifications are solid cards in a 2/3/4-column grid; a linked card is the whole link with "View Credential ↗" always visible and at least 44 px tall, and an unlinked card is plain with no hover. The tech stack is solid category cards with mono chips whose icon and name show at load, one column then two from 640 px. Both components are server components without glass, glow or animation library. Reference.md describes both.
Deviations from the spec: None.
[auto] decisions: 19 in spec.md, including Decision 18 (E2E-07's overflow walk skips img) added by the one auto-revision.
Feature review: PASS
Findings: None.
Final verification: npm run build ok; npx playwright test e2e/certifications-and-tech-stack-readable.spec.ts 17 passed, 0 failed (of 17).
Manual checks pending: None. Owner SIT check: whether dark-glyph tool icons stay visible on the dark chips (spec §7).
Follow-ups: Reference.md:78, :475 and CLAUDE.md:120 component counts are stale (accepted in Decision 16).
=====================================================================
