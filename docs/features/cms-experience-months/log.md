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
=====================================================================
Task 3 — Update the two earlier specs that type or read Year and Duration
Completed: 2026-12-01      Commit: c68181c

Summary: owner-manages-experience (29/340 → 29/346) and hosting-and-backend-migration-acceptance (33/420 → 33/421) choose months via a copied chooseMonth helper; the refusal test (no. 18) runs the five literal cases Start month, Title, Company, End month, Description. Tests no. 2, 5 and 9 unedited. Eleven files that open the Experience editor: 306 passed, 0 failed (ACC-16 excluded); typecheck, lint clean.
Decisions: test no. 18 keeps expect(dbExperience(), name); "other fields kept" skips the blanked key; the two month-line expects use if/else (+3 expect( lines, so 346 vs the stated ≥345).
Deviations: None.
Files changed: e2e/owner-manages-experience.spec.ts, e2e/hosting-and-backend-migration-acceptance.spec.ts (modified)
E2E tests written: None new.      Passed before the change: n/a
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS
Tier: low
Review: none (low tier)
Findings: audit | note | logged | owner-manages-experience refusal test: blank-Year and blank-Duration cases became Start month and End month cases; the lost browser checks (blank Year/Duration shown with nothing sent, typed text trimmed through the form, "other fields kept" on those values) stay proven by unedited tests no. 2, 5, 9 and route tests — owner to audit (spec Decision 5)
=====================================================================
=====================================================================
Task 4 — The static guards and the documentation
Completed: 2026-12-01      Commit: b3b1fd2

Summary: Reference.md: Experience form prose under ExperienceEditor; MonthPicker beside DatePicker. E2E-16..18 written. cms-experience-months 18/18; retire-firebase named tests 2/2; hosting old-backend search 1/1; cms-post-date-calendar guards 3/3; typecheck, lint, build clean.
Decisions: None beyond the Step.
Deviations: None.
Files changed: Reference.md (modified), e2e/cms-experience-months.spec.ts (modified)
E2E tests written: E2E-16..E2E-18.      Passed before the change: E2E-16, E2E-17 (static guards over Steps 1–3's work)
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS
Tier: low
Review: none (low tier)
=====================================================================
Completion — cms-experience-months
Completed: 2026-12-01

Built: an Experience entry can carry startMonth, endMonth and current inside its own data (only when a start month is set); the Experience form replaces the typed Year and Duration with Start month, End month and "I still work here" month pickers (MonthPicker on PickerSurface); on save the public year and duration text are generated ("Mon YYYY – Mon YYYY" / "Mon YYYY – present"), so the public site keeps reading the same text and changes only at Publish. The server refuses future, out-of-order or missing months with the same rules as the browser. Existing entries are pre-filled by recognising their text, with no write on open; an unrecognisable entry keeps its wording, shown in the form, until months are picked. UTC only.
Deviations from the spec: None.
[auto] decisions: 17 lines tagged [auto] in spec.md.
[human: intent §4] decisions: data store (c), start month, end month and "still there" stored on each Experience entry beside its year and duration text.
Earlier-test changes for the owner's audit: owner-manages-experience refusal test — blank-Year and blank-Duration cases became Start month and End month cases (Decision 5); the lost browser checks stay proven by unedited tests no. 2, 5, 9 and the route tests. Counts 340 → 346 and 420 → 421 expect(.
Feature review: PASS
Findings: nit | note | logged | MonthPicker imports ../../../lib/admin/months relatively where other components use @/
Final verification: npm run build ok; e2e/cms-experience-months.spec.ts 18 passed, 0 failed, 0 skipped. Eleven files that open the Experience editor: 306 passed (Task 3).
Manual checks pending: None.
Follow-ups: use the @/ alias in MonthPicker.
=====================================================================
