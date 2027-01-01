# Thermos review: monthly-card-spending

## Round 1

Reviewer reports: `.run-logs/monthly-card-spending/thermos-1-bugs.md`, `.run-logs/monthly-card-spending/thermos-1-quality.md`.

| Id | Class | Finding | Reason | Outcome |
| --- | --- | --- | --- | --- |
| T1 | blocking | `useSpending.ts`: a year whose amounts failed to load is cached as failed and never retried until the section is reopened | A bug (a stuck error state) | fixed in e14df24, after E2E-19 was made to wait for its rows (1ce39a1, owner ruling) and Step 5 was revised to keep the month picker visible in the failed state (a760fd7, owner-delegated ruling) |
| T2 | blocking | `spendingFigures.ts`, `MonthlyBudget.tsx`, `MonthlyBudgetPie.tsx` duplicate the existing budget pie's model and components (`subscriptionBudget.ts`, `SubscriptionBudget.tsx`, `SubscriptionPie.tsx`): slice kinds and colours, note texts, slice/row/total text, the Recharts pie | Marked blocking by the code-quality reviewer (copy of existing helpers) | open: the spec writer reported BLOCKED; sharing needs new files the design does not list and changes to locked importer tests (design B1/B8, `e2e/sprint-burndown.spec.ts`, `e2e/subscription-tags-and-budget-*.spec.ts`) |
| T3 | blocking | `SubscriptionsSection.tsx` holds the spending orchestration inline (month/year state, three load-merging ternaries, figure builders, year computed twice) | Marked blocking by the code-quality reviewer (growing shared component) | open: the spec writer reported BLOCKED; moving it needs a new file the design does not list and changes to the locked design tests DESIGN-B2 and DESIGN-B5 |
| T4 | blocking | `spendingStore.ts` branches stand-in vs SQL in every function; the stand-in card delete writes cards and amounts separately | Marked blocking by the code-quality reviewer (structure) | open: the spec writer twice edited earlier spec text and the conveyor refused the Step (`thermos-fix-refused`) |
| N1 | note | Cash follows the income currency, so changing it relabels Cash amounts | Intent §8 decision | note |
| N2 | note | Subscriptions' monthly cost applies to every charted month | Intent §8 decision | note |
| N3 | note | Both pies print the same over-income / income-not-set text | UX redundancy | note |
| N4 | note | `useSpending.ts` shared `live` ref across two effects; busy outcome reads as a save failure | Fragility | note |
| N5 | note | Identical `CardOutcome`/`AmountOutcome` types; four near-identical client error classes; overlapping source types and a cast in `spendingFigures.ts` | Duplication | note |
| N6 | note | Near-duplicate CSS class sets; `.cardButton::before` label; inline chart heights | Style | note |
| N7 | note | `spending.ts` borrows the name rule from `taskTags.ts` | Existing debt extended | note |


## Round 2

Reviewer reports: `.run-logs/monthly-card-spending/thermos-2-bugs.md`, `.run-logs/monthly-card-spending/thermos-2-quality.md`. Round 2 fixes nothing.

| Id | Class | Finding | Reason | Outcome |
| --- | --- | --- | --- | --- |
| R2-1 | blocking | `useSpending.ts`: a year still loading when the chosen years change is dropped and asked again; if the older request then fails after the newer one succeeded, the year is shown as failed | A bug (race between two reads of one year) | open |
| R2-2 | blocking | `spendingFigures.ts`: `buildMonthPie` and `buildYearBars` repeat the same source assembly, currency choice and not-included notes; five overlapping source types; a cast in `noteText`; an unused `label` per kind | Marked blocking by the code-quality reviewer | open |
| R2-3 | blocking | T3 got worse: three copies of the load-merging ternary in `SubscriptionsSection.tsx` | Marked blocking by the code-quality reviewer (same as T3) | open (with T3) |
| R2-4 | blocking | T2 got wider: the year bars repeat the swatch list and chart frame too | Marked blocking by the code-quality reviewer (same as T2) | open (with T2) |
| R2-5 | note | A failed cards list is never retried until the section is reopened | Same class as T1; consistent with the repo's other hooks | note |
| R2-6 | note | The pie and bars read the subscriptions list without a load/failed gate; while it is loading or failed, the Subscriptions slice is missing and Left over is overstated (not traced) | Unverified | note |
| R2-7 | note | `unique nulls not distinct` needs Postgres 15+ (Supabase and the Validate image are 17) | Environment fact | note |
| R2-8 | note | Duplicated error classes, outcome types, CSS class families, problem-code lists; dead `MonthPicker` props | Cleanups | note |

