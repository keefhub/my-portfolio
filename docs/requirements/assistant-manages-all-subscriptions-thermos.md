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
