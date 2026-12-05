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
