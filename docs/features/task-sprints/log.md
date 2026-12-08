### Task 1 — The rules, the tables, the SQL, the sprint service and the owner-only route (523d543)
- Gate: MECH PASS, tier high; warning DOC-CLAUDE (new route row) is planned for Step 6.
- Risk review: PASS, no findings (a concurrent duplicate on PostgreSQL is caught by the unique index and the 23505 catch).
- Earlier task specs all green (204) and cms-post-date-calendar 19; task-sprints 4/4.
### Task 2 — Save the sprint with the task, check it exists and clean up with the task (b0b95df)
- Gate: MECH PASS, tier high, no warnings.
- Risk review: APPROVE, no findings. Notes: the PostgreSQL branches are reviewed, not run; an add whose column and sprint are both missing answers sprint-not-found on PostgreSQL and column-not-found on the stand-in (D-04, documented).
- Earlier task specs all green (204) and cms-post-date-calendar 19; task-sprints 6/6.
