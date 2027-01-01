# Factory design — 4. Parallel work

Status: **decided** (2026-12-10, revised the same day). Builds on [1. The orchestrator](orchestrator.md),
[2. Telemetry](telemetry.md) and [3. Learning](learning.md).

## Shape

**Parallel work is a fork-join inside one feature.** Features are still built one at a time. When a
feature has parts that complement each other and do not touch the same files, typically a backend
and a frontend, the Opus manager has two Sonnet workers build them at the same time against an agreed
contract, then joins them:

```
contract  →  ┌ backend part  ┐  →  join
             └ frontend part ┘
```

- **Contract**: one small Step fixes what the parts share (route, method, request and response types,
  error codes) and is committed first.
- **Parts**: run in parallel, each against the contract only. Each is checked and committed on its own.
- **Join**: wires the parts together and runs the feature's real end-to-end rows.

In the commit history, 17 of the 40 features with code commits changed both the server
(`src/lib/server`, `src/app/api`) and the panel (`src/app/components`, `src/lib/admin`): those are the
candidates. A feature with only one layer runs in order, exactly as today.

All work happens in the one working tree; there are no worktrees and no branches per part. Three
mechanisms make that safe: **claims**, **snapshot copies** and **commit on the exact parent**.

## Decisions taken (2026-12-10, by the owner)

| # | Decision |
| --- | --- |
| P1 | **One Opus manager** spawns the parallel Sonnet workers; orchestration of workers, not of worktrees. |
| P2 | **Within one feature only.** Features are built one by one; no two features and no spec-ahead run side by side. |
| P3 | **At most 2 writers at once, adaptive:** drop to 1 while usage-limit waits are frequent, return to 2 when they stop. |
| P4 | **Workers are conveyor headless sessions** (part 1), so they keep Haiku search, schema-checked answers and their own events. |
| P5 | **Verification runs in snapshot copies** of the last commit plus the task's own files. |
| P6 | **Each part is committed when its own checks pass, then the join**; commits land in finishing order; push after every commit. |
| P7 | **Contract first, mocked.** The frontend part's browser tests mock the contract with Playwright route interception; the real end-to-end rows run at the join. |

## When parts may run in parallel

All of these must hold. The conveyor checks 2 to 4 mechanically and refuses a parallel start that
fails one; the manager decides 1 and 5.

1. **The spec planned it.** Section 8 marks a parallel group (Step template, below). The spec writer
   proposes a group only when the feature has separable layers; the spec reviewers check it.
2. **The contract Step is committed.** Every part `Depends:` on it.
3. **The parts' file lists are disjoint**, and no hot file (below) is in more than one part.
4. **No part's file list includes a contract file.** A part cannot change the contract.
5. **The manager chooses to.** Running the parts in parallel is the manager's L3 "split" decision. It
   may run them one after the other instead (for example when usage-limit waits are frequent, or a
   part is tiny), and records why.

### Step template additions

| Line | Values | Meaning |
| --- | --- | --- |
| `Kind:` | `step` (default), `contract`, `part`, `join` | the Step's role in a fork-join |
| `Part:` | `backend`, `frontend`, or another name the spec gives | which part a `part` Step is |
| `Depends:` | Step numbers | what must be committed first. Missing in an old spec means "every earlier Step", which keeps old specs in order |

A typical parallel plan:

| Step | Kind | Depends | Files | Tests |
| --- | --- | --- | --- | --- |
| 1 | contract | — | the shared types module, a route stub returning 501 | `compiler` rows |
| 2 | part (backend) | 1 | store, SQL, route handler, migration | API rows: Playwright `request` calls against the real route |
| 3 | part (frontend) | 1 | panel component, browser store | UI rows with the route mocked from the contract's fixtures |
| 4 | join | 2, 3 | wiring only, often none | the story's end-to-end rows against the real route |

### What a part is checked by

