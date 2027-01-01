=====================================================================
Task 1 — The size and usage rules, the owner-only usage read and the route branch
Completed: 2026-12-01      Commit: 987989f

Summary: src/lib/admin/imageUsage.ts (usage text "Used in: A; B" / "Not used" / "Usage unavailable"), images.ts gains svgDimensions, formatDimensions and IMAGE_MESSAGES.oneAtATime; src/lib/server/imageUsageStore.ts (server-only; readProfileRecord, the four list tables, readPostRecords(false); matches image ids in the saved JSON; returns section, title, draft only); route.ts GET ?usage=1 after refusal(), inside the existing try/catch; imagesClient loadImageUsage. E2E-01..03 pass; owner-uploads-images 35 pass.
Decisions: explicit readListRecords calls in Promise.all (keeps tuple typing); a post without a title uses its slug.
Deviations: None in production code. The new spec's helper type was renamed ImageRecord → StoredImageFixture (owner-uploads-images E2E-34 forbids the old word anywhere in src or e2e).
Files changed: src/lib/admin/imageUsage.ts, src/lib/server/imageUsageStore.ts (added), src/lib/admin/images.ts, imagesClient.ts, src/app/api/admin/images/route.ts (modified), e2e/cms-image-gallery.spec.ts (added)
E2E tests written: E2E-01..E2E-03.      Passed before the change: E2E-03 (the owner check already refused every sender)
Manual checks pending: None.

Attempts: 2
Auto-revisions: None.
Mechanical gate: PASS
Tier: high (spec Risk: high; large diff, 195 non-test lines)
Review: PASS (pipeline-risk-reviewer) — no content beyond titles leaks; drafts flagged; fixed 503 body
Findings: perf | note | carried to Step 2 | svgDimensions regexes are quadratic on hostile markup — cap the text read (e.g. first 4 KB) before calling it
=====================================================================
=====================================================================
Task 2 — Gallery cards, drop area and Browse
Completed: 2026-12-01      Commit: 2f6eb1c

