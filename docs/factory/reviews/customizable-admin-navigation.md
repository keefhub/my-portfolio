# After-action review: customizable-admin-navigation

Written by the conveyor's `review-run` stage after the run's pull request was opened, from the run's own records only. Suggestions are not made until the owner approves them, each in its own pull request.

The first slice, group-admin-menu-sections, went through in one attempt with no failed checks. The second slice, choose-phone-bottom-bar, stopped at Step 2 with task-failed-twice. The only failing check was MANIFEST, because the implementer edited src/lib/server/bottomBarStore.ts, which Step 2 does not list. The change that would help most is to let an implementer declare an edit to a file an earlier Step committed, or to let the Step's Files be corrected, before the gate rejects work that passed every other check.

## The run in numbers

| Slice | Steps committed | Dispatches | Failed red | Failed gates | Faults | Blocked | Revisions | Corrections | Stops | No trailer |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| group-admin-menu-sections | 1/1 | 7 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 1 |
| choose-phone-bottom-bar | 1/3 | 10 | 0 | 2 | 0 | 0 | 0 | 0 | 1 | 1 |
| bottom-bar-falls-back-safely | 0/- | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| **all** | | 17 | 0 | 2 | 0 | 0 | 0 | 0 | 1 | 2 |

## What went wrong

- **choose-phone-bottom-bar Step 2 failed the gate twice and the slice stopped with task-failed-twice. The slice's Steps 2-3 and the whole of bottom-bar-falls-back-safely were left unbuilt.** Cause: The implementer edited the Step 1 store src/lib/server/bottomBarStore.ts, which Step 2's Files do not list, so MANIFEST failed. Typecheck, lint, build, the 12 step e2e tests and the shell, group and design specs all passed. The records do not show why the edit was needed, or whether Step 2's Files list was wrong or the edit was avoidable. _Evidence: `.run-logs/choose-phone-bottom-bar/stop.md: FAIL MANIFEST changed outside the Step's Files: src/lib/server/bottomBarStore.ts`, `brief: choose-phone-bottom-bar Failed gates 2; Stops: task-failed-twice`, `docs/requirements/customizable-admin-navigation-events.jsonl and .run-logs/customizable-admin-navigation/stop.md: Step 2 work left uncommitted in the working tree`_
- **The second gate failure was larger than the first: the diff grew to 415 non-test lines and the outside-manifest edit was added to the escalation reasons, so the task went to high tier.** Cause: The records show only the escalation values, large-diff and outside-manifest. They do not show what the retry changed. _Evidence: `brief: step 2 tier=high escalate=large-diff(410 non-test lines)`, `brief: step 2 tier=high escalate=outside-manifest(1),large-diff(415 non-test lines)`_
- **A WARN was left open: the new component BottomBarPicker.tsx is not named in Reference.md. An uncleared warning makes the task high tier.** Cause: Step 2 did not include a Reference.md update for the new component. _Evidence: `.run-logs/choose-phone-bottom-bar/stop.md: WARN DOC-DESIGN ... BottomBarPicker.tsx: its name is not in Reference.md`_
- **In group-admin-menu-sections, the spec's cold read failed and E2E-05 asserted something that could never match. The implementer deviated from the spec row.** Cause: The spec row named section[aria-label="Subscriptions section"], but with the database broken the Subscriptions section renders its load-failed branch with no section landmark. The spec writer had not checked that branch. _Evidence: `docs/features/group-admin-menu-sections/log.md: spec-cold-read fail, then spec-revise`, `docs/features/group-admin-menu-sections/log.md: Deviation (implement a1) E2E-05`, `docs/features/group-admin-menu-sections/log.md: Deviation (implement a1) Reference.md gained a clause beyond the Step`_

## What went right

- group-admin-menu-sections ran cleanly: 1 Step, 1 attempt, red check pass, gate pass, no spec revisions. All 9 e2e tests, the build and the feature review passed, and no completion fix was needed. _Evidence: `docs/features/group-admin-menu-sections/log.md: events red pass, gate pass, commit committed, completion e2e-pass and review-pass`, `brief: group-admin-menu-sections stops none, failed gates none`_
- The spec cold read caught three blocking findings before any code was written, and the spec revision applied them. The feature reviewer then accepted the E2E-05 deviation. _Evidence: `docs/features/group-admin-menu-sections/log.md: spec-cold-read fail, spec-revise done`, `completion.md: the cold reader's three blocking findings were applied in spec 0.1.1; the feature reviewer accepted the E2E-05 change`_
- The MANIFEST check stopped an edit outside the Step's Files. It was the only failure, and the stop left the Step 2 work in the tree so a rerun resumes it. _Evidence: `.run-logs/customizable-admin-navigation/stop.md`, `stop.md: PASS LOCKED, DEPS, IMPORTS, STATIC all passed`_
- The design stage, its review and its design tests all passed on attempt 1. _Evidence: `docs/requirements/customizable-admin-navigation-events.jsonl: design done, design-review pass, design-tests done`_

