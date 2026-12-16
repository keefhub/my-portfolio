# Factory log: no-double-count-paid-subscriptions

Rendered by `npm run factory -- close` (or `log`) from events.jsonl, the DONE worker reports and completion.md. Do not edit.

## Events

| Time | Type | Step | Station | Attempt | Outcome | Model | Tokens in/out/cache read/cache write | Duration |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2026-12-15T16:47:18.801Z | dispatch | - | spec-write | 1 | done | claude-sonnet-5-5 | 40/35619/2615842/163813 | 234.7s |
| 2026-12-15T16:48:08.817Z | dispatch | - | spec-verify | 1 | pass | claude-sonnet-5-5 | 12/5788/328190/80915 | 39.8s |
| 2026-12-15T16:48:55.293Z | dispatch | - | spec-cold-read | 1 | pass | claude-sonnet-5-5 | 16/6193/419676/76934 | 45.3s |
| 2026-12-15T16:49:27.028Z | dispatch | - | spec-revise | 1 | done | claude-sonnet-5-5 | 14/3641/531336/80400 | 24.3s |
| 2026-12-15T16:50:33.818Z | dispatch | 1 | tests | 1 | done | claude-sonnet-5-5 | 18/9807/698039/78145 | 58.0s |
| 2026-12-15T16:51:10.283Z | red | 1 | - | - | pass | - | - | - |
| 2026-12-15T16:53:08.078Z | dispatch | 1 | implement | 1 | done | claude-sonnet-5-5 | 14/9318/527626/81486 | 116.8s |
| 2026-12-15T16:54:42.383Z | gate | 1 | - | - | pass | - | - | - |
| 2026-12-15T16:54:57.007Z | dispatch | 1 | risk-review | 1 | pass | claude-sonnet-5-5 | 8/1916/172727/59879 | 13.5s |
| 2026-12-15T16:54:57.134Z | commit | 1 | - | 1 | committed | - | - | - |
| 2026-12-15T16:56:37.213Z | dispatch | 2 | tests | 1 | done | claude-sonnet-5-5 | 28/13040/1260888/98043 | 93.2s |
| 2026-12-15T16:57:08.446Z | red | 2 | - | - | pass | - | - | - |
| 2026-12-15T16:58:29.116Z | dispatch | 2 | implement | 1 | done | claude-sonnet-5-5 | 12/2273/407102/65134 | 79.5s |
| 2026-12-15T16:59:37.308Z | gate | 2 | - | - | pass | - | - | - |
| 2026-12-15T16:59:37.490Z | commit | 2 | - | 1 | committed | - | - | - |
| 2026-12-15T17:00:20.666Z | completion | 2 | - | - | e2e-pass | - | - | - |
| 2026-12-15T17:00:41.738Z | dispatch | - | feature-review | 1 | pass | claude-sonnet-5-5 | 8/2486/248082/122976 | 20.1s |
| 2026-12-15T17:00:41.741Z | completion | 2 | - | - | review-pass | - | - | - |
| 2026-12-16T01:30:15.420Z | dispatch | - | spec-revise | 2 | done | claude-sonnet-5-5 | 22/5492/917402/82263 | 39.1s |
| 2026-12-16T01:32:10.658Z | dispatch | 3 | implement | 1 | done | claude-sonnet-5-5 | 12/2562/410155/66362 | 112.1s |
| 2026-12-16T01:33:42.327Z | gate | 3 | - | - | fail | - | - | - |
| 2026-12-16T01:33:53.234Z | dispatch | 3 | fix | 2 | done | claude-sonnet-5-5 | 8/1187/242985/60759 | 9.8s |
| 2026-12-16T01:35:24.149Z | gate | 3 | - | - | fail | - | - | - |
| 2026-12-16T01:35:24.150Z | stop | - | - | - | task-failed-twice | - | - | - |
| 2026-12-16T01:37:20.023Z | gate | 3 | - | - | pass | - | - | - |
| 2026-12-16T01:37:31.588Z | dispatch | 3 | risk-review | 2 | pass | claude-sonnet-5-5 | 10/1559/217518/50886 | 10.6s |
| 2026-12-16T01:37:31.700Z | commit | 3 | - | 2 | committed | - | - | - |
| 2026-12-16T01:38:07.947Z | completion | 3 | - | - | e2e-pass | - | - | - |
| 2026-12-16T01:38:28.615Z | dispatch | - | feature-review | 2 | pass | claude-sonnet-5-5 | 6/2745/123253/130517 | 19.9s |
| 2026-12-16T01:38:28.619Z | completion | 3 | - | - | review-pass | - | - | - |

