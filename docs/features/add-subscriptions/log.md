# Factory log: add-subscriptions

Rendered by `npm run factory -- close` (or `log`) from events.jsonl, the DONE worker reports and completion.md. Do not edit.

## Events

| Time | Type | Step | Station | Attempt | Outcome | Model | Tokens in/out/cache read/cache write | Duration |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2026-12-12T06:51:49.481Z | dispatch | - | spec-write | 1 | done | claude-sonnet-5-5 | 64/67151/4750674/149406 | 507.1s |
| 2026-12-12T06:54:36.406Z | dispatch | - | spec-verify | 1 | fail | claude-sonnet-5-5 | 22/6804/852456/35064 | 47.4s |
| 2026-12-12T06:55:02.665Z | dispatch | - | spec-cold-read | 1 | fail | claude-sonnet-5-5 | 12/3406/219789/55971 | 25.2s |
| 2026-12-12T06:57:40.857Z | dispatch | - | spec-revise | 1 | done | claude-sonnet-5-5 | 34/26310/1655234/123711 | 145.1s |
| 2026-12-12T07:06:48.466Z | dispatch | 1 | tests | 1 | done | claude-sonnet-5-5 | 24/7766/787526/85856 | 47.0s |
| 2026-12-12T07:07:08.330Z | red | 1 | - | - | pass | - | - | - |
| 2026-12-12T07:09:07.393Z | dispatch | 1 | implement | 1 | done | claude-sonnet-5-5 | 16/8211/581434/93215 | 118.1s |
| 2026-12-12T07:10:35.380Z | gate | 1 | - | - | pass | - | - | - |
| 2026-12-12T07:10:46.545Z | dispatch | 1 | risk-review | 1 | pass | claude-sonnet-5-5 | 6/1290/88894/63285 | 10.2s |
| 2026-12-12T07:10:46.746Z | commit | 1 | - | 1 | committed | - | - | - |
| 2026-12-12T07:16:32.314Z | dispatch | 2 | tests | 1 | done | claude-sonnet-5-5 | 26/20992/954402/89711 | 326.7s |
| 2026-12-12T07:20:18.285Z | red | 2 | - | - | fail | - | - | - |
| 2026-12-12T07:24:14.045Z | dispatch | 2 | tests | 2 | done | claude-sonnet-5-5 | 12/1659/391533/71923 | 234.7s |
| 2026-12-12T07:27:59.464Z | red | 2 | - | - | fail | - | - | - |
| 2026-12-12T07:27:59.465Z | stop | - | - | - | tests-not-red | - | - | - |
| 2026-12-12T07:34:05.163Z | red | 2 | - | - | fail | - | - | - |
| 2026-12-12T07:37:59.894Z | dispatch | 2 | tests | 3 | done | claude-sonnet-5-5 | 68/5440/2833988/76891 | 233.6s |
| 2026-12-12T07:40:19.696Z | red | 2 | - | - | fail | - | - | - |
| 2026-12-12T07:48:17.339Z | red | 2 | - | - | fail | - | - | - |
| 2026-12-12T07:52:14.648Z | dispatch | 2 | tests | 4 | done | claude-sonnet-5-5 | 8/685/178546/1953 | 4.2s |
| 2026-12-12T07:55:58.647Z | red | 2 | - | - | fail | - | - | - |
| 2026-12-12T07:59:53.313Z | dispatch | 2 | tests | 5 | done | claude-sonnet-5-5 | 20/1962/704738/68384 | 233.7s |
| 2026-12-12T08:03:37.705Z | red | 2 | - | - | fail | - | - | - |
| 2026-12-12T08:03:37.707Z | stop | - | - | - | tests-not-red | - | - | - |
| 2026-12-12T08:05:10.897Z | dispatch | - | spec-revise | 2 | done | claude-sonnet-5-5 | 14/1668/424235/75319 | 14.2s |
| 2026-12-12T08:10:30.616Z | dispatch | 2 | tests | 1 | done | claude-sonnet-5-5 | 24/14091/897706/37686 | 291.6s |
| 2026-12-12T08:14:15.500Z | red | 2 | - | - | pass | - | - | - |
| 2026-12-12T08:16:12.814Z | dispatch | 2 | implement | 1 | done | claude-sonnet-5-5 | 16/7867/559608/89831 | 116.3s |
| 2026-12-12T08:17:20.811Z | gate | 2 | - | - | pass | - | - | - |
| 2026-12-12T08:17:35.651Z | dispatch | 2 | risk-review | 1 | pass | claude-sonnet-5-5 | 8/1533/150260/63888 | 13.7s |
| 2026-12-12T08:17:35.786Z | commit | 2 | - | 1 | committed | - | - | - |
| 2026-12-12T08:23:01.984Z | dispatch | 3 | tests | 1 | blocked | claude-sonnet-5-5 | 48/11279/1778120/75329 | 317.6s |
| 2026-12-12T08:24:22.820Z | dispatch | - | spec-revise | 3 | done | claude-sonnet-5-5 | 32/10186/1251116/84012 | 66.3s |
| 2026-12-12T08:29:01.149Z | dispatch | 3 | tests | 1 | done | claude-sonnet-5-5 | 36/9749/1408252/28906 | 269.9s |
| 2026-12-12T08:32:40.851Z | red | 3 | - | - | fail | - | - | - |
| 2026-12-12T08:33:04.823Z | dispatch | 3 | tests | 2 | done | claude-sonnet-5-5 | 18/2904/556742/69727 | 23.2s |
| 2026-12-12T08:36:47.985Z | red | 3 | - | - | fail | - | - | - |
| 2026-12-12T08:36:47.987Z | stop | - | - | - | tests-not-red | - | - | - |
| 2026-12-12T08:39:24.173Z | dispatch | - | spec-revise | 4 | done | claude-sonnet-5-5 | 22/13352/872845/86946 | 75.6s |
| 2026-12-12T08:40:35.928Z | dispatch | - | spec-revise | 5 | done | claude-sonnet-5-5 | 20/3713/750610/77124 | 25.1s |
| 2026-12-12T08:42:57.281Z | dispatch | 3 | tests | 1 | done | claude-sonnet-5-5 | 48/16730/2094899/53092 | 102.1s |
| 2026-12-12T08:49:43.424Z | red | 3 | - | - | pass | - | - | - |
| 2026-12-12T08:57:37.504Z | dispatch | 3 | implement | 1 | done | claude-sonnet-5-5 | 20/4284/724685/70284 | 473.3s |
| 2026-12-12T09:05:05.065Z | gate | 3 | - | - | fail | - | - | - |
| 2026-12-12T09:05:27.594Z | dispatch | 3 | fix | 2 | blocked | claude-sonnet-5-5 | 14/2775/475629/66219 | 21.7s |
| 2026-12-12T09:06:04.168Z | dispatch | - | spec-revise | 6 | done | claude-sonnet-5-5 | 14/3978/462107/68093 | 26.3s |
| 2026-12-12T09:08:21.819Z | dispatch | 3 | tests | 1 | done | claude-sonnet-5-5 | 56/21605/2527517/55560 | 126.0s |
| 2026-12-12T09:14:28.309Z | red | 3 | - | - | pass | - | - | - |
| 2026-12-12T09:21:21.186Z | dispatch | 3 | implement | 1 | done | claude-sonnet-5-5 | 20/3866/792711/28979 | 412.0s |
| 2026-12-12T09:28:15.072Z | gate | 3 | - | - | pass | - | - | - |
| 2026-12-12T09:28:15.241Z | commit | 3 | - | 1 | committed | - | - | - |
| 2026-12-12T09:29:02.188Z | completion | 3 | - | - | e2e-pass | - | - | - |
| 2026-12-12T09:29:32.444Z | dispatch | - | feature-review | 1 | pass | claude-sonnet-5-5 | 16/3843/735803/170228 | 29.3s |
| 2026-12-12T09:29:32.450Z | completion | 3 | - | - | review-pass | - | - | - |

