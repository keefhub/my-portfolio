# Factory log: add-note-sub-topics

Rendered by `npm run factory -- close` (or `log`) from events.jsonl, the DONE worker reports and completion.md. Do not edit.

## Events

| Time | Type | Step | Station | Attempt | Outcome | Model | Tokens in/out/cache read/cache write | Duration |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2026-12-20T05:26:17.302Z | dispatch | - | story-write | 1 | done | claude-sonnet-5-5 | 14/5423/375613/67133 | 35.7s |
| 2026-12-20T05:28:37.847Z | dispatch | - | story-write | 2 | done | claude-sonnet-5-5 | 12/1609/296568/58567 | 11.2s |
| 2026-12-20T05:38:46.526Z | dispatch | - | spec-write | 1 | done | claude-sonnet-5-5 | 30/16443/1657839/147386 | 116.0s |
| 2026-12-20T05:39:49.983Z | dispatch | - | spec-verify | 1 | pass | claude-sonnet-5-5 | 18/6408/645132/102325 | 46.8s |
| 2026-12-20T05:40:29.396Z | dispatch | - | spec-cold-read | 1 | fail | claude-sonnet-5-5 | 12/5371/295620/73647 | 38.5s |
| 2026-12-20T05:42:50.438Z | dispatch | - | spec-revise | 1 | done | claude-sonnet-5-5 | 36/24399/1797136/104919 | 133.5s |
| 2026-12-20T05:44:32.713Z | dispatch | 1 | tests | 1 | done | claude-sonnet-5-5 | 16/6611/633148/80575 | 39.9s |
| 2026-12-20T05:45:54.072Z | red | 1 | - | - | pass | - | - | - |
| 2026-12-20T05:49:41.817Z | dispatch | 1 | implement | 1 | done | claude-sonnet-5-5 | 34/9479/1542417/108732 | 227.1s |
| 2026-12-20T05:52:14.773Z | gate | 1 | - | - | fail | - | - | - |
| 2026-12-20T05:52:32.821Z | dispatch | 1 | fix | 2 | blocked | claude-sonnet-5-5 | 12/2235/354925/73096 | 17.3s |
| 2026-12-20T05:53:58.857Z | dispatch | - | spec-revise | 2 | done | claude-sonnet-5-5 | 20/5671/821579/89248 | 37.5s |
| 2026-12-20T05:56:00.883Z | dispatch | 1 | tests | 1 | done | claude-sonnet-5-5 | 24/8817/1129032/32055 | 54.0s |
| 2026-12-20T05:57:08.990Z | red | 1 | - | - | pass | - | - | - |
| 2026-12-20T06:00:15.793Z | dispatch | 1 | implement | 1 | blocked | claude-sonnet-5-5 | 22/7446/1057868/31468 | 185.9s |
| 2026-12-20T06:01:00.149Z | dispatch | - | spec-revise | 3 | done | claude-sonnet-5-5 | 18/2903/690564/74263 | 24.7s |
| 2026-12-20T06:02:26.614Z | dispatch | 1 | tests | 1 | done | claude-sonnet-5-5 | 20/6242/787102/22340 | 39.8s |
| 2026-12-20T06:03:36.186Z | red | 1 | - | - | pass | - | - | - |
| 2026-12-20T06:06:36.141Z | dispatch | 1 | implement | 1 | done | claude-sonnet-5-5 | 16/6910/746580/31331 | 179.1s |
| 2026-12-20T06:08:43.917Z | gate | 1 | - | - | pass | - | - | - |
| 2026-12-20T06:08:59.457Z | dispatch | 1 | risk-review | 1 | pass | claude-sonnet-5-5 | 8/1932/188129/70300 | 14.6s |
| 2026-12-20T06:08:59.737Z | commit | 1 | - | 1 | committed | - | - | - |
| 2026-12-20T06:10:13.521Z | dispatch | 2 | tests | 1 | done | claude-sonnet-5-5 | 24/8523/931858/85927 | 50.9s |
| 2026-12-20T06:11:13.470Z | red | 2 | - | - | pass | - | - | - |
| 2026-12-20T06:14:06.630Z | dispatch | 2 | implement | 1 | done | claude-sonnet-5-5 | 24/7221/1085958/88436 | 172.4s |
| 2026-12-20T06:16:16.646Z | gate | 2 | - | - | pass | - | - | - |
| 2026-12-20T06:16:32.004Z | dispatch | 2 | risk-review | 1 | pass | claude-sonnet-5-5 | 6/1876/117560/62194 | 14.5s |
| 2026-12-20T06:16:32.173Z | commit | 2 | - | 1 | committed | - | - | - |
| 2026-12-20T06:21:30.648Z | dispatch | 3 | tests | 1 | done | claude-sonnet-5-5 | 28/24142/1214990/106783 | 239.8s |
| 2026-12-20T06:26:30.823Z | red | 3 | - | - | pass | - | - | - |
| 2026-12-20T06:31:22.057Z | dispatch | 3 | implement | 1 | done | claude-sonnet-5-5 | 30/13269/1523387/107661 | 290.3s |
| 2026-12-20T06:34:03.901Z | gate | 3 | - | - | pass | - | - | - |
| 2026-12-20T06:34:04.061Z | commit | 3 | - | 1 | committed | - | - | - |
| 2026-12-20T06:34:50.690Z | dispatch | 4 | implement | 1 | done | claude-sonnet-5-5 | 10/1416/344581/68619 | 13.8s |
| 2026-12-20T06:36:07.690Z | gate | 4 | - | - | pass | - | - | - |
| 2026-12-20T06:36:07.873Z | commit | 4 | - | 1 | committed | - | - | - |
| 2026-12-20T06:37:00.705Z | completion | 4 | - | - | e2e-pass | - | - | - |
| 2026-12-20T06:37:42.758Z | dispatch | - | feature-review | 1 | fail | claude-sonnet-5-5 | 10/5292/410839/142702 | 41.0s |
| 2026-12-20T06:37:42.759Z | completion | 4 | - | - | review-fix | - | - | - |
| 2026-12-20T06:38:05.789Z | dispatch | 4 | fix | 2 | done | claude-sonnet-5-5 | 14/1914/524665/71203 | 22.4s |
| 2026-12-20T06:39:24.680Z | gate | 4 | - | - | pass | - | - | - |
| 2026-12-20T06:39:24.842Z | commit | 4 | - | 2 | committed | - | - | - |
| 2026-12-20T06:40:53.414Z | dispatch | - | feature-review | 2 | pass | claude-sonnet-5-5 | 6/4517/124066/136406 | 36.0s |
| 2026-12-20T06:40:53.420Z | completion | 4 | - | - | review-pass | - | - | - |

