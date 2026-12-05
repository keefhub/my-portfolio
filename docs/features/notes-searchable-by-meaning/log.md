=====================================================================
Task 1 — The provider module, its stand-in and the new setting in the test run
Completed: 2026-12-05      Commit: 64bdd77

Summary: Added src/lib/server/embedding.ts (the one place that names the setting, the provider and the model) with batching, a time budget, strict answer checks and a file-based stand-in, set the stand-in key in the Playwright config, and added the setting name to the older specs' lists.
Decisions: The stand-in appends to received.jsonl through an in-process queue. The stand-in delay-ms wait is capped at the per-request timeout (a delay at or above it returns unreachable). Stand-in vectors come from SHA-256 blocks of "<block>:<text>". Real and stand-in answers share one validation (exactly 1024 finite numbers per input, index rules from the Step). A non-error status without 2xx (for example 3xx) is unreachable. The key is the trimmed setting. An unreadable stand-in marker file gives unreachable. rebuildBudgetMs falls back to 40000.
Deviations: None.
Files changed: src/lib/server/embedding.ts (created), playwright.config.ts (modified), e2e/notes-searchable-by-meaning.spec.ts (created), e2e/owner-manages-certifications.spec.ts, e2e/owner-manages-experience.spec.ts, e2e/owner-manages-tech-stack.spec.ts, e2e/owner-manages-blog-posts.spec.ts, e2e/owner-manages-projects.spec.ts, e2e/retire-repo-content.spec.ts, e2e/public-site-reads-database-acceptance.spec.ts (modified)
E2E tests written: E2E-20      Passed before the change: E2E-ACC-18 (its edit only widens an allow-list, so it cannot fail first)
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: none)
Tier: high (spec Risk: high; large-diff, 232 non-test lines; test-passed-before-change)
Review: risk reviewer PASS (review 1)
Findings: behaviour | note | logged | The stand-in's delay-ms wait is capped at the request timeout, going beyond the Step; no current row is affected (embedding.ts:169-172)
Findings: spec-defect | note | logged | Transient statuses such as 408 and 425 count as refused rather than unreachable, per the Step's table; the owner's real-key check (OQ-1) can settle it (embedding.ts:77-80)
=====================================================================

=====================================================================
Task 2 — The cutting rules, the table and the search storage
Completed: 2026-12-05      Commit: 9b6898f

Summary: Added the note cutting rules (splitNote, hash and part limits), the search SQL texts, the note_search_parts migration, the guarded part write and search state read after run<T> in database.ts (with a stand-in branch), the parts delete with a note, and the validation database image change.
Decisions: A closing code fence must start the line (the opening fence allows up to three spaces). A failure of the search schema step is logged by run under the operation's stage (read or write), because run's stage variable is private. database.ts imports noteHashOf from noteParts.ts for the stand-in state check.
Deviations: None. The test file was not edited because E2E-19 was already written and staged.
Files changed: src/lib/server/noteParts.ts (created), src/lib/server/noteSearchSql.ts (created), supabase/migrations/20261206000000_note_search_parts.sql (created), .github/workflows/database.yml (modified), src/lib/server/database.ts (modified), e2e/notes-searchable-by-meaning.spec.ts (modified)
E2E tests written: E2E-19      Passed before the change: None.
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: none)
Tier: high (spec Risk: high; large-diff, 288 non-test lines)
Review: risk reviewer PASS (review 1)
Findings: edge-case | note | logged | A heading-only note over 2,000 characters becomes one oversized part, because the Step's fallback is not cut (noteParts.ts:106)
Findings: behaviour | note | logged | A closing code fence indented one to three spaces does not close the block, matching the Step's literal wording (noteParts.ts:84)
=====================================================================

=====================================================================
Task 3 — The service and the route
Completed: 2026-12-05      Commit: ff7cd3e

