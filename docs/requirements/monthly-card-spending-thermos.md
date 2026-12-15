# Thermos review: monthly-card-spending

## Round 1

Reviewer reports: `.run-logs/monthly-card-spending/thermos-1-bugs.md`, `.run-logs/monthly-card-spending/thermos-1-quality.md`.

| Id | Class | Finding | Reason | Outcome |
| --- | --- | --- | --- | --- |
| T1 | blocking | `useSpending.ts`: a year whose amounts failed to load is cached as failed and never retried until the section is reopened | A bug (a stuck error state) | open: thermos-fix stopped `task-failed-twice` (fix passed its own test and the build; the gate failed on `E2E-19` of `e2e/manage-spending-cards.spec.ts`, which reads the rows right after a reload without waiting for them; a locked test a fix may not change) |
| T2 | blocking | `spendingFigures.ts`, `MonthlyBudget.tsx`, `MonthlyBudgetPie.tsx` duplicate the existing budget pie's model and components (`subscriptionBudget.ts`, `SubscriptionBudget.tsx`, `SubscriptionPie.tsx`): slice kinds and colours, note texts, slice/row/total text, the Recharts pie | Marked blocking by the code-quality reviewer (copy of existing helpers) | open: not attempted, the run stopped at T1 |
| T3 | blocking | `SubscriptionsSection.tsx` holds the spending orchestration inline (month/year state, three load-merging ternaries, figure builders, year computed twice) | Marked blocking by the code-quality reviewer (growing shared component) | open: not attempted, the run stopped at T1 |
| T4 | blocking | `spendingStore.ts` branches stand-in vs SQL in every function; the stand-in card delete writes cards and amounts separately | Marked blocking by the code-quality reviewer (structure) | open: not attempted, the run stopped at T1 |
| N1 | note | Cash follows the income currency, so changing it relabels Cash amounts | Intent §8 decision | note |
| N2 | note | Subscriptions' monthly cost applies to every charted month | Intent §8 decision | note |
| N3 | note | Both pies print the same over-income / income-not-set text | UX redundancy | note |
| N4 | note | `useSpending.ts` shared `live` ref across two effects; busy outcome reads as a save failure | Fragility | note |
| N5 | note | Identical `CardOutcome`/`AmountOutcome` types; four near-identical client error classes; overlapping source types and a cast in `spendingFigures.ts` | Duplication | note |
| N6 | note | Near-duplicate CSS class sets; `.cardButton::before` label; inline chart heights | Style | note |
| N7 | note | `spending.ts` borrows the name rule from `taskTags.ts` | Existing debt extended | note |

Result: stop
