# Factory log: admin-task-board-look

Rendered by `npm run factory -- close` (or `log`) from events.jsonl, the DONE worker reports and completion.md. Do not edit.

## Events

| Time | Type | Step | Station | Attempt | Outcome | Model | Tokens in/out/cache read/cache write | Duration |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2026-12-20T18:02:47.315Z | dispatch | - | story-write | 1 | done | claude-sonnet-5-5 | 18/4476/528794/69676 | 29.5s |
| 2026-12-20T18:05:31.365Z | dispatch | - | story-write | 2 | done | claude-sonnet-5-5 | 8/1504/170064/53708 | 10.5s |
| 2026-12-21T09:43:34.350Z | dispatch | - | spec-write | 1 | done | claude-sonnet-5-5 | 36/19799/1920683/146447 | 142.9s |
| 2026-12-21T09:44:08.695Z | dispatch | - | spec-verify | 1 | pass | claude-sonnet-5-5 | 14/3695/390619/77745 | 25.2s |
| 2026-12-21T09:44:55.968Z | dispatch | - | spec-cold-read | 1 | fail | claude-sonnet-5-5 | 10/6426/247314/85244 | 46.2s |
| 2026-12-21T09:45:29.787Z | dispatch | - | spec-revise | 1 | done | claude-sonnet-5-5 | 16/5619/639719/82822 | 33.0s |
| 2026-12-21T09:47:23.786Z | dispatch | 1 | tests | 1 | done | claude-sonnet-5-5 | 30/10476/1261210/88108 | 88.8s |
| 2026-12-21T09:49:32.119Z | red | 1 | - | - | pass | - | - | - |
| 2026-12-21T09:55:14.565Z | dispatch | 1 | implement | 1 | done | claude-sonnet-5-5 | 20/3735/797994/76171 | 341.4s |
| 2026-12-21T09:58:28.763Z | gate | 1 | - | - | fail | - | - | - |
| 2026-12-21T10:00:29.835Z | dispatch | 1 | fix | 2 | done | claude-sonnet-5-5 | 20/2887/812468/76121 | 120.1s |
| 2026-12-21T10:03:08.328Z | gate | 1 | - | - | pass | - | - | - |
| 2026-12-21T10:03:08.516Z | commit | 1 | - | 2 | committed | - | - | - |
| 2026-12-21T10:03:54.742Z | dispatch | 2 | tests | 1 | done | claude-sonnet-5-5 | 22/5367/821850/80338 | 36.9s |
| 2026-12-21T10:07:49.088Z | red | 2 | - | - | pass | - | - | - |
| 2026-12-21T10:09:16.263Z | dispatch | 2 | implement | 1 | blocked | claude-sonnet-5-5 | 24/6106/925257/81207 | 86.3s |
| 2026-12-21T10:09:51.186Z | dispatch | - | spec-revise | 2 | done | claude-sonnet-5-5 | 18/2241/685486/70443 | 18.4s |
| 2026-12-21T10:11:11.494Z | dispatch | 2 | tests | 1 | done | claude-sonnet-5-5 | 20/5566/790914/19954 | 37.9s |
| 2026-12-21T10:15:09.417Z | red | 2 | - | - | pass | - | - | - |
| 2026-12-21T10:21:31.769Z | dispatch | 2 | implement | 1 | done | claude-sonnet-5-5 | 30/5728/1362730/20317 | 381.7s |
| 2026-12-21T10:25:43.900Z | gate | 2 | - | - | pass | - | - | - |
| 2026-12-21T10:25:44.060Z | commit | 2 | - | 1 | committed | - | - | - |
| 2026-12-21T10:26:37.693Z | dispatch | 3 | tests | 1 | done | claude-sonnet-5-5 | 26/6077/1013196/80102 | 43.2s |
| 2026-12-21T10:27:33.567Z | red | 3 | - | - | fail | - | - | - |
| 2026-12-21T10:27:47.497Z | dispatch | 3 | tests | 2 | blocked | claude-sonnet-5-5 | 10/1566/347054/69406 | 12.9s |
| 2026-12-21T10:28:49.786Z | dispatch | - | spec-revise | 3 | done | claude-sonnet-5-5 | 34/7073/1464645/84470 | 51.4s |
| 2026-12-21T10:29:36.562Z | completion | 2 | - | - | e2e-pass | - | - | - |

