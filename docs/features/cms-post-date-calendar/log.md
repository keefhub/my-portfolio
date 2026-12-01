=====================================================================
Task 1 — The pure UTC calendar module and the new-post date
Completed: 2026-12-01      Commit: 77e641d

Summary: src/lib/admin/calendar.ts (no imports; Date.UTC/getUTC* only; isDayText, todayUtc, shiftDay/Month/Year with clamping and 1000–9999 bounds, monthCells Monday-first 42 cells); blogposts.ts gains newBlogPost(now?) and isRealDate delegates to isDayText (DATE_SHAPE removed); emptyBlogPost and blogPostShape unchanged. E2E-01, E2E-02 pass.
Decisions: private helpers pad, isLeapYear, daysInMonth, partsOf, textOf; shiftMonth by month index with day clamping.
Deviations: None.
Files changed: src/lib/admin/calendar.ts (added), src/lib/admin/blogposts.ts (modified), e2e/cms-post-date-calendar.spec.ts (added)
E2E tests written: E2E-01, E2E-02.      Passed before the change: none
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS
Tier: high (spec Risk: high)
Review: PASS (pipeline-risk-reviewer) — isRealDate accepts and refuses exactly what the old rule did
Findings: edge-case | note | carried to Step 2 | monthCells at the extremes yields cells outside 1000–9999 ("10000-01-0x", "0999-12-xx"); the picker must disable those cells or make choosing them a no-op
=====================================================================
=====================================================================
Task 2 — The generic surface, the date picker and the editor field
Completed: 2026-12-01      Commit: f00a7a9

Summary: PickerSurface.tsx (generic dialog: scrim on phones, Tab loop, Escape, outside press; imports only react, lucide-react, the CSS module), DatePicker.tsx (month grid, keys, aria-current/aria-pressed, live month title, cells outside 1000–9999 disabled), picker.module.css (tokens only), BlogPostsEditor date field as a button (disabled while saving; emptyContent () => newBlogPost()). E2E-03..15 pass.
Decisions: focus after open or a key runs through a ref flag plus a render effect; DatePicker imports calendar.ts relatively.
Deviations: (1) the Tab-loop selector also skips tabindex=-1 buttons — the spec's selector counted all 42 day buttons and Tab left the dialog (E2E-14); five stops as Decision 7 intends. (2) the phone sheet fades in (opacity) instead of sliding — the slide made E2E-09 measure the sheet mid-animation; still fixed to the bottom with the scrim.
Files changed: src/app/components/admin/PickerSurface.tsx, DatePicker.tsx, picker.module.css (added), src/app/components/admin/BlogPostsEditor.tsx (modified), e2e/cms-post-date-calendar.spec.ts (modified)
E2E tests written: E2E-03..E2E-15.      Passed before the change: none
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: DOC-DESIGN DatePicker and PickerSurface not yet in Reference.md — answered: Step 4 adds them)
Tier: high (large diff, 476 non-test lines)
Review: PASS (pipeline-risk-reviewer)
Findings: edge-case | note | logged | an open calendar is not closed when a save starts; a day can still be chosen during the save — close it when disabled turns true or ignore choose while disabled
Findings: a11y | note | logged | Escape is handled on the dialog only; a document listener would cover focus outside it
Findings: a11y | note | logged | no prefers-reduced-motion guard on the 0.2 s fade
Expected: four earlier specs (owner-manages-blog-posts, owner-previews-blog-post, hosting-and-backend-migration-acceptance, cms-entry-history) fail on the date field until Step 3
=====================================================================
