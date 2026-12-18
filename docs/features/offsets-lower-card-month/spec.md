# Offsets Lower The Card's Month In The Charts — Feature Specification

> Story: [story.md](story.md). Impact: [impact.md](impact.md). Design: [docs/requirements/spending-friend-offsets-design.md](../../requirements/spending-friend-offsets-design.md) (this slice's section under `## Slices`).
> Version 2 · 2026-12-18

## 1. Scenarios

| Scenario (story.md) | Test rows |
| --- | --- |
| Owner sees a card's month drawn lower by its offset in the pie | E2E-01, E2E-12 |
| Owner sees the same lowered month in the yearly bars | E2E-02, E2E-13 |
| Several offsets on the same card and month are all taken off | E2E-03 |
| Offsets larger than the bill draw the card's month as zero | E2E-04 |
| An offset on one card and month leaves every other card and month unchanged | E2E-05, E2E-06 |
| An offset and a subscription paid by the same card are both taken off | E2E-07 |
| An offset on a card of another currency is not drawn or converted | E2E-08 |
| The monthly totals and the spend pie by tag do not change | E2E-14 |

Rows with no scenario of their own prove story assumptions 2, 3, 5 and 6: E2E-09, E2E-10, E2E-11, E2E-15.

## 2. Decisions

- D1 — A card's or Cash's drawn month is `max(0, recorded − charge − offsetCents(offsets, id, month))`, `charge` being the existing `chargeCents` sum (0 when payments are not loaded). Both the pie and the bars take it from `figureOf` in `spendingFigures.ts`, so they cannot disagree. [human: intent §8]
- D2 — A source with no recorded amount (or recorded 0) for the month is unchanged whatever its offsets: still "Not recorded", no slice, no segment. [auto]
- D3 — `reduced` (the source shows `SGD 0.00` and a zero segment instead of "Not recorded") is true when the result is 0 and the charge or the offsets taken off were above 0. This extends the rule of no-double-count-paid-subscriptions. [auto]
- D4 — Only `offsetCents` of `src/lib/admin/spendingOffsets.ts` sums offsets (design B9); the figures never read an offset's amount themselves. [auto]
- D5 — A card of another currency is not a source, so its offsets are never read, drawn or converted; `notIncludedNotes` still names it. Cash offsets are taken off Cash in the chart's currency (a stored offset has no currency of its own). [human: intent §2.4]
- D6 — Left over, the over-income note and the yearly per-source totals use the lowered figures (they sum what is drawn). The yearly income line, the Subscriptions source, `monthlyCents`, `chargeCents`, `monthlyTotals` and the tag pie are untouched. [auto]
- D7 — The builders take `offsets?: readonly SpendingOffset[] | null` and `offsetsFailed?: boolean`. `null` or omitted takes nothing off, so every existing caller and spec gives today's output. `offsetsFailed: true` adds the note `{ kind: "offsets-unreadable" }`, as `paymentsFailed` adds `payments-unreadable`. While the offsets are still loading `SpendingArea` passes `null` and no note. [auto]
- D8 — No new read, route, table or state: `SpendingArea` hands the charts `spending.offsets.list` when `spending.offsets.load === "ready"`, else `null`, and `offsetsFailed` when it is `"failed"`. The numbered-read rule of `useSpending` already ignores an older answer; a failed read is retried with the Try again button of the Repayments area (`retryOffsets`), with no reload. The charts read the same held list as the Repayments area, so an add, change or delete redraws both charts at once. [auto]
- D9 — The recorded amount is never changed: the amounts form still shows the bill as entered. [human: intent §8]
- D10 — Offsets are chart input only; nothing is stored, published or sent anywhere, and no route, setting, dependency or migration is added. [auto]

## 3. Contract

### Shared pieces
- `offsetCents(offsets, source, month): number` and the type `SpendingOffset` of `src/lib/admin/spendingOffsets.ts` (exist, unchanged); `spendingFigures.ts` imports them from `./spendingOffsets`.
- `buildMonthPie(input)` and `buildYearBars(input)` gain the two optional keys of D7. Output shapes are unchanged.
- `SpendingNote` of `budgetSlices.ts` gains `{ kind: "offsets-unreadable" }`; `SPENDING_NOTES` and `noteText` gain its case.
- `spendSources` (private) takes the offsets; `figureOf` implements D1–D3. Do not write the words `offsets.reduce` or `offset.amount` in `spendingFigures.ts` (design B9).

### Visible text
- Note: `The repayments could not be loaded, so nothing is taken off a card or Cash.`
- A lowered source reads like any other: `Visa: SGD 220.00 (100%)` in the pie list, `June: Visa SGD 220.00` in a bar month line; a zero source reads `Visa: SGD 0.00 (0%)` and `June: Visa SGD 0.00`.
- No new label, legend, slice kind or control.

### Must not
- No change to `spendingOffsets.ts`, `useSpending.ts`, `SpendingOffsets.tsx`, the chart components, any store, route or migration; no `repayment`, `offsetCents` or `spending-offsets` text in `subscriptionTotals.ts`, `subscriptionBudget.ts`, `SubscriptionBudget.tsx`, `SubscriptionTotals.tsx`, `answer.ts` or any assistant file (design B7).

## 4. Test rows

Rows E2E-01 to E2E-11 call `buildMonthPie`, `buildYearBars`, `rowText`, `monthLineText` and `noteText` of `src/lib/admin/spendingFigures.ts` by plain Node `import()`, as `e2e/no-double-count-paid-subscriptions.spec.ts` does (the module uses relative imports). Income is `not-set` and the card "Visa" is SGD with id `c1` unless a row says otherwise; offsets are `{ id, note, amount, source, month }`.

| ID | Scenario | Method | Start | Action | Expected |
| --- | --- | --- | --- | --- | --- |
| E2E-01 | Pie lowered | e2e | Visa amount 300 in `2026-06`; offset 80 on `c1` `2026-06`; month `2026-06`, no payments | `buildMonthPie` | row text `Visa: SGD 220.00 (100%)`; slices `[["Visa", 22000]]`; the `amounts` input still holds 300 |
| E2E-02 | Bars lowered | e2e | same data, year 2026 | `buildYearBars` | `monthLineText` of June is `June: Visa SGD 220.00`; Visa `yearCents` 22000 |
| E2E-03 | Several offsets | e2e | Visa 300; offsets 80 and 50 on `c1` `2026-06` | pie | `Visa: SGD 170.00 (100%)` |
| E2E-04 | Larger than the bill | e2e | Visa 100; offset 150 on `c1` `2026-06` | pie and bars | pie row `Visa: SGD 0.00 (0%)` with cents 0 and share 0, absent from `slices`, no negative cents anywhere; bars June line `June: Visa SGD 0.00`; Visa `yearCents` 0; pie `notes` contain `nothing-to-show` |
| E2E-05 | Other card/month unchanged | e2e | Visa 300 in `2026-06` and `2026-07`; Cash 200 in `2026-06`; offset 80 on `c1` `2026-06` | bars 2026 | June line `June: Visa SGD 220.00, Cash SGD 200.00`; July line `July: Visa SGD 300.00` |
| E2E-06 | Cash offset, other month | e2e | Cash 200 and Visa 300 in `2026-06`; offset 50 on `cash` `2026-06`; offset 70 on `cash` `2026-05` | pie June | `Cash: SGD 150.00 (33%)`, `Visa: SGD 300.00 (67%)` |
| E2E-07 | Offset and paid subscription | e2e | Netflix SGD 20 monthly paid by `c1`; Visa 300 in June; offset 80 | pie June | `Subscriptions: SGD 20.00 (9%)`, `Visa: SGD 200.00 (91%)`; total cents 22000 |
| E2E-08 | [guard] Other currency | e2e | income set 1000 SGD; card Amex USD id `c2` amount 300 in June; offset 80 on `c2` | pie and bars | no slice or segment named Amex; `noteText` of the notes contains `Amex is not included because it is not in SGD` |
| E2E-09 | [guard] No recorded amount | e2e | Visa has no amount in June; offset 80 on `c1` June | pie and bars | row `Visa: Not recorded`; absent from slices and from June segments |
| E2E-10 | Left over follows | e2e | income 400 SGD; Visa 300; offset 80 | pie; then income 200 | Left over slice 18000 (400 − 220) and no `over-income` note; with income 200 the notes contain `{ kind: "over-income", currency: "SGD", cents: 2000 }` and no Left over slice |
| E2E-11 | Unreadable offsets | e2e | Visa 300; `offsets: null, offsetsFailed: true` | pie and bars | row `Visa: SGD 300.00 (100%)`; notes contain `{ kind: "offsets-unreadable" }`; `noteText` equals the note text of the Contract; with `offsets: null` or omitted and no flag, or `offsets: []`, same figures and no such note |
| E2E-12 | Pie in the panel | e2e | stand-in with card Visa, amount 300 for June 2026, offset 80 "Ann, dinner" on Visa June 2026 saved through the routes; signed-in owner, 1280 px | open Subscriptions, choose June 2026 in the Monthly budget; then choose June 2026 in Spending month and delete the offset in the Repayments area and confirm the delete | pie list `Visa: SGD 220.00 (100%)`; the Monthly spending area still reads SGD 300.00 for Visa; after the delete, with no reload, the pie list reads `Visa: SGD 300.00 (100%)` |
| E2E-13 | Bars in the panel | e2e | Visa 300 in June and July 2026, Cash 200 in June 2026, offset 80 on Visa June 2026 | open Subscriptions, Chart year 2026 | list items `June: Visa SGD 220.00, Cash SGD 200.00` and `July: Visa SGD 300.00` |
| E2E-14 | [guard] Totals and tag pie | e2e | Netflix SGD 20 monthly; Visa 300 June; offset 80 | open Subscriptions | Monthly totals shows `SGD 20.00` and Spend by tag shows its `SGD 20.00` item, as with no offset |
| E2E-15 | Offsets fail, then Try again | e2e | Visa 300 June 2026, offset 80; the offsets `GET` answers 503 (browser route) | open Subscriptions, choose June 2026 in the Monthly budget; stop the failure; press Try again in the Repayments group | while failed: pie `Visa: SGD 300.00 (100%)`, the note text of the Contract in the pie, and `The repayments could not be loaded.` in Repayments; after Try again: `Visa: SGD 220.00 (100%)` and the note gone |

## 8. Steps

### Step 1 — The figures take offsets off
- **Tests:** E2E-01, E2E-02, E2E-03, E2E-04, E2E-05, E2E-06, E2E-07, E2E-08, E2E-09, E2E-10, E2E-11
- **Depends on:** none
- **Files:**
  - change `src/lib/admin/spendingFigures.ts`
  - change `src/lib/admin/budgetSlices.ts`
  - add `e2e/offsets-lower-card-month.spec.ts`
- **Risk:** low — pure functions; the existing figure specs prove no caller changes.
- **Verify:**
  - `npx playwright test e2e/offsets-lower-card-month.spec.ts -g "E2E-01|E2E-02|E2E-03|E2E-04|E2E-05|E2E-06|E2E-07|E2E-08|E2E-09|E2E-10|E2E-11"` → 11 passed
  - `npx playwright test e2e/monthly-budget-pie.spec.ts e2e/yearly-spending-bars.spec.ts e2e/no-double-count-paid-subscriptions.spec.ts e2e/spending-friend-offsets-design.spec.ts --workers=1` → existing specs, all pass
- **Stop-if:** `offsetCents` or `SpendingOffset` is missing from `src/lib/admin/spendingOffsets.ts` (record-friend-repayments not landed).
- **Notes:** E2E-08 and E2E-09 are titled `[guard]` (true before the Step). `figureOf` returns early when `payments === null`; restructure so offsets apply with no payments, and with no offsets the charge alone applies as today; keep the `recorded <= 0` early return before any offset is read (D2).

### Step 2 — The Subscriptions area feeds the charts the held offsets
- **Tests:** E2E-12, E2E-13, E2E-14, E2E-15
- **Depends on:** Step 1
- **Files:**
  - change `src/app/components/admin/SpendingArea.tsx`
  - change `CLAUDE.md`
  - change `Reference.md`
  - change `e2e/offsets-lower-card-month.spec.ts`
- **Risk:** low — two props passed on; the held state and both charts already exist.
- **Verify:**
  - `npx playwright test e2e/offsets-lower-card-month.spec.ts -g "E2E-12|E2E-13|E2E-14|E2E-15"` → 4 passed
  - `npx playwright test e2e/record-friend-repayments.spec.ts e2e/no-double-count-paid-subscriptions.spec.ts e2e/spending-friend-offsets-design.spec.ts --workers=1` → existing specs, all pass
- **Stop-if:** `SpendingArea.tsx` is not the only caller of `buildMonthPie` and `buildYearBars`.
- **Notes:** E2E-14 is titled `[guard]`. `CLAUDE.md`: in the friend-repayments sentence of Content storage replace "no chart, total or bill reads them yet" with: the Monthly budget pie and the Yearly spending bars take a card's or Cash's repayments for a month off its recorded amount through `offsetCents` of `src/lib/admin/spendingOffsets.ts`, after the paid subscriptions, never below zero and only where an amount is recorded; the bill, the monthly totals and the spend pie by tag are unchanged; with the repayments unreadable the charts draw as before and say "The repayments could not be loaded, so nothing is taken off a card or Cash."; nothing is stored or added. `Reference.md`: the same facts in the spending paragraph beginning `Spending cards:`.

## Version history

| Version | Date | Change |
| --- | --- | --- |
| 1 | 2026-12-18 | First version. |
| 2 | 2026-12-18 | Review notes: E2E-04 pins `nothing-to-show`, E2E-12 confirms the delete, Step 1 keeps the `recorded <= 0` early return. |