- **Backend part:** typecheck, lint, build and its API rows (Playwright `request` tests), in its snapshot.
- **Frontend part:** typecheck, lint, build and its UI rows. The rows mock the contract's route with
  `page.route`, through a shared helper (`e2e/helpers/contract.ts`, to be built) that serves the
  contract's fixtures, so a mock can never drift from the contract's types.
- **Join:** the feature's real end-to-end rows, with both parts committed, then the build and the
  feature's own spec at Completion as today. The red check applies to every Step's tests.

### When the contract is wrong

A part worker that finds the contract cannot work reports `BLOCKED`. The manager stops new work on the
group, lets the other part finish its current dispatch without committing, and sends the question to
the spec writer (`spec-revise`, one of the feature's two revisions). The contract Step is amended and
re-committed, then both parts restart from fresh packets.

## What may run at once

| Kind of work | Examples | Limit |
| --- | --- | --- |
| **Writers** (change files) | `tests`, `implement`, `fix` for the parts of one group | 2 at once (P3), only with disjoint claims |
| **Readers** (change nothing) | `risk-review` of a part, `search` | 2 more at once |
| **Verifications** (snapshot builds and tests) | worker self-checks, gates | 2 at once (4 CPUs) |

The test authors of both parts may run at the same time too: tests live in their own files.

## Claims

A writer's **claim** is the set of paths it may change, taken from its Step's `Files` list (for
`tests`, its test files). The conveyor records claims in `.run-logs/claims.json`.

- **Two claims in flight never share a path.** A writer whose claim overlaps waits.
- **Hot files are exclusive.** Starting list, from the commit history: `CLAUDE.md`, `Reference.md`,
  the profile, `docs/knowledge/**`, `docs/lessons/**`, `package.json` and `package-lock.json`,
  `src/app/globals.css`, `src/app/components/admin/AdminPanel.tsx`, `src/lib/server/database.ts`,
  `playwright.config.ts`. A spec that puts a hot file in both parts cannot run them in parallel. The
  list is in `scripts/factory/hot-files.json`; the metrics show claim waits per file.
- **The `docs` station runs after the join**, not inside a part, so the shared docs are never edited
  by two parts.
- **A worker that changes a path outside its claim** fails the gate as today, and its work is not committed.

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

## Stops while a sibling part runs

- A stop in one part (failed twice, revisions used up) starts no new work in the feature. The
  sibling part finishes; if its gate passes it is committed, since it is valid against the contract.
  The join waits.
- Then the stop is handled as today: interactive mode asks you, autonomous mode applies intent §4 or
  ends in a draft pull request.

## The manager's context

Unchanged from part 1: one manager session per feature, since features still run one at a time.

## Telemetry additions

- Every `dispatch` event gains `in_flight` (writers running when it started) and `claim` (its paths).
- A `gate` event gains `snapshot` (the parent commit) and `regate` (why a gate ran again: `head-moved`).
- New event `claim-wait`: a ready writer waited on a claim (`path`, `ms`).
- A `dispatch` event also carries `kind` and `part` of its Step.
- New metrics: **parallel share** (features run as a fork-join ÷ candidates), **pool use**, **re-gate
  rate**, **claim waits by file**, **contract revisions**, and **time saved** (a forked feature's cycle
  time against the sum of its parts' times).

## Migration

1. `playwright.config.ts` reads its port from the environment (default 3100), so a snapshot can use
   its own.
2. **Prove a snapshot builds** with linked packages and its own `.next` (Next and Turbopack can
   resolve linked `node_modules` differently); if linking fails, a hard-linked copy of
   `node_modules` instead.
3. `factory verify`, claims, the hash-based test lock, and `factory commit` with the parent check.
4. The Step template's `Kind:`, `Part:` and `Depends:` lines, the spec writer's rule for proposing a
   group, and the reviewers' check of it.
5. `e2e/helpers/contract.ts`, the shared mock of a contract's route.
6. Turn the pool up from 1 to 2 after a feature has run cleanly through steps 1–5.

## Open

Nothing.
