# Factory log: move-note-sub-topics

Rendered by `npm run factory -- close` (or `log`) from events.jsonl, the DONE worker reports and completion.md. Do not edit.

## Events

| Time | Type | Step | Station | Attempt | Outcome | Model | Tokens in/out/cache read/cache write | Duration |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2026-12-20T05:26:46.802Z | dispatch | - | story-write | 1 | done | claude-sonnet-5-5 | 12/4293/298220/63578 | 28.4s |
| 2026-12-20T06:45:08.306Z | dispatch | - | spec-write | 1 | done | claude-sonnet-5-5 | 42/23983/2862999/166258 | 176.1s |
| 2026-12-20T06:45:41.344Z | dispatch | - | spec-revise | 1 | done | claude-sonnet-5-5 | 14/1620/498847/66290 | 16.0s |
| 2026-12-20T06:46:23.325Z | dispatch | - | spec-verify | 1 | pass | claude-sonnet-5-5 | 14/3179/419341/87918 | 23.6s |
| 2026-12-20T06:47:07.459Z | dispatch | - | spec-cold-read | 1 | pass | claude-sonnet-5-5 | 16/5736/442113/75160 | 43.1s |
| 2026-12-20T06:47:49.861Z | dispatch | - | spec-revise | 2 | done | claude-sonnet-5-5 | 14/5110/536549/80306 | 31.3s |
| 2026-12-20T06:49:44.566Z | dispatch | 1 | tests | 1 | done | claude-sonnet-5-5 | 40/14513/1690748/91841 | 91.0s |
| 2026-12-20T06:51:04.758Z | red | 1 | - | - | pass | - | - | - |
| 2026-12-20T06:54:52.073Z | dispatch | 1 | implement | 1 | done | claude-sonnet-5-5 | 28/9158/1360813/98425 | 226.4s |
| 2026-12-20T06:57:36.014Z | gate | 1 | - | - | pass | - | - | - |
| 2026-12-20T06:57:56.304Z | dispatch | 1 | risk-review | 1 | pass | claude-sonnet-5-5 | 8/2550/188335/67266 | 19.6s |
| 2026-12-20T06:57:56.495Z | commit | 1 | - | 1 | committed | - | - | - |
| 2026-12-20T07:01:19.593Z | dispatch | 2 | tests | 1 | done | claude-sonnet-5-5 | 32/14545/1441288/101665 | 199.4s |
| 2026-12-20T07:06:51.203Z | red | 2 | - | - | pass | - | - | - |
| 2026-12-20T07:10:23.055Z | dispatch | 2 | implement | 1 | done | claude-sonnet-5-5 | 24/6206/1052248/85088 | 211.0s |
| 2026-12-20T07:13:20.496Z | gate | 2 | - | - | pass | - | - | - |
| 2026-12-20T07:13:20.659Z | commit | 2 | - | 1 | committed | - | - | - |
| 2026-12-20T07:13:40.148Z | dispatch | 3 | implement | 1 | done | claude-sonnet-5-5 | 10/999/335675/64182 | 11.3s |
| 2026-12-20T07:15:01.837Z | gate | 3 | - | - | pass | - | - | - |
| 2026-12-20T07:15:01.993Z | commit | 3 | - | 1 | committed | - | - | - |
| 2026-12-20T07:15:59.883Z | completion | 3 | - | - | e2e-pass | - | - | - |
| 2026-12-20T07:16:21.512Z | dispatch | - | feature-review | 1 | pass | claude-sonnet-5-5 | 6/2578/121973/91040 | 20.9s |
| 2026-12-20T07:16:21.516Z | completion | 3 | - | - | review-pass | - | - | - |

## Steps

| Step | Attempts | Outcome |
| --- | --- | --- |
| 1 | 1 | committed |
| 2 | 1 | committed |
| 3 | 1 | committed |

## Decisions and deviations

### Step 1

