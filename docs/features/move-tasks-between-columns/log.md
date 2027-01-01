=====================================================================
Task 1 — The rule, the stored place, the move service and the route
Completed: 2026-12-08      Commit: f6e61b5

Summary: Added src/lib/admin/taskMove.ts (types, applyMove, announcement texts, MOVE_INSTRUCTIONS, messages), the position column (appended to TASK_SCHEMA_STATEMENTS and in supabase/migrations/20261208030000_task_positions.sql), TASKS_LIST_SQL ordered by coalesce(position, seq), seq, the move SQL, src/lib/server/taskMoveStore.ts (own write queue on the stand-in; one begin transaction with for update and a three-array unnest on PostgreSQL) and the owner-only route src/app/api/admin/tasks/move/route.ts (POST only; 200, 400, 401, 403, 404, 503; no-store).
Decisions: applyMove returns a shallow copy when nothing changed; the route copies refusal(), reply() and readBody() from the tasks route.
Deviations: None.
Files changed: src/lib/admin/taskMove.ts (created), src/lib/server/taskSql.ts (modified), supabase/migrations/20261208030000_task_positions.sql (created), src/lib/server/taskMoveStore.ts (created), src/app/api/admin/tasks/move/route.ts (created), e2e/move-tasks-between-columns.spec.ts (created)
E2E tests written: E2E-10, E2E-11, E2E-15      Passed before the change: None.
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: DOC-CLAUDE, cleared: Step 5 of the spec adds the CLAUDE.md route row)
Tier: high (spec Risk: high, large-diff)
Review: risk reviewer PASS (review 1)
Findings: edge-case | note | logged | the stand-in move writes back only valid stored tasks, so a hand-corrupted stand-in element is dropped (taskStore.ts does the same; tests do not depend on it)
Open: OQ-1, the real PostgreSQL move (begin, for update, text[] unnest) and the migration parse are not run by the stand-in suite; the owner checks moving in SIT after the merge.
=====================================================================
=====================================================================
Task 2 — The browser store, the move handler and the controls of the opened task
Completed: 2026-12-08      Commit: 552e4cd

Summary: Added src/lib/admin/taskMoveClient.ts (POST {id, columnId, index}; accepts only 200 {tasks} with exact task shapes), the board's moveTask (moves first, asks, restores and shows one --foreground alert on failure, under the lock; no request for a no-op), the "Move task" group in TaskDetails.tsx (Move up, Move down, Move to with the "Move to column" list; disabled rules; focus back to Move to), "No tasks here" for an empty column, and the .moveGroup disabled-button override on tokens so contrast stays at 4.5 or more.
Decisions: pendingFocusRef "move-to" only for a controls move, cleared when no task is open; every setNotice clears the move alert; the column list sits inside the Move task group.
Deviations: None in the code. The implementer ran git stash / stash pop, which unstaged the locked spec; the orchestrator verified it byte-identical to the staged version (sha256 match against the stash's index commit) and re-staged it before the gate. The gate's LOCKED check passed.
Files changed: src/lib/admin/taskMoveClient.ts (created), src/app/components/admin/TaskBoard.tsx (modified), src/app/components/admin/TaskDetails.tsx (modified), src/app/components/admin/taskBoard.module.css (modified), e2e/move-tasks-between-columns.spec.ts (modified)
E2E tests written: E2E-04, E2E-07, E2E-08, E2E-09, E2E-13, E2E-14      Passed before the change: None.
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: none)
Tier: high (spec Risk: high, large-diff, implementer-deviation)
Review: risk reviewer PASS (review 1)
Findings: None.
=====================================================================
=====================================================================
Task 3 — The dependency and dragging with the mouse and the finger
Completed: 2026-12-08      Commit: bfa403a

