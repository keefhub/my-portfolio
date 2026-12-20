# Design: study-note-subtopics

Status: reviewed
Intent: docs/requirements/study-note-subtopics-intent.md
Decomposition: docs/requirements/study-note-subtopics.md

The goal adds one fact to a study note, the main topic it sits under (`parent_id` on `study_notes`, null for a main
topic), and builds every rule about that fact once:

- **One home for the two-level rules.** `src/lib/admin/noteTopics.ts` (new, client-safe, pure) holds the limit, the
  problem codes and their wording, the placement check, the main-topic choices and the nested view of the list. The
  server's note writes, the notes form and the assistant's note proposals all call it; none states a rule again.
- **The link is not note content.** `NoteContent` stays `{ title, course, text }`: it is what a saved version holds,
  what `sameNote` compares and what the search fingerprint is made from. The link travels beside it (`parentId`), so it
  never enters `entry_versions`, a restore never moves a note (decomposition decision 5), and nothing in the search,
  Ask, study or summary path learns of it (intent §5).
- **The database keeps the invariants.** Every writer of a note (the notes route, the history restore, the assistant
  through the notes route) already goes through `insertNoteRecord`, `updateNoteRecord` and `deleteNoteRecord` of
  `src/lib/server/noteDatabase.ts`, with their SQL in `noteSql.ts` and `historySql.ts`. Those three are extended in
  place: the placement check runs inside the write's transaction (in the stand-in, inside the existing
  `serialiseNoteWrite` queue), the update statement makes a sub topic's course its main topic's and a main topic's
  course its sub topics', and the delete removes a main topic with its sub topics only for the count the owner confirmed.
- **One notes load, with its retry.** `NotesEditor.tsx` loads the list and the search states once today and has a
  failed state with no way to try again. Slice 1 moves that load into `useNotesList` with a Try again and a guard that
  drops a read overtaken by a newer one; the move and delete slices call its `reload()` instead of writing their own.
- **No new route, table, dependency or setting.** `/api/admin/study-notes/` carries the link.

## Modules

- `src/lib/admin/noteTopics.ts` (new, slice 1; client-safe, no state, no I/O): the two-level rules of notes. Holds
  `SUB_TOPIC_LIMIT`, `TopicProblem`, `TOPIC_MESSAGES`, `isTopicProblem`, `TopicRow`, `placementProblem`,
  `mainTopicsOf`, `subTopicsOf`, `topicChoices`, `topicTree`, and from slice 3 `subTopicCountText` and
  `deleteTopicQuestion`. May import: `./notes` (or `@/lib/admin/notes`), `./list` (or `@/lib/admin/list`). Must not
  import: `@/lib/server/*`, `react`, `next/*`, `./notesClient`, any `./assistant*` module.
- `src/lib/admin/notes.ts` (existing): the note shape and field rules. `NoteSummary` and `Note` gain
  `parentId: string | null`; `NoteContent`, `checkNote`, `noteShape`, `groupNotes` and `courseKey` keep their meaning
  (`noteShape` still reads only title, course and text). May import: `./list`. Must not import: `./noteTopics`,
  `@/lib/server/*`.
