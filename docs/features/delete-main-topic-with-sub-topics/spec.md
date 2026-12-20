# Delete A Main Topic With Its Sub Topics — Feature Specification

> Story: [story.md](story.md). Impact: [impact.md](impact.md). Design: [study-note-subtopics-design.md](../../requirements/study-note-subtopics-design.md) (slice `delete-main-topic-with-sub-topics`).
> Version 2 · 2026-12-20

## 1. Scenarios

| Scenario (story.md) | Test rows |
| --- | --- |
| Owner confirms deleting a main topic that holds sub topics | E2E-01, E2E-02, E2E-07 |
| Owner cancels deleting a main topic that holds sub topics | E2E-03 |
| Owner deletes a single sub topic and its main topic stays | E2E-04, E2E-05 |
| Owner deletes a main topic that holds no sub topics | E2E-06 |
| Another sub topic was added after the delete question was shown | E2E-08, E2E-09 |
| Deleting fails because the notes could not be reached | E2E-10 |
| Someone who is not the owner tries to delete a main topic | E2E-11 |

Rows not tied to one scenario (assumption 6): E2E-12 (375 px, both themes).

## 2. Decisions

The story's assumptions 1–9 and the design's Decisions bind this slice; they are cited, not copied. Assumption 9 is `[human: intent §5]`.

- D1 — The count rides in the query: `DELETE ?id=<id>&subTopics=<n>`; `n` absent is 0. It is valid only as `0` or a whole number without a leading zero up to `SUB_TOPIC_LIMIT`; anything else (empty `subTopics=`, `abc`, `-1`, `1.5`, `051`, `51`) is 400 `invalid`. [auto]
- D2 — Order in `NoteService.remove`: id pattern, `subTopics` pattern (both 400 `invalid`), then inside one transaction: an unknown note is 404 `not-found` whatever `subTopics` holds, a stored count different from `n` is 409 `sub-topics-changed` with nothing deleted, otherwise delete. This replaces the `has-sub-topics` refusal of the delete in add-note-sub-topics: the newer story wins. [auto]
- D3 — A delete of a note that holds sub topics with `subTopics` absent or wrong is 409 `sub-topics-changed` (`has-sub-topics` stays the code for placing a main topic under another). [auto]
- D4 — The note and its sub topics, with every one's saved versions (`entry_versions`, kind `study_notes`), go in one statement under the lock the placement check already takes; the searchable parts go by the existing `on delete cascade` (stand-in: removed with each note as today). A sub topic's own delete (`n` 0) never touches its main topic or siblings. [auto]
- D5 — The count shown and the count sent are one value: the editor reads `subTopicsOf(notes, id).length` when the owner chooses Delete, keeps it beside `confirmId`, and sends that same value on confirm. [auto]
- D6 — After a delete the editor removes the note and its sub topics from the list and the search states in place; on `sub-topics-changed` it shows `TOPIC_MESSAGES["sub-topics-changed"](title)`, closes the question and calls `useNotesList().reload()` and sets the notice after that call, which the reload does not clear (a failed reload shows the existing load failure with Try again, and a read overtaken by a newer one is ignored by the hook); any other failure shows `NOTE_MESSAGES.deleteFailed` and leaves the list and the question as they were. [auto]
- D7 — The assertions of `e2e/add-note-sub-topics.spec.ts` that expect a main topic with a sub topic not to be deleted (E2E-18, and the confirm-and-fail lines of E2E-19) are amended: the newer story wins. [auto]

## 3. Contract

### Routes (`/api/admin/study-notes/`, owner check first, as today)
- `DELETE ?id=&subTopics=` answers 200 `{ deleted: true }` when the stored sub topic count equals `n` (the note and its sub topics are deleted); 409 `{ error: "sub-topics-changed" }` when it differs, nothing deleted; 400 `invalid`; 404 `not-found`; 503 `unavailable`; 401, 403 as today. Other methods unchanged.

