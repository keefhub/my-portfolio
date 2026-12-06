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
