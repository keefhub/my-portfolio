# After-action review: spending-friend-offsets

Written by the conveyor's `review-run` stage after the run's pull request was opened, from the run's own records only. Suggestions are not made until the owner approves them, each in its own pull request.

The goal reached a reviewed result: both slices committed, acceptance had no open findings, and thermos passed in round 2. Most of the churn came from flaky older timing tests (E2E-24, E2E-18, E2E-14) and from a duplicated-logic quality finding in round 1. Making the timing tests stable, and having the gate rerun and tell flakes apart from real failures, would have helped most.

## The run in numbers

| Slice | Steps committed | Dispatches | Failed red | Failed gates | Faults | Blocked | Revisions | Corrections | Stops | No trailer |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| record-friend-repayments | 6/6 | 33 | 0 | 5 | 1 | 1 | 0 | 1 | 2 | 3 |
| offsets-lower-card-month | 2/2 | 11 | 0 | 1 | 0 | 0 | 0 | 0 | 0 | 1 |
| **all** | | 44 | 0 | 6 | 1 | 1 | 0 | 1 | 2 | 4 |

## Cost by station

| Station | Calls | Input tokens | Output tokens |
| --- | --- | --- | --- |
| tests | 6 | 8,190,670 | 87,145 |
| implement | 9 | 7,183,231 | 54,424 |
| spec-revise | 6 | 4,526,335 | 28,098 |
| spec-write | 2 | 4,330,174 | 53,525 |
| fix | 5 | 2,502,057 | 9,006 |
| feature-review | 5 | 1,881,963 | 18,565 |
| spec-verify | 2 | 1,476,666 | 11,757 |
| risk-review | 4 | 1,178,183 | 7,855 |
| spec-cold-read | 2 | 1,128,355 | 12,923 |
| story-write | 3 | 1,055,961 | 12,262 |

## Why the specs were revised

| Slice | Reasons |
| --- | --- |
| record-friend-repayments | review: 1, blocked: 1, thermos-fix: 3 |
| offsets-lower-card-month | review: 1 |

## What went wrong

- **Step 2 of record-friend-repayments ended in the task-failed-twice stop. The first fix attempt was blocked, a spec revision followed, and the retry failed its gate twice.** Cause: The completion summary blames a timing race in the older test E2E-24 of record-monthly-spending.spec.ts. The owner approved a fix to that test (d2c7e82), and the step then passed on resume. The log does not show how the first blocked fix was blocked. _Evidence: `docs/features/record-friend-repayments/log.md events 01:33:57 (fix blocked), 01:34:34 (spec-revise 2), 01:49:09 (stop task-failed-twice)`, `docs/features/record-friend-repayments/log.md ## Completion Summary`_
- **Step 1 of record-friend-repayments failed its gate on the first attempt because the design check B5 (monthly-card-spending-design.spec.ts) rejected two files that already existed. The implementer could not tell whether the failure predated its change, and noted that the CLAUDE.md route-row warning was deferred.** Cause: The B5 allowed list for the word 'spending' did not include assistantSubscriptionPayment.ts and assistantBoard.ts, which an earlier slice had committed. The check was stale before this run began. _Evidence: `docs/features/record-friend-repayments/log.md Step 1 Deviation (implement a1) and Decision (fix a2)`, `docs/features/record-friend-repayments/log.md gate fail 01:22:49`_
- **Older tests were flaky and cost extra attempts in several places: E2E-14 at completion in step 4, a gate failure in step 2 of offsets-lower-card-month, and E2E-18 in the thermos re-verify.** Cause: The tests read the page before the menu counts or the publish-status line had loaded. They were fixed by adding waits, with no assertion changed. _Evidence: `docs/features/record-friend-repayments/log.md Step 4 Deviation (fix a2)`, `docs/features/offsets-lower-card-month/log.md Step 2 Deviation (fix a2) and gate fail 02:28:55`, `docs/requirements/spending-friend-offsets-thermos.md Round 1 note`, `docs/features/offsets-lower-card-month/log.md ## Completion Follow-ups`_
- **The thermos quality review failed in round 1 with three blocking findings (T1, T2, T3), all duplicated or redundant logic in code that this goal added. Steps 4 to 6 of record-friend-repayments were then added to fix them.** Cause: The implementers copied the cards board and the write-error mapping instead of reusing them, and pre-read the whole list before an update. The per-step gate and the risk review did not catch this, and the feature reviews passed. _Evidence: `docs/requirements/spending-friend-offsets-thermos.md T1, T2, T3`, `docs/requirements/spending-friend-offsets-events.jsonl thermos-quality attempt 1 fail`_
- **The completion-fix stop (completion-fix-failed) occurred in step 4. The e2e check found E2E-14 failing, and the fix attempt failed its gate. The next e2e then passed with no recorded code change.** Cause: The failure was the same timing flake in E2E-14. The records do not say whether the gate failure after the fix was also a flake. _Evidence: `docs/features/record-friend-repayments/log.md events 02:47:03 e2e-fix, 02:50:42 gate fail and stop, 02:52:37 e2e-pass`_
- **A feature-review worker fault: the answer lacked a verdict for 1 of 1 guard tests (review-incomplete). The review was dispatched again.** Cause: The reviewer's answer was incomplete. The records give no deeper cause. _Evidence: `docs/features/record-friend-repayments/log.md event 02:12:49 fault feature-review review-incomplete`, `brief: Worker faults: 1`_
- **The story-review station at goal level returned fail on attempt 1, and the run recorded no retry. The records do not show what it found or how it was resolved.** Cause: Not recorded in the records read. _Evidence: `docs/requirements/spending-friend-offsets-events.jsonl line 2 story-review fail`_
- **The cost of the design station was far above the others (cacheRead 3.2M, 294 s).** Cause: The records show the volume but not why it was large. _Evidence: `docs/requirements/spending-friend-offsets-events.jsonl line 3 design tokens`_

