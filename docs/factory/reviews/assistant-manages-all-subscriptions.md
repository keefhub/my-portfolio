# After-action review: assistant-manages-all-subscriptions

Written by the conveyor's `review-run` stage after the run's pull request was opened, from the run's own records only. Suggestions are not made until the owner approves them, each in its own pull request.

The run decomposed and designed the goal, then built only the first slice, assistant-manages-subscription-tags (4/4 Steps committed). It stopped at the feature review on a duplicated tag lookup. The other four slices have no spec. The change that would have helped most is to make the spec's reuse requirements, and the import-path limit that blocked them, visible at Step 1, so the worker would not copy code the spec said to reuse.

## The run in numbers

| Slice | Steps committed | Dispatches | Failed red | Failed gates | Faults | Blocked | Revisions | Corrections | Stops | No trailer |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| assistant-manages-subscription-tags | 4/4 | 22 | 1 | 1 | 0 | 0 | 0 | 0 | 1 | 2 |
| assistant-manages-spending-cards | 0/- | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| assistant-records-income-and-spending | 0/- | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| assistant-manages-friend-repayments | 0/- | 2 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| assistant-answers-subscription-questions | 0/- | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| **all** | | 27 | 1 | 1 | 0 | 0 | 0 | 0 | 1 | 2 |

## Cost by station

| Station | Calls | Input tokens | Output tokens |
| --- | --- | --- | --- |
| implement | 5 | 9,589,716 | 54,148 |
| tests | 6 | 6,023,179 | 61,235 |
| spec-write | 1 | 4,463,962 | 47,222 |
| story-write | 6 | 2,631,322 | 30,473 |
| feature-review | 2 | 1,185,354 | 12,609 |
| spec-revise | 1 | 1,111,086 | 21,912 |
| spec-verify | 1 | 1,060,826 | 8,924 |
| fix | 2 | 1,010,161 | 3,552 |
| risk-review | 2 | 500,591 | 5,284 |
| spec-cold-read | 1 | 365,932 | 4,011 |

## Why the specs were revised

| Slice | Reasons |
| --- | --- |
| assistant-manages-subscription-tags | review: 1 |

## What went wrong

- **The feature review failed and stopped the run on a blocking structure defect: `tagOf` copies `tagOfSubscription` instead of calling it. The other four slices were not specced or built.** Cause: At Step 1 the worker found that `subscriptionTags.ts` imports through the '@/' alias, which plain Node cannot load for E2E-01. It copied the two-line lookup instead of changing that import to a relative path. It did change the same kind of import in `assistantSectionKit.ts`. The spec's Contract said `tagOf` goes through `tagOfSubscription`, and no earlier check compared the code with that line. _Evidence: `.run-logs/assistant-manages-subscription-tags/stop.md (FAIL blocking src/lib/admin/assistantMoneyData.ts:188)`, `docs/features/assistant-manages-subscription-tags/log.md, Step 1 first [auto] decision (tagOf repeats the two-line lookup)`_
- **Step 4's gate failed once and the Step needed three attempts. Two parallel-run test failures, E2E-03/11/21, were caused by the locked spec's two describe blocks sharing one stand-in database. The fix touched a locked spec's run mode.** Cause: The test author's spec did not set a file-level run mode, so its two describe blocks ran in parallel workers against shared state. The implementer reported that it did not confirm the cause, and a later fix attempt added `test.describe.configure`. _Evidence: `docs/features/assistant-manages-subscription-tags/log.md, events 04:58:15 gate fail and 04:58:54 fix a2`, `docs/features/assistant-manages-subscription-tags/log.md, Step 4 deviations (fix a2 and implement a1)`_
- **Step 3's first red check failed because 1 test passed before any implementation (a red check that was not red). The tests worker was redispatched.** Cause: The records do not say which test passed or why. The attempt-2 dispatch took 10s and 1,244 output tokens. _Evidence: `docs/features/assistant-manages-subscription-tags/log.md, events 04:28:34 red fail and 04:28:46 tests attempt 2`, `brief: Failed red checks: step 3: 1 passing`_
- **Spec writing was costly and its first draft failed review. spec-write used about 4.2M cache-read tokens and 47k output tokens, and spec-verify and spec-cold-read both failed. The spec was then rewritten at spec-revise, which cost another 1.0M cache-read tokens.** Cause: The records do not show what the reviewers found. The brief gives 'review' as the reason for the spec revision. _Evidence: `docs/features/assistant-manages-subscription-tags/log.md, events 04:01:09 to 04:05:09`, `brief: Spec revision reasons: review`_
- **Step 2 implement and the Step 2 and Step 3 deviations show the Steps' Files lists were incomplete. The worker worked around `assistantListFields.ts` and `storeErrors.ts`, which were not in the Step's Files. It then edited the older design specs' allow-lists (B3) three times to admit new files.** Cause: The spec's Files lists and the earlier design spec's allow-list did not cover the modules the Steps needed. _Evidence: `docs/features/assistant-manages-subscription-tags/log.md, Step 2 deviations`, `docs/features/assistant-manages-subscription-tags/log.md, Step 3 third deviation (DESIGN-B3 allow-list)`_
- **The story-review for the goal failed once and the decomposition then moved on to design. The records show no reason for the failure.** Cause: Not recorded in the records read. _Evidence: `docs/requirements/assistant-manages-all-subscriptions-events.jsonl line 2 (story-review outcome fail)`_

