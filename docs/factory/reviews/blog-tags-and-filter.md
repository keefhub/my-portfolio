# After-action review: blog-tags-and-filter

Written by the conveyor's `review-run` stage after the run's pull request was opened, from the run's own records only. Suggestions are not made until the owner approves them, each in its own pull request.

The goal finished: acceptance passed 17 of 17 and the thermos review passed after 3 rounds, but with heavy rework. Slice 1 had 4 stops and slice 2 had 3. Much of the churn came from the same rule or filter being built in a shape the thermos quality review then rejected, and from test data in older specs that nobody checked until the thermos stage. The change that would have helped most is a gate check or design constraint that gives the rule a single validation home, plus a check of older specs' fixtures when a validation rule tightens.

## The run in numbers

| Slice | Steps committed | Dispatches | Failed red | Failed gates | Faults | Blocked | Revisions | Corrections | Stops | No trailer |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| require-tag-to-publish-post | 6/6 | 42 | 5 | 3 | 0 | 2 | 2 | 2 | 4 | 3 |
| filter-blog-by-tag | 6/6 | 34 | 1 | 2 | 0 | 1 | 0 | 3 | 3 | 2 |
| link-post-tags-to-filter | 1/1 | 9 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 1 |
| **all** | | 85 | 6 | 5 | 0 | 3 | 2 | 5 | 7 | 6 |

## Cost by station

| Station | Calls | Input tokens | Output tokens |
| --- | --- | --- | --- |
| tests | 13 | 15,994,400 | 105,780 |
| implement | 18 | 15,414,553 | 86,860 |
| spec-revise | 18 | 13,149,011 | 88,089 |
| spec-write | 3 | 4,051,575 | 53,518 |
| feature-review | 10 | 3,177,891 | 25,395 |
| risk-review | 9 | 2,129,202 | 15,906 |
| story-write | 5 | 1,862,899 | 17,176 |
| fix | 3 | 1,836,147 | 7,528 |
| spec-cold-read | 3 | 1,461,118 | 13,765 |
| spec-verify | 3 | 1,388,495 | 12,340 |

## Why the specs were revised

| Slice | Reasons |
| --- | --- |
| require-tag-to-publish-post | review: 1, blocked: 4, thermos-fix: 4 |
| filter-blog-by-tag | review: 1, thermos-fix: 4, blocked: 3 |
| link-post-tags-to-filter | review: 1 |

## What went wrong

