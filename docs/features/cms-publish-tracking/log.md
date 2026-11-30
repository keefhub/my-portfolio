=====================================================================
Task 1 — The stored Publish time, the not-live reads and the shared client module
Completed: 2026-11-30      Commit: 7c73f80

Summary: publishSql.ts (schema with RLS, shared changed condition with coalesce/-infinity, list/post/profile changed reads, Publish-time upsert); database.ts reads and records; standin.ts updatedAt map written in the same file write as each element, removed on delete; publishStatus.ts client-safe types. Real SQL read by hand against listSql/postSql/sql (R1): no difference. owner-manages-projects 30, experience + blog-posts + profile 93, projects + blog-posts 64 after the fix — all pass.
Decisions: writeStandInList takes optional { stamp, remove } edits; writeStandIn alone sets updatedAt.profile; readers use standInStamp/standInStamps.
Deviations: None.
Files changed: src/lib/server/publishSql.ts (added), src/lib/admin/publishStatus.ts (added), src/lib/server/database.ts (modified), src/lib/server/standin.ts (modified)
E2E tests written: None (Step 2's rows check this code).      Passed before the change: n/a
Manual checks pending: None (the real SQL is checked on SIT after merge — spec R1).

Attempts: 2
Auto-revisions: one — the Step stamped updatedAt on stored stand-in elements, which broke earlier specs' exact comparisons (owner-manages-projects E2E-04, 06, 14); ruling [auto]: edit times move to one top-level updatedAt map (Decision 20, spec v0.2.1).
Mechanical gate: PASS
Tier: high (spec Risk: high; large diff, 312 non-test lines)
Review: FINDINGS then fixed — one blocking: a dead standInStamps read added to readPostRecords; deleted; gate re-run PASS
=====================================================================
