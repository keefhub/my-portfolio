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
=====================================================================
Task 4 — Update the sign-in and blog specs
Completed: 2026-11-30      Commit: 0373783

Summary: Earlier sign-in, blog-post and preview specs updated (locators, labels and exact owner text only) to the new shell; the phone word-wrap rule is scoped out of the post preview so wide content scrolls there again.
Decisions: `.main section[aria-label="Post preview"] { overflow-wrap: normal; }` inside the phone media query keeps wrapping elsewhere in the panel.
Deviations: None.
Files changed: e2e/owner-google-sign-in.spec.ts (modified), e2e/owner-manages-blog-posts.spec.ts (modified), e2e/owner-previews-blog-post.spec.ts (modified), src/app/components/admin/panel.module.css (modified)
E2E tests written: None new; 123 existing tests across 5 files pass with --workers=1 (equal to baseline, 0 skipped).      Passed before the change: n/a
Manual checks pending: None.

Attempts: 1
Auto-revisions: Stopped once (draft PR #10): preview regression and cross-file test racing. Owner re-ran the run; intent §6 settled the regression (Decision 33, [human]); earlier specs run serially (Decision 34, [auto]).
Mechanical gate: PASS (warnings: MANIFEST owner-publishes-blog-posts and owner-publishes-posts-to-feeds listed but untouched — cleared, they needed no edit, the Step edits failing files only)
Tier: low
Review: none (low tier)
Findings: None.
=====================================================================
=====================================================================
Task 5 — Update the editor specs
Completed: 2026-11-30      Commit: d53d59e

Summary: Six earlier editor specs updated (section labels, "Posts" menu item, an ensureMenu helper that opens the Menu sheet below 768 px); 192 tests pass with --workers=1, equal to the baseline, 0 skipped.
Decisions: Test-only Step, so no implementer was dispatched; the test author's edits were gated directly.
Deviations: None.
Files changed: e2e/owner-edits-profile.spec.ts, e2e/owner-manages-experience.spec.ts, e2e/owner-manages-projects.spec.ts, e2e/owner-manages-certifications.spec.ts, e2e/owner-manages-tech-stack.spec.ts, e2e/owner-uploads-images.spec.ts (all modified)
E2E tests written: None new.      Passed before the change: n/a
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: none)
Tier: low
Review: none (low tier)
Findings: None.
=====================================================================
=====================================================================
Task 6 — Update the remaining specs and add the guard
Completed: 2026-11-30      Commit: 0cfb8db

Summary: Remaining earlier specs follow the new layout (locators, labels, exact owner text, the counts alert filtered from failure-alert locators); E2E-23 guards that no earlier spec lost or skipped a test. 195 earlier tests pass serially with one retry; two pre-existing globals.css baseline failures (ACC-16, retire-firebase E2E-47) excluded by title and carried to the PR.
Decisions: e2e/cms-panel-shell.spec.ts added to the old-backend allow-lists in hosting ACC-20 and retire-firebase E2E-64 (it names retire-firebase.spec.ts by file name); the sketch's sample post renamed in a separate docs commit instead of being allow-listed.
Deviations: `getByText("Published.")` became exact in owner-publishes-profile (the Overview card text matched the substring).
Files changed: e2e/cms-panel-shell.spec.ts (modified, E2E-23), e2e/hosting-and-backend-migration-acceptance.spec.ts (modified), e2e/owner-publishes-profile.spec.ts (modified), e2e/retire-firebase.spec.ts (modified)
E2E tests written: E2E-23      Passed before the change: E2E-23 (guard)
Manual checks pending: None.

Attempts: 2
Auto-revisions: Orchestrator rulings: exclude the two pre-existing globals.css failures (Decision 35); retry earlier publish specs once, their Publish-renewal race predates this feature — base 1 failure in 27 runs, with the shell 0 in 23 (Decision 34).
Mechanical gate: PASS (warnings: MANIFEST seven listed specs untouched — cleared, they needed no edit)
Tier: high (attempt-2, implementer-deviation, test-passed-before-change)
Review: risk reviewer PASS (review 1)
Findings: nit | note | logged | "Published." check now exact-match in owner-publishes-profile
Findings: nit | note | logged | E2E-23 is a guard that passes before the change by design
=====================================================================
=====================================================================
Completion — cms-panel-shell
Completed: 2026-11-30

Built: the owner's admin panel is a CMS shell — section[aria-label="Admin"].cmsPanelShell with a top bar (h1, theme toggle, Publish), a side menu of eight sections with live entry counts (en dash and an alert when a count cannot be read), an Overview opening screen, and below 768 px a bottom bar plus an "All sections" sheet. Signed-out and not-allowed cards unchanged. 21 earlier spec files follow the new layout (locators, labels, exact owner text only), guarded by E2E-23.
Deviations from the spec: "Published." check made exact in owner-publishes-profile; old-backend allow-lists name this feature's guard spec; the sketch's sample post renamed rather than allow-listed.
[auto] decisions: 35 lines tagged [auto] in spec.md, including the run-time rulings: Decision 24 (CDATA feed title), 32 (feed/sitemap polled after Publish), 34 (earlier specs run serially with one retry), 35 (two pre-existing globals.css failures excluded). [human: intent §6, §4]: Decision 33 (preview keeps scrolling wide content), earlier tests updated without weakening.
Feature review: PASS
Findings: nit | note | logged | MenuSheet has an extra "Close menu" button (focus target) not named in Decision 13
Findings: edge-case | note | logged | sheet stays mounted (hidden) with Escape active if the window widens past 768 px; accepted by Decision 28
Findings: pre-existing | note | logged | ACC-16 and retire-firebase E2E-47 fail before this feature (globals.css changed by 7ca4334); excluded by title, not edited
Findings: pre-existing | note | logged | publish-then-view E2E-02 tests race the kept-read renewal (base 1/27 failures, with the shell 0/23); run with one retry
Final verification: npm run build ok; e2e/cms-panel-shell.spec.ts 24 passed, 0 failed, 0 skipped (--workers=1). Earlier specs: 123 + 192 + 195 passed across Tasks 4–6 (serial).
Manual checks pending: None.
Follow-ups: none in scope.
=====================================================================
