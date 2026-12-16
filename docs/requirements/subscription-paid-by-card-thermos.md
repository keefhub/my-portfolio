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

## Round 2

Input: `.run-logs/subscription-paid-by-card/thermos-2-input.md`. Reports: `.run-logs/subscription-paid-by-card/thermos-2-bugs.md`, `.run-logs/subscription-paid-by-card/thermos-2-quality.md`. Both reviewers confirm T1-T4 resolved with no regression.

| Id | Finding | Class | Reason | Outcome |
| --- | --- | --- | --- | --- |
| B1 | `paymentTyped` (`assistantSectionSubscriptions.ts:159`) accepts a model's `payment: "Cash"` without checking the owner's words, so the assistant can propose Cash the owner never named | blocking | quality reviewer: blocking; breaks BR-09 (the assistant never picks a payment the owner did not name) | fixed in beac7b8 |
| B2 | `sameSubscription` (`assistantSubscriptionStore.ts:35`) ignores the payment, so a payer the owner changed in the Subscriptions section after the proposal is overwritten by the proposal's payment on Approve | blocking | an older value overwriting a newer one (stale-read class, always blocking) | fixed in 4ef4609 |
| N8 | `draftPaymentProblem` builds a one-card list to call `checkPayer` | note | leftover of T1, behaviour-neutral | note |
| N9 | An unreachable payments store makes every assistant subscription turn unavailable | note | the spec's own rule (Decision 16, E2E-21) | note |
| N10 | `spendingFigures.ts` `forEach` churn and the `reduced` flag on drafts | note | style | note |
| N11 | `rows()` casts `key as string` | note | type tidiness | note |
| N12 | `e2e/subscription-paid-by-card-thermos-t4.spec.ts` named after a finding | note | the thermos-fix command names it so | note |
| N13 | `toData`/`fromData` payment shapes disagree; no caller | note | unused path | note |

## Round 3

Input: `.run-logs/subscription-paid-by-card/thermos-3-input.md`. Reports: `.run-logs/subscription-paid-by-card/thermos-3-bugs.md`, `.run-logs/subscription-paid-by-card/thermos-3-quality.md`. Both reviewers confirm B1 and B2 resolved with no regression; neither raises a blocking finding; N1-N13 unchanged.

| Id | Finding | Class | Reason | Outcome |
| --- | --- | --- | --- | --- |
| N14 | The B1 fix drops an unnamed Cash by mutating the reply's values inside the typed check | note | works today; covered by the B1 e2e test | note |
| N15 | The B2 fix marks "payer was read" with a WeakSet side channel; `withPayer` fabricates a payment shape; a cast on `row.payer` | note | type tidiness | note |
| N16 | `load` reads the list and the payers one after the other | note | at worst a conservative "changed" refusal | note |
| N17 | With no `list` on the payments store the payer comparison is skipped | note | unreachable in production (the real store always lists) | note |
| N18 | `named("cash")` is lenient (a card named "Cash Rewards" counts as naming Cash) | note | the owner still approves the proposal | note |

Result: pass