## What went right

- Intent acceptance covered every intent line, with no test fixes and no open findings. The negative guards were automated (never below zero, other months and cards unchanged, currency, owner-only access, public site, assistant). _Evidence: `docs/requirements/spending-friend-offsets-acceptance.md Coverage, Test fixes: None, Open findings: None`_
- The thermos review caught real maintainability defects. Its fixes landed in three commits, and round 2 passed on both stations. _Evidence: `docs/requirements/spending-friend-offsets-thermos.md Round 1 and Round 2`, `docs/requirements/spending-friend-offsets-events.jsonl thermos-bugs and thermos-quality attempt 2 pass`_
- offsets-lower-card-month ran cleanly: two steps, no red failures, no spec revision, no stop, and one gate failure that was a flake. The fix worker correctly made no code edit to hide the flake. _Evidence: `docs/features/offsets-lower-card-month/log.md Steps and Step 2 Deviation (fix a2)`, `brief: offsets-lower-card-month Stops: none`_
- Workers recorded their deviations openly, such as the E2E-14 change and the B5 list. This made the audit possible. _Evidence: `docs/features/record-friend-repayments/log.md Deviation entries for Steps 1, 2 and 4`_

## What could have been done better

- Fix the timing races in the older tests before building on them. The records show E2E-24, E2E-18 and E2E-14 each failed a gate or e2e run in this goal. _Evidence: `docs/features/record-friend-repayments/log.md Completion Summary and Step 4 Deviation`, `docs/requirements/spending-friend-offsets-thermos.md Round 1 note`_
- Reuse existing code in the first implementation of useSpending. The spec or step packet could have said to generalize the cards board into a shared loaded-list hook, and to reuse the write-outcome mapping, instead of leaving T1 and T2 to the thermos review. _Evidence: `docs/requirements/spending-friend-offsets-thermos.md T1, T2`, `docs/features/record-friend-repayments/log.md Step 4 and Step 5 Decisions`_
- The spec for Step 1 should have listed the B5 allowed-list files. D13 named only the three offsets files, but the check was already failing on two other files. _Evidence: `docs/features/record-friend-repayments/log.md Step 1 Deviation (fix a2)`_

## Suggested factory improvements

- **Make the gate rerun a failed locked older-feature test once on its own. If it passes on the rerun, record the failure as a flake and not as a failed attempt.** (in `scripts/factory gate step (npm run check:task)`). Answers: The step 2 task-failed-twice stop, the E2E-14 flake and the step 2 gate failure of offsets-lower-card-month _Evidence: `docs/features/offsets-lower-card-month/log.md Step 2 Deviation (fix a2)`, `docs/features/record-friend-repayments/log.md Step 2 Decision (fix a2): the single gate failure did not reproduce`, `docs/features/record-friend-repayments/log.md events 01:49:09 stop`_
- **Run the repo-wide design guards (such as the B5 check) before a step's tests are written. A failure that predates the step should be reported as a plan correction and not as a worker deviation.** (in `scripts/factory step, the baseline check before the tests station`). Answers: The step 1 gate failure caused by a stale B5 list _Evidence: `docs/features/record-friend-repayments/log.md Step 1 Deviation (implement a1) and Decision (fix a2)`_
- **Give the implementer instructions and the step packet a line telling it to look for an existing hook or helper that does the same job before copying one, and to name it. Add a duplicate-logic check to the risk review for high-tier steps.** (in `.claude/agents implementer instructions and the step packet template`). Answers: The thermos blocking findings T1, T2 and T3 _Evidence: `docs/requirements/spending-friend-offsets-thermos.md T1, T2, T3`_
- **Have the feature-review worker's guard-verdict check validate the answer and retry it inside the same dispatch, so a missing verdict is not recorded as a fault.** (in `scripts/factory feature-review station`). Answers: The feature-review review-incomplete fault _Evidence: `docs/features/record-friend-repayments/log.md event 02:12:49 fault`_

