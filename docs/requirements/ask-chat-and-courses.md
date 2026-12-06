# Ask as a saved chat, with several courses: decomposition

- **Requirement:** the owner's own words, 2026-12-06: "the chatbot currently does not save past conversation. my idea is for the knowledge base to behave something like a claude chat, an interactive chat terminal. course is also single selection only. i want it to be a multi select, searchable dropdown list."
- **Date:** 2026-12-06

## Restatement

Confirmed by the owner (gate A0): turn the Knowledge base's Ask area into a chat like Claude's, with one ongoing thread where follow-up questions build on the earlier ones and past conversations are saved and can be reopened later, and turn the course filter into a searchable dropdown where the owner can pick several courses at once.

Owner ruling: the multi-course dropdown covers the Ask area only. The Study area (quiz, flashcards, summary) keeps its single course choice for now.

## Standing-context change (owner ruling, 2026-12-06)

This requirement reverses two confirmed rules: `OVERVIEW.md` §2 items 12 and 14 ("questions and answers are never stored") and the non-goal "No saved conversation history" in `docs/requirements/knowledge-base-intent.md` §3. The owner approved this replacement wording:

> Ask conversations (the questions, the answers, the sources they listed and the courses chosen) are stored in the owner's private database, visible only in the panel, never on a public page, and kept until the owner deletes them. Quiz, flashcard and summary results are still never stored. The usage count still records no wording.

The owner also approved this: for a follow-up to build on earlier turns, the earlier questions and answers of the same conversation are sent to Anthropic with the new question. Those answers were written from the owner's notes and posts, so no new kind of data leaves the site, and Anthropic and DeepInfra stay the only services.

The slice that first relies on each part amends the standing docs: `ask-follow-ups-in-a-chat` amends the "only the question and the matching notes are sent" wording (§2 item 14, `CLAUDE.md` § Content storage), and `saved-ask-conversations` amends "never stored" (§2 items 12 and 14, `CLAUDE.md` § Content storage and the `/api/admin/study-notes/ask/` route row).

## Impact analysis

How-explore was skipped. The ask route, the ask service, the answer service, the browser rules and the Ask screen are each under 240 lines and were read directly.

### Touched modules

| Path | read / write | Why |
| --- | --- | --- |
| `src/app/components/admin/AskPanel.tsx` | write | The course choice is a radio group (`name="ask-course"`) with "All courses". Each new answer replaces the one before. It becomes a searchable multi-select and a chat thread. |
| `src/app/components/admin/KnowledgeBase.tsx` | write | Hosts the Ask area. Saved conversations need room for a conversation list. |
| `src/lib/admin/ask.ts` | write | `checkCourse` accepts one string or nothing. It becomes a list of courses. Chat turns need a client-safe shape. |
| `src/lib/admin/askClient.ts` | write | The browser store sends `{ question, course }`. It gains a course list, then earlier turns, then a conversation id. |
| `src/lib/server/askStore.ts` | write | Narrows the search to the notes of one course (`courseKey` match) and leaves posts out when a course is chosen. It becomes several courses, then a follow-up with earlier turns, then saving each turn. |
| `src/lib/server/answer.ts` | write | `messageBody` sends a single user message. A follow-up sends the earlier turns as alternating messages. The stand-in reply must accept them too. |
| `src/app/api/admin/study-notes/ask/route.ts` | write | Same POST, wider body. The owner check stays first. |
| `src/lib/server/usageStore.ts` | read | A follow-up is counted as a question, the same as today. |
| `src/lib/server/noteDatabase.ts` | read | `readNoteSummaries` and `readNoteMatches` (with `noteIds`) already handle a set of notes, so several courses only change which ids are passed. |
| `src/app/components/admin/StudyPanel.tsx`, `src/lib/admin/study.ts` | read | Untouched, by owner ruling (Ask only). |
| `e2e/ask-within-one-course.spec.ts`, `e2e/ask-notes-with-sources.spec.ts`, `e2e/ask-about-blog-posts.spec.ts`, `e2e/knowledge-base-acceptance.spec.ts` | write | They drive the radio group and the single answer view. The slices that change those must update the tests they break. |

