
## Task 1 — 10e144a
- Gate: MECH PASS, tier high (large-diff); risk review PASS. Note: orphan delete runs on every question (one statement, per spec).

## Task 2 — e87ccbc
- Gate: MECH PASS, tier high; risk review PASS. Note: with no course, an unsearchable task while the search service is down answers unavailable (same as posts, D-07).
- Transient until Task 3: the browser and saved chats refuse a task source.

## Task 3 — 3ce60e6
- First gate failed only on the baseline ask-chat E2E-ACC-22 run by a whole-file Verify line; spec revised to 0.3.0 (automatic revision 1 of 2, also excluding knowledge-base E2E-ACC-27 in Step 4). Re-run gate: MECH PASS, tier low.

## Task 4 — 0826bc2
- Implementer blocked: E2E-23 (live-region count) and E2E-27 (first done-column write) could not pass against untouched code; spec revised to 0.4.0 (automatic revision 2 of 2, D-19 drops the unreachable unsaved-note guard clause; knowledge-base ACC-26/28 added to the baseline). Rows rewritten by the test author; gate MECH PASS, tier low.

## Task 5 — e48809c
- Two gate failures (manual E2E-30 named in a test-file bullet; baseline retire-repo-content E2E-09 run by Verify) stopped the run. After the owner directed it to be finished, the spec was revised to 0.5.0 (owner-directed, not automatic). Gate: MECH PASS, tier low.
- Manual pending: E2E-30.

## Completion

- Summary: a question in Ask with no course picked also searches the owner's tasks (title, description, checklist items and notes, set up for searching at question time when changed) and lists a matching task as a "Task" source; pressing it opens the Tasks section with that task opened, through the leave guard. Course questions, quizzes and summaries never read tasks. Saved chats keep task sources and show "No longer available" for a deleted task.
- Verification: npm run build ok; e2e/ask-from-tasks.spec.ts 29 passed, 0 failed (--workers=1).
- Deviations: spec revised 0.3.0 and 0.4.0 (automatic: baseline failures excluded from Verify; E2E-23/27 reworded, D-19 drops an unreachable leave-guard clause) and 0.5.0 (owner-directed after the run stopped: Step 5 names no manual row; baseline retire-repo-content E2E-09 not run).
- Feature review: PASS, no blocking findings. Notes: the three-arm SQL has not run on real pgvector (manual E2E-30 on SIT before merge; if it failed, every no-course question would answer unavailable); a task over 32 pieces loses its tail; a first question after many changed tasks can answer unavailable until set-up finishes; a line starting "# " is read as a heading.
- Manual checks pending (never run): E2E-30.
