# Task Board Lanes And Due Labels — Impact

> Spec: [spec.md](spec.md). Date: 2026-12-21.

## Files

| Path | Class | Verified | Callers affected | Why |
| ---- | ----- | -------- | ---------------- | --- |
| `src/app/components/admin/StatusLabel.tsx` | change | opened; exports `StatusKind`, `STATUS_LOOKS`, default `StatusLabel` | `MyTasksCard.tsx`, `PublishButton.tsx` (git grep) | add `due-today` kind |
| `src/app/components/admin/BoardDnd.tsx` | change | opened lines 268–347 (`SortableCard`) and 349–363 (`ColumnItem`, the lane `li`) | `BoardColumn.tsx` only | due line, chips, `lane` prop on `ColumnItem` |
| `src/app/components/admin/BoardColumn.tsx` | change | opened in full | `TaskBoard.tsx` only | lane head, actions, add row |
| `src/app/components/admin/TaskBoard.tsx` | change | opened in full | `AdminPanel` section host | passes `lane` index |
| `src/app/components/admin/taskBoard.module.css` | change | opened (866 lines; `.column`, `.cards`, `.cardMeta`, `.chip`) | board, dialogs, many admin files import it | lane, chips, scroll limit |
| `src/app/components/admin/formParts.tsx` | read-only | `BUTTON_KINDS.quiet` and `addRow` already exist | — | reused as is |
| `src/app/components/admin/TaskFilters.tsx` | don't-touch | opened class use only | — | no change needed (D9) |
| `src/lib/admin/taskDue.ts` | don't-touch | opened | `useTaskBoard.ts`, `BoardColumn.tsx` | rule unchanged |
| `src/lib/admin/taskColumns.ts` | don't-touch | words `MARK_DONE_LABEL`, `columnRemoveQuestion` | specs | words stay (D7) |
| `e2e/admin-task-board-look.spec.ts` | add | `ls` shows the path is free | — | this feature's rows |
| `e2e/show-overdue-tasks.spec.ts`, `filter-the-board.spec.ts`, `task-board-acceptance.spec.ts`, `admin-type-and-status-styles.spec.ts` | change | grep for `Overdue` / `Due today` | — | locators only, if the card markup breaks them |
| `e2e/task-board-columns.spec.ts`, `add-tasks-to-board.spec.ts`, `delete-a-task.spec.ts`, `mark-a-done-column.spec.ts`, `task-estimates-and-points.spec.ts`, `task-sprints.spec.ts`, `sprint-burndown.spec.ts`, `recurring-tasks.spec.ts`, `admin-form-window.spec.ts`, `move-tasks-between-columns.spec.ts` | change | grep for `"Add task"`, `"Remove"`, `Mark as done column`, `Points in`, 375 px checks | — | locators only, if the lane layout breaks them |

## Safety facts

| Change | Safety fact | Level reached (1–5) | Proof |
| ------ | ----------- | ------------------- | ----- |
| `StatusKind` gains `due-today` | The only `StatusKind` users pass literal kinds or `StatusKind` variables (`MyTasksCard.tsx:13`, `PublishButton.tsx:59`); a union member added breaks none | 3 | git grep `StatusKind`, opened both users |
| Card uses `StatusLabel` | `DueState` non-null is exactly `"overdue" \| "due-today"` (`taskDue.ts:4`), both now keys of `STATUS_LOOKS` | 2 | `taskDue.ts:4`, `StatusLabel.tsx` |
| `.cards` gets `overflow-y: auto` | Drag uses `@dnd-kit` overlay and a custom target pick in `BoardDnd.tsx` (`inside(rect…)`); scrolling ancestors are supported by the library | 1 | unproven: Step 2 Stop-if, the move spec is its Verify |
| Add task moves below the cards | The button keeps `focus.addTaskRef(column.id)` so focus return after the window closes is unchanged | 2 | `BoardColumn.tsx` ref use |
| Forms stay clickable inside a lane | No `transform`/`filter`/`contain` on `.column` (a fixed window inside would be trapped) | 2 | Step 2 Stop-if; `.column` rules read |

**Risks**: the scroll limit (`BoardDnd.tsx` drop target) — carried by Step 2's Stop-if. Older specs that assume the old order of buttons and card lines — carried by the Files and Verify of Steps 1–2.
**Before merge**: E2E-01…E2E-08; the regression runs in each Step's Verify with `--workers=1`.