Summary: Installed @dnd-kit/core 6.3.1, @dnd-kit/sortable 10.0.0 and @dnd-kit/utilities 3.2.2 (@dnd-kit/accessibility 3.1.1 transitive; the lockfile adds only node_modules/@dnd-kit/*). Added src/app/components/admin/BoardDnd.tsx (the only @dnd-kit importer: the drag context, mouse 6 px and touch 250 ms / 8 px sensors, the D-25 collision rule writing one targetRef, SortableCard on the existing title button, ColumnItem, an aria-hidden drag copy) and wired it into TaskBoard.tsx; touch CSS on the card button keeps swipe-to-scroll. The test author amended the pinned dependency assertions of six earlier specs (D-24) and E2E-ACC-22's fetch-call list (D-27).
Decisions: Column droppable ids are column:<id>; the aimed column's outline comes from a small context; SortableCard spreads only aria-roledescription, aria-describedby and tabIndex; a busy board spreads no listeners; no keyboard sensor yet (Step 4).
Deviations: None. The implementer fetched one base commit (git objects only) missing from the shallow clone so cms-post-visual-editor's amended test could read it.
Files changed: package.json (modified), package-lock.json (modified), src/app/components/admin/BoardDnd.tsx (created), src/app/components/admin/TaskBoard.tsx (modified), src/app/components/admin/taskBoard.module.css (modified), e2e/move-tasks-between-columns.spec.ts (modified), e2e/cms-reorder-entries.spec.ts (modified), e2e/cms-post-visual-editor.spec.ts (modified), e2e/ask-follow-ups-in-a-chat.spec.ts (modified), e2e/cms-image-gallery.spec.ts (modified), e2e/cms-post-library-images.spec.ts (modified), e2e/ask-chat-and-courses-acceptance.spec.ts (modified)
E2E tests written: E2E-01, E2E-02, E2E-05, E2E-06, E2E-19      Passed before the change: None of this feature's rows. Of the amended earlier tests, cms-image-gallery E2E-18, cms-post-library-images E2E-15 and ask-chat-and-courses-acceptance E2E-ACC-22 pass with or without the install by design (they strip the @dnd-kit entries); the other three failed before the install.
Manual checks pending: E2E-18 (touch drag on a real touch screen).

Attempts: 1
Auto-revisions: The test author found that E2E-ACC-22's "new fetch calls only where the service calls live" already failed before this Step (the earlier task-board browser stores call the site's own /api/admin/ addresses). The spec writer decided D-27 (the list names the four task-board stores) in the commit "docs(move-tasks-between-columns): revise the spec after a blocked task" (revision 1 of 2).
Mechanical gate: PASS (warnings: DOC-DESIGN, cleared: Step 5 adds BoardDnd to Reference.md)
Tier: high (large-diff, package.json)
Review: risk reviewer PASS (review 1)
Findings: conformance | note | follow-up | a mouse drag released over the card's own title button may still fire click and open the card; Step 4's click guard (D-26) is to cover it, confirm then
Findings: nit | note | logged | the <ol> inside <BoardDnd> is not re-indented (formatting only)
=====================================================================
=====================================================================
Task 4 — The keyboard
Completed: 2026-12-08      Commit: a2dcf3a

Summary: BoardDnd.tsx gains dnd-kit's KeyboardSensor (start Space, end Space, cancel Escape and Tab) with a logic-based coordinate getter that writes the one targetRef (D-25): Up and Down stay in the column and stop at its ends, Left and Right keep the place, else the bottom, else place 1 of an empty column. Announcements come from moveAnnouncement and are deduplicated by target key; the drop target is snapshotted (endRef) before targetRef clears; focus returns to the moved card after a keyboard drop or cancel, retried until the card remounts.
Decisions: SortableCard's onKeyDown calls listeners.onKeyDown itself; a Space key-up click guard (cleared by the click, the next keydown, blur or setTimeout(0)); a pointer-drag click guard, a context ref set for 100 ms after a pointer drag ends, which closes Task 3's follow-up about a release over the title opening the card.
Deviations: None.
Files changed: src/app/components/admin/BoardDnd.tsx (modified), e2e/move-tasks-between-columns.spec.ts (modified)
E2E tests written: E2E-03, E2E-12, E2E-20      Passed before the change: None
Manual checks pending: None new (E2E-18 stays manual).

Attempts: 1
Auto-revisions: None
Mechanical gate: PASS (no warnings)
Tier: high (large-diff, 172 non-test lines)
Review: risk reviewer PASS (review 1)
Findings: edge-case | note | follow-up | the Space key-up guard is also set while the board is busy (no drag starts), so Space on a card during a save does not open it; set the guard only when not disabled
Findings: edge-case | note | logged | the 100 ms pointer-drag guard is not reachable by a person but could be exact: clear it on the next press on a card, keep the timer as a fallback
Findings: nit | note | logged | focusRef stays set when the dropped card never reappears (deleted right after); harmless, it only writes a ref
=====================================================================
=====================================================================
Task 5 — Prove the public site is clean and name the move in the docs
Completed: 2026-12-08      Commit: 982228b

Summary: CLAUDE.md gains a Routes row for /api/admin/tasks/move/ (owner-only POST: id, columnId, index; owner check first; one-transaction renumbering; dynamic) and its Content storage sentence on tasks says the place is kept in the position column (null for a task never moved) and that only the Tasks section loads the drag packages. Reference.md's Tasks line and component tree name BoardDnd, taskMove, taskMoveClient, taskMoveStore and the route.
Decisions: None.
Deviations: None.
Files changed: CLAUDE.md (modified), Reference.md (modified), e2e/move-tasks-between-columns.spec.ts (modified)
E2E tests written: E2E-16, E2E-17      Passed before the change: E2E-16 (a public-isolation proof of the code Steps 1-4 wrote; it fails on a stray @dnd-kit importer, drag code in a public script, or a public page carrying a task title)
Manual checks pending: E2E-18 (touch drag on a real touch screen).

Attempts: 1
Auto-revisions: None
Mechanical gate: PASS (no warnings)
Tier: low
Review: none (low tier)
Findings: None
=====================================================================
=====================================================================
Completion — move-tasks-between-columns
Completed: 2026-12-08

Summary: The owner moves a task to another column or another place in its column by dragging it with the mouse, by a long press on a touch screen, with the keyboard (Space, the arrow keys, Space; Escape or Tab cancels) or with the move controls in the opened task. The place is kept in a new nullable position column of the tasks table (migration and first use; null keeps creation order), saved through the owner-only POST /api/admin/tasks/move/ in one transaction. A failed move puts the card back and says why. @dnd-kit/core, sortable and utilities (intent §4) are imported only by BoardDnd.tsx in the admin panel; no public page loads them.
Verification: npm run build ok; npx playwright test e2e/move-tasks-between-columns.spec.ts 20 passed, 0 failed (.run-logs/move-tasks-between-columns/completion.txt). Six earlier specs that pin the dependency set or the fetch-call list were amended (D-24, D-27) and passed in Task 3's gate.
Deviations: None.
Auto-revisions: 1 (D-27: E2E-ACC-22's fetch-call list names the task-board browser stores; it already failed before this feature).
Feature review: PASS (review 1)
Findings: edge-case | note | follow-up | the Space key-up click guard is also set while the board is busy, so Space on a card during a save does not open it; set it only when not disabled
Findings: edge-case | note | logged | the 100 ms pointer-drag click guard is a fixed timer; harmless, could be cleared on the next press
Findings: nit | note | logged | the <ol> inside <BoardDnd> in TaskBoard.tsx is not re-indented
Findings: edge-case | note | logged | OQ-1: the PostgreSQL move (one transaction, unnest of text[]) and the migration are not run by the stand-in suite; the owner checks moving in SIT after the merge
Manual checks pending: E2E-18 (touch drag on a real touch screen).
=====================================================================
