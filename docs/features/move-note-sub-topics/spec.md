# Move Note Sub Topics — Feature Specification

> Story: [story.md](story.md). Impact: [impact.md](impact.md). Design: [study-note-subtopics-design.md](../../requirements/study-note-subtopics-design.md) (slice `move-note-sub-topics`).
> Version 3 · 2026-12-20

## 1. Scenarios

| Scenario (story.md) | Test rows |
| --- | --- |
| Owner moves a sub topic under another main topic | E2E-01, E2E-02, E2E-13, E2E-14 |
| Owner makes a sub topic a main topic of its own | E2E-03, E2E-04 |
| Changing a main topic's course changes it on its sub topics | E2E-05, E2E-06 |
| A main topic that holds sub topics cannot be placed under another main topic | E2E-07, E2E-08 |
| A main topic that already holds 50 sub topics refuses another | E2E-09, E2E-10 |
| A move that fails to save keeps the sub topic where it was | E2E-11 |
| Owner moves a sub topic under a main topic that was deleted in the meantime | E2E-12 |

Rows not tied to one scenario (assumptions 2, 3, 10, 12): E2E-15 (375 px, both themes), E2E-16 (owner only), E2E-17 (a main topic without sub topics can be moved), E2E-18 (a restore keeps a main topic's course on its sub topics, D6).

## 2. Decisions

The story's assumptions 1–12 and the design's Decisions bind this slice; they are cited, not copied. Assumptions 10 and 12 are `[human: intent §5]`.

- D1 — The Main topic choice is shown on every edit form (main or sub topic) and enabled, except for a main topic that holds sub topics, where it is disabled with `TOPIC_MESSAGES["has-sub-topics"]` under it. This replaces add-note-sub-topics D1 (no choice on a main topic's form, disabled on a sub topic's): the newer story wins, and the two assertions of `e2e/add-note-sub-topics.spec.ts` that say so (E2E-06, E2E-19) are amended. [auto]
- D2 — `PUT` accepts a top-level `parentId` beside `note`: absent keeps the link, null makes a main topic, a string matching `LIST_ID_PATTERN` is the target; any other type or a malformed string is 400 `invalid` (replaces add-note-sub-topics D5). [auto]
- D3 — The editor sends `parentId` on a `PUT` only when the chosen main topic differs from the one the note was opened with, so a plain edit never re-checks the placement. [auto]
- D4 — A save that moves a note and leaves its title and text as stored adds no saved version and keeps every earlier one (story: versions unchanged); a move that also changes title or text adds one version by the existing rule. The course taken from the new main topic is not by itself a version. [auto]
- D5 — A note moved to no main topic keeps the course it had; when `parentId` is present the server ignores the body's `course` (the course comes from the new main topic, or the note's own for null), and when absent the body's course applies as today. The form restores the course shown when the note was opened (not the course of the main topic chosen meanwhile). [auto]
- D6 — When a main topic's course changes, its sub topics' course is set to it in the same statement, with no saved version and no `saved_at` change for them; this holds for every writer of a note, a history restore of a main topic included. [auto]
- D7 — After a save that moved a note or changed a main topic's course, and after a restore that changed a main topic's course, the editor calls `reload()` of `useNotesList`; a failed reload shows the existing load failure with Try again. [auto]
- D8 — Order in `NoteService.update`: id pattern, title/text shape, note lookup (unknown id is 404 `not-found` whatever `parentId` holds), then `parentId` type and pattern (400 `invalid`), then placement (409). A bad note body is 400 even for an unknown id. [auto]

## 3. Contract

### Routes (`/api/admin/study-notes/`, owner check first, as today)
- `PUT ?id=` body `{ note: { title, course, text }, parentId?: string | null }`. Absent `parentId`: the link and the placement checks are untouched. `null`: the note becomes a main topic and keeps the course it has. An id: the note goes under that main topic and takes its course. A `TopicProblem` is `409 { error: <code> }` and nothing is written; `400 invalid`, `404 not-found`, `503 unavailable`, 401, 403 as today. Answer 200 `{ updated: true }`.
- `PUT` of a main topic with a new course sets the same course on all its sub topics in the same write; a failure leaves all as they were.
- `POST`, `GET`, `DELETE` unchanged.

