# Thermos review: study-note-subtopics

## Round 1

Reports: `.run-logs/study-note-subtopics/reports/thermos-bugs-goal-a1.json` (PASS), `.run-logs/study-note-subtopics/reports/thermos-quality-goal-a1.json` (FAIL).

| Id | File | Class | Finding | Reason | Outcome |
| --- | --- | --- | --- | --- | --- |
| R1-1 | src/lib/server/noteDatabase.ts | blocking | Stand-in `deleteNoteRecord` writes per id in a loop, not atomically; duplicates the SQL's course/parent derivation | Reviewer marked blocking | open |
| R1-2 | src/app/components/admin/NotesEditor.tsx | blocking | Placement check and notice duplicated for add and move; parent/course coupling as ad-hoc editor state | Duplicated logic; reviewer marked blocking | open |
| R1-3 | src/lib/admin/assistantNoteApprove.ts | blocking | Failure codes recovered through a mutable `seen` side-channel and an `as` cast instead of `NoteTopicError`; literal problem strings; `undefined` positional store | Reviewer marked blocking | open |
| R1-4 | src/lib/server/noteStore.ts | blocking | Extra read before update (check-then-act); mixed result shapes across database, service and route | Reviewer marked blocking | open |
| R1-5 | src/lib/admin/assistantNotes.ts | note | A note edit typing a course on a sub topic shows that course on the card, but the server saves the main topic's | Bounded, data stays consistent | note |
| R1-6 | src/lib/admin/assistantNoteApprove.ts | note | `sameNote` freshness check ignores the main topic | Server re-checks placement | note |
| R1-7 | src/lib/server/historySql.ts | note | `NOTE_UPDATE_VERSIONED_SQL` is one long statement with mode flags | Readability | note |
| R1-8 | src/lib/admin/assistantNotes.ts | note | Comparator duplicated in `findRaw`; needless row copy; dummy-argument message reuse | Readability | note |
| R1-9 | src/lib/admin/noteTopics.ts | note | `compareText` and comparators repeat; inline button style copy | Readability | note |
