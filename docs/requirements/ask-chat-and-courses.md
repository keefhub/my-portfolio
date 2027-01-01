# Ask as a saved chat, with several courses: decomposition

- **Intent:** `docs/requirements/ask-chat-and-courses-intent.md`
- **Requirement:** the owner's own words, 2026-12-06: "the chatbot currently does not save past conversation. my idea is for the knowledge base to behave something like a claude chat, an interactive chat terminal. course is also single selection only. i want it to be a multi select, searchable dropdown list."
- **Date:** 2026-12-06

## Restatement

Confirmed by the owner (gate A0) and checked against intent §1: turn the Knowledge base's Ask area into a chat like Claude's, with one ongoing thread where follow-up questions build on the earlier ones and answers appear word by word, and past conversations are saved and can be reopened later, and turn the course filter into a searchable dropdown where the owner can pick several courses at once.

Owner ruling: the multi-course dropdown covers the Ask area only. The Study area (quiz, flashcards, summary) keeps its single course choice for now (intent §2.4, §3).

## Standing-context change (owner ruling, 2026-12-06)

This requirement reverses two confirmed rules: `OVERVIEW.md` §2 items 12 and 14 ("questions and answers are never stored") and the non-goal "No saved conversation history" in `docs/requirements/knowledge-base-intent.md` §3. The owner approved this replacement wording (intent §2.4, §4):

> Ask conversations (the questions, the answers, the sources they listed and the courses chosen) are stored in the owner's private database, visible only in the panel, never on a public page, and kept until the owner deletes them. Quiz, flashcard and summary results are still never stored. The usage count still records no wording.

The owner also approved this: for a follow-up to build on earlier turns, the earlier questions and answers of the same conversation are sent to Anthropic with the new question. Those answers were written from the owner's notes and posts, so no new kind of data leaves the site, and Anthropic and DeepInfra stay the only services.

The slice that first relies on each part amends the standing docs (approved in intent §4, last row): `ask-follow-ups-in-a-chat` amends the "only the question and the matching notes are sent" wording (§2 item 14, `CLAUDE.md` § Content storage, `Reference.md`), and `saved-ask-conversations` amends "never stored" (§2 items 12 and 14, `CLAUDE.md` § Content storage and the `/api/admin/study-notes/ask/` route row, `Reference.md`).

## Impact analysis

How-explore was skipped. The ask route, the ask service, the answer service, the browser rules and the Ask screen are each under 240 lines and were read directly. Checked on this pass: `src/lib/server/answer.ts` reaches Anthropic with a plain `fetch` to `https://api.anthropic.com/v1/messages`, and `package.json` holds no Anthropic or chat package, so streaming and a chat view need no new dependency.

### Touched modules

| Path | read / write | Why |
| --- | --- | --- |
| `src/app/components/admin/AskPanel.tsx` | write | The course choice is a radio group (`name="ask-course"`) with "All courses". Each new answer replaces the one before. It becomes a searchable multi-select and a chat thread. |
| `src/app/components/admin/KnowledgeBase.tsx` | write | Hosts the Ask area. Saved conversations need room for a conversation list. |
| `src/lib/admin/ask.ts` | write | `checkCourse` accepts one string or nothing. It becomes a list of courses. Chat turns need a client-safe shape. |
| `src/lib/admin/askClient.ts` | write | The browser store sends `{ question, course }`. It gains a course list, then earlier turns and a streamed reply, then a conversation id. |
| `src/lib/server/askStore.ts` | write | Narrows the search to the notes of one course (`courseKey` match) and leaves posts out when a course is chosen. It becomes several courses, then a follow-up with earlier turns, then saving each finished turn. |
| `src/lib/server/answer.ts` | write | `messageBody` sends a single user message. A follow-up sends the earlier turns as alternating messages and the reply is streamed. The stand-in reply must accept both. |
| `src/app/api/admin/study-notes/ask/route.ts` | write | Same POST, wider body, then a streamed reply. The owner check stays first. |
| `src/lib/server/usageStore.ts` | read | A follow-up is counted as a question, the same as today. |
| `src/lib/server/noteDatabase.ts` | read | `readNoteSummaries` and `readNoteMatches` (with `noteIds`) already handle a set of notes, so several courses only change which ids are passed. |
| `src/app/components/admin/StudyPanel.tsx`, `src/lib/admin/study.ts` | read | Untouched, by owner ruling (Ask only). |
| `e2e/ask-within-one-course.spec.ts`, `e2e/ask-notes-with-sources.spec.ts`, `e2e/ask-about-blog-posts.spec.ts`, `e2e/knowledge-base-acceptance.spec.ts` | write | They drive the radio group and the single answer view. The slices that change those must update the tests they break. |

