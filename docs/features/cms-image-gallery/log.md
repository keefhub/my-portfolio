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