### Data
- No new column, table or migration. `NoteContent`, a saved version's three keys, `sameNote` and the search fingerprint are unchanged (design B3); a move writes no version row for a sub topic whose course only followed.
- `NoteService.update(id, body)` answers `"updated" | "not-found" | "invalid" | { problem: TopicProblem }`; the route turns a problem into 409 as it does for `add` and `remove`.

### Shared pieces
- `updateNoteRecord` of `src/lib/server/noteDatabase.ts` gains overloads: `(record: StoredNote): Promise<boolean>` (as today, used unchanged by `historyStore.ts`; keeps the link) and `(record: StoredNote, placement: { parentId: string | null }): Promise<boolean | TopicProblem>`. With a placement it reads the rows under the existing lock (`topicRowsIn`; stand-in: inside `serialiseNoteWrite`), returns `false` for an unknown note, runs `placementProblem({ noteId, parentId, rows })` and writes only when it is null. The versioned update SQL (`NOTE_UPDATE_VERSIONED_SQL`, with its stand-in twin) sets `parent_id` only when told to, takes the new main topic's course (or the note's own course for a main topic), copies a main topic's course to its sub topics (D6) and follows D4. Every other `parent_id` statement stays in the three files of design B2.
- `NoteStore.update(id, content, parentId?)` in `src/lib/admin/notesClient.ts` (`NotesStore.update` type gains `parentId?: string | null`): sends `parentId` only when given; a 409 whose `error` passes `isTopicProblem` throws `NoteTopicError` (already in `send`). `assistantNoteApprove.ts` calls `update(id, content)` and is unchanged.
- Reuse, no second copy: `placementProblem`, `topicChoices`, `TOPIC_MESSAGES`, `NoteTopicChoice.tsx` (gains an optional `reason?: string` prop, shown under the select with `role="note"`, wrapping), `useNotesList().reload`, `changeParent` of `NotesEditor.tsx`.
- `NoteForm.tsx` shows `NoteTopicChoice` on every edit form and on the add form (it is `disabled` while busy, and for a note that holds sub topics `subTopicsOf(notes, id).length > 0`, with `reason = TOPIC_MESSAGES["has-sub-topics"](title)`). `NoteSubTopics` still shows on a main topic's form.

### Visible text
No new sentence. Used: `TOPIC_MESSAGES["parent-not-found"]` "That main topic no longer exists. Choose another."; `["sub-topic-limit"]` "A main topic can hold at most 50 sub topics."; `["has-sub-topics"]` "This topic holds sub topics, so it cannot be a sub topic itself. Move or delete them first."; `NOTE_MESSAGES.saved` "Note saved"; `NOTE_MESSAGES.saveFailed` "The note could not be saved. Try again, and check that you are signed in as the owner."

### Must not
No new route, table, dependency, setting or migration (B7, B8). `parentId`/`parent_id` appears in none of the modules of design B1; `parent_id` only in `noteSql.ts`, `historySql.ts`, `noteDatabase.ts` (B2); no `parent` in a `jsonb_build_object(` argument list (B3); the limit and level texts stay in `noteTopics.ts` (B4). Client work: no moving or rebuilding of DOM by hand, no patching of browser globals, no module-level mutable state; state lives in React (`NotesEditor` holds `parentId` beside `fields`). No drag and drop. `historyStore.ts` is not changed. The wording of CLAUDE.md is amended in Step 3 only.

## 4. Test rows

All rows are in `e2e/move-note-sub-topics.spec.ts` (helpers as in `e2e/add-note-sub-topics.spec.ts`: seed through the owner's authenticated `POST`, drive the panel's Knowledge base). Viewport 1280 wide unless said. Notes: main "Networking"/"CS101" with sub "TCP" (text "Segments carry ports."); main "Databases"/"DB201".

