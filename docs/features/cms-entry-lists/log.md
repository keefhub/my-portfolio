=====================================================================
Task 1 — Shared list messages and the per-section cell texts
Completed: 2026-11-30      Commit: 049618c

Summary: Pure additions to six admin lib files: shared list messages and NONE_TEXT, per-section cell text helpers (experience year, project description/tech, certification badge/link, tech count, post date/slug), "New post" add label and the Experience empty sentence.
Decisions: NONE_TEXT imported by projects/certifications from ./list (type-only imports there, no cycle); description/link helpers return the saved value untouched when non-empty, trimming only for the emptiness check; blogPostLines rebuilt from the new helpers with identical output.
Deviations: None.
Files changed: src/lib/admin/list.ts, experience.ts, projects.ts, certifications.ts, techstack.ts, blogposts.ts (all modified)
E2E tests written: None.      Passed before the change: None.
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: none)
Tier: low
Review: none (low tier)
Findings: None.
=====================================================================
=====================================================================
Task 2 — The table, the cards, the row delete and the Experience and Projects lists
Completed: 2026-11-30      Commit: eb67734

Summary: ListEditor renders a real table (cards below 768 px) with per-section columns, a row header and an Actions cell; delete only through the inline "Confirm delete"; Experience and Projects get their columns.
Decisions: Actions cell holds a flex div for buttons plus a separate confirm group; unused itemStyle/listStyle removed; Experience empty text from EXPERIENCE_MESSAGES.emptyList; without `columns` a single "Entry" column shows label plus rowDetails.
Deviations: None.
Files changed: src/app/components/admin/ListEditor.tsx (modified), src/app/components/admin/entryList.module.css (created), src/app/components/admin/ExperienceEditor.tsx (modified), src/app/components/admin/ProjectsEditor.tsx (modified), Reference.md (modified, orchestrator doc update after the gate)
E2E tests written: E2E-01, 07, 08, 09, 10, 11, 12, 13, 15, 20, 22      Passed before the change: E2E-22 (guard)
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: none)
Tier: high (large-diff, test-passed-before-change)
Review: risk reviewer PASS (review 1)
Findings: nit | note | logged | `.secondary` CSS class unused until Step 3
=====================================================================
