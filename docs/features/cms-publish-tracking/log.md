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
=====================================================================
Task 2 — The not-live read, the status route and Publish recording
Completed: 2026-11-30      Commit: c4acdbe

Summary: src/lib/server/publishStatus.ts (loadPublishStatus: profile, experience, projects, certifications, tech stack, posts by slug; titles via itemsFromRaw); src/app/api/admin/publish/status/route.ts (GET only, owner check first, 401/403/503, no-store); Publish route gains one import and `await recordPublish()` after refreshPublishedSite() inside the try. E2E-01..11 pass; owner-publishes-profile, blog-posts, posts-to-feeds 61 passed, 0 flaky.
Decisions: posts passed to itemsFromRaw with slug set and draft = !published; the status route uses Publish's reply-helper shape.
Deviations: the implementer also gave the stand-in a unique temporary file per write — two Publish requests at once (owner-publishes-posts-to-feeds E2E-11) now both write and collided on `<file>.tmp` (one 503). Committed separately as 337d5ed (outside this Step's manifest).
Files changed: src/lib/server/publishStatus.ts (added), src/app/api/admin/publish/status/route.ts (added), src/app/api/admin/publish/route.ts (modified), e2e/cms-publish-tracking.spec.ts (added)
E2E tests written: E2E-01..E2E-11.      Passed before the change: none
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: FAIL MANIFEST (standin.ts) then PASS after splitting 337d5ed (warnings: DOC-CLAUDE new status route with no CLAUDE.md row — answered: Decision 18 adds it in Step 5)
Tier: high
Review: PASS (pipeline-risk-reviewer)
Findings: test-gap | note | logged | Decision 5's path (refresh done, recording fails → 503) has no test of its own; E2E-09 fails at loadProfile first. Code correct (recordPublish inside the try)
Findings: fix | fixed | 337d5ed | stand-in writes shared one temporary file; concurrent writes collided
=====================================================================
=====================================================================
Task 3 — The status next to Publish
Completed: 2026-11-30      Commit: cd16a50

Summary: PublishStatus.tsx (provider with one read in flight and one shared follow-up read; stale answers and answers after unmount dropped) and the status region in PublishButton; AdminPanel wraps the owner shell in the provider. E2E-12..22 pass; cms-panel-shell, cms-global-search, cms-editor-save-state 86 pass after 95b2e8e.
Decisions: .topBar aligns items to flex-start (was center) — the taller Publish group pushed the centred search field down so its dropdown covered the Overview heading (cms-global-search E2E-21 timed out); passes after the change.
Deviations: None.
Files changed: src/app/components/admin/PublishStatus.tsx (added), src/app/components/admin/PublishButton.tsx, src/app/components/admin/AdminPanel.tsx, src/app/components/admin/panel.module.css (modified), e2e/cms-publish-tracking.spec.ts (modified)
E2E tests written: E2E-12..E2E-22.      Passed before the change: E2E-20 (negative: signed-out and non-owner see no status and make no request)
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: DOC-DESIGN PublishStatus not yet in Reference.md — answered: Decision 18 adds it in Step 5)
Tier: low
Review: none (low tier)
Findings: regression | fixed | 95b2e8e | Task 2's src/lib/server/publishStatus.ts named @/lib/admin/sections, which cms-panel-shell E2E-24 forbids outside the admin folders; CountedId now derived from itemsFromRaw (type only)
Expected: owner-google-sign-in and hosting-and-backend-migration-acceptance fail on the T_OWNER whole-panel text until Step 5 (spec Decision 13)
=====================================================================
=====================================================================
Task 4 — The Overview list and the refresh after every write
Completed: 2026-11-30      Commit: 5115d0b

Summary: Overview lists "<Section>: <title>" (or "Profile") under "Not live" only when at least one change waits; an item opens through pickResult (leave guard shared with search). listClient send() announces after each successful write; ProfileEditor announces after each PUT whose reply holds a profile object (autosave and Save). E2E-23..29 pass; cms-panel-shell, cms-entry-lists, cms-autosave 70 pass.
Decisions: Overview became a client component (uses usePublishStatus); the Not-live item builds a SearchItem (empty sectionLabel, status null) for pickResult; new CSS classes use tokens, 44 px min height, overflow-wrap: anywhere.
Deviations: None.
Files changed: src/app/components/admin/Overview.tsx, AdminPanel.tsx, ProfileEditor.tsx, panel.module.css, src/lib/admin/listClient.ts (modified), e2e/cms-publish-tracking.spec.ts (modified)
E2E tests written: E2E-23..E2E-29.      Passed before the change: none
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS
Tier: low
Review: none (low tier)
=====================================================================
=====================================================================
Task 5 — The earlier specs, the documents and the guards
Completed: 2026-11-30      Commit: 58ee900

