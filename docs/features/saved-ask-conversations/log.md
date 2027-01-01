=====================================================================
Task 1 — Chats are stored, listed, opened and deleted through an owner-only route
Completed: 2026-12-06      Commit: 9166d0d

Summary: chats.ts holds the saved-turn checks and messages; a migration and chatSql.ts create ask_chats and ask_chat_turns (turns cascade on chat delete, row level security with no policy); database.ts gains runChats after runUsage; chatStore.ts lists, opens, saves into (new or existing chat) and deletes chats on the database or the stand-in, and recentTurns keeps the last 10 valid turns; the owner-only route /api/admin/study-notes/chats/ runs refusal() first in each handler.
Decisions: Chat writes use their own write queue on the main stand-in file (Decisions 13, 17, 26). recentTurns reads every turn, drops invalid ones, keeps the last 10 on both backends; CHAT_RECENT_TURNS_SQL removed as unused.
Deviations: None.
Files changed: src/lib/admin/chats.ts (created), supabase/migrations/20261206030000_ask_chats.sql (created), src/lib/server/chatSql.ts (created), src/lib/server/database.ts (modified), src/lib/server/chatStore.ts (created), src/app/api/admin/study-notes/chats/route.ts (created), e2e/saved-ask-conversations.spec.ts (created), CLAUDE.md (orchestrator's Routes row)
E2E tests written: E2E-41, E2E-42, E2E-43, E2E-46
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: WARN DOCS answered — the CLAUDE.md Routes row is the orchestrator's doc update)
Tier: high (Risk: high; large-diff)
Review: risk reviewer FAIL (review 1, Opus): jsonb double-encoding; one fix cycle (Sonnet implementer); risk reviewer PASS (review 2, Opus; proved the fix on a scratch PostgreSQL 16)
Findings: spec-defect | blocking | fixed | chatSql.ts bare $n::jsonb stored the turn as a JSON string; now $n::text::jsonb
Findings: edge-case | fix too | fixed | chatStore.ts recentTurns filtered after the limit on the database path
Findings: structure | note | logged | chatStore.ts chat writes have their own write queue on the shared stand-in file (accepted)
Findings: vacuous-test | note | logged | E2E-41..46 run on the stand-in only; the real SQL path is covered by the reviewer's scratch run, not by a test
=====================================================================
Task 2 — A follow-up in a saved chat is answered from that chat's saved turns
Completed: 2026-12-06      Commit: cd7a364

Summary: the ask route reads a chatId after the owner check and the body read; a bad id answers 400, a body with both chatId and turns 400, an unknown chat 404, a failed read 503, all before anything is searched, answered or counted; otherwise the chat's last 10 valid saved turns are passed as turns in JSON and stream modes.
Decisions: AskTurn imported from @/lib/admin/ask; JSON mode passes {...record, turns, chatId: undefined}, stream mode {...input, turns}.
Deviations: None.
Files changed: src/app/api/admin/study-notes/ask/route.ts (modified), e2e/saved-ask-conversations.spec.ts (modified)
E2E tests written: E2E-44, E2E-45, E2E-47      Passed before the change: none
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: none)
Tier: high (Risk: high)
Review: risk reviewer PASS (review 1, Opus; mutation check: removing the 404 guard fails E2E-44)
Findings: vacuous-test | note | logged | E2E-44 (f) does not also check that no search request was made for a gone chat
Findings: vacuous-test | note | logged | E2E-47 migration check matches only create table/index/extension, not every create
=====================================================================
Task 3 — The Ask screen saves finished turns and lists, reopens, continues and deletes chats
Completed: 2026-12-06      Commit: bfc9146

