# The Overview assistant fills in what the owner left out: decomposition

- **Intent:** `docs/requirements/assistant-fills-missing-fields-intent.md`
- **Date:** 2026-12-14

## Restatement

When the owner asks the Overview assistant to add or change something in any covered section, it fills the judgement fields the owner left out as marked suggestions, asks one short question when a needed fact cannot be guessed or the instruction is ambiguous, and lets the owner adjust the one open proposal by replying in the chat before Approve (intent §1: matches).

## Impact analysis

### Touched modules

| Path | read / write | Why |
| --- | --- | --- |
| `src/lib/server/answer.ts` | write | The assistant's fixed instruction (currently "leave every field the instruction does not state as null or empty"), the request body (earlier turns, task summary), the reply shape (proposal or question) |
| `src/app/api/admin/assistant/route.ts` | write | Accepts earlier turns and the open proposal; keeps the owner check first; reads the task summary |
| `src/lib/server/assistantBoard.ts`, `assistantReader.ts`, `assistantStore.ts` | write | Build the task summary (at most 30 tasks, title, priority, points, tags; column and sprint names); never description, notes, checklist, time, links |
| `src/lib/server/assistantParse.ts`, `assistantFamilies.ts`, `assistantFamily.ts` | write | Parse a suggested value, a question reply and a follow-up that updates the same proposal |
| `src/lib/server/assistantLists.ts`, `assistantNotes.ts`, `assistantPosts.ts`, `assistantProfile.ts`, `assistantSection*.ts` | write | Per-section builders mark suggested values and refuse an invented fact |
| `src/lib/admin/assistantClient.ts`, `assistantTaskState.ts`, `assistantTaskWire.ts`, `assistantListFields.ts` | write | Send earlier turns, keep the open proposal, apply the reply |
| `src/app/components/admin/AssistantChat.tsx`, `AssistantCardParts.tsx`, `Assistant*Cards.tsx` | write | A question turn, a "Suggested" mark on every value the owner did not type, the updated proposal replacing the old one |
| `src/lib/server/assistantApprove*`, `src/lib/admin/assistant*Approve*.ts` | read | Saves stay through each section's existing owner-only route; unchanged |
| `e2e/` | write | One spec per slice against the stand-in answer service in `playwright.config.ts` |
| `CLAUDE.md`, `docs/features/OVERVIEW.md` | write | Amend "what is sent to Anthropic" and "empty by default" (intent §4 last row) |

### New surface

No table, route, dependency or setting. The chat stays in the open page (intent §2.4). New wire fields on the existing `/api/admin/assistant/` request (earlier turns, the open proposal) and reply (a question, `suggested` markers); new request content to Anthropic (task summary, earlier turns). Persisted today: nothing about the chat.

### Migration risk

None. Nothing stored changes; saved entries keep their values.

### What already covers part of this

Every section's single-instruction add, change and delete exists (`assistant-adds-task` through `assistant-manages-subscriptions`), with the `leftOut` list and the rule "never invent a link, month, price". That rule stays and is the wall for the never-invented facts; only "leave every unstated field empty" is replaced for judgement fields.

## Slices

| Slug | Title | User goal | Intent lines served | Scenarios (est.) | Depends on | Needs (intent §4) |
| --- | --- | --- | --- | --- | --- | --- |
| assistant-chat-follow-ups | Reply in the chat to adjust the open proposal | Change a proposal by replying, nothing saved until Approve | §1, §2.4 (follow-up, chat only in page), §5 (no save before Approve, chat never stored), DoD 2 (the chat part), 7, 11 | 6 | none | Earlier turns to Anthropic (approved) |
| assistant-asks-when-unsure | The assistant asks one short question | Be asked, not guessed at, when the section or entry is ambiguous | §2.4 (ambiguous), §5, DoD 6, 11 | 5 | assistant-chat-follow-ups | none |
| assistant-suggests-task-fields | Suggested task fields from recent tasks | A one-line task instruction gives a full, marked proposal | §1, §2.4 (task fields, tag only existing, summary of 30), §5 (marked, tags, what Anthropic gets, owner-only), DoD 1, 2, 8, 9, 10 | 9 | assistant-chat-follow-ups | Task summary to Anthropic (approved) |
| assistant-suggests-list-fields | Suggested fields for certifications, experience, projects and tech stack | Complete entries from a short instruction, with no invented link, badge or date | §1, §2.4, §5 (marked, never invented), DoD 3, 5 | 7 | assistant-suggests-task-fields (the mark and the instruction rules) | none |
| assistant-suggests-profile-and-post-fields | Suggested fields for the profile and blog drafts | A profile change and a draft post with wording filled in, draft only | §1, §2.4, §5 (draft only, never publishes, no invented email), DoD 3 | 5 | assistant-suggests-task-fields | none |
| assistant-suggests-note-and-subscription-fields | Suggested fields for study notes and subscriptions | A note and a subscription filled in, asking for a missing price | §1, §2.4, §5 (no price, currency, renewal day guessed), DoD 3, 4 | 6 | assistant-asks-when-unsure, assistant-suggests-task-fields | none |

## Run order

