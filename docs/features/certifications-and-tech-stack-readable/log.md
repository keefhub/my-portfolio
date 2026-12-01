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
