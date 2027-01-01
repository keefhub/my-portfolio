# Record Friend Repayments — Impact

> Spec: [spec.md](spec.md). Date: 2026-12-18.

## Files

| Path | Class | Verified | Callers affected | Why |
| ---- | ----- | -------- | ---------------- | --- |
| `src/lib/admin/spendingOffsets.ts` | add | `git ls-files`: path free | `SpendingOffsets.tsx`, `useSpending.ts`, `spendingStore.ts`, `spendingClient.ts` (new importers only) | The one home of every rule and text of a repayment |
| `supabase/migrations/20261218010000_spending_offsets.sql` | add | `ls supabase/migrations`: newest is `20261216010000_admin_bottom_bar.sql`, name free | none | The table, its index and row level security |
| `src/app/api/admin/subscriptions/spending-offsets/route.ts` | add | opened `cards/route.ts` and `spending/route.ts` as the pattern; path free | none (no importers by design) | Owner-only GET, POST, PUT, DELETE |
| `src/app/components/admin/SpendingOffsets.tsx` | add | path free; pattern opened: `SpendingCards.tsx`, `MonthlySpending.tsx` | `SpendingArea.tsx` | The list and form |
| `src/lib/server/spendingSql.ts` | change | opened; `SPENDING_SCHEMA_STATEMENTS` is read by `spendingStore.ts` only (`git grep`) | `spendingStore.ts` | Offsets' statements and four SQL texts appended |
| `src/lib/server/spendingStore.ts` | change | opened; importers by `git grep`: `cards/route.ts`, `spending/route.ts`, `subscriptionPaymentStore.ts` | the three importers (existing exports unchanged) | `createSpendingOffsetService`; card delete also removes offsets on the stand-in |
| `src/lib/admin/spendingClient.ts` | change | opened; sole importer `useSpending.ts` | `useSpending.ts` | Offset calls and three errors |
| `src/app/components/admin/useSpending.ts` | change | opened; sole importer `SpendingArea.tsx` | `SpendingArea.tsx`; e2e specs drive it through the panel | Offsets state, writes, retry; `removeCard` also drops offsets |
| `src/app/components/admin/SpendingArea.tsx` | change | opened; mounted by `SubscriptionsSection.tsx` | `SubscriptionsSection.tsx` (props unchanged) | Renders the new area |
| `src/app/components/admin/subscriptions.module.css` | change | opened lines 440–520 (`areaList`, `areaRow`, `cardActions`, `cardConfirm`) | other sections share the file; only new classes added | At most a few classes for the form |
| `docs/requirements/monthly-card-spending-design.md` | change | opened B2 and B5 (lines 148, 151) | pinned by `e2e/monthly-card-spending-design.spec.ts` | Amendment D13 |
| `e2e/monthly-card-spending-design.spec.ts` | change | opened lines 74–112 (`DESIGN-B2`, `DESIGN-B5`) | itself | Same amendment |
| `CLAUDE.md`, `Reference.md` | change | opened; spending rows at `Reference.md` 434 | `e2e/repo-policy.spec.ts` reads settings and import rules only | Route row and storage sentence |
| `e2e/record-monthly-spending.spec.ts` | change | opened E2E-09 (lines 425–431): counts 5 `SPENDING_SCHEMA_STATEMENTS` and checks `slice(3)` against the amounts migration | itself | Count becomes 8, `slice(3, 5)`; Step 2 |
| `e2e/record-friend-repayments.spec.ts` | add | path free | none | The feature's own spec |
| `src/lib/admin/spendingFigures.ts`, `budgetSlices.ts`, `subscriptionTotals.ts`, `subscriptionBudget.ts`, `SubscriptionBudget.tsx`, `SubscriptionTotals.tsx` | don't-touch | opened `spendingFigures.ts` call sites in `SpendingArea.tsx` | none | The charts change in the next slice; the totals and tag pie never |
| `src/lib/admin/spending.ts`, `moneyAmount.ts`, `taskTags.ts`, `list.ts`, `subscriptions.ts`, `restClient.ts`, `wire.ts`, `src/lib/server/adminRoute.ts`, `standin.ts`, `database.ts`, `MonthPicker.tsx`, `formParts.tsx` | read-only | opened or `git grep` for signatures | none | Reused, never copied |
| any `assistant*` file, `answer.ts` | don't-touch | design B7; `e2e/spending-friend-offsets-design.spec.ts` | none | The assistant never reads or writes offsets |
| `e2e/spending-friend-offsets-design.spec.ts`, `e2e/subscription-paid-by-card-design.spec.ts`, `e2e/manage-spending-cards.spec.ts` | read-only | opened the B-tests that name `spendingStore`, `spendingClient`, `payment` | none | They constrain the new code (below) |

## Safety facts

| Change | Safety fact | Level reached (1–5) | Proof |
| ------ | ----------- | ------------------- | ----- |
| `spendingStore.ts` and `spendingClient.ts` gain offset code | Neither file may contain `payment` or `payer` (subscription-paid-by-card B4), so the word "repayment" is kept out of both | 4 | `subscription-paid-by-card-design.spec.ts` DESIGN-B4 reads both files with `/payment\|payer/i`; Step 1 and 2 Verify run it |
| `spendingStore.ts` gains offset code | It must not contain `answer`, `publish` or `embedding` (manage-spending-cards E2E-12) | 4 | `e2e/manage-spending-cards.spec.ts` E2E-12 run in Step 1 Verify |
| `SPENDING_SCHEMA_STATEMENTS` gains the offsets table | The foreign key to `spending_cards` makes the card delete cascade to offsets; the statements stay safe to run twice | 3 | `create table if not exists`, `create index if not exists`; migration identical; design B8 test |
| Stand-in card delete | Removes amounts and offsets in one `writeStandInLists` so a read never sees an offset of a deleted card | 4 | E2E-12 and E2E-16; the stand-in list also filters to existing cards |
| New route | Owner check before body, query or database call | 4 | E2E-13 (including an unreadable body signed out), design B1 test |
| Offsets read by the held state | A stale read cannot show a deleted card's offset | 4 | E2E-11 (held first read) and the render filter of D6 |
| Monthly-card-spending B2 and B5 amended | Only the three named paths are added to their lists | 4 | Step 1 runs the amended `monthly-card-spending-design.spec.ts` |
| Stored data | No existing table or bill changes; `spending_amounts` untouched | 4 | E2E-01 and E2E-03 assert the stored amounts; design B4 test |

**Risks**
- A word match: `repayment` in `spendingStore.ts`/`spendingClient.ts` fails DESIGN-B4 of another feature. Carried by D2 and Step 1's Verify.
- The page holds two month pickers; ids must differ (`offset-month` against `spending-month`). Carried by Step 2's Stop-if.
- The stale-read rule is unreachable through a write the owner can press while the offsets load, except through a card delete; carried by E2E-11.

**Before merge**
- Run the three Verify commands of Step 1 and Step 2's existing-spec lines (all existing design and spending specs still pass).
- Owner: look at the Repayments area at 375 px and in dark mode (human-only item of the intent).
