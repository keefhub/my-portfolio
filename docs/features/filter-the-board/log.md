- Step 1 committed (ee7fe78): rules, panel, board wiring. Gate MECH PASS, tier high (large diff of 264 lines). Risk review PASS, no findings. Gate warning DOC-DESIGN (TaskFilters not in Reference.md) is cleared by Step 2. Task family: 277 passed. Deviations, accepted by the reviewer:
  - Tag, Priority and Search use a sibling `<label htmlFor>`, so option text stays out of the accessible name.
  - Priority option values are the labels, mapped back to keys.
- Step 2 committed (1112800): the isolation proofs and the docs. Gate MECH PASS, tier low. ACC-36 passed. ACC-22 is recorded as a baseline failure (not gated) in record-acc22-step2.txt.
## Completion

- **Summary:** a collapsed Filters panel in the board toolbar filters by tag, priority, overdue and text, combined with AND. It has Clear filters and an "N of M tasks" count. A move under a filter keeps hidden tasks in place. Nothing is stored, requested or published. The overdue filter shares the card label's Singapore-day rule.
- **Verification:**
  - npm run build ok.
  - e2e/filter-the-board.spec.ts: 17 passed, 0 failed.
  - Task family: 277 passed.
  - ACC-36 passed.
- **Feature review:** PASS, no blocking findings. One note: Escape while a native select list is open also closes the panel.
- **Deviations:** Tag, Priority and Search use sibling labels; priority option values are the labels. No automatic revision was used.
- **Open:**
  - OQ-1: the panel overlays the board while open.
  - OQ-4: at 375 px the group wraps to its own row.
  - ACC-22 fails at baseline.
- **Manual checks pending:** none.
