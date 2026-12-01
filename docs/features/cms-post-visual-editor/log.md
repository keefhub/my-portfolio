=====================================================================
Task 1 — Add the dependency and the pure body rules
Completed: 2026-12-01      Commit: ff5bc90

Summary: package.json/package-lock.json gain exactly @milkdown/core, preset-commonmark, plugin-history, utils, prose at 7.23.1 (saved exact; no other dependency); 28 lock keys added versus 89e2b17 (9 @milkdown/*, 19 transitive: prosemirror-*, orderedmap, rope-sequence, w3c-keyname, remark, remark-inline-links, mdast-util-definitions), recorded as MILKDOWN_LOCK_KEYS; src/lib/admin/postBody.ts (bodyHasRawHtml walks mdast for html nodes; bodyRenderMatches renders both texts through markdownToHtml). E2E-01, E2E-02 pass.
Decisions: orchestrator ordering — the implementer installed and computed the lock-key list first (the Step had the implementer write the list into the test file, which the pipeline forbids); the test author then wrote the spec file with that literal list.
Deviations: E2E-02 cannot import postBody.ts in the Playwright process (ESM-only unified/remark behind ../markdown: "module not been linked"), neither plainly nor via await import(); it uses the Step's Stop-if fallback — a child process running the existing node_modules/.bin/tsx, which prints the results as JSON. No dependency was added for it.
Files changed: package.json, package-lock.json (modified), src/lib/admin/postBody.ts (added), e2e/cms-post-visual-editor.spec.ts (added)
E2E tests written: E2E-01, E2E-02.      Passed before the change: n/a (written after the implementation by the ordering above)
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS
Tier: low
Review: none (low tier)
Expected: the seven dependency-pinning earlier specs fail from this commit until Step 4 (spec Decisions 23, 24)
=====================================================================
