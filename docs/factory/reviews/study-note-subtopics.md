# After-action review: study-note-subtopics

Written by the conveyor's `review-run` stage after the run's pull request was opened, from the run's own records only. Suggestions are not made until the owner approves them, each in its own pull request.

All four slices were committed and the goal's acceptance passed with no open findings. The cost was churn: the same kind of test fault and duplicated-code finding came back again and again. Locked tests used wrong fixtures and wrong wire keys, and assistant-names-main-topic took 44 dispatches and 7 spec revisions. The thermos review also took three rounds and caught a real data-loss bug (B1) late. The change that would have helped most is a conveyor check that validates a new locked spec's fixtures and wire shapes against the Contract before the implementer starts.

## The run in numbers

| Slice | Steps committed | Dispatches | Failed red | Failed gates | Faults | Blocked | Revisions | Corrections | Stops | No trailer |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| add-note-sub-topics | 4/4 | 25 | 0 | 1 | 0 | 2 | 0 | 2 | 0 | 1 |
| move-note-sub-topics | 3/3 | 13 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 1 |
| delete-main-topic-with-sub-topics | 5/5 | 23 | 0 | 1 | 0 | 1 | 0 | 1 | 1 | 1 |
| assistant-names-main-topic | 7/7 | 44 | 3 | 3 | 0 | 2 | 1 | 1 | 0 | 1 |
| **all** | | 105 | 3 | 5 | 0 | 5 | 1 | 4 | 1 | 4 |

## Cost by station

| Station | Calls | Input tokens | Output tokens |
| --- | --- | --- | --- |
| implement | 24 | 22,358,979 | 145,079 |
| tests | 17 | 16,988,052 | 171,962 |
| spec-revise | 16 | 13,069,718 | 98,236 |
| spec-write | 4 | 8,762,094 | 95,994 |
| fix | 8 | 4,549,069 | 19,088 |
| feature-review | 12 | 4,257,014 | 54,540 |
| spec-verify | 4 | 3,190,951 | 22,326 |
| risk-review | 11 | 2,617,986 | 17,912 |
| story-write | 5 | 2,123,951 | 21,222 |
| spec-cold-read | 4 | 1,917,558 | 20,135 |

## Why the specs were revised

| Slice | Reasons |
| --- | --- |
| add-note-sub-topics | review: 1, blocked: 2 |
| move-note-sub-topics | lint: 1, review: 1 |
| delete-main-topic-with-sub-topics | review: 1, thermos-fix: 2, blocked: 1 |
| assistant-names-main-topic | review: 1, blocked: 2, thermos-fix: 4 |

## What went wrong