## Steps

| Step | Attempts | Outcome |
| --- | --- | --- |
| 1 | 2 | committed |
| 2 | 1 | committed |
| 3 | 2 | dispatch blocked |

## Decisions and deviations

### Step 1

- Decision (implement a1): [auto] The priority and due-date chips are `span` elements in a `div` with class `metaRow`, styled by a new `metaChip` class (999px radius, `--border`, `--foreground-soft`).
- Decision (implement a1): [auto] `StatusLabel` is rendered with its default `p` tag as the first child of the card, with no inline colour.
- Deviation (implement a1): In e2e/show-overdue-tasks.spec.ts, E2E-09 asserted that `BoardDnd.tsx` contains the old inline `fontWeight: 700`. Decision D1 removes that inline style, so I changed the assertion to expect `StatusLabel` in `BoardDnd.tsx`. This is an assertion change, not a locator change, so the gate may flag it. I had no other way to make E2E-09 pass.
- Deviation (implement a1): e2e/admin-task-board-look.spec.ts already existed in the working tree, so I made no change to it.
- Deviation (implement a1): E2E-ACC-11 in e2e/task-board-acceptance.spec.ts times out at 30 seconds, on a task-link flow that never opens a card's due line. With my src changes stashed and rebuilt, it fails the same way, so it already failed before this step. I did not change it.
- Deviation (implement a1): e2e/filter-the-board.spec.ts, e2e/task-board-acceptance.spec.ts and e2e/admin-type-and-status-styles.spec.ts needed no locator changes; they passed unedited apart from E2E-ACC-11.
- Decision (fix a2): [auto] Closed the open post editor window with its Close button before clicking Tasks in E2E-ACC-11. No assertion was touched.
- Deviation (fix a2): Added one line to e2e/task-board-acceptance.spec.ts, which changes how E2E-ACC-11 runs, not what it checks. The test failed before this Step too, because the post editor is now a modal window (from the admin-form-window slice) that blocks the Tasks menu click.

### Step 2

- Decision (implement a1): [auto] The three quiet column actions sit in a new `laneActions` row and share the `laneAction` class on top of `buttonProps("quiet")`.
- Decision (implement a1): [auto] The `.cards` scroll limit (`max-height: 32rem`, `overflow-y: auto`) applies on every width, as D8 says.
- Decision (implement a1): [auto] The lane head wraps only when the name is too long, using `flex-wrap` with `justify-content: space-between`.
- Decision (implement a1): [auto] The "Add task" button is rendered after the cards and the empty note but before `TaskModal`, and keeps `focus.addTaskRef`.
- Deviation (implement a1): `e2e/mark-a-done-column.spec.ts` E2E-14 had a stale locator from the earlier form-window slice. It looked for the rename textbox and Save button inside the lane, but the rename window is a portalled dialog named "Rename column" with a "Save column" button. I changed only those locators; the assertions are unchanged.
- Deviation (implement a1): The other spec files the Step lists (`e2e/task-board-columns.spec.ts`, `add-tasks-to-board.spec.ts`, `delete-a-task.spec.ts` and the rest) needed no edits, because they already passed on the new layout.

## Totals

- Events: 27
- Wall time: 16h 26m 49s (first to last event)

| Model | In | Out | Cache read | Cache write |
| --- | --- | --- | --- | --- |
| claude-sonnet-5-5 | 356 | 98341 | 14179997 | 1262279 |
