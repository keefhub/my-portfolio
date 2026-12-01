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
