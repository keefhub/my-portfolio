=====================================================================
Task 1 — The section model and the counts loader
Completed: 2026-11-30      Commit: c22bc28

Summary: The admin section list gains an Overview entry and a counted flag; a client loader reads each owner-only list route and returns its entry count or unavailable.
Decisions: loadCounts runs one loader per URL; any failure (non-200, bad shape, invalid JSON, timeout, network) becomes null for that list only. isCounted reads ADMIN_SECTIONS, the single source of the counted flag. A loading state is never "unavailable".
Deviations: None.
Files changed: src/lib/admin/sections.ts (modified), src/lib/admin/counts.ts (created)
E2E tests written: None.      Passed before the change: None.
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: none)
Tier: low
Review: none (low tier)
Findings: None.
=====================================================================
=====================================================================
Task 2 — The owner shell: top bar, side menu, Overview, counts
Completed: 2026-11-30      Commit: 9a9a2da

Summary: The owner view is now a CMS shell (section[aria-label="Admin"].cmsPanelShell): top bar with h1, theme toggle and Publish; side menu with per-section counts; Overview as the opening screen. Non-owner cards unchanged.
Decisions: Owner branch is a private OwnerShell inside AdminPanel.tsx so non-owner states never mount the loader; newest-read-wins via a useRef counter bumped on unmount; count span absolutely positioned outside the button's name; third attempt started from the second attempt's files, unchanged.
Deviations: None.
Files changed: src/app/components/admin/AdminPanel.tsx (modified), src/app/components/admin/PanelNav.tsx (created), src/app/components/admin/Overview.tsx (created), src/app/components/admin/panel.module.css (created), Reference.md (modified, orchestrator doc update)
E2E tests written: E2E-01..E2E-15, E2E-24      Passed before the change: E2E-08, E2E-09 (negative guards)
Manual checks pending: None.

Attempts: 1 (restarted twice by auto-revisions)
Auto-revisions: (1) E2E-14 asserted a plain feed title; feed wraps titles in CDATA — Decision 24, commit 564727a. (2) E2E-14 read the feed/sitemap once right after Publish (stale-while-revalidate) — now polls, Decision 32. Also a review-round revision whose edits had not been saved was re-applied (commit e37917a).
Mechanical gate: PASS (warnings: DOCS Reference.md changed — cleared, it is the orchestrator's doc update for the new components)
Tier: high (large-diff, test-passed-before-change)
Review: risk reviewer PASS (review 1)
Findings: None.
=====================================================================
=====================================================================
Task 3 — Bottom bar, Menu sheet and narrow-screen layout
Completed: 2026-11-30      Commit: 2af79db

Summary: Below 768 px the side menu hides and a fixed bottom bar plus an "All sections" dialog sheet take over; layout holds at 375 px with no sideways scroll.
Decisions: SideMenu and MenuSheet share a private SectionList (ids count- / sheet-count-); the Escape listener rebinds when onClose changes; Overview icon is the fallback icon; scrim is an aria-hidden div; small CSS keyframe slide-up.
Deviations: None.
Files changed: src/app/components/admin/PanelNav.tsx (modified), src/app/components/admin/AdminPanel.tsx (modified), src/app/components/admin/panel.module.css (modified), Reference.md (modified, orchestrator doc update after the gate)
E2E tests written: E2E-16..E2E-22      Passed before the change: None.
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: none; Reference.md doc lines added after the gate run, docs only)
Tier: high (large-diff)
Review: risk reviewer PASS (review 1)
Findings: note | logged | sheet stays open (hidden) if the window widens past 768 px; intended per Decision 28
=====================================================================
