# Factory log: change-and-delete-subscriptions

Rendered by `npm run factory -- close` (or `log`) from events.jsonl, the DONE worker reports and completion.md. Do not edit.

## Events

| Time | Type | Step | Station | Attempt | Outcome | Model | Tokens in/out/cache read/cache write | Duration |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2026-12-12T09:36:17.750Z | dispatch | - | spec-write | 1 | done | claude-sonnet-5-5 | 36/46625/2091791/112918 | 303.9s |
| 2026-12-12T09:37:58.165Z | dispatch | - | spec-verify | 1 | pass | claude-sonnet-5-5 | 18/11236/602497/104171 | 79.9s |
| 2026-12-12T09:38:46.187Z | dispatch | - | spec-cold-read | 1 | fail | claude-sonnet-5-5 | 18/6598/548923/87886 | 47.0s |
| 2026-12-12T09:39:43.017Z | dispatch | - | spec-revise | 1 | done | claude-sonnet-5-5 | 20/6702/762947/85082 | 39.9s |
| 2026-12-12T09:40:45.334Z | dispatch | 1 | tests | 1 | done | claude-sonnet-5-5 | 10/7135/309629/67683 | 46.6s |
| 2026-12-12T09:40:58.910Z | red | 1 | - | - | pass | - | - | - |
| 2026-12-12T09:42:48.190Z | dispatch | 1 | implement | 1 | done | claude-sonnet-5-5 | 16/4432/541020/63615 | 108.3s |
| 2026-12-12T09:44:04.632Z | gate | 1 | - | - | pass | - | - | - |
| 2026-12-12T09:44:16.654Z | dispatch | 1 | risk-review | 1 | pass | claude-sonnet-5-5 | 10/1423/213607/59484 | 10.5s |
| 2026-12-12T09:44:16.868Z | commit | 1 | - | 1 | committed | - | - | - |
| 2026-12-12T09:50:48.023Z | dispatch | 2 | tests | 1 | done | claude-sonnet-5-5 | 30/28029/1200703/92964 | 381.7s |
| 2026-12-12T09:55:07.651Z | red | 2 | - | - | pass | - | - | - |
| 2026-12-12T09:59:34.328Z | dispatch | 2 | implement | 1 | done | claude-sonnet-5-5 | 32/11136/1303134/78291 | 265.7s |
| 2026-12-12T10:01:02.597Z | gate | 2 | - | - | pass | - | - | - |
| 2026-12-12T10:01:21.649Z | dispatch | 2 | risk-review | 1 | pass | claude-sonnet-5-5 | 6/2128/93962/61732 | 18.2s |
| 2026-12-12T10:01:21.819Z | commit | 2 | - | 1 | committed | - | - | - |
| 2026-12-12T10:02:10.699Z | dispatch | 3 | tests | 1 | done | claude-sonnet-5-5 | 26/5171/889767/69023 | 40.8s |
| 2026-12-12T10:02:34.754Z | red | 3 | - | - | pass | - | - | - |
| 2026-12-12T10:03:07.004Z | dispatch | 3 | implement | 1 | done | claude-sonnet-5-5 | 10/1901/288210/56637 | 31.4s |
| 2026-12-12T10:04:30.629Z | gate | 3 | - | - | pass | - | - | - |
| 2026-12-12T10:04:30.766Z | commit | 3 | - | 1 | committed | - | - | - |
| 2026-12-12T10:05:21.648Z | completion | 3 | - | - | e2e-pass | - | - | - |
| 2026-12-12T10:05:44.093Z | dispatch | - | feature-review | 1 | pass | claude-sonnet-5-5 | 6/2766/110700/135284 | 21.6s |
| 2026-12-12T10:05:44.099Z | completion | 3 | - | - | review-pass | - | - | - |

## Steps

| Step | Attempts | Outcome |
| --- | --- | --- |
| 1 | 1 | committed |
| 2 | 1 | committed |
| 3 | 1 | committed |

## Decisions and deviations

### Step 1

- Decision (implement a1): The add body shape check and the checkSubscription rules now live in one private function, checkBody, which both add and change call, so the two cannot drift.
- Decision (implement a1): The stand-in change replaces the element at its original index with the same id, so the oldest-first tie-break holds. The stand-in remove filters the element out.
- Decision (implement a1): Both change and remove return a not-found result when the row is missing: the update or delete returns no row in SQL, or no element has that id in the stand-in.
- Decision (implement a1): The existing spec e2e/change-and-delete-subscriptions.spec.ts was already present and locked, so I did not touch it.
- Deviation (implement a1): To build and run Playwright I had to clear NODE_OPTIONS for my shell. The environment's `--use-openssl-ca` made `next build` fail with ERR_WORKER_INVALID_EXEC_ARGV. No repo file changed because of it.