### Data
- No column, table, migration or route. `NoteService.remove(id, subTopics?)` answers `"deleted" | "not-found" | "invalid" | { problem: TopicProblem }`. `deleteNoteRecord(id, subTopics)` of `noteDatabase.ts` answers `boolean | TopicProblem` (`false` unknown note, `"sub-topics-changed"` on a different count). `NOTE_DELETE_VERSIONED_SQL` of `historySql.ts` deletes `id = $1 or parent_id = $1` and the versions of every deleted id; no `parent` appears in any `jsonb_build_object(` argument list (design B3).

### Shared pieces
- `src/lib/admin/noteTopics.ts` gains the `TopicProblem` code `"sub-topics-changed"` with its sentence in `TOPIC_MESSAGES`, `subTopicCountText(n: number): string` and `deleteTopicQuestion(title: string, n: number): string`. `isTopicProblem` then accepts the code and `notesClient.ts` throws `NoteTopicError` for it with no other change. `deleteTopicQuestion(title, 0)` returns `deleteQuestion(title)` of `src/lib/admin/list.ts` unchanged.
- `NotesStore.remove(id: string, subTopics?: number): Promise<void>` in `src/lib/admin/notesClient.ts`: sends `&subTopics=<n>` only when `n` is given and above 0.
- Reuse, no second copy: the shared `NoteRow` and its confirm group in `NoteList.tsx` (the question is drawn there once, for main and sub rows), `subTopicsOf`, `topicTree`, `useNotesList().reload`, `NoteTopicError`, `NOTE_MESSAGES.deleted`/`deleteFailed`. The delete transaction reuses `topicRowsIn` and `serialiseNoteWrite` of `noteDatabase.ts`; it adds no second lock or count query.
- `NoteList` takes one new prop, `confirmSubTopics: number` (the count kept with `confirmId`), and shows `deleteTopicQuestion(note.title, confirmSubTopics)` for the row being confirmed.

### Visible text
- Question, no sub topics: `Delete "Databases"? This cannot be undone.` (unchanged).
- Question, with sub topics: `Delete "Networking"? 3 sub topics will be deleted with it. This cannot be undone.`; with one: `Delete "Networking"? 1 sub topic will be deleted with it. This cannot be undone.`
- `TOPIC_MESSAGES["sub-topics-changed"](title)`: `"Networking" changed, so nothing was deleted.`
- Buttons `Confirm delete` and `Cancel`; notices `Note deleted` and `NOTE_MESSAGES.deleteFailed` ("The note could not be deleted. Try again, and check that you are signed in as the owner.") are unchanged.

### Must not
No new route, table, dependency, setting or migration (B7, B8). `parentId`/`parent_id` appears in none of the modules of design B1 and `parent_id` only in `noteSql.ts`, `historySql.ts`, `noteDatabase.ts` (B2); the texts of design B4 stay in `noteTopics.ts`. No promotion of sub topics, no bin, no undo, no titles of sub topics in the question. Client work: no moving or rebuilding of DOM by hand, no patching of browser globals, no module-level mutable state; the count lives in React state of `NotesEditor`. `historyStore.ts` is not changed.

## 4. Test rows

All rows are in `e2e/delete-main-topic-with-sub-topics.spec.ts`, helpers as in `e2e/add-note-sub-topics.spec.ts` (seed through the owner's authenticated `POST` with `parentId`, drive the panel's Knowledge base; `page.route` for failures). Viewport 1280 wide unless said. Notes: main "Networking"/"CS101" with subs "TCP", "DNS", "UDP" (text of TCP "Segments carry ports."); main "Databases"/"DB201" with no subs.