## Steps

| Step | Attempts | Outcome |
| --- | --- | --- |
| 1 | 1 | committed |
| 2 | 5 | committed |
| 3 | 2 | committed |

Stops: tests-not-red, tests-not-red, tests-not-red

## Decisions and deviations

### Step 1

- Decision (implement a1): `e2e/add-subscriptions.spec.ts` already existed (written by the test author), so I left it untouched and did not re-create it.
- Decision (implement a1): The stand-in list entry also stores a `key` (the trimmed lower-cased name), like the sprint store does; `list` ignores it and re-sorts with `sortSubscriptions`.
- Decision (implement a1): Over PostgreSQL, `add` returns the row the insert gives back, read through the same stored-shape check as a list row. It throws if the row is missing, which the route turns into 503.
- Decision (implement a1): Verify run: `npx playwright test e2e/add-subscriptions.spec.ts -g "E2E-04|E2E-07|E2E-10|E2E-12"` gave 4 passed. `npm run typecheck` passed. `npm run lint` failed only on the known `ThemeProvider.tsx:25` error.
- Deviation (implement a1): `npm run build` and the Playwright web server had to be run with `NODE_OPTIONS=` empty. The sandbox's `--use-openssl-ca` is rejected by Next's workers. I changed no code or config for this.

### Step 2

