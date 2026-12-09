- Step 1 committed (41691c0): the due rule, the board's today and the card line. The first attempt stopped on E2E-06 (light theme): --accent-secondary-ink measured 1.97:1 on the admin card. Automatic revision 1 (0.3.0, D-08) switched to --foreground with weight 700. Gate MECH PASS, tier high. Risk review PASS. Task family 266 passed.
- Step 2 committed (0387b61): the isolation proofs and the docs. Gate MECH PASS, tier low. ACC-22 recorded (baseline failure, not gated) in record-acc22-step2.txt. The whole spec runs 11 tests (E2E-06 runs once per theme), not the 10 the Step counted.
## Completion

- Summary: a task card shows "Overdue" (bold) when its Singapore due day has passed and "Due today" on the day. Finished tasks, tasks with no due date and tasks with an unreal due date get no label. Today comes from the server clock through singaporeDay and is fixed at board load. Nothing is stored or published.
- Verification: npm run build ok; e2e/show-overdue-tasks.spec.ts 11 passed, 0 failed; task family 266 passed.
- Feature review: PASS, no blocking findings.
- Deviations: automatic revision 1 (0.3.0, D-08) changed Overdue to --foreground at weight 700, because --accent-secondary-ink measured 1.97:1 on the admin light card. The spec runs 11 tests, not 10 (E2E-06 runs once per theme).
- Open:
  - OQ-1: the production clock path is untested; check it in SIT.
  - OQ-2: there is no label in the opened task.
  - OQ-3: the name burndownToday is kept.
  - ACC-22 fails at baseline.
- Manual checks pending: none.