### Step 2

- Decision (implement a1): `SubscriptionsSection` holds one `notice` state ({kind, text}) in place of the old `added` flag, so at most one notice shows. Opening a form or a confirmation clears it.
- Decision (implement a1): Add and edit share one form state. An `editing` ({id, name}) value switches Save to `store.change`, and the stored name from when Edit was opened is used in the "no longer exists" message.
- Decision (implement a1): `SubscriptionEntry` keeps the focus in an open confirmation: an effect that runs after every render moves the focus back to Cancel if it has left the group. The locked E2E-11 test needs this, because it expects Cancel to still be focused after the theme toggle is pressed.
- Decision (implement a1): Escape and the Cancel button both call `onCancelDelete` and then focus that entry's Delete button, through a ref. The Escape handler is a `keydown` listener on `document`, added while the confirmation is open and removed when it closes.
- Decision (implement a1): A ref guard in the section stops a second Confirm delete while one is running.
- Decision (implement a1): After a delete, or after a delete or save that finds the entry gone, focus goes to the section's `h2` (`tabIndex={-1}`).
- Decision (implement a1): A 404 counts as gone only when the body is exactly `{ error: "not-found" }`; any other 404 is a generic `requestFailure()`.
- Deviation (implement a1): `npm run build` fails in this environment with `--use-openssl-ca is not allowed in NODE_OPTIONS`, so I ran the build and Playwright with `env -u NODE_OPTIONS`. This is an environment issue, not a code change.
- Deviation (implement a1): I did not edit `e2e/change-and-delete-subscriptions.spec.ts`. The E2E-01 to E2E-11 rows were already in the locked file.

### Step 3

- Decision (implement a1): The Routes row now reads (GET, POST, PUT?id=, DELETE?id=). It also states the entry-id pattern, the add rules for a change, the confirmed permanent delete, the 404 for a missing entry, and that nothing is published and no saved version is kept.
- Decision (implement a1): I added the sentence 'A change or a delete of a subscription writes no saved version.' to the end of the subscriptions' Content storage paragraph.
- Decision (implement a1): In the Reference.md Subscriptions subsection I added a paragraph naming SubscriptionEntry, the store's change and remove (SubscriptionGone, SubscriptionRejected), the route's PUT and DELETE, and the service's change and remove, with the data flow.
- Deviation (implement a1): e2e/change-and-delete-subscriptions.spec.ts already held E2E-13, so I left it unchanged.

## Totals

- Events: 24
- Wall time: 29m 26s (first to last event)

| Model | In | Out | Cache read | Cache write |
| --- | --- | --- | --- | --- |
| claude-sonnet-5-5 | 238 | 135282 | 8956890 | 1074770 |

## Completion

### Summary

The owner can now change and delete a subscription in the admin panel. The subscriptions route has two new methods, `PUT ?id=` and `DELETE ?id=`. Each one refuses anyone who is not the owner before it reads the body or touches the database. Each entry has Edit and Delete buttons: Edit opens the add form already filled in, and Delete opens a confirmation inside the entry. That confirmation puts focus on Cancel and closes on Escape. If the entry was already deleted elsewhere, the panel removes it, reloads the list and says so. The schema is unchanged and there is no migration. The CLAUDE.md route row now lists the new methods.

- Steps: 3 of 3, each committed on its first attempt:
  - Step 1: the SQL, the service and the owner-only PUT and DELETE.
  - Step 2: the browser store, the Edit form and the Delete confirmation.
  - Step 3: the docs updated for change and delete, and a test of the route's shape.
- Commits: the spec commit, then one `feat(change-and-delete-subscriptions)` commit per step.
- Auto-revisions: 0.
- Completion fixes: none were needed.

### Verification

- Build: build ok.
- E2E: `e2e/change-and-delete-subscriptions.spec.ts` passed 14, failed 0, flaky 0, skipped 0 (of 14), exit 0.
- Feature review: PASS.

### Manual checks pending

None. All 14 E2E checks (E2E-01 to E2E-14) ran and passed.

### Follow-ups

- The update and delete SQL has not been run against a real PostgreSQL database (spec OQ-1). The test suite uses the stand-in database, so the first deploy to SIT should confirm that a change and a delete work there.