- Decision (implement a1): The store keeps a local list of the 13 server problem codes for 400 replies, because Step 1 exports only the type; the field a code belongs to is the part before the first hyphen.
- Decision (implement a1): The list `ul` named Subscriptions is always rendered, empty or not, because E2E-01 expects a list with 0 items next to the text 'No subscriptions yet'.
- Decision (implement a1): The 'Subscription added' status shows only while the form is closed and is cleared when the form is opened again.
- Decision (implement a1): The CSS list is one column by default and becomes an auto-fit grid from 900px, so it stays one column at 375px.
- Decision (implement a1): The build and Playwright runs failed to start until I unset NODE_OPTIONS in the shell, because its '--use-openssl-ca' flag is rejected by the Next build worker. The code is unaffected.

### Step 3

- Decision (implement a1): The Reference.md subsection sits at the end of the Backend / API section, just before the Blog Subsystem divider.
- Decision (implement a1): The CLAUDE.md route row sits after the tasks/time row and before the reminders rows.
- Deviation (implement a1): In e2e/cms-panel-shell.spec.ts, E2E-02 at lines 171-172 still expected 10 menu buttons (`after.length` and the loop bound). The Step's list does not name those lines. They failed on the eleventh menu row, so I changed both 10s to 11; this is the same menu-row change, not unrelated drift.

## Totals

- Events: 54
- Wall time: 2h 37m 43s (first to last event)

| Model | In | Out | Cache read | Cache write |
| --- | --- | --- | --- | --- |
| claude-sonnet-5-5 | 738 | 285099 | 30462059 | 2116593 |

## Completion

### Summary

The add-subscriptions feature was built in three steps on the conveyor:

- Step 1 (2dd4b2f): the rules, the table, the service and the owner-only route.
- Step 2 (2b54027): the section row, the browser store and the screen.
- Step 3 (880a220): the earlier specs updated, the public site proved clean of subscriptions, and the feature named in the docs.

Auto-revisions: 2 spec revisions (1d9bccf, which folded the old test-only Steps 3 and 4 into Step 3, and 5df44b5, after Step 3's fix worker reported blocked), plus 3 plan corrections (690c972, d9a7fab, 1edc7f6). No completion fix was needed.

### Verification

- Build: ok.
- Feature e2e spec (e2e/add-subscriptions.spec.ts): 14 passed, 0 failed, 0 flaky, 0 skipped (of 14).
- Feature review: PASS on the first attempt.

### Manual checks pending

None.

### Follow-ups

- During Step 3 the regression run warned about cms-panel-shell.spec.ts E2E-02 ("choosing a section moves the marker and leaves the menu still"). It is an existing test, not judged by the gate. Worth a look when the full suite is next run.
