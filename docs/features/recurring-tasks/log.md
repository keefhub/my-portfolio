### Task 1 — The pure rules, the table, the SQL and the owner-only read of the repeats (367f317)
- Gate: MECH PASS, tier high; warning DOC-CLAUDE (new route row) is planned for Step 4.
- Risk review: PASS, no findings.
- Earlier task specs all green (22/21/15/21/20/20/20/20/14/17); E2E-01 passes.
### Task 2 — Save the choice with the task and make the copy inside the move (a95e139)
- Gate: MECH PASS, tier high, no warnings.
- Risk review: PASS; two notes, no fix: the stand-in write order leaves a copied mark with no copy if the process dies mid-move (impact R-2 accepts it); a task that already copied never copies again even if Repeats is set again (at most one copy per task).
- Earlier task specs all green; recurring-tasks 7/7.
### Task 3 — The "Repeats" field, the "Repeats: …" line and the board wiring (3baabe8)
- Gate: MECH PASS, tier low, no warnings; no risk review (Risk: low).
- E2E-10 and E2E-11 passed before the change (regression guards over Step 2's server work); E2E-10 waits for both move replies before reloading (3/3 repeat runs).
- Earlier task specs all green; recurring-tasks 11/11.
### Task 4 — The migration, the isolation proofs and the docs (bf470d5)
- Gate: MECH PASS, tier high, no warnings.
- Risk review: PASS, no findings (the migration matches taskSql.ts character for character).
- E2E-13 passed before the change (an isolation proof over Steps 1-3).
- Earlier task specs all green; recurring-tasks 14/14.

## Completion

- Summary: a task can repeat daily, weekly or monthly; moving it into the done column copies it once (same transaction as the move) with its tags and unticked checklist, the next due date and the first other column; the "Repeats" field and line in the panel; the owner-only read GET /api/admin/tasks/repeats/; the task_repeats table (migration 20261208090000_task_repeats.sql).
- Verification: build ok; e2e/recurring-tasks.spec.ts 14 passed, 0 failed (.run-logs/recurring-tasks/completion.txt). Every earlier task spec green at each gate.
- Automatic spec revisions used: 0.
- Deviations: none.
- Feature review: PASS. Notes, no fix: the stand-in writes the copy's rows before the tasks list (a process death mid-move leaves a copied mark with no copy; impact R-2 accepts it); a failed board refresh after a copy is swallowed, so the copy's tags, checklist and Repeats line show only after the next reload (the server data is correct).
- Open: OQ-1, the real PostgreSQL path (the copy inside the move, gen_random_uuid()) is tested only by code review; check it in SIT.
- Manual checks pending: none.