| ID | Scenario | Method | Start | Action | Expected |
| --- | --- | --- | --- | --- | --- |
| E2E-01 | Owner moves a sub topic under another main topic | e2e | Networking has TCP; Databases has sub "Index" | Open TCP; Main topic → "Databases (DB201)"; Course input read-only "DB201"; Save | Notice "Note saved"; list label "Sub topics of Databases" holds "Index" then "TCP" (title order); "Sub topics of Networking" is absent; reopened TCP shows Title "TCP", Text "Segments carry ports.", Course "DB201", Main topic selected "Databases (DB201)" |
| E2E-02 | Owner moves a sub topic under another main topic | e2e | As E2E-01; TCP has 2 saved versions and was set up for searching (searching route, as `e2e/notes-searchable-by-meaning.spec.ts`) | `PUT` TCP with its stored title, course and text and `parentId` = Databases; read `GET ?id=`, history, searching states | 200; `parentId` = Databases, course "DB201", title and text as before; version ids and count identical to before the `PUT`; TCP still searchable |
| E2E-03 | Owner makes a sub topic a main topic of its own | e2e | Networking has TCP | Open TCP; Main topic → "None — this is a main topic"; Save | Notice "Note saved"; TCP is a top row of the CS101 group with no "Sub topics of TCP" list; "Sub topics of Networking" is absent; reopened TCP shows Course "CS101", editable, and no sub topics ("No sub topics yet") |
| E2E-04 | Owner makes a sub topic a main topic of its own | e2e | Networking/CS101 has TCP | `PUT` TCP with `parentId` absent; then with `parentId` null | First: 200, `parentId` still Networking's id. Second: 200, `parentId` null, course "CS101", versions as before |
| E2E-05 | Changing a main topic's course changes it on its sub topics | e2e | Networking/CS101 with TCP and DNS; each has 1 saved version | `PUT` Networking with course "CS202" | 200; `GET` Networking, TCP, DNS each course "CS202"; TCP and DNS version lists unchanged (count 1); Networking gains one version; the list shows each sub topic under "Sub topics of Networking" |
| E2E-06 | Changing a main topic's course changes it on its sub topics | e2e | As E2E-05, panel open | Open Networking; Course → "CS202"; Save | List has a group "CS202" holding Networking with TCP and DNS beneath it and no group "CS101" |
| E2E-07 | A main topic that holds sub topics cannot be placed… | e2e | Networking holds TCP; Databases exists | Open Networking | Main topic select is disabled; text "This topic holds sub topics, so it cannot be a sub topic itself. Move or delete them first." is visible under it; Save still works for a title edit |
| E2E-08 | A main topic that holds sub topics cannot be placed… | e2e | Networking holds TCP; Databases holds sub "Index" | `PUT` Networking with `parentId` = Databases; `PUT` TCP with `parentId` = Index's id; `PUT` TCP with `parentId` = TCP's own id; `PUT` TCP with `parentId` = a well-formed unknown id; `PUT` TCP with `parentId` 5; `PUT` an unknown well-formed note id with `parentId` 5 | 409 `has-sub-topics`; 409 `parent-not-found`; 409 `parent-not-found`; 409 `parent-not-found`; 400 `invalid`; 404 `not-found`; list unchanged afterwards |
| E2E-09 | A main topic that already holds 50… | e2e | Networking holds 50 subs "Sub 0".."Sub 49"; Databases holds "Index" | `PUT` Index with `parentId` = Networking; then `PUT` "Sub 0" with `parentId` = Networking and a new title | 409 `sub-topic-limit`, Index still under Databases and Networking still 50; the second answers 200 (never refused by the limit) |
| E2E-10 | A main topic that already holds 50… | e2e | As E2E-09, panel open | Open Index; Main topic → "Networking (CS101)"; Save | Text "A main topic can hold at most 50 sub topics." shown; main topic still "Networking (CS101)" in the form; list still shows Index under "Sub topics of Databases" |
| E2E-11 | A move that fails to save keeps the sub topic where it was | e2e | Networking has TCP; Databases exists; `page.route` on `PUT /api/admin/study-notes/` fulfils 503 | Open TCP; Main topic → Databases; Save | `NOTE_MESSAGES.saveFailed` shown; select still "Databases (DB201)"; after Cancel and accepting the existing leave-confirm dialog the list shows TCP under "Sub topics of Networking" |
| E2E-12 | Owner moves a sub topic under a main topic that was deleted… | e2e | Panel open, TCP's form has Databases chosen; Databases (no subs) then deleted by `DELETE` | Save | Text "That main topic no longer exists. Choose another." shown; `GET ?id=` TCP has `parentId` = Networking's id and course "CS101" |
| E2E-13 | Owner moves a sub topic under another main topic | e2e | TCP (2 versions) moved to Databases by `PUT` | Restore its older version through the history route; `GET ?id=` | Restored; `parentId` still Databases, course "DB201" |
| E2E-14 | Owner moves a sub topic under another main topic | e2e | As E2E-01 data | `PUT` TCP with `parentId` = Databases and text "Segments carry ports and flags." | 200; version count is the earlier count plus 1; the newest version's keys are exactly `title`, `course`, `text`; every earlier version id still listed |
| E2E-15 | (assumptions 10, 12) | e2e | Width 375; Networking holds TCP; light then dark theme | Open Networking | In both themes `documentElement.scrollWidth <= clientWidth`; the reason text's bounding box lies inside the viewport and its height is greater than 1.5 × its computed line-height (wrapped) |
| E2E-16 | (assumption 10) | e2e | Networking has TCP; Databases exists | Signed-out, then other-account `PUT` TCP with `parentId` = Databases | 401, then 403; TCP's `parentId` is unchanged. Titled `[guard]` |
| E2E-17 | (assumptions 2, 3) | e2e | Networking, Databases and sub TCP (Databases has none) | Open Databases; read the Main topic options; choose "Networking (CS101)"; Save | Select enabled, options are "None — this is a main topic" and "Networking (CS101)" (no "Databases", no "TCP"); after Save Databases is listed under "Sub topics of Networking", with Course "CS101" |
| E2E-18 | (D6) | e2e | Networking/CS101 holds TCP; Networking has 2 saved versions, the older with course "CS101", the newer "CS202" (TCP then "CS202") | Restore Networking's older version through the history route; `GET ?id=` Networking and TCP | Both course "CS101"; TCP's version count unchanged |

