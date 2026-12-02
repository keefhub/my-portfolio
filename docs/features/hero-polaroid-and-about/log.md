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
=====================================================================
Task 2 — Tilted polaroid in the hero, About as text
Completed: 2026-12-01      Commit: 997de89

Summary: The hero shows the profile photo as a square polaroid tilted -3 deg with the owner's name as caption, left-aligned, one column on a phone and 7fr/5fr from 768 px, with no orbs or overlay and reduced-motion respected. About is text only. New --polaroid-paper/--polaroid-ink/--shadow-polaroid tokens.
Decisions: Social anchors are plain <a> with min 44 px and an inner motion.span for the entrance (a scaling anchor measured 35 px mid-animation); h1 has pb-[0.12em] because Fraunces' line box overflowed leading-[1.05] by 3 px; polaroid sizing classes sit on the motion.div wrapper, not the figure; the scroll cue sits in a centred mt-12 wrapper after the grid.
Deviations: None. Test author note: E2E-05's "no alert" assertion was narrowed to alerts with visible text, because Next's route announcer is an empty role="alert" on every page.
Files changed: src/app/globals.css, src/app/components/hero.tsx, src/app/components/aboutme.tsx (modified); e2e/hero-polaroid-and-about.spec.ts (modified); e2e/owner-publishes-profile.spec.ts (one selector, Decision 12)
E2E tests written: E2E-01..E2E-10, E2E-12..E2E-15, E2E-17      Passed before the change: E2E-05, E2E-10, E2E-15
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: TAILWIND arbitrary sizes in hero.tsx — [78%], [1.125rem], [42rem] cleared as values prescribed by Decisions 6, 14 and 8; [0.12em] cleared as the h1 descender padding E2E-13 needs)
Tier: high (large-diff 396 non-test lines, test-passed-before-change)
Review: risk reviewer PASS (review 1)
Findings: nit | note | logged | h1 pb-[0.12em] not named in the Step's class list; harmless, prevents descender clipping
Findings: nit | note | logged | icon anchors plain <a> with inner motion.span; matches the Step's hover-utilities-only rule
=====================================================================
=====================================================================
Task 3 — The detail doc describes the new hero
Completed: 2026-12-01      Commit: 918359c

Summary: Reference.md describes the polaroid hero and the text-only About, drops the orbs and decorative rings, and documents the polaroid tokens and the .polaroid class.
Decisions: Both the component-tree line and the block entries for Hero and AboutMe were rewritten.
Deviations: None.
Files changed: Reference.md (modified), e2e/hero-polaroid-and-about.spec.ts (modified)
E2E tests written: E2E-16      Passed before the change: None.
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

Built: About shows only when there is About text; the hero shows the profile photo as a square polaroid tilted -3 deg, captioned with the owner's name only, left-aligned, one column on a phone and 7fr/5fr from 768 px, with no orbs, reduced-motion respected and 44 px controls; About is a text-only column of at most 65ch; polaroid tokens in both themes; Reference.md updated.
Deviations from the spec: None. E2E-05's "no alert" assertion counts only alerts with visible text (Next's route announcer is an empty role="alert").
[auto] decisions: 17 in spec.md (Decisions 2–18); no auto-revision.
Feature review: PASS
Findings: None.
Final verification: npm run build ok; npx playwright test e2e/hero-polaroid-and-about.spec.ts 17 passed, 0 failed (of 17).
Manual checks pending: None.
Follow-ups: Owner may want to publish a square-friendly photo if the current one crops badly to 1:1 (intent §7).
=====================================================================
