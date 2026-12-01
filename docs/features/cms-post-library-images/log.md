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
