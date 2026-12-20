# Add A Sub Topic Under A Main Topic — Feature Specification

> Story: [story.md](story.md). Impact: [impact.md](impact.md). Design: [study-note-subtopics-design.md](../../requirements/study-note-subtopics-design.md) (slice `add-note-sub-topics`).
> Version 2 · 2026-12-20

## 1. Scenarios

| Scenario (story.md) | Test rows |
| --- | --- |
| Owner adds a sub topic and the notes list shows it under its main topic | E2E-01 |
| Owner opens a main topic and sees its sub topics, each with the main topic's course | E2E-02 |
| A sub topic takes its main topic's course | E2E-03, E2E-04 |
| Notes saved before the change appear as main topics with no sub topics | E2E-05, E2E-06 |
| The main topic choice never offers a sub topic | E2E-07, E2E-08 |
| A main topic that already holds 50 sub topics refuses another | E2E-09, E2E-10 |
| A failed save under a main topic keeps what the owner typed | E2E-11 |
| A question whose answer is in a sub topic is answered from it | E2E-12 |
| Notes and sub topics stay private to the owner | E2E-13 |

Rows not tied to one scenario (design and assumptions 7, 8, 10): E2E-14 (versions never hold the link), E2E-15 (restore), E2E-16 (load failure and retry), E2E-17 (375 px, both themes), E2E-19 (delete refusal, disabled choice, None again).

## 2. Decisions

The story's assumptions 1–11 and the design's Decisions bind this slice; they are cited, not copied. Assumptions 5, 7, 9, 10 are `[human: intent §5]`.

- D1 — The edit form of a main topic shows no main-topic choice (the move slice adds it); the edit form of a sub topic shows the choice disabled with its main topic selected. [auto]
- D2 — Choosing "None" again on the add form leaves the Course text as typed and editable again. [auto]
- D3 — The browser runs `placementProblem` on the loaded list before a save and shows `TOPIC_MESSAGES[problem]` without a request; the server runs it again inside the write and answers 409, which the browser maps through `NoteTopicError` to the same text. [auto]
- D4 — A note that holds sub topics cannot be deleted in this slice: `DELETE` answers 409 `has-sub-topics` and the panel shows `NOTE_MESSAGES.deleteFailed` (design Decision). [auto]
- D5 — A `PUT` whose body has a `parentId` key is 400 `invalid`; `PUT` keeps the stored link. [auto]
- D6 — The option text of a main topic in the choice is `<title> (<course>)`, ordered by course then title ignoring capitals (`topicChoices`). [auto]
- D7 — A `POST` `parentId` that is not null and not a string matching `LIST_ID_PATTERN` is 400 `invalid`; a well-formed unknown id is 409 `parent-not-found`. [auto]
- D8 — The test file `e2e/add-note-sub-topics.spec.ts` seeds notes through the owner's authenticated API requests (as `e2e/study-note-history.spec.ts` does), and stores a legacy note by writing the stand-in file without a `parentId` key. [auto]

## 3. Contract

### Data
- `study_notes.parent_id text references study_notes(id)` (no `on delete` action), index `study_notes_parent_idx`. Migration `supabase/migrations/20261220010000_study_note_parent.sql` and the same two statements appended to `NOTE_SCHEMA_STATEMENTS` (both `if not exists`). Existing rows get null (main topics); nothing else about them changes and nothing is set up for searching again.
- `NoteSummary = { id, title, course, parentId: string | null }`; `Note = NoteContent & { id, parentId: string | null }`. `NoteContent` stays `{ title, course, text }` and is all a saved version, `sameNote` and the search fingerprint see.
- Stand-in note gains an optional `parentId` (a stored note with none is a main topic).
- `src/lib/admin/noteTopics.ts` exports exactly the design's slice-1 set: `SUB_TOPIC_LIMIT = 50`, `TopicProblem = "parent-not-found" | "sub-topic-limit" | "has-sub-topics"`, `TOPIC_MESSAGES`, `isTopicProblem`, `TopicRow`, `placementProblem`, `mainTopicsOf`, `subTopicsOf`, `topicChoices`, `topicTree` as below. Nothing else states the limit, the levels or their texts (B4).

