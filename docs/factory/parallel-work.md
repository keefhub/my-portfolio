# Factory design — 4. Parallel work

Status: **decided** (2026-12-10). Builds on [1. The orchestrator](orchestrator.md),
[2. Telemetry](telemetry.md) and [3. Learning](learning.md).

## Shape

**One Opus manager runs a pool of Sonnet workers in one working tree.** When the conditions below
allow it, the manager starts several workers at once through the conveyor (`factory dispatch`, each
a headless session with Haiku search). There are no worktrees and no branches per feature: every
task is committed to the one run branch when its gate passes.

What makes this safe in one tree is three mechanisms: **claims** (no two writers touch the same file),
**snapshot copies** (every verification runs on a clean copy), and **commit on the exact parent**
(every commit was verified against the commit it lands on).

## Decisions taken (2026-12-10, by the owner)

| # | Decision |
| --- | --- |
| P1 | **One Opus manager** spawns parallel Sonnet workers; orchestration of workers, not of worktrees. |
| P2 | **Tasks and features** may run side by side whenever their files do not overlap and their dependencies are done. |
| P3 | **At most 2 writers at once, adaptive:** drop to 1 while usage-limit waits are frequent, return to 2 when they stop. |
| P4 | **Workers are conveyor headless sessions** (part 1), not built-in subagents, so they keep Haiku search, schema-checked answers and their own events. |
| P5 | **Verification runs in snapshot copies** of the last commit plus the task's own files. |
| P6 | **Commit as each task passes**, in finishing order (dependencies still respected); **push after every commit**. |

## What may run at once

| Kind of work | Examples | Limit |
| --- | --- | --- |
| **Writers** (change files) | `tests`, `implement`, `fix`, `docs`, `spec-write`, `spec-revise`, `knowledge` | 2 at once (P3), and only with disjoint claims |
| **Readers** (change nothing) | `risk-review`, `feature-review`, `spec-review-*`, `retro`, `search`, `mine` | 2 more at once, on top of the writers |
| **Verifications** (snapshot builds and tests) | worker self-checks, gates | 2 at once (4 CPUs) |

A writer may start when:

1. **Its dependencies are done.**
   - A feature depends on the features in its decomposition's `Depends on` column; it may start
     once each of them has its `mark implementation complete` commit.
   - A Step depends on the Steps named on its new **`Depends:`** line (added to the Step template;
     the spec writer fills it). A Step with no `Depends:` line, in any spec written before this
     change, depends on every earlier Step, which keeps old specs strictly in order.
   - Writing the **tests** for a Step may run as soon as its spec is committed, ahead of the
     implementation of earlier Steps, because tests live in their own files.
   - **Specs run ahead**: the next feature's `spec-write` may start while the current feature is
     being built, since it writes only its own `docs/features/<slug>/`.
2. **Its claim does not overlap a claim in flight** (below).
3. **The pool has room** (P3).

The conveyor computes the **ready set** (everything that meets 1 and 2) and puts it in the manager's
brief. The manager chooses what to start from it and at what level (L1–L4); the conveyor refuses a
start that breaks a rule.

## Claims

A writer's **claim** is the set of paths it may change, taken from the Step's `Files` manifest (for
`tests`, its test files; for `spec-write`, its feature folder; for `docs` and `knowledge`, the files
they own). The conveyor records claims in `.run-logs/claims.json`.

- **Two claims in flight never share a path.** A writer whose claim overlaps waits.
- **Hot files are exclusive.** A claim on a file many features change is exclusive and is held for the
  shortest time possible. Starting list, from the commit history: `CLAUDE.md`, `Reference.md`, the
  profile, `docs/knowledge/**`, `docs/lessons/**`, `package.json` and `package-lock.json`,
  `src/app/globals.css`, `src/app/components/admin/AdminPanel.tsx`, `src/lib/server/database.ts`,
  `playwright.config.ts`. The list is in `scripts/factory/hot-files.json`, and the metrics report
  shows claim waits per file so it can be tuned.
