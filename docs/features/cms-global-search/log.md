=====================================================================
Task 1 — Pure search logic and the shell's list read
Completed: 2026-11-30      Commit: 6fca003

Summary: New src/lib/admin/search.ts (items per section, trimmed case-insensitive matching, first 8 results, unreadable sections listed); counts.ts keeps the entries via loadLists()/countsOf() so no new request is made.
Decisions: itemsFromRaw maps through each section's fromData (content only) then itemsFromEntries; a local menu-order constant for runSearch; loadCounts is countsOf(await loadLists()) with an unchanged result type.
Deviations: None.
Files changed: src/lib/admin/search.ts (created), src/lib/admin/counts.ts (modified)
E2E tests written: None (the packet's E2E-24 tests the Step 3 field; its early draft was set aside for Step 3).      Passed before the change: None.
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: none)
Tier: high (large-diff)
Review: risk reviewer PASS (review 1)
Findings: None.
=====================================================================
=====================================================================
Task 2 — List screens report their entries and open an entry on request
Completed: 2026-11-30      Commit: bf64d45

Summary: ListEditor and the five editors take ListScreenHooks: a report of entries to the shell (gated on "ready", keyed on entries/loadState) and an openEntryId that opens that entry once per mount and focuses the editor heading.
Decisions: open-by-id runs inside the existing load callback via openFormRef (kept current by a no-deps effect) and openIdRef captured at mount; search prop read through a ref; focus flag set only by the open-by-id path; heading tabIndex -1.
Deviations: open-by-id in the load callback rather than a separate effect (react-hooks lint); behaviour unchanged.
Files changed: src/app/components/admin/ListEditor.tsx, ExperienceEditor.tsx, ProjectsEditor.tsx, CertificationsEditor.tsx, TechStackEditor.tsx, BlogPostsEditor.tsx (all modified)
E2E tests written: None (the packet's rows run from Step 3).      Passed before the change: None.
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS after one fix (the first run refused an added eslint-disable comment; replaced by a ref)
Tier: high (implementer-deviation)
Review: risk reviewer PASS (review 1)
Findings: nit | note | logged | in dev StrictMode the double-mounted load may call openForm twice with the same entry; harmless, not in production
=====================================================================
