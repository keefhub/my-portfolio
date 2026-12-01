# The admin panel works like a real CMS: decomposition

- **Intent:** `docs/requirements/cms-admin-redesign-intent.md`
- **Date:** 2026-11-30

## Restatement

Rebuild the owner-only panel at `/bright-warm-greenhouse/` as a CMS (side menu or bottom bar, entry lists, search, autosave with a leave guard, version history, a not-live count, a visual post editor and date pickers) that works at a desk and at 375 pixels, with no change to what visitors see. This matches intent §1.

## Impact analysis

### Touched modules

| Path | read / write | Why |
| --- | --- | --- |
| `src/app/components/admin/AdminPanel.tsx`, `src/lib/admin/sections.ts`, `src/app/bright-warm-greenhouse/page.tsx` | write | New shell: side menu, bottom bar and menu, top bar with search and Publish, Overview section |
| `src/app/components/admin/ListEditor.tsx`, `ExperienceEditor.tsx`, `ProjectsEditor.tsx`, `CertificationsEditor.tsx`, `TechStackEditor.tsx` | write | List table / cards, drag and move reorder, editor with save bar, autosave, history, month pickers |
| `src/app/components/admin/BlogPostsEditor.tsx`, `PostPreview.tsx` | write | Status filter, calendar date, visual editor with Markdown view, library images, autosave after first Save |
| `src/app/components/admin/ProfileEditor.tsx`, `formParts.tsx` | write | Save state, leave guard, autosave, history |
| `src/app/components/admin/ImageLibrary.tsx`, `src/lib/admin/images.ts`, `imagesClient.ts`, `src/app/api/admin/images/route.ts` | write | Gallery with size, dimensions, usage; drag-and-drop upload |
| `src/app/components/admin/PublishButton.tsx`, `src/lib/admin/publish.ts`, `src/app/api/admin/publish/route.ts` | write | Not-live count, last publish time, failure leaves the count |
| `src/lib/admin/experience.ts`, `src/lib/server/listStore.ts`, `src/lib/server/listSql.ts`, `src/lib/server/publicExperience.ts` | write | Start month, end month, still-there fields; generated year and duration text; public read unchanged |
| `src/lib/server/postStore.ts`, `postSql.ts`, `src/lib/server/profile.ts`, `sql.ts` | write | Record a version on every save; publish-time table |
| `src/lib/server/keptRead.ts`, `src/app/page.tsx`, `src/app/blog/**`, `src/app/rss.xml/route.ts`, `src/app/sitemap.ts` | read | Must not change; guarded by the "public output unchanged" and "no admin code on public pages" tests |
| `src/lib/markdown.ts`, `src/lib/blog/types.ts` (`formatDate`) | read | Posts stay Markdown; UTC date rule |
| `src/app/globals.css` | write | Tokens only; any new panel token has a light and a dark value |
| `package.json` | write | Milkdown packages (approved) |
| `e2e/owner-*.spec.ts` (admin ones), `e2e/retire-*.spec.ts` | write | Selectors updated to the new layout, same behaviour checked (approved, §4) |
| `docs/design/cms-sketch.html` | read | Structure reference |

### New surface

- **Persisted today:** `profile` record, `images` table (id, name, content_type, size, created_at), list tables `experience`, `projects`, `certifications`, `tech_categories` (id, position, data jsonb, updated_at), `blog_posts` (slug, status, data jsonb, updated_at). No "last published" time, no history, no month fields.
- **New storage (approved, §4):** (a) one last-publish time row, written only after a successful Publish; (b) a version table keeping the last 20 saves per entry, post and the profile (owner-only, row security on, no public read); (c) `startMonth`, `endMonth`, `current` keys in each Experience entry's JSON beside the existing `year` and `duration` text (no column change).
- **New routes, all under `/api/admin/*`, owner check first:** history list and restore per kind, a not-live summary, an image usage read. Existing routes gain fields, not paths.
- **New screens and modules:** Overview, entry list tables, search results, history panel, calendar and month pickers (no new library), visual post editor (Milkdown, loaded only in the panel), image gallery.

