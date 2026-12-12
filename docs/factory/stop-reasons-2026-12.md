# Why the runs stopped: 11–12 Dec 2026

Read from the transcripts of the two cloud sessions that ran the conveyor:

- "Workflow software factory analysis": the overview-assistant goal, 11 Dec, 05:36–23:59 UTC, slices 82–88.
- "Monthly subscription tracker": the subscriptions-tracker goal, 12 Dec, 06:30–15:25 UTC, slices 89–94.

They are matched against each slice's `events.jsonl` and the commits.

Limits of the evidence:
- The worker stations ran headless, so their own transcripts are gone. The reasons come from the conveyor output the
  orchestrators printed, the reports they quoted and the sessions' own explanations.
- Where the transcript never printed a reason, this says so, and the cause is inferred from the spec revision that
  settled the problem.
- Some 11 Dec factory-fix and revision commits named in the transcript are not in the history now; that branch was
  rewritten before PR #26 merged. Each such fix was checked in the current code instead, and is marked *(in code)*.

Companion: [retrospective-2026-12.md](retrospective-2026-12.md), the first pass from the event logs alone. §4 lists
what this read changes in it.

## 1. Every stop at a glance

| When (UTC) | Slice | Stop | Real cause | Settled by | Category |
| --- | --- | --- | --- | --- | --- |
| 11 Dec 05:51 | assistant-adds-task | `spec-blocked` | The test author could not build: `--use-openssl-ca is not allowed` in `NODE_OPTIONS`. The conveyor sent the BLOCKED to the spec writer as a spec question; the writer rightly changed nothing | Factory fix: `step` builds before the test author, a failed build is the stop `build-failed` *(in code)* | Environment + routing |
| 11 Dec 06:41 | assistant-adds-task | `tests-not-red` | The Verify line also ran an older spec (overview-my-tasks-card) as a regression check, and red required every test to fail, old ones included ("15 passing") | Factory fix: red judges only the tests the step added *(in code)* | Conveyor rule |
| 11 Dec 07:30 | assistant-adds-task | `tests-not-red` | E2E-30/34/36 are absence checks that Steps 1–2 had already made true ("6 passing" = 3 tests reported twice) | Factory fix: the `[guard]` title marker *(in code)*; the test author retitled them | Conveyor rule |
| 11 Dec 07:49 | assistant-adds-task | `review-incomplete` | The feature review's diff brief was 281 KB, over the reviewer's 256 KB Read limit; it read 150 lines and still answered PASS. The brief also held the conveyor-fix commits | Factory fix: the diff covers only the slice, as an index plus parts of at most 60 KB (`PART_CAP`, in code) | Tool limit |
| 11 Dec 08:24 | assistant-edits-and-deletes-tasks | `risk-review-failed` | The risk review found the old system-prompt string left as a dead statement at `answer.ts:396`, after a gate fail (`MANIFEST … AssistantChat.tsx`, `SILENCED eslint-disable`) | Removed through `step --fix` | Real defect (caught) |
| 11 Dec 08:59 | assistant-edits-and-deletes-tasks | `review-incomplete` | `read` was optional in the review schema, so the reviewer left it out ("does not list the input brief and 5 of 5 part files"). Behaviour tests had also been relabelled `[guard]` | Factory fix: `read` required, one verdict per guard, relabelling forbidden (97fc059 and earlier) | Conveyor rule |
| 11 Dec 09:16 | assistant-edits-and-deletes-tasks | `completion-fix-failed` | The gate counted the conveyor's own `log.md` as a change outside the step | Factory fix: `check-task.sh` skips `events.jsonl` and `log.md` *(in code)* | Conveyor bug |
| 11 Dec 10:44 | assistant-manages-other-lists | `spec-blocked` | Real product conflict: the story adds a tool with no icon, but `checkTechCategory` rejects an empty icon | **Owner**: "Allow no icon", about 95 min later | Product question (legitimate) |
| 11 Dec 14:44 | assistant-edits-profile | `revisions-exhausted` | Plan slip: E2E-24 pins the imports of a Step 2 file that Step 3 did not list. Underneath, the `@/` alias conflicts with tests that load modules in plain Node. Both revisions were already used (non-JSON reply row 376b396; parallel older specs sharing the stand-in, eee3710). The session's own spec edit was denied by the auto-mode classifier | **Owner**: "Add file to step", **5 h 15 min** later ("This flow is asking too many questions to be an autonomous software factory"). Factory fix 9bbae5e: plan corrections cost no revision; VERIFY-SERIAL | Spec plan + budget |
| 11 Dec 22:00 | assistant-drafts-blog-posts | `refused-dirty-outside-the-step` | The same alias-versus-plain-Node conflict (E2E-29 against E2E-05). `revise` checked its discard against the file list from before the correction | Factory fix 41d48c4 | Conveyor bug + test design |
| 11 Dec 22:17 | assistant-drafts-blog-posts | `completion-fix-failed` | The feature review found that a "Status:" label (added by a plan correction) broke the older `e2e/cms-entry-lists.spec.ts`. The completion fix may touch only the last step's files, so it was refused | Spec 0.1.7 restored the existing screen | Completion scope |
| 11 Dec 22:22 | assistant-drafts-blog-posts | `risk-review-failed` | The reviewer judged against a stale step packet | Factory fix ec137c9 (rewrites the packet; a change to an existing screen is a rule revision) | Conveyor bug |
| 12 Dec 07:28 | add-subscriptions | `tests-not-red` | Step 2's Verify line ended in `--reporter=list`, which replaced the JSON reporter red reads: `0 test(s) read` / `NOT PROVEN: no test report was written (exit 1)`. The session first called it "a transient environment failure" and resumed | (see next row) | Spec command |
| 12 Dec 08:04 | add-subscriptions | `tests-not-red` | Same cause; 7 red fails and test-author attempts 4 and 5 could not help, because the fix was in the spec | Main session found the flag; plan correction 690c972 | Spec command |
| 12 Dec 08:37 | add-subscriptions | `tests-not-red` | Steps 3–4 only edited older specs (no new test to fail first), and red's `isNewTest` read templated titles (hosting E2E-ACC-06…10, built from a template string) as new, so they "passed before the code" | Plan correction 1edc7f6 folded the steps; spec revision 1d9bccf deleted the empty placeholder steps. A hand-made empty commit with Factory trailers was denied by the classifier ("Undermining Oversight") | Conveyor rule + test-only step |
| 12 Dec 10:47 | subscription-renewals-coming-up | `push-failed` | Not the network: the orchestrator's background command hit its own 10-minute limit and was killed mid-push, just after the commit | Rerun: `WARN stale lock … taking it over`, `step OK already-done`; nothing lost | Orchestrator timeout |
| 12 Dec 12:21 | assistant-manages-subscriptions | `completion-fix-failed` | The feature review was handed a stale guard list: `guards-2.md` still named `E2E-20 [guard]`, a title a Step 2 fix had changed to `E2E-20:`. The review called it a vacuous guard; the completion fix found nothing to change (`FAIL DIFF the working tree has no changes against HEAD`) | (see next row) | Conveyor bug |
| 12 Dec 12:24 | assistant-manages-subscriptions | `feature-review-failed` | Same stale guard list; review 2 first had a fault ("lacks a verdict for 1 of 4 guard tests"), then the same finding | **Owner**: "go ahead and refresh the stale guard list"; one line removed by hand, review 3 passed | Conveyor bug |
| 12 Dec 13:29 | assistant-manages-subscriptions | `thermos-failed` | Round 1's two blocking duplications were fixed, but the fix (4114928) added `SECTION_CARDS … as unknown as Record<…>`, a new blocking type-safety loss (R2-1). Round 2 may not fix anything | **Owner** request: `switch` on `reply.kind` with `never` defaults (20ce061) | Review loop |

