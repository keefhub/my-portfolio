# Factory retrospective: runs of 11–12 Dec 2026

Source: the 13 features that ran on the conveyor and left `events.jsonl` (the overview-assistant goal, slices 82–88, and the
subscriptions-tracker goal, slices 89–94), their rendered `log.md`, the `docs(<slug>): revise` / `correct the plan` commits
and `docs/requirements/subscriptions-tracker-thermos.md`. The run-log reports (`.run-logs/`) did not survive the containers,
which is itself finding 1.

## Numbers

| | |
| --- | --- |
| Features / steps | 13 / 38 |
| Stops written | 19 (in 8 of 13 features) |
| Red checks | 73 run, 21 failed |
| Gates | 57 run, 13 failed |
| Worker dispatches | 263; `tests` station alone 71 dispatches, 187 min, 990k output tokens (more than `implement`: 52, 160 min, 433k) |
| Spec revisions + plan corrections | ≥ 8 revisions, 6 plan corrections |
| Wall time | 16 min (clean, 2 steps) to 6 h 36 min (assistant-edits-profile) |

Clean runs (no stop): assistant-manages-certifications, assistant-writes-study-notes, change-and-delete-subscriptions,
subscription-renewal-reminders, roughly 30–60 min each. The stops below account for most of the rest.

## Findings, by cost

### 1. A stop cannot be diagnosed from the repository (observability)

`events.jsonl` keeps counts, not reasons: `red fail "not proven: 1"`, `dispatch blocked detail: null`,
`stop detail: "stop-detail-2.md"`. The reason text, the worker reports, the guard lists and the stop details live only in
`.run-logs/`, which is git-ignored and is lost when a cloud container is reclaimed. This review had to reconstruct root
causes from spec diffs.

*Fix:* write the first ~300 characters of the reason into `detail` for `red`, `gate`, a blocked `dispatch` and `stop`
(the worker's BLOCKED line, the NOT PROVEN line, the gate's first FAIL line). Keep the path too.

### 2. `NODE_OPTIONS=--use-openssl-ca` breaks `next build` in cloud sessions (every feature)

The cloud sandbox sets `NODE_OPTIONS="--use-openssl-ca …"`. Next's build workers reject it
(`ERR_WORKER_INVALID_EXEC_ARGV`, reproduced here). 26 lines in the worker reports of all 13 features record rediscovering
this and running with `NODE_OPTIONS=` cleared. Each implementer and fixer loses a failed build and a diagnosis to it.
The conveyor has no handling for it either (`scripts/factory/` never touches `NODE_OPTIONS`).

*Fix:* in `scripts/factory/cli.ts` (and `scripts/check-task.sh`, `scripts/verify/run.ts`), strip `--use-openssl-ca` from
`NODE_OPTIONS` before anything runs; spawned workers inherit the cleaned environment. Keep the CA by setting
`NODE_EXTRA_CA_CERTS` to the bundle when the flag was present.

### 3. A Verify command with `--reporter=…` makes red unprovable (add-subscriptions: ~55 min, 5 test-author attempts, 2 stops)

Step 2's Verify line ended in `--reporter=list`, which replaces the JSON reporter `playwright.config.ts` adds for
`VERIFY_PLAYWRIGHT_JSON`. Red found no report (`red-not-proven`) seven times. The test author cannot fix a spec, so
its retries could not help. A plan correction (690c972) removed the flag.

*Fix:* `check:spec` (and `step:packet`) refuse a Verify command with `--reporter`. As a fallback, red can say
"no test report: the command overrides the reporter" instead of the generic NOT PROVEN.

### 4. Tests pin text and lists that every later slice changes (most steps edit older specs)

Every assistant slice changed the "cannot do that yet" sentence, copied word for word into 8 or more older spec files.
Isolation tests pin exact importer lists (`expect(importers).toEqual([...])`), and menu tests pin the row count
(cms-panel-shell `10` → `11`). As a result:
- add-subscriptions spent a whole Step on "update the earlier specs for the eleventh menu row";
- the gate escalated `outside-manifest(1)` 5 times;
- assistant-edits-profile ended `revisions-exhausted`: Step 3's isolation test pinned a file the plan had not listed;
- the assistant-drafts-blog-posts completion fix tried to edit an older spec and was refused.

