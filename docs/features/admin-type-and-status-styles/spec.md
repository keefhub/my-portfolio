# Shared Type, Button Kinds And Status Styles In The Admin Panel — Feature Specification

> Story: [story.md](story.md). Impact: [impact.md](impact.md). Design: docs/requirements/admin-panel-redesign-design.md (slice `admin-type-and-status-styles`).
> Version 2 · 2026-12-20

## 1. Scenarios

| Scenario (story.md) | Test rows |
| --- | --- |
| Owner sees a page title that stands out on each screen | E2E-01, E2E-02, E2E-19 |
| Owner can tell Publish apart from the quieter buttons | E2E-03, E2E-04 |
| Owner reads an error message in the light theme | E2E-05, E2E-13, E2E-14, E2E-15, E2E-16, E2E-17, E2E-18 |
| Owner reads the same error message in the dark theme | E2E-06, E2E-07 |
| Owner can tell a failed Publish without relying on colour | E2E-08, E2E-09 |
| Typed text survives a failed save | E2E-10 |
| The public site and the sign-in card look as before | E2E-11, E2E-12 |

## 2. Decisions

- D1 — Intent §5 and §3 and the design's Boundaries B1–B14 bind the slice; it adds no route, table, setting, dependency, public file or palette change. [human: intent §5]
- D2 — The three status colours are red, orange and green (`--status-danger`, `--status-warning`, `--status-success`); only red is used here, the other two are defined for later slices. [human: intent §6]
- D3 — Final values, not to be adjusted: light danger `#b42318`, warning `#b54708`, success `#067647`; dark danger `#ff9b92`, warning `#fdb022`, success `#75e0a7`. If a contrast in D6 fails with them, the Step stops (its Stop-if) and the spec is revised. [auto]
- D4 — The type scale is the proposal's: page title 1.625rem / 650, card title 1.0625rem / 600, area title 0.9375rem / 600, body 1rem / 400, written at zero specificity (`:where([data-admin-shell]) …`) so a component's own rule wins. The page title is the one `h2` that is not inside a `nav`; the card or column title is the `h3`, the area title the `h4`; no `h1` rule is added (the top bar's "Admin" `h1` stays). The menu group headings (`PanelNav.tsx:37`, one `h2` per group inside `nav[aria-label="Admin sections"]`, repeated in the phone sheet) are not page titles: they keep 13px / 600 through `.menuGroupHeading` in `panel.module.css`, whose own rule beats the scale. The `h2` of `SaveIndicator.tsx:33` and of `ImageLibrary.tsx:387` are page titles; their inline style keeps only margin and colour. A component rule that sets a heading's own size or weight (`.heading` in `subscriptions.module.css`, the card and group heading rules of `panel.module.css`, `taskBoard.module.css`, `entryList.module.css`, `notes.module.css`) loses that declaration so the scale applies. [auto]
- D5 — `data-admin-shell="true"` goes on the owner shell's `<section data-admin-root>` only; the sign-in `main` (which also has `data-admin-root`) never gets it, so the sign-in card keeps its colours, font and its two messages' own look. [auto]
- D6 — Contrast is the WCAG relative-luminance ratio of the rendered text's computed colour against its computed background (the error tint, or the nearest opaque ancestor), at least 4.5 : 1, in each theme and again right after a theme switch; no transition animates `color` or `background-color`. [human: intent §5]
- D7 — Four button kinds in one table: `primary` (`--foreground` background, `--background` text, weight 600, 1px solid `--foreground` border, padding 0.5rem 1rem, radius 0.5rem), `secondary` (today's look; `buttonStyle` becomes the same object as `BUTTON_KINDS.secondary`, so the 46 importing files need no edit), `quiet` (no fill, no border, 44px target), `addRow` (full width, 1px dashed `--border`, padding 0.75rem, radius 0.5rem; no user yet). Publish takes `primary`; the theme control (the button with `styles.themeToggle` in `AdminPanel.tsx`) takes `quiet`; every other existing button stays `secondary`. `ThemeProvider.tsx` is not touched. [auto]
- D8 — "Publish is the one ink-filled button" is asserted for the top bar only; each form's Save and a page's create button become ink in later slices. [human: intent §6]
- D9 — Under `:where([data-admin-shell])`, on every `button`: a hover tint (`background-image` of a `linear-gradient` of `color-mix(in srgb, var(--foreground) 6%, transparent)` twice), a press (`transform: translateY(1px)` on `:active`), and `:focus-visible { outline: 2px solid var(--accent-primary); outline-offset: 2px }`; a rule that already removes an outline is changed. [auto]
- D10 — Every existing `role="alert"` message in the admin components renders through `ErrorMessage` with its words unchanged; the sign-in card's two messages in `AdminPanel.tsx` stay. `ErrorMessage` sets `data-variant="error"`, the stable selector tests use (a CSS-module class name is hashed). Old looks are removed once unused: `errorStyle` (a shared export of `formParts.tsx`, imported by 14 files), the local `failureStyle` const of `TaskBoard.tsx` (spread from `errorStyle`, used by two alerts there), the inline error styles, and the classes `.alert` (`panel.module.css`, `searchBar.module.css`), `.pickerNote`, `.tagAlert`, `.checklistAlert`, `.noteAlert`, `.timeAlert`, `.fieldAlert`, `.tagChoiceAlert`, `.linkError`, `.error` (`imagePicker.module.css`). `Notice kind="alert"` and `FieldError` render through `ErrorMessage`. The move is split over Steps 2 and 4 to 8 by screen; `errorStyle` and its `Message` type in `PublishButton.tsx` go in Step 8. [auto]
- D11 — The story's "Publish failed" is the failure message that exists today (`PUBLISH_MESSAGES.failed`; `refused` is treated the same); its words do not change. It renders as `<StatusLabel kind="failed" live="alert">`: alert icon, the words, the red token. "Publishing…" and "Published. …" stay plain muted text. [auto]
- D12 — Earlier specs assert an alert's colour equals `--accent-secondary-ink`, and that no button of the owner panel has the `--surface-alt` fill; these describe the look this story replaces. The newer story wins; only these assertions are amended, each in the Step that makes it true: in the "follows the theme tokens" test of each of `owner-edits-profile` (E2E-27, "styled from the theme tokens"), `owner-manages-blog-posts` (E2E-30), `owner-manages-certifications` (E2E-29), `owner-manages-experience` (E2E-26), `owner-manages-projects` (E2E-27), `owner-manages-tech-stack` (E2E-29) and `owner-uploads-images` (E2E-29) the alert's expected colour becomes `--status-danger`; in `E2E-ACC-37` of `hosting-and-backend-migration-acceptance` the button check (line 2349) skips the theme control (Step 1) and the alert check (line 2348) expects `--status-danger` (Step 8). The `accent-secondary-ink` matches in `blog-featured-and-readable-posts.spec.ts:893` and `golden-pothos-site-frame.spec.ts` are palette and docs checks, not admin alerts: untouched. [auto]
- D13 — An error or status wraps inside its container (`overflow-wrap: anywhere`, `min-width: 0`); no sideways scroll at 375 px (E2E-18, and `cms-panel-shell` in Step 1's Verify). [auto]
- D14 — A failed save keeps typed text and leaves Save pressable because no save logic changes; only how the message is drawn changes. [auto]

## 3. Contract

### Shared pieces
- `src/app/globals.css`: `--status-danger`, `--status-warning`, `--status-success` declared only in `html:has([data-admin-root])` and `html[data-theme="dark"]:has([data-admin-root])` (B4, B5); the type scale and interaction layer under `:where([data-admin-shell])` (D4, D9). No other token or rule changes.
- `src/app/components/admin/controls.module.css` (add; imported only by `formParts.tsx` and `StatusLabel.tsx`, B6): `.error` (text `--status-danger`, weight 600, background `color-mix(in srgb, var(--status-danger) 8%, var(--surface))`, 3px `--status-danger` left border, padding, `overflow-wrap: anywhere`, `min-width: 0`), `.status` with `[data-tone="danger" | "warning" | "success"]` (weight 700, icon and words in one wrapping line). Tokens only.
- `src/app/components/admin/formParts.tsx` (change): `ButtonKind = "primary" | "secondary" | "quiet" | "addRow"`; `BUTTON_KINDS: Record<ButtonKind, React.CSSProperties>`; `buttonProps(kind): { style: React.CSSProperties; "data-variant": ButtonKind }`; `ErrorMessage(props: { text: string; id?: string }): React.JSX.Element` rendering `<p role="alert" id={id} data-variant="error" className={controls.error}>`. The ink fill is written here only (B8). Must not import `@/lib/server/` or a store.
- `src/app/components/admin/StatusLabel.tsx` (add): `StatusKind = "failed"`; `StatusTone = "danger" | "warning" | "success"`; `STATUS_LOOKS: Record<StatusKind, { tone: StatusTone; icon: LucideIcon }>` (`failed`: danger, `TriangleAlert`); `StatusLabel(props: { kind: StatusKind; text: string; live?: "alert" | "status" }): React.JSX.Element`. The icon is `aria-hidden`; the element has `data-tone` and, from `live`, a `role`. It is the only admin file importing an alert icon (B7) and holds no wording.

### Visible text
Unchanged everywhere. Publish keeps "Publish"; its failure reads `PUBLISH_MESSAGES.failed` ("The site could not be published because the database could not be reached. Try again later.") or `PUBLISH_MESSAGES.refused`.

### Must not
No route, table, setting, dependency or migration; no change to a public page, `src/lib/server/`, the sign-in card, the font or any palette token beyond the three additions; no `dark:` variant; no raw colour in a component; no component writes the ink fill or a red itself.

## 4. Test rows

All in `e2e/admin-type-and-status-styles.spec.ts`, signed in as the owner through the stand-in sign-in the other panel specs use. A failed save is forced with `page.route` answering 500 to the section's own request. Colours are resolved through a probe element as the older specs do (`probe`).

| ID | Scenario | Method | Start | Action | Expected |
| --- | --- | --- | --- | --- | --- |
| E2E-01 | Owner sees a page title that stands out | e2e | 1440 px, light theme | Open Overview, Tasks, Subscriptions, Knowledge base, Experience in turn | On each screen exactly one `h2` outside any `nav` is the page title with that screen's name, computed font-size 26px and weight 650, larger and heavier than the shell root `[data-admin-shell]` (16px, 400) |
| E2E-02 | Owner sees a page title that stands out | e2e | Overview, 1440 px, one task created through the tasks route | Read the card title `h3` "My tasks" and the first group heading `h4` inside it | `h3` is 17px weight 600; `h4` is 15px weight 600; both heavier than 400 and smaller than 26px |
| E2E-03 | Owner can tell Publish apart | e2e | Overview, light then dark theme | Read the computed background of every button in the top bar `header` | "Publish" has the `--foreground` colour as background and `--background` as text colour; no other header button has that background; the theme control has a transparent background and no border |
| E2E-04 | Owner can tell Publish apart | e2e | Tasks, any column, 1440 px | Press the column's "Rename"; read "Rename" and "Cancel"; Tab to Publish, the theme control and "Rename" | "Rename" and "Cancel" backgrounds are not the `--foreground` colour; each keyboard-focused button has computed `outline-style: solid` and `outline-width` of at least 2px |
| E2E-05 | Owner reads an error message in the light theme | e2e | Light theme, Profile editor, `PUT` answers 500 | Change Headline, press Save | The alert is `[role=alert][data-variant="error"]` reading "The profile could not be saved. Try again, and check that you are signed in as the owner."; its text colour equals the resolved light `--status-danger`, its background equals the resolved `color-mix(in srgb, var(--status-danger) 8%, var(--surface))`, its left border is 3px of `--status-danger`; contrast is at least 4.5 : 1 |
| E2E-06 | Owner reads the same error in the dark theme | e2e | Dark theme, same failure | Same | Same words and shape; text colour equals the resolved dark `--status-danger`, which differs from the light value; contrast at least 4.5 : 1 |
| E2E-07 | Owner reads the same error in the dark theme | e2e | Light theme, the E2E-05 message showing | Press the theme control; read the colours at once and again 500 ms later | Both readings equal the dark values of E2E-06 and contrast is at least 4.5 : 1 in both |
| E2E-08 | Owner can tell a failed Publish | e2e | Light then dark theme, `POST /api/admin/publish/` answers 503 | Press Publish | A `role="alert"` element holds the failure words and a visible `svg` icon, its `data-tone` is `danger`, its text contrast against its own computed background (the nearest opaque ancestor, the `--surface` card) is at least 4.5 : 1 in both themes |
| E2E-09 | Owner can tell a failed Publish | e2e | Publish answers 200 | Press Publish | The "Published. Visitors will see the changes within a minute." status has the `--muted` text colour, not `--status-danger`, no alert role and no icon |
| E2E-10 | Typed text survives a failed save | e2e | Profile editor, `PUT` answers 500 | Type "Builder of calm software" into Headline, press Save | The alert is `[role=alert][data-variant="error"]` with a 3px left border; Headline still holds "Builder of calm software"; Save is enabled and a second press sends a second request |
| E2E-11 | The public site and the sign-in card look as before | e2e | Signed out | Open `/bright-warm-greenhouse/` and `/bright-warm-greenhouse/?error=AccessDenied` | [guard] The sign-in `main` has no `data-admin-shell`; "Sign in with Google" keeps the `--surface-alt` background; "Sign-in was not completed." is the `--accent-secondary-ink` colour |
| E2E-12 | The public site and the sign-in card look as before | e2e | No sign-in | Open `/` and `/blog/` | [guard] No element has `data-admin-shell`; the root's `--status-danger`, `--status-warning`, `--status-success` are empty; no heading has computed font-size 26px at weight 650 |
| E2E-13 | Owner reads an error message in the light theme | e2e | Tasks board, `POST /api/admin/tasks/` answers 500 | Open the new-task form, fill the title "Write post", press Save | The failure is a `[role=alert][data-variant="error"]` with the words the form shows today; the title field still holds "Write post" |
| E2E-14 | Owner reads an error message in the light theme | e2e | Tasks board with one task; `PUT /api/admin/tasks/` answers 500, and `POST /api/admin/tasks/checklist/` answers 500 | Open the task, change the title, press Save; then add the checklist item "Draft" | Both failures are `[role=alert][data-variant="error"]` |
| E2E-15 | Owner reads an error message in the light theme | e2e | Subscriptions, `POST /api/admin/subscriptions/` answers 500 | Add name "Netflix", price 10, monthly, renewal day 5, press Save | A `[role=alert][data-variant="error"]` shows; "Netflix" is still in the Name field |
| E2E-16 | Owner reads an error message in the light theme | e2e | Blog posts with a saved post, `PUT /api/admin/blog-posts/` answers 500; Images with one image, `DELETE /api/admin/images/` answers 500 | Change the post title and press Save; in Images press Delete and confirm | Each failure is a `[role=alert][data-variant="error"]` |
| E2E-17 | Owner reads an error message in the light theme | e2e | Certifications, `POST /api/admin/certifications/` answers 500 | Add a certification named "AWS", press Save | A `[role=alert][data-variant="error"]` shows; "AWS" is still typed |
| E2E-18 | Owner reads an error message in the light theme | e2e | 375 px wide, Profile `PUT` answers 500, a 120-character unbroken headline typed | Press Save | The alert's `scrollWidth` is at most its `clientWidth` and the page has no horizontal scroll |
| E2E-19 | Owner sees a page title that stands out | e2e | Overview, 375 px, Menu sheet open | Read the nav group headings | [guard] Each is 13px weight 600, not 26px |

## 8. Steps

Reuse: every Step builds on `buttonStyle`, `Notice`, `FieldError`, `PUBLISH_MESSAGES` and `statusStyle` in `formParts.tsx` and the existing `probe` helper of the older specs; none is copied. Forbidden shapes for all Steps: look comes from CSS, tokens and React props; no restyling by editing the DOM from an effect, no patched browser globals (`history.pushState`, capture listeners on `document` for hover or focus), no module-level state shared between components; a page that stays static stays so.

### Step 1 — Tokens, type scale, button kinds and the Publish look

- **Tests:** E2E-01, E2E-02, E2E-03, E2E-04, E2E-11, E2E-12, E2E-19
- **Depends on:** none
- **Files:**
  - add `src/app/components/admin/controls.module.css`
  - add `src/app/components/admin/StatusLabel.tsx`
  - change `src/app/globals.css` (tokens, scale, interaction layer)
  - change `src/app/components/admin/formParts.tsx` (`BUTTON_KINDS`, `buttonProps`, `ErrorMessage`; `buttonStyle` = `BUTTON_KINDS.secondary`)
  - change `src/app/components/admin/AdminPanel.tsx` (`data-admin-shell` on the owner section; theme control `quiet`)
  - change `src/app/components/admin/PublishButton.tsx` (`primary` kind only)
  - change `src/app/components/admin/panel.module.css` (drop size and weight from card and group heading rules and the theme control's fill; keep `.menuGroupHeading` 13px / 600; remove any `outline: none`)
  - change `src/app/components/admin/taskBoard.module.css`, `subscriptions.module.css`, `notes.module.css`, `entryList.module.css` (drop size and weight on heading rules so the scale applies; no other rule)
  - change `src/app/components/admin/SaveIndicator.tsx` (heading inline style keeps margin and colour only), `Overview.tsx`, `MyTasksCard.tsx`, `TaskBoard.tsx`, `ListEditor.tsx` (drop inline heading size or weight only)
  - add `e2e/admin-type-and-status-styles.spec.ts`
  - change `e2e/hosting-and-backend-migration-acceptance.spec.ts` (`E2E-ACC-37` button check skips the theme control, D12)
- **Risk:** low — look only; no data, route or rule changes.
- **Verify:**
  - `npx playwright test e2e/admin-type-and-status-styles.spec.ts -g "E2E-01|E2E-02|E2E-03|E2E-04|E2E-11|E2E-12|E2E-19"` → 7 passed
  - `npx playwright test e2e/admin-panel-redesign-design.spec.ts` → all passed
  - `npx playwright test e2e/cms-panel-shell.spec.ts --workers=1` → still passes (headings and the 375 px no-scroll check)
  - `npx playwright test e2e/hosting-and-backend-migration-acceptance.spec.ts --workers=1 -g "E2E-ACC-37"` → 1 passed
- **Stop-if:** a screen has more than one `h2` outside a `nav`, a screen's title is not an `h2`, or an older spec locates a heading by level or size and fails (report it).
- **Notes:** Reuse `buttonStyle` as `BUTTON_KINDS.secondary` (the same object). Existing inline heading colours may stay.

### Step 2 — The shared error message, on the Profile and Publish

- **Tests:** E2E-05, E2E-06, E2E-07, E2E-10, E2E-18
- **Depends on:** Step 1
- **Files:**
  - change `src/app/components/admin/formParts.tsx` (`Notice kind="alert"` and `FieldError` render through `ErrorMessage`)
  - change `src/app/components/admin/controls.module.css`
  - change `src/app/components/admin/ProfileEditor.tsx`
  - change `src/app/components/admin/PublishButton.tsx` (failure through `ErrorMessage`)
  - change `e2e/admin-type-and-status-styles.spec.ts`
  - change `e2e/owner-edits-profile.spec.ts` (E2E-27, alert colour, D12)
- **Risk:** low — words, roles and request logic stay; only how the message is drawn changes.
- **Verify:**
  - `npx playwright test e2e/admin-type-and-status-styles.spec.ts -g "E2E-05|E2E-06|E2E-07|E2E-10|E2E-18"` → 5 passed
  - `npx playwright test e2e/owner-edits-profile.spec.ts --workers=1 -g "theme tokens"` → passed
  - `npx playwright test e2e/admin-panel-redesign-design.spec.ts` → all passed
- **Stop-if:** an alert element is not a `p` and an older spec locates it by tag; a D6 contrast fails with the D3 values.
- **Notes:** Each message replaces its local look with `ErrorMessage`; no second copy of the look is written.

### Step 3 — Publish failure as a status label

- **Tests:** E2E-08, E2E-09
- **Depends on:** Step 2
- **Files:**
  - change `src/app/components/admin/PublishButton.tsx` (swap Step 2's `ErrorMessage` for `StatusLabel`)
  - change `src/app/components/admin/StatusLabel.tsx`
  - change `src/app/components/admin/controls.module.css`
  - change `e2e/admin-type-and-status-styles.spec.ts`
- **Risk:** low — one message's element changes; the publish call and outcomes are untouched.
- **Verify:**
  - `npx playwright test e2e/admin-type-and-status-styles.spec.ts -g "E2E-08|E2E-09"` → 2 passed
  - `npx playwright test e2e/owner-publishes-profile.spec.ts --workers=1 -g "Publish"` → passed
- **Stop-if:** an older Publish spec locates the failure by element tag or class (change the locator, never the words).
- **Notes:** `failed` is the only `StatusKind`; later slices add theirs to `STATUS_LOOKS`. PublishButton edits by Step: 1 the kind, 2 `ErrorMessage`, 3 `StatusLabel`, 8 removes `errorStyle`. "Publishing…" and "Published." keep `statusStyle`.

### Step 4 — Tasks board and Overview alerts

- **Tests:** E2E-13
- **Depends on:** Step 2
- **Files:**
  - change `src/app/components/admin/TaskBoard.tsx` (both alerts use `ErrorMessage`; delete the local `failureStyle`)
  - change `src/app/components/admin/BoardConfirms.tsx`
  - change `src/app/components/admin/MyTasksCard.tsx`
  - change `src/app/components/admin/Overview.tsx`
  - change `src/app/components/admin/taskBoard.module.css` (only a rule that no file uses once these four files change; `.tagAlert`, `.checklistAlert`, `.noteAlert`, `.timeAlert` and `.fieldAlert` are still used by Step 5's files and stay; having no rule to remove is not a failure)
  - change `e2e/admin-type-and-status-styles.spec.ts`
  - change `e2e/overview-my-tasks-card.spec.ts` (E2E-14 source check only: its import list gains `./formParts` and the `role="alert"` literal becomes `<ErrorMessage`, because `MyTasksCard` renders through `ErrorMessage`; D10, D12)
- **Risk:** low — look only.
- **Verify:**
  - `npx playwright test e2e/admin-type-and-status-styles.spec.ts -g "E2E-13"` → 1 passed
  - `npx playwright test e2e/task-board-columns.spec.ts e2e/add-tasks-to-board.spec.ts e2e/overview-my-tasks-card.spec.ts --workers=1 --grep-invert "E2E-21: the task code stays|E2E-19: the task code stays"` → passed (those two tests already fail on the last commit, because `src/lib/server/assistantBoard.ts` imports `taskStore`; they are not this Step's and are not amended)
- **Stop-if:** an older task spec locates one of these alerts by class.

### Step 5 — Task form parts alerts

- **Tests:** E2E-14
- **Depends on:** Step 2
- **Files:**
  - change `src/app/components/admin/TaskForm.tsx` (alert through `ErrorMessage`)
  - change `src/app/components/admin/TaskChecklist.tsx` (same)
  - change `src/app/components/admin/TaskLinks.tsx` (same; drops its four `errorStyle` uses)
  - change `src/app/components/admin/TaskNotes.tsx` (same)
  - change `src/app/components/admin/TaskTagsEditor.tsx` (same)
  - change `src/app/components/admin/TaskTime.tsx` (same)
  - change `src/app/components/admin/TagManager.tsx` (same)
  - change `src/app/components/admin/taskBoard.module.css` (remove `.tagAlert`, `.checklistAlert`, `.noteAlert`, `.timeAlert`, `.linkError` once unused)
  - change `e2e/admin-type-and-status-styles.spec.ts`
- **Risk:** low — look only.
- **Verify:**
  - `npx playwright test e2e/admin-type-and-status-styles.spec.ts -g "E2E-14"` → 1 passed
  - `npx playwright test e2e/task-checklists.spec.ts e2e/task-dated-notes.spec.ts e2e/tag-tasks.spec.ts --workers=1 --grep-invert "E2E-20: no public page or script carries a tag|E2E-19: no public page or script carries a checklist"` → passed (those two tests already fail on the last commit, because `src/lib/server/assistantBoard.ts` imports the tag and checklist stores; they are not this Step's and are not amended)
- **Stop-if:** an older task spec locates an alert by class.

### Step 6 — Subscriptions and bottom-bar alerts

- **Tests:** E2E-15
- **Depends on:** Step 2
- **Files:**
  - change `src/app/components/admin/SubscriptionEntry.tsx`, `SubscriptionTagChoice.tsx`, `TagParts.tsx`, `BottomBarPicker.tsx`, `ReminderToggle.tsx`
  - change `src/app/components/admin/subscriptions.module.css` (remove `.fieldAlert`, `.tagChoiceAlert` once unused)
  - change `e2e/admin-type-and-status-styles.spec.ts`
- **Risk:** low — look only.
- **Verify:**
  - `npx playwright test e2e/admin-type-and-status-styles.spec.ts -g "E2E-15"` → 1 passed
  - `npx playwright test e2e/add-subscriptions.spec.ts e2e/manage-subscription-tags.spec.ts --workers=1` → passed
- **Stop-if:** an older spec locates an alert by class.

### Step 7 — Blog post and image alerts

- **Tests:** E2E-16
- **Depends on:** Step 2
- **Files:**
  - change `src/app/components/admin/BlogPostsEditor.tsx`
  - change `src/app/components/admin/PostBodyField.tsx`
  - change `src/app/components/admin/PostBodyVisual.tsx`
  - change `src/app/components/admin/PostImagePicker.tsx`
  - change `src/app/components/admin/PostPreview.tsx`
  - change `src/app/components/admin/ImageLibrary.tsx`
  - change `src/app/components/admin/postEditor.module.css`
  - change `src/app/components/admin/imagePicker.module.css` (remove `.pickerNote`, `.error` once unused)
  - change `e2e/admin-type-and-status-styles.spec.ts`
  - change `e2e/owner-manages-blog-posts.spec.ts` (E2E-30, alert colour, D12)
  - change `e2e/owner-uploads-images.spec.ts` (E2E-29, same)
- **Risk:** low — look only.
- **Verify:**
  - `npx playwright test e2e/admin-type-and-status-styles.spec.ts -g "E2E-16"` → 1 passed
  - `npx playwright test e2e/owner-manages-blog-posts.spec.ts e2e/owner-uploads-images.spec.ts --workers=1 -g "theme tokens"` → passed
- **Stop-if:** an older spec locates an alert by class.

### Step 8 — List editors, search and history alerts, and removal of the old look

- **Tests:** E2E-17
- **Depends on:** Steps 4, 5, 6, 7
- **Files:**
  - change `src/app/components/admin/ListEditor.tsx`
  - change `src/app/components/admin/CertificationsEditor.tsx`
  - change `src/app/components/admin/TechStackEditor.tsx`
  - change `src/app/components/admin/HistoryPanel.tsx`
  - change `src/app/components/admin/SearchBar.tsx`
  - change `src/app/components/admin/formParts.tsx` (delete `errorStyle` once no file imports it)
  - change `src/app/components/admin/PublishButton.tsx` (drop the `errorStyle` import and its `Message` type)
  - change `src/app/components/admin/panel.module.css` (remove `.alert`)
  - change `src/app/components/admin/searchBar.module.css` (remove `.alert`)
  - change `e2e/admin-type-and-status-styles.spec.ts`
  - change `e2e/owner-manages-certifications.spec.ts` (alert colour, D12)
  - change `e2e/owner-manages-experience.spec.ts` (alert colour, D12)
  - change `e2e/owner-manages-projects.spec.ts` (alert colour, D12)
  - change `e2e/owner-manages-tech-stack.spec.ts` (alert colour, D12)
  - change `e2e/hosting-and-backend-migration-acceptance.spec.ts` (`E2E-ACC-37` alert colour, D12)
- **Risk:** low — look only; the deletion is checked by the typecheck.
- **Verify:**
  - `npx playwright test e2e/admin-type-and-status-styles.spec.ts` → 19 passed
  - `npx playwright test e2e/owner-manages-certifications.spec.ts e2e/owner-manages-experience.spec.ts e2e/owner-manages-projects.spec.ts e2e/owner-manages-tech-stack.spec.ts --workers=1 -g "theme tokens"` → passed
  - `npx playwright test e2e/hosting-and-backend-migration-acceptance.spec.ts --workers=1 -g "E2E-ACC-37"` → 1 passed
  - `npx playwright test e2e/admin-panel-redesign-design.spec.ts` → all passed
- **Stop-if:** `git grep errorStyle src` still finds a user outside the files of Steps 4 to 8 (add it to this Step).
- **Notes:** Step 8 is the last migration: `git grep -n "errorStyle\|failureStyle" src` must be empty afterwards.

### Step 9 — thermos fix (F1): finish the D10 alert migration

- **Tests:** none of the spec's rows; the new file `e2e/admin-panel-redesign-thermos-f1.spec.ts` holds the tests (the bottom-bar save failure, the reminder failure, the subscription tag-choice failure and the task tag form error each render with the `ErrorMessage` look, using the same computed checks as the existing `ErrorMessage` rows of `e2e/admin-type-and-status-styles.spec.ts`; each fails on today's code).
- **Depends on:** Steps 1 to 8
- **Files:**
  - add `e2e/admin-panel-redesign-thermos-f1.spec.ts`
  - change `src/app/components/admin/BottomBarPicker.tsx`
  - change `src/app/components/admin/ReminderToggle.tsx`
  - change `src/app/components/admin/SubscriptionTagChoice.tsx`
  - change `src/app/components/admin/TagParts.tsx`
  - change `src/app/components/admin/panel.module.css`
  - change `src/app/components/admin/subscriptions.module.css`
  - change `src/app/components/admin/taskBoard.module.css`
- **Risk:** high — a broken rule of D10 on five screens; words, roles and request logic stay.
- **Done when:**
  - `BottomBarPicker.tsx` renders its failure as `<ErrorMessage text={failure} />`, imported from `./formParts`; `.pickerNote` stays in `panel.module.css` (the problem and status notes still use it).
  - `ReminderToggle.tsx` renders its failure as `<ErrorMessage text={message} />`; `.alert` is deleted from `panel.module.css` (no other user).
  - `SubscriptionTagChoice.tsx` renders its failure as `<ErrorMessage text={message} />`; `.tagChoiceAlert` is deleted from `subscriptions.module.css`, both its own rule and its entry in the shared selector list; `git grep -n "fieldAlert\|tagChoiceAlert" src` is empty.
  - `TagParts.tsx` renders its error as `<ErrorMessage text={props.error} />`; `.tagAlert` is deleted from `taskBoard.module.css`.
  - `git grep -n 'role="alert"' src/app/components/admin` finds only `formParts.tsx` (the `ErrorMessage` definition) and the two sign-in alerts of `AdminPanel.tsx`, which keep their look (D10, E2E-11).
  - No new dependency, route, setting or locked e2e file change.
- **Verify:**
  - `npm run typecheck`
  - `npm run lint:new`
  - `npx playwright test e2e/admin-panel-redesign-thermos-f1.spec.ts` → all passed
  - `npx playwright test e2e/admin-type-and-status-styles.spec.ts` → 19 passed
  - `npx playwright test e2e/admin-panel-redesign-design.spec.ts` → all passed
- **Stop-if:** an older spec locates one of these alerts by its removed class (report it; never edit that spec).
- **Notes:** Builds on `ErrorMessage` of `src/app/components/admin/formParts.tsx`; no second copy of the look.

### Step 10 — thermos fix (Q3): one button style source on tokens

- **Tests:** none; structure only, no e2e file is added. The computed look of every button stays the same, which the Verify specs check.
- **Depends on:** Steps 1 to 9
- **Files:**
  - change `src/app/components/admin/formParts.tsx`
- **Risk:** high — `BUTTON_KINDS` styles every admin button; the look must not change.
- **Done when:**
  - `buttonStyle` in `formParts.tsx` is defined as `BUTTON_KINDS.secondary` (one source of the values, no second object literal), and no call site is rewritten.
  - `BUTTON_KINDS.primary.borderRadius` and `BUTTON_KINDS.addRow.borderRadius` are `"var(--radius-sm)"` (the token holds `0.5rem` in `globals.css`, so the look is the same).
  - `git grep -n '"0.5rem"' src/app/components/admin/formParts.tsx` finds nothing inside `BUTTON_KINDS`.
  - The paddings `"0.5rem 1rem"` (primary), `"0 16px"` (secondary) and `"0.75rem"` (addRow) stay raw lengths because `globals.css` has no spacing token with those values; a comment above `BUTTON_KINDS` says so.
  - No new dependency, route, setting, file or locked e2e file change.
- **Verify:**
  - `npm run typecheck`
  - `npm run lint:new`
  - `npx playwright test e2e/admin-type-and-status-styles.spec.ts` → 19 passed
  - `npx playwright test e2e/admin-panel-redesign-design.spec.ts` → all passed
  - `npx playwright test e2e/owner-publishes-profile.spec.ts` → all passed
- **Stop-if:** a locked spec reads a button's border radius as a raw `0.5rem` string from the style attribute (report it; never edit that spec).
- **Notes:** Builds on `BUTTON_KINDS`, `buttonStyle` and `buttonProps` of `src/app/components/admin/formParts.tsx` and the `--radius-sm` token of `src/app/globals.css`. `buttonStyle` already equals `BUTTON_KINDS.secondary` at the last commit; the Step keeps it that way.

## Version history

| Version | Date | Change |
| --- | --- | --- |
| 2 | 2026-12-20 | Spec as reviewed. |
| 2a | 2026-12-20 | Plan correction to Step 4 only: `e2e/overview-my-tasks-card.spec.ts` added to its Files, `taskBoard.module.css` narrowed, two older failing tests left out of its Verify. |
| 2b | 2026-12-20 | Plan correction to Step 5 only: Files written one full path per line; two older failing tests (tag-tasks E2E-20, task-checklists E2E-19) left out of its Verify. |
| 2c | 2026-12-20 | Plan correction to Steps 7 and 8 only: Files written one full path per line (the gate keeps only the first path of a bullet). |
| 2d | 2026-12-20 | Added Step 9 (thermos fix F1): the remaining alerts render through `ErrorMessage`. |
| 2e | 2026-12-20 | Plan correction to Step 9 only: `AdminPanel.tsx` removed from its Files; the sign-in card's two alerts keep their look (D10, E2E-11); grep Done-when line narrowed. |
| 2f | 2026-12-21 | Added Step 10 (thermos fix Q3): radius tokens in `BUTTON_KINDS`, `buttonStyle` from `BUTTON_KINDS.secondary`. |