- Helper signatures (pure, in `noteTopics.ts`): `TopicRow = { id: string; parentId: string | null }`; `TOPIC_MESSAGES: { [P in TopicProblem]: (title: string) => string }`, called as `TOPIC_MESSAGES[problem](title)` (the three texts ignore the title); `isTopicProblem(value: unknown): value is TopicProblem` (true for a key of `TOPIC_MESSAGES`); `placementProblem(input: { noteId: string | null; parentId: string | null; rows: readonly TopicRow[] }): TopicProblem | null`: `parentId` null is always allowed; otherwise a parent that is missing, is the note itself or is itself a sub topic is `parent-not-found`; a note (`noteId`) that holds sub topics is `has-sub-topics`; a parent already holding `SUB_TOPIC_LIMIT` sub topics other than this note is `sub-topic-limit` (a save that keeps a sub topic under its present main topic is never refused by the limit); `mainTopicsOf(notes)` the notes whose `parentId` is null, in the order handed in; `subTopicsOf(notes, id)` the notes whose `parentId` is `id`, ordered by title ignoring capitals then id; `topicChoices(notes, noteId: string | null)` every main topic except the note itself, ordered by course then title, never a sub topic; `topicTree(notes)` returns `{ key, label, mains: { note, subs }[] }[]`: `groupNotes(notes)` with each group's main topics in the list's order and `subTopicsOf` beneath each (a note whose main topic is not in the list is drawn as a main topic).
- Mechanism: in `noteDatabase.ts` the insert and delete read the rows (`id`, `parent_id`) and run `placementProblem` inside `clientFor(setting).begin`, then run the versioned SQL on the transaction; `insertNoteRecord(record, parentId)` and `deleteNoteRecord(id)` return `TopicProblem | null` (null = written) and the store and route turn a problem into the 409. The stand-in does the same inside `serialiseNoteWrite`.
- `NOTE_MESSAGES.retry` = "Try again" is added to `src/lib/admin/notes.ts`.
- Body shapes: `POST` is `{ note: { title, course, text }, parentId? }` and `PUT` is `{ note: { title, course, text } }`; `parentId` is a top-level key of the body, and a `PUT` body that has it is 400 `invalid`.

### Routes (`/api/admin/study-notes/`, owner check first, as today)
- `GET` → `{ notes: [{ id, title, course, parentId }] }`; `GET ?id=` → `{ note: { id, title, course, text, parentId } }`.
- `POST { note: { title, course, text }, parentId?: string | null }` → 200 `{ id }`. Absent or null `parentId` is a main topic. Under a main topic the stored course is the main topic's whatever was sent.
- `PUT ?id=` keeps the link; a body carrying `parentId` → 400 `invalid`. A sub topic's stored course is always its main topic's (also on a history restore).
- `DELETE ?id=` of a note that holds sub topics → 409 `{ error: "has-sub-topics" }`, nothing deleted.
- A `TopicProblem` is `409 { error: <code> }`; `400 invalid`, `404 not-found`, `503 unavailable`, 401 and 403 are as today. The check runs inside the write's transaction (stand-in: inside `serialiseNoteWrite`): `insertNoteRecord(record, parentId)` and `deleteNoteRecord(id)` answer a problem instead of writing; `updateNoteRecord(record)` is unchanged in signature and keeps the link. `historyStore.ts` is unchanged.

