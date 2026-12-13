# Overview assistant: decomposition

- **Intent:** `docs/requirements/overview-assistant-intent.md`
- **Date:** 2026-12-11

## Restatement

The owner types a plain instruction into a chat in the panel's Overview, sees the complete proposed change (create, edit or delete) for tasks, the profile, the list sections, blog drafts or study notes, and the change is saved through the existing owner-only saves only after the owner approves it (intent §1).

## Impact analysis

### Touched modules

| Path | read / write | Why |
| --- | --- | --- |
| `src/app/components/admin/Overview.tsx` | write | Hosts the chat below the My tasks card |
| `src/app/components/admin/MyTasksCard.tsx` | read | Pattern for an Overview card that loads on open |
| `src/lib/server/answer.ts`, `answerStandIn.ts`, `standInMarkers.ts` | read, write | The only place that names `ANTHROPIC_API_KEY` and the Anthropic address; the assistant call (model `claude-sonnet-5-5`) and its stand-in are added beside the Ask call, Ask stays on `claude-haiku-5-5` |
| `src/app/api/admin/**` (new `assistant/` route) | write | Owner-only route that turns an instruction into a proposal; uses `src/lib/server/adminRoute.ts` owner check first |
| `src/lib/server/taskStore.ts`, `taskTagStore.ts`, `taskChecklistStore.ts`, `taskColumnStore.ts` | read | Read the board so the proposal names real columns, tags and tasks |
| `src/lib/server/listStore.ts`, `postStore.ts`, `noteStore.ts`, `profile.ts` | read | Read the named entry for an edit or delete proposal |
| `/api/admin/tasks/`, `/api/admin/tasks/tags/`, `/api/admin/tasks/checklist/`, `/api/admin/experience/`, `/projects/`, `/certifications/`, `/tech-stack/`, `/profile/`, `/blog-posts/`, `/study-notes/` | read (called) | The browser saves an approved change through these existing routes; no new write path |
| `src/lib/admin/` (new assistant rules module) | write | Proposal shape, field rules, the allowed sections |
| `playwright.config.ts` | write | Reuses the existing `ANTHROPIC_API_KEY` stand-in; may add a test-run marker for the assistant stand-in |
| `CLAUDE.md`, `docs/features/OVERVIEW.md` | write | Amend: key reader list, model note, Anthropic data-flow rule (see Decisions 1, 2) |

### New surface

- One owner-only route `/api/admin/assistant/` (POST), dynamic; under `src/app/api/admin/` as the gate requires.
- One chat panel in the Overview (client component, admin only, never loaded by a public page).
- A proposal type: kind (create, edit, delete), section, target (id), and field-by-field values (old and new for an edit).
- A stand-in assistant answer (`stand-in:` pattern of Ask) for tests.
- Persisted: nothing new. The chat lives in the open page (Decision 3). No table, no migration, no setting, no dependency.

### Migration risk

None. No stored data changes shape.

### What already covers part of this

- Ask (`answer.ts`, `AskPanel.tsx`, `/api/admin/study-notes/ask/`) already calls Anthropic with plain `fetch` and has a stand-in; the assistant copies the pattern.
- Every target save already exists: the task, tag, checklist, list, profile, post and note routes, with validation, saved versions and searching set-up. The My tasks card already reads the board in the browser on Overview open.
- Nothing yet turns text into a proposed change.

## Slices

