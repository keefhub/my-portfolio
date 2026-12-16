# Factory log: set-subscription-payment-method

Rendered by `npm run factory -- close` (or `log`) from events.jsonl, the DONE worker reports and completion.md. Do not edit.

## Events

| Time | Type | Step | Station | Attempt | Outcome | Model | Tokens in/out/cache read/cache write | Duration |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2026-12-15T16:07:21.875Z | dispatch | - | spec-write | 1 | done | claude-sonnet-5-5 | 56/55976/3664336/210464 | 380.1s |
| 2026-12-15T16:08:54.500Z | dispatch | - | spec-verify | 1 | fail | claude-sonnet-5-5 | 18/10853/724040/130981 | 75.4s |
| 2026-12-15T16:09:32.411Z | dispatch | - | spec-cold-read | 1 | fail | claude-sonnet-5-5 | 14/5327/317384/63180 | 36.6s |
| 2026-12-15T16:10:46.797Z | dispatch | - | spec-revise | 1 | done | claude-sonnet-5-5 | 20/9313/919601/108372 | 57.5s |
| 2026-12-15T16:12:13.444Z | dispatch | 1 | tests | 1 | done | claude-sonnet-5-5 | 18/7340/616979/79255 | 43.2s |
| 2026-12-15T16:12:37.637Z | red | 1 | - | - | pass | - | - | - |
| 2026-12-15T16:14:54.600Z | dispatch | 1 | implement | 1 | done | claude-sonnet-5-5 | 18/9016/713195/99719 | 135.9s |
| 2026-12-15T16:16:36.918Z | gate | 1 | - | - | pass | - | - | - |
| 2026-12-15T16:16:55.258Z | dispatch | 1 | risk-review | 1 | pass | claude-sonnet-5-5 | 12/2145/325791/68654 | 17.5s |
| 2026-12-15T16:16:55.370Z | commit | 1 | - | 1 | committed | - | - | - |
| 2026-12-15T16:18:16.768Z | dispatch | 2 | implement | 1 | done | claude-sonnet-5-5 | 14/5211/510394/73616 | 73.5s |
| 2026-12-15T16:19:36.795Z | gate | 2 | - | - | pass | - | - | - |
| 2026-12-15T16:19:49.183Z | dispatch | 2 | risk-review | 1 | pass | claude-sonnet-5-5 | 10/1457/222474/53402 | 11.2s |
| 2026-12-15T16:19:49.325Z | commit | 2 | - | 1 | committed | - | - | - |
| 2026-12-15T16:21:54.974Z | dispatch | 3 | tests | 1 | done | claude-sonnet-5-5 | 30/21122/1414281/103041 | 117.2s |
| 2026-12-15T16:26:06.875Z | red | 3 | - | - | pass | - | - | - |
| 2026-12-15T16:30:08.460Z | dispatch | 3 | implement | 1 | done | claude-sonnet-5-5 | 18/5979/739339/82780 | 240.4s |
| 2026-12-15T16:33:25.035Z | gate | 3 | - | - | pass | - | - | - |
| 2026-12-15T16:33:47.274Z | dispatch | 3 | risk-review | 1 | fail | claude-sonnet-5-5 | 8/2639/206660/92239 | 21.3s |
| 2026-12-15T16:36:48.732Z | dispatch | 3 | fix | 2 | done | claude-sonnet-5-5 | 12/2414/424714/70123 | 180.3s |
| 2026-12-15T16:40:08.137Z | gate | 3 | - | - | pass | - | - | - |
| 2026-12-15T16:40:32.311Z | dispatch | 3 | risk-review | 2 | pass | claude-sonnet-5-5 | 8/3000/206811/92633 | 23.0s |
| 2026-12-15T16:40:32.436Z | commit | 3 | - | 2 | committed | - | - | - |
| 2026-12-15T16:41:48.268Z | completion | 3 | - | - | e2e-pass | - | - | - |
| 2026-12-15T16:42:28.234Z | dispatch | - | feature-review | 1 | pass | claude-sonnet-5-5 | 6/4483/128216/163717 | 39.0s |
| 2026-12-15T16:42:28.238Z | completion | 3 | - | - | review-pass | - | - | - |
| 2026-12-16T01:22:41.542Z | dispatch | - | spec-revise | 2 | done | claude-sonnet-5-5 | 18/5448/726625/81216 | 41.8s |
| 2026-12-16T01:23:29.603Z | dispatch | 4 | tests | 1 | done | claude-sonnet-5-5 | 18/5915/609530/78744 | 45.1s |
| 2026-12-16T01:24:08.814Z | red | 4 | - | - | pass | - | - | - |
| 2026-12-16T01:25:57.110Z | dispatch | 4 | implement | 1 | done | claude-sonnet-5-5 | 8/1820/243997/62440 | 107.2s |
| 2026-12-16T01:27:31.008Z | gate | 4 | - | - | pass | - | - | - |
| 2026-12-16T01:27:43.275Z | dispatch | 4 | risk-review | 1 | pass | claude-sonnet-5-5 | 8/1472/164369/52421 | 11.3s |
| 2026-12-16T01:27:43.388Z | commit | 4 | - | 1 | committed | - | - | - |
| 2026-12-16T01:28:43.930Z | completion | 4 | - | - | e2e-pass | - | - | - |
| 2026-12-16T01:29:33.088Z | dispatch | - | feature-review | 2 | pass | claude-sonnet-5-5 | 6/5730/133098/176780 | 48.1s |
| 2026-12-16T01:29:33.093Z | completion | 4 | - | - | review-pass | - | - | - |

