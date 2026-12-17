# Factory log: bottom-bar-falls-back-safely

Rendered by `npm run factory -- close` (or `log`) from events.jsonl, the DONE worker reports and completion.md. Do not edit.

## Events

| Time | Type | Step | Station | Attempt | Outcome | Model | Tokens in/out/cache read/cache write | Duration |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2026-12-16T15:28:29.064Z | dispatch | - | spec-write | 1 | done | claude-sonnet-5-5 | 34/26841/1789953/130964 | 184.5s |
| 2026-12-16T15:29:34.487Z | dispatch | - | spec-revise | 1 | done | claude-sonnet-5-5 | 24/3196/966082/77373 | 25.4s |
| 2026-12-16T15:30:16.230Z | dispatch | - | spec-verify | 1 | pass | claude-sonnet-5-5 | 12/3666/304183/74769 | 26.0s |
| 2026-12-16T15:30:47.260Z | dispatch | - | spec-cold-read | 1 | pass | claude-sonnet-5-5 | 12/3737/260402/66750 | 29.7s |
| 2026-12-16T15:31:20.688Z | dispatch | - | spec-revise | 2 | done | claude-sonnet-5-5 | 14/3256/527022/77234 | 21.5s |
| 2026-12-16T15:33:37.642Z | dispatch | 1 | tests | 1 | done | claude-sonnet-5-5 | 14/8219/548027/83123 | 119.7s |
| 2026-12-16T15:34:31.931Z | red | 1 | - | - | pass | - | - | - |
| 2026-12-16T15:36:23.049Z | dispatch | 1 | implement | 1 | done | claude-sonnet-5-5 | 10/1988/336689/69485 | 110.2s |
| 2026-12-16T15:37:51.293Z | gate | 1 | - | - | pass | - | - | - |
| 2026-12-16T15:38:03.970Z | dispatch | 1 | risk-review | 1 | pass | claude-sonnet-5-5 | 8/1541/171996/58227 | 11.5s |
| 2026-12-16T15:38:04.118Z | commit | 1 | - | 1 | committed | - | - | - |
| 2026-12-16T15:39:19.200Z | completion | 1 | - | - | e2e-pass | - | - | - |
| 2026-12-16T15:39:33.132Z | dispatch | - | feature-review | 1 | pass | claude-sonnet-5-5 | 8/1530/200500/78912 | 12.9s |
| 2026-12-16T15:39:33.136Z | completion | 1 | - | - | review-pass | - | - | - |
| 2026-12-16T15:45:54.703Z | dispatch | - | spec-revise | 3 | blocked | claude-sonnet-5-5 | 12/2290/431411/74604 | 17.7s |
| 2026-12-16T15:45:54.705Z | stop | - | - | - | thermos-fix-refused | - | - | - |
| 2026-12-16T15:46:46.843Z | dispatch | - | spec-revise | 4 | done | claude-sonnet-5-5 | 20/4957/796778/77179 | 33.8s |
| 2026-12-16T15:47:29.211Z | dispatch | 2 | tests | 1 | done | claude-sonnet-5-5 | 22/4342/821959/67837 | 38.8s |
| 2026-12-16T15:48:05.227Z | red | 2 | - | - | pass | - | - | - |
| 2026-12-16T15:50:01.535Z | dispatch | 2 | implement | 1 | done | claude-sonnet-5-5 | 10/3548/337767/70627 | 115.4s |
| 2026-12-16T15:51:42.199Z | gate | 2 | - | - | pass | - | - | - |
| 2026-12-16T15:51:52.417Z | dispatch | 2 | risk-review | 1 | pass | claude-sonnet-5-5 | 8/1162/164022/52143 | 9.1s |
| 2026-12-16T15:51:52.553Z | commit | 2 | - | 1 | committed | - | - | - |
| 2026-12-16T15:52:37.954Z | completion | 2 | - | - | e2e-pass | - | - | - |
| 2026-12-16T15:52:55.512Z | dispatch | - | feature-review | 2 | pass | claude-sonnet-5-5 | 8/2096/208762/86128 | 16.7s |
| 2026-12-16T15:52:55.518Z | completion | 2 | - | - | review-pass | - | - | - |
| 2026-12-16T15:53:50.070Z | dispatch | - | spec-revise | 5 | done | claude-sonnet-5-5 | 18/6964/736995/88652 | 43.3s |
| 2026-12-16T15:54:43.059Z | dispatch | 3 | tests | 1 | done | claude-sonnet-5-5 | 16/6809/576298/71620 | 49.7s |
| 2026-12-16T15:55:35.061Z | red | 3 | - | - | pass | - | - | - |
| 2026-12-16T15:57:33.359Z | dispatch | 3 | implement | 1 | done | claude-sonnet-5-5 | 10/1979/324928/63822 | 117.2s |
| 2026-12-16T15:59:22.002Z | gate | 3 | - | - | pass | - | - | - |
| 2026-12-16T15:59:37.630Z | dispatch | 3 | risk-review | 1 | pass | claude-sonnet-5-5 | 10/1721/226820/56277 | 14.6s |
| 2026-12-16T15:59:37.762Z | commit | 3 | - | 1 | committed | - | - | - |
| 2026-12-16T16:00:19.173Z | completion | 3 | - | - | e2e-pass | - | - | - |
| 2026-12-16T16:00:35.363Z | dispatch | - | feature-review | 3 | pass | claude-sonnet-5-5 | 8/1867/216044/90889 | 14.9s |
| 2026-12-16T16:00:35.368Z | completion | 3 | - | - | review-pass | - | - | - |
| 2026-12-16T16:01:24.015Z | dispatch | - | spec-revise | 6 | done | claude-sonnet-5-5 | 20/6012/804109/81470 | 39.8s |
| 2026-12-16T16:07:26.735Z | dispatch | 4 | implement | 1 | done | claude-sonnet-5-5 | 26/5712/1000802/71252 | 359.3s |
| 2026-12-16T16:09:29.022Z | gate | 4 | - | - | fail | - | - | - |
| 2026-12-16T16:13:19.535Z | dispatch | 4 | fix | 2 | blocked | claude-sonnet-5-5 | 16/2804/581056/68271 | 229.4s |
| 2026-12-16T16:13:19.564Z | stop | - | - | - | thermos-fix-refused | - | - | - |
| 2026-12-16T16:18:34.608Z | dispatch | 4 | implement | 1 | done | claude-sonnet-5-5 | 16/3848/630148/8091 | 156.5s |
| 2026-12-16T16:20:42.283Z | gate | 4 | - | - | pass | - | - | - |
| 2026-12-16T16:20:52.851Z | dispatch | 4 | risk-review | 1 | pass | claude-sonnet-5-5 | 6/1385/107520/52261 | 9.5s |
| 2026-12-16T16:20:52.985Z | commit | 4 | - | 1 | committed | - | - | - |
| 2026-12-16T16:21:37.012Z | completion | 4 | - | - | e2e-pass | - | - | - |
| 2026-12-16T16:21:57.875Z | dispatch | - | feature-review | 4 | pass | claude-sonnet-5-5 | 6/2108/121600/98036 | 19.9s |
| 2026-12-16T16:21:57.879Z | completion | 4 | - | - | review-pass | - | - | - |
| 2026-12-16T16:23:46.992Z | dispatch | - | spec-revise | 7 | blocked | claude-sonnet-5-5 | 10/2292/351962/82575 | 18.8s |
| 2026-12-16T16:23:46.993Z | stop | - | - | - | thermos-fix-refused | - | - | - |
| 2026-12-16T16:24:28.748Z | dispatch | - | spec-revise | 8 | done | claude-sonnet-5-5 | 22/5754/897041/79845 | 38.6s |
| 2026-12-16T16:25:41.689Z | dispatch | 5 | tests | 1 | done | claude-sonnet-5-5 | 42/6355/1582830/72372 | 69.9s |
| 2026-12-16T16:26:56.209Z | red | 5 | - | - | pass | - | - | - |
| 2026-12-16T16:29:22.117Z | dispatch | 5 | implement | 1 | done | claude-sonnet-5-5 | 12/1666/402288/64132 | 144.8s |
| 2026-12-16T16:31:39.870Z | gate | 5 | - | - | pass | - | - | - |
| 2026-12-16T16:31:51.985Z | dispatch | 5 | risk-review | 1 | pass | claude-sonnet-5-5 | 8/1254/162326/50386 | 11.0s |
| 2026-12-16T16:31:52.100Z | commit | 5 | - | 1 | committed | - | - | - |
| 2026-12-16T16:32:29.772Z | completion | 5 | - | - | e2e-pass | - | - | - |
| 2026-12-16T16:32:54.167Z | dispatch | - | feature-review | 5 | pass | claude-sonnet-5-5 | 6/2922/123107/103594 | 23.4s |
| 2026-12-16T16:32:54.170Z | completion | 5 | - | - | review-pass | - | - | - |
| 2026-12-17T01:03:05.029Z | dispatch | - | spec-revise | 9 | done | claude-sonnet-5-5 | 28/13774/1351165/118867 | 81.0s |
| 2026-12-17T01:04:09.816Z | dispatch | - | spec-revise | 10 | done | claude-sonnet-5-5 | 18/5310/712270/79615 | 30.7s |
| 2026-12-17T01:05:35.643Z | dispatch | 6 | tests | 1 | done | claude-sonnet-5-5 | 12/6942/412886/92092 | 66.3s |
| 2026-12-17T01:06:25.720Z | red | 6 | - | - | pass | - | - | - |
| 2026-12-17T01:08:25.567Z | dispatch | 6 | implement | 1 | done | claude-sonnet-5-5 | 10/1931/310539/81643 | 119.2s |
| 2026-12-17T01:10:08.131Z | gate | 6 | - | - | fail | - | - | - |
| 2026-12-17T01:10:26.211Z | dispatch | 6 | fix | 2 | blocked | claude-sonnet-5-5 | 10/2555/326871/63274 | 17.3s |
| 2026-12-17T01:10:58.862Z | dispatch | - | spec-revise | 11 | done | claude-sonnet-5-5 | 14/1923/512892/72428 | 15.0s |
| 2026-12-17T01:12:33.360Z | dispatch | 6 | tests | 1 | done | claude-sonnet-5-5 | 22/5297/842365/18952 | 51.0s |
| 2026-12-17T01:13:20.750Z | red | 6 | - | - | pass | - | - | - |
| 2026-12-17T01:15:18.408Z | dispatch | 6 | implement | 1 | done | claude-sonnet-5-5 | 12/1757/462016/8299 | 116.7s |
| 2026-12-17T01:17:02.320Z | gate | 6 | - | - | pass | - | - | - |
| 2026-12-17T01:17:15.605Z | dispatch | 6 | risk-review | 1 | pass | claude-sonnet-5-5 | 10/1714/222591/61791 | 12.4s |
| 2026-12-17T01:17:15.757Z | commit | 6 | - | 1 | committed | - | - | - |
| 2026-12-17T01:18:06.195Z | completion | 6 | - | - | e2e-pass | - | - | - |
| 2026-12-17T01:18:19.955Z | fault | - | feature-review | 6 | review-incomplete | claude-sonnet-5-5 | - | - |
| 2026-12-17T01:18:42.541Z | dispatch | - | feature-review | 6 | pass | claude-sonnet-5-5 | 8/3146/359251/1706 | 21.9s |
| 2026-12-17T01:18:42.547Z | completion | 6 | - | - | review-pass | - | - | - |

