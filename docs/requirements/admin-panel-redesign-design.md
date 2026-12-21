# Design: admin-panel-redesign

Status: reviewed
Intent: docs/requirements/admin-panel-redesign-intent.md
Decomposition: docs/requirements/admin-panel-redesign.md

## Shape in one paragraph

The whole goal is look, layout and words inside the owner shell; no route, table, store, hook that loads data, or
public file changes. Five shared pieces carry it, each with one home, created by the first slice that needs it and
extended by the later ones. The first slice adds the three status colour tokens to the two admin token blocks of
`globals.css`, a type scale and a hover/focus layer that apply only inside the owner shell (`[data-admin-shell]`, so
the sign-in card, which also carries `data-admin-root`, is untouched), one CSS module for the shared looks
(`controls.module.css`), the four button kinds as classes of that module chosen through `buttonProps(kind)` of
`formParts.tsx` (amended by thermos R23: no inline button style object remains), one error message
(`ErrorMessage` in `formParts.tsx`, which `Notice` and `FieldError` render through) and one status label
(`StatusLabel.tsx`, a word, an icon, an optional count pill and a tone, from the table `STATUS_LOOKS`). Later slices
add status kinds to `STATUS_LOOKS` (Overdue, Due this week, In progress, Due today, Coming up soon) and never colour a
status any other way. The third slice adds one form window, `FormWindow.tsx`, built on the existing unsaved-changes guard
`LeaveGuard.tsx` and (amended by thermos R24) on a neutral dialog primitive, `Modal.tsx`, which the opened task's
`TaskModal.tsx` also builds on, so the form window no longer depends on a Tasks-board component; a host opens a window
through one hook, `useFormWindow.ts`, which owns that window's dirty flag and form id (thermos R21, R22); every create
and change form of the goal is rendered inside it, with a "Save <thing>" button whose words come from one table, `FORM_THINGS` of
`src/lib/admin/formWords.ts`, which the wording slice extends. The Subscriptions slice adds a toolbar and a month
choice for the yearly chart whose rules (opening month, arrow keys, a month's figures) are added to the existing
figures module `spendingFigures.ts`, so the chart and its list read one set of figures.

Nothing here touches a public page, the blog, feeds, the sitemap, an API route, `src/lib/server/`, `supabase/` or
`package.json`.

## Modules

- `src/app/globals.css` (existing, changed by `admin-type-and-status-styles`): gains `--status-danger`,
  `--status-warning` and `--status-success` in `html:has([data-admin-root])` and in
  `html[data-theme="dark"]:has([data-admin-root])` only, each value chosen to reach 4.5 : 1 against `--surface` and
  against the error tint in its theme (the prototype's values are a starting point, not a ruling). Gains, at zero
  specificity (`:where([data-admin-shell]) …`), the type scale (page title `h2` 1.625rem / 650; card title `h3`
  1.0625rem / 600; area title `h4` 0.9375rem / 600; body 1rem / 400) and the interaction layer (hover tint as a
  `background-image`, a 1px press, `:focus-visible` outline in `--accent-primary`, placeholder colour). Transitions
  never animate `color` or `background-color`, so a theme switch is never read half-way. Nothing outside the two
  admin selectors changes; the rest of the palette is untouched (intent §3). No `h1` rule is added.
- `src/app/components/admin/controls.module.css` (added by `admin-type-and-status-styles`): the one home of the
  shared looks that are not inline: `.error` (the error message: `--status-danger` text, weight 600, a tint
  `color-mix(in srgb, var(--status-danger) 8%, var(--surface))`, a 3px `--status-danger` bar on the left, wraps with
  `overflow-wrap: anywhere`), `.status` with `[data-tone="danger" | "warning" | "success"]` (weight 700, the tone's
  token, icon and word in one line that wraps), `.countPill`, and (amended by thermos R23) one class per button kind
  (`primary`, `secondary`, `quiet`, `addRow`) with the same computed colours, sizes, padding and radius as the inline
  objects they replace, plus `:hover`, `:focus-visible` and `:disabled` states that use existing tokens; the ink fill
  (`background: var(--foreground)`) of `primary` is written here. Tokens only. May be imported by: `formParts.tsx`,
  `StatusLabel.tsx` (B6).
- `src/app/components/admin/formParts.tsx` (existing, changed by `admin-type-and-status-styles`, amended by thermos
  R23 in `admin-wording-and-knowledge-base`): gains `ButtonKind = "primary" | "secondary" | "quiet" | "addRow"` and
  `buttonProps(kind)` → `{ className, "data-variant": kind }`, the class taken from a `Record<ButtonKind, string>` of
  `controls.module.css` classes (a kind with no class is a compile error). `primary` is the ink fill (`--foreground`
  fill, `--background` text, weight 600): Publish, each window's Save, a page's one create button. `secondary` is
  today's look. `quiet` is a text action (no fill, no border, 44px target). `addRow` is the dashed full-width row at
  the end of a lane or list. `buttonStyle` and `BUTTON_KINDS` no longer exist (B16): every call site that used
  `style={buttonStyle}` takes `{...buttonProps("secondary")}` (or the kind it already used), merging an existing
  `className`; a one-off extra style stays on its call site. Gains `ErrorMessage(props: { text: string; id?: string })`, a `<p role="alert">` with
  `controls.error`; `Notice` with `kind="alert"` and `FieldError` render through it, and `errorStyle` is removed once
  no file uses it. May import: `react`, `./controls.module.css`. Must not import: `@/lib/server/`, any store.
- `src/app/components/admin/StatusLabel.tsx` (added by `admin-type-and-status-styles`): `StatusKind` (a union),
  `StatusTone = "danger" | "warning" | "success"`, `STATUS_LOOKS: Record<StatusKind, { tone: StatusTone; icon:
  LucideIcon }>` and `StatusLabel(props: { kind: StatusKind; text: string; count?: number; live?: "alert" |
  "status" })`, which renders the icon (`aria-hidden`), the word, and the count as a pill when given. The word comes
  from the caller's own message module (`DUE_LABELS`, `MY_TASKS_TEXTS`, `COMING_UP_TEXT`, `PUBLISH_MESSAGES`); this
  file holds no wording. It is the only admin file that imports an alert icon (B7). May import: `react`,
  `lucide-react`, `./controls.module.css`. Must not import: any `@/lib/admin/` store or client, `@/lib/server/`.
- `src/app/components/admin/AdminPanel.tsx` (existing): the owner shell's `<section data-admin-root>` gains
  `data-admin-shell="true"` (`admin-type-and-status-styles`); the sign-in card is not touched. The top bar becomes
  sticky, holds the title area, search, the theme control (quiet) and Publish with its status beside it; Sign out
  stays in the side menu and the Menu sheet footers (`admin-shell-and-overview`).
- `src/app/components/admin/PanelNav.tsx` (existing, changed by `admin-shell-and-overview`): `SectionList` renders
  the icon of each section from the existing `BAR_ICONS` beside its label (one icon table for the bar and the menu;
  no second table).
- `src/app/components/admin/FormWindow.tsx` (added by `admin-form-window`, amended by thermos R24 in
  `admin-task-board-look`): the one create and change window.
  `FormWindow(props: { title: string; thing: FormThing; formId: string; dirty: boolean; busy: boolean; size?:
  "wide" | "narrow"; onClose: () => void; children: React.ReactNode })`. It renders `Modal` (a press on the scrim
  never closes it; Escape anywhere in it, text fields included, goes to the guarded close), a head with the title and a Close button
  (`aria-label="Close"`), a scrolling body holding `children` (the form, whose `<form id={formId}>` keeps its own
  `onSubmit`, checks and `ErrorMessage`), and a foot pinned to the bottom with `<button type="submit" form={formId}
  {...buttonProps("primary")} disabled={busy}>{saveLabel(thing)}</button>` and Cancel (secondary). Close, Cancel and
  Escape all call `guard.confirmLeave(onClose)`: with nothing typed it closes at once, with typed text the existing
  prompt asks ("Stay" keeps the window and the text; "Leave without saving" closes and saves nothing). While open it
  reports `dirty` to the leave guard (`reportDirty`) and clears it on unmount, so leaving the section with typed text
  also asks first. A form closes the window itself after a successful save; a failed save leaves it open with every
  field as typed. While `busy`, Close, Cancel and Escape do nothing. May import: `react`, `react-dom`,
  `lucide-react`, `@/lib/admin/formWords`, `./Modal`, `./LeaveGuard`, `./formParts`, `./formWindow.module.css`. Must
  not import: `./TaskModal`, any store, client or `@/lib/server/` (B2).
- `src/app/components/admin/Modal.tsx` (added by thermos R24 in `admin-task-board-look`): the neutral dialog primitive,
  moved out of `TaskModal.tsx` with its behaviour unchanged: the scrim (`data-task-scrim`, `data-sheet` for the phone
  bottom sheet), `role="dialog"` with its accessible name, the sizes, focus moved in, kept inside and returned, the
  body scroll lock, a mousedown on the scrim that keeps focus, and Escape handling (an `onEscape` that, when given,
  takes Escape anywhere in the dialog; Escape inside a nested control that handles it does not close). It knows no
  task and no form. Styled by `formWindow.module.css`. May import: `react`, `./formWindow.module.css`. Imported only
  by `TaskModal.tsx` and `FormWindow.tsx` (B15).
- `src/app/components/admin/TaskModal.tsx` (existing, changed by `admin-form-window`, amended by thermos R24 in
  `admin-task-board-look`): the opened task's dialog, a thin wrapper over `Modal` that adds the task rules
  (`canDismiss`: Escape outside a text field and a press on the scrim close it only when true). Imported only by
  `BoardColumn.tsx` (B1). The opened task behaves exactly as today.
- `src/app/components/admin/useFormWindow.ts` (added by thermos R21 in `admin-wording-and-knowledge-base`): one hook
  per window, `useFormWindow(openKey: string | null)` (null while the window is closed; a different key for a different thing
  in the same window) → `{ windowProps: { formId, dirty }, formProps: { formId, onDirtyChange } }`. It owns the
  window's dirty flag (reset when the window closes or its key changes, so two windows of one host never share a
  flag) and a stable form id. Used by `BoardColumn.tsx` (one call per window: add task,
  rename column), `TagManager.tsx` (one call each for the new-tag and edit-tag windows), `SubscriptionIncome.tsx`,
  `SpendingCards.tsx`, `SpendingOffsets.tsx`, `MonthlySpending.tsx` and `SubscriptionTagManager.tsx` (B17); none of
  these keeps its own `useState` dirty flag for a window. May import: `react` only. Holds no data and calls no store.
- `src/app/components/admin/SubscriptionTagManager.tsx` (existing; amended by thermos R22 in
  `admin-wording-and-knowledge-base`): one `Part` union that includes `{ kind: "new" }`, held in one place (lifted to
  `SubscriptionsSection.tsx` when the toolbar opens it), with no derived `inWindow` / `wasCreating` flags and no
  state set during render; its window's dirty flag and form id come from `useFormWindow`.
- `src/app/components/admin/formWindow.module.css` (existing since thermos round 1, Q2): the one home of the dialog
  look (scrim, dialog, sizes, the window head, body and foot and, under `@media (max-width: 639px)`, the bottom sheet:
  full width, 92% of the screen tall, foot pinned above the screen edge, no sideways scroll); read by `Modal.tsx` and
  `FormWindow.tsx`, and the opened task takes the same sheet on a phone through `Modal`.
- `src/app/components/admin/taskBoard.module.css` (existing): the board's own look. `admin-task-board-look` restyles lanes, the add row, chips and quiet column
  actions; a lane never gets a `transform`, `filter` or `contain` that would trap the fixed window rendered inside it.
- `src/lib/admin/formWords.ts` (added by `admin-form-window`): `FormThing`, `FORM_THINGS: Record<FormThing, string>`
  (from `admin-form-window`: `task`, `column`, `tag`, `note`, `entry`, `post`, `subscription`, `income`, `amount`,
  `repayment`, `card`; from `admin-wording-and-knowledge-base`: `profile`, `sprint`), `saveLabel(thing)` → `Save
  <word>` and `addLabel(thing)` → `Add <word>`. Imports nothing (B12), so the panel and any later reader can use it.
- `src/lib/admin/spendingFigures.ts` (existing, changed by `admin-subscriptions-layout`): `BarMonth` gains `recorded:
  boolean` (a card or Cash amount is recorded for the month), set by `buildYearBars` with every existing figure
  unchanged. Gains `openingMonthIndex(bars, currentMonth)` (the current month when the bars' year is the current
  year and it is recorded; else the last recorded month of the year; else the current month in the current year and
  January in another year), `monthIndexAfterKey(index, key)` (Left and Up earlier, Right and Down later, stopping at
  January and December; any other key null), `yearMonthDetail(bars, index)` → `{ name, segments, totalCents,
  incomeCents, leftOverCents, recorded }` (left over is income minus total, null without income) and the texts
  `YEAR_BARS_TEXTS.nothingRecorded` ("Nothing recorded"), `.showAll` ("Show all months"), `.monthsLabel`. Pure; no
  date is read here, `currentMonth` comes from `currentSpendingMonth(today)` of `spending.ts`.
- `src/app/components/admin/YearMonthChoice.tsx` (added by `admin-subscriptions-layout`): the twelve month buttons as
  one roving-focus group (`aria-pressed` on the chosen one, arrow keys through `monthIndexAfterKey`, handled only
  while focus is in the group), the chosen month's breakdown, total, income and left over from `yearMonthDetail`
  (or "Nothing recorded", never a zero total), and the "Show all months" toggle listing every month with its figures
  through the existing `monthLineText`; choosing a month from the list selects it. The chosen month lives in
  component state only. May import: `react`, `@/lib/admin/spendingFigures`, `@/lib/admin/budgetSlices`,
  `./BudgetSwatchList`, `./formParts`, `./subscriptions.module.css`.
- `src/app/components/admin/YearlySpendingBars.tsx` (existing, changed by `admin-subscriptions-layout`): stays the one
  Recharts file of the yearly chart; gains `chosen: number` (the highlighted month) and `onChoose(index)` (a click or
  tap on a month's bar). `YearlySpending.tsx` still loads it with `next/dynamic` and owns the chosen month.
- `src/app/components/admin/SubscriptionsToolbar.tsx` (added by `admin-subscriptions-layout`): one row of today's
  toolbar controls (Add subscription, Monthly income, Tags, the tag filter buttons), `flex-wrap: nowrap` with
  `overflow-x: auto` so it alone scrolls sideways at 390 px; each control opens what it opens today (the income and
  tag forms in their `FormWindow`). Holds no data of its own: it gets the handlers and the filter state from
  `SubscriptionsSection.tsx`. May import: `react`, `@/lib/admin/formWords`, `./formParts`,
  `./SubscriptionTagFilter`, `./subscriptions.module.css`.

## Shared helpers

- `buttonProps` in `src/app/components/admin/formParts.tsx`, with one class per kind in
  `src/app/components/admin/controls.module.css`: the four button kinds; the ink fill is written only in that module. Used by: `admin-type-and-status-styles`, `admin-shell-and-overview`, `admin-form-window`,
  `admin-task-board-look`, `admin-subscriptions-layout`, `admin-wording-and-knowledge-base`.
- `ErrorMessage` in `src/app/components/admin/formParts.tsx` (with `Notice` `kind="alert"` and `FieldError`
  rendering through it): the one error style, with the same words as today. Every admin error message is rendered
  through it; the sign-in card's two messages in `AdminPanel.tsx` keep their own look (intent §3). Used by:
  `admin-type-and-status-styles`, `admin-form-window`, `admin-subscriptions-layout`.
- `StatusLabel` in `src/app/components/admin/StatusLabel.tsx`: a status with its word, icon, optional count pill and
  tone. Used by: `admin-type-and-status-styles` (Publish failed), `admin-shell-and-overview` (My tasks groups),
  `admin-task-board-look` (card due line), `admin-subscriptions-layout` (Coming up soon).
- `FormWindow` in `src/app/components/admin/FormWindow.tsx`: the create and change window and bottom sheet. Used by:
  `admin-form-window`, `admin-task-board-look` (places the Add task, Rename, Add column and Manage tags triggers),
  `admin-subscriptions-layout` (toolbar triggers open the income and tag windows).
- `Modal` in `src/app/components/admin/Modal.tsx`: the neutral dialog primitive under both `FormWindow` and
  `TaskModal`. Used by: `admin-task-board-look`.
- `useFormWindow` in `src/app/components/admin/useFormWindow.ts`: a window's dirty flag and form id, and the props for
  `FormWindow` and its form. Used by: `admin-wording-and-knowledge-base`.
- `saveLabel` and `addLabel` in `src/lib/admin/formWords.ts`: the "Save <thing>" and "Add <thing>" words. Used by:
  `admin-form-window`, `admin-subscriptions-layout`, `admin-wording-and-knowledge-base`.
- `openingMonthIndex`, `monthIndexAfterKey` and `yearMonthDetail` in `src/lib/admin/spendingFigures.ts`: the yearly
  chart's month choice. Used by: `admin-subscriptions-layout`.
- Reused, not rebuilt: `TaskModal`'s dialog behaviour, moved unchanged into `Modal` (dialog shell, focus trap,
  scroll lock) and `LeaveGuardProvider` /
  `useLeaveGuard` (`reportDirty`, `confirmLeave`, the Stay / Leave without saving prompt) for the window;
  `useLockedAction` (one save at a time; a second press of Save does nothing) in every form that moves into a window;
  `BAR_ICONS` of `PanelNav.tsx` for the menu icons; `dueState` and `DUE_LABELS` of `src/lib/admin/taskDue.ts` for the
  card labels (a `DueState` value is passed to `StatusLabel` as its kind, so a due state with no look is a compile
  error); `MY_TASKS_TEXTS`, `countText` and `shownTitles` of `src/lib/admin/taskOverview.ts`; `isComingUp` and
  `COMING_UP_TEXT` of `src/lib/admin/subscriptionRenewal.ts`; `buildYearBars`, `monthLineText`, `incomeLineText` of
  `spendingFigures.ts`; `currentSpendingMonth` of `src/lib/admin/spending.ts`; `useSpending` (still used only by
  `SpendingArea.tsx`); `BudgetSwatchList.tsx` and `sliceColour` of `budgetSlices.ts` for the month breakdown's
  swatches. Used by: `admin-shell-and-overview`, `admin-form-window`, `admin-task-board-look`,
  `admin-subscriptions-layout`.

## Extension points

- Status label kinds: `src/app/components/admin/StatusLabel.tsx` `STATUS_LOOKS` (`Record<StatusKind, { tone, icon
  }>`). A slice extends it by adding its kind to `StatusKind` and one entry with its tone and icon; a kind used with
  no entry is a compile error. `admin-type-and-status-styles` adds `failed` (danger); `admin-shell-and-overview` adds
  `overdue` (danger, alert icon), `due-this-week` (warning) and `in-progress` (success); `admin-task-board-look` adds
  `due-today` (warning, the same tone as Due this week); `admin-subscriptions-layout` adds `coming-up` (warning). Used
  by: `admin-type-and-status-styles`, `admin-shell-and-overview`, `admin-task-board-look`,
  `admin-subscriptions-layout`.
- Button kinds: `src/app/components/admin/formParts.tsx` `ButtonKind` and `buttonProps(kind)`, mapped through a
  `Record<ButtonKind, string>` to the classes of `controls.module.css` (amended by thermos R23). A slice extends it by
  adding a kind to `ButtonKind`, its class in `controls.module.css` and its entry in the record; a button picks its
  look with `buttonProps(kind)` and never writes the ink fill or an inline button style itself. Used by: `admin-type-and-status-styles`, `admin-shell-and-overview`,
  `admin-form-window`, `admin-task-board-look`, `admin-subscriptions-layout`, `admin-wording-and-knowledge-base`.
- Form things: `src/lib/admin/formWords.ts` `FORM_THINGS` (`Record<FormThing, string>`). A slice extends it by adding
  the thing to `FormThing` and its word; `FormWindow`'s `thing` prop and `saveLabel` / `addLabel` take only a
  `FormThing`, so a form with no word is a compile error. Used by: `admin-form-window`, `admin-subscriptions-layout`,
  `admin-wording-and-knowledge-base`.
- Admin status tokens: `src/app/globals.css` `--status-danger`, `--status-warning`, `--status-success` in the two admin
  token blocks, read only by `controls.module.css`. A new status look is a tone of these three, never a new colour
  (intent §3). Used by: `admin-type-and-status-styles`, `admin-shell-and-overview`, `admin-task-board-look`,
  `admin-subscriptions-layout`.
- Dialog shell (reused, older than the map; amended by thermos R24): the dialog behaviour of
  `src/app/components/admin/TaskModal.tsx` moves unchanged into `src/app/components/admin/Modal.tsx`, on which both
  `FormWindow` and `TaskModal` build; no second dialog component or library, and a new kind of window builds on
  `FormWindow`, not on a new shell. Used by: `admin-form-window`, `admin-task-board-look`.
- Form window hook (amended by thermos R21): `src/app/components/admin/useFormWindow.ts`. A host that opens a
  `FormWindow` calls it once per window and spreads its props on the window and the form. Used by:
  `admin-wording-and-knowledge-base`.
- Unsaved-changes guard (reused, older than the map): `src/app/components/admin/LeaveGuard.tsx` (`reportDirty`,
  `confirmLeave`). `FormWindow` is the reporter while it is open; an editor whose form moves into the window
  (`ListEditor.tsx`, `NotesEditor.tsx`) passes its existing unsaved flag as `dirty` and stops calling `reportDirty`
  itself, so there is one reporter at a time. Used by: `admin-form-window`.
- Bottom bar icons (reused, recorded by customizable-admin-navigation): `PanelNav.tsx` `BAR_ICONS`, now also read by
  the side menu and the Menu sheet. Used by: `admin-shell-and-overview`.

## Boundaries

- B1: `src/app/components/admin/TaskModal.tsx` is imported only by `src/app/components/admin/BoardColumn.tsx`.
- B2: `src/app/components/admin/FormWindow.tsx`, once it exists, imports `./Modal` and `./LeaveGuard` and does not
  import `./TaskModal`.
- B3: No file under `src/` imports, and `package.json` does not list, a dialog or modal package (`@radix-ui/`,
  `@headlessui/`, `react-modal`, `@reach/dialog`, `vaul`).
- B4: The custom properties `--status-danger`, `--status-warning` and `--status-success` are named only in
  `src/app/globals.css` and `src/app/components/admin/controls.module.css` among the files under `src/`.
- B5: In `src/app/globals.css` every declaration of a `--status-` custom property is inside a rule whose selector
  contains `[data-admin-root]`.
- B6: `src/app/components/admin/controls.module.css` is imported only by `src/app/components/admin/formParts.tsx` and
  `src/app/components/admin/StatusLabel.tsx`.
- B7: Among the files under `src/app/components/admin/`, only `StatusLabel.tsx` imports an alert icon from
  `lucide-react` (`TriangleAlert`, `AlertTriangle`, `CircleAlert`, `AlertCircle`, `OctagonAlert`).
- B8: Among the files under `src/app/components/admin/`, a fill of `var(--foreground)` (`background`,
  `background-color` or `backgroundColor` set to it) is written only in `formParts.tsx` and `picker.module.css` (staged: becomes `controls.module.css` with fix R23).
- B9: `recharts` is imported only by `src/app/components/admin/BurndownChart.tsx`, `SubscriptionPie.tsx`,
  `MonthlyBudgetPie.tsx` and `YearlySpendingBars.tsx`.
- B10: No file under `src/app/components/admin/` or `src/lib/admin/` names `localStorage` or `sessionStorage`.
- B11: No file under `src/` outside `src/app/components/admin/` and `src/app/bright-warm-greenhouse/` imports from
  `src/app/components/admin/` or imports `@/lib/admin/formWords`.
- B12: `src/lib/admin/formWords.ts`, once it exists, has no import statement.
- B13: No spec under `e2e/` other than `e2e/admin-panel-redesign-design.spec.ts` contains `.skip(`, `.fixme(`,
  `.only(` or `test.fail(`.
- B14: No file under `src/app/components/admin/` contains the text `dark:`.
- B15: `src/app/components/admin/Modal.tsx`, once it exists, is imported only by
  `src/app/components/admin/TaskModal.tsx` and `src/app/components/admin/FormWindow.tsx`, and both import `./Modal`.
- B16: No file under `src/` outside `src/app/components/admin/` names `buttonStyle` or `BUTTON_KINDS` (staged: widens to all of `src/` with fix R23).
- B17: `src/app/components/admin/useFormWindow.ts`, once it exists, imports only `react`, and is imported by
  `BoardColumn.tsx`, `TagManager.tsx`, `SubscriptionIncome.tsx`, `SpendingCards.tsx`, `SpendingOffsets.tsx`,
  and `MonthlySpending.tsx` of `src/app/components/admin/` (staged: `SubscriptionTagManager.tsx` joins with fix R22).

## Loads

This goal adds no read. Every load it touches keeps its own failure state and its way to try again: the menu
counts (`counts.ts`), My tasks ("Your tasks could not be loaded.", never a zero count), the board (`useTaskBoard`),
the lists (`ListEditor`'s Try again), the notes (`useNotesList`), the subscriptions, income, tags, payments
(`SubscriptionsSection.tsx` and its hooks) and the spending data (`useSpending`, whose sequence guard already ignores
an overtaken read). The yearly chart's month choice works only on the `YearBars` the existing load produced: while the
year's amounts are loading it shows today's loading line, when they failed it shows today's note and no month total,
and changing the year resets the choice to `openingMonthIndex`. A save inside a window that fails keeps the window
open with every field as typed, shows one `ErrorMessage` and leaves Save enabled for another try; nothing about the
save's request changes.

## Slices

### admin-type-and-status-styles
Adds:
- `src/app/components/admin/controls.module.css`
- `src/app/components/admin/StatusLabel.tsx`
Changes:
- `src/app/globals.css`
- `src/app/components/admin/formParts.tsx`
- `src/app/components/admin/AdminPanel.tsx`
- `src/app/components/admin/PublishButton.tsx`
- `src/app/components/admin/panel.module.css`
- `src/app/components/admin/taskBoard.module.css`
- `src/app/components/admin/subscriptions.module.css`
- `src/app/components/admin/notes.module.css`
- `src/app/components/admin/entryList.module.css`
- `src/app/components/admin/imagePicker.module.css`
- `src/app/components/admin/postEditor.module.css`
- `src/app/components/admin/searchBar.module.css`
- `src/app/components/admin/BlogPostsEditor.tsx`
- `src/app/components/admin/BoardConfirms.tsx`
- `src/app/components/admin/BottomBarPicker.tsx`
- `src/app/components/admin/CertificationsEditor.tsx`
- `src/app/components/admin/HistoryPanel.tsx`
- `src/app/components/admin/ImageLibrary.tsx`
- `src/app/components/admin/ListEditor.tsx`
- `src/app/components/admin/MyTasksCard.tsx`
- `src/app/components/admin/Overview.tsx`
- `src/app/components/admin/PostBodyField.tsx`
- `src/app/components/admin/PostBodyVisual.tsx`
- `src/app/components/admin/PostImagePicker.tsx`
- `src/app/components/admin/PostPreview.tsx`
- `src/app/components/admin/ProfileEditor.tsx`
- `src/app/components/admin/ReminderToggle.tsx`
- `src/app/components/admin/SearchBar.tsx`
- `src/app/components/admin/SubscriptionEntry.tsx`
- `src/app/components/admin/SubscriptionTagChoice.tsx`
- `src/app/components/admin/TagManager.tsx`
- `src/app/components/admin/TagParts.tsx`
- `src/app/components/admin/TaskBoard.tsx`
- `src/app/components/admin/TaskChecklist.tsx`
- `src/app/components/admin/TaskForm.tsx`
- `src/app/components/admin/TaskLinks.tsx`
- `src/app/components/admin/TaskNotes.tsx`
- `src/app/components/admin/TaskTagsEditor.tsx`
- `src/app/components/admin/TaskTime.tsx`
- `src/app/components/admin/TechStackEditor.tsx`
Uses: admin status tokens, `BUTTON_KINDS` (Publish takes `primary`, the theme control `quiet`), `ErrorMessage` (every
existing `role="alert"` message in the files above, apart from the sign-in card's, is rendered through it with its
words unchanged, and the old error classes `.alert`, `.tagAlert`, `.checklistAlert`, `.noteAlert`, `.timeAlert`,
`.fieldAlert`, `.tagChoiceAlert`, `.linkError`, `.error`, `.pickerNote` as an error are removed once unused),
`StatusLabel` (kind `failed` on Publish's failure message), the type scale under `[data-admin-shell]`.

### admin-shell-and-overview
Adds:
Changes:
- `src/app/components/admin/AdminPanel.tsx`
- `src/app/components/admin/PanelNav.tsx`
- `src/app/components/admin/PublishButton.tsx`
- `src/app/components/admin/PublishStatus.tsx`
- `src/app/components/admin/Overview.tsx`
- `src/app/components/admin/MyTasksCard.tsx`
- `src/app/components/admin/StatusLabel.tsx`
- `src/app/components/admin/panel.module.css`
- `src/lib/admin/taskOverview.ts`
Uses: status label kinds (adds `overdue`, `due-this-week`, `in-progress`; each My tasks group heading is a
`StatusLabel` with its word from `MY_TASKS_TEXTS` and its count as the pill, a group with no task shows 0 and the
unreadable list shows only "Your tasks could not be loaded."), `BUTTON_KINDS`, bottom bar icons (`BAR_ICONS` in
`SectionList`), `ErrorMessage`. The counting rules of `taskOverview.ts` are unchanged; only a text helper may change
if the count moves into the pill.

### admin-form-window
Adds:
- `src/app/components/admin/FormWindow.tsx`
- `src/lib/admin/formWords.ts`
Changes:
- `src/app/components/admin/TaskModal.tsx`
- `src/app/components/admin/taskBoard.module.css`
- `src/app/components/admin/TaskBoard.tsx`
- `src/app/components/admin/BoardColumn.tsx`
- `src/app/components/admin/TaskForm.tsx`
- `src/app/components/admin/NameForm.tsx`
- `src/app/components/admin/TagManager.tsx`
- `src/app/components/admin/ListEditor.tsx`
- `src/app/components/admin/ExperienceEditor.tsx`
- `src/app/components/admin/ProjectsEditor.tsx`
- `src/app/components/admin/CertificationsEditor.tsx`
- `src/app/components/admin/TechStackEditor.tsx`
- `src/app/components/admin/BlogPostsEditor.tsx`
- `src/app/components/admin/NotesEditor.tsx`
- `src/app/components/admin/NoteForm.tsx`
- `src/app/components/admin/SubscriptionsSection.tsx`
- `src/app/components/admin/SubscriptionIncome.tsx`
- `src/app/components/admin/SubscriptionTagManager.tsx`
- `src/app/components/admin/SpendingCards.tsx`
- `src/app/components/admin/MonthlySpending.tsx`
- `src/app/components/admin/SpendingOffsets.tsx`
- `src/app/components/admin/subscriptions.module.css`
- `src/app/components/admin/entryList.module.css`
- `src/app/components/admin/notes.module.css`
Uses: `FormWindow` (dialog shell, unsaved-changes guard), form things (`saveLabel`, `addLabel`), `BUTTON_KINDS`,
`ErrorMessage`, `useLockedAction`. Each form keeps its fields, checks, messages, request and lock; only where it is
rendered and its Save words change. The forms in windows: Add task (`BoardColumn.tsx`), Add column and Rename column
(`NameForm.tsx` from `TaskBoard.tsx` and `BoardColumn.tsx`), Manage tags (`TagManager.tsx`), Add and Edit entry of
Experience, Projects, Certifications, Tech stack and Blog posts (the one form host in `ListEditor.tsx`, wide), Add and
Edit note (`NoteForm.tsx` from `NotesEditor.tsx`, wide), Add and Edit subscription, Monthly income, subscription tags,
cards, spending amount and repayments. The change form of a task stays in the opened task dialog, which is already a
window; task notes, checklist items, time entries and links stay inline in it.

### admin-task-board-look
Adds:
- `src/app/components/admin/Modal.tsx`
Changes:
- `src/app/components/admin/TaskBoard.tsx`
- `src/app/components/admin/BoardColumn.tsx`
- `src/app/components/admin/BoardDnd.tsx`
- `src/app/components/admin/TaskFilters.tsx`
- `src/app/components/admin/StatusLabel.tsx`
- `src/app/components/admin/taskBoard.module.css`
- `src/app/components/admin/TaskModal.tsx`
- `src/app/components/admin/FormWindow.tsx`
- `src/app/components/admin/formWindow.module.css`
Uses: status label kinds (adds `due-today`; the card's due line is `<StatusLabel kind={due} text={dueLabel(due)} />`
from `dueState`, so Overdue matches My tasks' red and Due today Due this week's orange), `BUTTON_KINDS` (`quiet`
column actions, `addRow` for "Add task" at the end of each lane), `FormWindow` (triggers only). The due rule, the
filters, moving and counting are unchanged. Thermos fix R24 (hosted here): `Modal.tsx` takes the dialog behaviour
out of `TaskModal.tsx`; `TaskModal` and `FormWindow` both build on it and `FormWindow` no longer imports `TaskModal`
(B1, B2, B15). The DOM the specs read is kept: the dialog role and name, `data-task-scrim` and `data-sheet` on the
scrim, the Close button, the busy rule, Escape inside a nested control not closing the window, and the scrim
mousedown keeping focus.

### admin-subscriptions-layout
Adds:
- `src/app/components/admin/SubscriptionsToolbar.tsx`
- `src/app/components/admin/YearMonthChoice.tsx`
Changes:
- `src/app/components/admin/SubscriptionsSection.tsx`
- `src/app/components/admin/SubscriptionIncome.tsx`
- `src/app/components/admin/SubscriptionTagManager.tsx`
- `src/app/components/admin/SubscriptionTagFilter.tsx`
- `src/app/components/admin/SubscriptionTotals.tsx`
- `src/app/components/admin/SubscriptionEntry.tsx`
- `src/app/components/admin/SpendingArea.tsx`
- `src/app/components/admin/YearlySpending.tsx`
- `src/app/components/admin/YearlySpendingBars.tsx`
- `src/app/components/admin/StatusLabel.tsx`
- `src/app/components/admin/subscriptions.module.css`
- `src/lib/admin/spendingFigures.ts`
Uses: status label kinds (adds `coming-up`, rendered by `SubscriptionEntry.tsx` with `COMING_UP_TEXT` when
`isComingUp` holds), `FormWindow` (toolbar triggers), `addLabel`, `BUTTON_KINDS`, `openingMonthIndex`,
`monthIndexAfterKey`, `yearMonthDetail`. Order of `SubscriptionsSection.tsx`: page title, `SubscriptionsToolbar`, the
monthly totals, the subscriptions list, then the spend pie (`SubscriptionBudget`), then `SpendingArea`, which renders
its charts (monthly budget pie, yearly bars) before its cards, amounts and repayments areas. `SpendingArea.tsx` stays
the only user of `useSpending` and passes `currentSpendingMonth(today)` to `YearlySpending`. Every figure and rule of
the charts is unchanged.

### admin-wording-and-knowledge-base
Adds:
- `src/app/components/admin/useFormWindow.ts`
Changes:
- `src/lib/admin/formWords.ts`
- `src/app/components/admin/KnowledgeBase.tsx`
- `src/app/components/admin/UsageLine.tsx`
- `src/app/components/admin/notes.module.css`
- `src/app/components/admin/AssistantChat.tsx`
- `src/app/components/admin/TagManager.tsx`
- `src/app/components/admin/TagParts.tsx`
- `src/app/components/admin/TaskTagsEditor.tsx`
- `src/app/components/admin/SubscriptionTagManager.tsx`
- `src/app/components/admin/SpendingCards.tsx`
- `src/app/components/admin/TaskNotes.tsx`
- `src/app/components/admin/BoardColumn.tsx`
- `src/app/components/admin/TaskChecklist.tsx`
- `src/app/components/admin/ProfileEditor.tsx`
- `src/app/components/admin/SprintPanel.tsx`
- `src/lib/admin/taskColumns.ts`
- `src/lib/admin/notes.ts`
- `src/lib/admin/history.ts`
- `src/lib/admin/subscriptionTags.ts`
- `src/lib/admin/subscriptions.ts`
- `src/lib/admin/taskTags.ts`
- `src/lib/admin/taskTime.ts`
- `src/lib/admin/taskNotes.ts`
- `src/lib/admin/taskMove.ts`
- `src/lib/admin/taskLinks.ts`
- `src/lib/admin/taskOverview.ts`
- `src/lib/admin/taskSprints.ts`
- `src/lib/admin/images.ts`
- `src/app/components/admin/formParts.tsx`
- `src/app/components/admin/controls.module.css`
- `src/app/components/admin/SubscriptionIncome.tsx`
- `src/app/components/admin/SpendingOffsets.tsx`
- `src/app/components/admin/MonthlySpending.tsx`
- `src/app/components/admin/SubscriptionsSection.tsx`
- `src/app/components/admin/AdminPanel.tsx`
- `src/app/components/admin/BlogPostsEditor.tsx`
- `src/app/components/admin/BoardConfirms.tsx`
- `src/app/components/admin/BurndownPanel.tsx`
- `src/app/components/admin/ExperienceEditor.tsx`
- `src/app/components/admin/HistoryPanel.tsx`
- `src/app/components/admin/ImageLibrary.tsx`
- `src/app/components/admin/LeaveGuard.tsx`
- `src/app/components/admin/ListEditor.tsx`
- `src/app/components/admin/NameForm.tsx`
- `src/app/components/admin/NoteForm.tsx`
- `src/app/components/admin/NoteList.tsx`
- `src/app/components/admin/NoteSubTopics.tsx`
- `src/app/components/admin/NotesEditor.tsx`
- `src/app/components/admin/PostBodyField.tsx`
- `src/app/components/admin/PostBodyVisual.tsx`
- `src/app/components/admin/PostPreview.tsx`
- `src/app/components/admin/ProjectsEditor.tsx`
- `src/app/components/admin/StudyPanel.tsx`
- `src/app/components/admin/SubscriptionEntry.tsx`
- `src/app/components/admin/SubscriptionTagChoice.tsx`
- `src/app/components/admin/SummaryView.tsx`
- `src/app/components/admin/TaskBoard.tsx`
- `src/app/components/admin/TaskDetails.tsx`
- `src/app/components/admin/TaskFilters.tsx`
- `src/app/components/admin/TaskForm.tsx`
- `src/app/components/admin/TaskLinks.tsx`
- `src/app/components/admin/TaskTime.tsx`
- `src/app/components/admin/TechStackEditor.tsx`
Uses: form things (adds `profile` and `sprint`; "Save profile" and "Save sprint" through `saveLabel`; "Add tag",
"Add card", "Add note" through `addLabel`), `BUTTON_KINDS`. Each word changes in its existing message module, never
as a second copy in a component. The segmented control keeps today's three buttons, their order and `aria-pressed`;
its look lives in `notes.module.css` with the chosen segment lifted on `--surface` and `--foreground` text. The usage
strip keeps its text and numbers at 14px or more, above the switch, with a rule below it. Thermos fixes hosted here
(the conveyor picks the last slice whose Steps name a finding's files): R21 adds `useFormWindow.ts` and moves the
window hosts onto it (B17); R22 gives `SubscriptionTagManager.tsx` one `Part` union with `new`, held in one place,
and its window props from `useFormWindow`; R23 moves the button kinds into classes of `controls.module.css`, makes
`buttonProps(kind)` return `className` and `data-variant`, replaces every `buttonStyle` use and deletes `buttonStyle`
and `BUTTON_KINDS` (B8, B16). Behaviour, words, the DOM and every computed colour and size stay as they are.