| ID | Scenario | Method | Start | Action | Expected |
| --- | --- | --- | --- | --- | --- |
| E2E-01 | Owner confirms deleting a main topic that holds sub topics | e2e | Panel open, Networking holds TCP, DNS, UDP | Choose Delete on Networking; read the question; Confirm delete; reload the page | Question is exactly `Delete "Networking"? 3 sub topics will be deleted with it. This cannot be undone.`; after confirm notice "Note deleted", Networking, TCP, DNS, UDP absent from the list and Databases still listed; after reload still absent |
| E2E-02 | Owner confirms deleting a main topic that holds sub topics | e2e | As E2E-01; TCP has 2 saved versions; Networking and TCP set up for searching; Databases has 1 version | `DELETE ?id=<Networking>&subTopics=3`; then `GET ?id=` each of the four, the history route for each, the searching states | 200 `{ deleted: true }`; each `GET` is 404; each history lists no versions; the searching states list neither id; Databases is unchanged (`GET` 200, version count 1) |
| E2E-03 | Owner cancels deleting a main topic that holds sub topics | e2e | As E2E-01 | Choose Delete on Networking; Cancel | Question group gone; Networking and, under "Sub topics of Networking", TCP, DNS, UDP listed; opened TCP shows Text "Segments carry ports."; no `DELETE` request was sent |
| E2E-04 | Owner deletes a single sub topic and its main topic stays | e2e | Panel open, Networking holds TCP and DNS | Choose Delete on TCP; read the question; Confirm delete | Question is exactly `Delete "TCP"? This cannot be undone.`; "TCP" absent; Networking and "DNS" under "Sub topics of Networking" still listed. Titled `[guard]` |
| E2E-05 | Owner deletes a single sub topic and its main topic stays | e2e | Networking holds TCP and DNS; Networking has 2 versions | `DELETE ?id=<TCP>` (no `subTopics`); `GET` Networking and DNS; their history | 200; Networking and DNS read 200 with `parentId` null and Networking's id; Networking still has 2 versions. Titled `[guard]` |
| E2E-06 | Owner deletes a main topic that holds no sub topics | e2e | Panel open | Choose Delete on Databases | Question is exactly `Delete "Databases"? This cannot be undone.`. Titled `[guard]` |
| E2E-07 | Owner confirms deleting a main topic that holds sub topics | e2e | Networking holds only TCP | Choose Delete on Networking; Confirm delete | Question is exactly `Delete "Networking"? 1 sub topic will be deleted with it. This cannot be undone.`; after confirm both are gone |
| E2E-08 | Another sub topic was added after the delete question was shown | e2e | Panel open with the question open for Networking (3 subs); a fourth sub "ARP" is then added under Networking by `POST` | Confirm delete | Text `"Networking" changed, so nothing was deleted.` shown; question closed; after the refresh the list shows Networking with TCP, DNS, UDP, ARP under "Sub topics of Networking"; `GET` of all five is 200 |
| E2E-09 | Another sub topic was added after the delete question was shown | e2e | Networking holds 4 subs | `DELETE ?id=<Networking>&subTopics=3`; `DELETE` with no `subTopics`; `DELETE ?id=<TCP>&subTopics=2`; `DELETE ?id=<Networking>&subTopics=` each of empty, `abc`, `-1`, `1.5`, `051`, `51`; `DELETE ?id=<unknown well-formed id>&subTopics=2`; `DELETE ?id=<Networking>&subTopics=4` | 409 `sub-topics-changed`; 409 `sub-topics-changed`; 409 `sub-topics-changed`; six times 400 `invalid`; 404 `not-found`; last 200 and all five notes gone. Before the last call every note still reads 200 |
| E2E-10 | Deleting fails because the notes could not be reached | e2e | Panel open, question open for Networking (3 subs); `page.route` fulfils 503 on `DELETE /api/admin/study-notes/` | Confirm delete | Text "The note could not be deleted. Try again, and check that you are signed in as the owner." shown; Networking and its 3 subs still listed; after the route is removed and Confirm delete is pressed again, the delete succeeds ("Note deleted") |
| E2E-11 | Someone who is not the owner tries to delete a main topic | e2e | Networking holds TCP | `DELETE ?id=<Networking>&subTopics=1` signed out, then as another account | 401, then 403; `GET` Networking and TCP as the owner are 200. Titled `[guard]` |
| E2E-12 | (assumption 6) | e2e | Width 375; Networking holds 3 subs; light then dark theme | Choose Delete on Networking | In both themes `documentElement.scrollWidth <= clientWidth`; the question's bounding box lies inside the viewport and its height is greater than 1.5 × its computed line-height (wrapped); both buttons inside the viewport |

## 8. Steps

### Step 1 — The server deletes a main topic with its sub topics for the confirmed count

