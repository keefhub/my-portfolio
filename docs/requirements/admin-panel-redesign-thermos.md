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
