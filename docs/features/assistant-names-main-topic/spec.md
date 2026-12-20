# Assistant Names A Main Topic For A Note — Feature Specification

> Story: [story.md](story.md). Impact: [impact.md](impact.md). Design: [study-note-subtopics-design.md](../../requirements/study-note-subtopics-design.md) (slice `assistant-names-main-topic`).
> Version 4 · 2026-12-20

## 1. Scenarios

| Scenario (story.md) | Test rows |
| --- | --- |
| Owner asks for a new note under a named main topic and approves it | E2E-01, E2E-02, E2E-16 |
| Owner names a main topic that matches no note and is asked which one | E2E-03, E2E-04, E2E-05, E2E-17 |
| Owner names a main topic that fits two main topics and is asked which one | E2E-06, E2E-07 |
| Owner asks to move an existing note under another main topic | E2E-08, E2E-18, E2E-25 |
| Owner asks to put a main topic that already holds sub topics under another main topic | E2E-09, E2E-19, E2E-10, E2E-20 |
| The main topic is deleted after the proposal and before Approve | E2E-21, E2E-22 |
| Stored titles are never sent when a main topic is named | E2E-13 |

Rows not tied to one scenario: E2E-11, E2E-23, E2E-24 (the delete carry-over), E2E-12, E2E-14, E2E-15 (guards), E2E-26 (375 px, both themes; story assumption 10).

## 2. Decisions

The story's assumptions 1–11 and the design's Decisions bind this slice; they are cited, not copied. Assumption 11 is `[human: intent §5]`.

