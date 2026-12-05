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
