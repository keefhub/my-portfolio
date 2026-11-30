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
