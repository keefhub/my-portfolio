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
=====================================================================
Task 2 — Visual editor, view switch and safety decision in the post form
Completed: 2026-12-01      Commit: 3ce6ae0

Summary: PostBodyVisual.tsx (Milkdown via a $prose plugin that emits only after creation and only on a doc change; toolbar; link form refusing empty and script addresses), PostBodyField.tsx (React.lazy dynamic import; Visual/Markdown switch; wrapper display:none until the safety decision; stale onReady and stale compares dropped), postEditor.module.css (tokens; color var(--foreground); white-space pre-wrap), BlogPostsEditor wiring (BodyMemory ref). E2E-03..13 pass (13 in the file).
Decisions: Code with a collapsed cursor sets a stored inlineCode mark (toggleInlineCodeCommand does nothing on an empty selection); choosing Markdown focuses the textarea with the caret at the end; aria-invalid/aria-describedby applied by effect; remember() writes the per-editor memory ref (lint rejects mutating a prop).
Deviations: None.
Files changed: src/app/components/admin/PostBodyVisual.tsx, PostBodyField.tsx, postEditor.module.css (added), src/app/components/admin/BlogPostsEditor.tsx (modified), e2e/cms-post-visual-editor.spec.ts (modified)
E2E tests written: E2E-03..E2E-13.      Passed before the change: E2E-08 (public pages carry no editor text)
Manual checks pending: None.

Attempts: 2
Auto-revisions: None.
Mechanical gate: PASS (warnings: DOC-DESIGN PostBodyField, PostBodyVisual not yet in Reference.md — answered: Step 3 updates Reference.md)
Tier: high (spec Risk: high; large diff, 580 non-test lines)
Review: FAIL then fixed — (1) blocking: clicking "Visual" while active left the surface hidden forever → chooseVisual returns early; (2) a raw-HTML post opened after a safe one skipped the safety decision via memory → initial view checks bodyHasRawHtml / failedBody, ready and decided start false every mount; both confirmed by a temporary check (removed); gate re-run PASS
Findings: security | fixed separately | next commit | isSafeLinkAddress accepted "\u0001javascript:" and "java\tscript:"
Expected: earlier specs that fill Body, and the seven dependency-pinning specs, fail until Step 4 (Decision 24)
=====================================================================
