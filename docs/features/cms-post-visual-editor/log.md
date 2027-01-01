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
=====================================================================
Task 3 — View memory, outside changes, busy, paste, load failure, phone and themes
Completed: 2026-12-01      Commit: 8bb0509

Summary: BodyMemory gains previewing (Preview sets it; Back clears it before setPreviewing(false); unmount resets view and failedBody only when off); the editor is loaded by import() in an effect (a rejected import → Markdown view, role=alert loadFailed, Visual kept for a retry); PostBodyVisual onFail; outside change detected by comparing value with syncedValue during render → reloadKey bump and the safety decision again (raw HTML / failed body → Markdown); disabled via an editable() view option and aria-disabled, no re-creation; default paste; 44 px toolbar buttons, pre scrolls, disabled surface dimmed (tokens only); Reference.md entries. E2E-14..20, E2E-22 pass; the file 21/21.
Decisions: import() in an effect replaced React.lazy/Suspense so a rejected import can be caught; syncedValue compared during render (a setState in an effect fails lint:new).
Deviations: None.
Files changed: src/app/components/admin/PostBodyField.tsx, PostBodyVisual.tsx, postEditor.module.css, BlogPostsEditor.tsx, Reference.md (modified), e2e/cms-post-visual-editor.spec.ts (modified)
E2E tests written: E2E-14..E2E-20, E2E-22.      Passed before the change: E2E-14, E2E-17 (after the spec typo fix), E2E-19, E2E-20 (Step 2 already met them)
Manual checks pending: None.

Attempts: 1
Auto-revisions: one — E2E-17's expected stored body dropped the fixture's period ("text more" vs "text. more"); [auto] Decision 25 corrected it (spec v0.2.1); E2E-15 publishes the seeded post first.
Mechanical gate: PASS
Tier: low
Review: none (low tier)
=====================================================================
=====================================================================
Task 4 — Earlier specs: Body through the Markdown view, and the dependency allowance
Completed: 2026-12-01      Commit: 21fde39

Summary: owner-manages-blog-posts, owner-previews-blog-post, cms-post-date-calendar, hosting-and-backend-migration-acceptance call showMarkdownBody before the first Body use (inside fillPost and after each Edit that reads Body); owner-manages-experience/-projects/-certifications/-tech-stack add the five @milkdown names; public-site-reads-database-acceptance E2E-ACC-19 and retire-repo-content E2E-07 allow only the five names at "7.23.1" and MILKDOWN_LOCK_KEYS. The ten other post-form files were green unchanged. E2E-21 written. Runs: 70/70 (after 9e18807), hosting 36/36, owner-manages-* 127/127, the two baseline guards 38/38, ten other files 258/258, cms-post-visual-editor 22/22; typecheck, lint clean.
Decisions: in the baseline guards the approved names are skipped only when new, in "dependencies", and at "7.23.1".
Deviations: None.
Files changed: e2e/owner-manages-blog-posts.spec.ts, owner-previews-blog-post.spec.ts, cms-post-date-calendar.spec.ts, hosting-and-backend-migration-acceptance.spec.ts, owner-manages-experience.spec.ts, owner-manages-projects.spec.ts, owner-manages-certifications.spec.ts, owner-manages-tech-stack.spec.ts, public-site-reads-database-acceptance.spec.ts, retire-repo-content.spec.ts, cms-post-visual-editor.spec.ts (modified)
E2E tests written: E2E-21.      Passed before the change: none
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: MANIFEST ten listed post-form specs untouched — cleared, they pass unchanged)
Tier: low
Review: none (low tier)
Findings: regression | fixed | 9e18807 | owner-manages-blog-posts E2E-26 found the Visual/Markdown buttons enabled while a save was in flight; they now take the field's disabled prop
Findings: audit | note | logged | seven dependency-pinning earlier specs edited under [human: intent §4] (Decision 23); listed in spec Section 7 for the owner's audit
=====================================================================
Completion — cms-post-visual-editor
Completed: 2026-12-01

Built: a blog post's body has a Visual/Markdown switch. The Visual view is a Milkdown editor (the five pre-approved @milkdown packages at 7.23.1, loaded on demand only in the panel) with Heading, Bold, Italic, lists, Link and Code; the Markdown view is the same textbox as before. Posts stay stored as Markdown; nothing is emitted at load or a view switch, so an unedited post saves byte-for-byte. A post with raw HTML, or one that would not render the same, opens in Markdown with Visual disabled. The chosen view survives Preview; a restore reloads the editor through the same safety decision; the editor and its buttons are locked while saving; a failed editor load falls back to Markdown with a message. Autosave, the leave guard, history and the not-live count work with it. No editor code reaches a public page.
Deviations from the spec: Step 1 order — the implementer installed and recorded the lock keys first, then the test author wrote them into the test (the Step had the implementer edit a test). E2E-02 runs postBody.ts through the existing tsx in a child process (the Playwright process cannot load the ESM-only Markdown packages). Two fix commits: 6efcfe6 (disguised script link addresses refused), 9e18807 (view buttons disabled while saving).
[auto] decisions: 22 lines tagged [auto] in spec.md (including Decision 25: E2E-17 expected-text typo corrected).
[human: intent §4] decisions: the Milkdown dependency; Decision 23 — the seven dependency-pinning earlier specs allow only the five packages at 7.23.1 and the 28 lock keys the install added.
Earlier-test changes for the owner's audit: owner-manages-blog-posts, owner-previews-blog-post, cms-post-date-calendar, hosting-and-backend-migration-acceptance reach Body through showMarkdownBody; owner-manages-blog-posts/-experience/-projects/-certifications/-tech-stack add the five names; public-site-reads-database-acceptance E2E-ACC-19 and retire-repo-content E2E-07 allow only the approved names and MILKDOWN_LOCK_KEYS.
Feature review: PASS
Findings: edge-case | note | logged | bodyMemory.previewing is cleared only by "Back to form"; another exit while Preview is open could leave the next post inheriting the previous view choice (safety unaffected — the raw-HTML and failed-body checks still run on mount)
Findings: security | fixed | 6efcfe6 | disguised script link addresses
Findings: regression | fixed | 9e18807 | view buttons enabled while saving
Findings: nit | note | logged | onBack JSX indentation
Final verification: npm run build ok; e2e/cms-post-visual-editor.spec.ts 22 passed, 0 failed, 0 skipped. Earlier specs (Task 4): 70/70, 36/36, 127/127, 38/38, 258/258.
Manual checks pending: None.
Follow-ups: clear bodyMemory.previewing on every fresh open.
=====================================================================
