=====================================================================
Task 1 — Shared list messages and the per-section cell texts
Completed: 2026-11-30      Commit: 049618c

Summary: Pure additions to six admin lib files: shared list messages and NONE_TEXT, per-section cell text helpers (experience year, project description/tech, certification badge/link, tech count, post date/slug), "New post" add label and the Experience empty sentence.
Decisions: NONE_TEXT imported by projects/certifications from ./list (type-only imports there, no cycle); description/link helpers return the saved value untouched when non-empty, trimming only for the emptiness check; blogPostLines rebuilt from the new helpers with identical output.
Deviations: None.
Files changed: src/lib/admin/list.ts, experience.ts, projects.ts, certifications.ts, techstack.ts, blogposts.ts (all modified)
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
Task 2 — The table, the cards, the row delete and the Experience and Projects lists
Completed: 2026-11-30      Commit: eb67734

Summary: ListEditor renders a real table (cards below 768 px) with per-section columns, a row header and an Actions cell; delete only through the inline "Confirm delete"; Experience and Projects get their columns.
Decisions: Actions cell holds a flex div for buttons plus a separate confirm group; unused itemStyle/listStyle removed; Experience empty text from EXPERIENCE_MESSAGES.emptyList; without `columns` a single "Entry" column shows label plus rowDetails.
Deviations: None.
Files changed: src/app/components/admin/ListEditor.tsx (modified), src/app/components/admin/entryList.module.css (created), src/app/components/admin/ExperienceEditor.tsx (modified), src/app/components/admin/ProjectsEditor.tsx (modified), Reference.md (modified, orchestrator doc update after the gate)
E2E tests written: E2E-01, 07, 08, 09, 10, 11, 12, 13, 15, 20, 22      Passed before the change: E2E-22 (guard)
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: none)
Tier: high (large-diff, test-passed-before-change)
Review: risk reviewer PASS (review 1)
Findings: nit | note | logged | `.secondary` CSS class unused until Step 3
=====================================================================
=====================================================================
Task 3 — The Certifications, Tech stack and Posts lists, and the status filter
Completed: 2026-11-30      Commit: 2d89783

Summary: Remaining sections get their table columns; Posts gain status badges and a view-only All/Published/Draft filter with a no-match state; the one-column fallback and rowDetails are gone.
Decisions: pressed filter style inline over buttonStyle; rendered choice forced to "all" with no entries, stored choice not reset; Move visibility uses the index among shown rows; TECH_MESSAGES.noItems no longer used, still exported.
Deviations: None.
Files changed: src/app/components/admin/ListEditor.tsx, entryList.module.css, CertificationsEditor.tsx, TechStackEditor.tsx, BlogPostsEditor.tsx (all modified)
E2E tests written: E2E-02, 03, 04, 05, 06, 14, 16, 17, 18, 19, 21, 23, 25      Passed before the change: E2E-06, E2E-19 (already held after Step 2)
Manual checks pending: None.

Attempts: 1
Auto-revisions: None. The orchestrator returned the locked test to its author once: E2E-03 now polls /sitemap.xml after Publish (Decision 23); same assertions.
Mechanical gate: PASS (warnings: none)
Tier: high (large-diff, test-passed-before-change)
Review: risk reviewer PASS (review 1)
Findings: edge-case | note | logged | an open delete question stays pending (hidden) across a filter change; no data touched; optional setConfirming(null) on filter clicks
Findings: nit | note | logged | unused `fs2` alias in E2E-25
=====================================================================
=====================================================================
Task 4 — Update the Experience, Projects and Certifications specs
Completed: 2026-11-30      Commit: 5774700

Summary: Six earlier specs follow the table (Decision 21 mapping): 141 tests pass serially with one retry, equal to baseline, 0 skipped.
Decisions: Experience row labels are the title alone (the delete question still uses "title at company"); certification cells read without their old prefixes; a toHaveCount(1) wait before a read-after-reload in certifications E2E-16.
Deviations: theme checks expect --surface (not --surface-alt) and the certification link cell --foreground, per Decision 17; certifications E2E-32 static needles now look for the column headers. The implementer's one-line edit to hosting-and-backend-migration-acceptance.spec.ts was reverted by the orchestrator (outside this Step; Step 6 owns it).
Files changed: e2e/owner-manages-experience.spec.ts, owner-manages-projects.spec.ts, owner-manages-certifications.spec.ts, owner-publishes-experience.spec.ts, owner-publishes-projects.spec.ts, owner-publishes-certifications.spec.ts (all modified)
E2E tests written: None new.      Passed before the change: n/a
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: none)
Tier: high (implementer-deviation)
Review: risk reviewer PASS (review 1) — judged all three deviations not weakened
Findings: nit | note | logged | stale local name `surfaceAlt` now holds the --surface probe
=====================================================================
=====================================================================
Task 5 — Update the Tech stack, Posts, Preview, Images and shell specs
Completed: 2026-11-30      Commit: 81ff70a