### Visible text
- `TOPIC_MESSAGES`: `parent-not-found` "That main topic no longer exists. Choose another."; `sub-topic-limit` "A main topic can hold at most 50 sub topics."; `has-sub-topics` "This topic holds sub topics, so it cannot be a sub topic itself. Move or delete them first."
- Form: select label "Main topic", first option "None — this is a main topic"; the course shown read-only (a read-only text input, same label "Course") while a main topic is chosen. Area of an opened main topic: heading "Sub topics", one button per sub topic (its title), or "No sub topics yet".
- List: a nested `<ul aria-label="Sub topics of <title>">` under the main topic's row, sub topics ordered by title ignoring capitals; each sub row has Open, Delete and the search word like a main row, drawn by the same local row component.
- Load failure shows `NOTE_MESSAGES.loadFailed` with a button `NOTE_MESSAGES.retry`. A delete answered 409 `has-sub-topics` shows `NOTE_MESSAGES.deleteFailed`. After a save the editor shows the stored course the server returned (a sub topic shows its main topic's course). A refused write shows `TOPIC_MESSAGES[problem]`; any other failure `NOTE_MESSAGES.saveFailed`.

### Shared pieces
- Reuse: `groupNotes`, `courseKey`, `checkNote`, `noteShape`, `deleteQuestion`, `LIST_ID_PATTERN`, `StoreError`, `formParts` styles, `createHttpNotesStore`, `serialiseNoteWrite`, `readStandInList`/`writeStandInList`, `versionsAfter`.
- New: `NoteTopicError extends StoreError` with `problem: TopicProblem` in `notesClient.ts`; `add(content, parentId?)`; `update` unchanged. `useNotesList()` → `{ phase, notes, setNotes, searchStates, setSearchStates, reload }`: `reload()` reads `store.list()` and `searchStore.states()`, applies only the newest started read, and is ignored after unmount; the failed phase has a Try again calling `reload()` and the Try again also covers a failed first load. `NoteTopicChoice.tsx`, `NoteSubTopics.tsx` (design § Modules).
- Standing-document wording: `CLAUDE.md` (the `/api/admin/study-notes/` row and Content storage: a note may sit under one main topic through `parent_id`, at most 50 sub topics per main topic, never in a saved version, search, Ask or Publish) and `Reference.md` (study notes paragraph, same facts).

### Must not
No new route, table, dependency or setting (B7). `parentId`/`parent_id` appears in none of the search, ask, study, summary, chat modules or other study-notes routes (B1); `parent_id` only in `noteSql.ts`, `historySql.ts`, `noteDatabase.ts` (B2); no `parent` inside a `jsonb_build_object(` argument list (B3). No hand DOM moves; the nested list is React-rendered from `topicTree`. No module-level mutable state. No second copy of the notes load: `NotesEditor.tsx` stops loading by itself.

## 4. Test rows

All rows are in `e2e/add-note-sub-topics.spec.ts`. Course "CS2106"; main "Operating systems". Viewport 1280 wide unless said.

| ID | Scenario | Method | Start | Action | Expected |
| --- | --- | --- | --- | --- | --- |
| E2E-01 | Owner adds a sub topic… | e2e | Owner signed in; note "Operating systems"/"CS2106" exists | Knowledge base → Add note → Main topic "Operating systems (CS2106)" → title "Scheduling", text "Round robin gives each process a time slice." → Save | List has a list labelled "Sub topics of Operating systems" containing "Scheduling"; "Operating systems" is still a top row of the CS2106 group, not inside any sub list |
| E2E-02 | Owner opens a main topic… | e2e | "Operating systems" with sub topics added in the order "Scheduling", "Memory" | Open "Operating systems"; then open "Scheduling" from the Sub topics area | Sub topics buttons read "Memory" then "Scheduling"; opened Scheduling shows Title "Scheduling", its text and Course input with value "CS2106" |
| E2E-03 | A sub topic takes its main topic's course | e2e | As E2E-01; Course typed "ZZ9999" before choosing | Choose the main topic | Course input value "CS2106" and read-only; after Save the note is listed in the CS2106 group under the main topic |
| E2E-04 | A sub topic takes its main topic's course | e2e | Main "Operating systems"/"CS2106" | `POST` a note with course "Other" and `parentId` = main id; `GET ?id=` | 200; stored course "CS2106", `parentId` = main id |
| E2E-05 | Notes saved before the change… | e2e | A note "Networks"/"CS2106" stored with no `parentId` key, with two saved versions | `GET` list, `GET ?id=`, history route | List item and note have `parentId: null`; title, course, text equal what was saved; the two versions are listed unchanged |
| E2E-06 | Notes saved before the change… | e2e | As E2E-05 | Open Knowledge base, open "Networks" | "Networks" is a top-level row with no "Sub topics of Networks" list; opened form shows "No sub topics yet" and no Main topic select |
| E2E-07 | The main topic choice never offers a sub topic | e2e | "Operating systems", "Networks" main; "Scheduling" sub of Operating systems | Add note → read the Main topic options | Options are "None — this is a main topic", "Networks (CS2106)", "Operating systems (CS2106)" in that order; no "Scheduling" |
| E2E-08 | The main topic choice never offers a sub topic | e2e | As E2E-07 | `POST` a note with `parentId` = Scheduling's id; `POST` with `parentId` = a well-formed unknown id; `POST` with `parentId` = 5 | 409 `parent-not-found`; 409 `parent-not-found`; 400 `invalid`; the notes list still has 3 notes |
| E2E-09 | A main topic that already holds 50… | e2e | Main with 50 sub topics (created by `POST`) | `POST` a 51st under it; then `PUT` an existing sub topic's title | 409 `{ error: "sub-topic-limit" }` and the list still has 51 notes; the `PUT` answers 200 |
| E2E-10 | A main topic that already holds 50… | e2e | As E2E-09 | Add note → choose the main topic → title "Deadlocks", text "Four conditions." → Save | Text "A main topic can hold at most 50 sub topics." shown; title and text still "Deadlocks"/"Four conditions." and the main topic still chosen; list has no "Deadlocks" |
| E2E-11 | A failed save under a main topic… | e2e | Form filled under "Operating systems"; the save request is made to answer 503 | Save | Text `NOTE_MESSAGES.saveFailed` shown; title, text and chosen main topic unchanged; no note added |
| E2E-12 | A question whose answer is in a sub topic… | e2e | Stand-in search and answer services as in `e2e/ask-notes-with-sources.spec.ts`; "Scheduling" a sub topic (list shows its `parentId`), set up and searchable, holding the answer | Ask the question | Answer is written from Scheduling and it is listed as a source titled "Scheduling". Titled `[guard]`: search never reads the link, so it passes before any Step |
| E2E-13 | Notes and sub topics stay private… | e2e | "Scheduling" under "Operating systems" | Signed-out and other-account `GET` list, `GET ?id=`, `POST` with a `parentId`, `PUT`, `DELETE`; fetch `/sitemap.xml`, `/rss.xml` | 401 / 403 for each, no title in any body; sitemap and rss do not contain "Scheduling"; Publish status route does not name it. Titled `[guard]` |
| E2E-14 | (design, assumption 7) | e2e | Sub topic saved twice with new text | `GET` history route | Every version's data has exactly the keys `title`, `course`, `text`. Titled `[guard]` |
| E2E-15 | (assumption 8) | e2e | Sub topic "Scheduling" with two saves; its main topic's course "CS2106" | Restore the older version; `GET ?id=` | Restored; `parentId` still the main id and course "CS2106" |
| E2E-16 | (design) | e2e | Notes list request fails once (503), then succeeds | Open Knowledge base; press "Try again" | `NOTE_MESSAGES.loadFailed` and a "Try again" button first; after it the notes are listed. Second part: first list read held 1500 ms then answering only "Old note"; Try again pressed at once; second read answers at once with only "New note" → list shows "New note" and never "Old note", also after 2000 ms |
| E2E-17 | (assumption 10) | e2e | A main topic with a sub topic titled "Sixty characters long title for the narrow screen check 1234" (60 characters); width 375; light then dark theme | Open the list, then Add note with the choice | `documentElement.scrollWidth <= clientWidth` in both themes; the nested list's `scrollWidth <= clientWidth`; the Main topic select's bounding box lies inside the viewport |
| E2E-18 | (design delete rule) | e2e | Main with one sub topic | `DELETE` the main; then the sub topic; then the main | 409 `has-sub-topics`, nothing removed; sub deleted 200; main deleted 200 |
| E2E-19 | (D1, D2, D4) | e2e | Main with one sub topic; panel open | Press Delete on the main and confirm; open the sub topic; on Add note choose the main, then choose "None — this is a main topic" | `NOTE_MESSAGES.deleteFailed` shown and the main stays listed; the sub topic form's Main topic select is disabled with the main selected; after None the Course input is editable and holds the text typed before |

## 8. Steps

### Step 1 — Store the main topic link and read and write it

- **Tests:** E2E-04, E2E-05, E2E-15
- **Depends on:** none
- **Files:**
  - add `supabase/migrations/20261220010000_study_note_parent.sql`
  - change `src/lib/admin/notes.ts`
  - change `src/lib/server/noteSql.ts`
  - change `src/lib/server/historySql.ts`
  - change `src/lib/server/noteDatabase.ts`
  - change `src/lib/server/noteStore.ts`
  - change `src/app/api/admin/study-notes/route.ts`
  - change `src/lib/admin/notesClient.ts`
  - change `src/lib/server/assistantBoard.ts`
  - change `src/app/components/admin/NotesEditor.tsx`
  - change `e2e/study-notes-by-course.spec.ts`
  - change `e2e/assistant-writes-study-notes.spec.ts`
  - add `e2e/add-note-sub-topics.spec.ts`
- **Risk:** high — a stored-data change and the version-never-holds-the-link fact.
- **Verify:**
  - `npx playwright test e2e/add-note-sub-topics.spec.ts -g "E2E-04|E2E-05|E2E-15"` → 3 passed
  - `npx playwright test e2e/study-note-subtopics-design.spec.ts e2e/study-note-history.spec.ts e2e/study-notes-by-course.spec.ts e2e/assistant-writes-study-notes.spec.ts --workers=1` → all passed
- **Stop-if:** `historyStore.ts` needs a change to compile.
- **Notes:** the link, its reads and its route answer cannot be tested apart, hence 10 non-test files. List and read SQL return `parent_id`; insert takes `parentId`; a sub topic's stored course is its main topic's (stand-in and SQL) on insert, update and restore. `NoteSummary`/`Note` gain `parentId`; the route passes `parentId` on `POST` and refuses a `PUT` body with `parentId` (D5). No placement rule yet (Step 2). The `parentId` type change forces three more edits to compile, and they are only that: `notesClient.ts` (its mapping reads `parentId`), `assistantBoard.ts` (`readNotesForAssistant` answers `parentId`; nothing in `assistantNotes` changes) and `NotesEditor.tsx` (the type fix only; its load is replaced in Step 3). Older specs: because every list item and opened note now carries `parentId: null` (E2E-05), the exact-equality expected objects of the older specs gain `parentId: null`: in `e2e/study-notes-by-course.spec.ts` the list and opened-note objects of E2E-01 (the list near line 138, the opened note near line 144) and the owner's list read of E2E-03 (its expected `{ id, title, course }` item near line 267 gains `parentId: null`), and in `e2e/assistant-writes-study-notes.spec.ts` the `getNote` comparisons of E2E-08 and E2E-09. This is expected data only, no assertion changes what it checks, and the test author makes the edit (the implementer never edits a locked test).

### Step 2 — Enforce the two-level rules

- **Tests:** E2E-08, E2E-09, E2E-18, E2E-12, E2E-13, E2E-14
- **Depends on:** Step 1
- **Files:**
  - add `src/lib/admin/noteTopics.ts`
  - change `src/lib/server/noteDatabase.ts`
  - change `src/lib/server/noteStore.ts`
  - change `src/app/api/admin/study-notes/route.ts`
  - change `e2e/add-note-sub-topics.spec.ts`
- **Risk:** high — a rule about stored data, run inside the write.
- **Verify:**
  - `npx playwright test e2e/add-note-sub-topics.spec.ts -g "E2E-08|E2E-09|E2E-18|E2E-12|E2E-13|E2E-14"` → 6 passed (E2E-12, E2E-13, E2E-14 are `[guard]` and pass already)
  - `npx playwright test e2e/study-note-subtopics-design.spec.ts e2e/study-note-history.spec.ts e2e/study-notes-by-course.spec.ts e2e/assistant-writes-study-notes.spec.ts --workers=1` → all passed
- **Stop-if:** `clientFor(setting).begin` is not usable for the notes writes (it is used in `taskTagStore.ts`).
- **Notes:** `noteTopics.ts` is built with the whole slice-1 set of the Contract so Step 3 only imports. The route maps a `TopicProblem` to 409.

### Step 3 — Show, pick and add sub topics in the Knowledge base

- **Tests:** E2E-01, E2E-02, E2E-03, E2E-06, E2E-07, E2E-10, E2E-11, E2E-16, E2E-17, E2E-19
- **Depends on:** Step 2
- **Files:**
  - add `src/app/components/admin/useNotesList.ts`
  - add `src/app/components/admin/NoteTopicChoice.tsx`
  - add `src/app/components/admin/NoteSubTopics.tsx`
  - change `src/lib/admin/notesClient.ts`
  - change `src/app/components/admin/NotesEditor.tsx`
  - change `src/app/components/admin/NoteList.tsx`
  - change `src/app/components/admin/NoteForm.tsx`
  - change `src/app/components/admin/notes.module.css`
  - change `e2e/add-note-sub-topics.spec.ts`
- **Risk:** low — presentational and client state, over rules already proven in Step 2.
- **Verify:**
  - `npx playwright test e2e/add-note-sub-topics.spec.ts -g "E2E-01|E2E-02|E2E-03|E2E-06|E2E-07|E2E-10|E2E-11|E2E-16|E2E-17|E2E-19"` → 10 passed
  - `npx playwright test e2e/add-note-sub-topics.spec.ts e2e/study-notes-by-course.spec.ts e2e/study-note-history.spec.ts e2e/notes-searchable-by-meaning.spec.ts e2e/assistant-writes-study-notes.spec.ts --workers=1` → all passed
- **Stop-if:** `NotesEditor.tsx` has a second place that calls `store.list()` besides the load being replaced.
- **Notes:** Reuse: the load, its stale-read guard and its Try again are `useNotesList` for the whole editor; `NotesEditor.tsx` keeps the form, save, delete and search set-up and holds `parentId` beside `fields` (a form is dirty when the fields or the link changed). `NoteList.tsx` draws `topicTree(notes)` with one local row component for main and sub rows. Forbidden: moving or building the nested list by hand in the DOM, patching browser globals, module-level mutable state; state lives in React. On a refused or failed save the form and chosen main topic stay and the notice shows `TOPIC_MESSAGES[problem](title)` or `saveFailed`. After a save the editor patches the list with `parentId` and the stored course the server returned. Every list read ignores an older answer that arrives after a newer one (sequence number). Styles use `globals.css` tokens only; at 375 px nested rows indent by a small fixed step and long titles wrap.

### Step 4 — Standing documents

- **Tests:** none (documentation only)
- **Depends on:** Step 3
- **Files:**
  - change `CLAUDE.md`
  - change `Reference.md`
- **Risk:** low
- **Verify:** `npx playwright test e2e/repo-policy.spec.ts` → all passed
- **Stop-if:** none
- **Notes:** use the Contract's standing-document wording.

## Version history

| Version | Date | Change |
| --- | --- | --- |
| 1 | 2026-12-20 | First write |
| 2 | 2026-12-20 | Review round: Steps split, helper signatures and mechanism in the Contract, rows tightened |
| 2.1 | 2026-12-20 | Plan correction (Section 8 only): Step 1 Files gain `notesClient.ts`, `assistantBoard.ts` (moved from Step 2), `NotesEditor.tsx` and the two older specs whose expected objects gain `parentId: null` |
| 2.2 | 2026-12-20 | Plan correction (Section 8 only): Step 1 Notes name the E2E-03 owner list read of `study-notes-by-course.spec.ts` among the expected objects that gain `parentId: null` |