### Migration risk

- Existing Experience entries have only `year` and `duration` text. They get no `startMonth`, `endMonth` or `current` until saved. The editor pre-fills months from recognisable text and leaves them empty otherwise; the public text is regenerated only when the owner saves and then publishes (intent §5).
- Existing versions: none. History starts empty and fills from the first save after merge.
- The not-live count has no last-publish time before the first Publish after merge: it is treated as "never published" and every entry edited counts as not live; this is shown, not hidden (see Decision 7).
- Existing posts are loaded into Milkdown and serialised back. A post that does not round-trip unchanged must be kept unchanged: saving without edits writes the original Markdown (Decision 12).

### What already covers part of this

- Owner check on every route: `getPanelState()` (`src/lib/auth.ts`), unchanged and reused.
- Reorder with move controls, confirm-delete, list save pattern: `ListEditor.tsx`, `createHttpListStore`, `createListService`; reused, not rebuilt.
- Publish and the kept copy: `/api/admin/publish/` and `keptRead.ts`; extended, not replaced.
- Image upload with type and 5 MB limits, copy address, delete with confirmation: `ImageLibrary.tsx`; extended.
- Post preview (`PostPreview.tsx`) and the shared Markdown pipeline (`src/lib/markdown.ts`).
- `lucide-react` icons and the colour tokens in `globals.css`.

## Slices

| Slug | Title | User goal | Intent lines served | Scenarios (est.) | Depends on | Needs (intent §4) |
| --- | --- | --- | --- | --- | --- | --- |
| `cms-panel-shell` | Side menu, mobile bottom bar and Overview | See every section and its entry count, and move between them at a desk or on a phone | §1, §2.3, §5 (owner only, 375 px, tokens, themes), §6 line 1, 2, 19 (themes), 20 (tests) | 7 | none | updated tests (§4 row 5) |
| `cms-entry-lists` | List tables and cards for every section | Scan all entries with title and key details, filter posts by status, open any entry within three clicks | §2.1, §2.2, §5 (375 px, draft never public), §6 line 3, 5 | 7 | `cms-panel-shell` | updated tests |
| `cms-reorder-entries` | Reorder by dragging or with move controls | Put entries in order by drag, keyboard or phone controls and see it public after Publish | §6 line 6, §5 (no public change before Publish) | 6 | `cms-entry-lists` | updated tests |
| `cms-global-search` | Search every section from the top bar | Type part of a title, see matches from any section, open one | §6 line 4, §2.2 | 5 | `cms-entry-lists` | none |
| `cms-editor-save-state` | Saved / unsaved indicator and leave guard | Know whether an entry is saved, and never lose edits by leaving | §2.5, §5 (leave guard), §6 line 7, 9 | 7 | `cms-entry-lists` | updated tests |
| `cms-autosave` | Autosave of existing entries | Edits to an existing entry, post or the profile save themselves; a failing edit shows its message | §2.4 (autosave), §5, §6 line 8, §8 (first Save, last save wins) | 7 | `cms-editor-save-state` | none |
| `cms-publish-tracking` | Not-live count, overview list and last publish time | See how many saved changes are not yet live and when the last Publish was, also after reload | §2.1, §2.4, §5 (no public change before Publish), §6 line 11, 12 | 7 | `cms-panel-shell`, `cms-entry-lists` | data store (a) |
| `cms-entry-history` | History and restore for entries and posts | Open an entry's last 20 saves and restore one | §2.4, §5 (20 versions, owner only, no public change), §6 line 10 | 8 | `cms-autosave` | data store (b) |
| `cms-profile-history` | History and restore for the profile | Same history and restore for the profile | §2.4, §5, §6 line 10 | 4 | `cms-entry-history` | data store (b) |
| `cms-post-date-calendar` | Calendar for a post's date | Choose a post date from a calendar by mouse or keyboard, same date in any time zone | §2.1, §5 (UTC), §6 line 15 | 6 | `cms-editor-save-state` | none (no library, §8) |
| `cms-experience-months` | Month pickers for Experience | Pick start and end months with "I still work here"; text is generated; existing entries pre-fill or stay as they are | §2.1, §2.4, §5 (public text only after save and Publish, UTC), §6 line 16, 17 | 8 | `cms-post-date-calendar` | data store (c) |
| `cms-post-visual-editor` | Visual editor for post bodies with a Markdown view | Write a post visually; it is stored and rendered as Markdown; an unedited post saves unchanged | §2.4, §5 (stored as Markdown, public unchanged, no admin code on public pages), §6 line 13, 14 | 8 | `cms-autosave` | new dependency (Milkdown) |
| `cms-post-library-images` | Insert library images into a post | Put an image from the library into a post body in the visual editor | §6 line 13 (images from the library) | 4 | `cms-post-visual-editor` | none |
| `cms-image-gallery` | Image gallery with details and drag-and-drop upload | See each image's size, dimensions and where it is used; upload by drag and drop or browse | §6 line 18, §5 (type and size limits kept) | 7 | `cms-panel-shell` | none |

