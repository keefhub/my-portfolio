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
=====================================================================
Task 2 — The profile history service and the owner-only route
Completed: 2026-11-30      Commit: 6c3bfde

Summary: historyStore.ts gains the profile service (list: headline title, status null, current on the newest; restore: writeProfileRecord(profileFromData(version.data)), newest refused, unknown 404); src/app/api/admin/history/profile/route.ts (GET, POST; owner check first; 400/404/503; no-store). E2E-05..10, E2E-15, E2E-27 pass; cms-entry-history 32 pass.
Decisions: a private headlineOf falls back to "" for non-object data; the route copies the entry history route's refusal/readBody structure.
Deviations: None.
Files changed: src/lib/server/historyStore.ts (modified), src/app/api/admin/history/profile/route.ts (added), e2e/cms-profile-history.spec.ts (modified)
E2E tests written: E2E-05..E2E-10, E2E-15, E2E-27.      Passed before the change: E2E-27 (the entry route still refuses section=profile — a regression guard)
Manual checks pending: E2E-30 (after merge).

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: MANIFEST cms-entry-history untouched — cleared, 32 pass unchanged; DOC-CLAUDE new route with no CLAUDE.md row — answered: Decision 20 adds it in Step 4)
Tier: high (spec Risk: high)
Review: PASS (pipeline-risk-reviewer)
Findings: edge-case | note | logged | restore writes profileFromData(data) without a shape check; a hand-corrupted non-object version would restore an empty profile (cannot arise through the app; list already guards with headlineOf)
=====================================================================
=====================================================================
Task 3 — The History control, the profile target of the panel and the restore flow
Completed: 2026-11-30      Commit: c166db6

Summary: history.ts gains HistoryTarget and the profile texts; historyClient.ts gains the profile loader and restore (relative value imports; announceContentChange after a 2xx); HistoryPanel takes a "profile" target (narrowed on section === "profile"; entry behaviour unchanged); ProfileEditor History toggle (no prop) and handleRestore (savingRef busy flag, await the in-flight autosave in try/catch, restore, reload json.profile, adopt as form and saved, "Restored" / alert notices). E2E-11..14, 16..26 pass; smoke five earlier files 143 of 144 + 1 flaky (cms-editor-save-state E2E-22 passed on retry).
Decisions: History button above the form after the "No profile has been saved yet." status; the panel refreshes after Save, autosave, restore and a reload failure.
Deviations: None.
Files changed: src/lib/admin/history.ts, src/lib/admin/historyClient.ts, src/app/components/admin/HistoryPanel.tsx, src/app/components/admin/ProfileEditor.tsx (modified), e2e/cms-profile-history.spec.ts (modified)
E2E tests written: E2E-11..14, E2E-16..26.      Passed before the change: none
Manual checks pending: E2E-30 (after merge).

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: MANIFEST five smoke specs untouched — cleared, they pass unchanged)
Tier: low
Review: none (low tier)
Findings: flaky | note | logged | cms-editor-save-state E2E-22 (contrast in both themes) failed once, passed on retry
=====================================================================
=====================================================================
Task 4 — The guards, the documents and the whole feature run
Completed: 2026-12-01      Commit: 7bcce6e

Summary: CLAUDE.md route row (after /api/admin/history/) and storage sentence (after the entry_versions sentence); Reference.md profile target in the HistoryPanel entry. E2E-28, E2E-29 written. Runs: cms-profile-history 29/29; cms-entry-history 32/32; ten editor-side files 285/285 (--list 285); six entry-editor files 178/178 (--list 178); twelve publish/hosting/migration files 234/234 with the two exclusions (--list 234); typecheck, lint, build clean. No earlier spec needed an edit.
Decisions: None beyond the Step.
Deviations: None.
Files changed: CLAUDE.md, Reference.md (modified), e2e/cms-profile-history.spec.ts (modified)
E2E tests written: E2E-28, E2E-29.      Passed before the change: E2E-28 (folder guard over files Steps 1–3 placed correctly)
Manual checks pending: E2E-30 (real Supabase pooler, after merge).

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: MANIFEST listed earlier specs untouched — cleared, they pass unchanged)
Tier: low
Review: none (low tier)
=====================================================================
Completion — cms-profile-history
Completed: 2026-12-01

Built: every profile save records a version in the existing entry_versions store (kind and item "profile"; stand-in entryHistory.profile.profile) in the same statement / file write, only when the content changed, keeping the last 20; a first save of a never-stored profile records version 1. The owner-only /api/admin/history/profile/ lists the versions (time, headline, current — no other profile text) and restores one through the normal profile save, so a restore records a version and counts as not live until Publish; restoring content equal to the newest adds no version. The Profile editor has a History toggle; Restore asks to confirm, waits for any autosave, reloads and shows "Restored". The entry history route is unchanged and still refuses the profile.
Deviations from the spec: None.
[auto] decisions: 20 lines tagged [auto] in spec.md.
[human: intent §4] decisions: data store (b), the last 20 saves of the profile.
Feature review: PASS
Findings: edge-case | note | logged | restore writes profileFromData(data) without a shape check; a hand-corrupted non-object version would restore an empty profile (cannot arise through the app)
Findings: flaky | note | logged | cms-editor-save-state E2E-22 failed once, passed on retry
Findings: concurrency | note | logged | concurrent profile writes are not serialised (last writer wins; acceptable for one owner)
Final verification: npm run build ok; e2e/cms-profile-history.spec.ts 29 passed, 0 failed, 0 skipped. Earlier specs (Task 4): 285/285, 178/178, 234/234 with the two pre-existing exclusions; cms-entry-history 32/32. Real statement run on a throwaway PostgreSQL 16 in the Task 1 review.
Manual checks pending: E2E-30 — after merge, on SIT (Supabase pooler): save the profile twice with different headlines, open History, see the versions; restore the older; see "Restored", a new version and "1 change not live".
Follow-ups: refuse a restore whose stored data is not a plain object.
=====================================================================
