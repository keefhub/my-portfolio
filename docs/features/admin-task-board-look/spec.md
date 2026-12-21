# Task Board Lanes And Due Labels — Feature Specification

> Story: [story.md](story.md). Impact: [impact.md](impact.md). Design: docs/requirements/admin-panel-redesign-design.md.
> Version 3 · 2026-12-21

## 1. Scenarios

The story's Gherkin scenarios are the acceptance criteria. They are not copied here.

| Scenario (story.md) | Test rows |
| --- | --- |
| Owner opens the board and sees lanes of tasks with no form open | E2E-01 |
| Column actions read as quiet text actions | E2E-02 |
| Overdue task card leads with a red Overdue label and an alert icon | E2E-03 |
| Due-today task card leads with an orange Due today label | E2E-04 |
| Priority and due date show as chips on a plain card | E2E-05 |
| Finished task never shows an Overdue or Due today label | E2E-06 |
| Board on a phone keeps every lane and action reachable without sideways page scroll | E2E-07, E2E-08 |

## 2. Decisions

- D1 — The card's due line is `StatusLabel` (`as="p"`) with `kind` = the `DueState` value and the text from `dueLabel`; `STATUS_LOOKS` gains `due-today` (tone `warning`, icon `Clock`). Overdue is therefore the same `--status-danger` and alert icon as My tasks, Due today the same `--status-warning` as Due this week. The inline `style` colour on the old line is removed. [human: intent §5]
- D2 — The due line is the first child of the card, above the title button, so the card "opens with" it; it still shows only when `dueState` is non-null, so a finished task shows neither label (the rule in `taskDue.ts` is untouched). [auto]
- D3 — Priority and the due date are two separate pill chips in one wrapping row under the title (class `metaChip`, not the coloured tag `chip`); their texts stay exactly today's (`PRIORITY_LABELS` word, and `Due <formatDay>`). Points, finished day, sprint, link, checklist and time lines stay plain meta lines. [auto]
- D4 — Lane tint: each lane gets `data-lane="0|1|2"` (column index modulo 3, passed by `TaskBoard` to `BoardColumn`) and a background of `color-mix(in srgb, <token> 7%, var(--surface))` using `--accent-primary`, `--accent-secondary`, `--foreground` (lane 0 → `--accent-primary`, 1 → `--accent-secondary`, 2 → `--foreground`); `data-lane` is rendered on the lane `li` by `ColumnItem` of `BoardDnd.tsx`; no `--status-*` token is named in `taskBoard.module.css` (design B4), and a lane gets no `transform`, `filter` or `contain` (design). [auto]
- D5 — The lane head is one flex row holding the column name (`h3`; `align-items: center`) and the points total (`role="group" aria-label="Points in <name>"` kept), wrapping only when the name is too long; the "Done column" label stays under it. [auto]
- D6 — Column actions Rename, Remove and Mark as done column (or Clear done column) are `buttonProps("quiet")` text actions in a row under the head, with a small underlined text look from class `laneAction` and a 44px touch target. "Add task" leaves that row and becomes `buttonProps("addRow")` after the cards (and after the empty note) at the end of the lane; it keeps `focus.addTaskRef`. [auto]
- D7 — Words do not change: the story's Assumption 8 and Out of Scope leave Remove→Delete and the done-column wording to the wording slice, so the lane action that deletes a column keeps the word "Remove" and the confirmation "Remove the column …?", and the mark action keeps "Mark as done column". This keeps the capability the scenario names; tests find it by the existing words. [auto]
- D8 — On every width the card list of a lane (`.cards`) gets `max-height: 32rem` and `overflow-y: auto`, so a lane of many tasks scrolls inside itself and never pushes the page; `FormWindow` and `TaskModal` render outside `.cards`, in the lane, so the scroller never traps them. The `.columns` grid stays as it is (stacked on a phone). [auto]
- D9 — `TaskFilters.tsx` and the toolbar triggers (Add column, Manage tags) keep their place and look; the story asks only that their windows keep working. Design's `TaskFilters.tsx` change is not needed and is dropped. [auto]
- D10 — Client-work shape: the changes are JSX and CSS-module classes only, state stays in React. No DOM is moved or replaced by hand, no browser global is patched, no module-level mutable state is added. [auto]
- D11 — Older frontend specs that break on the new layout are updated to it, never deleted or skipped (owner's standing rule); their change is locators only, keeping what each test checks. [human: intent §5]

## 3. Contract

### Visible text
Unchanged words: `Overdue`, `Due today` (`DUE_LABELS`), `Add task`, `Rename`, `Remove`, `Mark as done column`, `Clear done column`, `Done column`, the priority words, `Due <d Mon yyyy>`, `<n> points`, `Points in <column>`. Nothing new is added.

### Shared pieces
- `src/app/components/admin/StatusLabel.tsx`: `StatusKind` gains `"due-today"`; `STATUS_LOOKS["due-today"] = { tone: "warning", icon: Clock }` (lucide `Clock`; only an alert icon is restricted by B7).
- `SortableCard` in `BoardDnd.tsx` renders `{props.due !== null ? <StatusLabel kind={props.due} text={dueLabel(props.due) ?? ""} /> : null}` (a non-null `DueState` is a `StatusKind`; `dueLabel` returns `string | null`, so `?? ""` satisfies the `text: string` prop and `taskDue.ts` stays untouched).
- `buttonProps("quiet" | "addRow")` of `formParts.tsx`, reused; `BUTTON_KINDS` is not edited (it is the one home of the fills, B8).
- `BoardColumn` gains the prop `lane: number`; `TaskBoard` passes the index; `BoardColumn` hands it to `ColumnItem` in `BoardDnd.tsx`, which gains a `lane: number` prop (0, 1 or 2) and renders it as `data-lane` on its `<li className={styles.column}>`. No wrapper element is added around that `li`.
- New classes in `taskBoard.module.css`: `laneHead`, `laneAction`, `laneActions`, `metaRow`, `metaChip`, and `data-lane` rules on `.column`; `.cards` gains the scroll limit.

### Must not
No new field, route, table, store, dependency, setting or word; no change to `taskDue.ts`, `useTaskBoard.ts`, the filters, moving, counting or the window components; no `--status-*` name in `taskBoard.module.css`; no `transform`, `filter` or `contain` on a lane; no public page change.

## 4. Test rows

All rows are in `e2e/admin-task-board-look.spec.ts`, signed in as the owner on the built site, board columns To do / In progress / Done, the server clock set to 2026-12-09 10:00 Singapore where a due date matters.

| ID | Scenario | Method | Start | Action | Expected |
| --- | --- | --- | --- | --- | --- |
| E2E-01 | Owner opens the board and sees lanes of tasks with no form open | e2e | 1280 px; To do holds "Write report" and "Send invoice", In progress and Done each hold one task | Open Tasks | In every lane the column name and its "Points in <name>" text have vertical centres within 6 px of each other; each lane's computed background-colour differs from that lane's resolved `--surface`; the "Add task" button of To do is below the bottom of the last card, spans at least 90% of the lane's width and has a dashed top border; no `dialog` exists on the page and no `form` exists inside the board's lane list (the shell's sign-out form is outside it and is ignored) |
| E2E-02 | Column actions read as quiet text actions | e2e | 1280 px; To do holds a task | Read the To do lane's "Rename", "Remove" and "Mark as done column" buttons, then press "Rename" | Each of the three has computed background transparent, border width 0 and height at least 44 px, and sits above the first card; "Add task" is not among them; after "Rename" a `dialog` named "Rename column" is visible over the board |
| E2E-03 | Overdue task card leads with a red Overdue label and an alert icon | e2e | Clock 9 Dec; "Renew passport" in To do due 2026-12-08 | Open Tasks | The card's text "Overdue" occurs exactly once in the card; it is inside an element with `data-tone="danger"` that contains an `svg`; that element's computed colour equals the resolved `--status-danger`; its top is above the top of the "Renew passport" title button |
| E2E-04 | Due-today task card leads with an orange Due today label | e2e | Clock 9 Dec; "Pay rent" in To do due 2026-12-09 | Open Tasks | The card's text "Due today" occurs once; it is inside an element with `data-tone="warning"` that contains an `svg`; its computed colour equals the resolved `--status-warning`; its top is above the title button's top; the card has no "Overdue" |
| E2E-05 | Priority and due date show as chips on a plain card | e2e | Clock 9 Dec; "Write report" in To do, priority High, due 2027-01-15 | Open Tasks | The card holds a "High" element and a "Due 15 Jan 2027" element that are different elements, each pill-shaped (computed `border-top-left-radius` at least half its height), on the same row (tops within 4 px), neither containing the other's text; the card has no "Overdue" and no "Due today" |
| E2E-06 | Finished task never shows an Overdue or Due today label | e2e | [guard] Clock 9 Dec; Done is the done column; "Send invoice" in Done due 2026-12-02 | Open Tasks | Its card shows neither "Overdue" nor "Due today", and no element of the lane has `data-tone` |
| E2E-07 | Board on a phone keeps every lane and action reachable without sideways page scroll | e2e | 375 px; To do holds a task titled "W" repeated 100 times and 14 other tasks | Open Tasks, scroll the To do cards | The document's `scrollWidth` is at most 375; the long title's button right edge is at most 375 and its `scrollWidth` is at most its `clientWidth`; the To do `ul` named "Tasks in To do" has computed `overflow-y` auto, its `scrollHeight` is greater than its `clientHeight` and its `clientHeight` is at most 540 px |
| E2E-08 | Board on a phone keeps every lane and action reachable without sideways page scroll | e2e | [guard] 375 px; To do holds a task | Open Tasks | "Add task", "Rename", "Remove" and "Mark as done column" of To do are each visible, each at least 44 px high and 44 px wide and each right edge at most 375, and the document's `scrollWidth` is at most 375 |

## 8. Steps

### Step 1 — Card due line as a status label and chips for priority and due date

- **Tests:** E2E-03, E2E-04, E2E-05, E2E-06
- **Depends on:** none
- **Files:**
  - change `src/app/components/admin/StatusLabel.tsx`
  - change `src/app/components/admin/BoardDnd.tsx`
  - change `src/app/components/admin/taskBoard.module.css`
  - add `e2e/admin-task-board-look.spec.ts`
  - change `e2e/show-overdue-tasks.spec.ts`
  - change `e2e/filter-the-board.spec.ts`
  - change `e2e/task-board-acceptance.spec.ts`
  - change `e2e/admin-type-and-status-styles.spec.ts`
- **Risk:** low — look of one card line; the due rule is untouched.
- **Verify:**
  - `npx playwright test e2e/admin-task-board-look.spec.ts -g "E2E-03|E2E-04|E2E-05|E2E-06"` → 4 passed
  - `npx playwright test e2e/show-overdue-tasks.spec.ts e2e/filter-the-board.spec.ts e2e/admin-type-and-status-styles.spec.ts e2e/admin-shell-and-overview.spec.ts e2e/task-board-acceptance.spec.ts --workers=1` → all passed
- **Stop-if:** `dueState` no longer returns only `"overdue"`, `"due-today"` or null.
- **Notes:** D1–D3, D10. The card's old inline-colour due line is deleted. Test author: grep `e2e/` for the card's Overdue, Due today, priority and `Due <date>` locators (list above, plus `e2e/task-board-acceptance.spec.ts` lines near "Overdue") and update only locators the new markup breaks, keeping each test's check. Copy the clock and board set-up helpers from `e2e/show-overdue-tasks.spec.ts` (`dbSetClock` and its seeding); `e2e/taskModal.ts` exports only `closeOpenTask`.

### Step 2 — Tinted lanes, one-line head, quiet column actions and the Add task row

- **Tests:** E2E-01, E2E-02
- **Depends on:** Step 1
- **Files:**
  - change `src/app/components/admin/BoardColumn.tsx`
  - change `src/app/components/admin/BoardDnd.tsx`
  - change `src/app/components/admin/TaskBoard.tsx`
  - change `src/app/components/admin/taskBoard.module.css`
  - change `e2e/admin-task-board-look.spec.ts`
  - change `e2e/task-board-columns.spec.ts`
  - change `e2e/add-tasks-to-board.spec.ts`
  - change `e2e/delete-a-task.spec.ts`
  - change `e2e/mark-a-done-column.spec.ts`
  - change `e2e/task-board-acceptance.spec.ts`
  - change `e2e/task-estimates-and-points.spec.ts`
  - change `e2e/task-sprints.spec.ts`
  - change `e2e/sprint-burndown.spec.ts`
  - change `e2e/recurring-tasks.spec.ts`
  - change `e2e/admin-form-window.spec.ts`
  - change `e2e/admin-type-and-status-styles.spec.ts`
- **Risk:** low — layout only; the handlers, refs and windows move unchanged.
- **Verify:**
  - `npx playwright test e2e/admin-task-board-look.spec.ts -g "E2E-01|E2E-02"` → 2 passed
  - `npx playwright test e2e/task-board-columns.spec.ts e2e/add-tasks-to-board.spec.ts e2e/delete-a-task.spec.ts e2e/mark-a-done-column.spec.ts e2e/task-estimates-and-points.spec.ts e2e/task-sprints.spec.ts e2e/admin-form-window.spec.ts e2e/move-tasks-between-columns.spec.ts e2e/sprint-burndown.spec.ts e2e/recurring-tasks.spec.ts e2e/task-board-acceptance.spec.ts e2e/admin-type-and-status-styles.spec.ts --workers=1` → all passed
- **Stop-if:** `FormWindow` or `TaskModal` is rendered inside an element that this Step gives a `transform`, `filter` or `contain`.
- **Notes:** D4–D7, D9. Reuse `buttonProps` and the existing `focus.addTaskRef` / `focus.doneRef`; do not write a second button style. Test author: grep `e2e/` for `"Add task"`, `"Rename"`, `"Remove"`, `"Mark as done column"`, `Points in` and the lane `listitem` locators; update to the new layout only the locators that break (for example a check that the buttons sit above the cards), keeping each test's check.

### Step 3 — Lanes scroll inside themselves on a phone

- **Tests:** E2E-07, E2E-08
- **Depends on:** Step 2
- **Files:**
  - change `src/app/components/admin/taskBoard.module.css`
  - change `e2e/admin-task-board-look.spec.ts`
  - change `e2e/move-tasks-between-columns.spec.ts`
- **Risk:** low — one scroll limit on the card list; drag is covered by the existing spec.
- **Verify:**
  - `npx playwright test e2e/admin-task-board-look.spec.ts -g "E2E-07|E2E-08"` → 2 passed
  - `npx playwright test e2e/move-tasks-between-columns.spec.ts e2e/task-board-columns.spec.ts e2e/sprint-burndown.spec.ts --workers=1` → all passed
- **Stop-if:** dragging a card to another lane stops working with `.cards` scrolling (the move spec fails on drag); then the scroll limit moves to the board area, which is a spec revision.
- **Notes:** D8. E2E-08 is a `[guard]`: the touch targets already hold and must stay. Update `e2e/move-tasks-between-columns.spec.ts` only if a locator breaks.
