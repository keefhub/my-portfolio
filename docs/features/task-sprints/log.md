### Task 1 — The rules, the tables, the SQL, the sprint service and the owner-only route (523d543)
- Gate: MECH PASS, tier high; warning DOC-CLAUDE (new route row) is planned for Step 6.
- Risk review: PASS, no findings (a concurrent duplicate on PostgreSQL is caught by the unique index and the 23505 catch).
- Earlier task specs all green (204) and cms-post-date-calendar 19; task-sprints 4/4.
### Task 2 — Save the sprint with the task, check it exists and clean up with the task (b0b95df)
- Gate: MECH PASS, tier high, no warnings.
- Risk review: APPROVE, no findings. Notes: the PostgreSQL branches are reviewed, not run; an add whose column and sprint are both missing answers sprint-not-found on PostgreSQL and column-not-found on the stand-in (D-04, documented).
- Earlier task specs all green (204) and cms-post-date-calendar 19; task-sprints 6/6.
### Task 3 — The sprint panel: add a sprint, the list and the delete confirmation (942fd93)
- Gate: MECH PASS, tier high (escalated from low by size, 393 lines, and a warning); warning DOC-DESIGN (SprintPanel not in Reference.md) is cleared by Step 6, which adds the component-tree line.
- Risk review: APPROVE. Deviation, accepted: the panel sits in the existing toolbar row after "Manage tags", not after the add-column form; a row of its own pushed a card in move-tasks-between-columns E2E-02 out of the 800 px drag range. Nit: the SprintPanel JSX in TaskBoard.tsx is indented one level shallow.
- Earlier task specs all green (204) and cms-post-date-calendar 19; task-sprints 10/10.
### Task 4 — The selector, the filtered board, the card line and the move translation (c3f5065)
- Gate: MECH PASS, tier high, no warnings.
- Risk review: APPROVE, no findings. translateMove matches applyMove for every case (up, down, other column, bottom, no shown others, no filter). Note: an index above the shown count maps to "after the last shown task", where applyMove would refuse it; the UI never sends one.
- The selector sits in the toolbar row with width auto, so the board is no taller; the first attempt (full-width select) failed move-tasks-between-columns E2E-02 (drag range), and this version passes 20/20.
- Earlier task specs all green (204) and cms-post-date-calendar 19; task-sprints 14/14.
### Task 5 — The "Sprint" field, the save with the sprint and the add preselect (ec39575)
- Gate: MECH PASS, tier low, no warnings; no risk review (Risk: low).
- Earlier task specs all green (204) and cms-post-date-calendar 19; task-sprints 18/18.
### Task 6 — The migration, the isolation proofs and the docs (c1cb93f)
- Gate: MECH PASS, tier high, no warnings.
- Risk review: APPROVE, no findings (the migration matches taskSql.ts lines 22-27 exactly).
- E2E-20 passed before the change (an isolation proof over Steps 1-5).
- Earlier task specs all green (204) and cms-post-date-calendar 19; task-sprints 21/21.

## Completion

- Summary: sprints with a name, a start and an end day (owner-only route /api/admin/tasks/sprints/, tables task_sprints and task_sprint_links, migration 20261208100000_task_sprints.sql); a task is put in a sprint from the task form (optional sprintId body key, saved with the task in one transaction); the Sprint planning panel adds, lists and deletes sprints after confirmation; the "Show sprint" selector shows all tasks or one sprint, the card shows "Sprint: <name>", and a move made on a filtered view never reorders hidden tasks.
- Verification: build ok; e2e/task-sprints.spec.ts 21 passed, 0 failed (.run-logs/task-sprints/completion.txt). Every earlier task spec (204) and cms-post-date-calendar (19) green at each gate.
- Automatic spec revisions used: 0.
- Deviations: the sprint panel and the "Show sprint" selector sit in the board's existing toolbar row (not a row of their own after the add-column form), so the board grows no taller and move-tasks-between-columns E2E-02's drag stays in range (Steps 3 and 4, accepted by their risk reviews).
- Feature review: PASS. Notes, no fix: the SprintPanel JSX in TaskBoard.tsx is indented one level shallow; a change to a missing task that names a missing sprint answers 404 sprint-not-found rather than not-found (both 404; same as the documented add difference); translateMove maps an index above the shown count to the end, where applyMove would refuse it (the UI never sends one).
- Open: OQ-1 / R-1, the PostgreSQL paths (the date casts, for share inside the transaction, the 23505 mapping) are reviewed, not run; add, use and delete a sprint in SIT before merging. OQ-2, the drag path of translateMove is not driven by the suite (the move controls are).
- Manual checks pending: none.