### New surface

- `ask-several-courses`: no storage. The ask request carries a list of courses in place of one.
- `ask-follow-ups-in-a-chat`: no storage. The ask request carries the conversation's earlier turns (capped), the answer service sends them to Anthropic, and the reply streams back.
- `saved-ask-conversations`: one new table (or a pair, conversations and their turns) for conversations, created by a new migration and on first use (the pattern of `src/lib/server/*Sql.ts`). One new owner-only route under `/api/admin/` to list, open and delete conversations. The owner check comes before any database call.

### Migration risk

Nothing stored today changes shape. Questions and answers have never been stored, so no old conversations exist to bring across. The new table is added by a new file in `supabase/migrations/`, safe to run twice (`if not exists`), and applied by `.github/workflows/database.yml`, the same as `usage_counts`. This is the first time the site keeps wording the owner typed into the Ask area. That is new persisted data, and it is covered by the ruling above.

### Standing-context conflicts

`OVERVIEW.md` §2 items 12 and 14 and knowledge-base intent §3. The owner settled them with the ruling above (intent §4, last row). No other conflict was found, and the intent does not contradict `OVERVIEW.md` §2 or §3 otherwise.

### What already covers part of this

- Asking from searchable notes and posts, with sources that open the note or post, the "not covered" and "unavailable" replies, and the usage count are built (`ask-notes-with-sources`, `ask-about-blog-posts`, `question-usage-counts`).
- A one-course question that leaves posts out, with the course-empty reply, is built (`ask-within-one-course`). `ask-several-courses` widens this from one course to a set.
- Confirm-before-delete is a panel pattern (`ListEditor.tsx`). `saved-ask-conversations` reuses it.

## Slices

| Slug | Title | User goal | Intent lines served | Scenarios (est.) | Depends on | Needs (intent §4) |
| --- | --- | --- | --- | --- | --- | --- |
| `ask-several-courses` | Ask about several courses | Pick any number of courses from a searchable dropdown when asking. With none picked, the question covers all notes and posts | §1; §2.4 multi-course rule, Study-area rule, usage-count rule; §5 courses-only constraint, no-extra-data constraint, 375 px and themes; §6 lines 1, 2, 3, 12 | ~6 | built Ask (`ask-within-one-course`) | Nothing new (no dependency, variable, service or storage) |
| `ask-follow-ups-in-a-chat` | Ask follow-up questions in a chat | Ask in a chat thread where turns stack up, follow-ups build on earlier ones, answers appear word by word and a new chat can be started. The thread lives in the open page only | §1; §2.4 follow-up rule, cap rule, what-leaves-the-site rule, notes-only rule, usage-count rule; §5 cap constraint, no-other-data constraint, no-new-package constraint, 375 px and themes; §6 lines 4, 5, 6, 10; §6 line 9 in part (plain message, earlier turns unchanged) | ~7 | `ask-several-courses` | External service, already approved: Anthropic receives the capped earlier turns and streams the reply, plain `fetch`, no package, no variable. Docs amendment approved (last row) |
| `saved-ask-conversations` | Reopen past conversations | See past chats in a list, reopen and continue one, or delete one after confirming | §1; §2.4 owner-only, storage, delete and quiz-never-stored rules; §2.5 all four; §5 owner-only, no-public-reach, saved-in-full, no-partial-save, delete, no-wording-in-count, public-site-unchanged constraints; §6 lines 7, 8, 9, 11, 12 | ~8 | `ask-follow-ups-in-a-chat` | Data store, already approved: one new table (or a pair) in the existing Supabase database, by a new migration and on first use. Docs amendment approved (last row) |

## Run order

Dependency order, earliest first. Status is one of `pending`, `written`, `BLOCKED: <what it needs>`.

| # | Slug | Why here | Status |
| --- | --- | --- | --- |
| 59 | `ask-several-courses` | Smallest, and it stands on its own. It settles the course shape (a set) before a conversation has to carry it | written |
| 60 | `ask-follow-ups-in-a-chat` | Turns the single answer into a thread. It settles what a turn is and what is sent for a follow-up before anything is stored | written |
| 61 | `saved-ask-conversations` | Stores the thread whose shape the two slices before it fixed. It is the only slice with a new table, and it amends the "never stored" rule | written |

Each position is after the last existing row (58) of the `CLAUDE.md` order table; none is placed between or before existing rows.

## Coverage of the intent

Intent §2.4 business rules:

