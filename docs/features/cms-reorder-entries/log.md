=====================================================================
Task 1 — The drop rule, the reorder helper and the handle name
Completed: 2026-11-30      Commit: b3611fb

Summary: Three pure helpers added to src/lib/admin/list.ts: dropIndex, reorderEntry and dragHandleLabel.
Decisions: reorderEntry returns null for an unknown id, an out-of-range or non-integer index, or an unchanged order; it renumbers positions 0..n-1 without mutating its input. No new imports.
Deviations: None.
Files changed: src/lib/admin/list.ts (modified)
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
Task 2 — One commit path for a reorder, with focus return, and the control tests
Completed: 2026-11-30      Commit: 03a9900

Summary: A private commitReorder in ListEditor shows the new order optimistically, saves only changed positions, restores on failure and returns focus to the control used (or the other move control when it is gone).
Decisions: pendingFocus is a ref consumed by an effect keyed on busy (a state version tripped react-hooks/set-state-in-effect); rows carry data-entry-id, move buttons data-reorder-control; the restart began from the first attempt's ListEditor.tsx unchanged.
Deviations: None.
Files changed: src/app/components/admin/ListEditor.tsx (modified), e2e/cms-reorder-entries.spec.ts (created)
E2E tests written: E2E-03, 04, 05, 06, 12, 18, 24      Passed before the change: E2E-03, 05, 06, 12, 24 (existing behaviour; regression guards)
Manual checks pending: None.

Attempts: 1 (restarted once by an auto-revision)
Auto-revisions: E2E-18's final assertion contradicted the same-control focus rule (and E2E-04); Decision 22 keeps the rule and corrects the row.
Mechanical gate: PASS (warnings: none)
Tier: high (test-passed-before-change)
Review: risk reviewer PASS (review 1)
Findings: vacuous-test | note | logged | E2E-03/05/06/24 guard existing behaviour, not the optimistic path itself; E2E-12, 04, 18 are real guards
Findings: vacuous-test | note | logged | "one save at a time" is probed only by E2E-22 in a later Step
=====================================================================
=====================================================================
Task 3 — The drag handle, the pointer drag, the landing line and the drag tests
Completed: 2026-11-30      Commit: 3595a2e

Summary: Movable lists with 2+ rows get a "Drag <entry>" handle (Pointer Events with capture, no library); the dragged row dims and a 3 px landing line marks the drop; drops commit through the Step 2 path.
Decisions: drag state mirrored in a ref so pointerup reads the latest target; handlers on the handle button; handle inline style is buttonStyle without cursor/color/padding/background, .dragHandle sets min-width 44px; feedback attributes computed at render from reorderEntry.
Deviations: None.
Files changed: src/app/components/admin/ListEditor.tsx (modified), src/app/components/admin/entryList.module.css (modified), e2e/cms-reorder-entries.spec.ts (modified), Reference.md (modified, orchestrator doc update after the gate)
E2E tests written: E2E-01, 02, 07, 08, 09, 10, 11, 13, 14, 15, 19, 20, 22, 23      Passed before the change: E2E-19 (nothing rendered yet)
Manual checks pending: None.

Attempts: 1
Auto-revisions: None. The orchestrator returned the locked test to its author once: E2E-10/E2E-11 alert locator filtered by text, as E2E-12 does (Next's route announcer is also role="alert").
Mechanical gate: PASS (warnings: none)
Tier: high (large-diff, test-passed-before-change)
Review: risk reviewer PASS (review 1)
Findings: structure | note | logged | ListEditor.tsx reflowed lines the Step did not name (formatting only)
Findings: edge-case | note | logged | no auto-scroll while dragging in a list taller than the viewport; not asked for
=====================================================================
=====================================================================
Task 4 — Touch and phone rules for the handle, and the regression run
Completed: 2026-11-30      Commit: 7a9eb41

Summary: .dragHandle gains min-height 44px and -webkit-user-select none (Step 3 already set width, cursor, touch-action and colours). Touch drag works through CDP touch events; nine earlier list specs pass (234, equal to the recorded --list count).
Decisions: No phone rule needed — .actionButtons already wraps with min-width 0.
Deviations: None.
Files changed: src/app/components/admin/entryList.module.css (modified), e2e/cms-reorder-entries.spec.ts (modified)
E2E tests written: E2E-16, 17, 21      Passed before the change: E2E-16, 17, 21 (Step 3 had delivered most of the CSS)
Manual checks pending: None.

Attempts: 1
Auto-revisions: None. A spec wording fix replaced a "<the same nine files>" placeholder in Step 4's Verify (the gate runs it literally).
Mechanical gate: PASS (warnings: none)
Tier: high (test-passed-before-change)
Review: risk reviewer PASS (review 1)
Findings: vacuous-test | note | logged | 44px height is also set inline, so that one assertion would pass without the new CSS line; the rows remain meaningful guards
=====================================================================
=====================================================================
Completion — cms-reorder-entries
Completed: 2026-11-30

Built: Experience, Projects, Certifications and Tech stack rows can be reordered by Move up/down or by dragging a "Drag <entry>" handle (Pointer Events, mouse and touch, no library). Every move shows the new order at once, saves only changed positions, restores and alerts on failure, allows one save at a time, sends nothing for a no-op, and returns focus to the control used (Decision 22 fallback when it disappears). A dimmed row and a 3 px landing line show the drop. Public pages change only on Publish.
Deviations from the spec: Reference.md's ListEditor description was updated by the orchestrator (do-this docs rule for a changed component; spec Decision 17 said no doc edits). ListEditor.tsx carries formatting-only reflows of unrelated lines.
[auto] decisions: 17 lines tagged [auto] in spec.md, including run-time Decision 22 (same-control focus rule kept; E2E-18 corrected). [human: intent §4/§5/§8]: Decisions 1-5.
Feature review: PASS
Findings: doc | note | logged | Reference.md edited although Decision 17 says not
Findings: nit | note | logged | formatting-only reflows in ListEditor.tsx
Findings: edge-case | note | logged | no auto-scroll while dragging a list taller than the viewport (deferred in the story)
Findings: vacuous-test | note | logged | E2E-17's 44 px height also holds from the inline style
Final verification: npm run build ok; e2e/cms-reorder-entries.spec.ts 24 passed, 0 failed, 0 skipped. Nine earlier list specs: 234 passed (serial, one retry), equal to the recorded --list count.
Manual checks pending: None.
Follow-ups: auto-scroll while dragging, if wanted.
=====================================================================