- **add-note-sub-topics Step 1 needed two plan corrections and several restarts, because older locked specs compared note objects exactly and failed once list items carried `parentId: null`.** Cause: The spec's Files and notes did not list the older locked specs that the new field would break. This was found only after a failed gate and blocked workers. _Evidence: `docs/features/add-note-sub-topics/log.md: gate fail 05:52:14, fix blocked 05:52:32, spec-revise 2 and 3, implement blocked 06:00:15`, `brief: add-note-sub-topics plan corrections: 2, Blocked workers: 2, Failed gates: 1 (outside-manifest(3))`_
- **Locked tests were wrong in their fixtures, and the implementer had to change them as a deviation. Examples: a UUID fixture in add-note-sub-topics E2E-08, `UNKNOWN_ID` in move-note-sub-topics E2E-08, E2E-07 and E2E-14 in assistant-names-main-topic, and E2E-17 and E2E-19 as written could not run.** Cause: Test authors wrote fixtures without checking them against `LIST_ID_PATTERN` or the UI's list and form views. The red check passed because it only proves the tests fail. _Evidence: `docs/features/add-note-sub-topics/log.md Step 1, 3 deviations`, `docs/features/move-note-sub-topics/log.md Step 1 and Step 2 deviations`, `docs/features/assistant-names-main-topic/log.md Step 1 deviations (E2E-07, E2E-14), Step 2 (E2E-26)`_
- **assistant-names-main-topic was the most expensive slice: 44 dispatches, 7 spec revisions, 3 failed red checks and 3 failed gates, about 4h33m wall time and 26.9M cache-read tokens. Step 1 was restarted three times.** Cause: The first tests read the note-edit proposal under the wrong wire key (`proposal` instead of `edit`). A failed gate came from outside-manifest(1): `noteTopics.ts` imports had to become relative for a Node-loaded test, and that file was not in the Step's Files. _Evidence: `.run-logs/assistant-names-main-topic/completion.md: wrong wire key, plan correction f6eca33`, `docs/features/assistant-names-main-topic/log.md events: red fail 08:07:57, 08:28:27, 08:41:24; gate fail 08:22:02, 08:34:00, 08:50:39; blocked 08:11:38, 08:24:56`, `brief: Blocked workers step 1 implement/fix`_
- **The delete-main-topic-with-sub-topics Step 1 gate failed because the implementer amended E2E-18 in add-note-sub-topics.spec.ts, which the Step did not name. The slice also stopped with `thermos-fix-refused` at Step 5 when a thermos fix collided with a locked test.** Cause: The spec did not name the older spec to amend (Decision D7 changed E2E-18 and E2E-19 of add-note-sub-topics). For Q4, the pre-read in `noteStore.update` was kept because locked E2E-08 of move-note-sub-topics asserts 404 first. The Step 5 stop is recorded as thermos-fix-refused, and the blocked report mentions a move-note-sub-topics spec. _Evidence: `docs/features/delete-main-topic-with-sub-topics/log.md: gate fail 07:31:02, stop thermos-fix-refused 09:37:01, spec-revise 3 and 4`, `docs/requirements/study-note-subtopics-thermos.md Q4, Q16, Q21`, `brief: delete-main-topic stops: thermos-fix-refused`_
- **The thermos review ran three rounds. It found a real bug (B1) only in round 3: opening a sub topic from an open main topic's form discarded unsaved edits without the leave guard. Rounds 1 and 2 raised duplicated logic that was blocking (Q1, Q2, Q3, Q4, Q10).** Cause: The feature reviews of the slices did not catch these. Several findings were duplicated rules or comparators, such as `findRaw` repeating `byCourseThenTitle`, which assistant-names-main-topic's own feature review had already noted as cosmetic in its follow-ups. Each fix pass then needed spec revisions. _Evidence: `docs/requirements/study-note-subtopics-thermos.md Round 1 Q1-Q4, Round 2 Q10, Round 3 B1`, `docs/requirements/study-note-subtopics-events.jsonl: thermos-quality fail attempts 1 and 2, thermos-bugs fail attempt 3`, `docs/features/assistant-names-main-topic/log.md: thermos-fix spec-revise 4-7`, `assistant-names-main-topic completion.md Follow-ups`_
- **Feature reviews failed and needed a completion fix in two slices. In add-note-sub-topics the E2E-14 guard read the stand-in file under the wrong key and so could never fail. In assistant-names-main-topic `buildReply` was about 106 lines and CLAUDE.md lacked main-topic facts.** Cause: The tests were too weak when written. In assistant-names-main-topic the standing-document step did not cover the `/api/admin/assistant/` row; the Step 3 deviation shows this, though the records do not say why. _Evidence: `docs/features/add-note-sub-topics/log.md: feature-review 1 fail, Step 4 fix a2 deviation`, `docs/features/assistant-names-main-topic/log.md: feature-review 1 fail, Step 3 deviation and fix a2`_
- **A quality issue was left in place by choice (Q11 / B2): moving a sub topic out to no main topic while typing a new course drops the course silently. Q5 shows the same mismatch on the assistant card. The behaviour was decided as D5 of move-note-sub-topics and was not changed.** Cause: The behaviour was decided as D5 of move-note-sub-topics. The slice's feature review noted it and no fix was made. _Evidence: `docs/requirements/study-note-subtopics-thermos.md Q5, Q11, B2`, `move-note-sub-topics completion.md Follow-ups`_
- **The Postgres paths were never run. The move, delete and placement SQL was checked by code reading only, and every e2e ran against the stand-in. One cross-spec flake was seen: move-note-sub-topics E2E-07 failed once in a combined run.** Cause: The e2e specs use the stand-in only, and no SIT check is part of the run. The flake cause was not confirmed. _Evidence: `add-note-sub-topics completion.md Follow-ups (third bullet)`, `delete-main-topic-with-sub-topics completion.md Follow-ups (first and fourth bullets)`, `thermos Q15 and Q20 'SIT check advised'`_

## What went right

- The gate and the escalation caught real defects before commit. It found outside-manifest edits, with a tier-high escalation in add-note-sub-topics Step 1, and the unnamed-spec amendment in delete-main-topic-with-sub-topics Step 1. The risk review of assistant-names-main-topic Step 5 failed once and the fix was reviewed again before the commit. _Evidence: `docs/features/add-note-sub-topics/log.md gate fail`, `docs/features/delete-main-topic-with-sub-topics/log.md gate fail 07:31:02 then fix a2`, `docs/features/assistant-names-main-topic/log.md risk-review fail 09:27:22, pass 09:31:27`_
- The feature review caught a test that could never fail, in add-note-sub-topics E2E-14, and a 106-line function in assistant-names-main-topic. Both were fixed in one completion fix and the second review passed. _Evidence: `docs/features/add-note-sub-topics/log.md feature-review 1 fail then 2 pass`, `docs/features/assistant-names-main-topic/log.md feature-review 1 fail then 2 pass`_
- The goal's acceptance passed on its first attempt: 14 coverage rows, covering the negative and owner-only cases, with no test fixes and no open findings. The thermos review ended with a pass. _Evidence: `docs/requirements/study-note-subtopics-acceptance.md Test fixes: None, Open findings: None`, `docs/requirements/study-note-subtopics-thermos.md Result: pass`_
- move-note-sub-topics ran cleanly: 3 steps, 13 dispatches, no failed red checks, no failed gates, no stops, and a feature review that passed first time. The thermos fix commits (Q1-Q4, Q10, B1) were each recorded with a sha and outcome. The Q4 narrowing was recorded as an orchestrator ruling. _Evidence: `docs/features/move-note-sub-topics/log.md Steps table`, `docs/requirements/study-note-subtopics-events.jsonl thermos-fix entries`, `docs/requirements/study-note-subtopics-thermos.md Q4`_