- `src/lib/admin/notesClient.ts` (existing, browser): the only caller of `/api/admin/study-notes/` from the panel and
  the assistant's note saves. `list()` and `get()` read `parentId`; `add(content, parentId?)`; `update(id, content,
  parentId?)` sends `parentId` only when it is given (absent keeps the stored link); from slice 3 `remove(id,
  subTopics?)`. A 409 whose `error` passes `isTopicProblem` throws `NoteTopicError` (new class here, extends
  `StoreError`, carries `problem: TopicProblem`). May import: `./notes`, `./noteSearch`, `./storeErrors`,
  `./noteTopics`. Must not import: `@/lib/server/*`, `react`.
- `src/lib/server/noteSql.ts` (existing): `NOTE_SCHEMA_STATEMENTS` gains the same `alter table study_notes add column if
  not exists parent_id text references study_notes(id)` (plus `create index if not exists study_notes_parent_idx on
  study_notes (parent_id)`) as the migration; `NOTE_LIST_SQL` and `NOTE_READ_ONE_SQL` also answer `parent_id`; it holds
  `NOTE_TOPICS_SQL` (every note's id and parent, read under the write's lock). Must not import anything but
  `server-only`.
- `src/lib/server/historySql.ts` (existing): the versioned note writes. `NOTE_INSERT_VERSIONED_SQL` writes `parent_id`;
  `NOTE_UPDATE_VERSIONED_SQL` sets `parent_id` only when told to, takes the course of the main topic for a sub topic
  (slice 1) and copies a main topic's course to its sub topics with no version row and no `saved_at` change (slice 2);
  slice 3 adds the delete of a main topic with its sub topics and their versions. The version data stays
  `jsonb_build_object('title', …, 'course', …, 'text', …)`: the link is never in it.
- `src/lib/server/noteDatabase.ts` (existing): the only reader and writer of `study_notes`. `StoredNote` and
  `StoredNoteSummary` gain `parentId`; `insertNoteRecord(record, parentId)` and `updateNoteRecord(record, placement?)`
  (`placement` absent = keep the link, which the history restore relies on) run `placementProblem` on the rows of
  `NOTE_TOPICS_SQL` inside one transaction and answer the problem instead of writing; `deleteNoteRecord(id,
  subTopics)` (slice 3; slice 1 refuses a note that holds sub topics). The stand-in mirrors each rule inside
  `serialiseNoteWrite`, keeping the link as `parentId` on the stored note. The search functions of this file
  (`readNoteSearchStates`, `readNoteMatches`, `writeNoteParts`) are not changed. May import what it imports today and
  `@/lib/admin/noteTopics`.
- `src/lib/server/noteStore.ts` (existing): the note service of the route. Reads `parentId` from the body beside
  `note`, answers `TopicProblem` codes from the database layer. May import: `@/lib/admin/list`, `@/lib/admin/notes`,
  `@/lib/admin/noteTopics`, `@/lib/server/noteDatabase`. Must not import: `react`, `next/*`.
- `src/app/api/admin/study-notes/route.ts` (existing): the owner check stays the first statement of every handler;
  a `TopicProblem` is `409 { error: problem }` (through `problemReply` of `src/lib/server/adminRoute.ts`, which the
  route may now use with `ownerRefusal`). May import: `@/lib/auth`, `@/lib/server/noteStore`,
  `@/lib/server/adminRoute`.
- `src/lib/server/historyStore.ts` (existing): unchanged. Its restore calls `updateNoteRecord` with no placement, so the
  link is kept and a sub topic's course still follows its main topic.
- `src/lib/server/assistantBoard.ts` (existing): `readNotesForAssistant` answers `parentId` with each summary (read
  only, never put into the model's message).
- `src/app/components/admin/useNotesList.ts` (new, slice 1, client hook): the Knowledge base notes load. Holds the
  notes, the search states and the phase (`loading`, `failed`, `ready`); `reload()` reads `store.list()` and
  `searchStore.states()` again and applies a result only when no newer read started after it (a sequence number) and
  the editor is still mounted; `retry` is `reload`. May import: `react`, `@/lib/admin/notes`, `@/lib/admin/notesClient`.
  Must not import: `@/lib/server/*`.
- `src/app/components/admin/NotesEditor.tsx` (existing, client): keeps the view, the form state, the save, the delete and
  the search set-up; takes the list from `useNotesList` and shows a Try again button (`NOTE_MESSAGES.retry`) with the
  load failure. Holds the form's `parentId` beside `fields`; a form is dirty when either changed.
- `src/app/components/admin/NoteList.tsx` (existing, client, presentational): draws `topicTree(notes)`: per course
  group, each main topic row with its sub topics in a nested list beneath it. Main and sub rows are one local row
  component in this file (title button, Delete, search state, confirm), never two copies.
- `src/app/components/admin/NoteForm.tsx` (existing, client, presentational): renders `NoteTopicChoice` above Course,
  shows the course read-only when a main topic is chosen, and renders `NoteSubTopics` when an opened note is a main
  topic.
- `src/app/components/admin/NoteTopicChoice.tsx` (new, slice 1, client, presentational): the "Main topic" select
  ("None — this is a main topic" plus `topicChoices(notes, id)`), with an optional disabled reason. May import:
  `react`, `@/lib/admin/notes`, `@/lib/admin/noteTopics`, `./formParts`, `./notes.module.css`.
- `src/app/components/admin/NoteSubTopics.tsx` (new, slice 1, client, presentational): the "Sub topics" area of an
  opened main topic, one button per `subTopicsOf(notes, id)` that opens that note, or "No sub topics yet". May import
  the same as `NoteTopicChoice.tsx`.
- `src/lib/admin/assistantNotes.ts`, `src/lib/admin/assistantNoteApprove.ts`, `src/lib/admin/assistantClient.ts`,
  `src/app/components/admin/AssistantNoteCards.tsx`, `src/lib/server/answer.ts` (existing): slice 4 only. The note
  family reads a typed `mainTopic` and matches it on the server against `mainTopicsOf` of the notes it already reads.
  `assistantNotes.ts` may import `./noteTopics`; it still imports no client store and nothing from `@/lib/server/`.
- Unchanged by every slice and never naming the link: `src/lib/server/answer.ts` (apart from the instruction text,
  which names `mainTopic`), `embedding.ts`, `noteParts.ts`, `noteSearchStore.ts`, `noteSearchSql.ts`, `askStore.ts`,
  `studyStore.ts`, `summaryStore.ts`, `recentPassages.ts`, `chatStore.ts`, and the `ask`, `chats`, `searching`,
  `study`, `summary` and `usage` routes. `AskPanel.tsx`, `StudyPanel.tsx` and `CoursePicker.tsx` keep grouping by
  course with `groupNotes`; a sub topic is in its main topic's course, so they need no change.

## Shared helpers

- `SUB_TOPIC_LIMIT` (`50`) in `src/lib/admin/noteTopics.ts`: the most sub topics one main topic holds. Read by
  `placementProblem` and the assistant's limit mark. Used by: `add-note-sub-topics`, `move-note-sub-topics`,
  `assistant-names-main-topic`.
- `TopicProblem` and `TOPIC_MESSAGES` in `src/lib/admin/noteTopics.ts`: the problem codes of the two-level rules and
  their sentences, `{ [P in TopicProblem]: (title: string) => string }` (the title is the note concerned; most texts
  ignore it). Slice 1: `parent-not-found` ("That main topic no longer exists. Choose another."), `sub-topic-limit` ("A
  main topic can hold at most 50 sub topics."), `has-sub-topics` ("This topic holds sub topics, so it cannot be a sub
  topic itself. Move or delete them first."). Slice 3: `sub-topics-changed` (`"<title>" changed, so nothing was
  deleted.`). Used by: `add-note-sub-topics`, `move-note-sub-topics`, `delete-main-topic-with-sub-topics`,
  `assistant-names-main-topic`.
- `isTopicProblem(value: unknown): value is TopicProblem` in `src/lib/admin/noteTopics.ts`: true for a key of
  `TOPIC_MESSAGES`; the client's only test of a 409 body. Used by: `add-note-sub-topics`, `move-note-sub-topics`,
  `delete-main-topic-with-sub-topics`.
- `placementProblem(input: { noteId: string | null; parentId: string | null; rows: readonly TopicRow[] }): TopicProblem
  | null` in `src/lib/admin/noteTopics.ts` (`TopicRow = { id: string; parentId: string | null }`): the one statement of
  where a note may sit. `parentId` null is always allowed. Otherwise: a parent that is missing, is the note itself or is
  itself a sub topic is `parent-not-found`; a note (`noteId`) that holds sub topics is `has-sub-topics`; a parent that
  already holds `SUB_TOPIC_LIMIT` sub topics other than this note is `sub-topic-limit` (a save that keeps a sub topic
  under its present main topic is never refused by the limit). Called by `noteDatabase.ts` inside the write, by
  `NotesEditor.tsx` before a save, and by `assistantNotes.ts` to mark a proposal. Used by: `add-note-sub-topics`,
  `move-note-sub-topics`, `assistant-names-main-topic`.
- `mainTopicsOf(notes)` and `subTopicsOf(notes, id)` in `src/lib/admin/noteTopics.ts`: the notes whose `parentId` is
  null, in the order handed in; the notes whose `parentId` is `id`, ordered by title ignoring capitals (then id). Used
  by: `add-note-sub-topics`, `move-note-sub-topics`, `delete-main-topic-with-sub-topics`,
  `assistant-names-main-topic`.
- `topicChoices(notes, noteId)` in `src/lib/admin/noteTopics.ts`: the main topics a note may be put under: every main
  topic except the note itself, ordered by course then title; never a sub topic. Used by: `add-note-sub-topics`,
  `move-note-sub-topics`.
- `topicTree(notes)` in `src/lib/admin/noteTopics.ts`: `groupNotes(notes)` with each group's main topics in the list's
  order and each one's `subTopicsOf` beneath it (`{ key, label, mains: { note, subs }[] }`); a note whose main topic is
  not in the list is drawn as a main topic. The only nesting of the list. Used by: `add-note-sub-topics`,
  `move-note-sub-topics`, `delete-main-topic-with-sub-topics`.
- `subTopicCountText(n)` and `deleteTopicQuestion(title, n)` in `src/lib/admin/noteTopics.ts` (slice 3): "1 sub topic"
  or "N sub topics"; the delete question, which is `deleteQuestion(title)` of `src/lib/admin/list.ts` unchanged when `n`
  is 0 and otherwise says that `subTopicCountText(n)` will be deleted with the note. Used by:
  `delete-main-topic-with-sub-topics`.
- `NoteTopicError` in `src/lib/admin/notesClient.ts`: a refused note write, carrying its `TopicProblem`; the form,
  the delete and the assistant's approve read it instead of parsing replies. Used by: `add-note-sub-topics`,
  `move-note-sub-topics`, `delete-main-topic-with-sub-topics`, `assistant-names-main-topic`.
- `useNotesList()` in `src/app/components/admin/useNotesList.ts`: the notes load with its failed state, Try again and
  overtaken-read guard (`{ phase, notes, setNotes, searchStates, setSearchStates, reload }`). Used by:
  `add-note-sub-topics`, `move-note-sub-topics`, `delete-main-topic-with-sub-topics`.
- `insertNoteRecord`, `updateNoteRecord`, `deleteNoteRecord` in `src/lib/server/noteDatabase.ts` (existing, extended in
  place): every note write, with its version, its placement check and (slice 2) its course follow-through, in one
  transaction. Used by: `add-note-sub-topics`, `move-note-sub-topics`, `delete-main-topic-with-sub-topics`.

## Extension points

- Note topic problems: `src/lib/admin/noteTopics.ts` `TOPIC_MESSAGES` (`{ [P in TopicProblem]: (title: string) =>
  string }`). A slice that adds a refusal of a note write adds the code to `TopicProblem` and its sentence; a missing
  sentence is a compile error. The route answers every code as 409 `{ error: code }`, `isTopicProblem` reads the keys,
  so the client knows the new code with no other change. Used by: `add-note-sub-topics`, `move-note-sub-topics`,
  `delete-main-topic-with-sub-topics`, `assistant-names-main-topic`.
- Two-level placement rule: `src/lib/admin/noteTopics.ts` `placementProblem`, run inside the note write by
  `noteDatabase.ts`. Any writer or chooser of a note's main topic (the form, a move, the assistant) calls it and never
  checks levels or the limit itself. Used by: `add-note-sub-topics`, `move-note-sub-topics`,
  `assistant-names-main-topic`.
- Note write statements (existing code, older than the map): `src/lib/server/noteDatabase.ts` `insertNoteRecord`,
  `updateNoteRecord`, `deleteNoteRecord` with the versioned SQL of `src/lib/server/historySql.ts`. A feature that
  changes what a note save does changes these statements; no route, restore or assistant writes `study_notes` another
  way. Used by: `add-note-sub-topics`, `move-note-sub-topics`, `delete-main-topic-with-sub-topics`.
- Note schema step (existing code, older than the map): `src/lib/server/noteSql.ts` `NOTE_SCHEMA_STATEMENTS`, run by
  `ensureSchema` in `database.ts`. A change to `study_notes` appends the same statement here and in a new migration.
  Used by: `add-note-sub-topics`.
- Notes list load: `src/app/components/admin/useNotesList.ts` `useNotesList`. A Knowledge base notes feature that needs
  the list fresh after a write calls `reload()`; it never starts its own `store.list()`. Used by:
  `add-note-sub-topics`, `move-note-sub-topics`, `delete-main-topic-with-sub-topics`.

## Boundaries

- B1: None of `src/lib/server/answer.ts`, `src/lib/server/embedding.ts`, `src/lib/server/noteParts.ts`, `src/lib/server/noteSearchStore.ts`, `src/lib/server/noteSearchSql.ts`, `src/lib/server/askStore.ts`, `src/lib/server/studyStore.ts`, `src/lib/server/summaryStore.ts`, `src/lib/server/recentPassages.ts`, `src/lib/server/chatStore.ts`, or any `route.ts` under `src/app/api/admin/study-notes/` other than `src/app/api/admin/study-notes/route.ts`, contains the text `parentId` or `parent_id`.
- B2: Under `src/`, the text `parent_id` appears only in `src/lib/server/noteSql.ts`, `src/lib/server/historySql.ts` and `src/lib/server/noteDatabase.ts`.
- B3: In `src/lib/server/historySql.ts`, no `jsonb_build_object(` argument list contains the text `parent`, so a saved version never holds the main topic link.
- B4: Under `src/`, the texts `at most 50 sub topics`, `cannot be a sub topic itself`, `That main topic no longer exists` and `SUB_TOPIC_LIMIT =` appear only in `src/lib/admin/noteTopics.ts`.
- B5: `src/lib/admin/noteTopics.ts`, where it exists, imports only from `./notes`, `./list`, `@/lib/admin/notes` or `@/lib/admin/list`, and every file that imports `noteTopics` lies under `src/lib/admin/`, `src/lib/server/` or `src/app/components/admin/`.
- B6: In `src/app/api/admin/study-notes/route.ts`, the first statement of every exported handler function awaits the owner refusal (`await refusal()`), before the body, the query or the note service is touched.
- B7: The folder `src/app/api/admin/study-notes/` holds exactly the route files `route.ts`, `ask/route.ts`, `chats/route.ts`, `searching/route.ts`, `study/route.ts`, `summary/route.ts` and `usage/route.ts`: the goal adds no route.
- B8: Under `supabase/migrations/`, only `20261220010000_study_note_parent.sql` contains `parent_id`, and where that file exists both it and `src/lib/server/noteSql.ts` contain `add column if not exists parent_id`.

## Slices

### add-note-sub-topics
Adds:
- `supabase/migrations/20261220010000_study_note_parent.sql`
- `src/lib/admin/noteTopics.ts`
- `src/app/components/admin/useNotesList.ts`
- `src/app/components/admin/NoteTopicChoice.tsx`
- `src/app/components/admin/NoteSubTopics.tsx`
Changes:
- `src/lib/server/noteSql.ts`
- `src/lib/server/historySql.ts`
- `src/lib/server/noteDatabase.ts`
- `src/lib/server/noteStore.ts`
- `src/app/api/admin/study-notes/route.ts`
- `src/lib/server/assistantBoard.ts`
- `src/lib/admin/notes.ts`
- `src/lib/admin/notesClient.ts`
- `src/app/components/admin/NotesEditor.tsx`
- `src/app/components/admin/NoteList.tsx`
- `src/app/components/admin/NoteForm.tsx`
- `src/app/components/admin/notes.module.css`
- `CLAUDE.md`
- `Reference.md`
Uses: `SUB_TOPIC_LIMIT`, `TopicProblem`/`TOPIC_MESSAGES` (codes `parent-not-found`, `sub-topic-limit`,
`has-sub-topics`), `isTopicProblem`, `placementProblem`, `mainTopicsOf`, `subTopicsOf`, `topicChoices`, `topicTree`,
`NoteTopicError`, `useNotesList`, the note write statements, the note schema step, the note topic problems and
two-level placement extension points.

Notes for the spec writer:
- Migration: `alter table study_notes add column if not exists parent_id text references study_notes(id)` and
  `create index if not exists study_notes_parent_idx on study_notes (parent_id)`; the same two statements are appended
  to `NOTE_SCHEMA_STATEMENTS`. Existing rows get null: every old note is a main topic with its title, course, text,
  versions and parts untouched (the fingerprint stays title and text, so nothing is set up again). The reference has
  no `on delete` action, so the database itself refuses to leave a sub topic without its main topic.
- Wire: list `{ notes: [{ id, title, course, parentId }] }`; one note `{ note: { id, title, course, text, parentId } }`;
  `POST { note: { title, course, text }, parentId?: string | null }`. In this slice `PUT` keeps the stored link and a
  body that carries `parentId` on `PUT` is `400 invalid` (the move slice opens it). A `TopicProblem` is `409 { error }`;
  `400 invalid`, `404 not-found` and `503 unavailable` are as today.
- Course: a note saved under a main topic is stored with the main topic's course whatever course was sent, by the
  insert and update statements (so a history restore of a sub topic also keeps its main topic's course). The form shows
  the chosen main topic's course read-only and still sends it, so `checkNote` passes unchanged.
- Delete in this slice: a note that holds sub topics is not deleted (`409 has-sub-topics`; the panel shows its existing
  delete-failure text). The delete slice replaces this with the confirmed delete.
- `useNotesList` replaces the load effect of `NotesEditor.tsx`; the failed state shows `NOTE_MESSAGES.loadFailed` with
  a Try again button that calls `reload()`. After a save the editor patches the list as today, with `parentId`.
- The main-topic choice is shown on the add form; on the edit form of a sub topic it shows the main topic disabled (the
  move slice enables it). The form keeps every typed value, and the chosen main topic, on a refused or failed save;
  a `NoteTopicError` shows `TOPIC_MESSAGES[problem]`, any other failure `NOTE_MESSAGES.saveFailed`.
- `NoteList.tsx` keeps its course groups, search states and confirm; sub topics sit in a nested `<ul>` labelled
  "Sub topics of <title>" under their main topic's row. Every new style goes in `notes.module.css` with the tokens of
  `globals.css`; at 375 px the nested rows indent by a small fixed step and wrap long titles.
- Ask, study and summary are not changed; the slice's e2e shows a sub topic answering a question and listed as a source.

### move-note-sub-topics
Adds:
Changes:
- `src/lib/admin/noteTopics.ts`
- `src/lib/server/historySql.ts`
- `src/lib/server/noteDatabase.ts`
- `src/lib/server/noteStore.ts`
- `src/app/api/admin/study-notes/route.ts`
- `src/lib/admin/notesClient.ts`
- `src/app/components/admin/NotesEditor.tsx`
- `src/app/components/admin/NoteForm.tsx`
- `src/app/components/admin/NoteTopicChoice.tsx`
- `src/app/components/admin/notes.module.css`
- `CLAUDE.md`
Uses: `placementProblem` (codes `parent-not-found`, `has-sub-topics`, `sub-topic-limit`), `topicChoices`,
`TOPIC_MESSAGES`, `NoteTopicError`, `useNotesList` (`reload`), the note write statements, the two-level placement
extension point.

Notes for the spec writer:
- `PUT { note, parentId }` now moves: `parentId` absent keeps the link, null makes the note a main topic (it keeps its
  course), an id puts it under that main topic (it takes that main topic's course). The check runs in the update's
  transaction, so a main topic deleted in another tab is `parent-not-found` and nothing changes.
- The course follow-through lives in `NOTE_UPDATE_VERSIONED_SQL` (and its stand-in twin): when a main topic's course
  changes, its sub topics' `course` is set to it in the same statement, with no version row and no `saved_at` change
  for them; all or nothing. The moved note's own save adds a version only by the existing rule (its stored title,
  course or text changed), and every earlier version stays.
- `NoteTopicChoice` is enabled on the edit form; for a note that holds sub topics it is disabled with
  `TOPIC_MESSAGES["has-sub-topics"]` shown under it (wrapping at 375 px). The server refuses the same with 409.
- After a save that moved a note or changed a main topic's course, the editor calls `reload()` of `useNotesList` so the
  list shows the sub topics' new course and place; a failed save leaves the list as it was and the form as typed.

### delete-main-topic-with-sub-topics
Adds:
Changes:
- `src/lib/admin/noteTopics.ts`
- `src/lib/server/historySql.ts`
- `src/lib/server/noteDatabase.ts`
- `src/lib/server/noteStore.ts`
- `src/app/api/admin/study-notes/route.ts`
- `src/lib/admin/notesClient.ts`
- `src/app/components/admin/NotesEditor.tsx`
- `src/app/components/admin/NoteList.tsx`
- `CLAUDE.md`
Uses: `subTopicCountText`, `deleteTopicQuestion`, `subTopicsOf`, `topicTree`, `TOPIC_MESSAGES` (adds
`sub-topics-changed`), `NoteTopicError`, `useNotesList` (`reload`), the note write statements, the note topic problems
extension point.

Notes for the spec writer:
- `DELETE ?id=<id>&subTopics=<n>` (`n` absent is 0): in one transaction the server counts the note's sub topics; when
  the count is `n` it deletes the note and its sub topics, with every one's saved versions (one versioned delete
  statement in `historySql.ts`) and, by the existing `on delete cascade` of `study_note_parts`, their searchable parts;
  otherwise it deletes nothing and answers `409 sub-topics-changed`. This replaces the `has-sub-topics` refusal of the
  delete in slice 1. A sub topic's own delete (it holds none, `n` 0) is unchanged and never touches its main topic.
- The count shown is `subTopicsOf(notes, id).length` of the loaded list, read when the question opens and sent with
  the confirm. On `sub-topics-changed` the editor shows `TOPIC_MESSAGES["sub-topics-changed"](title)` and calls
  `reload()`; on any other failure it shows `NOTE_MESSAGES.deleteFailed` and the list stays.
- The question is `deleteTopicQuestion(title, n)` in the existing confirm of the shared row in `NoteList.tsx`; with no
  sub topics it is today's text.

### assistant-names-main-topic
Adds:
Changes:
- `src/lib/admin/assistantNotes.ts`
- `src/lib/admin/assistantNoteApprove.ts`
- `src/lib/admin/assistantClient.ts`
- `src/app/components/admin/AssistantNoteCards.tsx`
- `src/lib/server/answer.ts`
- `CLAUDE.md`
Uses: `mainTopicsOf`, `placementProblem`, `SUB_TOPIC_LIMIT`, `TOPIC_MESSAGES` (`parent-not-found` on Approve),
`NoteTopicError`, `pickFrom` and `findTarget` (existing, `assistantQuestion.ts` and `assistantReader.ts`), the
assistant reply families and message reasons extension points (existing rows), the two-level placement extension point.

Notes for the spec writer:
- The model's note kinds gain one optional key each, a typed `mainTopic` (string or null): `note-add` and, in `set`,
  `note-edit`. The instruction text in `answer.ts` names it; it copies the owner's words only, and `proposalTyped`
  checks it was typed. No stored title, course or link is added to the model's message.
- The main topic is found on the server by `findTarget` over `mainTopicsOf(notes)` (filtered by a typed course when
  one was named), through `pickFrom`, so a position or distinguishing-word reply and the three-questions rule work as
  for a note's title. A name that matches only a sub topic, or nothing, is one `ask` question naming at most 10 main
  topics (most recently changed first, labelled with their course) or saying there is no main topic yet; several are
  the `ambiguous` question that tells them apart by course. Both are built on the server.
- `NoteAddProposal` gains `mainTopic: { id, title, course } | null` and the content's course is the main topic's;
  `NoteEditProposal` gains `move: { before: { id, title } | null; after: { id, title } } | null`. A placement that
  `placementProblem` refuses (`has-sub-topics`, `sub-topic-limit`) is a marked problem on the card and Approve is off;
  the card's own sentence for `has-sub-topics` is "A main topic that holds sub topics cannot be placed under another
  main topic" in `NOTE_ASSISTANT_MESSAGES`. Naming no main topic leaves the link as it is (`PUT` without `parentId`).
- `approveNoteAdd(content, parentId)` and `approveNoteEdit` send the link through `notesClient`; a `NoteTopicError`
  `parent-not-found` on Approve says the main topic no longer exists, saves nothing and leaves the card open. The
  browser guard in `assistantClient.ts` accepts the new keys.

## Decisions

- [auto] The link is a `parentId` beside `NoteContent`, not a field of it, so versions, `sameNote` and the search
  fingerprint are unchanged and a restore never moves a note.
- [auto] Every topic refusal is HTTP 409 with its code; `400 invalid` keeps meaning a malformed body.
- [auto] The placement check runs inside the database write (and the stand-in's write queue), not only in the browser,
  so two tabs cannot pass the limit or nest under a just-deleted main topic.
- [auto] A sub topic's course is set by the update statement from its main topic for every writer, including the
  history restore; the course follow-through writes no version for the sub topics it changes.
- [auto] Before the delete slice, a note that holds sub topics cannot be deleted (409 `has-sub-topics`), so no slice
  boundary can lose a sub topic.
- [auto] The notes load moves into `useNotesList` with a Try again, because the existing load had no retry and the move
  and delete slices need a guarded reload.
