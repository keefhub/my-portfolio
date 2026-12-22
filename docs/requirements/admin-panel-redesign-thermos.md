# admin-panel-redesign: thermos review

## Round 1

Reports: `.run-logs/admin-panel-redesign/reports/thermos-bugs-goal-a1.json` (PASS, partial audit: the 7.8 MB brief let it read only part of the src diff), `.run-logs/admin-panel-redesign/reports/thermos-quality-goal-a1.json` (FAIL).

| Id | Class | Finding | Reason | Outcome |
| -- | ----- | ------- | ------ | ------- |
| Q1 | blocking | `YearMonthChoice.tsx` passes a JSX node as `BudgetSwatchList`'s `text` with an `as unknown as string` cast | the quality reviewer marks it blocking (a cast that hides the real contract); also raised as a note by the bugs reviewer | fixed in 018643ef |
| Q2 | blocking | `FormWindow.tsx`, the panel-wide form window, is built on `TaskModal` and `taskBoard.module.css` | a module that takes on a second job (the Tasks board's modal and stylesheet now serve every section's form) | fixed in d3520518 |
| Q3 | blocking | Button styling split between `BUTTON_KINDS`/`buttonProps` and the older `buttonStyle` alias; `primary` and `addRow` use raw `0.5rem`/`0.75rem` where tokens exist | the quality reviewer marks it blocking; style against the tokens (CLAUDE.md § Never violate) | fixed in 683960f7 |
| N1 | note | `ListEditor` builds its default add label from the literal "entry" instead of `thing` | tidiness, not blocking | note |
| N2 | note | `FORM_THINGS` maps each key to itself | tidiness | note |
| N3 | note | Each form repeats dirty reporting, a double-submit guard, `formId` and `onSaved` | possible shared hook | note |
| N4 | note | `spendingFigures.ts` hard-codes 11 and holds UI keyboard helpers | tidiness | note |
| N5 | note | `StatusLabel.tsx` has both a named and a default export | tidiness | note |
| N6 | note | `IncomeForm` reports dirty from an effect, `FormWindow` from a layout effect | low; no text loss found | note |

Round 1 left no blocking finding open; round 2 reviews the new diff.

## Round 2

Input: to make a full audit possible, the round-2 brief holds only the `src/` part of the branch (`git diff origin/develop...HEAD -- src` and the changed `src/` files, 0.7 MB). Round 1's 7.8 MB brief let the bugs reviewer read only part of the `src/` diff. Tests, specs and documents were reviewed by each slice's feature review and by acceptance.

Reports: `.run-logs/admin-panel-redesign/reports/thermos-bugs-goal-a2.json` (PASS; partial: the server side it read had no defect, it did not read every UI file), `.run-logs/admin-panel-redesign/reports/thermos-quality-goal-a2.json` (FAIL).

| Id | Class | Finding | Reason | Outcome |
| -- | ----- | ------- | ------ | ------- |
| R21 | blocking | The form-in-a-window wiring (FormWindow props, a host `dirty` state, `formId`) is copied into every host; BoardColumn keeps two dirty states and TagManager shares one `dirty` between its new and edit windows | logic duplicated across files the branch adds; the shared flag can carry one window's state into the other | fixed in 1a7ef535 |
| R22 | blocking | `SubscriptionTagManager` splits window state between a lifted `creating` prop and a local `part` with derived flags and a set-state-during-render reset | tangled nullable modes; restore one `Part` union with `new` | fixed in 50d6267e |
| R23 | blocking | Button kinds are inline style objects next to a CSS module (no hover, focus-visible or disabled states; raw lengths); `buttonStyle` call sites remain | two styling mechanisms for one control family; round 1's fix (Q3) kept the inline objects | fixed in b7432aef |
| R24 | blocking | `FormWindow` is still built on `TaskModal` and overrides its task behaviour (`canDismiss`, `onEscape`, `sheet`) | wrong dependency direction; round 1's fix (Q2) moved only the CSS | fixed in 1db85d4b (completion fix 5f59cce6) |
| R2-N1 | note | `FORM_THINGS` identity map; ListEditor's default add label from "entry" | same as N1, N2 | note |
| R2-N2 | note | ListEditor's fixed form id `list-entry-form` repeated; `messageLine` rendered in two places | tidiness | note |
| R2-N3 | note | `dueLabel(props.due) ?? ""` in BoardDnd hides an invariant | tidiness | note |
| R2-N4 | note | Note update without placement takes no lock; the note SQL runs only against the stand-in in tests | read, no defect traced | note |

Round 2's four blocking findings are fixed; round 3 reviews the new diff. To let the fixes pass checks that depended on one another, the design rows they change were switched on in three stages (66938540, 2cbbee7b, 17c00368). One older test, `spending-friend-offsets-acceptance` E2E-ACC-11, was updated to wait for the redesigned top bar's Publish status before its Overview snapshot (59ab0035).

## Round 3

Input: the `src/` part of the branch, as in round 2 (`.run-logs/admin-panel-redesign/briefs/thermos-3-input.md`, 0.9 MB).

Reports: `.run-logs/admin-panel-redesign/reports/thermos-bugs-goal-a3.json` (PASS; partial: it traced the server side end to end and did not read every UI file), `.run-logs/admin-panel-redesign/reports/thermos-quality-goal-a3.json` (FAIL).

