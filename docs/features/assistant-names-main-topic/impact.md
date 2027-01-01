# Assistant Names A Main Topic For A Note — Impact

> Spec: [spec.md](spec.md). Date: 2026-12-20.

## Files

| Path | Class | Verified | Callers affected | Why |
| ---- | ----- | -------- | ---------------- | --- |
| `src/lib/admin/assistantNotes.ts` | change | opened; `parse`, `proposalTyped`, `textsOf`, `buildReply`, `find`, `NoteDeletion` | `assistantFamily` table, `assistantStore.ts` (through `noteFamily`), `assistantClient.ts` types, `AssistantNoteCards.tsx`, `assistantNoteApprove.ts`; `e2e/assistant-writes-study-notes.spec.ts` | main-topic key, find, move, placement, delete count |
| `src/lib/server/answer.ts` | change | opened; one instruction string names the note kinds | `assistantFromInstruction` only | the model may copy a typed `mainTopic` |
| `src/lib/admin/assistantClient.ts` | change | opened; `note-add`, `note-edit`, `note-delete` guards use `shape` | `AssistantChat.tsx` | accept the optional keys |
| `src/lib/admin/assistantNoteApprove.ts` | change | opened; `NoteStoreLike` = `Pick<NotesStore, "get"|"add"|"update"|"remove">`, `adapt` | `AssistantNoteCards.tsx` | send the link and the count; `parent-gone` and `changed` outcomes |
| `src/app/components/admin/AssistantNoteCards.tsx` | change | opened | `AssistantChat.tsx` | Main topic field, marked placement, delete question |
| `CLAUDE.md`, `Reference.md` | change | opened; assistant paragraphs name the note kinds | docs | wording |
| `src/lib/admin/noteTopics.ts` | change | opened; its two `@/` imports (`@/lib/admin/list`, `@/lib/admin/notes`) become `./list` and `./notes` so `assistantNotes.ts` loads in plain Node (E2E-30 of `assistant-writes-study-notes.spec.ts`) | `assistantNotes.ts`, note list code | imports only, no behaviour change |
| `e2e/assistant-names-main-topic.spec.ts` | add | `git ls-files`: path free | none | this feature's spec |
| `src/lib/admin/notesClient.ts`, `src/lib/admin/assistantQuestion.ts`, `assistantReader.ts`, `assistantText.ts`, `assistantApproveCore.ts`, `AssistantCardParts.tsx` | read-only | opened; helpers and `NoteTopicError` exist as the design names them | none | reused unchanged |
| `src/lib/server/assistantBoard.ts`, `assistantStore.ts`, `noteDatabase.ts`, `noteStore.ts`, the study-notes route | don't-touch | opened; `readNotesForAssistant` already answers `parentId` and orders most recently changed first | none | the server only reads; placement authority stays in the write |
| `embedding.ts`, `noteParts.ts`, `noteSearchStore.ts`, `askStore.ts`, `studyStore.ts`, `summaryStore.ts`, `chatStore.ts` | don't-touch | design B1 | none | search never learns the link |
| `e2e/assistant-writes-study-notes.spec.ts`, `assistant-suggests-note-and-subscription-fields.spec.ts`, `assistant-asks-when-unsure.spec.ts`, `assistant-chat-follow-ups.spec.ts`, `delete-main-topic-with-sub-topics.spec.ts`, `move-note-sub-topics.spec.ts` | read-only | `git grep` for `note-add`, `deletion`; they compare exact reply shapes, which stay because new keys are present only when they apply (D9) | none | run in Verify |

## Safety facts

| Change | Safety fact | Level reached (1–5) | Proof |
| ------ | ----------- | ------------------- | ----- |
| Optional wire keys | an old reply keeps its exact shape | 3 | D9; E2E-14 plus the older specs in Step 1 Verify |
| Typed `mainTopic` | a main topic the owner did not write never reaches a proposal | 3 | D2; E2E-12 |
| No stored title sent | the model's message holds no title, course or link | 3 | E2E-13 reads `received.jsonl` |
| Placement | the card's mark is advisory; the write refuses too | 4 | the write's `placementProblem` (design); E2E-19 presses nothing and E2E-21/22 show the server's refusal path |
| Delete count | the confirmed count is the one the server enforces | 3 | `DELETE ?subTopics=` from `delete-main-topic-with-sub-topics`; E2E-23, E2E-24 |
| Pick state | a pick answers the question it was offered for | 2 | D5; E2E-07 covers an add only; a note-edit with two questions is not tested |
| Route | owner check stays first | 4 | not touched; E2E-15 |

**Risks**: a note-edit whose target and main topic are both ambiguous resolves the target first and asks the second question next turn (D5), not proven by a row. The model may omit `set.mainTopic` for a move; then the reply is the existing `nothing` message. `answer.ts`'s instruction string is long; the append must keep it one string (Step 1 Stop-if).
**Before merge**: E2E-13 (nothing stored is sent), E2E-21 and E2E-22 (a deleted main topic saves nothing), E2E-24 (a changed count deletes nothing).
