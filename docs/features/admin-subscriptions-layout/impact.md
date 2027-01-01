# Subscriptions Order, Toolbar And Yearly Chart — Impact

> Spec: [spec.md](spec.md). Date: 2026-12-21.

## Files

| Path | Class | Verified | Callers affected | Why |
| ---- | ----- | -------- | ---------------- | --- |
| `src/app/components/admin/SubscriptionsToolbar.tsx` | add | `ls` shows the path is free | `SubscriptionsSection.tsx` only | the toolbar row |
| `src/app/components/admin/YearMonthChoice.tsx` | add | `ls` shows the path is free | `YearlySpending.tsx` only | month group, detail, all-months list |
| `src/app/components/admin/SubscriptionsSection.tsx` | change | opened in full (608 lines) | `AdminPanel.tsx` | new order, toolbar, controlled windows |
| `src/app/components/admin/SubscriptionIncome.tsx` | change | opened in full | `SubscriptionsSection.tsx` only (git grep) | trigger button leaves; `open` prop |
| `src/app/components/admin/SubscriptionTagManager.tsx` | change | opened in full | `SubscriptionsSection.tsx` only | trigger leaves; `creating` prop |
| `src/app/components/admin/SubscriptionTagFilter.tsx` | change | opened in full | `SubscriptionsSection.tsx` only | status split into a named export |
| `src/app/components/admin/SubscriptionTotals.tsx` | change | opened in full | `SubscriptionsSection.tsx` only | spacing only, if the phone check needs it |
| `src/app/components/admin/SubscriptionEntry.tsx` | change | opened; `.soon` paragraph at line 83 | `SubscriptionsSection.tsx` only | `StatusLabel` for Coming up soon |
| `src/app/components/admin/SpendingArea.tsx` | change | opened in full; charts render after the three areas today | `SubscriptionsSection.tsx` only | charts first, passes `currentMonth` |
| `src/app/components/admin/YearlySpending.tsx` | change | opened in full | `SpendingArea.tsx` only | chosen month state, `YearMonthChoice` |
| `src/app/components/admin/YearlySpendingBars.tsx` | change | opened in full | `YearlySpending.tsx` (dynamic import) | `chosen`, `onChoose`, highlight |
| `src/app/components/admin/StatusLabel.tsx` | change | opened; `STATUS_LOOKS` holds five kinds | `MyTasksCard.tsx`, `PublishButton.tsx`, `BoardDnd.tsx` | add `coming-up` |
| `src/app/components/admin/subscriptions.module.css` | change | opened in full | the files above and `MonthlyBudget.tsx`, `SpendingCards.tsx` and others (git grep) | toolbar, month group; `.soon` removed |
| `src/lib/admin/spendingFigures.ts` | change | opened in full | `SpendingArea.tsx`, `YearlySpending.tsx`, `MonthlyBudget.tsx`, `assistantAnswers.ts` (git grep `buildYearBars`, `BarMonth`) | `recorded`, three pure functions, texts |
| `src/app/components/admin/useSpending.ts`, `SpendingCards.tsx`, `MonthlySpending.tsx`, `SpendingOffsets.tsx`, `MonthlyBudget.tsx`, `SubscriptionBudget.tsx` | read-only | opened or grepped for the group names | — | content and windows unchanged |
| `src/lib/admin/subscriptionRenewal.ts`, `subscriptionFilter.ts`, `formWords.ts` | read-only | opened | — | rules and words reused |
| `e2e/admin-subscriptions-layout.spec.ts` | add | `ls` shows the path is free | — | this feature's rows |
| the thirty older specs listed in Step 2, 3 and 4 Files | change | grep for "Yearly spending", "Coming up soon", "Set income", "Change income", "Add tag", "Subscription tags", "Tag filter", "Monthly totals" | — | locators and the "Show all months" press only |
| `e2e/yearly-spending-bars.spec.ts` and the five Step 2 specs | change | grep for "Yearly spending amounts" | — | the list is hidden until the toggle |

## Safety facts

| Change | Safety fact | Level reached (1–5) | Proof |
| ------ | ----------- | ------------------- | ----- |
| `BarMonth` gains `recorded` | `BarMonth` is built only in `buildYearBars` | 3 | git grep `BarMonth`; opened `spendingFigures.ts:189,242` |
| `SubscriptionIncome` and `SubscriptionTagManager` take controlled props | Both are used only by `SubscriptionsSection.tsx` | 3 | git grep of both names under `src/` |
| `StatusKind` gains `coming-up` | Users pass literal kinds or a `StatusKind` variable | 3 | grep of `StatusKind` users |
| The yearly list hidden until toggled | Older specs read the list by its name; each is updated to press "Show all months" first | 2 | grep lists the six specs |
| Toolbar `overflow-x: auto` | A scrolling row does not trap a fixed `FormWindow`, which renders in the dialog shell outside it | 1 | unproven: Step 4 E2E-13 opens the windows from the toolbar |
| Bar `onClick` gives the month index | Recharts 3.11.3 passes `(data, index)` to `Bar` `onClick` | 1 | unproven: Step 2 Stop-if |
| First subscription fits a 390 × 844 screen | Page title, toolbar, totals of two currencies and one entry heading fit in 844 px | 1 | unproven: Step 5 E2E-14 |

**Risks**: older specs that read the always-visible yearly list or the old place of the income and tag buttons (`SubscriptionsSection.tsx:543-554`) — carried by the Files and Verify of Steps 2 and 4. A month with only the Subscriptions segment reads "Nothing recorded" in the detail but its line in the all-months list still shows Subscriptions (D9, D10) — kept so older text assertions hold. The income "Saved" message now appears in the income box at the bottom of the page (D1).
**Before merge**: E2E-01…E2E-16; the regression runs in each Step's Verify with `--workers=1`; the standing documents (`CLAUDE.md`, `Reference.md`) name no layout order, so none is amended.
