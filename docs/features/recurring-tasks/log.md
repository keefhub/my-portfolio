### Task 1 — The pure rules, the table, the SQL and the owner-only read of the repeats (367f317)
- Gate: MECH PASS, tier high; warning DOC-CLAUDE (new route row) is planned for Step 4.
- Risk review: PASS, no findings.
- Earlier task specs all green (22/21/15/21/20/20/20/20/14/17); E2E-01 passes.
### Task 2 — Save the choice with the task and make the copy inside the move (a95e139)
- Gate: MECH PASS, tier high, no warnings.
- Risk review: PASS; two notes, no fix: the stand-in write order leaves a copied mark with no copy if the process dies mid-move (impact R-2 accepts it); a task that already copied never copies again even if Repeats is set again (at most one copy per task).
- Earlier task specs all green; recurring-tasks 7/7.
