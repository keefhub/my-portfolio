=====================================================================
Task 1 — New palette, fonts, theme guard and the admin scope
Completed: 2026-12-01      Commit: e74fe21

Summary: The golden-pothos palette replaces the pastel blue/rose tokens in light and dark mode, with temporary aliases for the old names. Fraunces loads next to Geist and Geist Mono, and the font variables moved to <html> so they apply. The theme provider survives blocked storage, and the admin panel keeps today's colours and fonts through a scoped token block.
Decisions: Prettier flags globals.css (not baseline-checked; not reformatted); admin reset font stacks wrapped across lines; alias block in :root after the radius and code tokens; ThemeProvider catch is a bare `catch {}`.
Deviations: None.
Files changed: src/app/globals.css (modified), src/app/layout.tsx (modified), src/app/components/ThemeProvider.tsx (modified), src/app/components/admin/AdminPanel.tsx (modified), src/app/components/admin/formParts.tsx (modified), src/app/components/admin/ImageLibrary.tsx (modified), e2e/golden-pothos-site-frame.spec.ts (created)
E2E tests written: E2E-01..E2E-11      Passed before the change: E2E-06
Manual checks pending: None.

Attempts: 1
Auto-revisions: E2E-01/02 active-link assertion needed header.tsx (not in Step 1); moved to E2E-25 in Step 2 with the ScrollSpy fix, and the seed-helper wait fixed (Decisions 18, 19) — commit "docs(golden-pothos-site-frame): revise the spec after a blocked task".
Mechanical gate: PASS (warnings: none)
Tier: high (large-diff 329 non-test lines, test-passed-before-change)
Review: risk reviewer PASS (review 1)
Findings: None.
=====================================================================
=====================================================================
Task 2 — Header, footer and 404 page
Completed: 2026-12-01      Commit: aef0a1a

Summary: The header, footer and 404 page use the new tokens, have 44 px targets (48 px phone menu rows in a full-width sheet), and the ScrollSpy now marks the current section. Gradient brand text is gone.
Decisions: Mobile menu rows use inline-flex justify-start so they stay full width and left-aligned.
Deviations: Removed the scale part of the mobile menu's and back-to-top button's enter/exit animations (opacity and y kept), because boxes measured mid-animation fell under the 44/48 px minimums.
Files changed: src/app/components/header.tsx (modified), src/app/components/footer.tsx (modified), src/app/not-found.tsx (modified), e2e/golden-pothos-site-frame.spec.ts (modified)
E2E tests written: E2E-12..E2E-17, E2E-25      Passed before the change: E2E-13, E2E-16, E2E-17
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: TAILWIND arbitrary size top-[3.75rem] in header.tsx — cleared: the value is mandated by Step 2(d) and matches the 60 px header bar)
Tier: high (test-passed-before-change, implementer-deviation)
Review: risk reviewer PASS (review 1)
Findings: conformance | note | logged | scale removed from menu/button animations, not named in the Step; needed for the size minimums
Findings: nit | note | logged | top-[3.75rem] is the spec-mandated value
Findings: nit | note | logged | mobile row min-h-11/min-h-12 conflict resolves by Tailwind ordering; E2E-14 measures 48 px
=====================================================================