- Decision (implement a1): [auto] `updateNoteRecord` has two overloads. With no placement it keeps the link and returns a boolean, so `historyStore.ts` compiles unchanged. With a placement it returns `boolean | TopicProblem`.
- Decision (implement a1): [auto] With a placement, the Postgres path runs the placement check and the versioned update in one `begin` transaction under the existing table lock. The stand-in path does the same inside `serialiseNoteWrite`.
- Decision (implement a1): [auto] `NOTE_UPDATE_VERSIONED_SQL` takes `$5` (a move flag) and `$6` (the target). A data-modifying CTE copies the course to the sub topics without touching `saved_at` or adding a version. The SQL and the stand-in skip the version insert when a move leaves title and text as stored (D4).
- Decision (implement a1): [auto] `NoteService.update` follows D8: id pattern, then note shape, then note lookup (404), then the `parentId` type and pattern (400), then placement (409).
- Deviation (implement a1): In `e2e/move-note-sub-topics.spec.ts` I changed only the fixture constant `UNKNOWN_ID`, from "0123456789abcdef0123456789abcdef" to "01234567-89ab-4cde-8f01-23456789abcd". The old value does not match `LIST_ID_PATTERN` (no dashes), so E2E-08 got 400 where its rows expect 409 `parent-not-found` and 404 `not-found` for a well-formed unknown id. No title or assertion changed.

### Step 2

- Decision (implement a1): [auto] NoteTopicChoice takes an optional reason prop, rendered as a p with role=note and class `reason`, which wraps with overflow-wrap anywhere and uses var(--foreground-soft).
- Decision (implement a1): [auto] NoteForm computes holdsSubTopics from subTopicsOf(notes, id) and disables the select when busy or when the note holds sub topics.
- Decision (implement a1): [auto] typedCourseRef is set to the course shown when a note is opened or restored, and cleared to empty on Add. changeParent still captures the typed course when leaving None.
- Decision (implement a1): [auto] The saved list row uses the selected parentId and takes the new main topic's course when one is chosen.
- Decision (implement a1): [auto] A restore calls reload() only when the restored note is a main topic (no parent) and its course differs from the one the form was opened with.
- Deviation (implement a1): e2e/move-note-sub-topics.spec.ts, E2E-10: the last assertion expects the list 'Sub topics of Databases' to hold Index while the form is still open, but the form view replaces the list, so it could not pass as written. I added Cancel and the leave-confirm step (the same as E2E-11) before that assertion. No title, assertion or expected value changed; only when the assertion runs.
- Deviation (implement a1): The edits to e2e/add-note-sub-topics.spec.ts that the step's Notes describe (E2E-06 and E2E-19) were already in the working tree from the test author, so I made no change there.

### Step 3

- Decision (implement a1): [auto] The row now reads: parentId on POST places a new note, and on PUT moves it (absent keeps the link, null makes a main topic, an id puts it under that main topic and the note takes its course); a main topic's course change is set on its sub topics in the same write, without a saved version.

## Totals

- Events: 23
- Wall time: 1h 49m 35s (first to last event)

| Model | In | Out | Cache read | Cache write |
| --- | --- | --- | --- | --- |
| claude-sonnet-5-5 | 260 | 94470 | 11249149 | 1139017 |

## Completion

### Summary

move-note-sub-topics (slice 2 of 4 of the study-note-subtopics goal) lets the owner move a study note under a main topic, from one main topic to another, or back to no main topic, from the note form in the Knowledge base. The notes route's PUT now accepts a top-level `parentId` (absent keeps the link, null makes a main topic, an id moves the note), with the placement rules checked on the server and refusals shown in the form. A main topic's course change is now carried down to its sub topics in the same statement, which settles the follow-up recorded by slice 1's feature review. A move that leaves title and text as stored adds no saved version. The Main topic choice is shown on every edit form and is disabled, with its reason, only for a main topic that holds sub topics; two assertions of `e2e/add-note-sub-topics.spec.ts` (E2E-06, E2E-19) were amended to match.

Steps: 3 of 3, each committed on its first attempt.
- 3ecbc09 step 1: the server moves a note and carries a main topic's course to its sub topics (risk high, risk review passed)
- 434cb52 step 2: pick a place, move and refuse in the note form
- bb309c3 step 3: standing document (CLAUDE.md)
- 91ced80 the spec and impact analysis

Auto-revisions: 0. The spec had one lint revision and one review revision before it was committed; both reviewers passed it.

### Verification

- Build: ok.
- The feature's own e2e spec: 18 passed, 0 failed, 0 flaky, 0 skipped (of 18).
- Feature review: PASS, no blocking finding.
- No completion fix was needed.

### Manual checks pending

None.

### Follow-ups

- When a sub topic is moved to no main topic and the owner types a new course in the same save, the server keeps the course the note had (Decision D5), so the typed course is dropped without a message. Consider making the Course field read-only until the move is saved, or saving the course separately (feature review note, NotesEditor.tsx).
