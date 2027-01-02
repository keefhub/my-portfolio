# The assistant understands free wording and drafts from points: decomposition

- **Intent:** `docs/requirements/assistant-understands-free-wording-intent.md`
- **Date:** 2027-01-02

## Restatement

The owner can tell the Overview assistant things in everyday wording, or give it rough points, and in every section it covers gets a correct marked proposal, a correct answer or one short question, with nothing saved before Approve (intent §1: matches).

## Impact analysis

### Touched modules

| Path | read / write | Why |
| --- | --- | --- |
| `src/lib/admin/assistantText.ts`, `assistantReader.ts` | write | The shared typed-in checks (a value must appear in the message) and `findTarget` (equal, then contains) are what refuse everyday wording and loose names |
| `src/lib/admin/assistant.ts`, `assistantLists.ts`, `assistantListFields.ts`, `assistantSection*.ts`, `assistantNotes.ts`, `assistantPosts.ts`, `assistantProfile.ts`, `assistantMoney*.ts`, `assistantSubscription*.ts`, `assistantAnswers.ts`, `assistantMonth.ts`, `assistantSuggest.ts` | write | Each section has its own checks, word lists and "try rewording it" reply; each takes the shared rule |
| `src/lib/admin/assistantQuestion.ts`, `assistantThread.ts`, `assistantFamilies.ts`, `assistantTaskState.ts` | write | Which-one questions, kept points, longer turns, follow-ups after Approve, task move and task questions |
| `src/lib/server/answer.ts`, `answerStandIn.ts` | write | The assistant's fixed instruction, reply size and time budget; the stand-in must report a cut-off reply |
| `src/lib/server/assistantStore.ts`, `assistantBoard.ts`, `src/app/api/admin/assistant/route.ts` | write | Request limits, fresh reads for name matching and task answers; owner check stays first |
| `src/app/components/admin/AssistantChat.tsx`, `AssistantCardParts.tsx`, `Assistant*Cards.tsx` | write | The worked-out mark, the unbacked-fact problem, the move card, the longer message box |
| `src/lib/admin/taskOverview.ts`, `taskDue.ts`, `singaporeDay.ts` | read | Task answers count the same tasks as the My tasks card |
| The task move route and the other sections' save routes | read | Every save stays on the existing owner-only routes |
| `e2e/` | write | One spec per slice; older assertions that require a refusal for now-accepted wording change |
| `CLAUDE.md`, `Reference.md`, `docs/features/OVERVIEW.md`, `docs/factory/extension-points.md` | write | The exact-words rules and the "cannot move a task" statements become false |

### New surface

No table, column, stored key, route, dependency or setting. New in the open page only: which words a worked-out value came from, and what was last approved. New wire content on `/api/admin/assistant/` (longer message, move proposal, task answers). Limits that change: the message limit (2,000 characters today), the reply token limit (1,536), the earlier-reply limit (9,000 bytes). Persisted today: nothing about the chat.

### Migration risk

None. Nothing stored changes.

### What already covers part of this

Add, change and delete proposals in every section, the "Suggested" mark, the which-one and missing-fact questions, follow-ups on an open proposal, SGD and current-month defaults, and Subscriptions questions are built. This goal loosens what they accept and adds drafting from points, follow-ups after Approve, task move and finish, and task questions.

## Slices