- **Slice 1 step 4 (repair of older e2e fixtures) cost 4 stops and several spec revisions: gate failed, thermos-fix-refused, task-failed-twice, then tests-not-red twice. Its red check failed 4 times.** Cause: Step 1 tightened the publish rule but left untagged published-post fixtures in 13 older e2e specs. They were found only when the thermos round ran the older specs. Why the repair tests were not red is not recorded. _Evidence: `docs/features/require-tag-to-publish-post/log.md events 21:20-22:43 (gate fail, stop thermos-fix-refused, task-failed-twice, tests-not-red x2, spec-revise 5-8)`, `docs/requirements/blog-tags-and-filter-thermos.md Round 1, 'Fixing round 1 also needed'`, `docs/features/require-tag-to-publish-post/log.md Step 1 deviation and Step 4 deviation ('test-data repair was already in the working tree')`, `brief: step 4 failed red checks '5 passing' x2 and 'not proven: 1' x2`_
- **The tag-required rule was rebuilt three times (Steps 1, 3 and 6), and the thermos quality review failed in all three rounds.** Cause: The spec did not fix one home for the rule. Step 1 inferred it from the error keys, Step 3 re-ran the check as a draft, and Step 6 settled on one validation pass with a typed reason. Q13 was reviewer-found and the orchestrator ruled on the shape. _Evidence: `docs/requirements/blog-tags-and-filter-thermos.md Q1, Q2, Q3, Q12, Q13`, `docs/features/require-tag-to-publish-post/log.md Step 1, Step 3 and Step 6 decisions`, `docs/requirements/blog-tags-and-filter-events.jsonl thermos-quality attempts 1-3 outcome fail`_
- **The client filter in slice 2 was built and reworked 4 times. It went from pushState click capture, to DOM node replacement, to a router-free hook, to a module-level store, to a provider. It had 2 task-failed or blocked stops and 3 thermos-fix-refused stops.** Cause: Each implementation passed the locked tests, but the reviewer rejected hand-rolled routing, DOM surgery and global state. The records do not show why the spec's first design led there, apart from the locked E2E tests expecting toHaveCount(0). _Evidence: `docs/features/filter-blog-by-tag/log.md Steps 2-6 decisions and events (gate fail x2 at step 3, stops)`, `docs/requirements/blog-tags-and-filter-thermos.md Q4, Q8, Q9, Q14, Q7`, `docs/features/filter-blog-by-tag/log.md Step 3 deviation (nodes removed from DOM to satisfy toHaveCount(0))`_
- **Step 3 of filter-blog-by-tag also made the page flaky: a post-load swap of the blog list made blog-featured-and-readable-posts E2E-15/16 flaky, and the Step 2 implementer had seen E2E-15 fail once with 'no box' and did not confirm the cause.** Cause: The Suspense fallback was replaced after load with double-rendered cards, as the thermos review found. _Evidence: `docs/features/filter-blog-by-tag/log.md Step 2 deviation (E2E-15 'no box')`, `docs/requirements/blog-tags-and-filter-thermos.md Q7`_
- **Slice 1 step 2 was blocked at the implement station and its work was discarded, then redone from scratch. Step 6 of slice 2 was blocked once.** Cause: The records give the blocked outcome and the spec revisions that followed, but not the blocking reason. _Evidence: `docs/features/require-tag-to-publish-post/log.md step 2 implement blocked, spec-revise 2`, `docs/features/filter-blog-by-tag/log.md step 6 implement blocked, stop thermos-fix-refused`_
- **E2E tests for the Publish step were written in a way that raced the kept feed after Publish, and two specs needed to be changed to poll for the feed and sitemap.** Cause: The first fetch after Publish returned the previous kept copy. The test author did not wait for renewal. _Evidence: `docs/features/filter-blog-by-tag/log.md Step 2 deviation (E2E-11 polling)`, `docs/features/link-post-tags-to-filter/log.md Step 1 deviation (E2E-08 polling)`_
- **The slice 1 spec needed 2 early spec revisions and then 7 more, and the gate and red checks failed repeatedly on step 4. The spec-verify and spec-cold-read stations both failed on the first review.** Cause: Spec findings are not itemised in the records read; only the fail outcomes appear. _Evidence: `docs/features/require-tag-to-publish-post/log.md events 19:05 spec-verify fail, 19:06 spec-cold-read fail`, `brief: spec revisions 2, reasons review, blocked:2, thermos-fix:Q1..Q3, blocked:4 x3, thermos-fix:Q13`_
- **Two known gaps remain as notes: a restore of an untagged published version answers a generic 'invalid' with no 'tag required' message, and an empty ?tag= shows 'No posts have the tag ""'.** Cause: Left as notes by the thermos review (B1, B4, Q19). _Evidence: `docs/requirements/blog-tags-and-filter-thermos.md B1, B4, Q19`_

## What went right

- The thermos review caught real defects the slice-level checks missed: the 13 older specs with untagged fixtures, a post-load list swap that made two older specs flaky, and DOM surgery and global state in the filter. _Evidence: `docs/requirements/blog-tags-and-filter-thermos.md Round 1 'Fixing round 1 also needed', Q7, Q8, Q14`_
- Stops were routed and resolved with spec revisions, and every slice finished 6/6, 6/6 and 1/1 steps committed with feature review PASS and the feature e2e specs green (12, 15, 9). _Evidence: `.run-logs/require-tag-to-publish-post/completion.md Verification`, `.run-logs/filter-blog-by-tag/completion.md Verification`, `.run-logs/link-post-tags-to-filter/completion.md Verification`_
- Slice 3 (link-post-tags-to-filter) needed no retry: no stop, no failed gate, no revision, 9 dispatches. _Evidence: `docs/features/link-post-tags-to-filter/log.md Steps table and events`, `brief: link-post-tags-to-filter 'Stops: none'`_
- Acceptance wrote 17 tests including the negative cases and found nothing open. The final rerun passed 82 of 82 and 120 of 120, with typecheck, lint:new and build passing. _Evidence: `docs/requirements/blog-tags-and-filter-acceptance.md Coverage and Open findings`, `docs/requirements/blog-tags-and-filter-thermos.md final paragraph`_
- The orchestrator's ruling on Q13 forbade inferring from error keys and so avoided repeating the round-1 shape. _Evidence: `docs/requirements/blog-tags-and-filter-thermos.md Q13`_