- **Tests:** E2E-02, E2E-05, E2E-09, E2E-11
- **Depends on:** none
- **Files:**
  - change `src/lib/admin/noteTopics.ts`
  - change `src/lib/server/historySql.ts`
  - change `src/lib/server/noteDatabase.ts`
  - change `src/lib/server/noteStore.ts`
  - change `src/app/api/admin/study-notes/route.ts`
  - change `src/lib/admin/notesClient.ts`
  - add `e2e/delete-main-topic-with-sub-topics.spec.ts`
  - change `e2e/add-note-sub-topics.spec.ts`
- **Risk:** high — a stored-data rule (all-or-nothing delete of several notes, with their versions and parts, only for the count the owner confirmed).
- **Verify:**
  - `npx playwright test e2e/delete-main-topic-with-sub-topics.spec.ts -g "E2E-02|E2E-05|E2E-09|E2E-11"` → 4 passed (E2E-05 and E2E-11 are `[guard]` and pass already)
  - `npx playwright test e2e/study-note-subtopics-design.spec.ts e2e/add-note-sub-topics.spec.ts e2e/move-note-sub-topics.spec.ts e2e/study-note-history.spec.ts e2e/study-notes-by-course.spec.ts e2e/notes-searchable-by-meaning.spec.ts --workers=1` → all passed
