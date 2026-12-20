# Study notes with main topics and sub topics: decomposition

- **Intent:** `docs/requirements/study-note-subtopics-intent.md`
- **Date:** 2026-12-20

## Restatement

A study note in the Knowledge base can be a main topic holding sub topics one level down, shown nested in the notes list, while searching, Ask, quizzes, flashcards and summaries stay exactly as they are (intent §1).

## Impact analysis

### Touched modules

| Path | read / write | Why |
| --- | --- | --- |
| `src/lib/server/noteSql.ts` | write | first-use step gets the new parent column (same shape as the migration) |
| `src/lib/server/noteStore.ts`, `noteDatabase.ts` | write | save and read the parent link, one-level rule, course follows main, delete cascade count |
| `src/app/api/admin/study-notes/route.ts` | write | accepts and returns the parent; list answer carries it; owner check stays first |
| `src/lib/admin/notes.ts`, `notesClient.ts` | write | note shape, rules (two levels, course inheritance) |
| `src/app/components/admin/NoteList.tsx`, `NoteForm.tsx`, `NotesEditor.tsx`, `KnowledgeBase.tsx`, `notes.module.css` | write | nested list, sub topics area in a main topic, main-topic choice in the form, delete confirmation; 375 px, both themes |
| `src/lib/admin/assistantNotes.ts`, `assistantNoteApprove.ts`, `AssistantNoteCards.tsx`, assistant route | write | name a main topic, match it, ask when unmatched |
| `src/lib/server/noteSearchStore.ts`, `noteParts.ts`, `answer.ts`, `embedding.ts`, ask/study/summary routes | read only | verify nothing changes and the parent is never sent |
| `src/lib/server/` history store (`entry_versions`, kind `study_notes`) | read | confirm versions are kept per note |
| `supabase/migrations/` | write | one new file adding the column |
| `e2e/repo-policy.spec.ts`, `CLAUDE.md`, `Reference.md` | write | amend the notes wording and routes text (owner-only, not published, link never sent) |

### New surface

Persisted today: `study_notes` (id, title, course, text, times), `study_note_parts`, versions in `entry_versions`. New: one nullable `parent_id` column on `study_notes` (self reference, no cascade at database level; the service deletes sub topics in the same transaction as the main topic). A new migration `<ts>_study_note_parent.sql` plus the same change in the `noteSql.ts` first-use step. No new route path: the existing `/api/admin/study-notes/` carries the parent. No new table, dependency or setting.

### Migration risk

Existing rows get `parent_id` null, so each becomes a main topic with no sub topics; title, course, text, versions and searchable parts are untouched (the fingerprint stays title plus text, so no re-embedding). The statement is `add column if not exists`, safe to run twice.

### What already covers part of this

Notes CRUD, course grouping, saved versions, searching set-up, the assistant's note proposals and its which-one question (`assistantNotes`) are built; this reuses them and adds only the link.

## Slices

| Slug | Title | User goal | Intent lines served | Scenarios (est.) | Depends on | Needs (intent §4) |
| --- | --- | --- | --- | --- | --- | --- |
| add-note-sub-topics | Add a sub topic under a main topic | Create a sub topic of a main topic, see it nested in the list, open a main topic and see its sub topics, the sub topic shows the main's course; old notes stay main topics | §1, §2.4 two levels / own text / course, §5 old notes kept, two levels, owner-only, 375 px; DoD 1, 2, 3 (display), 7, 8, 10 | 8 | none | None |
| move-note-sub-topics | Move a sub topic, change a main topic's course | Move a sub topic to another main or make it a main; changing a main's course changes its sub topics; a main with sub topics cannot go under another and the form says why | §2.4 move / main-with-subs rule / course cascade, §5 moved only by owner's save, never deeper; DoD 3, 4, 5 | 7 | add-note-sub-topics | None |
| delete-main-topic-with-sub-topics | Delete a main topic with its sub topics | Delete a main topic after a confirmation that names how many sub topics go too; Cancel keeps all | §2.4 delete rule, §5 confirmed delete and count; DoD 6 | 5 | add-note-sub-topics | None |
| assistant-names-main-topic | Assistant adds a note under a named main topic | Ask the Overview assistant to add or change a note under a main topic; an unmatched main topic is asked about | §2.4 assistant rule, §5 nothing new sent to Anthropic; DoD 9 | 6 | add-note-sub-topics, move-note-sub-topics | None |