| Intent line | Slice(s) |
| --- | --- |
| §2.4 Only the owner can see, use, open or delete a conversation | `saved-ask-conversations` |
| §2.4 Conversations stored privately until the owner deletes them; delete asks confirmation and is permanent | `saved-ask-conversations` |
| §2.4 Quiz, flashcard and summary results never stored; usage count records no wording | `ask-several-courses` and `ask-follow-ups-in-a-chat` (unchanged, kept by their scenarios), `saved-ask-conversations` (the new table stores no study result and no wording in the count) |
| §2.4 A follow-up builds on earlier turns, only the most recent up to a fixed cap | `ask-follow-ups-in-a-chat` |
| §2.4 Earlier turns of the same conversation go to Anthropic; nothing else new leaves the site | `ask-follow-ups-in-a-chat` |
| §2.4 An answer is written only from notes and posts, lists its sources, says when not covered | `ask-several-courses`, `ask-follow-ups-in-a-chat` |
| §2.4 Any number of courses; courses picked means those notes only and no posts; none picked means all notes and posts | `ask-several-courses` |
| §2.4 The multi-course choice is the Ask area only | `ask-several-courses` (Study area untouched, one scenario) |
| §2.4 Every answered question, follow-ups included, counts once; no refusal for cost | `ask-several-courses` (single), `ask-follow-ups-in-a-chat` (follow-ups) |

Intent §5 hard constraints:

