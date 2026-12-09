
## Task 1 — 10e144a
- Gate: MECH PASS, tier high (large-diff); risk review PASS. Note: orphan delete runs on every question (one statement, per spec).

## Task 2 — e87ccbc
- Gate: MECH PASS, tier high; risk review PASS. Note: with no course, an unsearchable task while the search service is down answers unavailable (same as posts, D-07).
- Transient until Task 3: the browser and saved chats refuse a task source.

## Task 3 — 3ce60e6
- First gate failed only on the baseline ask-chat E2E-ACC-22 run by a whole-file Verify line; spec revised to 0.3.0 (automatic revision 1 of 2, also excluding knowledge-base E2E-ACC-27 in Step 4). Re-run gate: MECH PASS, tier low.

## Task 4 — 0826bc2
- Implementer blocked: E2E-23 (live-region count) and E2E-27 (first done-column write) could not pass against untouched code; spec revised to 0.4.0 (automatic revision 2 of 2, D-19 drops the unreachable unsaved-note guard clause; knowledge-base ACC-26/28 added to the baseline). Rows rewritten by the test author; gate MECH PASS, tier low.
