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
=====================================================================
Task 2 — The history service and the owner-only route
Completed: 2026-11-30      Commit: 509040d

Summary: src/lib/server/historyStore.ts (list via itemsFromRaw wrapper; restore through updateListRecord / updatePostRecord), src/app/api/admin/history/route.ts (GET, POST; owner check first; 400/404/503 refusals; no-store), src/lib/admin/history.ts (types, messages; type-only import of ./sections). E2E-07..16 and E2E-31 pass (17 in the file).
Decisions: HistorySection is Extract<CountedId, …>; the section→kind map is private to historyStore; a non-object POST body is sent on as undefined fields → 400.
Deviations: E2E-31 required "is distinct from" in historySql.ts (a Step 1 file); the two null-safe comparisons were rewritten as `not (… is distinct from …)` — same meaning — in a separate commit cb4d2c3.
Files changed: src/lib/admin/history.ts, src/lib/server/historyStore.ts, src/app/api/admin/history/route.ts (added), e2e/cms-entry-history.spec.ts (modified)
E2E tests written: E2E-07..E2E-16, E2E-31.      Passed before the change: none
Manual checks pending: E2E-33 (after merge).

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: DOC-CLAUDE new history route with no CLAUDE.md row — answered: Decision 23 adds it in Step 4)
Tier: high (spec Risk: high; large diff, 214 non-test lines)
Review: PASS (pipeline-risk-reviewer)
Findings: weak-assert | note | logged | E2E-15's pageAfter.text toContain("Hello") would also match the page shell; the not.toContain("Hello again") and RSS checks carry the assertion
=====================================================================
=====================================================================
Task 3 — The History control, the panel and the restore flow
Completed: 2026-11-30      Commit: 8f7746c

Summary: HistoryPanel.tsx (region "Entry history", list "Saved versions", Restore with inline Confirm restore / Cancel restore; stale answers dropped; fetched only while open), src/lib/admin/historyClient.ts (relative value imports; announceContentChange after a successful restore), ListEditor History toggle (no new prop) and handleRestore (cancel the wait, wait for a flight, restore, reload with setEntries(order ? order(loaded) : loaded), draft and baseline together). E2E-17..30 pass; smoke cms-autosave + cms-editor-save-state + cms-entry-lists 72 passed after 5474488.
Decisions: the panel is a section role="region"; a request counter drops stale answers; handleRestore reads the section from searchRef; historyOpen also resets on the save paths that close the form.
Deviations: None.
Files changed: src/app/components/admin/HistoryPanel.tsx, src/lib/admin/historyClient.ts (added), src/app/components/admin/ListEditor.tsx, e2e/cms-entry-history.spec.ts (modified)
E2E tests written: E2E-17..E2E-30.      Passed before the change: E2E-29 (folder guard over files Steps 1–2 already placed correctly)
Manual checks pending: E2E-33 (after merge).

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: MANIFEST three smoke specs untouched — cleared, they pass unchanged; DOC-DESIGN HistoryPanel not yet in Reference.md — answered: Decision 23 adds it in Step 4)
Tier: high (large diff, 325 non-test lines)
Review: PASS (pipeline-risk-reviewer)
Findings: regression | fixed | 5474488 | Task 1's database.ts imported @/lib/admin/saveState, which cms-editor-save-state E2E-25 forbids outside the admin folders; now a private same-semantics helper. The implementer's attempted loosening of that earlier guard was blocked by the permission check and was not applied — the guard is unchanged.
Findings: edge-case | note | logged | a failed restore cancels the pending autosave; the dirty draft waits for the next keystroke (as a failed Save does)
Findings: a11y | note | logged | focus falls to body when the restore confirmation closes; move it to the row's Restore button or the panel
=====================================================================
=====================================================================
Task 4 — The documents, the earlier specs and the whole feature run
Completed: 2026-11-30      Commit: a2eff01

Summary: CLAUDE.md route row (after /api/admin/publish/status/) and storage sentence; Reference.md HistoryPanel (mentions historyClient) and the History control. E2E-32 written. Runs: cms-entry-history 32/32; ten editor-side files 285/285 (--list 285); six owner-manages/previews 178/178; twelve publish/hosting/migration 234/234 with the two exclusions; typecheck, lint, build clean. No earlier spec needed an edit.
Decisions: None beyond the Step.
Deviations: None.
Files changed: CLAUDE.md, Reference.md (modified), e2e/cms-entry-history.spec.ts (modified)
E2E tests written: E2E-32.      Passed before the change: none
Manual checks pending: E2E-33 (real Supabase pooler run of the history SQL, after merge).

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: 28 MANIFEST — listed earlier specs untouched; cleared, they pass unchanged)
Tier: low
Review: none (low tier)
=====================================================================
Completion — cms-entry-history
Completed: 2026-11-30

Built: every save of an entry or post records a version (an owner-only entry_versions table with RLS, written in the same statement as the save; a top-level entryHistory key in the stand-in) only when the content or a post's status changed, keeping the last 20 per item; deleting an item drops its history; reorder records none. The owner-only /api/admin/history/ lists an item's versions (time, title, status, current — never the content) and restores one through the normal save path, so a restore records a version and counts as not live until Publish. An existing entry's form has a History toggle; Restore asks to confirm, waits for any autosave, reloads and reads "Saved". The store has room for the profile without a schema change (next slice).
Deviations from the spec: two fix commits outside a Step's manifest — cb4d2c3 (null-safe comparisons written as not (… is distinct from …), as E2E-31 asks; same meaning), 5474488 (database.ts compares stored JSON with a private helper instead of importing @/lib/admin/saveState, which cms-editor-save-state E2E-25 forbids outside the admin folders). An implementer's attempt to loosen that earlier guard was blocked by the permission check and not applied; the guard is unchanged.
[auto] decisions: 26 lines tagged [auto] in spec.md.
[human: intent §4] decisions: data store (b), a version history keeping the last 20 saves of each entry, post and the profile.
Feature review: PASS
Findings: edge-case | note | logged | a failed restore cancels the pending autosave; the dirty draft waits for the next keystroke
Findings: a11y | note | logged | focus falls to body when the restore confirmation closes; move it to the row's Restore button
Findings: doc | note | logged | the "versions to store after a write" comment in database.ts sits above sameStoredJson, not versionsAfter
Findings: weak-assert | note | logged | E2E-15's toContain("Hello") also matches the page shell; the other checks carry it
Final verification: npm run build ok; e2e/cms-entry-history.spec.ts 32 passed, 0 failed, 0 skipped. Earlier specs (Task 4): 285/285, 178/178, 234/234 with the two pre-existing exclusions. Real SQL run on a throwaway PostgreSQL 16 in the Task 1 review.
Manual checks pending: E2E-33 — after merge, on SIT (Supabase pooler): edit an entry twice, open History, see three versions; restore the oldest; see a fourth version and "1 change not live".
Follow-ups: return focus after the restore confirmation closes; move the database.ts comment.
=====================================================================