| Slug | Title | User goal | Intent lines served | Scenarios (est.) | Depends on | Needs (intent §4) |
| --- | --- | --- | --- | --- | --- | --- |
| assistant-works-out-values-from-wording | Values in everyday wording are understood and marked | Type facts my own way (number words, "1.2k", "ringgit", "last month", a short form, a typo) and see each worked-out value with the words it came from | §1, §2.4 (never refused for wording, worked out and marked, asked not guessed, defaults, unclear part named, same in every section), §2.5, §5 (marked, never invented, messages that work today), DoD 1 (add, set and change values), 2, 3 (add and income examples), 4, 12, 13, 14, 15, 20 | 7 | none | Worked-out values replace the exact-words rule (approved) |
| assistant-finds-loosely-named-entries | A loosely named entry is found and shown in full | Change or delete an entry by typo, short form, word order or part of its title, and be asked which when several or only a weak one fits | §1, §2.4 (loose names, which one), §2.5, §5 (full stored name, no proposal until picked, no stored data sent), DoD 1 (change and delete), 2, 3 (the "DBS Altitude" example), 16, 17, 19 | 7 | assistant-works-out-values-from-wording | none (matching on the site, §4 row 3) |
| assistant-drafts-experience-from-points | A whole experience entry is drafted from rough points | Paste points about a job and get a full entry, answer one question for what is missing, and adjust the draft | §1, §2.4 (drafting, every point used, nothing added, one question keeps points, adjust, pasted points), §5 (draft holds nothing the words do not give), DoD 5, 6, 7, 8, 9, 11 | 7 | assistant-works-out-values-from-wording | Longer messages and replies (approved) |
| assistant-drafts-entries-from-points | The other written entries are drafted from points | Give rough points for a task, project, tech stack category, profile paragraph, blog post or study note and get a full draft | §2.4 (drafting wherever there is text, too-long reply, same in every section), §5 (nothing invented, never publishes), DoD 2, 10, 25 | 7 | assistant-drafts-experience-from-points | Longer messages and replies (approved) |
| assistant-follows-up-after-approve | Keep talking about what was just approved | Say "now make it high priority" after Approve and get a new proposal for the same entry, and be told what was left out of a two-change message | §2.4 (refer to approved change, one change per message), §5 (no stored data sent, Approve on that exact proposal), DoD 18, 21, 26 | 6 | assistant-works-out-values-from-wording, assistant-finds-loosely-named-entries, assistant-drafts-experience-from-points, assistant-drafts-entries-from-points | none |
| assistant-moves-and-answers-tasks | Move or finish a task and ask about tasks | Say I am done with or have started a task, and ask what is due or in a column | §2.4 (move and finish, task questions), §5 (no move before Approve, full name, answers read fresh and change nothing), DoD 22, 23, 24 | 7 | assistant-finds-loosely-named-entries, assistant-follows-up-after-approve | none |

DoD lines are numbered in the order of the checkboxes of intent §6 (see the coverage table).

## Run order

| # | Slug | Why here | Status |
| --- | --- | --- | --- |
| 137 | assistant-works-out-values-from-wording | Carries the one shared rule for worked-out values, the mark and the named-unclear-part reply that every later slice uses | written |
| 138 | assistant-finds-loosely-named-entries | One shared loose match for every section; follow-ups and task moves name entries through it | written |
| 139 | assistant-drafts-experience-from-points | The owner's main complaint; needs worked-out months; settles drafting, the unbacked-fact problem, kept points and the longer message | written |
| 140 | assistant-drafts-entries-from-points | Reuses the drafting rules on the other written entries and handles replies that are still too long | written |
| 141 | assistant-follows-up-after-approve | Works across every proposal, so it follows the slices that shape proposals and names | written |
| 142 | assistant-moves-and-answers-tasks | Last: needs loose task names and follow-ups; adds the only new action and answers | written |

## Coverage of the intent