- **A worker that changes a path outside its claim** fails the gate as today ("file outside the
  manifest"), and its work is not committed.
- **Migrations**: the gate refuses two in-flight migrations with the same timestamp.

## Snapshot copies (P5)

Every build-and-test run, a worker's self-check or a gate, runs in a **snapshot**:

1. `git worktree add --detach .run-logs/snap/<id> HEAD`, used only for this check and never edited
   by a worker.
2. Copy in the task's claimed files as they are in the working tree.
3. Link the installed packages (no second `npm ci`); give it its own `.next` and its own test port
   (3101, 3102, …).
4. Run typecheck, lint, build and the task's tests through `npm run verify`.
5. Remove the snapshot, whatever the outcome; the digest and log stay in `.run-logs/<slug>/`.

So a check sees exactly the last commit plus this task, never another worker's half-finished files,
and two checks never fight over `.next` or a port. Workers stop running `npm run build` and
`npx playwright test` in the shared tree; they call `factory verify <slug> <step>`, which does the
above.

A snapshot is a throwaway copy of committed code for checking, not a place where work is done, so it
keeps P1: workers still all write in the one tree.

## Commit on the exact parent (P6)

A gate records the commit its snapshot was made from. `factory commit` refuses when `HEAD` has moved
since (another task committed in between) and runs the gate again on a fresh snapshot. So every commit
on the run branch was built and tested against its exact parent, and the branch is never in a state
nobody checked.

Commits land in finishing order. Workers never stage files: `factory commit` commits its task's paths
explicitly (`git commit -- <paths>`), so tasks in flight cannot sweep each other's files into a
commit. Locked tests are no longer "staged in the index"; the conveyor records each locked test
file's hash in `.run-logs/<slug>/locked-<step>.json`, and the gate compares them.

The run branch is pushed after every commit, as today.

## Adaptive pool (P3)

| Condition | Writers allowed |
| --- | --- |
| start | 2 |
| 2 or more usage-limit waits in the last 30 minutes | 1 |
| 60 minutes without a wait | back to 2 |

Readers and verifications follow the same back-off. The thresholds are starting values, tuned from
the `wait` events.

## Stops while others run

- A stop on one task (failed twice, revisions used up, the spec writer blocked) starts **no new work
  on that feature or on any feature that depends on it**. Work in flight elsewhere finishes, passes
  its gate and commits.
- **Interactive mode:** the manager asks you while independent work goes on.
- **Autonomous mode:** the manager applies intent §4; otherwise the stopped feature and its
  dependants are listed as pending, and independent features carry on. The run ends as a draft pull
  request only once nothing runnable is left.

## The manager's context

Part 1 gave each feature its own manager session. With several features in flight that becomes
**one manager session per shift**:

- **Interactive:** this chat session is the manager; the conversation's own compaction handles length.
- **Autonomous:** a shift ends at a quiet point (no writer in flight) after any feature completes, or
  when the conveyor reports the session is long. The next shift starts from `factory brief --run`:
  everything in flight, the ready set, open decisions, complexity signals and pending lessons.

## Telemetry additions

- Every `dispatch` event gains `in_flight` (writers running when it started) and `claim` (its paths).
- A `gate` event gains `snapshot` (the parent commit) and `regate` (why a gate ran again: `head-moved`).
- New event `claim-wait`: a ready writer waited on a claim (`path`, `ms`).
- New metrics: **pool use** (average writers in flight), **re-gate rate**, **claim waits by file**,
  and **time saved** (cycle time of a goal against the sum of its features' cycle times).

## What this gives on real data

In the `task-board` goal (20 features), the `Depends on` column allowed up to 8 features to start
once `add-tasks-to-board` was done; the longest dependency chain is 7 features
(`task-board-columns` → `add-tasks-to-board` → `move-tasks-between-columns` → `mark-a-done-column`
→ `show-overdue-tasks` → `filter-the-board`, `overview-my-tasks-card` or `send-the-daily-task-reminder`).
With 2 writers and specs written ahead, a goal like that is bounded by the hot files and the
usage window rather than by the order of features.

## Migration

1. `playwright.config.ts` reads its port from the environment (default 3100), so a snapshot can use
   its own.
2. **Prove a snapshot builds** with linked packages and its own `.next` (Next and Turbopack can
   resolve linked `node_modules` differently); if linking fails, a hard-linked copy of
   `node_modules` instead.
3. `factory verify`, claims, the hash-based test lock, and `factory commit` with the parent check.
4. The `Depends:` line in the Step template; the ready set in the brief.
5. Turn the pool up from 1 to 2 after a feature has run cleanly through steps 1–4.

## Open

Nothing.