## What could have been done better

- The spec writer could have named, in each Step's Files, the older locked specs that the new field or behaviour would change (study-notes-by-course, assistant-writes-study-notes, add-note-sub-topics E2E-18 and E2E-19). That would have avoided the plan corrections and the unnamed-spec gate failure. _Evidence: `docs/features/add-note-sub-topics/log.md spec-revise 2 and 3`, `docs/features/delete-main-topic-with-sub-topics/log.md Step 1 fix a2 decision`_
- Test authors should have checked fixtures against the shared id pattern and checked that the list view and form view were not asserted in the same state. Such mistakes recurred in three slices. _Evidence: `add-note-sub-topics log Step 2 deviation (UUID)`, `move-note-sub-topics log Step 1 and Step 2 deviations`, `add-note-sub-topics log Step 3 deviations (E2E-17, E2E-19)`_
- The duplicated placement and course rules (stand-in and SQL, add and move in the editor, the comparator in `findRaw`) could have been written once in the first pass, since the shared `placementProblem` already existed. Thermos then blocked on them in rounds 1 and 2. _Evidence: `docs/requirements/study-note-subtopics-thermos.md Q1, Q2, Q10, Q15`_
- The unsaved-edit leave guard for opening a sub topic from the form was missed in the add-note-sub-topics editor work. It was found only in round 3 of thermos, as B1. _Evidence: `docs/requirements/study-note-subtopics-thermos.md B1`_

## Suggested factory improvements

- **Add a conveyor check after the tests station, before the implementer. It would take every fixture id in the new spec and check it against `LIST_ID_PATTERN`. It would also list the older locked specs that import the same stand-in or compare the same response objects, and report them. The spec's Files list must then name them.** (in `scripts/factory/ red-check or step command, with a note in docs/factory/conveyor.md`). Answers: The fixture faults, the plan corrections in add-note-sub-topics, and the unnamed-spec gate failure in delete-main-topic-with-sub-topics _Evidence: `docs/features/add-note-sub-topics/log.md Step 2 deviation and plan corrections`, `docs/features/move-note-sub-topics/log.md Step 1 deviation`, `docs/features/delete-main-topic-with-sub-topics/log.md gate fail`_
- **Give the test-author brief the exact wire shapes (the response keys) from the spec's Contract, and require a test that fails for the stated reason. The red check would record the failure message and refuse a test that fails only with a type or key error. The failing messages are already counted in the brief as `1 passing`.** (in `The test-author agent's instructions and the red command in scripts/factory/`). Answers: The wrong `proposal` key, and the three failed red checks in assistant-names-main-topic _Evidence: `assistant-names-main-topic completion.md (wrong wire key)`, `brief: Failed red checks step 1 and step 2 '1 passing'`_
- **Run the thermos duplication and leave-guard checks earlier. Have the feature-review prompt list 'logic written twice' and 'dirty form discarded without the leave guard' as blocking classes. That would catch the Q1-Q4, Q10 and B1 findings in the slice review rather than in later thermos rounds.** (in `The feature-review agent's instructions (.claude/agents/), and the thermos fix flow in docs/factory/stop-routing.md`). Answers: Thermos rounds 1 to 3 and the thermos-fix-refused stop _Evidence: `docs/requirements/study-note-subtopics-thermos.md Rounds 1-3`, `delete-main-topic-with-sub-topics log: stop thermos-fix-refused`_
- **When a thermos fix is refused because it conflicts with a locked test, route it to a spec revision that names the locked test, as was done by hand here. Add a code path for this so the stop is automatic.** (in `scripts/factory/ stop handling and docs/factory/stop-routing.md`). Answers: The thermos-fix-refused stop, which took two spec revisions to resolve _Evidence: `docs/features/delete-main-topic-with-sub-topics/log.md spec-revise 3 and 4`, `thermos Q4 narrowing ruling`_
- **Add a SIT or real-Postgres smoke step to the goal acceptance. It would run the new migration and the move, delete and placement SQL against a scratch Postgres, as the Validate job does. Alternatively it would make the open follow-up a required manual check.** (in `.github/workflows/database.yml or the agentic-accept skill`). Answers: The SQL paths that were verified only by reading code _Evidence: `add-note-sub-topics completion.md Follow-ups`, `delete-main-topic-with-sub-topics completion.md Follow-ups`, `thermos Q15, Q20`_