Summary: Added the search rules and messages (noteSearch.ts), the search service (set up one note with up to three attempts; rebuild all within a time budget) and the owner-only /api/admin/study-notes/searching/ route (GET states, POST set up or rebuild) that refuses before reading the URL, body or database.
Decisions: One internal single-attempt function serves both set-up (up to 3 attempts) and rebuild (1 attempt). A note whose text cuts to no parts is a "refused" failure: set-up answers cause unreachable with no provider call, and rebuild continues past it (notes cannot have empty text, so this is a safeguard). In rebuild, failed for not-set-up is ordered.length minus rebuilt. The GET handler takes no request argument because it never reads the URL.
Deviations: None.
Files changed: src/lib/admin/noteSearch.ts (created), src/lib/server/noteSearchStore.ts (created), src/app/api/admin/study-notes/searching/route.ts (created), e2e/notes-searchable-by-meaning.spec.ts (modified)
E2E tests written: E2E-07, E2E-08, E2E-09, E2E-10, E2E-12, E2E-15, E2E-16, E2E-17, E2E-18, E2E-21, E2E-22, E2E-24      Passed before the change: None.
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: DOC-CLAUDE, new route with no CLAUDE.md Routes row; answered: deferred to Step 5 by D-04 and D-33, which also change the "seven settings" sentence)
Tier: high (spec Risk: high; large-diff, 166 non-test lines)
Review: risk reviewer PASS (review 1)
Findings: doc | note | logged | The DOC-CLAUDE warning is expected; the docs edit is in Step 5
Findings: edge-case | note | logged | On a not-set-up stop in a rebuild, failed counts notes skipped earlier in the same run; in practice it can only happen on the first note (noteSearchStore.ts:99)
Findings: behaviour | note | logged | An empty split is a refused failure, so a rebuild continues past it; the Step is silent on this (noteSearchStore.ts:31)
=====================================================================

=====================================================================
Task 4 — Status, summary and Rebuild searching on the notes screen
Completed: 2026-12-05      Commit: 3e6dbed

Summary: The notes screen now shows each note's searching state and a summary count, sets up searching after a save, never shows an edited note as searchable on its old text, and has a Rebuild searching button; the browser store for the searching route was added.
Decisions: A set-up failure replaces the notice with a functional updater, only when the text is still "Note saved" and the save-number ref matches. Delete also drops the note's entry from the search-state map. A "changed" re-read that does not list the note marks it "not". send in notesClient.ts gained an optional timeout parameter (the existing 15 s default is unchanged). The rebuild button has a .rebuildButton class (min-width 0, wrapping text).
Deviations: None.
Files changed: src/lib/admin/noteSearch.ts (modified), src/lib/admin/notesClient.ts (modified), src/app/components/admin/NotesEditor.tsx (modified), src/app/components/admin/notes.module.css (modified), e2e/notes-searchable-by-meaning.spec.ts (modified)
E2E tests written: E2E-01, E2E-02, E2E-03, E2E-04, E2E-05, E2E-06, E2E-11, E2E-13, E2E-14, E2E-23, E2E-25      Passed before the change: E2E-25 (the client files already held none of the banned strings; it guards the Step's edits against regression)
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: none)
Tier: high (large-diff, 229 non-test lines; test-passed-before-change)
Review: risk reviewer PASS (review 1)
Findings: spec-defect | note | logged | A rebuild that runs out of its time budget returns complete false with failed 0, so the owner sees "Searching was rebuilt for N notes." while some notes are still not searchable; the summary line shows the true count and a second press finishes the job. A later revision could add a "press again" line for an incomplete run.
=====================================================================

=====================================================================
Task 5 — Say eight settings in the docs, and keep the older specs true
Completed: 2026-12-05      Commit: 87b38e9

