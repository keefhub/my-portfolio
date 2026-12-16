# Thermos record: subscription-paid-by-card

## Round 1

Input: `.run-logs/subscription-paid-by-card/thermos-1-input.md` (`git diff origin/develop...HEAD`, excluding `docs/` and `.run-logs/`). Reports: `.run-logs/subscription-paid-by-card/thermos-1-bugs.md`, `.run-logs/subscription-paid-by-card/thermos-1-quality.md`.

| Id | Finding | Class | Reason | Outcome |
| --- | --- | --- | --- | --- |
| T1 | The payer rule (Cash or a card of the subscription's currency) is written in three places (`checkPayer`, `payerShapeOk`, `saveableDraft`) plus a fake one-card list in `assistantSectionSubscriptions.ts` `check()`/`asCards()` with a currency cast | blocking | quality reviewer: blocking; logic duplicated across files the branch adds | fixed in 48f618d |
| T2 | `spendSources` evaluates each figure twice (`centsOf` and `reducedToZero`), `buildMonthPie` ties rows to sources by index, `PlainSubscriptions` has optional `id`/`month` that silently ignore payments | blocking | quality reviewer: blocking; also noted by the slice-2 feature review | fixed in 601abad |
| T3 | Payer matching and the ask-building are spread through the generic list reply (`assistantLists.ts` `resolveValues`, `holdsResolvable`, `askReply`, `orList`, a sixth `buildReply` parameter) instead of one payment helper | blocking | quality reviewer: blocking; a module taking on a second job | fixed in baa64db (design amended in 3f0bea2) |
| T4 | `useSubscriptionPayments.setPayment` cancels an in-flight reload (after a card change), so payments and card choices stay stale until the next load | blocking | raised by both reviewers; a newer read lost to an older state (stale read) | fixed in 49554d4 |
| N1 | `subscriptionPaymentStore.ts` repeats stand-in and database branches | note | maintainability only | note |
| N2 | `SubscriptionsSection.tsx` carries the payment-save flow and a sentinel value | note | maintainability only | note |
| N3 | `DraftPayment.cardCurrency` typed `string` not `SubscriptionCurrency` | note | type tidiness (folded into T1's fix where it touches) | note |
| N4 | `SpendingArea.tsx` `reporting` wrapper | note | style | note |
| N5 | Charts draw uncorrected while payments load, no hint | note | brief, matches the stated rule | note |
| N6 | `set()` reads cards outside the write lock | note | covered by the foreign key | note |
| N7 | A currency change saved while payments are not ready leaves a hidden link | note | harmless, self-correcting | note |