## Steps

| Step | Attempts | Outcome |
| --- | --- | --- |
| 1 | 2 | committed |
| 2 | 1 | committed |
| 3 | 1 | committed |
| 4 | 2 | committed |

## Decisions and deviations

### Step 1

- Decision (implement a1): [auto] The sub topic's course comes from its main topic inside the versioned insert and update SQL, as a `coalesce` subselect. The stand-in does the same inside `serialiseNoteWrite`. Because the versioned SQL records the stored course, a saved version holds the main topic's course and never the link.
- Decision (implement a1): [auto] `readNoteRecord` returns a new `StoredNoteRead` type (the stored note plus `parentId`), so `StoredNote` stays unchanged for write paths and for the search and assistant callers.
- Decision (implement a1): [auto] `insertNoteRecord(record, parentId = null)` takes the link as an optional second argument. The route does not route `route.ts` itself: `noteStore.add` reads the top-level `parentId` from the body, and a value that is not null and not a well-formed id is refused as `invalid` (400).
- Decision (implement a1): [auto] A `PUT` body with a `parentId` key is refused as `invalid` in `noteStore.update` (D5). `noteStore.get` also answers `parentId`.
- Decision (implement a1): [auto] `NotesEditor.tsx` got only the type fixes. A saved note keeps the `parentId` already in its list row, and a restore uses the reloaded note's `parentId`.
- Deviation (implement a1): `src/app/api/admin/study-notes/route.ts` is listed in the Step's Files but is unchanged. It already passes the whole body to the service, so the `parentId` handling sits in `noteStore.ts`.
- Deviation (implement a1): The placement rules (409 problems, the sub-topic limit and the `has-sub-topics` delete refusal) are not in this step; they belong to Step 2. A `POST` with a well-formed but unknown `parentId` is therefore not yet answered 409 `parent-not-found`: the database run fails the foreign key and the route answers 503, and the stand-in stores the note as given. This step's three target rows do not cover that case.

### Step 2

- Decision (implement a1): [auto] On Postgres, insert and delete first run `lock table study_notes in share row exclusive mode`, then read `id` and `parent_id`, then run `placementProblem` in the same transaction. This stops two concurrent writes from both passing the 50-sub-topic limit.
- Decision (implement a1): [auto] `deleteNoteRecord` returns `boolean | TopicProblem` and `insertNoteRecord` returns `TopicProblem | null`. The store maps a problem to the 409 `{ error: <code> }` reply.
- Decision (implement a1): [auto] `topicTree` draws a note whose main topic is not in the list as a main topic, and `mainTopicsOf` is generic over any row with a `parentId`.
- Decision (implement a1): [auto] A `parentId` of null or absent is a main topic, and `POST` rejects a `parentId` that is neither a string matching `LIST_ID_PATTERN` nor null (D7).
- Deviation (implement a1): In locked test E2E-08 (e2e/add-note-sub-topics.spec.ts) I changed the 'well-formed unknown id' fixture from 'a1b2c3d4e5f6' to the UUID 'a1b2c3d4-e5f6-4a1b-8c3d-4e5f6a1b2c3d'. `LIST_ID_PATTERN` only accepts UUIDs, so the original value was malformed and correctly answered 400 under D7, while the test expects 409 `parent-not-found`. No title or assertion was changed.

### Step 3