- **Stop-if:** `historyStore.ts` needs a change to compile, or `deleteNoteRecord` has a caller other than `noteStore.ts`.
- **Notes:** `noteTopics.ts` gets the code, its sentence, `subTopicCountText` and `deleteTopicQuestion` here so `isTopicProblem` accepts the 409 (the question helper is used by Step 2). In `noteDatabase.ts` count the sub topics from the rows `topicRowsIn` already reads under the lock, in the same transaction as the delete (stand-in: inside `serialiseNoteWrite`, removing each deleted note's history and parts as the single delete does). The old `has-sub-topics` refusal in the delete is removed; `has-sub-topics` stays for placement. In `e2e/add-note-sub-topics.spec.ts` amend E2E-18 only: a `DELETE` of the main topic with no `subTopics` is now 409 `sub-topics-changed` (both notes still listed), then the sub topic and the main topic delete 200 (D7). Until Step 2 the editor still calls `store.remove(id)` with no count, so a main topic with sub topics answers 409 `sub-topics-changed` and the editor shows `deleteFailed` through its generic catch; the unamended E2E-19 therefore keeps passing until Step 2 amends it. The versioned delete stays one statement, so the self-referencing `parent_id` constraint is checked at its end.

### Step 2 — Ask with the count, confirm, and refuse a changed count in the notes list

- **Tests:** E2E-01, E2E-03, E2E-04, E2E-06, E2E-07, E2E-08, E2E-10, E2E-12
- **Depends on:** Step 1
- **Files:**
  - change `src/app/components/admin/NotesEditor.tsx`
  - change `src/app/components/admin/NoteList.tsx`
  - change `e2e/delete-main-topic-with-sub-topics.spec.ts`
  - change `e2e/add-note-sub-topics.spec.ts`
- **Risk:** low — client state over the rule Step 1 enforces.
- **Verify:**
  - `npx playwright test e2e/delete-main-topic-with-sub-topics.spec.ts -g "E2E-01|E2E-03|E2E-04|E2E-06|E2E-07|E2E-08|E2E-10|E2E-12"` → 8 passed (E2E-04 and E2E-06 are `[guard]` and pass already)
  - `npx playwright test e2e/delete-main-topic-with-sub-topics.spec.ts e2e/add-note-sub-topics.spec.ts e2e/move-note-sub-topics.spec.ts e2e/study-notes-by-course.spec.ts e2e/study-note-history.spec.ts --workers=1` → all passed
- **Stop-if:** `grep -n "store.list" src/app/components/admin/NotesEditor.tsx` finds a call outside `useNotesList`.
- **Notes:** `NotesEditor.tsx` keeps the count with `confirmId` (D5), passes it to `NoteList` as `confirmSubTopics`, calls `store.remove(id, count)`, and on success removes the note and `subTopicsOf` its subs from the notes and search states (D6); a `NoteTopicError` with `sub-topics-changed` shows its sentence, clears `confirmId` and calls `reload()`; any other error keeps today's `deleteFailed`. `NoteList.tsx` draws the question through `deleteTopicQuestion` in the existing shared confirm group, once for main and sub rows. In `e2e/add-note-sub-topics.spec.ts` amend E2E-19 only: replace its Confirm delete and `DELETE_FAILED` lines by choosing Cancel and expecting the main topic still listed; every later assertion of that row stays (D7). Reuse existing `notes.module.css` classes; if a new style is unavoidable, add it there with `globals.css` tokens and name the file in the report.

### Step 3 — Standing documents

- **Tests:** none (documentation only)
- **Depends on:** Step 2
- **Files:**
  - change `CLAUDE.md`
  - change `Reference.md`
- **Risk:** low — wording only.
- **Verify:** `npx playwright test e2e/repo-policy.spec.ts` → all passed; `grep -n "sub-topics-changed" CLAUDE.md` → one hit; `grep -n "has-sub-topics" CLAUDE.md Reference.md` → only the placement mention
- **Stop-if:** the first grep finds no hit or the second finds a delete mention
- **Notes:** in the `/api/admin/study-notes/` row of `CLAUDE.md` replace "a delete of a note that holds sub topics is 409 `has-sub-topics`" with: a delete carries `subTopics=<n>` (absent is 0) and removes a note together with its sub topics, with their saved versions and searchable parts, only when the note holds exactly `n` sub topics, otherwise 409 `sub-topics-changed` and nothing is deleted. In `Reference.md` replace "a note that holds sub topics cannot be a sub topic or be deleted, answered 409 with a problem code" with the same facts ("cannot be a sub topic; a delete of it needs the confirmed sub topic count"). Keep every other fact.

### Step 4 — thermos fix (Q1): one-pass stand-in delete and one course rule

- **Tests:** none (structure only; the existing specs listed in Verify must keep passing)
- **Depends on:** Step 3
- **Files:**
  - change `src/lib/server/noteDatabase.ts`
  - change `src/lib/server/standin.ts`
- **Risk:** high — the stand-in must behave like the one-transaction delete of production; a stored-data rule.
- **Verify:**
  - `npm run typecheck` and `npm run lint:new`
  - `npx playwright test e2e/delete-main-topic-with-sub-topics.spec.ts e2e/add-note-sub-topics.spec.ts e2e/move-note-sub-topics.spec.ts e2e/study-note-history.spec.ts e2e/study-notes-by-course.spec.ts e2e/notes-searchable-by-meaning.spec.ts --workers=1` → all passed
- **Done when:**
  - `deleteNoteRecord`'s stand-in branch has no loop that calls `writeStandInList` (`grep -n "for (const goneId" src/lib/server/noteDatabase.ts` finds nothing).
  - The stand-in branch computes the kept notes list once (stored minus every id in `gone`) and the kept parts list once, then writes the notes, the removal of every deleted id's saved versions and the kept parts in one file write, so a failure leaves all of it changed or none of it.
  - That single write is done by an existing writer in `src/lib/server/standin.ts` (`writeStandInList` or `writeStandInLists`) extended to take more than one list and more than one history removal in one `writeFileObject` call, not by a second hand-rolled writer; every other caller of those functions keeps its behaviour.
  - A delete of a note with no stored parts leaves the parts list as it was.
  - The stand-in's course and parent derivation (a sub topic takes its main topic's course; a main topic's course change is set on its sub topics; an unplaced note keeps its link) is one named function in `noteDatabase.ts` used by the add and update stand-in branches, with no second inline copy, and a comment on it names `NOTE_INSERT_VERSIONED_SQL` and `NOTE_UPDATE_VERSIONED_SQL` as the SQL twin of the rule so the two are changed together.
  - The stand-in and the transaction path return the same values for the same cases (`false` for an unknown note, `"sub-topics-changed"` for a different count, `true` after a delete).
  - No e2e file is added, changed or deleted, and no behaviour, route answer or visible text changes.
- **Stop-if:** `standin.ts` cannot take the extra lists without changing another caller's result, or an existing e2e spec fails only because the stand-in file's shape changed.
- **Notes:** reuse `topicRowsOf`, `asStandInNote`, `asStandInPartNoteId`, `serialiseNoteWrite` and the `edits.history` option of `writeStandInList`; extend them rather than adding a module.

### Step 5 — thermos fix (Q4): one discriminated result across the note write path

- **Tests:** none (structure only; the existing specs listed in Verify must keep passing)
- **Depends on:** Step 4
- **Files:**
  - change `src/lib/server/noteDatabase.ts`
  - change `src/lib/server/noteStore.ts`
  - change `src/app/api/admin/study-notes/route.ts`
  - change `src/lib/server/historyStore.ts`
- **Risk:** high — the result type of every write to stored notes (update, delete, restore) changes.
- **Verify:**
  - `npm run typecheck` and `npm run lint:new`
  - `npx playwright test e2e/delete-main-topic-with-sub-topics.spec.ts e2e/add-note-sub-topics.spec.ts e2e/move-note-sub-topics.spec.ts e2e/study-note-history.spec.ts e2e/study-notes-by-course.spec.ts e2e/notes-searchable-by-meaning.spec.ts --workers=1` → all passed
- **Done when:**
  - `noteDatabase.ts` exports one type, `NoteWriteResult = { kind: "done" } | { kind: "not-found" } | { kind: "refused"; problem: TopicProblem }`, and `updateNoteRecord` (one signature with an optional placement, no overloads) and `deleteNoteRecord` both return `Promise<NoteWriteResult>` from the stand-in branch and the transaction branch alike; neither returns a `boolean` or a bare `TopicProblem` string.
  - `NoteService.update` and `NoteService.remove` return one discriminated type in `noteStore.ts`, `{ kind: "updated" | "deleted" } | { kind: "not-found" } | { kind: "invalid" } | { kind: "refused"; problem: TopicProblem }`, built from `NoteWriteResult` by one small mapping, with no string results.
  - `NoteService.update` keeps the existence check in front of the `parentId` validation (the `readNoteRecord` pre-read may stay, or existence is decided in the same transaction before the placement check), so a `PUT` for an unknown id with an invalid `parentId` still answers 404, as locked E2E-08 of `e2e/move-note-sub-topics.spec.ts` asserts. A missing note is a `not-found` result.
  - `noteStore.ts` no longer imports `isTopicProblem`, and `route.ts` tells results apart by their `kind` field alone and tests no value's type: `PUT` and `DELETE` pick the reply from the kind (`refused` 409 with `result.problem`, `updated`/`deleted` 200, `not-found` 404, `invalid` 400).
  - `isTopicProblem` is still used by `notesClient.ts` for the browser's reading of a 409 body and is not moved or renamed.
  - `historyStore.ts` `restore` reads `written.kind` (`done` is `"restored"`, anything else `"not-found"`, as today); that call site is the only change in the file.
  - `NoteService.add` and `insertNoteRecord` are not changed.
  - No e2e file is added, changed or deleted, and no route answer, status code or visible text changes.
- **Stop-if:** an existing e2e spec fails because a `PUT` for an unknown id with an invalid `parentId` answers 400 instead of 404 (existence must be decided before the `parentId` check; never change E2E-08 of `e2e/move-note-sub-topics.spec.ts`); or `updateNoteRecord` or `deleteNoteRecord` has a caller other than `noteStore.ts` and `historyStore.ts`.
- **Notes:** build on the existing `TopicProblem`, `run`, `serialiseNoteWrite` and `topicRowsIn`; add no module. The unknown-note case is a `not-found` result and is decided before the placement check, by the existing pre-read or inside the write's transaction, whichever keeps 404 first. The Section 3 lines giving `deleteNoteRecord` the answer `boolean | TopicProblem` and saying `historyStore.ts` is not changed were Step 1's scope; this fix supersedes them for the result shape only, at the thermos finding's request.

## Version history

| Version | Date | Change |
| --- | --- | --- |
| 1 | 2026-12-20 | First write |
| 2 | 2026-12-20 | Review notes: empty `subTopics=` is 400, notice survives reload, Step 1 note on E2E-19, Step 3 greps |
| 3 | 2026-12-20 | Step 4: thermos fix Q1 (one-pass stand-in delete, one course rule) |
| 4 | 2026-12-20 | Step 5: thermos fix Q4 (one discriminated write result) |
| 5 | 2026-12-20 | Step 5 plan correction: existence check stays before the `parentId` validation (404 kept, E2E-08 of move-note-sub-topics unchanged) |
