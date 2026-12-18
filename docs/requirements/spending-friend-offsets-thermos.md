# Thermos review: spending-friend-offsets

## Round 1

Reports: `.run-logs/spending-friend-offsets/reports/thermos-bugs-goal-a1.json` (PASS, no findings), `.run-logs/spending-friend-offsets/reports/thermos-quality-goal-a1.json` (FAIL).

| Id | Class | Finding | Reason | Outcome |
| --- | --- | --- | --- | --- |
| T1 | blocking | `useSpending.ts`: the offsets board (load, attempt, settle, retry) is a field-for-field copy of the cards board; `retryOffsets` also bumps the cards board | Logic duplicated within the branch's added code (always blocking) | open |
| T2 | blocking | `useSpending.ts`: `offsetWrite(failure, source, run)` shadows the store `source` and repeats the Rejected/Gone-to-outcome mapping of the card and amount writes | Reviewer marked blocking; duplicated logic | open |
| T3 | blocking | `spendingStore.ts`: changing an offset pre-reads the whole offsets list to test existence, which the update already answers as not-found | Reviewer marked blocking; a full read on every edit duplicating a check | open |
| T4 | note | `spendingFigures.ts`: paired optional `payments`/`paymentsFailed` and `offsets`/`offsetsFailed` inputs could be one reductions shape | Design suggestion | note |
| T5 | note | `spendingOffsets.ts`: the note check borrows `checkTagName` from task tags and remaps its problems with a nested ternary | Coupling suggestion | note |
| T6 | note | `spendingStore.ts`: `offsetBody` re-tests keys after `hasOnlyKeys`; two shapes of the same offset | Tidiness suggestion | note |
| T7 | note | `SpendingOffsets.tsx`: 311 lines; add form and row could be subcomponents | Size suggestion | note |
