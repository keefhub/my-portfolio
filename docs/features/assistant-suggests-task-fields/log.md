# Factory log: assistant-suggests-task-fields

Rendered by `npm run factory -- close` (or `log`) from events.jsonl, the DONE worker reports and completion.md. Do not edit.

## Events

| Time | Type | Step | Station | Attempt | Outcome | Model | Tokens in/out/cache read/cache write | Duration |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2026-12-14T10:13:29.933Z | dispatch | - | spec-write | 1 | done | claude-sonnet-5-5 | 84/86243/7468469/259724 | 610.5s |
| 2026-12-14T10:14:37.931Z | dispatch | - | spec-verify | 1 | fail | claude-sonnet-5-5 | 28/7377/1134189/111098 | 55.0s |
| 2026-12-14T10:15:15.640Z | dispatch | - | spec-cold-read | 1 | fail | claude-sonnet-5-5 | 16/5062/382820/71995 | 36.7s |
| 2026-12-14T10:16:13.428Z | dispatch | - | spec-revise | 1 | done | claude-sonnet-5-5 | 18/6556/738106/94293 | 49.7s |
| 2026-12-14T10:17:35.966Z | dispatch | 1 | implement | 1 | done | claude-sonnet-5-5 | 14/4712/506781/75733 | 70.5s |
| 2026-12-14T10:18:49.336Z | gate | 1 | - | - | pass | - | - | - |
| 2026-12-14T10:18:49.486Z | commit | 1 | - | 1 | committed | - | - | - |
| 2026-12-14T10:21:12.496Z | dispatch | 2 | tests | 1 | done | claude-sonnet-5-5 | 34/24281/1508006/104455 | 136.0s |
| 2026-12-14T10:23:01.111Z | red | 2 | - | - | fail | - | - | - |
| 2026-12-14T10:23:13.915Z | dispatch | 2 | tests | 2 | done | claude-sonnet-5-5 | 10/1469/321995/64050 | 11.8s |
| 2026-12-14T10:25:03.394Z | red | 2 | - | - | pass | - | - | - |
| 2026-12-14T10:36:39.835Z | dispatch | 2 | implement | 1 | blocked | claude-sonnet-5-5 | 68/17027/3601561/111636 | 695.4s |
| 2026-12-14T10:37:18.919Z | dispatch | - | spec-revise | 2 | done | claude-sonnet-5-5 | 18/4722/681830/81654 | 33.8s |
| 2026-12-14T10:40:03.004Z | dispatch | 2 | tests | 1 | done | claude-sonnet-5-5 | 32/21936/1494770/52323 | 122.4s |
| 2026-12-14T10:41:55.219Z | red | 2 | - | - | pass | - | - | - |
| 2026-12-14T10:50:44.485Z | dispatch | 2 | implement | 1 | done | claude-sonnet-5-5 | 58/11745/2921651/49249 | 528.2s |
| 2026-12-14T10:53:44.342Z | gate | 2 | - | - | pass | - | - | - |
| 2026-12-14T10:54:09.488Z | dispatch | 2 | risk-review | 1 | pass | claude-sonnet-5-5 | 8/3209/186931/81382 | 24.2s |
| 2026-12-14T10:54:09.643Z | commit | 2 | - | 1 | committed | - | - | - |
| 2026-12-14T10:55:49.348Z | dispatch | 3 | tests | 1 | done | claude-sonnet-5-5 | 22/11320/890845/85968 | 93.1s |
| 2026-12-14T10:56:39.830Z | red | 3 | - | - | pass | - | - | - |
| 2026-12-14T10:58:54.511Z | dispatch | 3 | implement | 1 | done | claude-sonnet-5-5 | 20/5043/755522/70908 | 133.9s |
| 2026-12-14T11:00:35.907Z | gate | 3 | - | - | pass | - | - | - |
| 2026-12-14T11:00:36.036Z | commit | 3 | - | 1 | committed | - | - | - |
| 2026-12-14T11:01:26.595Z | completion | 3 | - | - | e2e-pass | - | - | - |
| 2026-12-14T11:02:03.477Z | dispatch | - | feature-review | 1 | fail | claude-sonnet-5-5 | 16/4632/823263/173029 | 36.0s |
| 2026-12-14T11:02:03.478Z | completion | 3 | - | - | review-fix | - | - | - |
| 2026-12-14T11:02:16.563Z | dispatch | 3 | fix | 2 | done | claude-sonnet-5-5 | 8/883/239255/60975 | 12.0s |
| 2026-12-14T11:03:53.010Z | gate | 3 | - | - | fail | - | - | - |
| 2026-12-14T11:03:53.011Z | stop | - | - | - | completion-fix-failed | - | - | - |
| 2026-12-14T11:05:30.151Z | dispatch | - | spec-revise | 3 | done | claude-sonnet-5-5 | 18/8031/774309/99516 | 51.4s |
| 2026-12-14T11:07:09.788Z | dispatch | 4 | tests | 1 | done | claude-sonnet-5-5 | 26/3890/882626/68595 | 39.0s |
| 2026-12-14T11:07:23.791Z | red | 4 | - | - | pass | - | - | - |
| 2026-12-14T11:08:56.382Z | dispatch | 4 | implement | 1 | done | claude-sonnet-5-5 | 10/1469/305247/58420 | 91.6s |
| 2026-12-14T11:10:18.717Z | gate | 4 | - | - | pass | - | - | - |
| 2026-12-14T11:10:18.860Z | commit | 4 | - | 1 | committed | - | - | - |
| 2026-12-14T11:11:07.376Z | completion | 4 | - | - | e2e-pass | - | - | - |
| 2026-12-14T11:11:44.232Z | dispatch | - | feature-review | 2 | pass | claude-sonnet-5-5 | 14/4444/640983/168078 | 35.8s |
| 2026-12-14T11:11:44.237Z | completion | 4 | - | - | review-pass | - | - | - |

