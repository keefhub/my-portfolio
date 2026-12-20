# Thermos review: study-note-subtopics

## Round 1

Reports: `.run-logs/study-note-subtopics/reports/thermos-bugs-goal-a1.json` (PASS), `.run-logs/study-note-subtopics/reports/thermos-quality-goal-a1.json` (FAIL).

| Id | File | Class | Finding | Reason | Outcome |
| --- | --- | --- | --- | --- | --- |
| Q1 | src/lib/server/noteDatabase.ts | blocking | Stand-in `deleteNoteRecord` writes per id in a loop, not atomically; duplicates the SQL's course/parent derivation | Reviewer marked blocking | fixed in 6beb3c3 |
| Q2 | src/app/components/admin/NotesEditor.tsx | blocking | Placement check and notice duplicated for add and move; parent/course coupling as ad-hoc editor state | Duplicated logic; reviewer marked blocking | fixed in 43be7c9 |
| Q3 | src/lib/admin/assistantNoteApprove.ts | blocking | Failure codes recovered through a mutable `seen` side-channel and an `as` cast instead of `NoteTopicError`; literal problem strings; `undefined` positional store | Reviewer marked blocking | fixed in 5537eb1 |
| Q4 | src/lib/server/noteStore.ts | blocking | Extra read before update (check-then-act); mixed result shapes across database, service and route | Reviewer marked blocking | fixed in a0322b0 (narrowed: the existence check stays before the parentId check, because locked test E2E-08 of move-note-sub-topics asserts 404; orchestrator ruling in plan correction 6b7bfd4) |
| Q5 | src/lib/admin/assistantNotes.ts | note | A note edit typing a course on a sub topic shows that course on the card, but the server saves the main topic's | Bounded, data stays consistent | note |
| Q6 | src/lib/admin/assistantNoteApprove.ts | note | `sameNote` freshness check ignores the main topic | Server re-checks placement | note |
| Q7 | src/lib/server/historySql.ts | note | `NOTE_UPDATE_VERSIONED_SQL` is one long statement with mode flags | Readability | note |
| Q8 | src/lib/admin/assistantNotes.ts | note | Comparator duplicated in `findRaw`; needless row copy; dummy-argument message reuse | Readability | note |
| Q9 | src/lib/admin/noteTopics.ts | note | `compareText` and comparators repeat; inline button style copy | Readability | note |

## Round 2

Reports: `.run-logs/study-note-subtopics/reports/thermos-bugs-goal-a2.json` (PASS), `.run-logs/study-note-subtopics/reports/thermos-quality-goal-a2.json` (FAIL).

| Id | File | Class | Finding | Reason | Outcome |
| --- | --- | --- | --- | --- | --- |
| Q10 | src/lib/admin/assistantNotes.ts | blocking | `findRaw` keeps an inline course-then-title comparator identical to the added `byCourseThenTitle` | Duplicated logic | fixed in ac5fcd4 |
| Q11 | src/lib/server/noteDatabase.ts | note | Moving a sub topic out to no main topic and typing a new course in the same save keeps the stored course without a message | Behaviour decided as D5 of move-note-sub-topics; listed as a follow-up | note |
| Q12 | src/app/components/admin/useNotesList.ts | note | A reload in flight can briefly bring back a row deleted meanwhile, until the next load | Narrow window, self-clearing | note |
| Q13 | src/lib/admin/assistantNoteApprove.ts | note | Three try/catch wrappers set a `refusal` variable and import `notesClient` dynamically | Readability | note |
| Q14 | src/lib/server/noteDatabase.ts | note | `{ kind: "refused", problem } as NoteWriteResult` cast three times | Readability | note |
| Q15 | src/lib/server/noteDatabase.ts | note | Course-follows-main rule written twice (stand-in and SQL); SQL update branches on flags | Readability; SIT check advised | note |
| Q16 | src/lib/server/noteStore.ts | note | Pre-read in `update` kept | Kept on purpose: locked E2E-08 asserts 404 first (round 1, Q4) | note |
| Q17 | src/app/components/admin/NoteForm.tsx | note | `isSubTopic` prop derivable from `parentId` | Readability | note |
| Q18 | src/app/components/admin/NotesEditor.tsx | note | Save handler and topic state still grow the editor | Readability | note |

## Round 3

Reports: `.run-logs/study-note-subtopics/reports/thermos-bugs-goal-a3.json` (FAIL), `.run-logs/study-note-subtopics/reports/thermos-quality-goal-a3.json` (PASS).

| Id | File | Class | Finding | Reason | Outcome |
| --- | --- | --- | --- | --- | --- |
| B1 | src/app/components/admin/NotesEditor.tsx | blocking | Opening a sub topic from an open main topic's form discards unsaved edits without the leave guard (`confirmLeave`) | Bug: loses the owner's typed work | fixed in 1e739d4 |
| B2 | src/lib/server/historySql.ts | note | Same as Q11: a course typed while moving a sub topic out is not applied (also on the assistant card) | Decided as D5 of move-note-sub-topics; follow-up | note |
| Q19 | src/lib/server/noteDatabase.ts | note | `refused` cast three times; insert returns a third result shape | Readability | note |
| Q20 | src/lib/server/historySql.ts | note | Long flagged update statement; course rule written twice | Readability; SIT check advised | note |
| Q21 | src/lib/server/noteStore.ts | note | Pre-read in `update` kept for locked E2E-08 | Kept on purpose | note |
| Q22 | src/app/components/admin/NotesEditor.tsx | note | Save handler orchestration grows the editor | Readability | note |

Result: pass
