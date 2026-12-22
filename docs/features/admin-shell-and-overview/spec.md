# Admin Top Bar, Menu And Overview Status Labels — Feature Specification

> Story: [story.md](story.md). Impact: [impact.md](impact.md). Design: docs/requirements/admin-panel-redesign-design.md (slice `admin-shell-and-overview`).
> Version 2 · 2026-12-20

## 1. Scenarios

| Scenario (story.md) | Test rows |
| --- | --- |
| Owner sees Publish as the only filled button in the top bar | E2E-01, E2E-02, E2E-03 |
| Owner sees an icon beside every section in the menu | E2E-04, E2E-05 |
| Owner reads My tasks groups by colour, icon, word and count | E2E-06, E2E-10 |
| Owner reads the groups without relying on colour | E2E-07 |
| Owner sees the same groups in the dark theme | E2E-08 |
| Owner cannot read the tasks | E2E-09 |
| Owner uses the Overview on a 390 pixel phone | E2E-11, E2E-12, E2E-03 |

## 2. Decisions

- D1 — Intent §3 and §5 and the design's Boundaries B1–B14 bind the slice: no route, table, setting, dependency, public file, palette change or new wording; the sign-in card is untouched. [human: intent §5]
- D2 — Overdue, Due this week and In progress keep today's counting rules, Singapore day and "a finished task is never counted"; `summariseMyTasks` is not changed. [human: intent §3]
- D3 — The existing end-to-end specs that read the old top bar, menu and Overview markup are updated to the new layout while checking the same behaviour; none is deleted, skipped or loosened. The ones found are listed in `impact.md` and in Step Files: `cms-publish-tracking.spec.ts` E2E-12 (the not-live text now sits beside Publish, not under it: only its geometry line changes) and `overview-my-tasks-card.spec.ts` E2E-14 (the card's import list gains `./StatusLabel`, its `ErrorMessage`, `role="group"` and `useEffect(` checks stay). [human: intent §4]
- D4 — The three status looks are added to `STATUS_LOOKS` of `StatusLabel.tsx`: `overdue` (danger, `TriangleAlert`), `due-this-week` (warning, `CalendarClock`), `in-progress` (success, `CircleDot`). Three different icon shapes carry the greyscale case; the colours are the tokens of the earlier slice and no new colour is added. [auto]
- D5 — `StatusLabel` gains `count?: number` and `as?: "p" | "span"` (default `"p"`, so Publish's failure is unchanged). Each My tasks group heading stays an `h4` (older specs find it by level 4 and read "Overdue 1") and holds `<StatusLabel as="span" …>`, because a `p` may not sit in a heading. With a count it renders the word, one literal space text node, then the count in a pill, so the heading's text content is still `Overdue 1`. [auto]
- D6 — The pill has the tone's text colour, a 1px border of the tone's colour and a transparent fill, so its contrast equals the label's and no tint is mixed. Label and pill are bold (700). [auto]
- D7 — `countText` of `taskOverview.ts` has no caller once the pill replaces it, so it is removed; the other helpers (`moreText`, `shownTitles`, `MY_TASKS_TEXTS`, `MY_TASKS_LIST_LIMIT`) stay. [auto]
- D8 — A group with no task keeps its word and icon and shows the pill `0`; the whole-card empty line "Nothing needs you right now" and the unreadable message "Your tasks could not be loaded." (through `ErrorMessage`, never a zero) are unchanged. The way to try again is today's: leave the Overview and open it again, which reloads; an older answer is ignored by the existing `active` flag. No retry button is added (story: nothing the Overview does is added). [auto]
- D9 — The top bar keeps its DOM and text order (title, search, theme control, Publish, then the status lines), so the exact-text constants of `owner-google-sign-in.spec.ts` and `hosting-and-backend-migration-acceptance.spec.ts` (which `overview-my-tasks-card.spec.ts` E2E-12 pins) stay true. Icons are `aria-hidden` and add no text. [auto]
- D10 — Publish, its status lines and its message live in one group element (`PublishButton`'s root, class `publishGroup` in `panel.module.css`): the button, then the status lines beside it, then Publish's own message ("Publishing…", "Published. …", the failure) on a full-width line below. At 767 px and below the group takes a full row of the top bar (Publish "on its own row") with the status still beside the button. The status lines keep their text and `role="status"`. [auto]
- D11 — The top bar is sticky at every width (story: stays in view while the page scrolls; on a phone it keeps Publish reachable). The side menu stays sticky below it and its Sign out stays reachable. [auto]
- D12 — Sign out stays in the side menu footer and the Menu sheet footer (where it is today) and not in the top bar; no change of place is needed. [auto]
- D13 — Menu icons come from the one existing table `BAR_ICONS` of `PanelNav.tsx`, rendered by `SectionList` at size 20, `aria-hidden`; the table is not copied or exported. Names, order, counts, `aria-current` and the phone bottom bar are unchanged. [auto]
- D14 — Contrast: label and pill text against the nearest opaque ancestor's background, at least 4.5 : 1, in both themes (the slice-1 values stand; if one fails the Step stops). [human: intent §5]
- D16 — A spec file cannot import another spec, so `e2e/admin-shell-and-overview.spec.ts` declares its own small local helpers (`setup`, `CLOCK_9_DEC`, owner cookie, database reset, route failing) in the manner of `overview-my-tasks-card.spec.ts`; no shared support file is added and the older spec is not edited for this. [auto]
- D17 — The default bottom bar is Overview, Profile, Images and Posts (`onBar` in `sections.ts`); E2E-04 compares svg classes for those four only, and E2E-12 returns through the bottom bar's Overview. The 10 cards are the 10 sections other than Overview. [auto]
- D18 — The sticky bar's height is one CSS custom property on the panel root, used by the side menu's `top` and `height` so its Sign out stays reachable at 600 px height. [auto]
- D15 — The story's "Open" on a card is the existing "Open <Section>" button; wording is out of scope. [auto]

## 3. Contract

### Shared pieces
- `StatusLabel.tsx`: `StatusKind = "failed" | "overdue" | "due-this-week" | "in-progress"`; `STATUS_LOOKS` gains the three entries of D4; props `{ kind; text; count?: number; live?: "alert" | "status"; as?: "p" | "span" }`. Renders `data-tone`, `data-kind`, the `aria-hidden` icon, `<span>{text}</span>`, and when `count` is given `{" "}` and `<span class={controls.countPill}>{count}</span>` (count `0` is shown). Still the only admin file importing an alert icon (B7); holds no wording.
- `controls.module.css`: gains `.countPill` (D6). Tokens only (B4, B6).
- `MyTasksCard.tsx`: each group heading is `<h4 class={styles.myTasksHeading}><StatusLabel as="span" kind=… text={MY_TASKS_TEXTS.<group>} count={list.length} /></h4>`, kinds `overdue`, `due-this-week`, `in-progress`; the title list, "and N more", "Open Tasks", load, loading and failure are unchanged. Its import list becomes exactly `./formParts`, `./panel.module.css`, `./StatusLabel`, `@/lib/admin/taskOverview`, `react` (the older spec's E2E-14 compares them sorted: `./StatusLabel` first).
- `PanelNav.tsx`: `SectionList` puts `<Icon size={20} aria-hidden="true" />` before the label inside each section button.
- `AdminPanel.tsx` / `PublishButton.tsx` / `panel.module.css`: top bar and Publish group per D10 and D11.

### Visible text
Unchanged everywhere: "Publish", "No changes waiting", the status lines, "My tasks", "Overdue", "Due this week", "In progress", "Open Tasks", "Your tasks could not be loaded.", "Nothing needs you right now", "Sign out", every section label. Only the count moves into a pill (heading text content stays `Overdue 2`).

### Must not
No route, table, setting, dependency or migration; no change to the counting rules, the Overview's order of parts, the Assistant, the sign-in card, a public page or the bottom bar; no `dark:` variant, raw colour or second icon table; no hand-moving of DOM, no patched browser globals and no module-level state to place or stick the bar (CSS and React only).

## 4. Test rows

All in `e2e/admin-shell-and-overview.spec.ts`, signed in as the owner through the stand-in sign-in and the stand-in database the other panel specs use; the Tasks data is made through the tasks routes with the fixed server clock `overview-my-tasks-card.spec.ts` uses (`CLOCK_9_DEC`, copied locally, D16), and colours are resolved with a probe element as `admin-type-and-status-styles.spec.ts` does. "Board A" is: 2 unfinished tasks overdue and 3 due within the week in the first column, 4 undated tasks in "In progress".

| ID | Scenario | Method | Start | Action | Expected |
| --- | --- | --- | --- | --- | --- |
| E2E-01 | Owner sees Publish as the only filled button | e2e | Overview, 1440 px, light theme, one change not live ("1 change not live") | Read the boxes of the Publish button and of the status text | The status text's left edge is at or right of the button's right edge, and their vertical ranges overlap; the status is not below the button |
| E2E-02 | Owner sees Publish as the only filled button | e2e | Overview, 1440 px, light then dark | Read the background of every button in the top bar `header` | [guard] Only "Publish" has the `--foreground` fill; the header holds no "Sign out" button |
| E2E-03 | Owner sees Publish as the only filled button; phone | e2e | Overview, 1280 px then 390 px, content taller than the screen | Scroll the page down 800 px | The header's top is 0 (±1), Publish is visible inside the viewport and a click on it sends the publish request |
| E2E-04 | Owner sees an icon beside every section in the menu | e2e | 1280 px, then 390 px with the Menu sheet open | Read each of the 11 section buttons of "Admin sections" | Each holds exactly one `svg[aria-hidden=true]` before its label; its accessible name is still the section's label; for each of Overview, Profile, Images and Posts (the default bottom bar, D17) the svg class equals the bar button's svg class; choosing "Tasks" opens Tasks |
| E2E-05 | Owner sees an icon beside every section in the menu | e2e | 1280 px and the 390 px sheet | Look for "Sign out" | [guard] The side menu (and the sheet) has one "Sign out" button, the header none; pressing it with nothing typed signs out |
| E2E-06 | Owner reads My tasks groups by colour, icon, word and count | e2e | Board A, Overview, light | Read the three `h4` of the card | Texts "Overdue 2", "Due this week 3", "In progress 4"; each holds an `svg` and a pill with "2", "3", "4"; computed text colours equal the resolved `--status-danger`, `--status-warning`, `--status-success`; weight at least 700; each list shows its first five titles (3 and 4 titles here) and "Open Tasks" is visible |
| E2E-07 | Owner reads the groups without relying on colour | e2e | Board A, Overview, a grayscale filter added to the page | Read the three labels | The three words differ, the three `svg` markups pairwise differ, each pill shows its count; each svg and pill has a non-zero box |
| E2E-08 | Owner sees the same groups in the dark theme | e2e | Board A, press the theme control | Read the three labels at once and 500 ms later | Same words, svgs and counts; text colours equal the resolved dark tokens (different from light); label and pill contrast against the nearest opaque background at least 4.5 : 1 in both themes and in both readings |
| E2E-09 | Owner cannot read the tasks | e2e | `GET /api/admin/tasks/` is made to answer 503 by a Playwright `page.route` (as `failGet` of `overview-my-tasks-card.spec.ts`) | Open Overview; then unroute it, press the Tasks entry and then the Overview entry | [guard] "Your tasks could not be loaded." is a `[role=alert][data-variant="error"]`; no heading reads "Overdue", "Due this week" or "In progress" and no pill or "0" shows; after reopening the groups show |
| E2E-10 | Owner reads My tasks groups by colour, icon, word and count | e2e | Only 4 undated tasks in "In progress" | Open Overview | "Overdue 0" and "Due this week 0" each hold an svg and a pill "0"; "In progress 4"; the zero groups list no titles |
| E2E-11 | Owner uses the Overview on a 390 pixel phone | e2e | Overview at 390 px and again at 375 px, one change not live | Read Publish, its status and the page width; press Menu | Publish's top is below the theme control's bottom (own row) and the status box is right of the button and vertically overlapping it; no sideways scroll; the sheet shows icons and "Sign out" inside the viewport |
| E2E-12 | Owner uses the Overview on a 390 pixel phone | e2e | Overview at 390 px | For each of the 10 cards press "Open <Section>", read that screen's title, return through the bottom bar's Overview (D17) | [guard] each section opens and the page has no sideways scroll on every screen |

## 8. Steps

Reuse: both Steps build on `StatusLabel`, `controls.module.css`, `buttonProps`, `ErrorMessage`, `BAR_ICONS`, `PublishStatusLines`, `MY_TASKS_TEXTS`; no copy of any (the spec's own test helpers are local, D16). Forbidden shapes: restyling or moving DOM from an effect, patching `history.pushState` or document-level capture handlers, and module-level state shared between components; the look comes from CSS, tokens and React props. A grep of `src/app/components/admin` for `menuButton`, `myTasksHeading`, `publishStatus*` and `StatusLabel` found no user beyond the files listed.

### Step 1 — Sticky top bar with Publish and its status side by side, and icons in the menu

- **Tests:** E2E-01, E2E-02, E2E-03, E2E-04, E2E-05, E2E-11, E2E-12
- **Depends on:** none
- **Files:**
  - change `src/app/components/admin/AdminPanel.tsx`
  - change `src/app/components/admin/PublishButton.tsx`
  - change `src/app/components/admin/PanelNav.tsx`
  - change `src/app/components/admin/panel.module.css`
  - add `e2e/admin-shell-and-overview.spec.ts`
  - change `e2e/cms-publish-tracking.spec.ts` (E2E-12 geometry line only, D3)
- **Risk:** low — look and layout only; no data, route or rule changes.
- **Verify:**
  - `npx playwright test e2e/admin-shell-and-overview.spec.ts -g "E2E-01|E2E-02|E2E-03|E2E-04|E2E-05|E2E-11|E2E-12"` → 7 passed
  - `npx playwright test e2e/cms-publish-tracking.spec.ts --workers=1 -g "E2E-12|E2E-13|E2E-14|E2E-15"` → passed
  - `npx playwright test e2e/cms-panel-shell.spec.ts e2e/group-admin-menu-sections.spec.ts --workers=1` → passed
  - `npx playwright test e2e/admin-panel-redesign-design.spec.ts` → passed
- **Stop-if:** an older spec fails because the sticky bar covers a control it clicks (report the spec; do not loosen it), or `cms-panel-shell` E2E-22 (Publish's top under 120 px at 375 px) cannot hold with Publish on its own row.
- **Notes:** `position: sticky` on a grid item is bounded by its own grid area, so the bar will not stay in view unless the shell stops being the grid that holds the header (for example the header sits above one wrapper holding the side menu and `main`, which keeps DOM order and text order, D9). The side menu's own sticky `top` and height use the bar-height property of D18. On desktop `cms-panel-shell` E2E-12 still holds (Publish top under 80 px, Sign out at x < 300). `PublishStatus.tsx` is not edited; its lines move through CSS only. owner-google-sign-in E2E-01, E2E-02 and E2E-13 fail before this slice (pinned whole-region text). Removed from Verify by the owner's decision [human]; reported in the pull request; the spec file is not edited.

### Step 2 — My tasks groups as status labels

- **Tests:** E2E-06, E2E-07, E2E-08, E2E-09, E2E-10
- **Depends on:** Step 1
- **Files:**
  - change `src/app/components/admin/StatusLabel.tsx`
  - change `src/app/components/admin/controls.module.css`
  - change `src/app/components/admin/MyTasksCard.tsx`
  - change `src/lib/admin/taskOverview.ts` (remove `countText`, D7)
  - change `src/app/components/admin/panel.module.css` (the group heading rule only)
  - change `e2e/admin-shell-and-overview.spec.ts`
  - change `e2e/overview-my-tasks-card.spec.ts` (E2E-14 import list gains `./StatusLabel`, D3)
- **Risk:** low — look of a heading; the counting and loading are untouched.
- **Verify:**
  - `npx playwright test e2e/admin-shell-and-overview.spec.ts -g "E2E-06|E2E-07|E2E-08|E2E-09|E2E-10"` → 5 passed
  - `npx playwright test e2e/overview-my-tasks-card.spec.ts --workers=1` → passed
  - `npx playwright test e2e/admin-type-and-status-styles.spec.ts --workers=1 -g "E2E-08"` → 1 passed
  - `npx playwright test e2e/admin-panel-redesign-design.spec.ts` → passed
- **Stop-if:** a contrast of D14 fails with the slice-1 token values, or an older spec reads a My tasks heading's text and gets something other than "Overdue 1" form (D5).
- **Notes:** Publish's failure keeps `StatusLabel kind="failed"` with the default `p`.

## Version history

| Version | Date | Change |
| --- | --- | --- |
| 2.1 | 2026-12-21 | Plan correction (Section 8 only): owner-google-sign-in command removed from Step 1 Verify, with a note [human]. |