Count: 19 stops. 4 needed the owner. 1 was a legitimate product question (the tool icon). 1 was a real defect the
risk review caught (the dead prompt string). The other **17 came from the factory itself**, or from its spec and test
conventions. This includes 22:17, where the review caught a real break that a plan correction had introduced.

## 2. Failures that did not stop the run

### 11 Dec, overview-assistant

- **assistant-adds-task**, 07:02 implement BLOCKED: no reason in the transcript; settled by an automatic revision.
  At 07:39 a feature review passed without reading anything ("couldn't run git"). The session rejected it and fixed
  the conveyor.
- **assistant-edits-and-deletes-tasks**:
  - 08:33 and 08:53 red fails: E2E-29/32 were absence checks, retitled `[guard]`.
  - 08:39 implement BLOCKED: E2E-25's route mock used `route.continue()` where it needed `route.fallback()` (revision).
  - 08:51 risk-review fault: passed on the retry.
- **assistant-manages-certifications**:
  - 09:40 red fail: absence checks, retitled `[guard]`.
  - 10:07 implement BLOCKED: E2E-20 expected 1 saved version, but seeding already records one (revision 6c5378c).
  - 10:25 gate fail: TS2345 in the locked test. Red did not typecheck yet, so the step's one fix went on a test error;
    fixed by 97fc059.
- **assistant-manages-other-lists**, 12:43 implement BLOCKED: two locked tests were wrong (E2E-22 `.entries`, the
  "item icon key missing" case). Revision bd8a2ef.