## Steps

| Step | Attempts | Outcome |
| --- | --- | --- |
| 1 | 1 | committed |
| 2 | 1 | committed |
| 3 | 1 | committed |
| 4 | 2 | committed |
| 5 | 1 | committed |
| 6 | 2 | committed |

Stops: thermos-fix-refused, thermos-fix-refused, thermos-fix-refused

## Decisions and deviations

### Step 1

- Decision (implement a1): The picker keeps a `touched` state that is null until the owner clicks Up, Down, Remove or Add. The picks are `touched ?? shown`, so there is no effect that sets state.
- Decision (implement a1): The not-saved message state is only set when a save fails and is no longer cleared on a change. It goes away when a save succeeds, because the panel then closes the picker, or when the picker unmounts.
- Decision (implement a1): The Step's Verify commands, typecheck and lint were run through `npm run -s verify`.
- Deviation (implement a1): `e2e/bottom-bar-falls-back-safely.spec.ts` was already in the working tree (written by the test author, locked), so I did not touch it.

### Step 2

- Decision (implement a1): The spec copies its stand-in helpers from bottom-bar-falls-back-safely.spec.ts rather than importing them, as the Step said.
- Decision (implement a1): The in-flight moment is made visible by holding the PUT to /api/admin/bottom-bar/ with a context route and releasing it afterwards.
- Decision (implement a1): The second test moves the Profile pick down after a failed save, with no picks changed beforehand.

