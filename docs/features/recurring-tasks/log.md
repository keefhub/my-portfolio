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