## What could have been done better

- Step 2's Files list should have named src/lib/server/bottomBarStore.ts, or the spec should have said Step 1's store was final. The slice's Steps were planned before the browser store, hook and wiring showed the store needed a change. _Evidence: `.run-logs/choose-phone-bottom-bar/stop.md: MANIFEST failure`, `stop.md: TIER-REASONS note: diff touches src/lib/server/bottomBarStore.ts and src/lib/admin/bottomBarClient.ts`_
- Step 2 was too large: seven files in the manifest and 415 non-test lines, covering browser store, hook, bar, Menu sheet button, picker and wiring. It could have been split into smaller Steps. _Evidence: `.run-logs/customizable-admin-navigation/stop.md line 1`, `brief: large-diff(410) and large-diff(415)`_
- The spec should have named the Reference.md entry for the new BottomBarPicker component, so the DOC-DESIGN warning did not stay open. _Evidence: `.run-logs/choose-phone-bottom-bar/stop.md: WARN DOC-DESIGN`_
- The group-admin-menu-sections spec should have checked the load-failed branch of the Subscriptions section before naming a landmark locator. _Evidence: `docs/features/group-admin-menu-sections/log.md: Deviation (implement a1) E2E-05`_

## Suggested factory improvements

- **When the MANIFEST check is the only failing check, have the gate offer a bounded repair. The implementer would declare the extra file, and the step would be allowed to proceed if the extra file is one an earlier Step of the same slice committed. Otherwise the retry should be told to revert that file.** (in `scripts/factory/ (the check:task MANIFEST check and the retry prompt to the implementer)`). Answers: wentWrong item 1: the Step stopped on a single MANIFEST failure after every other check passed. _Evidence: `.run-logs/choose-phone-bottom-bar/stop.md: all checks PASS except MANIFEST`_
- **Make the retry prompt after a gate failure name the failing check and the offending file, and tell the implementer to restore it with git checkout or to ask for a spec revision. The records do not show whether the retry was told this.** (in `scripts/factory/ (implementer retry prompt)`). Answers: wentWrong items 1 and 2: the second attempt still ended outside the manifest and the diff grew. _Evidence: `brief: two gate failures for step 2 with outside-manifest in the second`_
- **Add a spec-time check that every file a Step's tests or wiring imports from an earlier Step is either in that Step's Files or marked read-only. Add a second check that a Step whose manifest exceeds a size threshold gets a split warning.** (in `scripts/check-spec (the spec check)`). Answers: doBetter items 1 and 2. _Evidence: `stop.md: manifest 7 file(s), 415 changed non-test lines`_
- **Make DOC-DESIGN a spec-time check, so a Step that adds a component also lists Reference.md in its Files.** (in `scripts/check-spec and the spec writer's instructions`). Answers: wentWrong item 3. _Evidence: `.run-logs/choose-phone-bottom-bar/stop.md: WARN DOC-DESIGN`_