## Steps

| Step | Attempts | Outcome |
| --- | --- | --- |
| 1 | 1 | committed |
| 2 | 2 | committed |
| 3 | 2 | committed |
| 4 | 1 | committed |

Stops: completion-fix-failed

## Decisions and deviations

### Step 1

- Decision (implement a1): A string that is one token (letters, digits, `_` or `-`) counts as typed only when it stands as a whole word. Letters and digits on either side both rule it out, tested with Unicode-aware lookarounds (`\p{L}`, `\p{N}`) and the `iu` flags. The token is regex-escaped.
- Decision (implement a1): Any other string counts as typed when its `normalise` form is contained in the `normalise` form of the owner's words. A raw due `{date}` is matched as case-insensitive contained text. `{weekday}` and `{relative}` are matched as whole words.
- Decision (implement a1): `listRecent` returns an empty list for a limit below 1. This also covers NaN, because the check is `!(limit >= 1)`. The stand-in returns the stored list reversed, then cut to the limit.
- Decision (implement a1): A stored task title that was typed as a date object or object is not a case; `typed` treats any non-null object value as a raw due and returns false when it has no recognised string key.

### Step 2

- Decision (implement a1): `buildProposal` passes the model's raw due (the `Due` that `readDue` returned) to `suggestedKeys`, and the tag names it passes are the kept ones. A tag the form refuses still returns the rule message. A valid tag that is neither on the board nor typed is dropped without a message.
- Decision (implement a1): `suggested` is left off the proposal when the list is empty, so an unmarked proposal has exactly the old keys.
- Decision (implement a1): In `assistantStore.propose` the summary read sits in the same `Promise.all` as the tag and time reads. If any of the three rejects, the answer is `unavailable` and nothing is sent.
- Decision (implement a1): In `answer.ts` the Recent tasks lines are built inside `assistantFromInstruction` as `- title | priority | points-or-none | tags-or-none`, and `Recent tasks: none` is used when the list is empty.
- Deviation (implement a1): `taskProposal` is not `shape({..., suggested: optional(isSuggestedKeys)})` as the Step says. `shape` demands exactly its keys, so a proposal with no `suggested` key was rejected and every browser card showed 'unavailable'. It is now two `shape` guards, one without `suggested` and one with it, joined by `||`. It is still built with `shape`, and `assistantClient.ts` is unchanged.
- Deviation (implement a1): I temporarily stashed and restored the working tree mid-run while checking whether failures predated my edits. Nothing was lost. I also created `e2e/zz-debug.spec.ts` for debugging and deleted it, so it is not in the tree.

