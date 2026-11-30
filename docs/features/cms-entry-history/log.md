=====================================================================
Task 1 — Every save records a version, capped at 20, dropped on delete
Completed: 2026-11-30      Commit: 75df89a

Summary: historySql.ts (data-modifying CTE per write; entry_versions schema with RLS; read statement); the six database.ts writes record versions; stand-in entryHistory[kind][itemId] top-level key written in the same file write (no element key, updatedAt map unchanged). E2E-01..06 pass; smoke owner-manages-experience + owner-manages-blog-posts + cms-publish-tracking 94 passed.
Decisions: post insert uses $2::text in the version select; writeStandInList rewrites entryHistory only when a history edit is passed; versions: null removes the item key and an empty table key.
Deviations: None.
Files changed: src/lib/server/historySql.ts (added), src/lib/server/database.ts, src/lib/server/standin.ts (modified), e2e/cms-entry-history.spec.ts (added)
E2E tests written: E2E-01..E2E-06.      Passed before the change: none
Manual checks pending: E2E-33 (real Supabase pooler run of the SQL, after merge).

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: MANIFEST three smoke-run specs untouched — cleared, they pass unchanged)
Tier: high (spec Risk: high; large diff, 201 non-test lines)
Review: PASS (pipeline-risk-reviewer) — ran the real statements on a throwaway local PostgreSQL 16 (prepared, typed and untyped parameters): inserts record version 1, unchanged updates add none, changed ones add one, ghost writes record nothing, cap leaves the newest 20 per item, delete drops history, post status-only change adds one, return rows match the old builders; cluster stopped and removed
=====================================================================