Summary: CLAUDE.md, README.md, the pull request template, Reference.md and OVERVIEW.md now name DEEPINFRA_API_KEY and describe the searching route, the search table and the provider; the older specs' setting lists and "seven settings" sentence were updated to eight.
Decisions: Reference.md changes are additive (a "Study note parts" row in the Persistence table and a createHttpSearchStore sentence in the new route paragraph). The CLAUDE.md sentence "nothing sends them outside the site" was reworded as the Step asked. The pgvector image sentence is the last line of the Database migrations list.
Deviations: None.
Files changed: CLAUDE.md, Reference.md, docs/features/OVERVIEW.md, README.md, .github/pull_request_template.md (modified), e2e/notes-searchable-by-meaning.spec.ts, e2e/retire-firebase.spec.ts, e2e/hosting-and-backend-migration-acceptance.spec.ts, e2e/owner-uploads-images.spec.ts, e2e/owner-manages-certifications.spec.ts, e2e/owner-manages-experience.spec.ts, e2e/owner-manages-tech-stack.spec.ts, e2e/owner-manages-blog-posts.spec.ts, e2e/owner-manages-projects.spec.ts, e2e/owner-publishes-profile.spec.ts (modified)
E2E tests written: E2E-26      Passed before the change: None.
Manual checks pending: None.

Attempts: 1 (after an auto-revision)
Auto-revisions: 1 (E2E-57 of retire-firebase is red before this slice, so it is in no Verify; D-39, spec 0.3.0; the orchestrator reworded one line of the decomposition that added a match)
Mechanical gate: PASS (warnings: none)
Tier: low
Review: none (low tier)
Findings: None.
=====================================================================

=====================================================================
Completion — notes-searchable-by-meaning
Completed: 2026-12-05

Built: the embedding provider module with a file stand-in (the one place that names DEEPINFRA_API_KEY, the provider and the model), the note cutting rules, the note_search_parts table (migration and first-use schema, kept out of the shared schema step) with a guarded part write, the search service and the owner-only /api/admin/study-notes/searching/ route (set up one note, rebuild all), the notes screen status, summary and Rebuild searching button, the docs and the older specs updated from seven to eight settings, and the validation database image changed to the vector image.
Deviations: None from the spec. After the first feature review a fix (1848a78) stopped a course-only save from restarting searching.
Auto decisions: 28 [auto] lines in spec.md; two review-round revisions (spec 0.2.0) and one auto-revision (D-39, spec 0.3.0: E2E-57 of retire-firebase is red before this slice and is in no Verify).
Feature review: FAIL on the first run (one blocking finding, fixed in 1848a78 with the new E2E-27), PASS on the second run
Findings: edge-case | blocking | fixed | A save that changed only the course restarted searching, re-sending the note text and showing a false failure when the provider was down (NotesEditor.tsx)
Findings: edge-case | note | logged | A rebuild reply is applied to every row that is not pending, so a set-up that finished during the rebuild can be shown as not searchable until the screen is reopened (NotesEditor.tsx:221)
Findings: edge-case | note | logged | A rebuild stopped by the time limit shows the plain success line while some notes are still not searchable; the summary shows the true count (NotesEditor.tsx:228)
Findings: edge-case | note | logged | A heading-only note longer than 2,000 characters becomes one oversized part (noteParts.ts:102)
Findings: edge-case | note | logged | A closing code fence with trailing text closes the block, which CommonMark does not allow (noteParts.ts:77)
Findings: vacuous-test | note | logged | The real PostgreSQL paths (search state SQL, guarded write, search schema step) are never run by a test; all 27 tests use the file stand-in; proved by hand on a scratch PostgreSQL 16 with pgvector 0.6.0, and the owner's SIT check is the only proof on Supabase
Findings: spec-defect | note | logged | The provider's wire format and the 408/425 mapping are unproven from this session (OQ-1, D-21); the owner's real-key check settles it
Verification: build ok; notes-searchable-by-meaning spec 27 passed, 0 failed; study-notes-by-course spec 29 passed with E2E-27 repaired
Manual checks pending: None (the owner's real-key SIT check is a human-only item, intent §7).
Follow-ups: the notes above; OQ-1 to OQ-3 and OQ-7 in the spec.
=====================================================================
