# Subscriptions Order, Toolbar And Yearly Chart — Feature Specification

> Story: [story.md](story.md). Impact: [impact.md](impact.md). Design: docs/requirements/admin-panel-redesign-design.md.
> Version 2 · 2026-12-21

## 1. Scenarios

The story's Gherkin scenarios are the acceptance criteria. They are not copied here.

| Scenario (story.md) | Test rows |
| --- | --- |
| Owner sees the toolbar, monthly totals and subscriptions before any chart, with no form open | E2E-12 (Step 5), E2E-13, E2E-16 (Step 4) |
| Owner sees the first subscription on the first phone screen | E2E-14 |
| Owner scrolls the Subscriptions toolbar sideways on a phone | E2E-15 |
| Owner opens the yearly chart on the right month | E2E-01, E2E-04, E2E-05 |
| Owner chooses another month on the yearly chart | E2E-02, E2E-06, E2E-09 |
| Owner chooses a month with nothing recorded | E2E-03, E2E-07 |
| Owner lists every month from the yearly chart | E2E-08 |
| Subscription due soon is marked in the warning colour with its word and icon | E2E-10, E2E-11 |

## 2. Decisions

- D1 — New order of `SubscriptionsSection.tsx`: page title, `SubscriptionsToolbar`, the notices, the monthly totals, the subscriptions list, the spend pie (`SubscriptionBudget`), `SpendingArea` (monthly pie, yearly bars, then the cards, amounts and repayments areas), then the income box and the Tags area. The two tail boxes keep their content; only their place changes (story assumption 1). [auto]
- D2 — The toolbar holds today's buttons with today's words: "Add subscription", the income button ("Set income" or "Change income"), "Add tag" (`addLabel("tag")`) and the tag filter group. Each opens what it opens today. The income button shows only when the income is loaded (not loading, not failed) and "Add tag" only when the tags did not fail, exactly as today. The income line and failure note stay in the income box, the tag list with Rename and Delete stays in the Tags area. [auto]
- D3 — The windows stay owned by `SubscriptionIncome` and `SubscriptionTagManager`: each gets a controlled prop for opening its create window (`open` / `onOpenChange` for income; `creating` / `onCreatingChange` for the new-tag window) and loses its own trigger button. The section holds those two booleans. Rename and Delete tag stay in the Tags area. [auto]
- D4 — Toolbar shape (spacing values are the implementer's, bounded by E2E-14 and E2E-15): `role="group"` named "Subscriptions toolbar", one flex row, `flex-wrap: nowrap`, `overflow-x: auto`, each control `flex: none` and at least 44 px high. Only the toolbar scrolls sideways; the page stays within the viewport down to 375 px. [auto]
- D5 — The tag filter's count line and its two empty messages leave the toolbar row: `SubscriptionTagFilter.tsx` keeps its default export for the button group and gains the named export `SubscriptionFilterStatus` for the `role="status"` count and the empty message, which the section renders right under the toolbar. Order from the top: toolbar, filter status, notices, monthly totals, subscriptions (D1). Texts and rules are unchanged. [auto]
- D6 — "Coming up soon" becomes `StatusLabel` kind `coming-up` (tone `warning`, icon `CalendarClock`, the same colour as Due this week) with text `COMING_UP_TEXT`, rendered in `SubscriptionEntry.tsx` under today's `isComingUp` rule. The `.soon` class is removed. [human: intent §5]
- D7 — Month choice: `YearMonthChoice` shows twelve buttons (visible text the three-letter month, accessible name the full month name, `aria-pressed` on the chosen one) as a roving-focus group named "Months of the year": the chosen button has `tabIndex` 0, the others -1. Arrow keys act only while a button of the group has focus: they move the choice and the focus. Left and Up go earlier, Right and Down later, stopping at January and December (story assumption 7). A click or tap on a button, or on a month's bar, chooses that month. [auto]
- D8 — The chosen month is `{ year, index }` in `YearlySpending` state, and a choice made for another year is ignored, so a year change shows `openingMonthIndex` again without an effect. Nothing is stored (story assumption 11). [auto]
- D9 — A month counts as recorded when a stored amount exists for Cash or for a card in the chart's currency in that month (even 0, or reduced to 0 by payments or repayments). `buildYearBars` sets `BarMonth.recorded` so; the Subscriptions segment, present every month, never counts. A month that is not recorded shows "Nothing recorded" and no figures, even though the lists below it may show Subscriptions. [auto]
- D10 — "Show all months" is a button with `aria-expanded` that shows the existing list named "Yearly spending amounts" (lines from `monthLineText`, unchanged, so older text assertions keep their text). The list is no longer shown until the toggle is on. A month choice from the list is a button inside each line: its name is the full month name, its click selects that month and keeps the list open. [auto]
- D11 — A month's detail is the month heading "<Month> <year>", the breakdown (one swatch row per segment: name and amount), then "Total: <amount>", and with an income "Income: <amount>" and "Left over: <amount>", or "Over income by <amount>" when spending is above the income. All amounts use `amountText` of the chart's one currency. Without an income there is no income and no left over line. [auto]
- D12 — Failure and loading: while the year loads the section shows today's loading line and no month buttons; when the year could not be read it shows today's note and neither a month choice nor a total. The existing year select, income line, sources list and not-included notes stay as they are. [auto]
- D13 — Client-work shape: JSX, CSS-module classes and React state only (props, state, derived values). Do not move or replace rendered DOM by hand, do not call `.click()` or `.focus()` on elements found with `document.querySelector`, do not patch browser globals or add capture listeners on `document`, no module-level mutable state, no `setState` in an effect to open a window or reset the choice. [auto]
- D14 — Older frontend specs that break on the new layout are updated to the new UI, never deleted or skipped (owner's standing rule); their change is locators and the added "Show all months" press only, keeping what each test checks. [human: intent §5]
- D16 — Focus: after a create window opened from the toolbar closes (income, new tag), focus returns to the toolbar button that opened it; the section keeps the button refs and `SubscriptionTagManager` drops its own `newRef`. Rename and Delete tag keep their own focus handling. [auto]
- D15 — The phone check uses a 390 × 844 viewport; a section with no subscriptions keeps its existing empty message and expects no first subscription (story boundary). [auto]

## 3. Contract

### Shared pieces
- `src/lib/admin/spendingFigures.ts` (pure, relative imports only): `BarMonth` gains `recorded: boolean`. New exports:
  - `openingMonthIndex(bars: YearBars, currentMonth: string): number` — `currentMonth` is `"YYYY-MM"` from `currentSpendingMonth(today)`. Returns the current month's index when `bars.year` equals its year and that month is recorded; else the index of the last recorded month of the year; else, when none is recorded, the current month's index if `bars.year` is the current year and 0 otherwise. With no months (unreadable) the same fallback applies.
  - `monthIndexAfterKey(index: number, key: string): number | null` — `ArrowLeft` and `ArrowUp` give `max(0, index-1)`, `ArrowRight` and `ArrowDown` give `min(11, index+1)`, any other key null.
  - `yearMonthDetail(bars: YearBars, index: number): { name: string; segments: BarSegment[]; totalCents: number; incomeCents: number | null; leftOverCents: number | null; recorded: boolean }` — left over is income minus total, null without income.
  - `YEAR_BARS_TEXTS` gains `nothingRecorded: "Nothing recorded"`, `showAll: "Show all months"`, `monthsLabel: "Months of the year"`, `breakdownLabel: "Month breakdown"`; and `detailTotalText(currency, cents)` → `Total: <amountText>`, `detailIncomeText` → `Income: <amountText>`, `detailLeftOverText(currency, cents)` → `Left over: <amountText>` or, for a negative value, `Over income by <amountText of the absolute value>`.
- `YearMonthChoice.tsx`: `YearMonthChoice(props: { bars: YearBars; chosen: number; onChoose(index: number): void })`. It renders the month group, the detail, the "Show all months" toggle and its list. The swatch rows use `BudgetSwatchList` and `sliceColour`.
- `YearlySpendingBars.tsx`: props gain `chosen: number` and `onChoose(index: number): void`. The wrapper carries `data-chosen-month="<chosen+1>"`; a month's bar segments are drawn at full opacity when chosen and at `fillOpacity` 0.45 otherwise (a `Cell` per month); each `Bar` has `onClick={(_, index) => onChoose(index)}`. It stays the one Recharts file of the yearly chart (design B9).
- `YearlySpending.tsx` gains the prop `currentMonth: string`; `SpendingArea.tsx` passes `currentSpendingMonth(props.today)` and stays the only user of `useSpending`.
- `StatusLabel.tsx`: `StatusKind` gains `"coming-up"`; `STATUS_LOOKS["coming-up"] = { tone: "warning", icon: CalendarClock }`.
- `SubscriptionsToolbar.tsx`: `SubscriptionsToolbar(props: { onAddSubscription(): void; income: { label: string; onOpen(): void } | null; onAddTag: (() => void) | null; filter: React.ReactNode })`. Buttons use `buttonProps("secondary")`, "Add subscription" uses `buttonProps("primary")` (the page's one create button). Imports `addLabel` of `@/lib/admin/formWords`.
- `SubscriptionTagFilter.tsx`: default export renders only the button group; `SubscriptionFilterStatus(props: { choice; shown: number; total: number })` renders the count and the empty messages with today's texts.

### Visible text
New: "Subscriptions toolbar" (group name), "Months of the year", "Month breakdown", "Nothing recorded", "Show all months", "Total: <amount>", "Income: <amount>", "Left over: <amount>", "Over income by <amount>". Every other word is today's: "Add subscription", "Set income", "Change income", "Add tag", "Tag filter", "Untagged", "Clear filter", "Coming up soon", "Yearly spending", "Chart year", "Yearly spending amounts", "Income line: <amount>".

### Must not
No new route, table, store, hook, dependency, setting or word beyond the list above; no change to `useSpending`, to any figure the charts already compute, to `monthLineText`, to `isComingUp`, or to the cards, amounts, repayments and tag forms and their windows; no public page change; nothing stored for the month choice.

## 4. Test rows

Rows E2E-01…E2E-03 load `src/lib/admin/spendingFigures.ts` in plain Node as `e2e/yearly-spending-bars.spec.ts` E2E-05 does. The others are in `e2e/admin-subscriptions-layout.spec.ts`, signed in as the owner on the built site, opening Subscriptions from the menu, the server clock set to the day named, the spending stand-in seeded through the existing owner routes. "Recorded" means a Cash amount saved for that month in SGD, income SGD 3000.00.

| ID | Scenario | Method | Start | Action | Expected |
| --- | --- | --- | --- | --- | --- |
| E2E-01 | Owner opens the yearly chart on the right month | e2e | Bars with `bars.year` 2026 built with `buildYearBars` with Cash recorded in March, June and December | Call `openingMonthIndex(bars, "2026-12")`, with only March and June recorded `("2026-12")`, with March, June and December recorded `("2026-06")`, with nothing recorded `("2026-12")` and `("2027-03")` for 2026 bars, with nothing recorded and no months (unreadable) `("2026-04")` | 11; 5; 5; 11; 0; 3 |
| E2E-02 | Owner chooses another month on the yearly chart | e2e | none | Call `monthIndexAfterKey` with (5, "ArrowRight"), (5, "ArrowDown"), (5, "ArrowLeft"), (5, "ArrowUp"), (0, "ArrowLeft"), (0, "ArrowUp"), (11, "ArrowRight"), (11, "ArrowDown"), (5, "Enter") | 6; 6; 4; 4; 0; 0; 11; 11; null |
| E2E-03 | Owner chooses a month with nothing recorded | e2e | Bars with income 300000 cents, Subscriptions 1500 cents a month and Cash 2000 cents recorded in June only | Read `bars.months[5].recorded` and `[3].recorded`; call `yearMonthDetail(bars, 5)` and `(bars, 3)`; then bars where Cash recorded in June is 351500 cents | June recorded true, April false; June detail has totalCents 3500, incomeCents 300000, leftOverCents 296500, recorded true and two segments; April detail has recorded false; with Cash 351500 the total is 353000, the left over is -53000 and `detailLeftOverText("SGD", -53000)` equals "Over income by SGD 530.00" |
| E2E-04 | Owner opens the yearly chart on the right month | e2e | Clock 2026-12-10; Cash SGD 20.00 recorded for March, June and December 2026 (December 35.00), one subscription SGD 15.00 monthly, income 3000.00 | Open Subscriptions, look at the Yearly spending group | The button named "December" has `aria-pressed="true"` and the other eleven "false"; the detail heading reads "December 2026" and shows "Total: SGD 50.00", "Income: SGD 3,000.00" and "Left over: SGD 2,950.00" and a row for "Subscriptions" and a row for "Cash" |
| E2E-05 | Owner opens the yearly chart on the right month | e2e | Clock 2026-12-10; Cash recorded for March and June 2026 only (June 40.00) | Open Subscriptions | "June" is the pressed button and the detail heading reads "June 2026" with "Total: SGD 55.00" |
| E2E-06 | Owner chooses another month on the yearly chart | e2e | As E2E-04, March total 20.00 plus subscription | Count owner write requests (POST, PUT, PATCH, DELETE to `/api/admin/`) from now; click "March"; press ArrowRight then ArrowDown with focus on it; click the third `.recharts-bar-rectangle` (index 2) inside the wrapper labelled "Bar chart of the year's spending" with the pointer | After the click the detail heading is "March 2026" with "Total: SGD 35.00" and "Left over: SGD 2,965.00"; after ArrowRight and ArrowDown "May 2026" is pressed and focus is on it; after the bar click "March 2026" shows again, `data-chosen-month` of the chart wrapper is "3"; zero write requests were sent |
| E2E-07 | Owner chooses a month with nothing recorded | e2e | As E2E-04 (April has no recorded amount) | Click "April"; then click "May" | After "April" the group shows "Nothing recorded" and no "Total:" text and no "Left over:" text; the "April" button is pressed and "May" is still enabled; after "May" the heading is "May 2026" and shows "Nothing recorded" again |
| E2E-08 | Owner lists every month from the yearly chart | e2e | As E2E-04 | Check the list named "Yearly spending amounts"; press "Show all months"; click the button named "June" inside the list | Before the press the list is not on the page; after it the list has 12 items starting "January: " and ending "December: Subscriptions SGD 15.00, Cash SGD 35.00", the toggle has `aria-expanded="true"`; after the click "June" is pressed and the detail heading reads "June 2026" while the list is still open; a second press of the toggle removes the list |
| E2E-09 | Owner chooses another month on the yearly chart | e2e | As E2E-04 with an income | Click "January" and press ArrowLeft; click "December" and press ArrowRight; focus the "Chart year" select and press ArrowDown (a native select may change its year, so the test then reselects 2026 with `selectOption`); then `selectOption` "2025" (an option of the year select) | After ArrowLeft on January the pressed button is still "January"; after ArrowRight on December it is still "December"; the key on the select moves no month button (with the year back at 2026 "December" is still the pressed one); after the year changes to 2025 (nothing recorded, not the current year) "January" is pressed and the group shows "Nothing recorded" |
| E2E-10 | Subscription due soon is marked in the warning colour with its word and icon | e2e | Clock 2026-12-10; "Soon Co" renews monthly on day 14; "Later Co" renews monthly on day 25; both themes | In light then dark theme open Subscriptions | In the "Soon Co" entry the text "Coming up soon" is inside an element with `data-tone="warning"` that contains an `svg`; its computed colour equals the resolved `--status-warning`; its contrast against the entry's resolved background is at least 4.5 : 1 in both themes; the element is a `StatusLabel` (`data-kind="coming-up"`) |
| E2E-11 | Subscription due soon is marked in the warning colour with its word and icon | e2e | [guard] Clock 2026-12-10; "Soon Co" renews 2026-12-17 (day 17, 7 days) and "Later Co" on day 25 | Open Subscriptions | "Soon Co" shows "Coming up soon"; "Later Co" shows no "Coming up soon" and no element with `data-kind="coming-up"` |
| E2E-12 | Owner sees the toolbar, monthly totals and subscriptions before any chart | e2e | 1280 px; two subscriptions in SGD and USD, tags "Work" and "Home", income set, one card, one recorded amount, one repayment | Open Subscriptions | Top positions increase in this order: group "Subscriptions toolbar", list "Monthly totals", list "Subscriptions", group "Spend by tag", group "Monthly budget", group "Yearly spending", group "Spending cards", group "Monthly spending", group "Repayments"; the "Monthly income" group and the "Subscription tags" group are below "Repayments"; no `dialog` exists and no `form` exists in the section |
| E2E-13 | Owner sees the toolbar, monthly totals and subscriptions before any chart | e2e | As E2E-12 | Press each of "Add subscription", "Change income" and "Add tag" in the toolbar, closing each window with Cancel; press "Rename tag Work" in the Tags area; press "Add card", the record button of the Cash row in the monthly spending area and "Add repayment" | Each opens its window with the dialog titles "Add subscription", "Monthly income", "Add tag", "Rename tag", "Add card", "Amount for Cash" and "Add repayment"; "Add subscription", "Change income" and "Add tag" are inside the toolbar group and are not found elsewhere on the page |
| E2E-14 | Owner sees the first subscription on the first phone screen | e2e | 390 × 844 viewport; subscriptions in SGD and USD (two totals), tags, income | Open Subscriptions through the Menu sheet, with no scrolling | The first entry's name heading in list "Subscriptions" is in the viewport (bottom edge at most 844) and `window.scrollY` is 0 |
| E2E-15 | Owner scrolls the Subscriptions toolbar sideways on a phone | e2e | 390 px and again 375 px; five tags with 20-letter names, income set | Open Subscriptions; read the toolbar; press Tab from "Add subscription" until focus is on the last tag button of the filter group (no filter is active, so "Clear filter" is absent and that is the last control) | The toolbar's `scrollWidth` is greater than its `clientWidth` and its computed `overflow-x` is auto; all toolbar buttons have tops within 2 px of each other and a height of at least 44 px; the focused last tag button has its right edge at most the viewport width after focus; the document's `scrollWidth` is at most 390 (375 on the second run) |
| E2E-16 | Owner sees the toolbar, monthly totals and subscriptions before any chart | e2e | 1280 px; "Soon Co" tagged "Work", "Later Co" untagged | Press the tag button "Work" in the toolbar's filter group; press "Clear filter" | The group named "Tag filter" is inside the toolbar; after "Work" the status "1 of 2 subscriptions" (today's `filterCountText`) is outside the toolbar, below it and above "Monthly totals", and only "Soon Co" is listed; after Clear both are listed and the status is gone |

## 8. Steps

### Step 1 — Month figures for the yearly chart

- **Tests:** E2E-01, E2E-02, E2E-03
- **Depends on:** none
- **Files:**
  - change `src/lib/admin/spendingFigures.ts`
  - add `e2e/admin-subscriptions-layout.spec.ts`
- **Risk:** low — pure additions plus one new field on `BarMonth`; every older figure is unchanged.
- **Verify:**
  - `npx playwright test e2e/admin-subscriptions-layout.spec.ts -g "E2E-01|E2E-02|E2E-03"` → 3 passed
  - `npx playwright test e2e/yearly-spending-bars.spec.ts -g "E2E-05" --workers=1` → 1 passed
- **Stop-if:** `BarMonth` objects are built anywhere but `buildYearBars` (grep `BarMonth`); the new `recorded` field would then be missing.
- **Notes:** `recorded` follows D9; reuse the stored-amount lookup `spendSources` already does (its `figureOf`) rather than a second lookup. The Node-import technique is the one of `e2e/yearly-spending-bars.spec.ts` E2E-05.

### Step 2 — Yearly chart opens on one month, with a month choice and an all-months list

- **Tests:** E2E-04, E2E-05, E2E-06, E2E-07, E2E-08, E2E-09
- **Depends on:** Step 1
- **Files:**
  - add `src/app/components/admin/YearMonthChoice.tsx`
  - change `src/app/components/admin/YearlySpending.tsx`
  - change `src/app/components/admin/YearlySpendingBars.tsx`
  - change `src/app/components/admin/SpendingArea.tsx`
  - change `src/app/components/admin/subscriptions.module.css`
  - change `e2e/admin-subscriptions-layout.spec.ts`
  - change `e2e/yearly-spending-bars.spec.ts`
  - change `e2e/monthly-card-spending-acceptance.spec.ts`
  - change `e2e/no-double-count-paid-subscriptions.spec.ts`
  - change `e2e/offsets-lower-card-month.spec.ts`
  - change `e2e/spending-friend-offsets-acceptance.spec.ts`
  - change `e2e/subscription-paid-by-card-acceptance.spec.ts`
- **Risk:** low — look and local state of one chart; no figure changes.
- **Verify:**
  - `npx playwright test e2e/admin-subscriptions-layout.spec.ts -g "E2E-04|E2E-05|E2E-06|E2E-07|E2E-08|E2E-09"` → 6 passed
  - `npx playwright test e2e/yearly-spending-bars.spec.ts e2e/monthly-card-spending-acceptance.spec.ts e2e/no-double-count-paid-subscriptions.spec.ts e2e/offsets-lower-card-month.spec.ts e2e/spending-friend-offsets-acceptance.spec.ts e2e/subscription-paid-by-card-acceptance.spec.ts --workers=1` → all passed
- **Stop-if:** a Recharts `Bar` `onClick` does not receive the month index in the installed version (`recharts` 3.11.3); then the click uses the chart's own `onClick` state and the Step reports it. `YearlySpending` is rendered anywhere but `SpendingArea.tsx`.
- **Notes:** Older specs read the "Yearly spending amounts" list at once; the test author adds the press of "Show all months" before each such read (and nothing else), and updates any locator of the old always-visible list the same way (grep `Yearly spending` in `e2e/`). Shapes forbidden: D13. Reuse `BudgetSwatchList`, `sliceColour`, `monthLineText` and `incomeLineText`; do not write a second list or swatch markup. The month group's and the toggle's controls use `buttonProps`.

### Step 3 — Coming up soon as a warning status label

- **Tests:** E2E-10, E2E-11
- **Depends on:** none
- **Files:**
  - change `src/app/components/admin/StatusLabel.tsx`
  - change `src/app/components/admin/SubscriptionEntry.tsx`
  - change `src/app/components/admin/subscriptions.module.css`
  - change `e2e/admin-subscriptions-layout.spec.ts`
  - change `e2e/subscription-renewals-coming-up.spec.ts`
  - change `e2e/subscriptions-tracker-acceptance.spec.ts`
  - change `e2e/assistant-manages-all-subscriptions-acceptance.spec.ts`
  - change `e2e/admin-type-and-status-styles.spec.ts`
- **Risk:** low — one label's look; the rule is untouched.
- **Verify:**
  - `npx playwright test e2e/admin-subscriptions-layout.spec.ts -g "E2E-10|E2E-11"` → 2 passed
  - `npx playwright test e2e/subscription-renewals-coming-up.spec.ts e2e/subscriptions-tracker-acceptance.spec.ts e2e/assistant-manages-all-subscriptions-acceptance.spec.ts e2e/admin-type-and-status-styles.spec.ts --workers=1` → all passed
- **Stop-if:** the computed `--status-warning` against `--surface` is below 4.5 : 1 in either theme (it is the earlier slice's token; report, do not recolour).
- **Notes:** `StatusLabel` is used with `as="p"` (default) so the line stays a block in the entry; no colour is written in `subscriptions.module.css` for it (design B4). E2E-11 is a `[guard]` titled row: the older rule already holds.

### Step 4 — The toolbar

- **Tests:** E2E-13, E2E-15, E2E-16
- **Depends on:** Step 2, Step 3
- **Files:**
  - add `src/app/components/admin/SubscriptionsToolbar.tsx`
  - change `src/app/components/admin/SubscriptionsSection.tsx`
  - change `src/app/components/admin/SubscriptionIncome.tsx`
  - change `src/app/components/admin/SubscriptionTagManager.tsx`
  - change `src/app/components/admin/SubscriptionTagFilter.tsx`
  - change `src/app/components/admin/subscriptions.module.css`
  - change `e2e/admin-subscriptions-layout.spec.ts`
  - change `e2e/add-subscriptions.spec.ts`
  - change `e2e/admin-form-window.spec.ts`
  - change `e2e/assistant-manages-subscription-tags.spec.ts`
  - change `e2e/assistant-records-income-and-spending.spec.ts`
  - change `e2e/change-and-delete-subscriptions.spec.ts`
  - change `e2e/filter-subscriptions-by-tag.spec.ts`
  - change `e2e/manage-subscription-tags.spec.ts`
  - change `e2e/set-monthly-income.spec.ts`
  - change `e2e/tag-a-subscription.spec.ts`
  - change `e2e/subscription-tags-and-budget-acceptance.spec.ts`
- **Risk:** low — moves three buttons and the filter into one row; no rule, figure or request changes.
- **Verify:**
  - `npx playwright test e2e/admin-subscriptions-layout.spec.ts -g "E2E-13|E2E-15|E2E-16"` → 3 passed
  - `npx playwright test e2e/add-subscriptions.spec.ts e2e/admin-form-window.spec.ts e2e/assistant-manages-subscription-tags.spec.ts e2e/assistant-records-income-and-spending.spec.ts e2e/change-and-delete-subscriptions.spec.ts e2e/filter-subscriptions-by-tag.spec.ts e2e/manage-subscription-tags.spec.ts e2e/set-monthly-income.spec.ts e2e/tag-a-subscription.spec.ts e2e/subscription-tags-and-budget-acceptance.spec.ts --workers=1` → all passed
- **Stop-if:** `SubscriptionIncome` or `SubscriptionTagManager` is used by a file other than `SubscriptionsSection.tsx` (grep); their props change would break it. A rule in a locked older test needs a changed assertion (not a locator) to pass: report instead of editing it.
- **Notes:** Grep `src/app/components/admin` for `SubscriptionIncome`, `SubscriptionTagManager`, `SubscriptionTagFilter` and `styles.toolbar` before editing and list any other user. Controlled props per D3, focus per D16, no hand-moved DOM (D13). The toolbar stays where today's toolbar is; the reorder is Step 5. Older specs: update only locators that depended on the old place of "Set income", "Change income", "Add tag" and the filter status.

### Step 5 — Totals and subscriptions before the charts, first entry on the phone screen

- **Tests:** E2E-12, E2E-14
- **Depends on:** Step 4
- **Files:**
  - change `src/app/components/admin/SubscriptionsSection.tsx`
  - change `src/app/components/admin/SubscriptionTotals.tsx`
  - change `src/app/components/admin/SpendingArea.tsx`
  - change `src/app/components/admin/subscriptions.module.css`
  - change `e2e/admin-subscriptions-layout.spec.ts`
  - change `e2e/admin-panel-redesign-thermos-f1.spec.ts`
  - change `e2e/assistant-answers-subscription-questions.spec.ts`
  - change `e2e/manage-spending-cards.spec.ts`
  - change `e2e/record-monthly-spending.spec.ts`
  - change `e2e/set-subscription-payment-method.spec.ts`
  - change `e2e/subscription-monthly-totals.spec.ts`
  - change `e2e/subscription-paid-by-card-thermos-t4.spec.ts`
  - change `e2e/subscription-pie-left-over.spec.ts`
  - change `e2e/subscription-spend-pie.spec.ts`
  - change `e2e/monthly-card-spending-acceptance.spec.ts`
  - change `e2e/no-double-count-paid-subscriptions.spec.ts`
  - change `e2e/offsets-lower-card-month.spec.ts`
  - change `e2e/spending-friend-offsets-acceptance.spec.ts`
  - change `e2e/subscription-paid-by-card-acceptance.spec.ts`
  - change `e2e/subscription-renewals-coming-up.spec.ts`
  - change `e2e/subscriptions-tracker-acceptance.spec.ts`
  - change `e2e/yearly-spending-bars.spec.ts`
- **Risk:** low — reorders existing pieces; no rule, figure or request changes.
- **Verify:**
  - `npx playwright test e2e/admin-subscriptions-layout.spec.ts -g "E2E-12|E2E-14"` → 2 passed
  - `npx playwright test e2e/admin-panel-redesign-thermos-f1.spec.ts e2e/assistant-answers-subscription-questions.spec.ts e2e/manage-spending-cards.spec.ts e2e/record-monthly-spending.spec.ts e2e/set-subscription-payment-method.spec.ts e2e/subscription-monthly-totals.spec.ts e2e/subscription-paid-by-card-thermos-t4.spec.ts e2e/subscription-pie-left-over.spec.ts e2e/subscription-spend-pie.spec.ts e2e/monthly-card-spending-acceptance.spec.ts e2e/no-double-count-paid-subscriptions.spec.ts e2e/offsets-lower-card-month.spec.ts e2e/spending-friend-offsets-acceptance.spec.ts e2e/subscription-paid-by-card-acceptance.spec.ts e2e/subscription-renewals-coming-up.spec.ts e2e/subscriptions-tracker-acceptance.spec.ts e2e/yearly-spending-bars.spec.ts --workers=1` → all passed
- **Stop-if:** a locked older test needs a changed assertion (not a locator or the order of concatenated text) to pass: report instead of editing it.
- **Notes:** Order per D1 and D5. Older specs: update only locators that depended on the old page order; text that concatenates the section's content may now read in the new order. E2E-14 may need tighter totals and entry spacing in `subscriptions.module.css` (values are the implementer's); no word changes. D13 forbids moving DOM by hand. `SubscriptionTotals.tsx` changes only if its heading level or spacing must change for the phone screen; `SpendingArea.tsx` only if the order of its areas needs it.


### Step 6 — thermos fix (Q1): BudgetSwatchList row text carries a node, no cast

- **Tests:** none new (structure-only; the existing specs below stay green).
- **Depends on:** Step 5
- **Files:**
  - change `src/app/components/admin/BudgetSwatchList.tsx`
  - change `src/app/components/admin/YearMonthChoice.tsx`
- **Reuse:** builds on the existing `BudgetSwatchList` and its `SwatchRow` type; no new file. The other callers (`MonthlyBudget.tsx`, `SubscriptionBudget.tsx`, `YearlySpending.tsx`) pass strings, which a wider `text` type accepts, so they are not edited.
- **Risk:** high — a shared component's exported type changes.
- **Done when:**
  - `SwatchRow` in `src/app/components/admin/BudgetSwatchList.tsx` types `text` as `React.ReactNode` (not `string`), and the list still renders `row.text` inside the same `<li>` after the swatch.
  - `src/app/components/admin/YearMonthChoice.tsx` contains no `as unknown as string` (and no other `as unknown` cast) and passes the name-and-amount fragment as `text` directly.
  - The "BudgetSwatchList only prints `text`" comment in `YearMonthChoice.tsx` is removed or reworded to match the widened type.
  - `MonthlyBudget.tsx`, `SubscriptionBudget.tsx` and `YearlySpending.tsx` still typecheck unchanged, and the markup the owner sees is unchanged.
- **Verify:**
  - `npm run typecheck`
  - `npm run lint:new`
  - `npx playwright test e2e/admin-subscriptions-layout.spec.ts e2e/yearly-spending-bars.spec.ts e2e/monthly-budget-pie.spec.ts e2e/subscription-tags-and-budget-acceptance.spec.ts e2e/monthly-card-spending-acceptance.spec.ts --workers=1` → all passed
- **Stop-if:** a locked test fails only because of the type change, or the fix needs an e2e file edited: report instead of editing it.

## Version history

| Version | Date | Change |
| --- | --- | --- |
| 2 | 2026-12-21 | Steps 1–5 |
| 2 (append) | 2026-12-21 | Step 6 added: thermos fix Q1 (append-only) |