### Step 3

- Decision (implement a1): The failed-read sentence is a role=status paragraph using the existing pickerNote style, and Retry is a button using the existing pickerButton style, so no CSS was added.
- Decision (implement a1): Save's disabled flag is now saving || load !== "ready", so it stays disabled while the read is loading or has failed.
- Deviation (implement a1): e2e/customizable-admin-navigation-thermos-q2.spec.ts already existed in the working tree as an untracked file. I did not create or edit it and ran it as found.

### Step 4

- Decision (implement a1): I ran prettier on BottomBarPicker.tsx after the wrap, so its diff shows the re-indented body as changed lines.

### Step 5

- Decision (implement a1): Added a pickerOpenRef ref, set true when Customize opens the picker and false in closePicker. onSave calls closePicker only while the ref is true.

### Step 6

- Decision (implement a1): The reset uses the render-time pattern: a `prevLoad` state is compared with `load` during render, so no effect sets state and the lint rule `set-state-in-effect` is not hit.
- Decision (implement a1): The `touched` state is removed; the picks start from `shown` and are held in a single `choice` state.
- Deviation (implement a1): None. The two e2e spec files (`e2e/bottom-bar-falls-back-safely.spec.ts` and `e2e/customizable-admin-navigation-thermos-b1.spec.ts`) were already in the working tree, so I did not touch them. Verify results: typecheck ok; `lint:new` 0 errors with 1 known baseline error ignored; `bottom-bar-falls-back-safely` 7/7; `thermos-b1` 1/1; the five existing specs 31/31. Manual checks pending: none.