## Run order

Dependency order, earliest first. Rows continue after row 29 of the `CLAUDE.md` order table.

| # | Slug | Why here | Status |
| --- | --- | --- | --- |
| 30 | `cms-panel-shell` | Everything else sits inside the new shell; carries the first layout test update and the 375 px and theme rules | written |
| 31 | `cms-entry-lists` | The list is the way into every editor; search, reorder, save state and tracking all need it | written |
| 32 | `cms-reorder-entries` | Reorder acts on the list rows | written |
| 33 | `cms-global-search` | Opens entries from the list, needs the lists to exist | written |
| 34 | `cms-editor-save-state` | Autosave, the calendar and the visual editor all report through the editor's save bar | written |
| 35 | `cms-autosave` | Needs the save state and leave guard to show and protect what it does | written |
| 36 | `cms-publish-tracking` | Needs the shell's top bar and the lists' edit times; kept ahead of history, which also changes edit times | written |
| 37 | `cms-entry-history` | Every save path, autosave included, must exist before it records versions | written |
| 38 | `cms-profile-history` | Reuses the version table and history panel | written |
| 39 | `cms-post-date-calendar` | Introduces the picker (phone bottom sheet) that the month picker reuses | written |
| 40 | `cms-experience-months` | Reuses the picker; carries the only data shape change (c) | written |
| 41 | `cms-post-visual-editor` | Needs autosave and the save state to behave with the editor; brings the only new dependency | written |
| 42 | `cms-post-library-images` | Needs the editor body to insert into | written |
| 43 | `cms-image-gallery` | Independent of the editors; last because it only needs the shell | written |

## Coverage of the intent

