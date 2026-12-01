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