| Id | Class | Finding | Reason | Outcome |
| -- | ----- | ------- | ------- | ------- |
| T31 | blocking | `SubscriptionTagManager`'s new `TagNameForm` is a third copy of the one-name-field form (`NameForm`, the name field of `TagForm`) | markup and logic duplicated across files the branch adds | fixed in 70b88d79 (`NameForm` is the one name form; `TagNameForm` deleted) |
| T32 | blocking | The window wiring (`useFormWindow(...)`, a six-prop `FormWindow`, `formId` and `onDirtyChange` handed to the form, a long `open` mirror) is repeated by hand at about 15 sites | logic duplicated across files the branch adds; the quality reviewer marks it blocking | fixed in 743f4fe4 (`FormWindow` owns the form id and dirty flag through a render prop; `useFormWindow.ts` deleted) |
| R3-N1 | note | A note update with no placement takes no topic lock | low; no corruption path found (bugs reviewer) | note |
| R3-N2 | note | `FORM_THINGS` identity map | same as N2 | note |
| R3-N3 | note | `NameForm`, `TagForm` and `TaskForm` keep an inline Save and Cancel mode for `TaskPanel` and `TaskTagsEditor` | tidiness | note |
| R3-N4 | note | `const window = useFormWindow(...)` in `SubscriptionIncome` shadows the global `window` and keeps its own `wasOpen` reset | tidiness; goes with T32 if the hook is removed | note |
| R3-N5 | note | `ListEditor`'s `handleStyle` and the filter buttons' pressed look are inline next to the class system | tidiness | note |

Round 3's two blocking findings are fixed, each through a thermos fix Step of `admin-wording-and-knowledge-base` with its gate, risk review and the slice's re-verify (build, `e2e/admin-wording-and-knowledge-base.spec.ts` 16 passed, feature review PASS). The design text and `docs/factory/extension-points.md` now describe `FormWindow`'s render prop in place of the retired hook; the design spec (17) and design-lint pass. No blocking finding is open. The bugs reviewer's audit was partial in every round (it traced the server side and did not read every UI file); that is stated in the pull request.

Result: pass

## Client-side review (owner-requested, after the pass)

The owner asked for the bugs review to be run on the client-side files, since no earlier round read every UI file. Five read-only bugs reviewers (Sonnet), one per area, each read its batch's files in full with their diffs: A shell and shared primitives, B Tasks board, C Subscriptions and spending, D site content editors, E Knowledge base. Each report lists the files it read in full; the few files read by diff only are wording or CSS edits named in the reports. Every blocking finding below was checked against the code before it was recorded.

| Id | Class | Finding | Reason | Outcome |
| -- | ----- | ------- | ------ | ------- |
| C1 | blocking | `Modal.tsx` records the focus to restore in a passive effect, which runs after a child form has focused its own field (`NameForm`, `TaskForm`, `TagParts`), so closing a form window returns focus to nothing (Rename, Add column, Add task, Edit tag); and its key handling sits on the dialog, so after a press on the scrim focus is on `<body>` and Escape and the Tab trap stop working (reviewers A, B) | a bug the redesign adds: forms moved into windows | fixed in 78a32d30 (completion fix 1952c522) |
| C2 | blocking | `BlogPostsEditor`'s `previewing` state and `bodyMemory` survive the window closing (Close and Escape are available in Preview), so the next Edit or Add post opens straight into Preview with no Save or Cancel, and the next post inherits the old body view (reviewer D) | a bug the redesign adds | fixed in da992412 |
| C3 | blocking | Five buttons set `className` after spreading `buttonProps("secondary")`, which drops the kind class: the twelve month buttons of `YearMonthChoice.tsx` and Rename/Delete card (`SpendingCards.tsx`) and Change/Delete repayment (`SpendingOffsets.tsx`), which lose their look and the 44 px target (reviewer C; a repo-wide scan finds no other) | a bug the redesign adds | fixed in 1952c522 (C1's completion fix made this change; no test of its own, since none could fail first) |
| CN1 | note | A failure message set in a window stays below the section after the window is cancelled (`SubscriptionIncome`, `SpendingCards`, `SpendingOffsets`, `MonthlySpending`) | minor; the next open clears it | note |
| CN2 | note | An autosave can fire while the "Stay / Leave without saving" prompt is open in a list edit window, so a discarded edit may already be saved | timing; the leave prompt and autosave predate the window | note |
| CN3 | note | After "Leave without saving" on a sub topic switch whose open then fails, the guard stays clean though the window keeps the text | needs a failed read after a choice to leave | note |
| CN4 | note | An open subscription delete confirmation can pull focus behind another window on its next render | unlikely sequence | note |
| CN5 | note | Month buttons have no Home/End; the yearly detail's "recorded" differs from the chart for a month with only subscriptions | minor, deliberate in `spendingFigures.ts` | note |
| CN6 | note | The side menu can sit under a wrapped top bar between about 768 and 1100 px | layout, not traced to a failing case | note |
| CN7 | note | Change task, Edit tags and the sprint form stay inline (no window, no leave prompt); the opened task closes on Escape or scrim with unsent text; Save tag beside Save tags; the column remove confirm takes no focus; a moved opened task loses its focus return | unchanged behaviour or minor | note |
| CN8 | note | The board and the links have no retry after a failed load; the filter panel can pass the right edge at 375 px; the Visual/Markdown toggles show no pressed look; the tag add button is shown while tags load | predate this branch | note |

All three client-side findings are fixed. C1 and C2 each have their own regression spec (`e2e/admin-panel-redesign-thermos-c1.spec.ts`, `-c2.spec.ts`). C3 has none; the January and December month buttons and the card and repayment buttons were measured in the browser at 390 px in light and dark (44 px tall, secondary look). Final run on a fresh build, one worker: the acceptance spec, the six slice specs, the design spec and the C1 and C2 specs, 149 passed.

Result: pass