Summary: T_OWNER in owner-google-sign-in and hosting-and-backend-migration-acceptance (and the hand-typed lead of T_OWNER_PHONE) gain "No changes waiting Not published since this update"; CLAUDE.md route row for /api/admin/publish/status/ and the publish_state sentence; Reference.md PublishStatus, PublishButton, Overview. E2E-30, E2E-31 written. Runs: nine editor-side files 254/254; six entry-editor files 178/178 (after c0d170b); twelve publish/hosting/migration files 233 of 234 + 1 flaky (site-survives-database-outage E2E-02 passed on retry); cms-publish-tracking 31/31; typecheck, lint, build clean.
Decisions: None beyond the spec.
Deviations: None.
Files changed: CLAUDE.md, Reference.md, e2e/owner-google-sign-in.spec.ts, e2e/hosting-and-backend-migration-acceptance.spec.ts (modified), e2e/cms-publish-tracking.spec.ts (modified)
E2E tests written: E2E-30, E2E-31.      Passed before the change: none
Manual checks pending: None.

Attempts: 2
Auto-revisions: None.
Mechanical gate: PASS (warnings: MANIFEST 25 listed earlier specs untouched — cleared, they pass unchanged)
Tier: low
Review: none (low tier)
Findings: test-bug | fixed | this commit | E2E-30 forbade the owner-only panel route and the server modules from importing panel files; its allowed importers now include src/app/bright-warm-greenhouse/, src/app/api/ and src/lib/server/ (public files still fail)
Findings: regression | fixed | c0d170b | Task 4's "@/" value import in listClient.ts broke owner-manages-experience E2E-03, which imports listClient in Node; now relative
Findings: flaky | note | logged | site-survives-database-outage E2E-02 failed once, passed on retry
=====================================================================
Completion — cms-publish-tracking
Completed: 2026-11-30

Built: the time of the last successful Publish is stored (a new owner-only publish_state table, RLS on; stand-in key publishState) and compared in the database with each table's existing updated_at, so the panel counts saved changes that are not yet live, correct after a reload. The owner-only GET /api/admin/publish/status/ returns that time and the not-live changes (section, id, title). A polite status under Publish reads "<n> changes not live" / "No changes waiting" with the last Publish time; the Overview lists the changes under "Not live" when there are any, each opening its entry through the leave guard. The status refreshes on mount, after every successful write and after a successful Publish. Publish still replies {published:true}; the public site still changes only after Publish.
Deviations from the spec: three fix commits outside a Step's manifest — 337d5ed (unique stand-in temporary file per write; two Publishes at once collided), 95b2e8e (server module derives CountedId instead of naming admin/sections, which cms-panel-shell E2E-24 forbids), c0d170b (relative imports so owner-manages-experience E2E-03 can load listClient in Node).
[auto] decisions: 18 lines tagged [auto] in spec.md (including Decision 20: stand-in edit times in one top-level updatedAt map).
[human: intent §4] decisions: data store (a), the time of the last successful Publish.
Feature review: PASS
Findings: nit | note | logged | stand-in writeStandInValue is an unserialised read-modify-write like the other stand-in writers (test stand-in only)
Findings: nit | note | resolved | reorder stamps every id sent; the browser sends only rows whose position changed (list.ts changedPositions), so BR-01c holds
Findings: test-gap | note | logged | Decision 5's path (refresh done, recording fails → 503) has no test of its own; code correct
Findings: flaky | note | logged | site-survives-database-outage E2E-02 failed once, passed on retry
Final verification: npm run build ok; e2e/cms-publish-tracking.spec.ts 31 passed, 0 failed, 0 skipped. Earlier specs (Task 5): 254/254, 178/178, 233 of 234 + 1 flaky with the two pre-existing exclusions.
Manual checks pending: the real SQL is never run by the suite (spec R1) — after merge, on SIT: press Publish, reload, expect "No changes waiting" with the time; save one entry, expect "1 change not live".
Follow-ups: a test for "refresh done, recording fails → 503".
=====================================================================