| Intent line (§5 constraint or §6 definition of done) | Slice(s) |
| --- | --- |
| §5 Only the owner sees panel content or uses an admin endpoint | Every slice that adds a route: `cms-publish-tracking`, `cms-entry-history`, `cms-profile-history`, `cms-image-gallery`, `cms-experience-months`; `cms-panel-shell` for the signed-out view |
| §5 Save, autosave, restore never change a public page until Publish | `cms-autosave`, `cms-entry-history`, `cms-profile-history`, `cms-publish-tracking`, `cms-reorder-entries` |
| §5 A draft never appears publicly | `cms-entry-lists` (filter), `cms-autosave` (status kept), `cms-post-visual-editor` |
| §5 No delete without accepted confirmation | `cms-entry-lists` (delete moves to list rows and keeps its confirmation) |
| §5 Leaving with unsaved changes asks first | `cms-editor-save-state` |
| §5 Public output unchanged for unchanged content | `cms-experience-months`, `cms-post-visual-editor`, `cms-reorder-entries`, and the acceptance run |
| §5 Unedited post saves with unchanged rendering | `cms-post-visual-editor` |
| §5 Experience public text changes only on save then Publish | `cms-experience-months` |
| §5 Public pages load no admin, editor or sign-in code | `cms-post-visual-editor` (Milkdown only in the panel), `cms-panel-shell` |
| §5 Posts are Markdown; repo holds no site content | `cms-post-visual-editor`, `cms-post-library-images` |
| §5 At most 20 versions; never readable without sign-in | `cms-entry-history`, `cms-profile-history` |
| §5 No new env variable, service or plan; only Milkdown | Every slice; checked in `cms-post-visual-editor` |
| §5 Colour tokens only, light and dark | Every slice; owned by `cms-panel-shell` |
| §5 Dates in UTC | `cms-post-date-calendar`, `cms-experience-months`, `cms-publish-tracking` (last publish time) |
| §5 375 px, no sideways scroll | Every slice with a screen; owned by `cms-panel-shell` |
| §5 No secret committed or read | Every slice (standing rule) |
| §6.1 Side menu with eight sections and counts | `cms-panel-shell` |
| §6.2 Bottom bar and menu at 375 px | `cms-panel-shell` |
| §6.3 Any entry editor within three clicks | `cms-entry-lists` |
| §6.4 Search by title across sections | `cms-global-search` |
| §6.5 Lists with title, details, post status filter | `cms-entry-lists` |
| §6.6 Reorder by drag and by move controls; public order after Publish | `cms-reorder-entries` |
| §6.7 Saved / unsaved shown | `cms-editor-save-state` |
| §6.8 Autosave; failed check not saved and shows message | `cms-autosave` |
| §6.9 Leave guard; staying keeps edits | `cms-editor-save-state` |
| §6.10 History of 20, restore, oldest dropped, no public change | `cms-entry-history`, `cms-profile-history` |
| §6.11 Not-live count, overview list, last publish time after reload | `cms-publish-tracking` |
| §6.12 Failed Publish says so, count unchanged | `cms-publish-tracking` |
| §6.13 Visual editor with Markdown switch, renders as written | `cms-post-visual-editor`, `cms-post-library-images` |
| §6.14 Existing post saved unedited renders the same | `cms-post-visual-editor` |
| §6.15 Calendar date, same in any time zone | `cms-post-date-calendar` |
| §6.16 Month pickers, still-here switch, limits, generated text | `cms-experience-months` |
| §6.17 Existing Experience pre-fill or empty pickers, text unchanged until saved and published | `cms-experience-months` |
| §6.18 Image gallery details, drag and drop, limits kept | `cms-image-gallery` |
| §6.19 Every screen in light and dark | Every slice; owned by `cms-panel-shell` |
| §6.20 Earlier admin tests still pass, same behaviour | Every slice (updates only selectors, §4 row 5) |

## Decisions

