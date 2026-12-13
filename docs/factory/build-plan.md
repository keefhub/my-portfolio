# Factory design — 8. Build plan

Status: **decided** (2026-12-11).

## Principles

- **Useful from the first step.** Step 1 alone gives the owner what they asked for: a feature in, a reviewed pull
  request out. Every later step makes that run more reliable; none is needed before features can ship.
- **Each step is proven by a real feature.** A step is done when one real feature has run through it without the
  step getting in the way. Features keep shipping between steps.
- **Each step lands as its own pull request into `develop`**, from its own branch, reviewed by `/thermos`.
- **Nothing is assumed approved.** Each step names the owner approvals it needs; those already granted in parts
  1–6 are marked.

## Step 0 — A trustworthy test suite (done, waiting for merge)

PR #22: each spec isolated, frozen snapshots replaced by `e2e/repo-policy.spec.ts`, the races fixed. Full suite
green twice in a row, about 12 minutes. Everything below relies on it.

## Step 1 — `/ship-this`: one command to a reviewed pull request

- The skill: interview (part 7), then the existing agentic chain, then the thermos stage and the pull request.
  `/agentic-intent` gains a short mode; `/agentic-run` gains the thermos stage before it opens the pull request.
- No new code outside `.claude/`; no new dependency, workflow or setting.
- **You can then:** type a feature, answer one round of questions, and get a reviewed pull request.
- **Proof:** the next real feature runs through it end to end.
- **Approvals:** none.

## Step 2 — The conveyor and the guard hook

- **First, prove the guard hook** stops a forbidden command inside a headless worker (a run with your approval;
  the automated probe was rightly refused).
- `scripts/factory/`: `brief`, `dispatch`, `gate`, `commit`, `stop`; JSON report schemas per station; workers as
  headless `claude -p` sessions with only their station's tools (part 1).
- Events written to `docs/features/<slug>/events.jsonl` from day one (part 2, step 1).
- The `factory-orchestrator` agent replaces the orchestration text in the skills; `/ship-this` calls it.
- **You can then:** rely on the rules being enforced by code, not remembered by an agent; resume any stopped run.
- **Approvals:** granted (part 1: workers without permission prompts, events committed).

## Step 3 — Checks on every task (verification rungs 0 and 1)

- Spec readiness checklist; invariant checks; the red check; the public-page guard; affected-spec selection; the
  admin-route sweep; the weakened-test check; failure classes and the flake rule (part 5).
- From step 0's lessons: tests switch themes only through `e2e/support/theme.ts`; a test reads stored data only
  after the request that changes it has landed; no reset while a save is in flight. Each becomes a lint rule for
  tests where it can.
- Retire the meta-tests that count other specs' tests and `expect(` calls, in favour of the policy spec and a
  "no spec loses a test" check.
- **Approvals:** none new.

## Step 4 — Checks on every feature (rungs 2 and 3)

- Layout checks at 375 and 1280 px in both themes; the visual-review station (R4); accessibility with
  `@axe-core/playwright` (R3); the real-Postgres test mode (R2); the migration check; the security review.
- The full suite before every pull request (R1), about 12 minutes.
- **Approvals:** granted (R1–R4, 2026-12-10). `@axe-core/playwright` still needs its entry in
  `docs/approved-dependencies.json` when it is added.

## Step 5 — Memory (part 3)

- Split `CLAUDE.md` into `docs/knowledge/<domain>.md` files, each citing its sources; `CLAUDE.md` under 15 KB.
- Mine the 81 earlier features and PR #22 for lessons; the manager approves each.
- Lesson retrieval in each brief (at most 8); the retro and knowledge stations after each feature.
- **Approvals:** granted (K1–K4).

## Step 6 — Telemetry views (part 2)

- `log.md` generated from events; `factory metrics`; the metrics section in each pull request; `metrics.md`.
- Worth doing once at least three features have run with events.
- **Approvals:** granted (T1–T4).

## Step 7 — Parallel parts inside a feature (part 4)

- Snapshot copies (port and `NEXT_DIST_DIR` already exist from step 0), claims, commit on the exact parent, the
  contract mock, the Step template's `Kind`, `Part` and `Depends`.
- Pool at 1 first; 2 after a feature runs cleanly. Watch machine load: the full suite already runs 3 specs at once.
- **Approvals:** granted (P1–P7).

## Step 8 — After the merge (part 6), optional

- The health route and `probeAuth.ts` (built through the factory as a normal feature); `e2e/deployed/`;
  `deployed.yml`; then the healer's scheduled task.
- **Approvals still needed:** you set `PROBE_SECRET` in Vercel and GitHub; `deployed.yml` goes on the workflow list
  in `docs/approved-dependencies.json`; you agree to the scheduled healer task.

## Order and why

| Step | Why here |
| --- | --- |
| 1 | It is the owner's goal; everything after it only makes it more reliable |
| 2 | The conveyor is where every later check and event is written |
| 3 | Cheap checks that catch the faults seen in the 81 features and in step 0 |
| 4 | Heavier checks; need the conveyor to run them in the right place |
| 5 | Lessons need the conveyor's briefs to be delivered in |
| 6 | Needs events from real runs |
| 7 | Most complex; worth it only once single-writer runs are reliable |
| 8 | Outside the run; optional |

## Decisions taken (2026-12-11, by the owner)

| # | Decision |
| --- | --- |
| B1 | The command is named `/ship-this`. |
| B2 | Once step 1 works, features run straight away; steps 2 onward are built in between, alongside real features. |

## Decisions taken (2026-12-12, by the owner, after the first run)

| # | Decision |
| --- | --- |
| B3 | Quality is the gate; throughput is not a goal. The order after step 2 is set by [run-1-review.md](run-1-review.md): finish PR #26, then its improvements 1 to 7, then steps 3 to 6. |
| B4 | Sequential: one slice at a time, one step at a time. Step 7 (parallel parts) is parked. |