## 8. Steps

### Step 1 — The server moves a note and carries a main topic's course to its sub topics

- **Tests:** E2E-02, E2E-04, E2E-05, E2E-08, E2E-09, E2E-13, E2E-14, E2E-16, E2E-18
- **Depends on:** none
- **Files:**
  - change `src/lib/server/historySql.ts`
  - change `src/lib/server/noteDatabase.ts`
  - change `src/lib/server/noteStore.ts`
  - change `src/app/api/admin/study-notes/route.ts`
  - change `src/lib/admin/notesClient.ts`
  - add `e2e/move-note-sub-topics.spec.ts`
- **Risk:** high — a stored-data rule (levels, limit, course follow-through, versions never holding the link) run inside the write.
- **Verify:**
  - `npx playwright test e2e/move-note-sub-topics.spec.ts -g "E2E-02|E2E-04|E2E-05|E2E-08|E2E-09|E2E-13|E2E-14|E2E-16|E2E-18"` → 9 passed (E2E-16 is `[guard]` and passes already)
  - `npx playwright test e2e/study-note-subtopics-design.spec.ts e2e/add-note-sub-topics.spec.ts e2e/study-note-history.spec.ts e2e/study-notes-by-course.spec.ts e2e/assistant-writes-study-notes.spec.ts --workers=1` → all passed