## Steps

| Step | Attempts | Outcome |
| --- | --- | --- |
| 1 | 1 | committed |
| 2 | 1 | committed |
| 3 | 2 | committed |

Stops: task-failed-twice

## Decisions and deviations

### Step 1

- Decision (implement a1): `spendSources` returns a `reducedToZero(source, month)` predicate next to `centsOf`, so the internal flag never reaches `SpendSource` or `YearSource`.
- Decision (implement a1): `buildMonthPie` finds a reduced-to-zero payer by matching its position in `sources`, which lines up with `drafts`, and gives its row cents 0 and share 0. This relies on the Left over draft being appended after all sources.
- Decision (implement a1): A year source's `yearCents` is null only when it has no segment in any month, so a zero segment makes it 0.
- Decision (implement a1): `chargeCents` returns 0 for any month text that is not `YYYY-01` to `YYYY-12`, using a regex check.

### Step 2

- Decision (implement a1): The e2e spec already contained E2E-12 to E2E-15 from the test author and is locked, so I left it unchanged.

### Step 3

- Decision (implement a1): `buildMonthPie` carries a `reduced` flag on each pie draft. The flag is destructured out of each item before it becomes a slice or row, so it never reaches the output. The Left over draft sets `reduced: false`. Marking by draft means nothing relies on position, so the `i < sources.length` check is gone.
- Decision (fix a2): I left the conveyor-written events.jsonl change alone, because reverting an orchestrator-owned log would corrupt its record.

## Totals

- Events: 30
- Wall time: 8h 51m 10s (first to last event)

| Model | In | Out | Cache read | Cache write |
| --- | --- | --- | --- | --- |
| claude-sonnet-5-5 | 228 | 103626 | 9120821 | 1298512 |

## Completion

### Summary

A subscription that is paid by a card or by Cash is now taken off that payer's recorded monthly amount in the Subscriptions section's monthly budget pie and yearly spending bars, so a card statement entered in full no longer counts the subscription twice. A new charge rule (`chargeCents`) gives what a subscription charges in a given month (a monthly price every month, a yearly price in full in its renewal month); the figures subtract it from the payer's recorded amount, never below zero. A payer brought down to zero shows as a 0 row and a 0 bar segment, not as a pie slice. A payer with no recorded amount, a subscription with no payment method set and a subscription in another currency take nothing off anything. When the payment methods cannot be read the charts draw as before and say so.

- Steps: 2 of 2, each committed on its first attempt (step 1: the charge rule and the figures; step 2: the screen passes the payments to the charts, and CLAUDE.md and Reference.md describe it).
- Commits: the spec commit and two step commits.
- Auto-revisions: 0. No completion fix was needed.

### Verification

- Build: build ok.
- E2E (`e2e/no-double-count-paid-subscriptions.spec.ts`): 15 passed, 0 failed, 0 flaky, 0 skipped (of 15).
- Feature review: PASS; step 1 also passed its risk review.

### Manual checks pending

None.

### Follow-ups

- The feature review noted (non-blocking) that the zero-payer row in the monthly pie is matched by position, which relies on the Left over slice staying last; it would break quietly if that ordering changed.
- The spec's [auto] decisions (for example that a recorded amount of 0 counts as not recorded, and that a shortfall is dropped, never carried) are in the spec's Decisions for the owner to audit.
