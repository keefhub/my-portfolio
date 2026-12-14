# Factory log: subscription-pie-left-over

Rendered by `npm run factory -- close` (or `log`) from events.jsonl, the DONE worker reports and completion.md. Do not edit.

## Events

| Time | Type | Step | Station | Attempt | Outcome | Model | Tokens in/out/cache read/cache write | Duration |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2026-12-13T16:18:26.048Z | dispatch | - | spec-write | 1 | done | claude-sonnet-5-5 | 26/52798/1490815/165787 | 304.7s |
| 2026-12-13T16:19:15.760Z | dispatch | - | spec-verify | 1 | pass | claude-sonnet-5-5 | 16/7358/467552/79763 | 47.2s |
| 2026-12-13T16:19:44.094Z | dispatch | - | spec-cold-read | 1 | pass | claude-sonnet-5-5 | 12/3565/285252/69220 | 27.2s |
| 2026-12-13T16:20:03.672Z | dispatch | - | spec-revise | 1 | done | claude-sonnet-5-5 | 14/2126/475138/66370 | 18.3s |
| 2026-12-13T16:22:49.697Z | dispatch | 1 | tests | 1 | done | claude-sonnet-5-5 | 32/20243/1406323/92820 | 154.6s |
| 2026-12-13T16:25:09.438Z | red | 1 | - | - | fail | - | - | - |
| 2026-12-13T16:26:56.864Z | dispatch | 1 | tests | 2 | done | claude-sonnet-5-5 | 8/767/228478/57269 | 6.6s |
| 2026-12-13T16:29:26.332Z | red | 1 | - | - | fail | - | - | - |
| 2026-12-13T16:33:31.620Z | dispatch | 1 | implement | 1 | done | claude-sonnet-5-5 | 14/3006/464374/61754 | 243.8s |
| 2026-12-13T16:37:14.684Z | gate | 1 | - | - | pass | - | - | - |
| 2026-12-13T16:37:15.193Z | commit | 1 | - | 1 | committed | - | - | - |
| 2026-12-13T16:37:49.599Z | dispatch | 2 | tests | 1 | done | claude-sonnet-5-5 | 20/2921/585535/58443 | 25.5s |
| 2026-12-13T16:38:49.405Z | red | 2 | - | - | pass | - | - | - |
| 2026-12-13T16:40:04.875Z | dispatch | 2 | implement | 1 | done | claude-sonnet-5-5 | 12/1807/366009/54960 | 68.7s |
| 2026-12-13T16:42:21.101Z | gate | 2 | - | - | pass | - | - | - |
| 2026-12-13T16:42:21.582Z | commit | 2 | - | 1 | committed | - | - | - |
| 2026-12-13T16:43:25.607Z | completion | 2 | - | - | e2e-pass | - | - | - |
| 2026-12-13T16:43:39.811Z | dispatch | - | feature-review | 1 | pass | claude-sonnet-5-5 | 8/1635/225135/110518 | 13.2s |
| 2026-12-13T16:43:39.818Z | completion | 2 | - | - | review-pass | - | - | - |

## Steps

| Step | Attempts | Outcome |
| --- | --- | --- |
| 1 | 2 | committed |
| 2 | 1 | committed |

## Decisions and deviations

### Step 1

- Decision (implement a1): The income is converted to cents with Math.round(amount * 100), because Income.amount is stored in major units.
- Decision (implement a1): The over-income note is added only when an income is set, the chart currency is known, and the spend is above the income. It reports spend minus income.
- Decision (implement a1): The Left over slice is added only when income minus spend is above zero, and the pie total is then the income. Otherwise the total stays the sum of the tag slices, so an income equal to the spend draws no Left over slice and no note.
- Decision (implement a1): The React key in both the panel and the pie is now slice.id ?? slice.kind.
- Deviation (implement a1): e2e/subscription-pie-left-over.spec.ts and e2e/subscription-spend-pie.spec.ts were already present and staged, so I did not edit them.

### Step 2

- Decision (implement a1): I appended the new prose to the end of the existing spend-pie paragraph in CLAUDE.md's Content storage and kept every earlier sentence.
- Decision (implement a1): I added the new `Subscription pie left over: ` line directly after the `Subscription spend pie:` line in Reference.md. It names `left-over`, `over-income`, `income-unreadable`, `SLICE_KINDS` and `BUDGET_NOTES`, and says nothing is fetched or stored.

## Totals

- Events: 19
- Wall time: 25m 14s (first to last event)

| Model | In | Out | Cache read | Cache write |
| --- | --- | --- | --- | --- |
| claude-sonnet-5-5 | 162 | 96226 | 5994611 | 816904 |

## Completion

### Completion: subscription-pie-left-over

- Steps: 2 of 2 committed (9330e0c, 94c96e9), through the conveyor's own commands with red judged by hand (the red misread of manage-subscription-tags E2E-05).
- E2E-02 (income equal to spend: no Left over slice) passed before the code because the earlier slice already shows it; it is titled `[guard]` and the feature review judged it `absence`.
- Build: ok. Feature e2e spec `e2e/subscription-pie-left-over.spec.ts`: 12 passed.
- Feature review: PASS, one note (a one-cent rounding difference between the over-income amount and the total line, accepted by D-04).
- Manual checks pending: none.