| # | Slug | Why here | Status |
| --- | --- | --- | --- |
| 101 | assistant-chat-follow-ups | Carries the earlier-turns request, the open proposal and the amendment of the "each message alone" rule; every other slice reuses it | written |
| 102 | assistant-asks-when-unsure | Adds the question turn on the chat the first slice built; the price question and the which-one question need it | written |
| 103 | assistant-suggests-task-fields | First suggestions: carries the "Suggested" mark, the task summary and the replacement of the empty-by-default rule; also proves the whole chain on the Tasks board | written |
| 104 | assistant-suggests-list-fields | Reuses the mark and the rules on the shared list kit (certifications, experience, projects, tech stack) | written |
| 105 | assistant-suggests-profile-and-post-fields | Reuses the mark on the one-record profile and on drafts | written |
| 106 | assistant-suggests-note-and-subscription-fields | Last: the price question needs the question turn, and the note text rule is the narrowest | written |

## Coverage of the intent

| Intent line (§5 constraint or §6 definition of done) | Slice(s) |
| --- | --- |
| §5 No entry created, changed or deleted before Approve on that exact proposal; delete needs confirmation | assistant-chat-follow-ups (updated proposal is a new Approve), every later slice |
| §5 Every value the owner did not type is marked suggested | assistant-suggests-task-fields (mark), then each section slice |
| §5 Never invent link, badge, price, currency, renewal day or month, issue date, job month, email, or a name | assistant-suggests-list-fields, assistant-suggests-profile-and-post-fields, assistant-suggests-note-and-subscription-fields |
| §5 Suggested task tags only existing board tags | assistant-suggests-task-fields |
| §5 Only Anthropic receives, limited to the task summary and earlier turns | assistant-suggests-task-fields, assistant-chat-follow-ups |
| §5 Owner-only, refused before anything is read or sent | assistant-chat-follow-ups (route changes), assistant-suggests-task-fields |
| §5 Never publishes; blog post always a draft | assistant-suggests-profile-and-post-fields |
| §5 Chat never stored or logged | assistant-chat-follow-ups |
| §5 Unavailable or bad answer saves nothing, plain message | assistant-chat-follow-ups, assistant-suggests-task-fields |
| DoD 1 task add with suggestions | assistant-suggests-task-fields |
| DoD 2 reply "make it urgent and drop the checklist" | assistant-chat-follow-ups, assistant-suggests-task-fields |
| DoD 3 add for each other section filled and marked | assistant-suggests-list-fields, assistant-suggests-profile-and-post-fields, assistant-suggests-note-and-subscription-fields |
| DoD 4 subscription without price asks | assistant-suggests-note-and-subscription-fields (uses assistant-asks-when-unsure) |
| DoD 5 certification without link has no link | assistant-suggests-list-fields |
| DoD 6 two matching entries asks which | assistant-asks-when-unsure |
| DoD 7 reject or close leaves entries unchanged | assistant-chat-follow-ups |
| DoD 8 suggested tag is an existing tag | assistant-suggests-task-fields |
| DoD 9 at most 30 task summaries, no description, notes, checklist, time | assistant-suggests-task-fields |
| DoD 10 signed-out or non-owner refused, nothing sent | assistant-suggests-task-fields (route), assistant-chat-follow-ups |
| DoD 11 service unavailable, plain message, nothing changes | assistant-chat-follow-ups |

## Decisions

1. [human: intent §4] Replace the earlier "leave every field the instruction does not state empty" with the judgement-field rules: taken; amend `CLAUDE.md` and `OVERVIEW.md` in the slice that first changes the behaviour.
2. [human: intent §4] Send Anthropic up to 30 recent task summaries (title, priority, points, tags), column and sprint names, and the earlier turns of the open chat: taken; no other content leaves.
3. [auto] Slice order puts the chat first: the follow-up and the question turn are section-independent and every suggestion slice is judged by "reply and adjust". Why: the intent's DoD 2 needs both a suggestion and a reply, and a reply slice has no dependency.
4. [auto] The "Suggested" mark is built in the first suggestion slice (tasks) and reused: one shared card part, no separate foundation slice. Why: a mark with nothing suggested cannot be acted out in the app.
5. [auto] Which fields are judgement fields stays per section, listed in each story: tasks (description, priority, points, tags, checklist, due), list sections (descriptions, detail lines, tech names, tool names, excerpt-like wording), profile (about wording and headline only when asked to change), post (excerpt, tags, body), note (text structure not facts), subscription (none beyond name wording). Why: facts stay with the owner (intent §2.4).
6. [auto] Suggested due date is a weekday or relative day resolved on the server, never a date worked out by the model: unchanged from the earlier rule (intent §8).
7. [auto] Earlier turns are sent back by the browser on each message and the server holds nothing between messages. Why: intent §2.4 and §5 forbid storing the chat.
8. [auto] "Which one" and "price" questions share one question reply kind. Why: one short question plus the owner's next message is the same mechanism.
9. [auto] The task summary is read by the server from the existing task tables and capped at 30 most recently changed tasks. Why: "recent" is not defined; recent change is the simplest order the data has.
10. [auto] The e2e stand-in answer service returns suggestions from the fixed instruction text; accuracy is human-only (intent §7).
11. [auto] A suggested value the section cannot hold is shown marked and cannot be approved, as for typed values today. Why: reuses the existing section checks.

## Human-only

- Judging on the live panel that real suggestions are accurate and useful (the tests use a stand-in answer service).
- Watching the Anthropic bill after the change.
- `ANTHROPIC_API_KEY` is already set; no new secret.

## Rejected splits

- One slice per section including tasks as the last: rejected, tasks carry the summary and the mark, and DoD 1 is the headline scenario.
- A "request and reply shape" foundation slice: rejected, no owner-visible behaviour (decomposer stop rule); folded into the follow-up slice.
- Merging the follow-up and the question turn: rejected, the ambiguity and missing-price questions are a separate reply kind with their own scenarios; over the sizing limit.

## Open findings

None.