- Decision (implement a1): [auto] NoteTopicError is built with the existing store-error name ListConflictError, so storeErrors.ts, which is outside this Step's Files, stays untouched.
- Decision (implement a1): [auto] The client send() maps any 409 whose body carries a topic problem code to NoteTopicError, so both add and delete can raise it.
- Decision (implement a1): [auto] The browser runs placementProblem on the loaded list before an add and shows TOPIC_MESSAGES[problem] with no request. A 409 from the server maps to the same text.
- Decision (implement a1): [auto] The POST route answers only the id, so after an add the editor patches the list with the chosen main topic's course taken from the loaded list. It does not re-read the note.
- Decision (implement a1): [auto] The course typed before choosing a main topic is kept in a ref and put back when None is chosen again (D2).
- Decision (implement a1): [auto] The Main topic select shows on the add form and on a sub topic's edit form, where it is disabled. It is absent on a main topic's edit form (D1).
- Decision (implement a1): [auto] The sub-topics area shows on an opened main topic only, with 'No sub topics yet' when it has none.
- Decision (implement a1): [auto] A failed list read keeps the failed phase until a read succeeds, so Try again stays visible while a retry is in flight. The sequence guard makes the newest started read win.
- Decision (implement a1): [auto] NoteRow is a local component in NoteList.tsx that draws main and sub rows, and a main row nests its sub rows in a ul labelled 'Sub topics of <title>'.
- Deviation (implement a1): E2E-17 could not run as written: the list is replaced by the form on Add note, so the nested list no longer exists when the test measures it. I moved the nested-list width check for both themes to before the Add note click. The page-width check and the select bounding-box check are unchanged and still run per theme after Add note. This changes how the test runs, not what it asserts.
- Deviation (implement a1): E2E-19 could not run as written: it clicks the Add note button while the sub topic's edit form is open, and that button exists only in the list view. I added one Cancel click on the open form before it, which is not dirty, so no leave prompt appears. No assertion changed.

### Step 4

- Decision (implement a1): [auto] In CLAUDE.md I changed the `/api/admin/study-notes/` row to add `parentId` to the list answer. I also added the POST-only `parentId` rule and the 409 answers. In Content storage I added the `parent_id` link, the 50 sub topic limit, the course inheritance and the migration name.
- Decision (implement a1): [auto] In Reference.md I changed the study notes route paragraph to carry the same facts. I also named `src/lib/admin/noteTopics.ts` as the place for the rules.
- Decision (fix a2): Kept the existing history-list assertion that the JSON lacks 'parent', and added the stand-in file check next to it.
- Deviation (fix a2): The review finding was in a locked test, so this edit changes an assertion (the version-data check) in `e2e/add-note-sub-topics.spec.ts`. The test's title is unchanged. I made the change because the review found the old check could never fail.

## Totals

- Events: 44
- Wall time: 1h 14m 36s (first to last event)

| Model | In | Out | Cache read | Cache write |
| --- | --- | --- | --- | --- |
| claude-sonnet-5-5 | 464 | 186069 | 19297156 | 2037316 |

## Completion

### Summary

add-note-sub-topics lets the owner file a study note as a sub topic under a main topic. It is two levels only, and a main topic keeps its own text. The work adds a stored main-topic link on each note (a migration plus the first-use step), a `parentId` field on the notes route, and two-level placement rules. The rules are checked in the browser and again inside the write: a sub topic cannot hold sub topics, a main topic that holds sub topics cannot be deleted in this slice, and a sub topic takes its main topic's course. The Knowledge base gets a nested list and a main-topic choice in the add form. CLAUDE.md and Reference.md were updated to match. Existing notes become main topics with no sub topics and are otherwise unchanged.

- Steps: 4 of 4. Step 1 stores the link and reads and writes it. Step 2 enforces the two-level rules. Step 3 shows, picks and adds sub topics. Step 4 updates the standing documents.
- Commits: 66c7215 (spec), f8571bc and b71f5f5 (plan corrections), 06bf303, 53c30dc, d1704dd and ae9e226 (steps 1 to 4), 4e64d35 (completion fix).
- Auto-revisions: 2 plan corrections, both on Step 1. In both, older locked specs (study-notes-by-course and assistant-writes-study-notes) compared note objects exactly, so they failed once list items and opened notes carried the new `parentId: null`. The plan was corrected so those expectations include the new field.
- Completion fix: the first feature review found that the E2E-14 guard read the stand-in file under the wrong key, so its version-data check could never fail. The fix makes it read the stored note versions and assert that each version keeps exactly title, course and text. The second review passed.

### Verification

- Build: ok (exit 0) in both completion runs.
- The feature's own e2e spec: 19 passed, 0 failed, 0 flaky, 0 skipped (of 19), before and after the completion fix.
- Feature review: PASS on the second review.

### Manual checks pending

None.

### Follow-ups

- When a main topic's course is changed, its sub topics keep their old stored course until each is saved again. The cascade belongs to the move-note-sub-topics slice.
- After a save, the editor takes a sub topic's course from the reloaded list, not from the server's reply. The add call returns only the id. The spec says the course comes from the server's reply, so this is a small difference.
- The Postgres write paths for the placement check were checked by code reading only. The e2e tests run against the stand-in.
