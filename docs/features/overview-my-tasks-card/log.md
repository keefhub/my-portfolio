### Task 1 — dd349b3
- Gate: MECH PASS, tier high (large diff); DOC-DESIGN warning answered: Step 2 adds the Reference.md line.
- Risk review: PASS (two notes, no change).
- Automatic revisions used: 2 of 2 (D-22 no done-column read, after cms-global-search E2E-16 failed 3/3; D-23 no write, after cms-panel-shell E2E-11 got 409 from a late stand-in seeding write, 3 of 8 runs).
- Verify: build ok; E2E-01..12 12 passed; cms-panel-shell 5 titles x3 0 failed; cms-global-search E2E-16 passed; task family 294 passed.
### Task 2 — 60a4044
- Gate: MECH PASS, tier low.
- Verify: build ok; overview-my-tasks-card 15 passed; task family 294 passed; cms-admin-redesign ACC-36 passed.
## Completion
- Summary: the Overview shows a "My tasks" card (Overdue, Due this week, In progress; five titles then "and N more"; empty line, loading, error alert, Open Tasks), worked out in the browser from the tasks, the clock and (only when a task exists) the columns. It writes nothing and never reads the done column (D-22, D-23).
- Verification: build ok; e2e/overview-my-tasks-card.spec.ts 15 passed, 0 failed; task family 294 passed; cms-panel-shell 5 titles x3 0 failed; cms-global-search E2E-16 passed.
- Deviations: none from spec 0.4.0. Two automatic revisions used (D-22 after cms-global-search E2E-16 caught the late done-column read; D-23 after cms-panel-shell E2E-11 got 409 from a late stand-in seeding write).
- Feature review: PASS. Notes left open: no test asserts "no done-column read" on a non-empty board (only E2E-05, empty board); the CLAUDE.md sentence does not say the columns are read only when a task exists (Reference.md does); R-8, a database that never decided its done column and already holds tasks in Done shows them unfinished until Tasks is opened once.
- Manual checks pending: none.