Summary: askClient sends chatId and throws ChatNotFoundError on a 404 only when one was sent; chatsClient.ts is the browser store for the chats route; ChatList.tsx is the Past chats button and list with a confirm-step delete; AskPanel saves a finished (answered or not-covered) turn into the open chat or a new one, reopens and continues saved chats, empties the thread for a gone chat, and shows a plain alert when a save, load or delete fails.
Decisions: ChatList renders a fragment so the open list sits full width under the New chat row and above the thread; an alert variant of Shown carries save, load and gone-chat messages; the box is emptied in the same update as unlocking after the save attempt (Decision 13); a save starts only if the panel is still mounted when the answer finishes and is not aborted on leaving.
Deviations: None.
Files changed: src/lib/admin/askClient.ts (modified), src/lib/admin/chatsClient.ts (created), src/app/components/admin/ChatList.tsx (created), src/app/components/admin/AskPanel.tsx (modified), Reference.md (orchestrator's ChatList line), e2e/saved-ask-conversations.spec.ts, e2e/ask-follow-ups-in-a-chat.spec.ts, e2e/ask-notes-with-sources.spec.ts, e2e/knowledge-base-acceptance.spec.ts (modified)
E2E tests written: E2E-48..E2E-59; rewritten by R1-R5: ask-follow-ups-in-a-chat E2E-13, E2E-14, E2E-18; ask-notes-with-sources E2E-05; knowledge-base-acceptance E2E-ACC-12      Passed before the change: E2E-54 (absence checks)
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: FAIL RUN only on site-smoke E2E-01, which fails identically on a clean checkout of the task 2 commit (.run-logs/saved-ask-conversations/baseline-site-smoke.md) and was reproduced independently by the reviewer; every other check passed. WARN DOCS answered: the Reference.md ChatList line is the orchestrator's update (WARN DOC-DESIGN cleared by it).
Tier: high (Risk: high; large-diff)
Review: risk reviewer dispatch 1 returned without reviewing (re-dispatched, not counted); risk reviewer PASS (Opus; mutation: saving on the failure path fails E2E-50)
Findings: edge-case | note | logged | AskPanel.tsx:177 openChat does not lock Ask while a chat loads; an ask started then can save into a new chat while A's turns show
Findings: spec-defect | note | logged | AskPanel.tsx:283 after a failed append the turn stays on screen but is missing from the next follow-up's server-side context
Findings: vacuous-test | note | logged | ask-notes-with-sources E2E-05 R5 wait sits after the reload, so it does not wait for the save (locked test)
Findings: doc | note | task 4 | Reference.md AskPanel line still says "nothing is stored"
Findings: pre-existing | note | logged | site-smoke E2E-01 fails on the base: the landing page's main is empty with an empty stand-in database
=====================================================================
Task 4 — The standing docs say that Ask chats are kept until deleted
Completed: 2026-12-06      Commit: 09767db

Summary: CLAUDE.md's ask row and Content storage now say finished turns are saved as a chat until the owner deletes it and a follow-up in a saved chat carries chatId; Reference.md's AskPanel entry no longer says nothing is stored, and its ChatList entry and ask data flow name the chats store and tables; OVERVIEW items 12 and 14 amended.
Decisions: The implementer added a second chats route row after the ask row; the orchestrator merged it with the Task 1 row into one row in the ask row's place.
Deviations: None.
Files changed: CLAUDE.md, Reference.md, docs/features/OVERVIEW.md (modified), e2e/saved-ask-conversations.spec.ts (modified)
E2E tests written: E2E-60      Passed before the change: none
Manual checks pending: E2E-61 (on SIT, with the real database).

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: none)
Tier: low
Review: none (low tier)
=====================================================================
Completion
Completed: 2026-12-06

Built: Ask chats are kept in ask_chats and ask_chat_turns (migration and on first use) behind an owner-only route; a finished turn is saved into the open chat or a new one; Past chats lists, reopens and deletes chats; a follow-up in a saved chat is answered from that chat's last 10 valid saved turns; the standing docs carry the owner's ruling that Ask chats are kept until deleted.
Deviations: None from the spec.
[auto] decisions in spec: 21; none added by an auto-revision (no revisions in this slice).
Feature review: PASS (Opus)
Findings: conformance | note | logged | ChatList.tsx:109 a delete drops the row locally and does not read the list again (Decision 10)
Findings: edge-case | note | logged | AskPanel.tsx:177 openChat takes no lock while a chat loads
Findings: spec-defect | note | logged | AskPanel.tsx:283 after a failed append the next follow-up's context lacks the turn on screen
Findings: vacuous-test | note | logged | ask-notes-with-sources E2E-05 R5 wait sits after the reload (locked)
Final verification: build ok; e2e/saved-ask-conversations.spec.ts 20 passed, 0 failed.
Manual checks pending: E2E-61 (on SIT with the real database) — never run.
Follow-ups: site-smoke E2E-01 fails on the base (landing main empty with an empty stand-in database), outside this slice; the three Task 3 notes above.
=====================================================================
