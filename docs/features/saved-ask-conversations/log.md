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