Summary: ImageLibrary.tsx (GalleryCard per image with its own dimension state; SVG read through a stream capped at 4096 bytes and aborted on unmount, text only to svgDimensions; usage text; drop area role=group "Drop area", dragleave cleared only when relatedTarget is null or outside; window-level cancelling of file drags only; Browse a real button disabled while busy; upload at once on choose/drop with a ref busy flag set before any await; validateImageFile unchanged; readSeq drops stale list/usage replies), imageGallery.module.css (tokens). Earlier-spec edits (Decision 13 a, b): owner-uploads-images helpers (clickUpload → empty drop; busy test's dblclick → two drops after setInputFiles), hosting Upload clicks removed and the non-owner check looks for Browse; titles and counts unchanged (35/443, 33/423). E2E-04..13, 16, 17 pass; owner-uploads-images 35/35; hosting 36/36 (ACC-16 excluded).
Decisions: the mount load runs via Promise.resolve().then(load) (a direct call trips set-state-in-effect); the field is cleared after each choice.
Deviations: None.
Files changed: src/app/components/admin/ImageLibrary.tsx (modified), imageGallery.module.css (added), e2e/cms-image-gallery.spec.ts, e2e/owner-uploads-images.spec.ts, e2e/hosting-and-backend-migration-acceptance.spec.ts (modified)
E2E tests written: E2E-04..E2E-13, E2E-16, E2E-17.      Passed before the change: E2E-17 (copy address and confirmed delete already worked)
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS
Tier: high (large diff, 479 non-test lines)
Review: PASS (pipeline-risk-reviewer)
Findings: flaky | note | logged | E2E-10 timed out once waiting for the file chooser after Enter on Browse; passed alone and on re-run; Browse wiring reviewed as sound (likely environment timing)
Findings: vacuous-test | note | logged | E2E-13's second drop arrives after the first request is held, so it does not prove the same-tick ref guard (the busy check itself is proven)
Findings: edge-case | note | logged | an SVG whose <svg> tag starts after 4 KB of preamble, or served without CORS, shows "—"
Findings: nit | note | logged | two lines in the hosting spec left over-indented after the Upload clicks were removed
=====================================================================
=====================================================================
Task 3 — The count beside "Images"
Completed: 2026-12-01      Commit: a15b1e5

Summary: counts.ts/sections.ts (hasMenuCount for the images row), PanelNav.tsx (count beside Images in the side menu and sheet), AdminPanel.tsx (mount-only images read with an alive flag; the Images screen's report merged through an imageReported ref; one shownCounts passed to SideMenu, MenuSheet and Overview; only AdminPanel builds { phase: "ready", counts }). Earlier specs: T_OWNER in hosting and sign-in gains the count; cms-panel-shell seededRows ends with Images0. E2E-14, E2E-15 pass; owner-uploads-images 35; hosting 36 (ACC-16 excluded); sign-in 33; panel-shell 24; owner-manages-certifications + -tech-stack 68 (twice, unedited).
Decisions: Decision 13 (e) was not applied — the image picker exists only in an open editor, so waiting for it in openLoaded timed out (6 tests); with the helpers left exactly as at HEAD both files pass 68/68 on two runs, so they need no edit.
Deviations: as above (orchestrator ruling: revert the two openLoaded edits).
Files changed: src/lib/admin/counts.ts, src/lib/admin/sections.ts, src/app/components/admin/PanelNav.tsx, src/app/components/admin/AdminPanel.tsx (modified), e2e/cms-image-gallery.spec.ts, e2e/hosting-and-backend-migration-acceptance.spec.ts, e2e/owner-google-sign-in.spec.ts, e2e/cms-panel-shell.spec.ts (modified)
E2E tests written: E2E-14, E2E-15.      Passed before the change: none
Manual checks pending: None.

Attempts: 2
Auto-revisions: None (the openLoaded edit was the orchestrator's own [auto] ruling, withdrawn).
Mechanical gate: PASS (warnings: MANIFEST owner-manages-certifications and -tech-stack untouched — cleared, they pass unchanged 68/68 twice)
Tier: low
Review: none (low tier)
Findings: risk | note | logged | the certifications/tech-stack openLoaded helpers' first-images-response wait may now resolve on the panel's count read; both files passed 68/68 on two runs, but a future flake there points here
=====================================================================
=====================================================================
Task 4 — Document the gallery, guard it
Completed: 2026-12-01      Commit: c9f3c88

Summary: Reference.md ImageLibrary entry rewritten as prose (cards, Drop area and Browse, ?usage=1 through imageUsageStore.ts over imageUsage.ts, menu count); CLAUDE.md /api/admin/images/ row gains "; GET ?usage=1 answers where each image is used (owner-only, read-only)" (row start unchanged). E2E-18, E2E-19 written. Runs: cms-image-gallery 19/19; owner-uploads-images 35; hosting 36 (ACC-16 excluded); sign-in 33; panel-shell 24; certifications + tech-stack 68; save-state + publish-tracking + post-library-images 72 + 1 flaky; typecheck, lint, build clean. No ALLOWED_PUBLIC_PATHS edit needed; no earlier spec edited.
Decisions: E2E-18 part (4) checks that src/lib/admin/imageUsage.ts exists instead of expecting git grep to list it (a module never names itself) — [auto], spec v0.2.1 Decision 16.
Deviations: None.
Files changed: Reference.md, CLAUDE.md (modified), e2e/cms-image-gallery.spec.ts (modified)
E2E tests written: E2E-18, E2E-19.      Passed before the change: E2E-19 (public pages already free of admin code)
Manual checks pending: None.

Attempts: 2
Auto-revisions: one — the gate read another spec's E2E-64 named in Step 4 as this spec's id; Step 4 now names other specs' tests by file and subject (spec v0.2.1).
Mechanical gate: FAIL (E2E-64 named) then PASS
Tier: low
Review: none (low tier)
Findings: flaky | note | logged | one test among save-state/publish-tracking/post-library-images passed on retry
=====================================================================
Completion — cms-image-gallery
Completed: 2026-12-01

Built: the image library is a gallery. Each card shows the file size, the dimensions (from the loaded image; SVG from its declared size, read capped at 4 KB) and where the image is used — profile, entries and posts, drafts flagged — through an owner-only, read-only GET /api/admin/images/?usage=1 that returns titles only. A file dropped on the drop area or chosen with Browse uploads at once, one at a time, with the same type and size limits; the Upload button is retired. The side menu and phone sheet show the image count. No new dependency, route file, table or stored field; the public site is unchanged.
Deviations from the spec: Decision 13(e) (the certifications and tech-stack openLoaded edit) was withdrawn by the orchestrator — the image picker exists only in an open editor; both files are unchanged and pass 68/68 twice. A post with no title shows its slug in the usage text where Decision 5 says "Untitled".
[auto] decisions: 17 lines tagged [auto] in spec.md.
Earlier-test changes for the owner's audit: owner-uploads-images — clickUpload became an empty drop (same "Choose an image first." refusal), the busy test's double click became two drops while busy (same one-request guarantee); hosting-and-backend-migration-acceptance — the Upload clicks removed and the non-owner check looks for Browse; T_OWNER in hosting and owner-google-sign-in and cms-panel-shell seededRows gain the image count. Titles and expect( counts unchanged or higher.
Feature review: PASS
Findings: conformance | note | logged | usage text shows a post's slug when it has no title (Decision 5 says "Untitled")
Findings: doc | note | logged | spec Decision 13(e) is withdrawn; the risk that the certifications/tech-stack openLoaded wait resolves on the panel's count read is logged
Findings: nit | note | logged | two over-indented lines in the hosting spec
Findings: edge-case | note | logged | an SVG whose <svg> tag starts after 4 KB of preamble, or served without CORS, shows "—"
Findings: vacuous-test | note | logged | E2E-13 does not prove the same-tick busy guard (the busy check itself is proven)
Findings: flaky | note | logged | E2E-10 (Enter on Browse) timed out once; passed alone and on re-run
Final verification: npm run build ok; e2e/cms-image-gallery.spec.ts 19 passed, 0 failed, 0 skipped. Earlier specs (Task 4): owner-uploads-images 35, hosting 36, sign-in 33, panel-shell 24, certifications + tech-stack 68, save-state + publish-tracking + post-library-images 73 (one on retry).
Manual checks pending: SVG dimensions against the real Supabase storage (CORS) — open question 2, falls back to "—".
Follow-ups: decide "Untitled" vs slug; re-indent the hosting lines.
=====================================================================