- D1 — The model's note kinds gain one optional key: `mainTopic` (string or null) on `note-add`, and `set.mainTopic` (string or null) on `note-edit`. Null, absent and blank all mean "no main topic named". [auto]
- D2 — `mainTopic` must be typed: it goes through `typedChecks(...).named` like a title, so a main topic the owner did not write makes the reply the existing unclear answer. Its text is also in `textsOf` for the emoji check. [auto]
- D3 — The main topic is found over `mainTopicsOf(notes)` (never a sub topic) minus the note being edited, by `findTarget` and `pickFrom` as a note title is. A typed course (`course` of an add, `set.course` of an edit; compared trimmed and ignoring capitals, as `findTarget` compares `targetCourse`) only breaks a tie: when several main topics match and the typed course narrows them to one, that one is taken; otherwise the several stay. A typed course never hides a unique match, so a disagreeing course is shown as the main topic's (assumption 4). With a move, `set.course` is ignored: `after.course` is the main topic's course. [auto]
- D4 — No match, or a match only among sub topics, is one `ask` question naming at most the 10 most recently changed main topics (the order `readNotesForAssistant` returns), each labelled `"Title" (Course)`; several matching main topics are the `ambiguous` question (labels sorted by course then title, as notes are). With no main topic at all the `ask` text says so. All three are built on the server. A pick reply resolves an `ambiguous` question through the existing `replayPick` (private to `src/lib/server/assistantStore.ts`, unchanged; it re-runs `buildReply` with a `PickState` and needs the reply's reason to be `ambiguous`, so the `many` result of the main-topic step calls `pickFrom(found, state)` with the `PickState` `buildReply` already receives) with no request to Anthropic; an `ask` question is answered by the owner's next message going to the model with the earlier turns. [auto]
- D5 — One `PickState` serves one question: a note-edit finds its target first; the main-topic step receives the state only when the target step was not a `many` result, so a pick is never applied to the wrong question. [auto]
- D6 — A note-add under a main topic takes that main topic's course and skips the course question; the course question still applies when no main topic is named (assumption 5). When a main topic is named but unresolved, its question comes before the course, title and text checks. [auto]
- D7 — A note-edit moves only when a main topic is named and it differs from the note's present link (`parentId` of the summary); naming the present main topic is no move. A move sets `after.course` to the main topic's course. Naming no main topic never sends `parentId` (assumption 6). With nothing else changed and no move the reply is the existing `nothing` message. [auto]
- D8 — Placement is judged once, by `placementProblem` over the rows `{ id, parentId }` of the notes read for the request (an add: `noteId` null and `parentId` the main topic's id; an edit: `noteId` the edited note's id and `parentId` the new main topic's id); a refusal (`has-sub-topics`, `sub-topic-limit`) is carried as `placement` on the proposal, shown on the card as a marked line, and turns Approve off. The server's own check in the write stays the only authority. [auto]
- D9 — Wire back-compat: `mainTopic` (add), `move` (edit), `placement` and `subTopics` (delete) are present only when they apply, so every earlier reply keeps its exact shape and the older specs need no change. The browser guards accept them as optional keys. [auto]
- D10 — On Approve a `NoteTopicError` `parent-not-found` from the save is the outcome `parent-gone`: nothing is saved, the chat line says so, and the card stays open and settles nothing (as `notSaved` does). A move's `before` is shown for information and is not compared on Approve; the server re-checks placement. [auto]
- D11 — Carry-over from `delete-main-topic-with-sub-topics`: the note-delete proposal carries `subTopics`, the number of sub topics of the note among the notes read for the request, when it is above 0. The card's question is `deleteTopicQuestion(title, n)` and the confirmed delete sends that `n` through `notes.remove(id, n)`. A 409 `sub-topics-changed` is the existing `changedDelete` outcome (nothing deleted, card settles stale). This supersedes the "assistant slice covers it" note of that slice's impact and silently cascades nothing: the count is shown before and enforced by the server. [auto]
- D12 — A "Suggested" mark is never put on the main topic; suggestions for title and text are unchanged. The model's message gets no stored title, course or link (the instruction text only names the new key). [auto]
- D13 — Nothing in Ask, study, summary, searching or the notes routes changes (design B1, B7, B8); no route, table, migration, setting or dependency is added. [auto]

## 3. Contract

### Data
- `NoteAddProposal` (in `src/lib/admin/assistantNotes.ts`) gains optional `mainTopic: { id: string; title: string; course: string }` and `placement: "sub-topic-limit"`; its `content.course` is the main topic's course. `NoteEditProposal` gains optional `move: { before: { id: string; title: string } | null; after: { id: string; title: string } }` and `placement: "has-sub-topics" | "sub-topic-limit"`. `NoteDeletion` gains optional `subTopics: number` (above 0). Each is present only when it applies (D9).
- Wire keys of a note reply (unchanged, as `assistantClient.ts` guards them): `note-add` carries its proposal under `proposal`, `note-edit` under `edit`, `note-delete` under `deletion`. Every row below that names `before`, `after`, `move`, `placement`, `content`, `mainTopic` or `subTopics` reads it inside that key.
- Model reply: `note-add` `{ …, "mainTopic": string|null }`; `note-edit` `{ …, "set": { …, "mainTopic": string|null } }`.
- Approve outcomes (in `assistantNoteApprove.ts`; `assistantApproveCore.ts` stays unchanged: the section's own adapter closes over `mainTopic?.id`, `move?.after.id` and `deletion.subTopics`, remembers the `NoteTopicError` its store call threw and maps it after the core returns: `parent-not-found` on an add or edit the core called `not-saved` becomes `parent-gone`, `sub-topics-changed` on a delete the core called `not-deleted` becomes `changed`; the section's result types add `parent-gone`): `approveNoteAdd` and `approveNoteEdit` also answer `{ ok: false, kind: "parent-gone" }`; `approveNoteEdit` calls `notes.update(id, after, move.after.id)` only when the proposal has a `move`, otherwise `update(id, after)` with no third argument; `approveNoteAdd` calls `notes.add(content, mainTopic?.id)`; `confirmNoteDelete` calls `notes.remove(id, deletion.subTopics)` and answers `{ ok: false, kind: "changed" }` for a `NoteTopicError` `sub-topics-changed`.

### Shared pieces
- Reuse, never re-state: `mainTopicsOf`, `placementProblem`, `SUB_TOPIC_LIMIT`, `TOPIC_MESSAGES`, `deleteTopicQuestion` (`src/lib/admin/noteTopics.ts`); `NoteTopicError` (`notesClient.ts`); `findTarget` (`assistantReader.ts`); `pickFrom` (`assistantQuestion.ts`); `which` (`assistantText.ts`); `Changed`, `Field`, `Line`, `changeOutcome`, `ChangeCardSpec.approveOff` and `confirm` (`AssistantCardParts.tsx`). The which-one question is `NOTE_ASSISTANT_MESSAGES.mainTopics(labels)` built with `whichText("main topic", labels, false)`; no second list formatter.
- `assistantNotes.ts` imports `./noteTopics` and nothing from `@/lib/server/`; it keeps `NoteSummary.parentId` from `readNotesForAssistant` (already answered). `answer.ts` changes the instruction text only.

### Visible text (exact)
- Question, several (`ambiguous`): `Which main topic do you mean: "Networking basics" (CCNA) or "Networking basics" (Security)? Nothing was changed.`
- Question, none or sub-topic only (`ask`): same form with the up-to-10 labels, for one main topic `Which main topic do you mean: "Networking" (CCNA)? Nothing was changed.`
- Question, no main topic exists (`ask`): `You have no main topic yet, so a note cannot be placed under one. Nothing was changed.`
- Add card: label `Proposed note`, title `Add the note "<title>" under "<course>"` (unchanged), fields Title, `Main topic` (the title, shown only with a main topic), Course, Text.
- Edit card with a move: field `Main topic` as `Changed` from `<old title>` (or `None (a main topic)`) to `<new title>`.
- Marked lines: `A main topic that holds sub topics cannot be placed under another main topic` (`has-sub-topics`, in `NOTE_ASSISTANT_MESSAGES.placement`); `A main topic can hold at most 50 sub topics.` for the limit (`TOPIC_MESSAGES["sub-topic-limit"]("")` yields exactly this). Approve is disabled while one shows.
- `NOTE_ASSISTANT_MESSAGES.parentGone`: `The main topic no longer exists. The note was not saved.`
- Delete card with sub topics: `deleteTopicQuestion(title, n)`, e.g. `Delete "Networking"? 3 sub topics will be deleted with it. This cannot be undone.`; with none the existing `deleteQuestion` text. Existing `changedDelete`, `deleted`, `notDeleted` unchanged.

### Must not
No new route, table, migration, setting, dependency or file under `src/` (design `Adds:` is empty). No `parentId` or `parent_id` in `answer.ts` or any B1 module (design B1, B2); the texts of design B4 stay in `noteTopics.ts`. The assistant never makes a sub topic a main topic, never names a main topic's sub topics, and never changes a course of a main topic. Client work: no moving or rebuilding of DOM by hand, no patching of browser globals, no module-level mutable state; the card state is React state in the existing card components.

## 4. Test rows

All rows are in `e2e/assistant-names-main-topic.spec.ts`, each test titled `E2E-NN: …`; helpers as in `e2e/assistant-writes-study-notes.spec.ts` (stand-in model through the `assistant-reply` marker, notes seeded by the owner's authenticated `POST` with `parentId`, `received.jsonl` for what the model was sent). Seed A unless said: main "Networking"/"CCNA" (seeded first), main "Databases"/"DB101" (seeded second). Route rows `POST /api/admin/assistant/` as the owner.

| ID | Scenario | Method | Start | Action | Expected |
| --- | --- | --- | --- | --- | --- |
| E2E-01 | New note under a named main topic | e2e | Seed A; model replies note-add `{title:"Subnet masks",course:null,text:"Subnet masks",mainTopic:"Networking",leftOut:[]}` | Instruction "Add a note on subnet masks under the Networking main topic" | 200 `note-add`; under `proposal`, `content` is `{title:"Subnet masks",course:"CCNA",text:"Subnet masks"}`; `mainTopic` is `{id:<Networking id>,title:"Networking",course:"CCNA"}`; no `placement`; `GET` of the notes still lists 2 notes |
| E2E-02 | New note under a named main topic | e2e | As E2E-01 with the reply's `course:"Security"` and the instruction ending "in course Security" | Post | `content.course` is "CCNA"; `mainTopic.course` is "CCNA" |
| E2E-03 | No match | e2e | Seed A; model replies note-add with `mainTopic:"Netwerking"`, instruction "Add a note on routing under the Netwerking main topic" | Post | 200 `{kind:"message",reason:"ask",text:'Which main topic do you mean: "Databases" (DB101) or "Networking" (CCNA)? Nothing was changed.'}`; the notes list unchanged (2) |
| E2E-04 | No match | e2e | Seed A plus sub topic "Routing" (course CCNA) under Networking; model replies `mainTopic:"Routing"` | Instruction "Add a note on ports under Routing" | `reason:"ask"`, text `Which main topic do you mean: "Databases" (DB101) or "Networking" (CCNA)? Nothing was changed.` (the sub topic is not listed) |
| E2E-05 | No match | e2e | No notes; model replies `mainTopic:"Networking"` | Instruction "Add a note on ports under Networking" | `reason:"ask"`, text `You have no main topic yet, so a note cannot be placed under one. Nothing was changed.` |
| E2E-06 | Fits two main topics | e2e | Main "Networking basics"/"Security" seeded, then main "Networking basics"/"CCNA"; model replies `mainTopic:"Networking basics"` | Instruction "Add a note on ports under Networking basics" | `reason:"ambiguous"`, text `Which main topic do you mean: "Networking basics" (CCNA) or "Networking basics" (Security)? Nothing was changed.` |
| E2E-07 | Fits two main topics | e2e | As E2E-06 | Post instruction "the Security one" with `turns` holding the first instruction and the model's reply text | 200 `note-add` with `mainTopic.course` "Security" and `content.course` "Security"; `received.jsonl` gained no entry for this request |
| E2E-08 | Move an existing note | e2e | Seed A (Databases first, then Networking); sub topic "Indexes" (text "Keys and pages") under Databases; model replies note-edit `{target:"Indexes",targetCourse:null,set:{mainTopic:"Networking"},append:null,leftOut:[]}` | Instruction "Move the Indexes note under Networking" | `note-edit`; under `edit`: `before` `{title:"Indexes",course:"DB101",text:"Keys and pages"}`, `after` the same with course "CCNA", `move` `{before:{id:<Databases id>,title:"Databases"},after:{id:<Networking id>,title:"Networking"}}`; no `placement`; `GET` Indexes still has `parentId` of Databases |
| E2E-09 | Main topic holding sub topics | e2e | Networking holds 3 subs; Databases; model replies note-edit `{target:"Networking",set:{mainTopic:"Databases"}}` | Instruction "Put the Networking note under Databases" | `note-edit`; under `edit`: `placement:"has-sub-topics"` and a `move` to Databases; `GET` Networking `parentId` null and 3 notes list it as parent |
| E2E-10 | Main topic holding sub topics | e2e | Databases holds 50 sub topics; model replies note-add `mainTopic:"Databases"`, title "Views" | Instruction "Add a note on views under Databases" | `note-add`; under `proposal`: `placement:"sub-topic-limit"`, `mainTopic.title` "Databases". A second request with Databases holding 49 has no `placement` |
| E2E-11 | (carry-over) | e2e | Networking holds 3 subs, Databases holds none; model replies note-delete for each | "Delete the Networking note"; "Delete the Databases note" | First `deletion` is `{entryId,before,subTopics:3}`; second has no `subTopics` key |
| E2E-12 | (D2) | e2e | Seed A; model replies `mainTopic:"Quantum"` | Instruction "Add a note on ports under Networking" | `{kind:"message",reason:"unclear",text:"The assistant could not prepare a note change from that. Nothing was changed. Try rewording it."}` |
| E2E-13 | Stored titles never sent | e2e | Seed A plus sub "Zebra cache" under Databases; `received.jsonl` cleared; model replies a valid `mainTopic:"Networking"` add | Instruction "Add a note on routing under Networking"; then E2E-03's misspelt request | Every received body, as text, contains none of "Databases", "Zebra", "CCNA", "DB101", `parentId`, `parent_id`; "Networking" occurs in it only inside the owner's instruction line |
| E2E-14 | [guard] | e2e | Seed A with a sub topic "Indexes" under Databases | Replies: note-add with no `mainTopic` and a course; note-edit changing the title of Indexes; note-delete of Databases (3 no subs) | `proposal` has no `mainTopic` and no `placement`; `edit` has no `move`/`placement`; `deletion` has no `subTopics`; all equal the pre-slice shapes. Titled `[guard]` |
| E2E-15 | [guard] | e2e | Seed A | The reply of E2E-01 sent signed out, then as another account | 401 `not-signed-in`, then 403 `not-allowed`; no model request logged. Titled `[guard]` |
| E2E-16 | New note under a named main topic | e2e | Panel open on Overview, Seed A, the reply of E2E-01 | Send the instruction; read the card; press Approve; open Knowledge base | Card "Proposed note" shows Main topic "Networking" and Course "CCNA"; before Approve the notes list has 2 notes; after, the list shows "Subnet masks" under "Sub topics of Networking" in the CCNA group and `GET` has `parentId` = Networking's id, course "CCNA" |
| E2E-17 | No match | e2e | Panel open, Seed A, the reply of E2E-03 | Send the instruction | Chat shows the exact text of E2E-03 and no button named "Approve" is present; notes list still 2 |
| E2E-18 | Move an existing note | e2e | Panel open, the setup of E2E-08 | Send; read the card; press Approve; open Knowledge base | Card shows Main topic changed from "Databases" to "Networking"; before Approve `GET` Indexes `parentId` is Databases'; after, Indexes is listed under "Sub topics of Networking", course "CCNA" |
| E2E-19 | Main topic holding sub topics | e2e | Panel open, the setup of E2E-09 | Send | Card shows `A main topic that holds sub topics cannot be placed under another main topic`; the Approve button is disabled; Networking still a main topic with 3 sub topics after pressing it |
| E2E-20 | Main topic holding sub topics | e2e | Panel open, the setup of E2E-10 | Send | Card shows `A main topic can hold at most 50 sub topics.`; Approve disabled |
| E2E-21 | Main topic deleted before Approve | e2e | Panel open, E2E-16 card shown; Networking then deleted by `DELETE` | Press Approve | Chat shows `The main topic no longer exists. The note was not saved.`; no note "Subnet masks" exists; the card is still pending and its Approve button enabled |
| E2E-22 | Main topic deleted before Approve | e2e | Panel open, E2E-18 card shown; Networking then deleted | Press Approve | Same text; `GET` Indexes unchanged (`parentId` Databases, course "DB101"); the card still pending |
| E2E-23 | (carry-over) | e2e | Panel open, Networking holds TCP, DNS, UDP, reply note-delete "Networking" | Send; read the card; press Delete; press Confirm delete | Card text includes `Delete "Networking"? 3 sub topics will be deleted with it. This cannot be undone.`; after confirm chat shows "Note deleted." and `GET` of all four is 404 |
| E2E-24 | (carry-over) | e2e | As E2E-23 card shown; a fourth sub "ARP" added by `POST` | Press Delete, Confirm delete | Chat shows `The note changed since the proposal was made. Nothing was deleted. Ask again for a fresh proposal.`; all five notes still `GET` 200 |
| E2E-25 | Move an existing note | e2e | Seed A and "Indexes" under Databases; reply note-edit `set:{title:"Index design"}` (no main topic); `PUT` requests recorded | Send; Approve | The `PUT` body has no `parentId` key; `GET` shows the new title, `parentId` still Databases'. Titled `[guard]` |
| E2E-26 | (assumption 10) | e2e | Width 375; light then dark; the cards of E2E-16, E2E-18 and E2E-19 and the question of E2E-06, with a 120-character main topic title | Show each | In both themes `documentElement.scrollWidth <= clientWidth`; each card and question lies inside the viewport; the main topic is named in text |

## 8. Steps

### Step 1 — The server reads a named main topic, a move and the sub topic count

- **Tests:** E2E-01, E2E-02, E2E-03, E2E-04, E2E-05, E2E-06, E2E-07, E2E-08, E2E-09, E2E-10, E2E-11, E2E-12, E2E-13, E2E-14, E2E-15
- **Depends on:** none
- **Files:**
  - change `src/lib/admin/assistantNotes.ts`
  - change `src/lib/admin/noteTopics.ts`
  - change `src/lib/server/answer.ts`
  - add `e2e/assistant-names-main-topic.spec.ts`
- **Risk:** low — a read-only reader of the model's reply; the owner check, the writes and the placement rule are untouched.
- **Verify:**
  - `npx playwright test e2e/assistant-names-main-topic.spec.ts -g "E2E-0[1-9]|E2E-1[0-5]"` → 15 passed (E2E-14 and E2E-15 are `[guard]`, and E2E-12 may pass before the slice; tests that already pass are expected not to be red)
  - `npx playwright test e2e/assistant-writes-study-notes.spec.ts e2e/assistant-suggests-note-and-subscription-fields.spec.ts e2e/assistant-asks-when-unsure.spec.ts e2e/assistant-chat-follow-ups.spec.ts e2e/assistant-suggest-typed-values.spec.ts --workers=1` → all passed
- **Stop-if:** `readNotesForAssistant` does not answer `parentId`, or `grep -n "parentId\|parent_id" src/lib/server/answer.ts` finds anything after the change.
- **Notes:** In `assistantNotes.ts` extend `parse`, `proposalTyped`, `textsOf` and `buildReply` as D1–D9 and D11 say; resolve the main topic through one local function used by add and edit. Add `NOTE_ASSISTANT_MESSAGES.mainTopics(labels)`, `noMainTopic`, `placement`, `parentGone` and `noMainTopicShown` (`None (a main topic)`) here so Step 2 only draws them. In `answer.ts` append to the note sentences: a note may sit under one main topic; put `mainTopic` (the main topic's title as the owner wrote it) only when the owner named one, null otherwise, never a guess, and leave the course null when only a main topic is named; for a change put it in `set`; when the earlier reply's main topic matched none and the newest message names it, reply with the same kind in full with it filled in. Extend the two JSON shapes in the instruction with the key. The instruction is the one string constant of `answer.ts` that holds the assistant's fixed text; add the wording there, with no stored value in it. In `noteTopics.ts` change only its two imports to relative ones (`./list`, `./notes`), because `assistantNotes.ts` now imports it and a locked test (E2E-30 of `assistant-writes-study-notes.spec.ts`) loads `assistantNotes.ts` in plain Node, where `@/` does not resolve; change nothing else in the file.

### Step 2 — The cards show the main topic and approve, move and delete through it

- **Tests:** E2E-16, E2E-17, E2E-18, E2E-19, E2E-20, E2E-21, E2E-22, E2E-23, E2E-24, E2E-25, E2E-26
- **Depends on:** Step 1
- **Files:**
  - change `src/lib/admin/assistantClient.ts`
  - change `src/lib/admin/assistantNoteApprove.ts`
  - change `src/app/components/admin/AssistantNoteCards.tsx`
  - change `e2e/assistant-names-main-topic.spec.ts`
- **Risk:** low — client rendering and one save call over the rules the notes route already enforces.
- **Verify:**
  - `npx playwright test e2e/assistant-names-main-topic.spec.ts -g "E2E-1[6-9]|E2E-2[0-6]"` → 11 passed (E2E-25 is `[guard]` and passes already)
  - `npx playwright test e2e/assistant-writes-study-notes.spec.ts e2e/delete-main-topic-with-sub-topics.spec.ts e2e/move-note-sub-topics.spec.ts --workers=1` → all passed
- **Stop-if:** a move, a main-topic add or a counted delete cannot be sent without editing `assistantApproveCore.ts`.
- **Notes:** The browser guards of `note-add`, `note-edit` and `note-delete` accept the optional keys of the Contract (a missing guard drops the card). Build the approve results on `approveAdd`, `approveEdit` and `confirmDelete` of `assistantApproveCore.ts`, which stays unchanged: the adapter in `assistantNoteApprove.ts` closes over the placement and count arguments, records the `NoteTopicError` it sees and maps `parent-not-found` to `parent-gone` and `sub-topics-changed` to `changed` itself (see Contract); do not re-parse replies. Extend `changeOutcome` or the add card to show `parentGone`. The note-delete card's question is drawn by `deleteTopicQuestion`, and `ChangeCardSpec.confirm` stays as it is. Reuse existing `panel.module.css` classes; a new style, if unavoidable, goes there with `globals.css` tokens and is named in the report. The note-delete `parent-gone` case does not exist; only `changed`.

### Step 3 — Standing documents

- **Tests:** none (documentation only)
- **Depends on:** Step 2
- **Files:**
  - change `CLAUDE.md`
  - change `Reference.md`
- **Risk:** low — wording only.
- **Verify:** `npx playwright test e2e/repo-policy.spec.ts` → all passed; `grep -c "mainTopic" CLAUDE.md` → 1 or more
- **Stop-if:** the `/api/admin/assistant/` row of `CLAUDE.md` no longer names `note-add`.
- **Notes:** In the `/api/admin/assistant/` row and the "Overview assistant proposes changes" paragraph of `CLAUDE.md`, add the facts: a note add or change may name a main topic (`mainTopic`, typed, matched on the server against the main topics of the notes it already reads, a name that matches none or only a sub topic is an `ask` question of at most 10 main topics, several are an `ambiguous` question and a position or distinguishing-word reply resolves it with no request to Anthropic); the proposal shows the main topic's course; a placement the two-level rule refuses is marked and cannot be approved; a main topic deleted before Approve saves nothing; a note delete of a main topic names how many sub topics go with it and is sent with that count; no stored title, course or link is sent to Anthropic. Mirror one sentence in the `Reference.md` assistant line and keep every other fact.

### Step 4 — thermos fix (Q2): one placement check and the parent and course coupling in `noteTopics.ts`

- **Tests:** none (structure only; the existing specs are the proof, no e2e file is added or changed)
- **Depends on:** Step 3
- **Files:**
  - change `src/app/components/admin/NotesEditor.tsx`
  - change `src/lib/admin/noteTopics.ts`
- **Risk:** high — the notes editor's save path is rewired; behaviour must stay identical.
- **Verify:**
  - `npm run typecheck`
  - `npm run lint:new`
  - `npx playwright test e2e/add-note-sub-topics.spec.ts e2e/move-note-sub-topics.spec.ts e2e/delete-main-topic-with-sub-topics.spec.ts e2e/study-notes-by-course.spec.ts e2e/study-note-history.spec.ts e2e/assistant-writes-study-notes.spec.ts e2e/assistant-names-main-topic.spec.ts --workers=1` → all passed
- **Stop-if:** the fix needs a change to any e2e file, to a rule of this spec, or a new file (the design lists none for this fix).
- **Notes:** Build on `placementProblem` and `TOPIC_MESSAGES` of `noteTopics.ts` and leave `useNotesList.ts` as it is. Pure helpers only: no React in `noteTopics.ts`, its imports stay relative. Keep every behaviour; change structure only.
- **Done when:**
  - `NotesEditor.tsx` calls `placementProblem` once in the save handler, as `const problem = view.id === null || moved ? placementProblem({ noteId: view.id, parentId, rows: notes }) : null`, and the notice (`setNotice` with `TOPIC_MESSAGES[problem](content.title)`) and `endBusy()` for a refused placement appear in one block, not two; `moved` is computed before it.
  - `noteTopics.ts` exports one pure helper for a parent change that returns the course to show and the typed course to remember (restore the typed course on a main topic, remember it on first leaving a main topic, take the main topic's course otherwise); `changeParent` in `NotesEditor.tsx` only calls it and sets state, and `typedCourseRef` is read and written only around that call.
  - `noteTopics.ts` exports one pure helper for the course a saved note shows (the main topic's course for a sub topic, else the typed course) and one for whether a main topic's course changed; `NotesEditor.tsx` uses both in place of the inline `saved.course` expression and `mainCourseChanged`.
  - `NotesEditor.tsx` has no second `placementProblem` call and no `mainCourseChanged` declaration.
  - No file under `e2e/` is changed and no file is added.

### Step 5 — thermos fix (Q3): typed refusal codes and an options object in `assistantNoteApprove.ts`

- **Tests:** none (structure only; the existing specs are the proof, no e2e file is added or changed)
- **Depends on:** Step 4
- **Files:**
  - change `src/lib/admin/assistantNoteApprove.ts`
  - change `src/app/components/admin/AssistantNoteCards.tsx`
- **Risk:** high — the approve path of every note proposal is rewired; behaviour must stay identical.
- **Verify:**
  - `npm run typecheck`
  - `npm run lint:new`
  - `npx playwright test e2e/assistant-writes-study-notes.spec.ts e2e/assistant-names-main-topic.spec.ts e2e/delete-main-topic-with-sub-topics.spec.ts e2e/move-note-sub-topics.spec.ts e2e/add-note-sub-topics.spec.ts --workers=1` → all passed
- **Stop-if:** the fix needs a change to `assistantApproveCore.ts`, to any e2e file, to a rule of this spec, or a new file. The locked E2E-23 of `assistant-writes-study-notes.spec.ts` calls `approveNoteAdd(content, store)`, `approveNoteEdit(edit, store)` and `confirmNoteDelete(deletion, store)` and compares results with `toEqual`, so the store stays the second positional argument and the result shapes stay as they are.
- **Notes:** Build on `NoteTopicError` (exported by `notesClient.ts`) and `TopicProblem` (exported by `noteTopics.ts`); import `NoteTopicError` from `notesClient` with a dynamic `import()` only if a static import would load the client store in plain Node (the existing `defaultNotes` already loads it lazily; keep that). Keep every behaviour; change structure only.
- **Done when:**
  - `assistantNoteApprove.ts` has no `Seen` type, no `watch` wrapper and no `problemOf` function, and no `as { problem: unknown }` cast.
  - A refusal is recognised with `error instanceof NoteTopicError` and held as a `TopicProblem | null` read from `error.problem`; nothing is duck-typed.
  - The strings `"parent-not-found"` and `"sub-topics-changed"` appear in the file only as keys typed `TopicProblem` of one small table that maps a problem to the result kind (`parent-not-found` → `parent-gone`, `sub-topics-changed` → `changed`); the three public functions use that table and no longer compare a literal.
  - `approveNoteAdd` takes the store second (as the locked test calls it) and an options object third (`{ mainTopic?: NoteAddProposal["mainTopic"] }`), in place of the bare `mainTopic` third argument; `AssistantNoteCards.tsx` calls `approveNoteAdd(content, undefined, { mainTopic })` through that object. The `undefined` store argument remains only because E2E-23 pins the store as second, and this is the one residual the fix cannot remove without changing a locked test.
  - The `adapt` placement argument (`Placing`) stays internal and is built from the options object or the proposal, not from loose positional values.
  - `assistantApproveCore.ts` is unchanged; the results of E2E-23 (`not-saved`, `gone`, `changed`, `not-deleted`, `parent-gone`) are the same as before.
  - No file under `e2e/` is changed and no file is added.

### Step 6 — thermos fix (Q10): `findRaw` uses `byCourseThenTitle`

- **Tests:** none (structure only; the existing specs are the proof, no e2e file is added or changed)
- **Depends on:** Step 5
- **Files:**
  - change `src/lib/admin/assistantNotes.ts`
- **Risk:** high — the note matcher of the assistant is touched; behaviour must stay identical.
- **Verify:**
  - `npm run typecheck`
  - `npm run lint:new`
  - `npx playwright test e2e/assistant-writes-study-notes.spec.ts e2e/assistant-names-main-topic.spec.ts e2e/assistant-suggests-note-and-subscription-fields.spec.ts e2e/assistant-asks-when-unsure.spec.ts --workers=1` → all passed
- **Stop-if:** the fix needs a change to any e2e file, to a rule of this spec, or a new file.
- **Notes:** Build on the `byCourseThenTitle` comparator already in `assistantNotes.ts` (used by `findMainTopic`); no new helper. Keep every behaviour; change structure only. Move the `byCourseThenTitle` declaration above `findRaw` only if lint requires it.
- **Done when:**
  - `findRaw` passes `sort: byCourseThenTitle` to `findTarget`, in place of its inline comparator.
  - `assistantNotes.ts` holds the course-then-title comparison body (`courseKey(a.course).localeCompare(courseKey(b.course))` then `normalise(a.title).localeCompare(normalise(b.title))`) exactly once, in `byCourseThenTitle`.
  - `findRaw`'s `names`, `label` and course filter are unchanged, and `findMainTopic` still uses `byCourseThenTitle`.
  - No file under `e2e/` is changed and no file is added.

### Step 7 — thermos fix (B1): a sub topic button asks before it discards unsaved edits

- **Tests:** a new e2e file `e2e/study-note-subtopics-thermos-b1.spec.ts` (a main topic with a sub topic is open, the title is edited, the sub topic button is pressed: the leave prompt shows, Cancel keeps the form and the typed title, Leave opens the sub topic; with no edit the sub topic opens at once with no prompt); these fail on the tree the Steps before it leave behind, because `openNote` is called with no `confirmLeave`.
- **Depends on:** Step 6
- **Files:**
  - change `src/app/components/admin/NotesEditor.tsx`
  - add `e2e/study-note-subtopics-thermos-b1.spec.ts`
- **Risk:** high — a bug that loses the owner's typed work (intent §5: no note content lost).
- **Verify:**
  - `npm run typecheck`
  - `npm run lint:new`
  - `npx playwright test e2e/study-note-subtopics-thermos-b1.spec.ts e2e/add-note-sub-topics.spec.ts e2e/move-note-sub-topics.spec.ts --workers=1` → all passed
- **Stop-if:** the fix needs a change to an existing e2e file, to a rule of this spec, or a new non-test file.
- **Notes:** Build on the leave guard `NotesEditor.tsx` already uses (`useLeaveGuard`: `reportDirty`, `confirmLeave`, as `cancelForm` does); no new helper or component. State stays in React; do not patch browser globals, hand-edit the DOM or add module-level state. `NoteForm.tsx` and `NoteSubTopics` are unchanged. The list's `onOpen` and the hand-in `openNoteId` effect keep calling `openNote` directly (the list has no form to lose, and the hand-in runs before any edit).
- **Done when:**
  - The `onOpenNote` prop that `NotesEditor.tsx` gives `NoteForm` calls `confirmLeave(() => void openNote(noteId))` in place of `void openNote(noteId)`.
  - With unsaved changes (title, text, course or main-topic choice), the prompt shows; Cancel leaves the form and every edit as typed, and leaving opens the sub topic.
  - With no unsaved change, the sub topic opens at once with no prompt, as before.
  - `openNote` itself, the list's `onOpen` and the hand-in effect are unchanged.
  - `e2e/study-note-subtopics-thermos-b1.spec.ts` is the only e2e file added; no existing e2e file is changed.

## Version history

| Version | Date | Change |
| --- | --- | --- |
| 1 | 2026-12-20 | First write |
| 2 | 2026-12-20 | Review: approve adapter mapping, replayPick, course tie-break, placement texts, Verify and Stop-if fixes |
| 3 | 2026-12-20 | Blocked task: rows E2E-01, 08, 09, 10, 14 and the Contract now name the wire key (`proposal`, `edit`, `deletion`); the earlier test read `proposal` on a note-edit |
| 4 | 2026-12-20 | Plan correction (Section 8 only): Step 1 Files now lists `noteTopics.ts` (relative imports for plain-Node load) |
| 5 | 2026-12-20 | Thermos fix Q2: appended Step 4 (notes editor placement check and parent/course helpers in `noteTopics.ts`); no earlier text changed |
| 6 | 2026-12-20 | Thermos fix Q3: appended Step 5 (typed refusal codes and options object in `assistantNoteApprove.ts`); no earlier text changed |
| 7 | 2026-12-20 | Thermos fix Q10: appended Step 6 (`findRaw` uses `byCourseThenTitle` in `assistantNotes.ts`); no earlier text changed |
| 8 | 2026-12-20 | Thermos fix B1: appended Step 7 (sub topic button goes through the leave guard in `NotesEditor.tsx`); no earlier text changed |