## Steps

| Step | Attempts | Outcome |
| --- | --- | --- |
| 1 | 1 | committed |
| 2 | 1 | committed |
| 3 | 2 | committed |
| 4 | 1 | committed |

## Decisions and deviations

### Step 1

- Decision (implement a1): `set` reads the cards once, before entering the write queue; `list()` filters out payments whose subscription is missing, whose payer is no longer a card, or whose card's currency no longer matches the subscription's.
- Decision (implement a1): A stand-in subscription row with no `currency` reads as currency `null`, so a card payer on it is treated as invalid, but Cash stays valid.
- Decision (implement a1): On the database, a card deleted between the card read and the upsert gives a `23503`, which is re-checked and answered as `card-not-found`, or `not-found` if the subscription is gone.

### Step 2

- Decision (implement a1): The client reads a refusal's code from the `error` key, because `problemReply` in `adminRoute.ts` writes `{ error: ... }` and `readRejection` expects that key.
- Decision (implement a1): The client narrows each card's currency to `SubscriptionCurrency` with `SUBSCRIPTION_CURRENCIES` and rejects an unknown one as a request failure, so the `PayerCard` type holds.
- Decision (implement a1): In the hook, `retry()` sets `load` back to "loading" before the new read, while `reload()` re-reads without changing `load`.
- Decision (implement a1): In the hook, a `setPayment` call also bumps the read counter, so a read already in flight cannot overwrite the saved payment.
- Decision (implement a1): The select's styling combines `inputStyle` with `minWidth: 0`, `maxWidth: 100%` and `overflowWrap: anywhere`, and the wrapper uses `.field` and `.label`.
- Deviation (implement a1): The Step says an error body carries its code under the key `problem`, but the real wire key is `error`, so the client reads `error`.

### Step 3

- Decision (implement a1): `SpendingArea` wraps the three card handlers in one small generic helper, `reporting`, instead of three separate wrappers. The helper calls `onCardsChange` only when the outcome is ok and returns the outcome unchanged.
- Decision (implement a1): `CardOutcome` is imported from `@/lib/admin/spending` in `SpendingArea.tsx`, because `useSpending.ts` imports the type but does not export it.
- Decision (implement a1): `SubscriptionsSection` defines the payment save as a local async function inside `submit`, so the add and change paths share it. It records a failure in a local flag, and the notice is then the alert instead of the saved or added message.
- Decision (implement a1): The "Payments" group renders only while the payments load has failed and carries the Notice and a Try again button; the form's select shows the same failure text beside it, as D-11 says.
- Decision (implement a1): I did not edit `e2e/set-subscription-payment-method.spec.ts`. It already held the E2E-01 to E2E-14 rows, and the tests are locked.
- Decision (fix a2): The form's payment state is `string | null` (null means untouched), and the displayed value falls back to the stored payment of the edited subscription when it is ready.
- Decision (fix a2): The currency select's change handler now derives the new payment from the displayed value through `payerAfterCurrency`, so it counts as a touch.

### Step 4

- Decision (implement a1): The hook tracks reads with two refs: `pending` (a read is in flight) and `unsettled` (a read was in flight when the save started, or started while it ran). `unsettled` is cleared when any read's answer is accepted, as the Step says.
- Decision (implement a1): The re-read runs only after a successful save, and only while the hook is still mounted. A failed save keeps its existing re-read.

## Totals

- Events: 36
- Wall time: 9h 22m 11s (first to last event)

| Model | In | Out | Cache read | Cache write |
| --- | --- | --- | --- | --- |
| claude-sonnet-5-5 | 320 | 166660 | 13011834 | 1943777 |

## Completion

### Summary

Each subscription can now record who pays it: Not set, Cash, or one of the owner's spending cards in the subscription's own currency. The payer is kept as one stored link per subscription in a new table, created by a new migration and on first use like the subscription tags (`[human: intent §4]`). It is saved through its own owner-only payments route, separate from the six subscription values. The Subscriptions form has a Payment field, each row shows its payer, and the spending area uses the link so a card-paid subscription is not counted twice against that card's statement amount.

- Steps: 3 of 3, each committed and pushed.
  - Step 1: the link table, the rules and the owner-only route
  - Step 2: the browser client, the hook and the form field
  - Step 3: wiring the section, the row and the card hook-up
- Commits: e9f2514 (spec), 42832a0, aa06821, d2b1322.
- Auto-revisions: 0. Step 3 passed on its second attempt. The first attempt's fix changed the form so it sends a payment save only when the owner changed the payer. Before that, an untouched edit form could overwrite the stored payer.
- Spec review: one round. The blocking finding was that the payer check rejected "cash". The writer fixed it before any code was written.

### Verification

- Build: build ok.
- The feature's own e2e spec (`e2e/set-subscription-payment-method.spec.ts`): 15 passed, 0 failed, 0 flaky, 0 skipped, of 15.
- Feature review: PASS with no blocking findings. No completion fix was needed.

### Manual checks pending

None.

### Follow-ups

- Feature review note: E2E-05(a) cannot tell the form's clearing save apart from the server hiding an invalid link on read, because both answer with no payments. The only check on the form side is that the select shows "Not set" after the currency changes. The behaviour is correct, but a more specific assertion would make the test stronger.
- Feature review note: a payment save made right after a card is added, renamed or deleted can leave the card list stale until the next read. This only affects what is shown and is not a data error.
