# After-action review: subscription-paid-by-card

Written by the conveyor's `review-run` stage after the run's pull request was opened, from the run's own records only. Suggestions are not made until the owner approves them, each in its own pull request.

Two of three slices (set-subscription-payment-method, no-double-count-paid-subscriptions) built cleanly, with e2e specs and feature reviews passing. The third, assistant-sets-subscription-payment, stopped at Step 3 with tests-not-red because the new tests already passed before Step 3 code. The change that would help most is catching tests that cannot fail earlier, at spec or test-authoring time, so a stop is not the first sign.

## The run in numbers

| Slice | Steps committed | Dispatches | Failed red | Failed gates | Faults | Blocked | Revisions | Corrections | Stops | No trailer |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| set-subscription-payment-method | 3/3 | 15 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 1 |
| no-double-count-paid-subscriptions | 2/2 | 10 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 1 |
| assistant-sets-subscription-payment | 2/3 | 12 | 3 | 0 | 0 | 0 | 0 | 0 | 1 | 1 |
| **all** | | 37 | 3 | 0 | 0 | 0 | 0 | 0 | 1 | 3 |

## What went wrong

- **Run stopped at assistant-sets-subscription-payment Step 3 with tests-not-red; the goal's PR is unfinished, with Step 3, intent acceptance and the thermos review not run.** Cause: The Step 3 tests (E2E-12 to 16, 18, 20) passed before any Step 3 code. The stop file says Steps 1 and 2 may have built that behaviour, or the tests do not check what Step 3 adds. The records do not settle which. _Evidence: `.run-logs/subscription-paid-by-card/stop.md lines 1-5`, `.run-logs/assistant-sets-subscription-payment/stop.md (8 'PASSES before the code' lines)`, `review-run-input.md: Steps 2/3 committed, stops: tests-not-red`_
- **Three failed red checks in the assistant slice (step 2 with 1 passing, step 3 twice with 16 passing). Retries did not fix the tests, and the task failed twice.** Cause: Not recorded why the rewritten step 3 tests still passed before the code. The same 16 passing count on both attempts suggests the cause was not addressed. _Evidence: `review-run-input.md: Failed red checks: step 2: 1 passing; step 3: 16 passing; step 3: 16 passing`, `.run-logs/subscription-paid-by-card/stop.md line 1 'task failed twice'`_
- **In set-subscription-payment-method, Step 3 failed its first risk review and needed a fix. An untouched edit form could overwrite the stored payer.** Cause: The first implementation sent a payment save on every edit. The fix tracked whether the owner touched the payer. The test author's tests had not caught this. _Evidence: `docs/features/set-subscription-payment-method/log.md: risk-review attempt 1 fail at 16:33:47; fix attempt 2`, `docs/features/set-subscription-payment-method/log.md Completion summary 'Auto-revisions'`_
- **The spec's error-body key was wrong (`problem`, real key `error`), so Step 2's implementer had to deviate. The spec's first review also found that the payer check rejected "cash".** Cause: The spec writer misread the wire shape and the payer rule. The spec verify and cold-read stations flagged the cash issue, but the wrong error key survived into the Step. _Evidence: `docs/features/set-subscription-payment-method/log.md: Step 2 Deviation (implement a1)`, `docs/features/set-subscription-payment-method/log.md: spec-verify fail, spec-cold-read fail, spec-revise; Spec review line`_

## What went right

- The tests-not-red check stopped the run instead of letting a Step with tests that cannot fail be committed. The stop names the exact tests. _Evidence: `.run-logs/assistant-sets-subscription-payment/stop.md`, `review-run-input.md: Stops: tests-not-red`_
- Spec review caught a blocking defect (the payer check rejecting 'cash') before any code was written. _Evidence: `docs/features/set-subscription-payment-method/log.md: spec-verify fail, spec-cold-read fail, spec-revise; Completion 'Spec review: one round'`_
- The risk review of Step 3 caught a real defect (the form overwriting the stored payer), and the fix passed the second review. _Evidence: `docs/features/set-subscription-payment-method/log.md: risk-review fail then pass; fix a2 decisions`_
- no-double-count-paid-subscriptions ran with no failed red check, gate, fault or revision. Both Steps committed on attempt 1, the e2e spec passed 15 of 15 and the feature review passed. _Evidence: `docs/features/no-double-count-paid-subscriptions/log.md Steps table and Completion Verification`_
- set-subscription-payment-method finished with the build ok, its e2e spec 15 of 15, the feature review PASS and no completion fix. _Evidence: `.run-logs/set-subscription-payment-method/completion.md Verification`_

## What could have been done better

- The assistant slice's spec or test rows could have said which behaviours Steps 1 and 2 already deliver, so Step 3's tests would assert only what is new. Guards that are already true by design could have been titled [guard] from the start. _Evidence: `.run-logs/assistant-sets-subscription-payment/stop.md: stop text 'add [guard] to its title'`, `review-run-input.md: step 3 red checks 16 passing twice`_
- The spec should have checked the real error wire key (`error`) and the 'cash' payer rule before writing Steps. _Evidence: `docs/features/set-subscription-payment-method/log.md: Step 2 Deviation; spec-verify fail`_
- The follow-up notes should be tightened: E2E-05(a) cannot tell the form's clearing save from the server hiding an invalid link, and the zero-payer pie row is matched by position, which relies on Left over staying last. _Evidence: `.run-logs/set-subscription-payment-method/completion.md Follow-ups`, `.run-logs/no-double-count-paid-subscriptions/completion.md Follow-ups`_

## Suggested factory improvements

- **When a test author's output fails the red check with passing tests, run a diagnostic before the retry. It should compare each passing test's rows to the earlier Steps' Files and tell the author whether the behaviour is already built by an earlier Step. If so, ask for [guard] titles or a rewrite aimed at the new behaviour. Do not retry blindly with the same prompt.** (in `scripts/factory (the red / step command) and the tests-station instructions`). Answers: The tests-not-red stop and the repeated 16-passing red checks _Evidence: `review-run-input.md: step 3 16 passing twice`, `.run-logs/assistant-sets-subscription-payment/stop.md`_
- **Add a spec check at spec-verify time: every test row of a Step must name an assertion that earlier Steps' behaviour does not already satisfy, or be marked as a guard.** (in `spec-verify station instructions / check:spec`). Answers: Step 3 tests that pass before code, and Step 2's red failure _Evidence: `.run-logs/assistant-sets-subscription-payment/stop.md`, `review-run-input.md: step 2: 1 passing`_
- **Have the spec verifier check each Step's stated wire shapes (for example an error key) against the existing route code, and compare each Step's Files against the preceding Steps' Files.** (in `spec-verify station instructions`). Answers: The `problem` vs `error` deviation, and an assistant Step 3 that overlaps Steps 1 and 2 _Evidence: `docs/features/set-subscription-payment-method/log.md Step 2 Deviation`_
- **Make the stop file for the goal record the slice's own log.md and events path, and have the review brief list the assistant slice's events and log. The brief had no records for the stopped slice other than its stop.md, so the test author's and implementer's reports could not be reviewed.** (in `scripts/factory brief and stop writing for review-run`). Answers: The cause of the tests-not-red stop is not recorded in the reviewed records _Evidence: `review-run-input.md: Record list has no assistant-sets-subscription-payment log or events`_

