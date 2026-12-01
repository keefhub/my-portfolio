# The admin panel works like a real CMS: intent acceptance
- **Intent:** `docs/requirements/cms-admin-redesign-intent.md`
- **Spec:** `e2e/cms-admin-redesign-acceptance.spec.ts`

Intent lines are numbered in the order of intent §5 (hard constraints, `§5.1` to `§5.16`) and §6 (definition of done, `§6.1` to `§6.20`). The tests run against the stand-in database and storage the slices already built into the product for tests; they use no mock seam in production code.

## Coverage
| Intent line | Outcome (one line) | Test id | Kind |
| --- | --- | --- | --- |
| §6.1 | At 1280 px a side menu lists the eight sections with each list section's entry count | E2E-ACC-01 | automated |
| §6.2 | At 375 px the sections are reachable from the bottom bar and the menu, and no screen scrolls sideways | E2E-ACC-02 | automated |
| §6.3 | Every list section's entry editor opens within three clicks, at 1280 px and at 375 px | E2E-ACC-03 | automated |
| §6.4 | Typing part of a title lists the entry whatever its section (draft posts included) and choosing it opens it | E2E-ACC-04 | automated |
| §6.5 | Each list shows its entries with title and key details; Posts show Draft or Published and filter by status | E2E-ACC-05 | automated |
| §6.6 | Dragging reorders, the public order is unchanged until Publish and new after it | E2E-ACC-06 | automated |
| §6.6 | Move up and Move down reorder from the keyboard and with a tap on a phone and the order is stored | E2E-ACC-07 | automated |
| §6.7 | The editor reads Saved, then Unsaved changes after an edit, then Saved once stored | E2E-ACC-08 | automated |
| §6.8 | An existing entry autosaves about two seconds after typing stops; an edit failing a check is not saved and shows its message | E2E-ACC-09 | automated |
| §6.9 | Leaving a dirty editor asks first, staying keeps the edit, a reload raises the browser prompt, leaving drops the edit | E2E-ACC-10 | automated |
| §6.10 | An entry's history lists its last 20 saves, a restore makes one current, the public site waits for Publish, the 21st save drops the oldest | E2E-ACC-11 | automated |
| §6.10 | The profile has the same history and restore | E2E-ACC-12 | automated |
| §6.11 | The count of not-live changes sits next to Publish, the Overview lists them, and after Publish it shows none and the last publish time, after a reload and on another device | E2E-ACC-13 | automated |
| §6.12 | A failed Publish says so and leaves the count and time unchanged, also after a reload | E2E-ACC-14 | automated |
| §6.13 | A post is written visually (heading, bold, italic, list, link, code), shown in a Markdown view, stored as Markdown and rendered on its public page as written | E2E-ACC-15 | automated |
| §6.13 | An image from the library is inserted into a post and appears on the public page after Publish | E2E-ACC-16 | automated |
| §6.14 | An existing post opened, switched between views and saved without edits renders the same on its public page | E2E-ACC-17 | automated |
| §6.15 | The post date is chosen from a calendar by mouse and by keyboard, cannot be typed, and the public page shows the same date in other time zones | E2E-ACC-18 | automated |
| §6.16 | Start and end are chosen as months with the "I still work here" switch; an end before the start and a future month are refused; the public timeline shows the generated text | E2E-ACC-19 | automated |
| §6.17 | An entry with recognisable text opens with months pre-filled; one that is not shows its text and empty pickers; nothing is written on opening | E2E-ACC-20 | automated |
| §6.17 | The public text of an existing entry is unchanged until it is saved and then published | E2E-ACC-21 | automated |
| §6.18 | The images section shows each image's size, pixel dimensions and where it is used, at 1280 px and 375 px | E2E-ACC-22 | automated |
| §6.18 | Uploading by drag and drop or by browsing works at once and a delete asks first | E2E-ACC-23 | automated |
| §6.18 | An SVG shows the pixels it declares and a dash when it declares no size | E2E-ACC-42 | automated |
| §6.18 | The type and 5 MB limits are kept in the panel and by the server | E2E-ACC-24 | automated (negative) |
| §6.19 | Every panel screen keeps readable text in the light and the dark theme | E2E-ACC-25 | automated |
| §6.20 | Every earlier admin spec file is present with its tests and no silencing marker (their pass is the full serial run) | E2E-ACC-26 | automated (static guard) |
| §5.1 | Signed out or as another account nothing is shown and every admin endpoint refuses with no leak and no write | E2E-ACC-27 | automated (negative) |
| §5.2 | A save, an autosave and a restore change no public page, feed or sitemap until Publish | E2E-ACC-28 | automated (negative) |
| §5.3 | A draft never reaches a public page, the feed, the sitemap or the public read; a post made a draft disappears | E2E-ACC-29 | automated (negative) |
| §5.4 | Delete only asks, Cancel leaves the item, only Confirm delete removes it, in every list section | E2E-ACC-30 | automated (negative) |
| §5.4 | An image's delete asks first and Cancel keeps it | E2E-ACC-23 | automated (negative) |
| §5.5 | Every way out of a dirty editor (menu, Cancel, search, overview, phone bar and sheet) asks and staying keeps the edit | E2E-ACC-31 | automated (negative) |
| §5.5 | Reloading a dirty editor raises the browser prompt | E2E-ACC-10 | automated (negative) |
| §5.6 | A tour through every editor without a change and a Publish leaves the landing page, a post page, the feed item and the sitemap addresses as they were before the tour (same build) | E2E-ACC-32 | automated (negative) |
| §5.6 | The public pages, `/rss.xml` and `/sitemap.xml` for unchanged content equal their output before this run began | — | manual: needs a second build of the commit before the run with the same seed content to compare against; the single-build test run cannot observe it |
| §5.7 | Opening a post and saving it without edits leaves its public rendering unchanged | E2E-ACC-17 | automated (negative) |
| §5.8 | An existing Experience entry's public text changes only after save and then Publish | E2E-ACC-21 | automated (negative) |
| §5.9 | The scripts and pages a visitor loads hold no editor, admin or sign-in code, and the editor code loads only in the panel | E2E-ACC-33 | automated (negative) |
| §5.10 | Posts are stored as Markdown (visual edit and API) and the repository holds no post or site content | E2E-ACC-15, E2E-ACC-34 | automated |
| §5.11 | At most 20 versions are kept per post (21st save drops the oldest) | E2E-ACC-11 | automated |
| §5.11 | At most 20 versions are kept for the profile and for a list entry (21 saves each leave 20, the oldest dropped) | E2E-ACC-41 | automated (negative) |
| §5.11 | Versions are refused to a visitor and to another account and appear on no public page | E2E-ACC-38 | automated (negative) |
| §5.12 | No environment variable, service, workflow or build file is added since the start of the run, and Milkdown is the only new library | E2E-ACC-35 | automated (negative) |
| §5.13 | The panel files hold no raw colour value and no `dark:` variant | E2E-ACC-36 | automated (negative) |
| §5.14 | Dates and times in the panel and on the public page are the same UTC day wherever the browser is | E2E-ACC-18, E2E-ACC-39 | automated |
| §5.15 | Every screen, editor, history, calendar and month picker fits in 375 px with long unbroken values | E2E-ACC-40 | automated (negative) |
| §5.15 | The eight section screens fit in 375 px | E2E-ACC-02 | automated |
| §5.16 | No environment file or secret value is tracked in the repository | E2E-ACC-37 | automated (negative) |
| §5.11, §6.10 | The history queries on a real Supabase transaction pooler (the SQL behind versions, the cap of 20 and the restore) | — | manual: the test run uses the stand-in database, which cannot show that the SQL runs on the real pooler |
| §6.10 | The profile history queries on the real pooler | — | manual: stand-in only in the test run |
| §6.11 | The not-live count query (edit times against the last publish time, `publish_state` table) on the real pooler | — | manual: stand-in only in the test run |
| §6.18 | Uploads and image display over real Supabase storage | — | manual: the test run serves stored files from a local stand-in, not real storage |
| §6.9, §5.5 | The leave dialog is announced by a screen reader | — | manual: no automated test can observe a screen reader's speech |
| §7.1 | Try the panel on your own phone and judge whether editing and publishing there feels comfortable | — | manual: human-only item |
| §7.2 | Judge the look against the sketch `docs/design/cms-sketch.html` | — | manual: human-only item |
| §7.3 | Before the first Publish after merging, check that each existing Experience entry's pre-filled months are right | — | manual: human-only item |
| §7.4 | Review the decisions the run tagged `[auto]` in the pull request, and merge it | — | manual: human-only item |

## Test fixes
- E2E-ACC-29: the test chose Posts in the menu while the "Secret draft two" editor was still open; choosing the current section again only keeps it open (cms-panel-shell story, edge-case 4), so the list was never shown and the next Edit click waited until the 150 s timeout. The test now clicks Cancel first. The product is as the story says.
- E2E-ACC-32: the stability poll compared every snapshot to one taken at the start. The server keeps /blog/hello-world/ between tests, so the first snapshot could be an earlier test's kept copy (stale-while-revalidate, renewed by Publish) and the renewed copy never matched it. The test now waits for this test's own copy, then for two consecutive snapshots that agree, and compares the tour against that. The tour-and-Publish comparison itself is unchanged.

## Open findings
- §5.6, comparison with the output before this run: not automated. Reason: it needs a baseline build of the commit before the run, which the single-build acceptance run does not have; recorded as a manual row, and E2E-ACC-32 is titled for what it proves (unchanged across the tour and Publish in the same build).