## What went right

- The feature review caught a real structure defect that the gate and the e2e spec did not: a copy of an existing function, against the spec's Contract. It named the fix. _Evidence: `.run-logs/assistant-manages-subscription-tags/stop.md`_
- The mechanical gate caught a fault at Step 4, and the fix worker cleared it in about 38 seconds. _Evidence: `docs/features/assistant-manages-subscription-tags/log.md, events 04:58:15 gate fail and 04:58:54 fix a2`_
- Steps 1 to 3 each committed on the first implementation attempt with a passing gate. Both high-risk reviews (Step 2 and Step 3) passed. The design stage's tests passed. _Evidence: `docs/features/assistant-manages-subscription-tags/log.md, Steps table and events for Steps 1 to 3`, `docs/requirements/assistant-manages-all-subscriptions-events.jsonl line 4 (design-review pass)`_

## What could have been done better

- At Step 1 the worker should have fixed the '@/' import in `subscriptionTags.ts` (the same fix it applied in `assistantSectionKit.ts`). It should not have copied the lookup. The spec could have said which file's imports to change. _Evidence: `docs/features/assistant-manages-subscription-tags/log.md, Step 1 decisions`, `stop.md FAIL blocking line 188`_
- The test author should have set the file-level run mode in the locked spec. The two describe blocks shared stand-in state, which cost two extra implement and fix rounds in Step 4. _Evidence: `docs/features/assistant-manages-subscription-tags/log.md, Step 4 deviations`_
- The spec's Files lists could have named `assistantListFields.ts`, `storeErrors.ts` and the allow-list files up front. _Evidence: `docs/features/assistant-manages-subscription-tags/log.md, Step 2 deviations`_

## Suggested factory improvements

- **Add a check to `npm run check:task` that lists each Contract line of the form 'X goes through Y' for the Step. It would fail when the new function body repeats Y's body or does not reference Y. As a first version, let the worker report when it did not use a named reuse. The conveyor would then turn that report into a stop before the commit, not at the feature review.** (in `scripts/factory/ check:task (mechanical gate) and the implementer's instructions`). Answers: The tagOf copy that stopped the run at the feature review. _Evidence: `stop.md FAIL blocking line 188`, `log.md Step 1 first decision`_
- **Tell the implementer that when a Contract-named reuse cannot be imported (for example the '@/' alias under plain Node), it must change the import path in the reused file, not copy the function, and that this is allowed even if the file is not in the Step's Files.** (in `Implementer agent instructions (.claude/agents/) and the step packet's Notes`). Answers: The copy of tagOfSubscription, and the Files-list deviations in Step 2. _Evidence: `log.md Step 1 first and second decisions`, `log.md Step 2 deviations`_
- **Add a check in the tests step (or `check:spec`) that a spec file with several describe blocks sharing one stand-in or reply file sets a file-level serial `test.describe.configure`.** (in `Test author instructions and the e2e spec check`). Answers: The parallel-run failures of E2E-03/11/21 and the extra rounds in Step 4. _Evidence: `log.md Step 4 deviations (fix a2)`_