1. [auto] Slice granularity: 14 slices, each an action the owner can perform in the panel, rather than one slice per layer. Why: a shell-only or storage-only slice could not be acted out (decomposer stop rule); each slice here shows its result in the app.
2. [auto] Existing editors are changed in the slice that needs the change, not rebuilt in a "new layout" slice first. Why: avoids a layer-only slice and keeps each pull-request section reviewable.
3. [human: intent §4] Tests of earlier admin features are updated to the new layout by the slice that moves the control, and each updated test checks the same behaviour. None is removed, skipped or weakened.
4. [auto] Image dimensions are read in the browser from the loaded image; no width or height is stored. Why: §4 approves only three additions to the database, and an SVG without intrinsic size shows a dash instead of a number.
5. [auto] "Where an image is used" is computed on the server when the gallery loads, by scanning the stored profile, entries, posts and covers for the image address. Why: no new storage, one owner, a few dozen images.
6. [auto] Entry counts in the menu come from the existing list reads, not a new counts store. Why: simplest option; counts are small.
7. [auto] Before the first Publish after merge there is no last-publish time, so the panel shows "Not published since this update" and counts every entry as not live. Why: the alternative (seeding the time at merge) would hide real unpublished changes.
8. [auto] An entry counts as not live when its `updated_at` is after the last publish time; a restore and a reorder change `updated_at` and so count. Why: matches intent §8 (compare edit times) and a restore does change what Publish would show.
9. [auto] Versions are written on every successful save, manual or autosave, in the same database step as the save, and the 21st removes the oldest. A save whose content equals the latest version adds none. Why: keeps the 20-version window useful and avoids a version per unchanged autosave.
10. [auto] Deleting an entry or post deletes its history; restoring a version rewrites the current content and records a new version. Why: history is bounded and has no reader once the item is gone.
11. [auto] Concurrency: the last save wins; there is no conflict screen. Why: one owner (intent §8).
12. [auto] A post whose Markdown does not survive Milkdown unchanged, such as raw HTML, opens in the Markdown view and the visual view is disabled for it; an unedited visual-view open writes back the original stored text, not a re-serialised copy. Why: intent §5 "saving without edits leaves public rendering unchanged" and §8 note on raw HTML.
13. [auto] The calendar and month pickers are built in house, with keyboard support, and open as a bottom sheet at phone width. Why: intent §8 forbids a new library for them.
14. [auto] Month pickers refuse months after the current UTC month and an end before the start. Generated text uses "Mon YYYY – Mon YYYY" or "Mon YYYY – present", and `year` holds the start year (same format the entries use today). Why: matches the examples in intent §6; "Mon YYYY" uses UTC.
15. [auto] Recognisable existing text means a start and end of the forms already present (a four-digit year with a month-range duration, or a year with "Present"); anything else shows its text and empty pickers. Why: intent §6 line 17 requires a safe fallback; the exact grammar is settled in the spec from the stored entries.
16. [auto] Autosave waits two seconds after the last keystroke. A new entry or post is created only by its first Save; autosave starts after it. Why: [human: intent §2.4, §8] sets the rule; two seconds is the "a couple of seconds" reading.
17. [auto] Leaving guard covers switching section, in-app links, reload and closing the tab, using the browser's own prompt for the last two. Why: the browser allows nothing else for reload and close.
18. [auto] Reorder drag uses pointer and touch events and the existing reorder endpoint; no drag library. Why: §5 allows only Milkdown as a new library.
19. [auto] Search runs in the browser over the lists already loaded for the counts, matching titles case-insensitively. Why: simplest option; one owner, small data; no new endpoint.
20. [auto] Overview lists the not-live items by section and title with a link to each, plus last publish time. Why: §6 line 11 asks for the list.
21. [auto] Posts' status (Draft / Published) is changed in the post editor, as today, not from the list. Why: avoids a second way to publish and keeps the draft rule in one place.
22. [auto] Milkdown packages are loaded with a dynamic import inside the post editor so they are in no public bundle; a test checks the public pages' scripts contain none. Why: §5 "public pages load no admin or editor code".
23. [auto] Slugs are prefixed `cms-` and order rows 30 to 43 continue the table in `CLAUDE.md`; no existing row is moved. Why: decomposer rule.

## Human-only

- Try the panel on your own phone and judge whether editing and publishing there feels comfortable.
- Judge the look against the sketch, `docs/design/cms-sketch.html`.
- Before the first Publish after merging, check that each existing Experience entry's pre-filled months are right.
- Review the decisions the run tagged `[auto]` in the pull request, and merge it.

## Rejected splits

- **A "foundation" slice for the version table, the publish-time table and the new Experience keys.** Dropped: nobody could act it out in the panel; each store is built by the slice that shows it (`cms-publish-tracking`, `cms-entry-history`, `cms-experience-months`).
- **One slice per section for the new layout (Profile, Experience, Projects ...).** Dropped: the five lists share one component, so five slices would repeat the same scenarios.
- **Autosave, save state and leave guard as one slice.** Dropped: about 14 scenarios, and the guard is useful on its own before autosave exists.
- **Versions for entries, posts and profile in one slice.** Split: the profile is a different store and screen, so it sits in its own small slice.
- **Visual editor and library images in one slice.** Split: the first proves the Markdown round trip, the second adds an insert action and can fail separately.

## Open findings

Non-blocking notes from the coverage review (`.run-logs/cms-admin-redesign/discover-review.md`), carried to the pull request:

- `cms-reorder-entries` leaves Posts out of reordering as an `[auto]` decision (posts are shown newest first); the owner should audit it.
- `cms-experience-months` has no scenario of its own for a non-owner being refused; it relies on the owner-only rule the existing admin entry points already enforce.
