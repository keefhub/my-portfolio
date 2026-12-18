# Offset friends' repayments against a card bill: decomposition

- **Intent:** `docs/requirements/spending-friend-offsets-intent.md`
- **Date:** 2026-12-18

## Restatement

The owner records each friend's repayment as an offset (note, amount, card or Cash, month) in the Subscriptions section's spending area, and the monthly budget pie and yearly spending bars draw that card's month lower by the offset, never below zero, while the entered bill stays as entered (matches intent §1).

## Impact analysis

### Touched modules

| Path | read / write | Why |
| --- | --- | --- |
| `src/lib/server/spendingSql.ts`, `src/lib/server/spendingStore.ts` | write | New offsets table in the `spending` first-use step; store functions |
| `supabase/migrations/` | write | New migration for the offsets table |
| `src/app/api/admin/subscriptions/spending-offsets/route.ts` | write | New owner-only route (the mechanical gate allows only `/api/admin/*`) |
| `src/lib/admin/spending.ts`, `spendingClient.ts` | write | Offset rules (note, amount, month, source) and browser client |
| `src/app/components/admin/useSpending.ts`, `SpendingArea.tsx` | write | Load offsets; the only user of `useSpending` hosts the new list |
| `src/app/components/admin/` (new offsets list component) | write | Add, change, delete and list offsets for the chosen month |
| `src/lib/admin/spendingFigures.ts` (`buildMonthPie`, `buildYearBars`) | write | Subtract offsets, floor at zero |
| `src/lib/admin/subscriptionTotals.ts` (`chargeCents`) | read | Existing subtraction of subscriptions paid by a card; offsets combine with it |
| `src/lib/admin/subscriptionBudget.ts`, subscription totals | read | Must stay unchanged |
| `CLAUDE.md`, `Reference.md` | write | Routes table row and content-storage amendment |

### New surface

One owner-only table for offsets (id, note, amount, card id or null for Cash, month; foreign key to `spending_cards` with `on delete cascade`; stand-in key to be named at design), a migration and a first-use step, one owner-only route, an offsets list and form in the spending area. Persisted today: `spending_cards`, `spending_amounts`, `subscription_payments`.

### Migration risk

None. One new table; existing tables are untouched and every statement is safe to run twice.

### What already covers part of this

Spending cards, monthly amounts, the monthly pie, the yearly bars and the payer subtraction exist. They supply the pattern (`useSpending`, `SpendingArea`, `spendingFigures`, `chargeCents`). Nothing records or subtracts offsets today.

## Slices

| Slug | Title | User goal | Intent lines served | Scenarios (est.) | Depends on | Needs (intent §4) |
| --- | --- | --- | --- | --- | --- | --- |
| record-friend-repayments | Record friend repayments | Add, change and delete an offset and see it listed for its month, kept after reload | §1; §2.4 rules 1, 2, 3, 6, 7; §5 owner-only route, not published, assistant never reads; DoD 1, 2, 6, 7, 8 | 6 | none | New table (approved) |
| offsets-lower-card-month | Offsets lower the card's month in the charts | See the card's month drawn lower by its offsets in the pie and the bars | §1; §2.2; §2.4 rules 3, 4, 5; §5 bill unchanged, never below zero, own card and month only, no currency conversion, totals and tag pie unchanged; DoD 3, 4, 5 | 6 | record-friend-repayments | None |

## Run order

| # | Slug | Why here | Status |
| --- | --- | --- | --- |
| 1 | record-friend-repayments | Carries the table, owner-only route, list and form; the owner can act it out alone | written |
| 2 | offsets-lower-card-month | Needs stored offsets to subtract; changes only the figures of the pie and the bars | written |

Both are placed after the last existing row of the `CLAUDE.md` order table (row 116).

## Coverage of the intent

| Intent line (§5 constraint or §6 definition of done) | Slice(s) |
| --- | --- |
| §5 entered bill never changed | offsets-lower-card-month (figures only); record-friend-repayments (never writes amounts) |
| §5 never below zero | offsets-lower-card-month |
| §5 offset lowers only its own card and month | offsets-lower-card-month |
| §5 no currency adding or converting | offsets-lower-card-month |
| §5 owner-only route checked first | record-friend-repayments |
| §5 not published, tracked, searched, counted, sent out, or on public pages | record-friend-repayments |
| §5 subscription totals and tag pie unchanged | offsets-lower-card-month |
| §5 assistant never reads or writes offsets | record-friend-repayments |
| DoD 1 add and list | record-friend-repayments |
| DoD 2 change, delete, reload | record-friend-repayments |
| DoD 3 300 minus 80 shows 220, bill reads 300 | offsets-lower-card-month |
| DoD 4 larger than the bill draws 0 | offsets-lower-card-month |
| DoD 5 other cards and months unchanged | offsets-lower-card-month |
| DoD 6 card delete removes its offsets | record-friend-repayments |
| DoD 7 signed-out or non-owner gets nothing | record-friend-repayments |
| DoD 8 public site shows nothing | record-friend-repayments |

## Decisions

1. [human: intent §4] New table: one owner-only offsets table in Supabase, a new migration and a first-use step, foreign key to cards with cascade delete.
2. [auto] Split: two slices, the record and list first, the chart effect second. Why: each can be acted out in the app, and the first is not a layer-only foundation.
3. [auto] Route path: `/api/admin/subscriptions/spending-offsets/`. Why: new routes must sit under `/api/admin/*`, and it follows the spending family.
4. [human: intent §8] Amount: above zero, up to 1,000,000,000, at most two decimals; Cash allowed as a source (null card id).
5. [auto] Note: required, trimmed, 1 to 100 characters, matching the card name limit style. Why: the intent leaves the limit open.
6. [auto] Offset currency: not stored; it follows its card's currency, and Cash follows the chart's currency. Why: intent §2.4 rule 3.
7. [human: intent §8] Combination with payer subtraction: subtract both, then floor the card's month at zero.
8. [auto] Month shape: the same month key as `spending_amounts`. Why: so the offset matches the chosen month in the pie and the bars.
9. [auto] The list shows the offsets of the chosen month in the spending area, and the add form opens on the chosen month.
10. [auto] An offset of a card whose currency is not the chart's currency is not drawn, like other-currency cards today. Why: never convert (§5).

## Human-only

- Merging the pull request.
- Checking the look of the offsets list on a phone (375 px) and in dark mode.

## Rejected splits

- Table and route as a first slice, with the UI and charts later: layer-only, nobody could act it out.
- One slice for everything: record, list and charts together are too many scenarios to review in one go.
- Separate slices for add, change and delete: each would be too thin and they share the same form.

## Open findings

None.
