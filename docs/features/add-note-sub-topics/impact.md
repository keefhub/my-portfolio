# Add A Sub Topic Under A Main Topic — Impact

> Spec: [spec.md](spec.md). Date: 2026-12-20.

## Files

| Path | Class | Verified | Callers affected | Why |
| ---- | ----- | -------- | ---------------- | --- |
| `supabase/migrations/20261220010000_study_note_parent.sql` | add | `git ls-files`: path free; latest is `20261218010000` | applied by `database.yml` | the `parent_id` column and index |
| `src/lib/admin/noteTopics.ts` | add | path free | imported by notes components, `noteDatabase.ts` | the one home of the two-level rules |
| `src/lib/admin/notes.ts` | change | opened | `NoteSummary` users: `NotesEditor`, `NoteList`, `assistantBoard`, `AskPanel`/`StudyPanel`/`CoursePicker` (read `id`, `title`, `course` only) | `parentId` on `NoteSummary` and `Note` |
| `src/lib/server/noteSql.ts` | change | opened (8 lines) | `database.ts` `ensureSchema`, `noteDatabase.ts` | schema, list and read SQL |
| `src/lib/server/historySql.ts` | change | opened | `noteDatabase.ts` | insert and update SQL take the main topic's course; version data stays 3 keys |
| `src/lib/server/noteDatabase.ts` | change | opened | `noteStore.ts`, `historyStore.ts` (`updateNoteRecord`), `assistantBoard.ts`, ask/search stores read other functions | placement check in the write, stand-in twin |
| `src/lib/server/noteStore.ts` | change | opened | the notes route | reads `parentId`, answers problems |
| `src/app/api/admin/study-notes/route.ts` | change | opened | the panel, assistant approve | 409 replies; handlers keep `await refusal()` first |
| `src/lib/server/assistantBoard.ts` | change | opened | assistant note family | `readNotesForAssistant` answers `parentId` |
| `src/lib/admin/notesClient.ts` | change | opened | `NotesEditor`, assistant approve (`add`) | `parentId`, `NoteTopicError` |
| `src/app/components/admin/NotesEditor.tsx`, `NoteList.tsx`, `NoteForm.tsx`, `notes.module.css` | change | opened | `KnowledgeBase.tsx` (`openNoteId`) | load hook, nested list, choice |
| `src/app/components/admin/useNotesList.ts`, `NoteTopicChoice.tsx`, `NoteSubTopics.tsx` | add | paths free | `NotesEditor`, `NoteForm` | new client pieces |
| `CLAUDE.md`, `Reference.md` | change | opened | docs | amend the notes route row and storage text |
| `e2e/add-note-sub-topics.spec.ts` | add | path free | none | this feature's spec |
| `src/lib/server/historyStore.ts` | read-only | opened; restore calls `updateNoteRecord` with the old 1-argument form | restore keeps link and course | unchanged by design |
| `src/lib/server/answer.ts`, `embedding.ts`, `noteParts.ts`, `noteSearchStore.ts`, `noteSearchSql.ts`, `askStore.ts`, `studyStore.ts`, `summaryStore.ts`, `chatStore.ts`, other study-notes routes | don't-touch | design B1 | none | search and answers never learn the link |
| `src/lib/admin/assistantNotes.ts`, `assistantNoteApprove.ts` | don't-touch | later slice | `notesClient.add` stays call-compatible (new optional argument) | slice `assistant-names-main-topic` |
| `e2e/study-note-subtopics-design.spec.ts`, `study-note-history.spec.ts`, `study-notes-by-course.spec.ts`, `notes-searchable-by-meaning.spec.ts`, `assistant-writes-study-notes.spec.ts`, `knowledge-base-acceptance.spec.ts` | read-only | `git ls-files e2e` | list shape gains `parentId`; DOM of main rows unchanged | run in Verify |

## Safety facts

| Change | Safety fact | Level reached (1–5) | Proof |
| ------ | ----------- | ------------------- | ----- |
| `parent_id` on `study_notes` | an old note keeps title, course, text, versions and parts and is a main topic | 3 | column is nullable with no default rewrite; the search fingerprint reads title and text only (`noteHashOf`); E2E-05 |
| A save under a main topic stores the main's course | a restore of a sub topic keeps its main's course | 3 | update SQL takes the parent's course; E2E-15 |
| Version data | the link never enters `entry_versions` | 3 | `jsonb_build_object` unchanged; design B3; E2E-14 |
| Limit and levels checked inside the write | two writes cannot pass the 50 limit or nest under a sub topic | 2 | transaction in Postgres, `serialiseNoteWrite` in the stand-in; E2E-08, E2E-09. Concurrency itself is not tested (assumption 11) |
| `has-sub-topics` on delete | no sub topic is orphaned | 4 | no `on delete` action, so the database refuses too; E2E-18 |
| Route | owner check stays first, no new route | 4 | design B6, B7 |

**Risks**: the transaction must read `study_notes` rows under a lock (`noteDatabase.ts`); the history restore calls `updateNoteRecord` with no placement, carried by D5 and E2E-15. `NotesEditor.tsx` load replacement could drop the retry, carried by E2E-16.
**Before merge**: E2E-05 (old note unchanged), E2E-09 (50 boundary, also that editing an existing sub topic of a full main is not refused) and E2E-14.
