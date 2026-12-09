### Task 1 — 92852f9
- Gate: MECH PASS, tier high (large diff); DOC-CLAUDE warning answered: Step 3 adds the Routes row.
- Risk review: PASS. Note: the 409 not-configured route branch is never run by a test (key always set in the run); covered by the source-order pin and manual E2E-25.
- Verify: build ok; E2E-01..04 4 passed; ACC-18 passed; 4 task specs 78 passed; lint:new ok.
