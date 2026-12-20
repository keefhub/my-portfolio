# Delete A Main Topic With Its Sub Topics — Impact

> Spec: [spec.md](spec.md). Date: 2026-12-20.

## Files

| Path | Class | Verified | Callers affected | Why |
| ---- | ----- | -------- | ---------------- | --- |
| `src/lib/admin/noteTopics.ts` | change | opened; `TopicProblem` has three codes, no `subTopicCountText` or `deleteTopicQuestion` | `noteDatabase.ts`, `noteStore.ts`, `notesClient.ts`, editor, form | new code, sentence, two helpers |
| `src/lib/server/historySql.ts` | change | opened; `NOTE_DELETE_VERSIONED_SQL` deletes one id and its versions | `noteDatabase.ts` only | delete the id and its sub topics, all their versions |
| `src/lib/server/noteDatabase.ts` | change | opened; `deleteNoteRecord(id)` refuses `has-sub-topics`, uses `topicRowsIn`, `serialiseNoteWrite` | `noteStore.ts` only | count compare and delete in one transaction; stand-in twin |
| `src/lib/server/noteStore.ts` | change | opened; `remove(id)` | the notes route | read `subTopics`, answer a problem |
| `src/app/api/admin/study-notes/route.ts` | change | opened; DELETE already maps a problem to 409, `refusal()` first | panel, assistant delete | pass the `subTopics` query |
| `src/lib/admin/notesClient.ts` | change | opened; `remove(id)`, `send` maps 409 via `isTopicProblem` | `NotesEditor.tsx`, `assistantNoteApprove.ts` (calls `remove(id)`; the optional argument keeps it compiling) | optional `subTopics` |
| `src/app/components/admin/NotesEditor.tsx` | change | opened; `askDelete`, `confirmDelete`, `confirmId` | `KnowledgeBase.tsx` | keep the count, send it, handle a changed count |
| `src/app/components/admin/NoteList.tsx` | change | opened; shared `NoteRow` draws `deleteQuestion` | `NotesEditor.tsx` | count question |
| `CLAUDE.md`, `Reference.md` | change | opened; both say a note that holds sub topics cannot be deleted | docs | wording |
| `e2e/delete-main-topic-with-sub-topics.spec.ts` | add | `git ls-files`: path free | none | this feature's spec |
| `e2e/add-note-sub-topics.spec.ts` | change | opened; E2E-18 (`DELETE` expecting `has-sub-topics`) and E2E-19 (confirm then `DELETE_FAILED`) | none | assertions this story replaces (D7) |
| `src/lib/server/historyStore.ts`, `src/lib/server/noteSql.ts` | don't-touch | opened or design | restore, schema | restore never deletes; no schema change |
| `src/lib/admin/assistantNoteApprove.ts` | don't-touch | opened; delete sends `remove(id)` only | assistant | a main topic with sub topics answers 409 there; the assistant slice covers it |
| `answer.ts`, `embedding.ts`, `noteParts.ts`, `noteSearchStore.ts`, `noteSearchSql.ts`, `askStore.ts`, `studyStore.ts`, `summaryStore.ts`, `chatStore.ts`, other study-notes routes | don't-touch | design B1 | none | search never learns the link |
| `e2e/study-notes-by-course.spec.ts`, `e2e/assistant-writes-study-notes.spec.ts`, `e2e/move-note-sub-topics.spec.ts` | read-only | `git grep DELETE` in them; none deletes a main topic that holds sub topics | none | run in Verify |

## Safety facts

| Change | Safety fact | Level reached (1–5) | Proof |
| ------ | ----------- | ------------------- | ----- |
| Delete of note and sub topics | all or nothing, only for the confirmed count | 2 | one SQL statement inside the `begin` that holds `lock table study_notes in share row exclusive mode` (`topicRowsIn`); stand-in uses `serialiseNoteWrite`; E2E-02, E2E-09. Concurrency itself is not tested |
| Self-referencing `parent_id` | deleting parent and children in one statement does not violate the foreign key | 1 | unproven against a real Postgres (the test run uses the stand-in): non-deferred NO ACTION constraints are checked at statement end; Step 1's Stop-if and risk review require one `delete … where id = $1 or parent_id = $1` |
| Parts and versions | removed with each note | 3 | `study_note_parts` cascades (CLAUDE.md); versions deleted by id list in the same statement; E2E-02 |
| Sub topic's own delete | never touches main or siblings | 3 | statement matches `id = $1` or its children, a sub topic has none; E2E-05 |
| Route | owner check stays first | 4 | design B6; E2E-11 |

**Risks**: the stand-in cannot prove the real database's foreign-key behaviour (above); the Step 1 risk review checks the statement is single. The assistant's delete of a main topic that holds sub topics now answers 409 `sub-topics-changed` (before, `has-sub-topics`) and shows its existing failure text; the assistant slice covers naming main topics.
**Before merge**: E2E-02 (versions and searching states of every deleted note gone, other notes untouched), E2E-08 (a changed count deletes nothing) and E2E-09 (every bad `subTopics` value).