- **Stop-if:** `historyStore.ts` needs a change to compile, or a `PUT` that carries `parentId` is refused before the service by a check outside `noteStore.ts`.
- **Notes:** one transaction does the placement check and the versioned update (`clientFor(setting).begin`, as `insertNoteRecord` does); the stand-in twin does the same inside `serialiseNoteWrite`. The SQL change is one statement with a move flag and a target parameter; the course follow-through is a data-modifying CTE that updates the sub topics' `course` only, never `saved_at`, and the version insert is skipped for a move that leaves title and text as stored (D4). The `NotesStore.update` type change must keep `assistantNoteApprove.ts` compiling unchanged.

### Step 2 — Pick a place, move and refuse in the note form

- **Tests:** E2E-01, E2E-03, E2E-06, E2E-07, E2E-10, E2E-11, E2E-12, E2E-15, E2E-17
- **Depends on:** Step 1
- **Files:**
  - change `src/app/components/admin/NoteTopicChoice.tsx`
  - change `src/app/components/admin/NoteForm.tsx`
  - change `src/app/components/admin/NotesEditor.tsx`
  - change `src/app/components/admin/notes.module.css`
  - change `e2e/add-note-sub-topics.spec.ts`
  - change `e2e/move-note-sub-topics.spec.ts`
- **Risk:** low — client state over rules Step 1 enforces.
- **Verify:**
  - `npx playwright test e2e/move-note-sub-topics.spec.ts -g "E2E-01|E2E-03|E2E-06|E2E-07|E2E-10|E2E-11|E2E-12|E2E-15|E2E-17"` → 9 passed
  - `npx playwright test e2e/move-note-sub-topics.spec.ts e2e/add-note-sub-topics.spec.ts e2e/study-notes-by-course.spec.ts e2e/study-note-history.spec.ts e2e/notes-searchable-by-meaning.spec.ts e2e/assistant-writes-study-notes.spec.ts --workers=1` → all passed
- **Stop-if:** `grep -n "store.list" src/app/components/admin/NotesEditor.tsx` finds a call outside `useNotesList`.
- **Notes:** the two older assertions that this story replaces are amended by the test author in `e2e/add-note-sub-topics.spec.ts`: E2E-06's `mainSelect(page)).toHaveCount(0)` on an opened main topic becomes "the select is visible and enabled", and E2E-19's `mainSelect(page)).toBeDisabled()` on an opened sub topic becomes "enabled with the main topic selected" (D1); no other assertion changes. In `NotesEditor.tsx`: set the course restored by "None" from the content the note was opened with (D5, `typedCourseRef` initialised on open); in `save`, for an edit run `placementProblem({ noteId: view.id, parentId, rows: notes })` only when `parentId` differs from `view.openedParent` and show `TOPIC_MESSAGES[problem]` without a request, then call `store.update(view.id, content, parentId)` passing `parentId` only in that case (D3); the list patch uses the selected `parentId`, not the old link; then `reload()` after a move or a main topic's course change, and after a restore that changed a main topic's course (D7). On a refused or failed save the form, the selected main topic and the list stay as they were. A late answer of an older list read is ignored by the hook already. Styles use `globals.css` tokens only; the reason text wraps at 375 px.

### Step 3 — Standing document

- **Tests:** none (documentation only)
- **Depends on:** Step 2
- **Files:**
  - change `CLAUDE.md`
- **Risk:** low — wording only.
- **Verify:** `npx playwright test e2e/repo-policy.spec.ts` → all passed
- **Stop-if:** none
- **Notes:** in the `/api/admin/study-notes/` row replace "(`parentId` on POST only, a PUT body carrying it is 400 `invalid`)" with: `parentId` on POST places a new note, and on PUT moves it (absent keeps the link, null makes a main topic, an id puts it under that main topic, taking its course); and add that changing a main topic's course sets it on its sub topics in the same write without a saved version. Keep the Content storage sentence's other facts (never in a saved version, search, Ask or Publish).

## Version history

| Version | Date | Change |
| --- | --- | --- |
| 1 | 2026-12-20 | First write |
| 2 | 2026-12-20 | Step 2 heading reworded to clear the WORDS lint; no rule or Step changed |
| 3 | 2026-12-20 | Review notes: update order (D8), course ignored with parentId (D5), literal probes, restore row E2E-18 |