### New surface

- `ask-several-courses`: no storage. The ask request carries a list of courses in place of one.
- `ask-follow-ups-in-a-chat`: no storage. The ask request carries the conversation's earlier turns, and the answer service sends them to Anthropic.
- `saved-ask-conversations`: one new table for conversations and their turns, created by a new migration and on first use (the pattern of `src/lib/server/*Sql.ts`). One new owner-only route under `/api/admin/` to list, open and delete conversations. The owner check comes before any database call.

### Migration risk

Nothing stored today changes shape. Questions and answers have never been stored, so no old conversations exist to bring across. The new table is added by a new file in `supabase/migrations/`, safe to run twice (`if not exists`), and applied by `.github/workflows/database.yml`, the same as `usage_counts`. This is the first time the site keeps wording the owner typed into the Ask area. That is new persisted data, and it is covered by the ruling above.

### Standing-context conflicts

`OVERVIEW.md` §2 items 12 and 14 and intent §3. The owner settled them with the ruling above. No other conflict was found.

### What already covers part of this

- Asking from searchable notes and posts, with sources that open the note or post, the "not covered" and "unavailable" replies, and the usage count are built (`ask-notes-with-sources`, `ask-about-blog-posts`, `question-usage-counts`).
- A one-course question that leaves posts out, with the course-empty reply, is built (`ask-within-one-course`). `ask-several-courses` widens this from one course to a set.
- Confirm-before-delete is a panel pattern (`ListEditor.tsx`). `saved-ask-conversations` reuses it.

## Slices

| Build position | Slug | Title | User goal | Est. scenarios | Depends on | New storage |
| --- | --- | --- | --- | --- | --- | --- |
| 59 | `ask-several-courses` | Ask about several courses | Pick any number of courses from a searchable dropdown when asking. With none picked, the question covers all notes and posts | ~6 | built Ask (`ask-within-one-course`) | None |
| 60 | `ask-follow-ups-in-a-chat` | Ask follow-up questions in a chat | Ask in a chat thread where turns stack up, follow-ups build on earlier ones and a new chat can be started. The thread lives in the open page only | ~6 | 59 | None |
| 61 | `saved-ask-conversations` | Reopen past conversations | See past chats in a list, reopen and continue one, or delete one after confirming | ~7 | 60 | One new table |

## Run order

| Order | Slug | Why it goes here |
| --- | --- | --- |
| 59 | `ask-several-courses` | Smallest, and it stands on its own. It settles the course shape (a set) before a conversation has to carry it |
| 60 | `ask-follow-ups-in-a-chat` | Turns the single answer into a thread. It settles what a turn is and what is sent for a follow-up before anything is stored |
| 61 | `saved-ask-conversations` | Stores the thread whose shape the two slices before it fixed. It is the only slice with a new table, and it amends the "never stored" rule |

## Rejected splits

- **Chat and saving as one feature.** It would add the table, the follow-up behaviour and the conversation list at once: about 12 scenarios and a new storage boundary, which fails sizing tests 2 and 4.
- **Saving before chat.** Saved single answers would fix a stored shape that the chat would then change.
- **A separate feature for deleting a conversation.** Delete is one confirm-before-delete scenario on the conversation list and is not useful without the list. It stays in `saved-ask-conversations`.
- **Multi-course for the Study area too.** Left out by owner ruling (Ask only for now).

## Open questions

These are for the Mode B sweeps. They are not decided here.

- `ask-several-courses`: what the course-empty reply says when some of the chosen courses have notes and others do not.
- `ask-follow-ups-in-a-chat`: whether an answer appears word by word as it is written, or all at once as today. How much of a long thread is sent with a follow-up. Whether a chat's course choice can change between turns.
- `saved-ask-conversations`: how a conversation is named in the list (from its first question, or renamed by the owner). What a reopened conversation shows when a source note or post was deleted since. Whether saved conversations are searched by the global search.
