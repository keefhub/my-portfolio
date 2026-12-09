### Task 1 — 92852f9
- Gate: MECH PASS, tier high (large diff); DOC-CLAUDE warning answered: Step 3 adds the Routes row.
- Risk review: PASS. Note: the 409 not-configured route branch is never run by a test (key always set in the run); covered by the source-order pin and manual E2E-25.
- Verify: build ok; E2E-01..04 4 passed; ACC-18 passed; 4 task specs 78 passed; lint:new ok.
### Task 2 — 9cf8845
- Gate: MECH PASS, tier high (large diff); DOC-DESIGN warning answered: Step 3 adds the Reference.md tree lines.
- Risk review: PASS. Notes left open: a rejected requestPermission is an unhandled rejection with no alert; a lost PUT reply leaves a stale server row until the next turn-on (D-10 accepts).
- Automatic revision 1 of 2 (v0.3.0): the toggle moved below the board (move-tasks E2E-02 broke with the row above it); stub getRegistration scoped to the reminder scope; stubNotSet typed.
- Verify: build ok; 19 reminder rows passed; 17 task specs 309 passed; cms-global-search E2E-16, cms-panel-shell 5, ACC-36/40 passed; typecheck, lint:new ok.
### Task 3 — 7af9030
- Gate: MECH PASS, tier high. First gate run failed only because the Step's test-file bullet named the manual rows E2E-24/25; automatic revision 2 of 2 (v0.4.0) reworded it.
- Risk review: PASS (two cosmetic notes).
- Verify: build ok; reminder spec 23 passed; docs pins of cms-publish-tracking, overview-my-tasks-card, filter-the-board passed; 4 task specs 78 passed; lint:new and typecheck ok.
## Completion
- Summary: the Tasks section gains a "Task reminders" toggle below the board that turns browser push on or off for this browser. The owner-only /api/admin/reminders/ route (GET settings with no database call, POST read-only check, PUT save, DELETE) stores one row per browser in push_subscriptions (migration 20261209010000). The worker public/reminder-worker.js (scope /bright-warm-greenhouse/) is registered only on the owner's click; nothing is sent in this slice. VAPID_PUBLIC_KEY is a named, optional setting read only in reminderStore.ts; the test run generates a per-run public key.
- Verification: build ok; e2e/turn-on-task-reminders.spec.ts 23 passed, 0 failed; 17 task specs 309 passed; cms-global-search E2E-16, cms-panel-shell, docs pins passed.
- Deviations: the toggle sits below the board, not at the top of the section as story assumption 1 said (v0.3.0, D-05): above the board it pushed cards out of the viewport and broke move-tasks E2E-02. Both automatic revisions used (v0.3.0 placement and stub; v0.4.0 gate wording of the manual rows).
- Feature review: PASS. Notes left open: a rejected requestPermission is an unhandled rejection with no alert; a PUT applied on the server but whose reply is lost leaves an orphaned row until the next turn-on (D-10); the 409 not-configured route branch is never run by a test (key always set in the run); the settings count stays "nine" until the next slice; hosting ACC-22 and the owner-manages-* env lists (both already baseline-failing) now also miss VAPID_PUBLIC_KEY.
- Manual checks pending: E2E-24 (real Chrome and Android on SIT with the key set), E2E-25 (SIT before the key is set).
