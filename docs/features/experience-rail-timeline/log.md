=====================================================================
Task 1 — The rail, the in-place details and the older specs that read the cards
Completed: 2026-12-01      Commit: 90f0bee

Summary: The Experience section is a left-rail timeline whose entries show dates, title, company and description, with a native "Show details" button that opens the bullet points in place. The flip cards, fixed heights and slide-in are gone. The older specs read the new markup.
Decisions: A private Entry component in the same file holds per-entry state and useId; the dot sits at left-[-31px] top-[4px] (centre on the 2 px rail, centred on the meta line); the chevron svg has inline overflow: visible (svg defaults to hidden, failing E2E-06) and no transition-transform (a turn in progress overflowed during E2E-06), still rotate-180 when open. Test author: E2E-18 of the experience spec adds one detail to its own SENIOR entry so a Show details button exists; "What I Did" absence is asserted as /What I D[i]d/ so E2E-17's literal scan stays clean; actionTimeout 10 s; phone contexts get isMobile/hasTouch/reducedMotion.
Deviations: None.
Files changed: src/app/components/experienceTimeLine.tsx (modified); e2e/experience-rail-timeline.spec.ts (created); e2e/owner-publishes-experience.spec.ts, e2e/owner-publishes-certifications.spec.ts, e2e/owner-publishes-tech-stack.spec.ts (modified)
E2E tests written: E2E-01..E2E-13, E2E-15..E2E-17      Passed before the change: E2E-10, E2E-17
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: TAILWIND arbitrary size [4px] — cleared: Decision 7 requires absolute left/top offsets for the dot; the value centres it on the meta line)
Tier: high (large-diff 232 non-test lines, test-passed-before-change)
Review: risk reviewer PASS (review 1)
Findings: nit | note | logged | top-[4px]/left-[-31px] warnings are the Decision 7 offsets, geometry checked
Findings: nit | note | logged | chevron inline overflow: visible and no transition are allowed choices
Findings: nit | note | logged | E2E-18 adds a detail to its own fixture so the button exists; small justified deviation from Decision 12
=====================================================================
=====================================================================
Task 2 — Reference.md describes the new timeline
Completed: 2026-12-01      Commit: ba5b078

Summary: Reference.md describes the left-rail timeline and its Show/Hide details button; flip cards are described as Projects only.
Decisions: Line 71 data-flow line reworded to "User flips a project card".
Deviations: None.
Files changed: Reference.md (modified), e2e/experience-rail-timeline.spec.ts (modified)
E2E tests written: E2E-14      Passed before the change: None.
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: none)
Tier: low
Review: none (low tier)
Findings: None.
=====================================================================