| Slug | Title | User goal | Intent lines served | Scenarios (est.) | Depends on | Needs (intent §4) |
| --- | --- | --- | --- | --- | --- | --- |
| `assistant-adds-task` | Add a task from a chat instruction | Type one sentence in the Overview chat, see the proposed task with every field, Approve to save it, Reject to drop it, a plain message when the service fails | §1; §2.4 (owner-only, approve first, no publish, plain text, Anthropic only); §5 all but delete; §6 lines 1, 4, 8, 9, 10 | 9 | none | Claude Sonnet 5.5 via Anthropic (approved); `ANTHROPIC_API_KEY` (approved, existing) |
| `assistant-edits-and-deletes-tasks` | Change or delete a named task from the chat | Reword, re-date or re-tag a task, or delete it, after seeing the old and new values or the named task | §1; §2.4 (delete confirm); §5 (delete, wrong entry); §6 line 5 | 7 | `assistant-adds-task` | none beyond slice 1 |
| `assistant-manages-certifications` | Add, change or delete a certification from the chat | "Add my AWS cert, issued March 2026"; reword a description with old and new shown and a saved version kept; delete with confirmation; public site unchanged until Publish | §1; §2.4; §5; §6 lines 2, 3 | 8 | `assistant-adds-task` | none beyond slice 1 |
| `assistant-manages-other-lists` | Add, change or delete experience, projects and tech stack entries | Same instruction flow for the other three list sections | §1; §2.4 ("list sections"); §5 | 7 | `assistant-manages-certifications` | none beyond slice 1 |
| `assistant-edits-profile` | Change the profile from the chat | Reword the profile text with old and new shown; saved version of the old one kept; no create or delete | §1; §2.4 (profile); §5 | 5 | `assistant-manages-certifications` | none beyond slice 1 |
| `assistant-drafts-blog-posts` | Create or change a blog post draft from the chat | A post made by the assistant is a draft and is absent from `/blog/` until Publish; edits and deletes of a named post with confirmation | §1; §2.4 (posts as drafts, never publish); §5; §6 line 6 | 7 | `assistant-manages-certifications` | none beyond slice 1 |
| `assistant-writes-study-notes` | Create, change or delete a study note from the chat | A note made by the assistant appears in the Knowledge base under its course, is set up for searching by the normal save | §1; §2.4 (study notes); §5; §6 line 7 | 7 | `assistant-manages-certifications` | none beyond slice 1 |

## Run order

| # | Slug | Why here | Status |
| --- | --- | --- | --- |
| 82 | `assistant-adds-task` | Carries everything the others reuse: the chat, the owner-only route, the Sonnet call and its stand-in, the proposal card, Approve and Reject, the failure message, and the amendments to the standing rules | pending |
| 83 | `assistant-edits-and-deletes-tasks` | Settles the edit (old and new) and delete-confirm patterns on the section the first slice already covers | pending |
| 84 | `assistant-manages-certifications` | First list section; reuses the edit and delete patterns, and proves saved versions and "public site unchanged until Publish" | pending |
| 85 | `assistant-manages-other-lists` | Same pattern across experience, projects and tech stack; small once certifications exist | pending |
| 86 | `assistant-edits-profile` | One record, edit only; reuses the list edit pattern | pending |
| 87 | `assistant-drafts-blog-posts` | Adds the draft rule and the post slug rule; independent of the two slices before it | pending |
| 88 | `assistant-writes-study-notes` | Last; a note save triggers the searching set-up, which the proposal must not bypass | pending |

## Coverage of the intent

