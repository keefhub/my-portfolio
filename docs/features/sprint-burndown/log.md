### Task 1 — Add `recharts` and amend the five earlier dependency pins (89244f3)
- Gate: first run MECH FAIL only because Verify listed ask-chat-and-courses-acceptance ACC-22, which already failed before this slice (OQ-3); automatic revision 1 (spec v0.3.0, D-21) records it instead of gating it. Rerun: MECH PASS, tier low, no warnings; no risk review.
- Record: ACC-22 exit 1 before the install and after it, failing only at "new fetch calls only where the service calls live" (.run-logs/sprint-burndown/record-acc22-step1.txt); no dependency line fails.
- The five amended tests pass; cms-reorder-entries "public pages carry no drag code" passes; sprint-burndown E2E-01 passes.
### Task 2 — The pure rules of the burndown (fc00aa4)
- Gate: MECH PASS, tier low, no warnings; no risk review (Risk: low). No tests of its own: E2E-02 to E2E-14 in Task 3 prove the rules.
- Decisions: a start after the end gives days: []; dayLabel of an unparseable day is "".