## Totals

- Events: 78
- Wall time: 9h 50m 13s (first to last event)

| Model | In | Out | Cache read | Cache write |
| --- | --- | --- | --- | --- |
| claude-sonnet-5-5 | 612 | 178170 | 22224273 | 2947567 |

## Completion

### Summary

The phone bottom bar picker now survives a late or failed read of the stored choice and a failed save. While the stored choice is still loading, Save is disabled (Add, Move and Remove stay usable) and the picks follow the shown bar until the owner first changes them, so a picker opened during loading no longer starts from the default and overwrites the stored choice on save (the edge case raised by the previous slice's feature review). The not-saved message stays until a Save succeeds or the picker is closed. A failed read is silent and the picker falls back to the default bar; opening the picker retries the read. `AdminPanel` passes the load state to the picker.

- Steps: 1 of 1, committed as 36fb38b (risk review passed on the first attempt).
- Spec: committed as 2ba68eb after one lint-clearing revision and one review round (codebase verifier and cold reader both passed; the cold reader's three notes were applied by the writer).
- Auto-revisions during the build: 0.
- Decisions recorded as `[auto]` in the spec: Save disabled while loading; picks follow the shown bar until first changed; not-saved message cleared only by a successful Save or by closing; a read that never answers keeps Save disabled with no timeout; a failed read shows no banner and opening the picker retries; AdminPanel.tsx changed as a fourth file beyond the design's three; already-true rows titled `[guard]`; failures produced with the stand-in's unreachable marker and a held GET route.

### Verification

- Feature e2e spec: 7 passed, 0 failed, 0 flaky, 0 skipped (of 7).
- Production build: ok.
- Feature review: PASS with no findings. No completion fix was needed.

### Manual checks pending

None.

### Follow-ups

None.
