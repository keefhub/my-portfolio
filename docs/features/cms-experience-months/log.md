=====================================================================
Task 1 — The pure month module, the text rules and the stored shape
Completed: 2026-12-01      Commit: c0fe4c4

Summary: src/lib/admin/months.ts (pure UTC month logic; imports ./calendar); experience.ts gains the optional month keys, experienceDurationText, the panel-shape check (startMonth defined) beside the unchanged legacy check, month keys written only for a non-empty startMonth, and experienceEditorFromData recognition. E2E-01..03 pass; owner-manages-experience E2E-02 (legacy check) passes.
Decisions: legacy vs panel shape by startMonth === undefined; year and duration are never errors in panel shape; month texts compared as strings.
Deviations: None.
Files changed: src/lib/admin/months.ts (added), src/lib/admin/experience.ts (modified), e2e/cms-experience-months.spec.ts (added)
E2E tests written: E2E-01..E2E-03.      Passed before the change: none
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS
Tier: high (spec Risk: high; large diff, 214 non-test lines)
Review: PASS (pipeline-risk-reviewer) — no path stores month keys without matching generated text; legacy entries unchanged
=====================================================================
=====================================================================
Task 2 — The month picker, its styles and the Experience form
Completed: 2026-12-01      Commit: 03debec

Summary: MonthPicker.tsx (3×4 month grid on PickerSurface/PickerHeader unedited; arrows ∓1/∓3, Home/End within the year, PageUp/PageDown ∓12; aria-disabled unavailable months with the reason in a live region; roving focus, focus return); picker.module.css month rules appended (tokens only); ExperienceEditor Start month, End month, "I still work here" (clears the end month), the "Current wording" line while startMonth is empty or absent and year or duration is set; undefined month keys tolerated. E2E-04..15 pass.
Decisions: roving focus via a wantFocus ref and an effect, as DatePicker; a year step moves the view and the focused month together; a press on an unavailable month shows the note and keeps the picker open.
Deviations: None.
Files changed: src/app/components/admin/MonthPicker.tsx (added), src/app/components/admin/picker.module.css, src/app/components/admin/ExperienceEditor.tsx (modified), e2e/cms-experience-months.spec.ts (modified)
E2E tests written: E2E-04..E2E-15.      Passed before the change: none
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: DOC-DESIGN MonthPicker not yet in Reference.md — answered: Step 4 adds it)
Tier: high (large diff, 302 non-test lines)
Review: PASS (pipeline-risk-reviewer)
Expected: owner-manages-experience and hosting-and-backend-migration-acceptance fail on Year/Duration until Step 3
=====================================================================
