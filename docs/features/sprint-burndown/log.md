### Task 1 — Add `recharts` and amend the five earlier dependency pins (89244f3)
- Gate: first run MECH FAIL only because Verify listed ask-chat-and-courses-acceptance ACC-22, which already failed before this slice (OQ-3); automatic revision 1 (spec v0.3.0, D-21) records it instead of gating it. Rerun: MECH PASS, tier low, no warnings; no risk review.
- Record: ACC-22 exit 1 before the install and after it, failing only at "new fetch calls only where the service calls live" (.run-logs/sprint-burndown/record-acc22-step1.txt); no dependency line fails.
- The five amended tests pass; cms-reorder-entries "public pages carry no drag code" passes; sprint-burndown E2E-01 passes.
### Task 2 — The pure rules of the burndown (fc00aa4)
- Gate: MECH PASS, tier low, no warnings; no risk review (Risk: low). No tests of its own: E2E-02 to E2E-14 in Task 3 prove the rules.
- Decisions: a start after the end gives days: []; dayLabel of an unparseable day is "".
### Task 3 — The Burndown button, the three reads and the section with its table (41f30be)
- Gate: MECH PASS, tier high; warning DOC-DESIGN (BurndownPanel not in Reference.md) is cleared by Step 5, which adds the tree line.
- Risk review: APPROVE, no findings.
- E2E-08 passed before the change (an owner-only guard over the three existing routes).
- Earlier task specs all green (225: 204 + task-sprints 21) and cms-post-date-calendar 19; move-tasks-between-columns E2E-02 (height hazard) passes; sprint-burndown 15/15.
- Step 4 committed (738a206): the lazy burndown chart. Gate MECH PASS, tier high; risk review APPROVE, no blocking findings. Gate warning DOC-DESIGN (BurndownChart not in Reference.md) is cleared by Step 5's tree line.
- Step 5 committed (d1cce98): the docs. Gate MECH PASS, tier low. ACC-22 recorded (baseline failure, not gated) in record-acc22-step5.txt. Test deviation: the row's `burndown/` check is asserted as `/burndown/` because implementation-order row 74 holds docs/features/sprint-burndown/story.md.
## Completion

- Summary: the owner can open a burndown for the shown sprint. It has a table of days and a lazy recharts chart: points left each day plus a dashed ideal line, drawn below the columns. Nothing is stored or published, and no route was added.
- Verification: npm run build ok; e2e/sprint-burndown.spec.ts 21 passed, 0 failed.
- Feature review: PASS, no blocking findings.
- Deviations: E2E-21 asserts `/burndown/` instead of `burndown/` (implementation-order row 74 names the story path). Automatic revision 1 (v0.3.0, D-21) records ACC-22 rather than gating it.
- Open: OQ-1, E2E-ACC-35 cannot run here. OQ-2, a finger tap on the chart is not driven. ACC-22 fails at baseline (pre-existing).
- Manual checks pending: none.
