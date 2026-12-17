# After-action review: factory-config-seam

Written by the conveyor's `review-run` stage after the run's pull request was opened, from the run's own records only. Suggestions are not made until the owner approves them, each in its own pull request.

Slice 1 (factory-reads-build-and-test-settings) built all 4 Steps, each needing one gate fix, then stopped at completion on a failing regression test (E2E-30). The other two slices were never specced or built. The change that would help most is a gate that runs the neighbouring factory specs on each Step, so a spec-reader change is caught at the Step and not at completion.

## The run in numbers

| Slice | Steps committed | Dispatches | Failed red | Failed gates | Faults | Blocked | Revisions | Corrections | Stops | No trailer |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| factory-reads-build-and-test-settings | 4/4 | 21 | 1 | 4 | 0 | 0 | 0 | 0 | 1 | 1 |
| factory-reads-branch-settings | 0/- | 2 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| factory-reads-doc-file-settings | 0/- | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| **all** | | 24 | 1 | 4 | 0 | 0 | 0 | 0 | 1 | 1 |

## Cost by station

| Station | Calls | Input tokens | Output tokens |
| --- | --- | --- | --- |
| implement | 4 | 6,209,891 | 32,727 |
| tests | 5 | 5,032,726 | 41,327 |
| story-write | 5 | 1,864,689 | 17,586 |
| fix | 4 | 1,514,658 | 6,318 |
| spec-write | 1 | 1,195,233 | 19,669 |
| spec-revise | 1 | 848,493 | 12,550 |
| spec-verify | 1 | 542,008 | 6,217 |
| spec-cold-read | 1 | 517,062 | 7,950 |
| feature-review | 1 | 326,042 | 6,147 |
| risk-review | 1 | 174,183 | 1,833 |

## Why the specs were revised

| Slice | Reasons |
| --- | --- |
| factory-reads-build-and-test-settings | review: 1 |

## What went wrong

- **The run stopped with completion-fix-failed. The wider factory regression run (248 of 249 passed) failed E2E-30: check-task.sh and the conveyor's spec reader disagree on Files and Risk for real specs such as add-subscriptions.** Cause: Not fully recorded: the stop detail is truncated (5 more lines in the log). The only changed path at the stop was scripts/factory/spec.ts, which Step 4 changed to use singleTestOf and strip the configured build prefix. No Step gate ran E2E-30. _Evidence: `.run-logs/factory-reads-build-and-test-settings/stop.md lines 3, 21-29, 78`, `docs/features/factory-reads-build-and-test-settings/log.md Step 4 decisions`_
- **Steps 2, 3 and 4 each failed the gate once and needed a fix dispatch. The fixes were about the gate's added-title check: an E2E id or quote characters in added lines.** Cause: Implementers wrote fixture text that matched the gate's added-line title scan. _Evidence: `docs/features/factory-reads-build-and-test-settings/log.md lines 26, 33, 40 and the fix a2 decisions in Steps 2-4`_
- **Step 1 tests failed the red check because they did not typecheck, so the test author was dispatched twice.** Cause: Not recorded beyond the brief's reason. _Evidence: `review-run-input.md: Failed red checks step 1`, `log.md lines 16-17`_
- **The spec needed a revision after the cold read failed, and the brief lists review as the reason.** Cause: The cold-read findings are not in the records I was given. _Evidence: `log.md lines 13-14`_
- **Every Step's Files list named files that were never touched, producing about 33 MANIFEST warnings at the stop.** Cause: The spec over-listed files. The implementers noted that config.ts needed no change in Steps 2 and 3. _Evidence: `stop.md lines 32-64`, `log.md Step 2 and 3 deviations`_
- **Step 4 implement took 1052s and about 2.2M cache-read tokens, the most of any dispatch. Slice 1 as a whole used 14.7M cache-read tokens.** Cause: Not recorded. _Evidence: `log.md line 39 and Totals`_
- **The decompose, design and design-tests stations ran twice. Story review and design review each failed once before passing on a retry.** Cause: Reasons are not in these records. _Evidence: `docs/requirements/factory-config-seam-events.jsonl lines 2-8`_
- **The review-run station itself faulted once with review-incomplete because the answer's read list omitted the files.** Cause: The read list was incomplete. _Evidence: `factory-config-seam-events.jsonl line 9`_

## What went right

- The tests-must-fail red check and the gate each caught real defects before any commit, so no failing Step reached git history. _Evidence: `log.md lines 16, 26, 33, 40`_
- All 4 Steps committed with 2 attempts each, and the feature's own e2e passed at completion. _Evidence: `log.md Steps table and line 44`_
- The stop was correct: a real regression in the neighbouring factory suite was caught before the work was marked complete. _Evidence: `stop.md lines 16-22`_

## What could have been done better

- The spec could have listed only the files each Step changes. Several Steps listed config.ts, which already held the helpers. _Evidence: `log.md Step 2, 3 deviations`, `stop.md MANIFEST warnings`_
- The Step 4 author could have run the factory-conveyor spec before handing over, since spec.ts feeds the check that E2E-30 compares. _Evidence: `stop.md lines 22, 78`_

## Suggested factory improvements

- **Have check-task.sh run the neighbouring factory specs (at least factory-conveyor.spec.ts E2E-30) whenever a Step's diff touches scripts/factory/spec.ts or scripts/check-task.sh.** (in `scripts/check-task.sh and the profile's gate rules`). Answers: The wentWrong item about the completion-fix-failed stop on E2E-30. _Evidence: `stop.md lines 22, 78`_
- **Have the gate warn about a literal E2E id or quote pattern in a fixture string before the implementer finishes, or let the station prompt name the added-title rule.** (in `implement station prompt in scripts/factory/stations.ts`). Answers: The wentWrong item about the gate failing on Steps 2-4. _Evidence: `log.md lines 79, 92, 107`_
- **Write the full failing test output to the stop file, not a truncated tail, so the cause is readable.** (in `scripts/factory stop writer`). Answers: The wentWrong item with the unrecorded cause. _Evidence: `stop.md line 30`_