| Intent line (§5 constraint or §6 definition of done) | Slice(s) |
| --- | --- |
| §5 Owner-only assistant and route, refused before anything is read or sent | `assistant-adds-task` (route is built there; every later slice's spec repeats the check for its sections) |
| §5 No change until Approve on that exact change | `assistant-adds-task`, then each slice for its sections |
| §5 Delete only after the owner confirms the named item | `assistant-edits-and-deletes-tasks`, `assistant-manages-certifications`, `assistant-manages-other-lists`, `assistant-drafts-blog-posts`, `assistant-writes-study-notes` |
| §5 Never calls Publish; public site unchanged until Publish | `assistant-adds-task` (no Publish call in the code), `assistant-manages-certifications` (checked on the public page), `assistant-drafts-blog-posts` |
| §5 Every save through the existing owner-only routes and services | every slice |
| §5 Only Anthropic receives content; key never to browser or log | `assistant-adds-task` |
| §5 Nothing outside the listed sections changed | `assistant-adds-task` (the route's allowed-section list is fixed there and a negative test refuses images, Ask chats, usage, reminders, settings); each later slice adds its section |
| §5 Service unavailable or bad answer: nothing saved, plain message | `assistant-adds-task` |
| §5 No public page loads the assistant's code | `assistant-adds-task` (the import rules and the built-page check) |
| §6.1 Task add with fields, appears on board | `assistant-adds-task` |
| §6.2 Certification add, in the list, not public before Publish | `assistant-manages-certifications` |
| §6.3 Description change shows old and new, saved version exists | `assistant-manages-certifications` |
| §6.4 Reject leaves every entry unchanged | `assistant-adds-task` (and repeated per slice) |
| §6.5 Delete a named task after confirmation | `assistant-edits-and-deletes-tasks` |
| §6.6 Blog post by assistant is a draft | `assistant-drafts-blog-posts` |
| §6.7 Study note appears under its course | `assistant-writes-study-notes` |
| §6.8 Signed-out or non-owner request refused, nothing sent | `assistant-adds-task` |
| §6.9 Answer service unavailable: plain message, nothing changes | `assistant-adds-task` |
| §6.10 No emoji, no text beyond the instruction (stand-in) | `assistant-adds-task` (the check helper), applied in every later slice's scripted instructions |

## Decisions

1. [auto] Where the Sonnet call lives: a new exported function in `src/lib/server/answer.ts` with its own model constant, because CLAUDE.md names `answer.ts` as the only reader of `ANTHROPIC_API_KEY` and the Anthropic address, and the intent adds no setting. Why: keeps the one-reader rule and the "key never logged" property intact.
2. [auto] Standing docs: the first slice amends CLAUDE.md (model note, Anthropic data-flow) and `OVERVIEW.md` §2 items 14 and 19, which say the answer model is Haiku and that task text goes to Anthropic only for Ask. Why: the intent (§2.4, §4) rules otherwise, and a doc that stays false misleads later runs.
3. [auto] The chat is not stored: it lives in the open page and is lost on reload. Why: intent §8 says keep it in the page unless needed; a stored chat would add a table and a data-retention rule.
4. [human: intent §4] Model for the assistant is `claude-sonnet-5-5`; Ask stays on `claude-haiku-5-5`. No dependency, no new setting.
5. [auto] Two calls per instruction at most: the route reads what the instruction needs (the board's columns and tags, or the named entry) and sends the instruction with only those records to Anthropic; the reply is a structured proposal that the route validates against the section's own rules before it is shown. Why: proposals that fail the section's rules must never reach Approve.
6. [auto] Approve is done by the browser calling the existing save route for that section with the proposal's values; the assistant route itself writes nothing. Why: intent §5 (no write path that bypasses the existing rules) and "route never saves" is testable.
7. [auto] A named entry that matches zero or more than one entry is not guessed: the assistant asks which one, in chat, and proposes nothing. Why: intent §2.5 (wrong entry changed or deleted).
8. [auto] An instruction that asks for something outside §2.4 (publish, images, Ask chats, usage, reminders, settings) is answered in chat as not something it can do, with no proposal. Why: non-goals and §5.
9. [auto] A date the owner gives as a weekday or relative day ("Friday") is resolved in Singapore days with `src/lib/admin/singaporeDay.ts` and shown as a full date in the proposal; a field the instruction does not imply is left empty, never invented. Why: intent §2.4 and §2.5 (no invented facts).
10. [auto] Blog posts: create always sets draft; an edit never changes a published post's status in the proposal, and the card shows its status. Why: intent §6.6 and "never publishes".
11. [auto] Study-note edits and creates are saved through the normal note save, so searching set-up runs as it does for a typed note and a restore-style version is kept. Why: intent §2.4 (existing saves apply unchanged).
12. [auto] The family split is tasks (add, then edit and delete), certifications, other lists, profile, posts, notes. Certifications come first among sections because §6 names them. Why: dependency and the definition of done.
13. [auto] The browser sends no section content to the route except the owner's instruction and, for a follow-up in the same open chat, its earlier turns; the route reads records itself. Why: one reader of the database, one place for the owner check.

## Human-only

- Judging, on the live panel, that real proposals read as plain and unslopped (the tests use a stand-in answer service).
- Watching the Anthropic bill after the first weeks.
- `ANTHROPIC_API_KEY` is already set by the owner in Vercel; no new secret.

## Rejected splits

- One slice for the chat and a second for task creation: the chat alone shows nothing the owner can act out, so it is a layer-only foundation.
- One slice per list section (experience, projects, tech stack): each adds only a field table; merged into one slice after certifications.
- Separate "approve" and "reject" slices: they share one card and cannot be shown apart.
- A slice for "delete across all sections": delete is part of each section's slice so each can be acted out.

## Open findings

Left open after the one coverage-review round (`.run-logs/overview-assistant/discover-review.md`); the pull request carries them.

- `assistant-adds-task` now has 11 scenarios, above the usual size for one slice; kept whole because it carries the chat, the route and the safety rules every later slice reuses. [auto]
- Intent §2.4 "every task field": setting a task's links and its repeats from the chat is stated in an assumption of `assistant-adds-task` (16) and `assistant-edits-and-deletes-tasks`, but no scenario tests it; sprint, description and checklist are tested.
- Interface words differ between stories (Approve/Reject versus confirm/cancel for deletes); the spec of each later slice should use the words the first slice settles. [auto]