Result: stop

(Round 2's stop is superseded: the owner ruled "Tidy the code and fix existing bug found", which allowed the design and the structure-only locked checks to be amended (1b272ed).)

## Round 3: fixes of the open findings

| Id | Finding | Outcome |
| --- | --- | --- |
| R21 | R2-1 (stale year read) and R2-5 (cards never retried) | fixed in 250c67c |
| T4 | one store interface in `spendingStore.ts` | fixed in 808f990 |
| T2 | T2, R2-2 and R2-4: one budget kit (`budgetSlices.ts`, `BudgetSwatchList.tsx`) | fixed in a54dce0 |
| T3 | T3 and R2-3: `SpendingArea.tsx` takes the spending orchestration | fixed in efaf166 |
| T5 | R2-8 and N5/N6: the small duplications | fixed in b172796 (the dead `MonthPicker` props item was dropped by plan correction 67e33df: the props are required) |

## Round 3: review

Reviewer reports: `.run-logs/monthly-card-spending/thermos-3-thermo-nuclear-review-subagent.md`, `.run-logs/monthly-card-spending/thermos-3-thermo-nuclear-code-quality-review-subagent.md`. Every earlier fix was checked and holds.

| Id | Class | Finding | Reason | Outcome |
| --- | --- | --- | --- | --- |
| B1 | blocking | `buildBudget` (`subscriptionBudget.ts`) and `buildMonthPie` (`spendingFigures.ts`) still assemble Left over, totals, shares and income notes twice; two note unions and registries with forwarding switches; two income shapes built in `SubscriptionsSection.tsx`; colliding names (`chartCurrency`, `PieSlice`, `totalText`, `sliceColour`) | Marked blocking by the code-quality reviewer (duplication) | open |
| B2 | blocking | `useSpending.ts`: the unread `choices` parameter exists only to trigger a cards retry; state mirrored in refs; three version counters; and (bugs reviewer, Low) a failed year is not retried when the month changes inside the same year | Code-quality reviewer (boundary) and a stuck failure state, always blocking | open |
| B3 | note | Repeated per-year block in `SpendingArea`; `Message` declared beside other notice shapes; repeated `Load` literal; inert `MonthPicker` props; two `SpendingStore` names; repeated chart frame; reused card class names | Cleanups (taken with B1/B2 where they touch the same lines) | note |
| B4 | note | Cash is labelled SGD for a moment before the income loads | Display only | note |

## Round 3: fixes

| Id | Outcome |
| --- | --- |
| B2 | fixed in 38f4489 (T1-01 updated to the fixed behaviour, 8434aeb; orchestrator ruling under the owner's delegation) |
| B1 | fixed in 2946ee3 (E2E-06 made stricter by the completion fix, accepted by the orchestrator) |

## Round 4: review

Reviewer reports: `.run-logs/monthly-card-spending/thermos-4-thermo-nuclear-review-subagent.md`, `.run-logs/monthly-card-spending/thermos-4-thermo-nuclear-code-quality-review-subagent.md`. The bugs reviewer found nothing blocking: both fixes hold, figures and notes of both pies unchanged.

| Id | Class | Finding | Reason | Outcome |
| --- | --- | --- | --- | --- |
| C1 | blocking | `SubscriptionBudget.tsx` hand-writes the swatch list `BudgetSwatchList.tsx` renders; colliding names (`PieSlice`, `sliceColour`, `totalText`) in `subscriptionBudget.ts` and `spendingFigures.ts`; small leftovers (re-exports, wrappers, two `Load` types, `cashCurrency` beside `chartCurrency`, `plainIncomeOf` in a component) | Code-quality reviewer (duplication) | open |
| C2 | blocking | `useSpending.ts` still keeps its real store in a ref copied into state, with counters and overlapping retry paths | Code-quality reviewer (B2's structure not fully fixed) | open |
| C3 | note | `MonthlyBudgetPie.tsx` repeats the Recharts frame of `SubscriptionPie.tsx` | Both files are the documented Recharts importers, each loaded lazily by its own panel (CLAUDE.md § Content storage; locked acceptance checks of two goals list both); merging them would rewrite a standing rule for about 25 lines of chart frame. Orchestrator ruling: accepted at the boundary | note |
| C4 | note | No explicit retry control: recovery from a failed read is a month or year choice | Reachable without a reload; a new control changes what the owner sees | note |
| C5 | note | `rereadCards` has no sequence guard; a year read before a card delete can re-add ignored amounts | No reachable overlap; nothing visible | note |

## Round 4: fixes

| Id | Outcome |
| --- | --- |
| C2 | fixed in fb2c47f |
| C1 | fixed in 41aa9eb (after plan correction 5375c65 added `YearlySpending.tsx`, which renders the shared swatch list, to the Step) |

## Round 5: review

Reviewer reports: `.run-logs/monthly-card-spending/thermos-5-thermo-nuclear-review-subagent.md`, `.run-logs/monthly-card-spending/thermos-5-thermo-nuclear-code-quality-review-subagent.md`. The bugs reviewer found nothing High or Medium; the related suites pass (215 of 215). The code-quality reviewer, checking the working tree, found that C1 and C2 were only partly done: the Step passed its gate and reviews with items of its brief left out (the factory now makes a fix Step list what done means and has its risk review check each line).

| Id | Class | Finding | Reason | Outcome |
| --- | --- | --- | --- | --- |
| D1 | blocking | C1 leftovers: `plainIncomeOf` still in `SubscriptionsSection.tsx`; `SpendingArea` computes the cash currency itself instead of `chartCurrency`; dead `Load` export and several inline load unions; dead `rowText`/`totalText` aliases and re-exports in `spendingFigures.ts` giving `sliceColour` two import paths; a cast in `noteText`; duplicate `Entry`, `CardOutcome`/`AmountOutcome` and gone-error types | Duplication (always blocking) | open |
| D2 | blocking | `useSpending.ts` still mirrors `held` in a ref and keeps an attempt map plus an `asked` counter; `SpendingArea` retries everything failed inside every month or year setter; a cards re-read after a card-gone error can overwrite a later add or rename (bugs reviewer, Low) | Mirrored state and a stale async result (always blocking) | open |
| D3 | note | `saveAmount` creates a ready entry for a year not yet held | Not reachable: the entry form needs the year ready | note |

## Round 5: fixes

| Id | Outcome |
| --- | --- |
| D2 | fixed in e233369 and its completion fix 189ca59 |
| D1 | fixed in 14a2fe1 (part 1) and 1892766 (part 2, D4); split into two Steps of at most 6 files after the first attempt was BLOCKED. Orchestrator ruling: `rowText`, `totalText` and `noteText` stay exported from `spendingFigures.ts` because the locked `e2e/monthly-budget-pie.spec.ts` E2E-05 imports them (they are not dead) |
| D5 | note: `CardOutcome`/`AmountOutcome` aliases and the two card-gone error classes, non-blocking in the report, left as notes |

Every "Done when" line was checked by the orchestrator with grep after the fixes.

## Round 6: review

Reviewer reports: `.run-logs/monthly-card-spending/thermos-6-thermo-nuclear-review-subagent.md`, `.run-logs/monthly-card-spending/thermos-6-thermo-nuclear-code-quality-review-subagent.md`. Both reviewers found nothing blocking; D1, D2 and D4 verified against the working tree. Typecheck, lint and 415 tests pass: the four slices, the tag pie, the design and acceptance checks, repo policy and the factory's own specs.

| Id | Class | Finding | Reason | Outcome |
| --- | --- | --- | --- | --- |
| E1 | note | No Retry button: a failed read recovers when the owner picks a month or year (the pickers stay visible while failed) | Same as C4; reachable without a reload; a new control changes what the owner sees | note |
| E2 | note | A card-gone re-read can be dropped by a card write that settles first; a vanished card's row shows until the re-read lands; a year read in flight before a card delete keeps that card's amounts in held state (nothing shown) | Needs another session deleting a card mid-request; the panel has one owner | note |
| E3 | note | A card write during the first cards read, or an amount save into a loading year, are gaps in the state model behind controls that are hidden in those states | Not reachable from the page | note |
| E4 | note | `plainIncomeOf` writes the income load union inline and rounds cents itself instead of `incomeCents`; a loading year is asked again when the chosen years change (the older answer is ignored) | Small; no behaviour effect | note |

Result: pass
