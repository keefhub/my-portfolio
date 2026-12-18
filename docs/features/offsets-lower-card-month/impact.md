# Offsets Lower The Card's Month In The Charts — Impact

> Spec: [spec.md](spec.md). Date: 2026-12-18.

## Files

| Path | Class | Verified | Callers affected | Why |
| --- | --- | --- | --- | --- |
| `src/lib/admin/spendingFigures.ts` | change | opened; `figureOf` returns early when `payments === null` | `SpendingArea.tsx` (only app caller of the builders); `e2e/monthly-budget-pie.spec.ts`, `yearly-spending-bars.spec.ts`, `no-double-count-paid-subscriptions.spec.ts`, `monthly-card-spending-*.spec.ts` call them with no offsets and must see unchanged output | `figureOf` takes offsets off; two optional inputs |
| `src/lib/admin/budgetSlices.ts` | change | opened; `SPENDING_NOTES` is a mapped type over `SpendingNote["kind"]`, `noteText` a switch | `spendingFigures.ts`, `subscriptionBudget.ts`, `MonthlyBudget.tsx`, `YearlySpending.tsx`; the new member is added to the table and the switch together | `offsets-unreadable` note |
| `src/app/components/admin/SpendingArea.tsx` | change | opened; it already holds `spending.offsets` | `SubscriptionsSection.tsx` only | passes the held offsets to both builders |
| `CLAUDE.md`, `Reference.md` | change | opened; "no chart, total or bill reads them yet" is now false | read by agents | amended with Step 2 |
| `e2e/offsets-lower-card-month.spec.ts` | add | `git ls-files` finds nothing | none | this feature's spec |
| `src/lib/admin/spendingOffsets.ts`, `useSpending.ts`, `SpendingOffsets.tsx`, `spendingClient.ts` | read-only | opened | — | `offsetCents`, `SpendingOffset` and the held list already exist |
| `MonthlyBudget.tsx`, `MonthlyBudgetPie.tsx`, `YearlySpending.tsx`, `YearlySpendingBars.tsx`, `MonthlySpending.tsx` | don't-touch | opened | — | they draw what the figures give; the amounts form keeps the bill |
| `subscriptionTotals.ts`, `subscriptionBudget.ts`, `SubscriptionBudget.tsx`, `SubscriptionTotals.tsx`, assistant files, `answer.ts` | don't-touch | design B7 | — | must not name offsets |
| `src/lib/server/**`, `src/app/api/**`, `supabase/migrations/**` | don't-touch | `git ls-files` | — | nothing stored or read anew |

## Safety facts

| Change | Safety fact | Level reached (1–5) | Proof |
| --- | --- | --- | --- |
| `figureOf` | With no offsets (null, omitted, empty) every figure equals today's | 4 | E2E-11 and the existing figure specs in Step 1's Verify |
| `figureOf` | Never negative; zero shows as `SGD 0.00`, not "Not recorded" | 4 | E2E-04 |
| `figureOf` | A source with no recorded amount is unchanged | 4 | E2E-09 |
| `buildMonthPie` | A card of another currency is never a source, so its offsets are not drawn or converted | 4 | E2E-08 |
| `spendingFigures.ts` | Offsets are summed only by `offsetCents` (design B9) | 4 | `spending-friend-offsets-design.spec.ts` in Verify |
| `SpendingArea.tsx` | Stale or failed offset reads: the held list's numbered reads already ignore an older answer; a failed read gives `null` plus the note | 4 | E2E-15 |
| Stored data | The bill (`spending_amounts`) is never written | 4 | E2E-12 reads the amounts area after |

**Risks**
- The early return for `payments === null` could skip offsets; carried by E2E-01 (no payments given) and the Step 1 Notes.
- `noteText` switch not exhaustive; carried by `npm run typecheck` in the gate.

**Before merge**
- Step 1 and Step 2 Verify commands.
- Owner: look at both charts at 375 px and in dark mode (no element is added).
