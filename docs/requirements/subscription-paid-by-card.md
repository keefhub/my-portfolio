# Subscription paid by card: decomposition

- **Intent:** `docs/requirements/subscription-paid-by-card-intent.md`
- **Date:** 2026-12-15

## Restatement

The owner can say which spending card or Cash pays each subscription, and the Monthly budget pie and Yearly spending bars then take that subscription off the payer's recorded statement amount so it is not counted twice (intent §1).

## Impact analysis

### Touched modules

| Path | read / write | Why |
| --- | --- | --- |
| `src/lib/server/subscriptionSql.ts`, `subscriptionStore.ts` | read | Subscriptions route must stay untouched by payment (precedent: tag links) |
| `src/lib/server/subscriptionTagSql.ts`, `subscriptionTagStore.ts` | read | Precedent for a link table in its own first-use step |
| `src/lib/server/spendingSql.ts`, `spendingStore.ts` | write | Card delete must clear its payment links; payer currency check reads cards |
| `src/app/api/admin/subscriptions/` (new payment route beside `tags/`) | write | Owner-only read and set of payment method |
| `src/lib/admin/subscriptions.ts`, `SubscriptionEntry.tsx`, `SubscriptionsSection.tsx` | write | Payment choice in add and change form; payment shown on each row |
| `src/lib/admin/spendingFigures.ts` (`spendSources`, `buildMonthPie`, `buildYearBars`), `budgetSlices.ts` | write | Subtract paid subscriptions from payer's slice, floor at zero |
| `src/lib/admin/subscriptionRenewal.ts` | read | Renewal month for yearly subscriptions |
| `src/app/components/admin/SpendingArea.tsx`, `useSpending.ts`, `MonthlyBudget.tsx`, `YearlySpending.tsx` | write | Hand the payment links to the figures |
| `src/lib/admin/assistantSectionSubscriptions.ts`, `assistantSubscriptionStore.ts`, `src/app/api/admin/assistant/route.ts`, `src/lib/server/answer.ts` | write | Assistant proposes payment; matches typed card name on the server |
| `supabase/migrations/` | write | New migration for the link table |
| `CLAUDE.md`, `Reference.md` | write | Standing-rule amendments |

### New surface

A `subscription_payments` link table (subscription id primary key, payer card id or Cash, `on delete cascade` on the subscription and on the card), created by a new migration and on first use in the subscription first-use step (stand-in key `subscription_payments`); an owner-only route `/api/admin/subscriptions/payment/`; a payment choice and row label in the Subscriptions section. Persisted today: subscriptions, tags and tag links, income, cards and monthly amounts; nothing records a payer.

### Migration risk

None for existing data: every subscription starts with no link (Not set) and is counted as today. Migration is `if not exists` and mirrored in the runtime first-use step.

### What already covers part of this

Spending cards, monthly amounts, the budget pie and yearly bars exist, as do the tag-link precedent and the assistant's subscription section. None records or uses a payer.

## Slices

| Slug | Title | User goal | Intent lines served | Scenarios (est.) | Depends on | Needs (intent §4) |
| --- | --- | --- | --- | --- | --- | --- |
| set-subscription-payment-method | Choose how a subscription is paid | Pick Not set, Cash or a same-currency card when adding or changing a subscription, and see it on the row | §1, §2.4 rules 1-2-3-5-8, §5 currency, delete-card, owner-only, no-publish, edits-keep-payment; DoD 1, 2, 8 (storage side), 9, 10, 11, 13 | 8 | none | New stored link (approved) |
| no-double-count-paid-subscriptions | Charts take paid subscriptions off the payer | Monthly pie and yearly bars subtract paid subscriptions from the card or Cash amount | §1, §2.4 rules 4-5-6, §5 no double, none dropped, never negative, totals unchanged; DoD 3, 4, 5, 6, 7, 8 | 8 | set-subscription-payment-method | None |
| assistant-sets-subscription-payment | Assistant proposes the payment method | Ask the assistant to add or change a subscription "paid by Visa" | §2.4 last rule, §5 no card name or id sent, assistant change keeps payment; DoD 12 | 6 | set-subscription-payment-method | Existing assistant call (approved) |

## Run order

| # | Slug | Why here | Status |
| --- | --- | --- | --- |
| 1 | set-subscription-payment-method | Carries the link table, route and form every other slice uses | written |
| 2 | no-double-count-paid-subscriptions | Needs recorded payers to subtract | written |
| 3 | assistant-sets-subscription-payment | Last: needs the route and the stored link to save through | written |

Placed after the last existing row of the `CLAUDE.md` order table (110).

## Coverage of the intent

| Intent line (§5 constraint or §6 definition of done) | Slice(s) |
| --- | --- |
| No double count when payer has amount | no-double-count-paid-subscriptions |
| No subscription left out of every slice | no-double-count-paid-subscriptions |
| Never below zero | no-double-count-paid-subscriptions |
| Other saves, tag, non-payment assistant change keep payment | set-subscription-payment-method, assistant-sets-subscription-payment |
| Different-currency card refused by server | set-subscription-payment-method |
| Deleting a card keeps subscriptions, Not set | set-subscription-payment-method |
| Owner-only route checked before database call | set-subscription-payment-method |
| Nothing published or sent out | set-subscription-payment-method, assistant-sets-subscription-payment |
| No stored card name or id sent to Anthropic | assistant-sets-subscription-payment |
| Monthly totals and tag spend pie unchanged | no-double-count-paid-subscriptions |
| DoD 1, 2, 9, 10, 11, 13 | set-subscription-payment-method |
| DoD 3, 4, 5, 6, 7, 8 | no-double-count-paid-subscriptions |
| DoD 12 | assistant-sets-subscription-payment |

## Decisions

1. [auto] Where the link lives: a separate `subscription_payments` table and route, not a column on `subscriptions`. Why: [human: intent §8] precedent; the subscriptions route's six-value replace then cannot clear it.
2. [auto] Cash representation: null `card_id` with a row present means Cash; no row means Not set. Why: matches `spending_amounts` where null is Cash.
3. [auto] Currency of a payer is checked on the server at save; changing a card's currency is already impossible, so a stored link never goes stale. Why: card currency is set on add and never changed.
4. [auto] Changing a subscription's currency clears a mismatching payer (back to Not set). Why: keeps hard constraint on currency with the simplest rule.
5. [auto] Slice 1 shows payment but the charts change only in slice 2. Why: each slice is actable alone; the owner can pick and see a payment before figures use it.
6. [auto] Subtraction is applied only to the pie's and bars' currency, in `spendingFigures.ts`; the Subscriptions slice and all monthly totals stay untouched. Why: [human: intent §2.4, §5].
7. [auto] A yearly subscription is subtracted in its renewal month only, using the renewal month stored on the subscription. Why: [human: intent §2.4].
8. [auto] The assistant's typed payer name is matched on the server against cards (case-insensitive); an unmatched or ambiguous name becomes the existing one-short-question turn. Why: [human: intent §5] no card name sent.

## Human-only

- Merging the pull request into `develop`, and later into `master`.
- Checking the charts against a real statement in SIT.

## Rejected splits

- Layer split (table and route, then form, then figures): the first piece is not actable in the app. Merged into slice 1.
- Separate slices for add and change: same form and route, too small.

## Open findings

None.
