# Thermos record: assistant-manages-all-subscriptions

## Round 1

- Bugs and security reviewer: PASS (.run-logs/assistant-manages-all-subscriptions/reports/thermos-bugs-goal-a1.json). It found no defect, and raised 1 note.
- Code-quality reviewer: FAIL (.run-logs/assistant-manages-all-subscriptions/reports/thermos-quality-goal-a1.json).

| ID | Class | Finding | Reason | Outcome |
| -- | ----- | ------- | ------ | ------- |
| Q1 | blocking | `typedValues` in `assistantSectionSpendingCards.ts` hand-builds the whole-word regex that `wordTyped` in `assistantMonth.ts` already provides, and `escaped()` in `assistantMonth.ts` is another escape copy | Logic duplicated across files the branch adds | fixed in a333e78 |
| Q2 | blocking | `assistantMoneyApprove.ts` repeats the gone-record try/catch (`orGone`, `cardOrGone`, `offsetOrGone` and one inline); its header no longer matches what it holds | Logic duplicated; the module has taken on several jobs | fixed in 5caa924 |
| Q3 | blocking | `assistantSectionSpendingOffsets.ts` has a second number-token extractor with different rules from `numberTokens` in `assistantMoney.ts` | Logic duplicated across files the branch adds; the two disagree on "-5" and "1,2" | fixed in 2597ba2 |
| N1 | note | A model reply of tag "none" with no denial word becomes a marked, unapprovable problem (bugs reviewer) | Fails safe | note |
| N2 | note | `monthWordTyped` is a pass-through wrapper | Tidiness | note |
| N3 | note | `spendSetSpec` reuses `MESSAGES.incomeRejected` | Tidiness | note |
| N4 | note | Section-specific switches in the shared `buildReply`/`buildEdit` flow; `blankTargetFindsNothing` duplicates `findOptions.blankFindsNothing` | Tidiness | note |
| N5 | note | `tagTyped` mutates the reply's `values.tag` in place | Tidiness | note |
| N6 | note | Casts and a nested ternary in `assistantAnswers.ts`; a deleted card labelled "Cash" in the repayments line | Tidiness | note |
| N7 | note | `readMoneyData` reads six tables for every consumer | Tidiness | note |
| N8 | note | The assistant system prompt is one string literal of about 20k characters | Tidiness | note |

Round 1 result: 3 blocking findings fixed; review again.

## Round 2

- Bugs and security reviewer: PASS (.run-logs/assistant-manages-all-subscriptions/reports/thermos-bugs-goal-a2.json), with 2 notes. The shared `numberTokens` reads "100-200" as a negative token and fails safe. `goneOn` now gives one generic gone message.
- Code-quality reviewer: FAIL (.run-logs/assistant-manages-all-subscriptions/reports/thermos-quality-goal-a2.json).

| ID | Class | Finding | Reason | Outcome |
| -- | ----- | ------- | ------ | ------- |
| Q4 | blocking | The kit flag `blankTargetFindsNothing` repeats `findOptions().blankFindsNothing`, and `uniqueName` is a second path for duplicates | State duplicated in the shared kit | fixed in ede01af |
| Q5 | blocking | The tag resolver in `assistantSubscriptionTag.ts` is a near-copy of the payment resolver in `assistantSubscriptionPayment.ts` | Logic duplicated across files | fixed in 1020577 (after plan correction 56cc002: the Step named its caller file by description) |
| Q6 | blocking | `assistantMoneyApprove.ts` mixes the approves of five stores, and the subscription store depends on it | A module with several jobs | fixed in a3474b4 (after the design amendment 7f1a8ff: structure-only checks of this goal and four older designs named the one file; no behaviour assertion changed) |
| Q7 | blocking | `monthWordTyped` is an alias of `wordTyped`; `numberTokens` and `wordTyped` are general text helpers kept in a file named for months | Module boundary | fixed in 9abd312: the text helpers moved to assistantText.ts. The one-line alias `monthWordTyped` stays, because the locked behaviour test E2E-01 of assistant-records-income-and-spending calls it. A pass-through alias is not an always-blocking defect, so it is recorded as note N13 |
| N9 | note | Casts and a nested ternary in `assistantAnswers.ts` | Tidiness | note |
| N10 | note | `spendSetSpec` reuses `incomeRejected`; the amount rendering is repeated | Tidiness | note |
| N11 | note | A failed tag-link or payer read quietly skips the stale-check | Tidiness | note |
| N12 | note | The system prompt is one long literal | Tidiness | note |
| N13 | note | `monthWordTyped` stays as a one-line alias of `wordTyped`, because a locked behaviour test pins it | Tidiness | note |

Round 2 result: 4 blocking findings fixed. The specs of every touched slice, plus acceptance and design, pass 186/186 (.run-logs/assistant-manages-all-subscriptions/post-r2.log). Review again.

## Round 3

- Bugs and security reviewer: PASS (.run-logs/assistant-manages-all-subscriptions/reports/thermos-bugs-goal-a3.json), with 1 note: in `storedTags` of `assistantSubscriptionStore.ts`, a failed tags-client load throws, which leaves the approve unsaved rather than saving a wrong value.
- Code-quality reviewer: FAIL (.run-logs/assistant-manages-all-subscriptions/reports/thermos-quality-goal-a3.json).

| ID | Class | Finding | Reason | Outcome |
| -- | ----- | ------- | ------ | ------- |
| Q8 | blocking | The same lazy `spendingClient` loader and the same store wrapper are copied into the money, card and offset approve files | Logic duplicated across files the branch adds | fixed in 4f08feb (after plan correction c56f8e5: the loader is `loadSpendingClient`, since DESIGN-B8 of subscription-paid-by-card bans `spendingStore` in assistant files) |
| Q9 | blocking | `monthWordTyped` is a pass-through wrapper of `wordTyped` (raised again; the reviewer marks it blocking) | Blocking because a reviewer marks it so. It was pinned only by E2E-01 of assistant-records-income-and-spending; the orchestrator pointed those three assertions at `wordTyped` in `assistantText.ts`, with identical inputs and expected values, so no assertion is loosened | fixed in cec3deb |
| Q10 | blocking | `assistantAnswers.ts` hides its rules behind the casts `args.source as Source` and `parsed.question as QuestionKind`, and sorts renewals with a nested ternary | Blocking because a reviewer marks it so | fixed in 1c36ac7 |
| N14 | note | `answer()` handles its special cases with repeated question checks | Tidiness | note |
| N15 | note | `readMoneyData` reads every money table for a single income read | Tidiness | note |
| N16 | note | `spendSetSpec` reuses `incomeRejected` | Tidiness | note |
| N17 | note | The payment resolver imports the denial constants from the tag module | Tidiness | note |
| N18 | note | A draft tag uses a sentinel value and `WeakMap` read marks | Tidiness | note |
| N19 | note | The shared builder has gained hooks that each serve one section | Tidiness | note |
| N20 | note | The system prompt is one long literal | Tidiness | note |

Round 3 result: 3 blocking findings fixed. Typecheck, lint:new and the build pass. 286/286 tests pass across every slice's spec, the goal's acceptance and design specs, the older spending and subscription design specs and repo-policy (.run-logs/assistant-manages-all-subscriptions/post-r3.log). No blocking finding is open; the notes are recorded and not fixed unasked.

Result: pass
