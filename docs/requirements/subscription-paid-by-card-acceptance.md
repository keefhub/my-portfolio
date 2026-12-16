# Subscription paid by card: intent acceptance

- **Intent:** `docs/requirements/subscription-paid-by-card-intent.md`

## Coverage

| Intent line | Outcome (one line) | Test id | Kind |
| --- | --- | --- | --- |
| §6.1 | Adding a subscription offers Not set, Cash and the cards of its currency; the choice shows on the row after saving and a reload | E2E-ACC-01 | automated |
| §6.2 | The payment is set, changed to Cash and cleared in the change form; changing name or price keeps it | E2E-ACC-02 | automated |
| §6.3 | Subscription 20 paid by Visa, Visa recorded 100: Subscriptions 20, Visa 80, total 100 not 120 | E2E-ACC-03 | automated |
| §6.4 | Subscription 20 paid by Cash, Cash recorded 50: Cash 30 | E2E-ACC-04 | automated |
| §6.5 | Visa recorded 10, subscription 20 paid by Visa: Visa 0 on the pie and the bars, never negative | E2E-ACC-05 | automated |
| §6.6 | No amount recorded for Visa: Subscriptions still 20, Visa not recorded | E2E-ACC-06 | automated |
| §6.7 | Yearly 120 paid by Visa renewing in March takes 120 off March only in the yearly bars | E2E-ACC-07 | automated |
| §6.8 | A Not set subscription is counted as before | E2E-ACC-08 | automated |
| §6.9 | No other-currency card is offered and the server refuses such a save | E2E-ACC-09 | automated |
| §6.10 | Deleting a card leaves its subscriptions listed as Not set | E2E-ACC-10 | automated |
| §6.11 | Changing a subscription's tag keeps its payment | E2E-ACC-11 | automated |
| §6.12 | The assistant adds a subscription "paid by Visa" (shown, saved after Approve); a price change keeps the payment | E2E-ACC-12 | automated |
| §6.13 | A signed-out visitor cannot read or change a payment | E2E-ACC-13 | automated |
| §5.1 | No subscription counted twice when its payer has an amount | E2E-ACC-03, E2E-ACC-04, E2E-ACC-07 | automated (negative) |
| §5.2 | Every subscription is still counted in the Subscriptions slice | E2E-ACC-06, E2E-ACC-10 | automated (negative) |
| §5.3 | No card or Cash slice, bar segment or total below zero | E2E-ACC-05 | automated (negative) |
| §5.4 | Other saves, a tag change and a non-payment assistant change never change the payment | E2E-ACC-02, E2E-ACC-11, E2E-ACC-12 | automated (negative) |
| §5.5 | A card of another currency is refused by the server and not offered | E2E-ACC-09 | automated (negative) |
| §5.6 | Deleting a card never deletes a subscription; it becomes Not set | E2E-ACC-10 | automated (negative) |
| §5.7 | Visitor and non-owner are refused before any database call | E2E-ACC-13 | automated (negative) |
| §5.8 | Nothing public, in Publish status, or sent to another site | E2E-ACC-14 | automated (negative) |
| §5.9 | No stored card name or id reaches Anthropic | E2E-ACC-12 | automated (negative) |
| §5.10 | Monthly totals and the spend pie by tag are unchanged | E2E-ACC-15 | automated (negative) |
| §7 | Merging the pull request; checking the charts against a real statement in SIT | — | manual: needs the owner's merge and a real card statement in SIT, which no test can observe |

## Test fixes

None.

## Open findings

None.

## Correction after the first run (E2E-ACC-15)

The first run failed because the "before" snapshot of the spend-by-tag panel was read while the chart still showed "Loading chart…" (the figures matched). That was wrong about the intent, which compares the figures, not the loading state. The test now waits until the placeholder is gone and the panel shows its Total line before each snapshot; the comparison of figures is unchanged.