| Intent line | Slice(s) |
| --- | --- |
| §5.1 Only the owner can list, open, continue or delete; refused before anything is read, stored or sent | `saved-ask-conversations` (list, open, delete, save); `ask-follow-ups-in-a-chat` (continue: the ask route's owner check stays first) |
| §5.2 No saved question, answer or title reachable from any public page, address, feed or sitemap | `saved-ask-conversations` |
| §5.3 A finished question and answer saved in full and in order; reopening shows exactly them with sources | `saved-ask-conversations` |
| §5.4 A failed or cut-off answer is never saved as finished; plain message; can be asked again | `ask-follow-ups-in-a-chat` (plain message, ask again, thread unchanged), `saved-ask-conversations` (nothing partial is stored) |
| §5.5 Courses picked: only those courses' notes, no posts, every listed source in a picked course | `ask-several-courses`; held for each turn by `ask-follow-ups-in-a-chat` |
| §5.6 After a confirmed delete the conversation is not in the list and cannot be opened | `saved-ask-conversations` |
| §5.7 A follow-up sends no more than the cap of earlier turns and never another conversation's | `ask-follow-ups-in-a-chat` |
| §5.8 Only note text, post text, questions and earlier turns of the same conversation go out; nothing else | `ask-several-courses`, `ask-follow-ups-in-a-chat`, `saved-ask-conversations` |
| §5.9 Study results never stored; the count stores no wording | `saved-ask-conversations` (and kept by the other two) |
| §5.10 No new package, no other outside service, no secret in the repo, stand-ins in the test run | all three |
| §5.11 Public site unchanged: loads no knowledge base or admin code, reads no new data | `saved-ask-conversations` (the only slice with a new route and table); kept by the other two |
| §5.12 375 px with no sideways scrolling; light and dark themes, tokens only | all three (every new or changed screen) |

Intent §6 definition of done:

| Intent line | Slice(s) |
| --- | --- |
| §6.1 Type to filter, pick two or more courses, ask; sources only from them | `ask-several-courses` |
| §6.2 Courses picked, a question about a post or an unpicked course gets "not covered" | `ask-several-courses` |
| §6.3 No course picked, any note or post still answers | `ask-several-courses` |
| §6.4 A follow-up refers to an earlier turn without restating it and is answered below it | `ask-follow-ups-in-a-chat` |
| §6.5 Answer appears word by word, sources appear when it finishes | `ask-follow-ups-in-a-chat` |
| §6.6 Start a new conversation; its first question does not use the previous turns | `ask-follow-ups-in-a-chat` |
| §6.7 After closing and reopening the panel, past conversations are listed; opening shows every turn with sources; a further follow-up works | `saved-ask-conversations` |
| §6.8 Delete after confirming; gone from the list; cannot be opened | `saved-ask-conversations` |
| §6.9 Failure partway: plain message, no partial answer saved, earlier turns unchanged | `ask-follow-ups-in-a-chat` (message, unchanged thread), `saved-ask-conversations` (nothing partial saved) |
| §6.10 Each answered question, follow-ups included, adds one to the day's count | `ask-follow-ups-in-a-chat` (follow-ups), `ask-several-courses` (questions) |
| §6.11 Signed out or another Google account: every conversation request refused, no conversation text | `saved-ask-conversations` |
| §6.12 Study area still has a single course choice and stores nothing; public site, blog, feeds, sitemap unchanged | `ask-several-courses` (Study area), `saved-ask-conversations` (public site) |

## Decisions

1. [human: intent §4] The turn cap: the most recent turns up to a fixed cap of about 10 turns, picked by the slice author and named once in the spec; older turns are not sent and not remembered in a very long conversation.
2. [human: intent §2.4, §6] Answers appear word by word: the answer service streams the reply with a plain `fetch` (no package), and the chat shows it as it arrives. This lands in `ask-follow-ups-in-a-chat`, the slice that turns the single answer into a thread. Sources appear when the answer finishes.
3. [human: intent §2.4, §5] The answer is saved only once it has finished; a failure or cut-off partway shows a plain message and keeps nothing (the stream runs inside the hosting plan's function time limit, intent §8).
4. [human: intent §3, §2.4] The Study area keeps its single course choice and stores nothing; no multi-course there.
5. [human: intent §8] Scale is one owner and tens to hundreds of conversations: no paging, no search within conversations, no concurrency handling beyond "the last save wins".
6. [auto] Retrieval for a follow-up: search with the follow-up plus the questions of the most recent turns (not their answers), so a vague "what about the second one?" still finds the right notes; only note text, post text and the typed words go to DeepInfra. Why: intent §8 asks for enough recent context and §5.8 limits what leaves the site.
7. [auto] A conversation is named from its first question, trimmed to about 60 characters, with no rename. Why: intent §8 leaves naming to the agent and the simple option needs no extra screen.
8. [auto] The course choice may change between turns of one conversation; each turn stores the courses it was asked with, and each turn's sources belong to that turn's courses. Why: the intent stores "the courses chosen" with the turns, and a per-turn choice needs no extra rule.
9. [auto] A saved source whose note or post was deleted since shows its stored title with a plain "no longer available" and does not open. Why: the stored conversation must show exactly what was seen (§5.3), and a dead link is the plain outcome.
10. [auto] Course-empty reply with several courses: a picked course with no notes is ignored when at least one picked course has notes; the course-empty reply is given only when none of the picked courses has a searchable note, and it names the picked courses. Why: the simplest rule that never answers from an unpicked course (§5.5).
11. [auto] Saved conversations are not part of the global search. Why: not asked by the intent, and §8 says no search within conversations unless a slice needs it.
12. [auto] The three slices, in the owner's approved order 59, 60, 61, stay as decided; the thread lives in the open page only in slice 60, and storage arrives only in slice 61. Why: owner-approved at gate A0 and nothing in the intent changes it.

## Human-only

From intent §7, copied verbatim. Nothing attempts them.

- Merge the pull request into `develop`. The new table reaches SIT and production only through the existing database workflow.
- Manual check with real keys: hold a three-turn conversation about real course notes, and judge that the follow-ups are understood and the answers are correct, cited and type out word by word.
- Judge whether the turn cap feels right in real use (long enough that follow-ups work, short enough that cost is acceptable), and ask for a change if not.

## Rejected splits

- **Chat and saving as one feature.** It would add the table, the follow-up behaviour and the conversation list at once: about 12 scenarios and a new storage boundary, which fails sizing tests 2 and 4.
- **Saving before chat.** Saved single answers would fix a stored shape that the chat would then change.
- **A separate feature for deleting a conversation.** Delete is one confirm-before-delete scenario on the conversation list and is not useful without the list. It stays in `saved-ask-conversations`.
- **Multi-course for the Study area too.** Left out by owner ruling (Ask only for now; intent §3).
- **A separate streaming slice.** Word-by-word output with no thread to show it in is not something the owner could act out; it lives in `ask-follow-ups-in-a-chat`.

## Open findings

None. Every pre-approved decision the slices need is in intent §4 (no new dependency, no new variable, Anthropic receiving capped earlier turns and streaming, one new table or pair, and the standing-doc amendments), so no slice is BLOCKED. No non-goal is needed to serve any line.

Notes for the slice authors (not findings):

- `ask-several-courses`: the multi-select needs no package; build it with what the site has (intent §4). Update the e2e specs that drive the old radio group.
- `ask-follow-ups-in-a-chat`: pick the cap (about 10 turns) and state it in one place; the thread is held in the open page only, so closing the page loses it until `saved-ask-conversations`. Streaming inside the function time limit must end in the plain message if cut off.
- `saved-ask-conversations`: the table needs a migration and a first-use step that agree (`if not exists`); the conversation routes run the owner check first, before the query or body is read; a restored or reopened conversation continues with the same capped turns.
