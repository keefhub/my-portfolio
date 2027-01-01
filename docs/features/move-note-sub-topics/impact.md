# Move Note Sub Topics — Impact

> Spec: [spec.md](spec.md). Date: 2026-12-20.

## Files

| Path | Class | Verified | Callers affected | Why |
| ---- | ----- | -------- | ---------------- | --- |
| `src/lib/server/historySql.ts` | change | opened; `NOTE_UPDATE_VERSIONED_SQL` today sets title, course (parent's if any), body | `noteDatabase.ts` only | move flag, target, course follow-through, no version for a move-only save |
| `src/lib/server/noteDatabase.ts` | change | opened; `updateNoteRecord(record): Promise<boolean>` at the update, `topicRowsIn`, `serialiseNoteWrite` exist | `noteStore.ts`, `historyStore.ts` (1-argument form, `written ? …`) | overload with placement; stand-in twin |
| `src/lib/server/noteStore.ts` | change | opened; `update` refuses a body with `parentId` today | the notes route | accept `parentId`, answer a problem |
| `src/app/api/admin/study-notes/route.ts` | change | opened; `refusal()` first in each handler | panel, assistant approve | 409 for a problem on PUT |
| `src/lib/admin/notesClient.ts` | change | opened; `send` already maps 409 to `NoteTopicError` | `NotesEditor.tsx`; `assistantNoteApprove.ts` (`update(id, content)`) | optional `parentId` on `update` |
| `src/app/components/admin/NoteTopicChoice.tsx` | change | opened | `NoteForm.tsx` | optional reason text |
| `src/app/components/admin/NoteForm.tsx` | change | opened; the choice shows only `id === null || isSubTopic` and is `disabled` when `id !== null` | `NotesEditor.tsx` | choice on every edit form |
| `src/app/components/admin/NotesEditor.tsx` | change | opened; `changeParent`, `save`, `typedCourseRef`, `restoreVersion` | `KnowledgeBase.tsx` | move, check, reload |
| `src/app/components/admin/notes.module.css` | change | exists | notes components | reason text style |
| `CLAUDE.md` | change | opened; row for `/api/admin/study-notes/` says PUT with `parentId` is 400 | docs | wording |
| `e2e/move-note-sub-topics.spec.ts` | add | `git ls-files`: path free | none | this feature's spec |
| `e2e/add-note-sub-topics.spec.ts` | change | opened; line 388 `mainSelect … toHaveCount(0)` (E2E-06), line 538 `toBeDisabled()` (E2E-19) | none | two assertions this story replaces (D1) |
| `src/lib/admin/noteTopics.ts` | read-only | opened; `placementProblem`, `topicChoices`, `TOPIC_MESSAGES` already carry every rule | none | no change needed (the design lists it; no helper is missing) |
| `src/lib/server/historyStore.ts` | don't-touch | opened; restore calls `updateNoteRecord` 1-argument and tests `written ?` | restore keeps the link | the overload keeps it a boolean |
| `src/lib/admin/assistantNoteApprove.ts`, `assistantNotes.ts` | don't-touch | opened `update` call | assistant | slice `assistant-names-main-topic` |
| `answer.ts`, `embedding.ts`, `noteParts.ts`, `noteSearchStore.ts`, `noteSearchSql.ts`, `askStore.ts`, `studyStore.ts`, `summaryStore.ts`, `chatStore.ts`, other study-notes routes | don't-touch | design B1 | none | search never learns the link |
| `e2e/study-note-subtopics-design.spec.ts`, `study-note-history.spec.ts`, `study-notes-by-course.spec.ts`, `notes-searchable-by-meaning.spec.ts`, `assistant-writes-study-notes.spec.ts` | read-only | `git ls-files e2e` | none | run in Verify; none edits a note's course via a main topic with subs |

## Safety facts

| Change | Safety fact | Level reached (1–5) | Proof |
| ------ | ----------- | ------------------- | ----- |
| Placement check in the update | two writes cannot nest a note under a sub topic or past 50 | 2 | `topicRowsIn` takes `lock table study_notes in share row exclusive mode` inside the `begin` (`noteDatabase.ts:97-107`); stand-in uses `serialiseNoteWrite`; E2E-08, E2E-09. Concurrency itself is not tested (assumption 11) |
| `historyStore` restore | the overload returning `boolean` for the 1-argument form leaves restore keeping the link and never moving a note | 3 | `historyStore.ts:168` passes no placement; E2E-13 |
| Course follow-through | sub topics' course changes write no `entry_versions` row and keep `saved_at` | 3 | the CTE updates `study_notes.course` only; E2E-05 reads sub topic versions |
| Version data | the link never enters a version | 3 | `jsonb_build_object` argument lists stay title, course, text (design B3); E2E-14 |
| Move-only save adds no version | `compared`/`added` skip is limited to a move with title and text as stored | 2 | walked in the SQL; E2E-02 (no new version) and E2E-14 (text change adds one) |
| Route | owner check stays first | 4 | design B6; E2E-16 |

**Risks**: the follow-through also fires on a history restore of a main topic whose version holds another course (sub topics follow without a version): intended (D6), carried by D7's reload and E2E-05. The old E2E-19 expects a disabled choice on a sub topic: replaced by D1, so Step 2's Files list the old spec. A failed reload after a successful save shows the load failure (D7), recoverable with Try again. A move-only save leaves the latest saved version's course differing from the stored course: a later identical save adds a version; harmless.
**Before merge**: E2E-02 (no new version, still searchable), E2E-09 (an existing sub topic of a full main is not refused) and E2E-05 (sub topics get no version).
