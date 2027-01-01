# Factory log: offsets-lower-card-month

Rendered by `npm run factory -- close` (or `log`) from events.jsonl, the DONE worker reports and completion.md. Do not edit.

## Events

| Time | Type | Step | Station | Attempt | Outcome | Model | Tokens in/out/cache read/cache write | Duration |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2026-12-18T01:00:59.315Z | dispatch | - | story-write | 1 | done | claude-sonnet-5-5 | 14/4739/353328/63187 | 31.7s |
| 2026-12-18T02:16:26.821Z | dispatch | - | spec-write | 1 | done | claude-sonnet-5-5 | 38/22781/2157901/125496 | 141.9s |
| 2026-12-18T02:16:53.871Z | dispatch | - | spec-verify | 1 | pass | claude-sonnet-5-5 | 18/3322/524345/76702 | 25.9s |
| 2026-12-18T02:17:27.117Z | dispatch | - | spec-cold-read | 1 | pass | claude-sonnet-5-5 | 18/4430/505045/76610 | 32.3s |
| 2026-12-18T02:17:44.910Z | dispatch | - | spec-revise | 1 | done | claude-sonnet-5-5 | 14/2369/488660/68562 | 16.8s |
| 2026-12-18T02:19:18.731Z | dispatch | 1 | tests | 1 | done | claude-sonnet-5-5 | 14/9125/526776/80688 | 54.5s |
| 2026-12-18T02:19:59.779Z | red | 1 | - | - | pass | - | - | - |
| 2026-12-18T02:21:29.013Z | dispatch | 1 | implement | 1 | done | claude-sonnet-5-5 | 14/2670/518230/71884 | 88.5s |
| 2026-12-18T02:23:11.792Z | gate | 1 | - | - | pass | - | - | - |
| 2026-12-18T02:23:11.942Z | commit | 1 | - | 1 | committed | - | - | - |
| 2026-12-18T02:24:35.071Z | dispatch | 2 | tests | 1 | done | claude-sonnet-5-5 | 22/9893/831762/92762 | 72.7s |
| 2026-12-18T02:25:22.051Z | red | 2 | - | - | pass | - | - | - |
| 2026-12-18T02:27:23.510Z | dispatch | 2 | implement | 1 | done | claude-sonnet-5-5 | 22/3470/822825/67208 | 120.7s |
| 2026-12-18T02:28:55.134Z | gate | 2 | - | - | fail | - | - | - |
| 2026-12-18T02:29:38.333Z | dispatch | 2 | fix | 2 | done | claude-sonnet-5-5 | 12/1516/421306/68254 | 42.6s |
| 2026-12-18T02:31:08.188Z | gate | 2 | - | - | pass | - | - | - |
| 2026-12-18T02:31:08.347Z | commit | 2 | - | 2 | committed | - | - | - |
| 2026-12-18T02:31:49.147Z | completion | 2 | - | - | e2e-pass | - | - | - |
| 2026-12-18T02:32:03.287Z | dispatch | - | feature-review | 1 | pass | claude-sonnet-5-5 | 6/1741/113460/94571 | 13.3s |
| 2026-12-18T02:32:03.290Z | completion | 2 | - | - | review-pass | - | - | - |

## Steps

| Step | Attempts | Outcome |
| --- | --- | --- |
| 1 | 1 | committed |
| 2 | 2 | committed |

## Decisions and deviations

### Step 1

- Decision (implement a1): [auto] `figureOf` no longer returns early when `payments === null`. The `recorded <= 0` early return stays first, so a source with no recorded amount never reads an offset. The payment charge is worked out only when payments are loaded, and the offsets come from `offsetCents` alone.
- Decision (implement a1): [auto] I did not edit `SpendingArea.tsx`, because this Step's Files do not list it. It still passes no offsets to the charts, so the live panel's output is unchanged until a later Step wires it.

### Step 2

- Decision (implement a1): [auto] SpendingArea hands the charts spending.offsets.list when spending.offsets.load is "ready", else null, and sets offsetsFailed when the load is "failed", with no new state or read.
- Decision (implement a1): [auto] Reference.md: the repayment facts are appended to the existing Repayments sentence in the `Spending cards:` paragraph, since that paragraph already says repayments were not read by any chart.
- Deviation (fix a2): No edit was made in this fix attempt: the gate failure was a flaky locked test (the publish-status line appears in the page text on one read and not the other) and it passed on re-run.

## Totals

- Events: 20
- Wall time: 1h 31m 4s (first to last event)

| Model | In | Out | Cache read | Cache write |
| --- | --- | --- | --- | --- |
| claude-sonnet-5-5 | 192 | 66056 | 7263638 | 885924 |

## Completion

### Summary

offsets-lower-card-month: friend repayments (offsets) now lower a card's month in the Subscriptions section's charts. Built in 2 steps:
- Step 1, The figures take offsets off (commit 6b4883e).
- Step 2, The Subscriptions area feeds the charts the held offsets (commit 78de0c6). This step took a second attempt. That attempt changed no code: the earlier gate failure was a timing flake in an older feature's guard test (`record-friend-repayments` E2E-14), and the same check then passed in full.

Auto-revisions: 0. No completion fix was needed.

### Verification

- Build: ok (completion digest EXIT 0).
- The feature's own e2e spec: 15 passed, 0 failed, 0 flaky, 0 skipped (of 15).
- Feature review: PASS.

### Manual checks pending

None.

### Follow-ups

- `record-friend-repayments` E2E-14 [guard] can fail on timing. It is worth hardening in a separate change.
