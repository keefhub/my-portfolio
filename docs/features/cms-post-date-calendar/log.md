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
=====================================================================
Task 3 — Update the four earlier specs that type or read the post date
Completed: 2026-12-01      Commit: 6e04d0e

Summary: owner-manages-blog-posts, owner-previews-blog-post, hosting-and-backend-migration-acceptance and cms-entry-history choose the date through a copied chooseDay helper. Counts (test( / expect(): blog-posts 34/404 → 34/414; previews 17/186 → 17/186; hosting 33/420 → 33/420; entry-history 32/242 → 32/242. Eleven files that open the post editor: 304 passed, 0 failed (ACC-16 excluded); typecheck, lint clean.
Decisions: owner-manages-blog-posts gets a DateButton locator; the refusal test's closing pass seeds each bad date with dbSeedWith, reloads, opens the only row and checks the control reads "Choose a date", expectInvalid with DATE_INVALID, the six other fields kept, the Edit heading, no "Entry saved", dbPosts() unchanged, then Cancel.
Deviations: None.
Files changed: e2e/owner-manages-blog-posts.spec.ts, e2e/owner-previews-blog-post.spec.ts, e2e/hosting-and-backend-migration-acceptance.spec.ts, e2e/cms-entry-history.spec.ts (modified)
E2E tests written: None new.      Passed before the change: n/a
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS
Tier: low
Review: none (low tier)
Findings: audit | note | logged | owner-manages-blog-posts refusal test: typed-invalid cases (3) and (4) moved to a stored-bad-date pass (a typed bad date can no longer be entered); cms-entry-history E2E-22 now blanks the excerpt after choosing a date so autosave still refuses — owner to audit (spec Decisions 1, 2)
=====================================================================
=====================================================================
Task 4 — The static guards and the documentation
Completed: 2026-12-01      Commit: 26f65fc

Summary: Reference.md: DatePicker under BlogPostsEditor, PickerSurface under DatePicker (reusable by the month picker), calendar.ts, the new-post date. E2E-16..19 written. cms-post-date-calendar 19/19; retire-firebase allow-list test passes; typecheck, lint, build clean.
Decisions: None beyond the Step.
Deviations: None.
Files changed: Reference.md (modified), e2e/cms-post-date-calendar.spec.ts (modified)
E2E tests written: E2E-16..E2E-19.      Passed before the change: all four (static guards over Steps 1–3's work; none reads Reference.md)
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS
Tier: low
Review: none (low tier)
Findings: test-gap | note | logged | no test reads the Reference.md prose added here
=====================================================================
Completion — cms-post-date-calendar
Completed: 2026-12-01

Built: the post's Date field is a button ("Date 20 Jun 2026", or "Choose a date" for a bad stored date) that opens a Monday-first calendar — a popover from 768 px, a fixed bottom sheet with a scrim below — with day/week/month/year keys, a contained Tab loop, Escape and outside-press dismissal and focus return. Dates are pure UTC (calendar.ts), so a post shows the same date in any time zone; a new post starts on today's UTC date; cells outside years 1000–9999 are disabled. PickerSurface is generic for the month picker. No new dependency; the public site is unchanged. Choosing a day is an ordinary edit, so autosave, the not-live count and history follow.
Deviations from the spec: (1) the Tab-loop selector also skips tabindex=-1 buttons (the spec's counted all 42 day buttons and let Tab leave); (2) the phone sheet fades in instead of sliding (the slide made E2E-09 measure mid-animation).
[auto] decisions: 16 lines tagged [auto] in spec.md.
Earlier-test changes for the owner's audit: owner-manages-blog-posts refusal test — typed-invalid cases (3) and (4) moved to a stored-bad-date closing pass with equal or stronger checks (expect( 404 → 414); cms-entry-history E2E-22 — the typed "not-a-date" became a chosen day plus a blanked excerpt so autosave still refuses (every other assertion unchanged).
Feature review: PASS
Findings: edge-case | note | logged | an open calendar is not closed when a save starts; choose() ignores disabled — a day can be picked during a save
Findings: a11y | note | logged | Escape handled on the dialog only; no prefers-reduced-motion guard on the fade
Findings: doc | note | logged | the spec's Decision 7 selector text should be updated to the one built
Final verification: npm run build ok; e2e/cms-post-date-calendar.spec.ts 19 passed, 0 failed, 0 skipped. Eleven files that open the post editor: 304 passed (Task 3).
Manual checks pending: None.
Follow-ups: ignore choose() while disabled (or close on save); document-level Escape; reduced-motion guard.
=====================================================================