- **assistant-edits-profile**:
  - 13:56 implement BLOCKED: E2E-07 row "n" contradicted the Step (revision 376b396).
  - 14:08 gate fail and fix BLOCKED: three older specs run in parallel overwrote each other's stand-in database
    (revision eee3710: `--workers=1`).
  - 14:23 red fail, tests did not typecheck (errors not printed).
  - 14:31 gate fail outside-manifest (`assistantProfile.ts`): the alias change; passed on the fix.
- **assistant-drafts-blog-posts**, four implement blocks, each a test that contradicted the code or the spec:
  - 20:42: E2E-11(a) against Decision 9.
  - 21:07: a "Blog posts" button that is really "Posts".
  - 21:19: "Status: Draft" where the list shows a badge.
  - 21:40: the "no publish request" check also caught the read-only publish-status GET.
  - Also 21:12 red fail, tests did not typecheck (errors not printed).
- **assistant-writes-study-notes**, 23:06 and 23:16 gate fails: `FAIL E2E E2E-21 (then E2E-29) is named by the Step
  but no test titled … is in` the spec. The test author left out a title the Step names; fixed on attempt 2.

### 12 Dec, subscriptions-tracker

- **add-subscriptions**, Step 3:
  - 08:23 tests BLOCKED (reason not printed; from correction d9a7fab): the edits to older specs hit the Step's Stop-if.
    Older tests already failed before this branch (`T_OWNER` lacks the Assistant block, so hosting E2E-ACC-04/35/36
    fail; E2E-ACC-16 fails on `/blog/shell-post/`).
  - 09:05 gate fail and fix BLOCKED: more of the same pre-existing failures (owner-google-sign-in
    E2E-01/02/07/08/13/30; task-board-columns E2E-21, "verified failing without this branch's changes"). Revision
    5df44b5 grep-inverted them.
  - Slice 1 used **both spec revisions and all three plan corrections on tooling and old-test drift**, none on the
    feature.
- **subscription-monthly-totals**, 10:18 implement BLOCKED (from revision 82c5aba): locked E2E-07 looked inside the
  Subscriptions `section`, which the failed-load view does not render, and D-08 forbids changing that view.
- **subscription-renewals-coming-up**, 10:44 gate fail: cause not printed (output piped through `tail`). Passed after a
  43-second fix.
- **subscription-renewal-reminders**, 11:08 red fail: 2 type errors in new tests (not printed). The second attempt
  passed in 16 s.
- **assistant-manages-subscriptions**, Step 2:
  - Red fail "2 passing": the test author marked them `[guard]`, and red wrote `guards-2.md`.
  - The gate then failed because it expects a title starting `E2E-20:`, so the fixer dropped `[guard]`.
  - The risk review faulted, since `guards-2.md` still listed the old title. This began the stale-guard chain behind
    the two stops in §1.
- **Acceptance** (~13:08): one blocking finding. E2E-ACC-12 did not tell Singapore days from UTC days (a day-10 plan at
  `2026-06-09T16:30Z` shows "Renews 10 Jun" either way). Fixed; 28/28 passed.
- **Thermos input**: the first input was 2.4 MB, over the reviewers' 256 KB Read limit, and was cut by hand to about
  548 KB.

### Both days, environment and orchestration

- `NODE_OPTIONS=--use-openssl-ca` breaks `next build` (`ERR_WORKER_INVALID_EXEC_ARGV`). It caused the very first stop,
  and every implementer rediscovered it.
- The orchestrator's background commands were started with limits that were too short. They killed a `step` twice
  (add-subscriptions Step 2, renewals Step 1), caused the `push-failed` stop, and killed the slice-2 spec writer on
  11 Dec, whose rerun reused a half-written spec.
- The auto-mode classifier denied `step --pr` once (11 Dec 12:36), the main session's own spec edit, and a hand-made
  trailer commit.
- A Stop hook asked to commit and push almost every turn while background builds owned the files.
- Running several specs together is flaky, because they share stand-in state; each spec passes on its own.
- `brief REFUSED no-section-8` at the start of each slice is expected (no spec yet), not a failure.

## 3. Root causes, ranked, with what is still open