*Fix:* guidance for the spec writer and the test author:
- a test asserts what its own feature owns (`toContain` the new importer or phrase, not `toEqual` on the whole list);
- shared literals are imported from the source module, not copied;
- the spec writer greps `e2e/` for literals the change alters and lists those files in the Step.

### 5. A review retry repeats the same prompt and fails the same way (3 stops)

`review-incomplete` happened 7 times (missing the input brief or part files in `read`, or a guard with no verdict). The
second try in `dispatch.ts` sends the identical argv, so it failed again in assistant-adds-task and
assistant-edits-and-deletes-tasks. Both became `review-incomplete` stops.

*Fix:* the second try's prompt names what was missing ("your answer's `read` did not list X; read it and list it" /
"give a verdict for guard Y"). Or resume the first session with that message.

### 6. The guard list goes stale after a fix (assistant-manages-subscriptions: 2 failed feature reviews, owner intervention)

`guards-<N>.md` is written only by `red`. When a later fix retitled a `[guard]` test, the feature review was still asked
to judge the old title. It failed twice and needed the owner. `guards-<N>.md` is also lost with `.run-logs/` (finding 1),
so on a new container the feature review silently judges no guards from earlier steps.

*Fix:* derive the guard list when building the review input, from the `[guard]` titles in the slice's spec files
(present in the tree). Drop entries whose title no longer exists. Keep red's file only for `passedAtRed`.

### 7. A completion fix may touch only the last Step's files (3 `completion-fix-failed` stops)

Feature-review findings were in Step 1 or 2 files (edits-and-deletes: `answer.ts`, the step-2 card), or in an older spec.
The fix could not reach them, so the run stopped. The finding was then fixed by hand with `step <N> --fix`.

*Fix:* route each blocking finding to the Step that owns its file (the spec's Files lists say which). Run `step <owner> --fix`
for it. Keep "one completion fix" as the limit.

### 8. `git push` has no retry (1 `push-failed` stop)

There are five copies of `git(["push", "-u", "origin", "HEAD"])` (complete, gates ×2, revise, stop), with no retry. A
transient failure stopped subscription-renewals-coming-up after a good commit.

*Fix:* one `pushHead()` in `lib.ts`, with up to 4 retries and backoff on network errors. A real rejection still stops.

### 9. Maintainability problems surface only at the end, in thermos

The per-step risk review and the feature review check the change against the spec. Neither catches copy-paste across
slices. Thermos found two blocking duplications built up over five slices (a fourth copied reply reader in
`assistantClient.ts`, three copies of the row mapping in `subscriptionStore.ts`). Its refactor then introduced a new
blocking cast (R2-1), and the run ended `thermos-failed`.

*Fix:* the feature review also checks for duplication of code already in the repository (a short checklist item), so the
fifth copy is caught at its own slice. Or run the thermos quality reviewer per slice for slices with a `Risk: high` Step.

### 10. Tests that load source in plain Node force relative imports

assistant-drafts-blog-posts, assistant-edits-profile and assistant-writes-study-notes changed production imports from
`@/…` to relative paths, because the spec loads the module in plain Node, which does not resolve the alias. A later
import test then flagged the relative form. The result was deviations recorded against the spec's Decisions.

*Fix:* give the e2e helpers one loader that resolves `@/` (tsx with the tsconfig paths). The test author uses it, and
production code keeps the alias.

## Already fixed during these runs (no action)

- Absence checks that pass before the code: the `[guard]` marker (c839642).
- Type errors in tests found only at the gate: typecheck at red (97fc059).
- Plan corrections spending a rule revision (9bbae5e). A revise that kept a stale step packet (ec137c9, 41d48c4).

## Suggested order

1, 2, 3 and 8 are small, mechanical and remove most of the wasted time. 5 and 6 remove the review stops. 4 and 10 are
guidance changes for the spec writer and test author, plus one helper. 7 and 9 change the conveyor's completion stage
and are the largest.