| Intent line (§5 constraint or §6 definition of done) | Slice(s) |
| --- | --- |
| §5 Nothing created, changed, moved, finished or deleted before Approve; delete still confirmed | every slice; move and finish in assistant-moves-and-answers-tasks |
| §5 Every worked-out fact marked with the owner's words | assistant-works-out-values-from-wording (the mark), then every slice |
| §5 A draft holds nothing the words do not give | assistant-drafts-experience-from-points, assistant-drafts-entries-from-points |
| §5 No price, amount, currency, date, month, link, email, company or person invented | assistant-works-out-values-from-wording, both drafting slices |
| §5 Change, move or delete shows the full stored name | assistant-finds-loosely-named-entries, assistant-moves-and-answers-tasks |
| §5 No proposal until the owner has picked among equal matches | assistant-finds-loosely-named-entries |
| §5 No more stored data to any outside service | every slice; checked in assistant-finds-loosely-named-entries and assistant-follows-up-after-approve |
| §5 Task answers written on the site from fresh data, change nothing | assistant-moves-and-answers-tasks |
| §5 Never publishes | every slice; assistant-drafts-entries-from-points (posts) |
| §5 Owner-only, refused before anything is read or sent | every slice (the route's owner check stays first) |
| §5 The request writes nothing; saves go through existing routes | every slice |
| §5 Messages that work today give the same proposals | every slice |
| DoD 1 add, set, change, delete in free wording for all fourteen kinds | assistant-works-out-values-from-wording (add, set, change), assistant-finds-loosely-named-entries (change, delete) |
| DoD 2 mark, missing-fact question, which-one question and unclear reply the same everywhere | assistant-works-out-values-from-wording, assistant-finds-loosely-named-entries, assistant-drafts-entries-from-points |
| DoD 3 "add js to front end", "aws saa", "5k a month", "twenty on dbs", "dbs altitute" | assistant-works-out-values-from-wording; "dbs altitute" and "front end" matching in assistant-finds-loosely-named-entries |
| DoD 4 "what did I spend on dbs last month", "what's left over this month" | assistant-works-out-values-from-wording |
| DoD 5 one experience proposal from the job points | assistant-drafts-experience-from-points |
| DoD 6 "last March", "Mar 25", "I joined in March 2025 and I'm still there" | assistant-drafts-experience-from-points |
| DoD 7 no start month gives one question and keeps every point | assistant-drafts-experience-from-points |
| DoD 8 "make the description shorter" | assistant-drafts-experience-from-points |
| DoD 9 unbacked figure, tool or link is a problem before Approve | assistant-drafts-experience-from-points |
| DoD 10 project, profile paragraph, blog post and study note drafts | assistant-drafts-entries-from-points |
| DoD 11 a pasted page of points | assistant-drafts-experience-from-points |
| DoD 12 netflix "fifteen a month" | assistant-works-out-values-from-wording |
| DoD 13 netflix "15 ringgit a month" | assistant-works-out-values-from-wording |
| DoD 14 "1.2k on DBS last month" | assistant-works-out-values-from-wording |
| DoD 15 a subscription with no price still asks | assistant-works-out-values-from-wording |
| DoD 16 "delete dentist appt" | assistant-finds-loosely-named-entries |
| DoD 17 misspelt name or changed word order in every section | assistant-finds-loosely-named-entries |
| DoD 18 follow-up on an open or just approved proposal in every section | assistant-follows-up-after-approve |
| DoD 19 two matches listed, and the answer leads to the proposal | assistant-finds-loosely-named-entries |
| DoD 20 a message that cannot be worked out names the unclear part | assistant-works-out-values-from-wording |
| DoD 21 after a task is approved, "now make it high priority" | assistant-follows-up-after-approve |
| DoD 22 "I'm done with the dentist appointment" | assistant-moves-and-answers-tasks |
| DoD 23 "Start the report" | assistant-moves-and-answers-tasks |
| DoD 24 "What's due this week?" matches the My tasks card | assistant-moves-and-answers-tasks |
| DoD 25 long draft gives a proposal; still too long says so | assistant-drafts-entries-from-points |
| DoD 26 two changes give one proposal and a left-out line | assistant-follows-up-after-approve |

## Decisions

1. [human: intent §4] A value may be worked out from the owner's words and is then marked with those words; this replaces the exact-words rule. Amend the standing documents and the three earlier intents' rules in the slice that first makes them false.
2. [human: intent §4] Longer owner messages and longer assistant replies are allowed; no new dependency, setting or outside service.
3. [human: intent §8] One shared rule that every section uses, and that a later section gets too, not more words added to the word lists. The design stage names it in the extension points.
4. [human: intent §3] One proposed change per message; no bulk approval, undo, saved chats, voice, or questions outside Tasks and Subscriptions.
5. [auto] Split by what the owner does (state facts, name an entry, draft, follow up, move and ask), not by section. Why: the intent wants identical behaviour in every section, and a per-section split would need more than six slices and let them drift.
6. [auto] Experience drafting is its own slice before the other drafts. Why: it is the owner's stated failure and proves the drafting rules on one entry first.
7. [auto] Subscriptions questions with relative months go in the first slice. Why: they fail for the same month wording and need no new question kind unless the design finds one.
8. [auto] "It" after Approve is resolved on the site from what was just approved, kept in the open page only; no stored name or value is added to what Anthropic gets. Why: intent §5 forbids sending more stored data.
9. [auto] The slices are larger than the usual four sizing tests would like in files touched, but each stays within about seven scenarios and adds no stored key or table. Why: the six-slice cap.
10. [human: intent §8] Older tests that require a refusal for wording now accepted are updated; their safety checks (nothing invented, nothing saved without Approve) stay.
11. [human: intent §8] The model never works out a calendar date; the site does, in Singapore days.

## Human-only

- Trying about 20 messages in the owner's own words in SIT with the real Anthropic key: the automated tests use scripted replies and cannot show how well the real model understands.
- Watching the Anthropic bill after the change.
- Merging the pull request.

## Rejected splits

- A first slice holding only the shared matching and value rules: a layer nobody could act out.
- One slice per section (tasks, lists, profile and posts, notes, money): more than six, and the same behaviour would be built several times.
- Move and finish apart from task questions: would need a seventh slice; both are on the Tasks board and share loose task naming.

## Open findings

None.
