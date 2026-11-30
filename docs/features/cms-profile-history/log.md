=====================================================================
Task 1 — Every profile save records a version, capped at 20
Completed: 2026-11-30      Commit: 5043474

Summary: historySql.ts PROFILE_HISTORY_ITEM and PROFILE_WRITE_VERSIONED_SQL (upsert as WRITE_PROFILE_SQL; before/latest/compared/added/pruned; not (… is distinct from …); limit ${KEEP}); database.ts writeProfileRecord uses it, and on the stand-in uses versionsAfter with writeStandIn(path, content, versions); standin.ts writeStandIn sets entryHistory.profile.profile in the same write (non-object levels become {}, other children kept). E2E-01..04 pass; smoke owner-edits-profile + owner-publishes-profile + cms-publish-tracking + cms-autosave 104 passed.
Decisions: the WRITE_PROFILE_SQL import is dropped from database.ts; sql.ts untouched (owner-edits-profile pins its text).
Deviations: None.
Files changed: src/lib/server/historySql.ts, src/lib/server/database.ts, src/lib/server/standin.ts (modified), e2e/cms-profile-history.spec.ts (added)
E2E tests written: E2E-01..E2E-04.      Passed before the change: none
Manual checks pending: E2E-30 (real Supabase pooler, after merge).

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: MANIFEST four smoke specs untouched — cleared, they pass unchanged)
Tier: high (spec Risk: high)
Review: PASS (pipeline-risk-reviewer) — ran the real statement on a throwaway PostgreSQL 16 (unix socket): first save → version 1, equal save adds none with updated_at fresh, change adds one, 25 saves leave 20, pruning scoped to profile/profile, legacy unchanged save adds none; cluster removed
=====================================================================
