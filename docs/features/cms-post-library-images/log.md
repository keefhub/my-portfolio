=====================================================================
Task 1 — The image rules, the picker, and "Insert image" in the Markdown view
Completed: 2026-12-01      Commit: c8f23df

Summary: src/lib/admin/postImages.ts (imageMarkdown with escaped alt, imageSource encoding ASCII whitespace, ( ) < >; insertImageBlock placement and caret), PostImagePicker.tsx on PickerSurface (inner PickerBody mounted only while open: one listImages per opening, one pick guard, focus on Close), imagePicker.module.css (tokens), PostBodyField body bar (wrap class on the full-width row; Insert image disabled while saving; React onSelect/onBlur caret memory; pendingCaret applied after a pick). E2E-01..07 pass; cms-post-visual-editor 22 pass.
Decisions: the caret ref resets on every view change; onClose reasons add "button".
Deviations: Reference.md left for Step 3 (not in this Step's Files).
Files changed: src/lib/admin/postImages.ts, src/app/components/admin/PostImagePicker.tsx, imagePicker.module.css (added), src/app/components/admin/PostBodyField.tsx, postEditor.module.css (modified), e2e/cms-post-library-images.spec.ts (added)
E2E tests written: E2E-01..E2E-07.      Passed before the change: none
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: DOC-DESIGN PostImagePicker not yet in Reference.md — answered: Step 3 updates Reference.md)
Tier: high (large diff, 360 non-test lines)
Review: PASS (pipeline-risk-reviewer) — no raw-HTML injection through the name or address
Findings: edge-case | note | logged | imageSource leaves a trailing backslash and C0 controls raw; an address ending in "\" would escape the closing paren (storage addresses are percent-encoded, so unlikely)
Findings: nit | note | logged | a few lines of PostBodyField reformatted without behaviour change
=====================================================================
=====================================================================
Task 2 — "Insert image" in the visual editor
Completed: 2026-12-01      Commit: 85f3498

Summary: PostBodyVisual gains an insertImage handle (VisualHandle; touchedRef set on first focus and reset per editor; untouched → Selection.atEnd, else selection.to; empty paragraph replaced, paragraph start/end before/after, mid-paragraph tr.split then insert, deeper blocks after the top-level block; caret TextSelection.near after the image paragraph; only view.dispatch, so the existing plugin reports the change). PostBodyField shows Insert image in both views (visual: disabled until ready and while saving). Serializer stores ![greenhouse.png](U_GREEN) exactly. E2E-08..14 pass (14 in the file); cms-post-visual-editor 22 pass.
Decisions: the React 19 ref is destructured with the props (react-hooks/refs lint); the visual pick closes the picker only when insertImage returns true.
Deviations: None.
Files changed: src/app/components/admin/PostBodyVisual.tsx, PostBodyField.tsx (modified), e2e/cms-post-library-images.spec.ts (modified)
E2E tests written: E2E-08..E2E-14.      Passed before the change: none
Manual checks pending: None.

Attempts: 2
Auto-revisions: one — three test-construction defects ([auto] Decision 19, spec v0.2.1): E2E-08/09/11 counted ProseMirror's separator <img>s (now img:not(.ProseMirror-separator)); E2E-12 looked for the button after a new post's save closed the form (now on the reopened post); E2E-10's keyboard caret moves did nothing headless (now the DOM Selection API). Expected texts unchanged.
Mechanical gate: PASS
Tier: high (spec Risk: high)
Review: PASS (pipeline-risk-reviewer)
Findings: nit | note | logged | a false insertImage leaves the picker open silently (nearly unreachable: the button is disabled until ready and while saving)
Findings: test-gap | note | logged | E2E-10's "none" case clicks the surface first; the never-focused path is covered by E2E-09 only
=====================================================================
=====================================================================
Task 3 — Static guards, theme check, Reference.md and the earlier specs
Completed: 2026-12-01      Commit: 7dd5167

Summary: Reference.md: Insert image, PostImagePicker and postImages.ts under PostBodyField; insertImage under PostBodyVisual. E2E-15 (no dependency change since 0f6cfb9, @milkdown only in PostBodyVisual, tokens only, folder walk) and E2E-16 (picker colours in both themes) written. cms-post-library-images 16/16; cms-post-visual-editor 22/22; owner-manages-blog-posts 34/34; typecheck, lint, build clean. No earlier spec edited.
Decisions: None beyond the Step.
Deviations: E2E-14 (a Step 2 test) opened the picker after a Save had closed the form; it passed once in Task 2 only by timing. Fixed in the test only — reopen "Outside picture" before openPicker — under [auto] Decision 19 (the same rule as E2E-12); no assertion changed.
Files changed: Reference.md (modified), e2e/cms-post-library-images.spec.ts (modified)
E2E tests written: E2E-15, E2E-16.      Passed before the change: E2E-16 (picker already token-styled)
Manual checks pending: None.

Attempts: 2
Auto-revisions: None.
Mechanical gate: PASS
Tier: low
Review: none (low tier)
Findings: flaky | note | logged | one full run of the file failed E2E-14 at context.close() twice (5.3 min, slow environment); a second run passed 16/16
=====================================================================
Completion — cms-post-library-images
Completed: 2026-12-01

Built: an "Insert image" button beside the post body's Visual/Markdown switch opens a picker of the image library (loading, failed, empty and list states). Choosing an image puts ![name](address) into the post as its own block: in the Markdown view at the caret (or the end when no caret was placed), in the visual view as its own paragraph at the caret (splitting a paragraph when needed, or the end when the editor was never focused). One insertion per opening; the button is disabled while saving (and in the visual view until the editor is ready). An insertion is an ordinary edit, so autosave, history and the not-live count follow. Posts stay Markdown; no new dependency; no earlier test edited.
Deviations from the spec: the button sits beside the view switch, not inside the Formatting toolbar ([auto] Decision 2: earlier tests pin that toolbar's buttons). Fix commit 16abae7: E2E-14 raced its own stand-in file writes against the server's save; it now waits for the save, waits for idle, and writes atomically (no assertion changed).
[auto] decisions: 20 lines tagged [auto] in spec.md (including Decision 19: test-construction fixes — separator images excluded from image counts, "enabled again" checked on the reopened post, caret placed with the DOM Selection API).
Feature review: PASS
Findings: edge-case | note | logged | imageSource leaves a trailing backslash raw (library addresses are percent-encoded, so unreachable today)
Findings: doc | note | logged | Reference.md PostBodyField entry repeats "back to Markdown with a message"
Findings: edge-case | note | logged | a false insertImage leaves the picker open silently (nearly unreachable)
Findings: nit | note | logged | unrelated reformatting in PostBodyField
Final verification: npm run build ok; e2e/cms-post-library-images.spec.ts 16 passed, 0 failed, 0 skipped; E2E-14 10 of 10 repeats after the race fix. Earlier specs: cms-post-visual-editor 22/22, owner-manages-blog-posts 34/34.
Manual checks pending: None.
Follow-ups: encode "\" in image addresses; remove the duplicate Reference.md line.
=====================================================================