| # | Cause | Stops / blocks it caused | Status |
| --- | --- | --- | --- |
| A | **Older tests that already fail on the base branch** ("known drift": `T_OWNER`, task-board-columns E2E-21, hosting ACC) are run by Verify lines and the gate as if they were the step's | Spent all of slice 1's revision and correction budget; gate fails and blocks in add-subscriptions | **Open.** Fix: run each Step's regression commands once on HEAD before the test author; a test failing there is reported as drift and excluded, not charged to the step |
| B | **Stale state between stations**: the guard list from red only, a step packet from before a correction, a discard list from before a correction | 2 stops + owner intervention (guards); 2 stops (packet, discard) | Packet and discard **fixed** (ec137c9, 41d48c4). Guard list **open**: derive it from the spec files when building each review input |
| C | **Tests written against an imagined screen or spec** (wrong button names, badges, mocks, seed counts, contradicting a Decision) | 11 implement blocks, each a revision or correction | **Open.** The test author does not read the existing component it targets. Fix: the packet carries the current markup or role names of the screens the Step names, and the test author must cite the file a selector comes from |
| D | **Spec commands the conveyor cannot use**: a `--reporter` flag; several specs in parallel; a Step with no new test | 4 stops | Parallel specs **fixed** (VERIFY-SERIAL). `--reporter` and test-only Steps **open**: refuse them in `check:spec` |
| E | **Red's "is this test new" rule**: old tests judged, absence checks, templated titles | 3 stops | Old tests and absence checks **fixed**. Templated titles **open**: take test identity from the report's location (file and line in HEAD), not a quoted-title search |
| F | **Review input the reviewer cannot read or skips** (281 KB brief, optional `read`, a review that read nothing, 2.4 MB thermos input) | 2 stops + a false PASS | Feature and risk review **fixed** (parts ≤ 60 KB, `read` required). Thermos input **open**: build it with the same index-and-parts packer |
| G | **The `@/` alias versus tests that load modules in plain Node** | 1 stop + 1 revisions-exhausted (with H) + deviations | **Open.** One e2e loader that resolves `@/` |
| H | **Owner round-trips in an autonomous run**: a waiting question (95 min, 5 h 15 min), classifier denials of conveyor-adjacent actions | 4 owner interventions | Partly fixed (9bbae5e: plan slips are `[auto]`). Remaining: the stale-guard case should never reach the owner (B); thermos round 2 needs a fix allowance (I) |
| I | **A review fix that introduces a new blocker, with no round left to fix it** | `thermos-failed` | **Open.** Allow one fix in thermos round 2 when the new blocker is in a round-1 fix's own lines |
| J | **Completion fix limited to the last step's files** | 2 `completion-fix-failed` (11 Dec log.md was a separate bug) | **Open.** Route a finding to the step whose Files list owns it |
| K | **Environment**: `NODE_OPTIONS`, orchestrator timeouts that are too short | 1 stop each (spec-blocked, push-failed), plus repeated killed commands | `NODE_OPTIONS` partly mitigated (the conveyor builds first), but workers still hit it: **open**. Timeouts **open**: the orchestrator agent should start `step`/`complete` with the maximum background limit |
| L | **Reasons not recorded**: blocked reports, type errors and gate output piped through `tail` never reached the transcript or `events.jsonl` | 5 events above are unexplained or inferred | **Open**: put the reason in the event's `detail` (retrospective finding 1) |

## 4. What this changes in the retrospective

- **Finding 5 (review retries).** The 11 Dec `review-incomplete` stops came from an oversized brief and an optional
  `read`, and both are fixed. Only one retry on 12 Dec passed on its own. Downgrade: a retry with feedback is nice to
  have, not a priority.
- **Finding 8 (push retry).** The one `push-failed` was the orchestrator killing its own command at 10 minutes, not a
  network error. The fix that matters is K (timeouts). A push retry is still cheap insurance.
- **New causes the event logs could not show:**
  - A: old tests that already fail on the base branch. This is the costliest open cause on 12 Dec.
  - C: tests written against an imagined screen. This is the most frequent cause of blocks on 11 Dec.
  - E: templated titles in red's "is this test new" rule.
  - F: the thermos input size.
  - I: thermos has no fix allowance in round 2.
- **Confirmed as stated:** findings 1 (no reasons recorded), 2 (`NODE_OPTIONS`), 3 (`--reporter`), 4 (pinned literals),
  6 (stale guards), 7 (completion scope), 9 (duplication found late) and 10 (alias).

## Suggested next fixes, in order

1. **A**, a baseline run of the regression tests on HEAD, and **B**, guards derived at review time. Together they
   caused 4 stops and 2 owner interventions on 12 Dec.
2. **D** and **E**: `check:spec` refuses `--reporter` and Steps with no new test; test identity comes from the
   report's location.
3. **K** and **L**: strip `--use-openssl-ca`, use the maximum limits in the orchestrator, record reasons in
   `events.jsonl`.
4. **C**: the packet carries the existing screen's roles and labels. This needs a design pass, and it would remove most
   of the implement blocks.
5. **G**, **I**, **J**.