## Run order

| # | Slug | Why here | Status |
| --- | --- | --- | --- |
| 1 | add-note-sub-topics | Carries the column, migration, route field, nested list and form; everything else sits on it | written |
| 2 | move-note-sub-topics | Needs sub topics to exist; adds the move, the main-with-subs rule and course cascade | written |
| 3 | delete-main-topic-with-sub-topics | Needs sub topics to delete; independent of the move | written |
| 4 | assistant-names-main-topic | Last: saves through the notes route and uses the nesting and move rules | written |

## Coverage of the intent

| Intent line (§5 constraint or §6 definition of done) | Slice(s) |
| --- | --- |
| §5 existing notes kept unchanged as main topics | add-note-sub-topics |
| §5 sub topic never deleted or moved except by confirmed owner action | move-note-sub-topics, delete-main-topic-with-sub-topics, assistant-names-main-topic |
| §5 confirmation states the count | delete-main-topic-with-sub-topics |
| §5 never more than one level | add-note-sub-topics, move-note-sub-topics, assistant-names-main-topic |
| §5 Ask/study/summary unchanged, parent never sent | add-note-sub-topics (e2e check), assistant-names-main-topic |
| §5 owner-only, not public, not in Publish | add-note-sub-topics |
| §5 375 px, both themes | add-note-sub-topics, move-note-sub-topics, delete-main-topic-with-sub-topics |
| DoD 1 add sub topic, listed under main | add-note-sub-topics |
| DoD 2 open main shows sub topics | add-note-sub-topics |
| DoD 3 course shown and cascaded | add-note-sub-topics, move-note-sub-topics |
| DoD 4 move or make main | move-note-sub-topics |
| DoD 5 main with subs cannot nest, form says why | move-note-sub-topics |
| DoD 6 delete confirmation | delete-main-topic-with-sub-topics |
| DoD 7 old notes and versions | add-note-sub-topics |
| DoD 8 question answered from a sub topic, listed as source | add-note-sub-topics |
| DoD 9 assistant under named main, asks when unmatched | assistant-names-main-topic |
| DoD 10 refusals as before | add-note-sub-topics |

## Decisions

1. [auto] Link storage: nullable `parent_id` on `study_notes`, via a new migration and the first-use step. Why: simplest, keeps ids and versions of old notes.
2. [auto] Cascade delete: done by the note service in one transaction, not a database cascade. Why: the count must be known and confirmed first, and versions/parts of each removed note must go as a note's do today.
3. [auto] Order of sub topics in the list: by title ignoring capitals, under their main topic. Why: simplest (intent §8); no manual reorder (§3).
4. [auto] Limit of sub topics per main topic: 50, answered 400 above it. Why: keeps the list and the confirmation small.
5. [auto] Restore of an older version: restores title, course and text only; the main topic link is never changed by a restore. Why: the link is not part of a saved version, so a restore cannot move or detach a sub topic unconfirmed.
6. [auto] A sub topic's own course field is stored equal to its main's; the server sets it on save and on a main's course change, in one transaction. Why: Ask's course matching and the list keep reading `course` unchanged.
7. [auto] A main topic that holds sub topics keeps the form's main-topic choice disabled with the reason shown; the server also refuses it (400). Why: DoD 5 and the one-level rule hold even for a direct request.
8. [auto] The parent choice on a note is made in the note form only (no drag and drop). Why: no new dependency, works at 375 px.
9. [auto] The assistant's main topic is read on the server against the saved notes and matched like its note title; no stored title is sent to Anthropic (the owner's typed words already are). Why: matches the existing which-one rule and §5.
10. [auto] Delete of a main topic reuses the existing confirmation pattern with the count added to its text. Why: smallest change to the delete flow.

## Human-only

- None beyond merging the pull request, which applies the migration to SIT and later production.

## Rejected splits

- A "schema and route" slice then a "UI" slice: layer-only, nobody could act it out. Dropped.
- Separate slices for course cascade and for the one-level rule: too small to act out alone; folded into the move slice.

## Open findings

None.