Summary: Four earlier specs follow the table; 166 tests across six files pass serially with one retry, equal to baseline, 0 skipped. owner-publishes-blog-posts and owner-uploads-images needed no edit.
Decisions: Test-only Step with one guard row; the test author's edits were gated directly. Tech stack "No items" reads as the Items cell "0 items"; post Date and Status read from their cells without prefixes.
Deviations: None.
Files changed: e2e/owner-manages-tech-stack.spec.ts, owner-manages-blog-posts.spec.ts, owner-previews-blog-post.spec.ts, cms-panel-shell.spec.ts (all modified)
E2E tests written: None new.      Passed before the change: n/a
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: MANIFEST two listed specs untouched — cleared, they needed no edit)
Tier: low
Review: none (low tier)
Findings: None.
=====================================================================
=====================================================================
Task 6 — Update the remaining specs and add the guard
Completed: 2026-11-30      Commit: 0f3ae3e

Summary: Hosting acceptance spec follows the table (Decision 21 mapping); E2E-24 guards that no earlier spec lost or skipped a test. 229 earlier tests pass serially with one retry, three pre-existing failures excluded by title.
Decisions: e2e/cms-entry-lists.spec.ts added to the ACC-20 and retire-firebase E2E-64 allow-lists (its guard names retire-firebase.spec.ts); Experience created/changed texts are the title alone (row header no longer carries the company; company still checked through the field).
Deviations: listed count 230 not the spec's 226 (recomputed from --list).
Files changed: e2e/cms-entry-lists.spec.ts (modified, E2E-24), e2e/hosting-and-backend-migration-acceptance.spec.ts (modified), e2e/retire-firebase.spec.ts (modified)
E2E tests written: E2E-24      Passed before the change: E2E-24 (guard)
Manual checks pending: None.

Attempts: 1
Auto-revisions: Orchestrator ruling: site-smoke E2E-01 fails at 14c5346 before this redesign (empty landing page with no published profile) — excluded by title, not edited (Decision 30).
Mechanical gate: PASS (warnings: MANIFEST nine listed specs untouched — cleared, they needed no edit)
Tier: high (implementer-deviation, test-passed-before-change)
Review: risk reviewer PASS (review 1)
Findings: pre-existing | note | logged | site-smoke E2E-01 fails before this run; carried to the PR
Findings: flaky | note | logged | hosting E2E-ACC-35 failed once, passed on retry
=====================================================================
=====================================================================
Completion — cms-entry-lists
Completed: 2026-11-30

Built: every list section is a table (cards below 768 px) with per-section columns, a row header and an Actions cell (Edit, Move up/down, Delete with inline "Confirm delete"); Posts show Draft/Published badges and a view-only All/Published/Draft filter with a no-match state and "Show all posts"; "New post" add label; Experience has its own empty sentence. 23 earlier spec files follow the tables (Decision 21 mapping), guarded by E2E-24.
Deviations from the spec: earlier theme checks expect --surface and the certification link cell --foreground (Decision 17); certifications E2E-32 needles look for column headers; Reference.md's ListEditor description was updated by the orchestrator (do-this docs rule for a changed component; spec Decision 25 said no doc edits).
[auto] decisions: 22 lines tagged [auto] in spec.md, including run-time Decision 30 (site-smoke E2E-01 excluded as pre-existing). [human: intent §4]: earlier tests updated without weakening.
Feature review: PASS
Findings: edge-case | note | logged | stored filter choice is not reset when the list empties, so after deleting the last draft (no other posts) and adding a published post the list opens on "No draft posts."; optional setChoiceId("all") on empty
Findings: edge-case | note | logged | an open delete question stays pending (hidden) across a filter change; no data touched
Findings: nit | note | logged | check `.secondary` CSS class is used
Findings: pre-existing | note | logged | site-smoke E2E-01 fails at 14c5346 (empty landing page without a published profile)
Findings: flaky | note | logged | hosting E2E-ACC-35 failed once, passed on retry
Final verification: npm run build ok; e2e/cms-entry-lists.spec.ts 25 passed, 0 failed, 0 skipped. Earlier specs: 141 + 166 + 229 passed (serial, one retry, three pre-existing failures excluded).
Manual checks pending: None.
Follow-ups: the two edge cases above, if the owner wants them.
=====================================================================