## What could have been done better

- When step 1 tightened the publish rule, the older specs' published fixtures should have been found and repaired in the same slice, instead of being listed as a follow-up. The follow-up said about 20 specs were not run one by one. _Evidence: `.run-logs/require-tag-to-publish-post/completion.md Follow-ups`, `docs/requirements/blog-tags-and-filter-thermos.md Round 1`_
- The spec could have named a single home for the tag rule and a single typed reason, which Q1, Q2, Q3 and Q13 later demanded. _Evidence: `docs/requirements/blog-tags-and-filter-thermos.md Q1, Q2, Q3, Q13`_
- The filter spec could have ruled out DOM surgery, a module-level store and pushState click handlers before step 2. It could also have stated how the locked toHaveCount(0) tests are to be met. _Evidence: `docs/features/filter-blog-by-tag/log.md Step 3 deviation`, `docs/requirements/blog-tags-and-filter-thermos.md Q8, Q9, Q14`_
- The e2e tests that read the feed or sitemap right after Publish should have polled from the start. _Evidence: `docs/features/filter-blog-by-tag/log.md Step 2 deviation`, `docs/features/link-post-tags-to-filter/log.md Step 1 deviation`_

## Suggested factory improvements

- **Add a conveyor check that runs when a Step changes a shared validation rule: list the e2e specs that write the affected record type and run the ones that use fixtures of that kind, or fail the slice's completion until they have been run.** (in `scripts/factory (the completion or the gate command)`). Answers: wentWrong item 1 (step 4 repair) and doBetter item 1 _Evidence: `docs/requirements/blog-tags-and-filter-thermos.md Round 1 'Fixing round 1 also needed'`, `.run-logs/require-tag-to-publish-post/completion.md Follow-ups`_
- **Run a lightweight quality review (the thermos-quality station) after each slice's last step, or on a high-tier Step, so duplicated-rule and hidden-state findings appear before later steps build on them.** (in `conveyor step or complete command, the risk-review station`). Answers: wentWrong items 2 and 3 _Evidence: `docs/requirements/blog-tags-and-filter-events.jsonl thermos-quality attempts 1-3 fail`, `docs/requirements/blog-tags-and-filter-thermos.md Q1-Q14`_
- **Add to the spec writer's instructions a line to name where a rule lives (one function, one typed result) and to name forbidden shapes for client work (module globals, DOM replacement, hand-rolled history calls) when a locked test would tempt them.** (in `.claude/agents pipeline-spec-writer instructions`). Answers: doBetter items 2 and 3; wentWrong items 2 and 3 _Evidence: `docs/requirements/blog-tags-and-filter-thermos.md Q13, Q8, Q9, Q14`_
- **Add a test-author instruction (or a lint over e2e specs) that a test fetching /rss.xml or /sitemap.xml after Publish must poll until the expected slug appears.** (in `tests-station instructions or e2e helper`). Answers: wentWrong item 6 _Evidence: `docs/features/filter-blog-by-tag/log.md Step 2 deviation`, `docs/features/link-post-tags-to-filter/log.md Step 1 deviation`_
- **Record the blocked reason and the refused-fix reason in the event detail field, so the review can say why a step was blocked or a test was not red.** (in `scripts/factory events writer (stop and dispatch events)`). Answers: wentWrong items 1 and 5 _Evidence: `docs/features/require-tag-to-publish-post/log.md (blocked and stop events carry no reason)`, `docs/features/filter-blog-by-tag/log.md step 6 blocked`_