### Step 3

- Decision (implement a1): `AssistantCardParts.tsx` has one private `SuggestedMark` component that writes the word "Suggested" and is used by `Rows`, `Line` and `Changed`, so the word appears in one place.
- Decision (implement a1): The mark's CSS class is `assistantSuggested`, in `panel.module.css`. It uses the muted `--foreground-soft` token, a left margin and `white-space: nowrap`.
- Decision (implement a1): `proposalSpec` reads `suggested` through a small local helper, `marked(key)`, and only for the six rows (due date, priority, points, tags, description, checklist).
- Decision (implement a1): The e2e spec file already held the Section 4 tests from the test author, so I did not edit it.
- Deviation (implement a1): `npm run build` failed in this sandbox because `NODE_OPTIONS` contains `--use-openssl-ca`, which the build worker rejects. I ran the build and both Playwright specs with `env -u NODE_OPTIONS`; no repo file was changed for this.
- Deviation (implement a1): The Verify list does not name the build, but Playwright needs a fresh `.next`, so I ran `npm run build` once; it succeeded.
- Decision (fix a2): Used `task.title.replace(/\s+/g, " ").trim()` in `summaryLine`, as the review suggested.
- Deviation (fix a2): The review also asked for a spec row with a multi-line title. I did not add one, because the e2e spec is locked.

### Step 4

- Decision (implement a1): Added a small local `oneLine` helper next to `summaryLine` (`replace(/\s+/g, " ").trim()`), used for the title and each tag name.
- Deviation (implement a1): `e2e/assistant-suggests-task-fields.spec.ts` was not edited: the E2E-21 test was already in it, so I changed only `answer.ts`.

## Totals

- Events: 39
- Wall time: 58m 14s (first to last event)

| Model | In | Out | Cache read | Cache write |
| --- | --- | --- | --- | --- |
| claude-sonnet-5-5 | 522 | 234051 | 26259159 | 1943081 |

## Completion

### Summary

The Overview assistant now suggests the task fields the owner did not type and marks them. The server's task reader marks each value the owner's words did not supply as suggested, and the proposal card shows a "Suggested" mark after it. Each request to the answer service also carries a short summary of recent tasks: title, priority, points and tag names, plus the column and sprint names. A model-named tag that the board lacks and the owner did not type is dropped, so Approve cannot create it.

Built in 4 steps, one commit each:
- Step 1 (9abcb7c): the mark rule and the recent-task read.
- Step 2 (2098435): the task reader suggests, the store sends the summary, and the request asks for suggestions.
- Step 3 (5ce39f7): the card shows the mark, and the standing documents.
- Step 4 (8cf0ad0): a task title cannot add a line to the summary.

Auto-revisions: 0. There was one plan correction after a blocked task (101614e). The spec was revised to v0.1.3 (19cc8f2) after the first completion stopped with completion-fix-failed. That revision added Step 4, which collapses the white space in task titles and tag names in the Recent tasks summary, the fix the feature review had asked for.

### Verification

- Build: ok.
- Feature e2e spec: 21 passed, 0 failed, 0 flaky, 0 skipped (of 21).
- Feature review: PASS, no blocking findings.

### Manual checks pending

None.

### Follow-ups

- The one-word typed check (priority, a one-word description or tag) matches any whole-word occurrence in the owner's text. So "high" in "the high school" leaves a suggested priority unmarked. Low risk: it can only leave a suggestion unmarked, never mark a typed value.
- The summary read runs before the pick step. A failed task, column or sprint read therefore answers unavailable even for a pick reply that sends nothing to the answer service. The read could move after the pick step.
- In CLAUDE.md, the Content storage paragraph still says task data is not sent to any outside service except for Ask. The assistant paragraph now says that task titles, priorities, points and tag names go to the answer service. The two should be reconciled.
