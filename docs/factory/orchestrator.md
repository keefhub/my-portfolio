# Factory design — 1. The orchestrator

Status: **draft for decision** (2026-12-10). Later parts: telemetry, parallel slices, cross-feature QA,
defect loop, post-merge stations.

## Problem

Today the orchestrator is the chat session itself, following ~900 lines of prose state machine
(`run-this`, `spec-this`, `do-this`, `agentic-run`, `agentic-accept`). That shape has four costs:

1. **Prose drifts.** `do-this` Step 4 points at `CLAUDE.md § Layout` and `§ Domain facts`, which do not
   exist; the profile said "seven settings" when `CLAUDE.md` says twelve; `agentic-run` rule 4 holds a
   garbled sentence. Nothing catches it because nothing executes it.
2. **Control flow costs Opus tokens.** Each transition (tick a box, count attempts, pick the next
   stage) is a model turn that re-sends the whole session context.
3. **Workers are leaves.** A subagent cannot spawn a subagent, so a worker cannot hand a lookup to the
   Haiku `code-search` agent; it searches on Sonnet.
4. **Output is prose.** Verdicts are first-line conventions (`DONE`, `MECH: PASS`), and `log.md` fields
   have drifted into free text (`Attempts: 1 (the implementer reported BLOCKED on …)`), so nothing
   can be measured.

## Decision in one line

**Control flow moves into code; every judgement stays with Opus.** A TypeScript runner owns the state
machine and calls each station as a headless Claude session on its fixed model, with a JSON schema
for its answer. Opus is called only at named judgement points.

## Layers

```
Operator   you + this chat session (Opus)        start a run, watch it, answer a stop
   │       npm run factory -- run <slug> [--mode interactive|autonomous]
Runner     scripts/factory/ (TypeScript, no model) state machine, retries, limits, commits, events
   ├── Foreman   claude -p --model opus          judgement points only (below), structured verdicts
   ├── Stations  claude -p --agent pipeline-* --model sonnet    spec, tests, implement, review, docs
   │      └── code-search (haiku)                a station's lookups (stations are no longer leaves)
   └── Gates     step-packet, check-spec, check-task, verify    unchanged scripts
```

Verified in this container (2026-12-10): `claude` 2.1.341 runs headless (`-p`) and supports `--agent`,
`--model`, `--json-schema`, `--output-format json` (the answer carries model, tokens, cost, duration),
`--max-budget-usd` and `--worktree`.

## Station contract

Every station is one call:

```
claude -p "<paths only>" --agent <name> --model <tier> \
  --json-schema scripts/factory/schemas/<station>.json --output-format json \
  --max-budget-usd <cap> --permission-mode <per station> [--allowed-tools <per station>]
```

| Rule | Why |
| --- | --- |
| The prompt is paths and ids, never pasted text | unchanged principle; the packet is the input |
| The answer is validated against the station's schema | the runner never parses prose |
| Invalid answer, timeout or budget hit = **station fault**, retried once, then a stop | a fault is not a failed attempt and must not burn one |
| The runner refuses to start if an agent file's `model:` differs from the tier table | the Opus/Sonnet/Haiku rule is enforced, not remembered |
| Each call appends one event: run id, station, slug, step, attempt, outcome, model, tokens, cost, duration | telemetry comes for free from the JSON answer |

Tier table (one place: `scripts/factory/stations.ts`):

| Station | Agent | Model | Tools |
| --- | --- | --- | --- |
| spec-write / spec-revise | `pipeline-spec-writer` | sonnet | edit `docs/features/<slug>/` only |
| spec-review ×2 | `spec-codebase-verifier`, `spec-cold-reader` | sonnet | read-only |
| tests | `pipeline-test-author` | sonnet | edit `e2e/` only |
| implement / fix | `pipeline-implementer` | sonnet | edit, Bash (guarded) |
| docs | new `pipeline-docs` (takes over the orchestrator's doc edits) | sonnet | edit `CLAUDE.md`, `Reference.md`, profile |
| risk-review, feature-review | `pipeline-risk-reviewer`, `pipeline-feature-reviewer` | sonnet | read-only |
| search (called by any station) | `code-search` | haiku | read-only |
| foreman | `factory-foreman` (new) | **opus** | read-only |

## State machine

Same stages and limits as `/do-this` today, now in code. New pieces are **bold**.

```
task:    PACKET → TESTS → **RED-CHECK** → IMPLEMENT → DOCS → GATE ⇄ FIX(≤1) → [REVIEW ⇄ FIX(≤1)] → COMMIT
feature: SPEC → SPEC-REVIEW → APPLY-REVIEW → task… → COMPLETION(build + own e2e) → FEATURE-REVIEW → DONE
goal:    DISCOVER → feature… (Run order) → ACCEPT → PR
```

- **RED-CHECK**: the locked tests are run against the base commit; any that pass fail the step back to
  the test author once. It catches the 23 "passed before the change" cases and the 21 `vacuous-test`
  findings without spending a review.
- Limits stay as they are: 2 attempts per task, 2 auto-revisions per feature, 1 fix per gate or review,
  2 feature reviews.
- A transition that produces something ends in a commit carrying trailers:
  `Factory-Run: <id>`, `Factory-Stage: <stage>`, `Factory-Step: <slug>/<n>`, `Factory-Attempt: <n>`.

## State and resume

**Git is the source of truth.** On start the runner rebuilds the position from `git log` trailers plus
`.run-logs/<slug>/attempt-*` (as today). `PROGRESS.md` is generated for people to read and never read
back. The branch is pushed after every committed task, so a reclaimed container loses at most one task.

Events go to `docs/features/<slug>/events.jsonl` and are committed with the task (see decision D2).
`log.md` is rendered from them, so its fields can no longer drift.

One lock per worktree (`.run-logs/factory.lock` holding the pid) prevents two runners on one tree.
It is keyed per worktree so the parallel-slices part can add a scheduler without changing it.

## Foreman: the only model judgements

| # | Point | Answers (schema enum) |
| --- | --- | --- |
| F1 | A station said `BLOCKED` / `Stop-if` | `revise-spec` (with the question) · `attempt-failed` · `stop` |
| F2 | The gate printed `WARN` lines | per line: `cleared` + one-line reason · `escalate` |
| F3 | A stop in autonomous mode | `approved-by-intent §N` (send as a `[human: intent §N]` ruling) · `draft-pr` |
| F4 | Write the PR body or the stop digest | markdown from the events and the `Completion` entries |

Everything else (next stage, attempt counting, tier, staging, commit message, push) is code. The
foreman reads only what its point names, so its context is a few files, not a whole feature run.

## Modes replace the duplicate entry points

One command, `npm run factory -- run <slug…|goal>`. The mode decides only what a stop does:

- `interactive`: the runner writes `.run-logs/<slug>/stop.md` and exits with code 3. The operator
  session reads it, asks you, writes the ruling (via `spec-this revise`), and starts the runner again.
- `autonomous`: F3, then either resume or a draft pull request.

`/run-this` and `/agentic-run` become thin skills: launch the runner in the background, report each
finished task, handle a stop. `do-this` and `spec-this` keep their rules as documentation of the
stations, not as a script for the model to follow.

## Constraints and how the design meets them

| Constraint | Handling |
| --- | --- |
| A background command in this cloud session is stopped after 2 h | the runner is resumable from git; the operator restarts it on exit code 4 (`time-slice ended`); `--until <stage>` runs a bounded slice |
| Guard hook must hold inside headless stations | project `.claude/settings.json` loads in `-p` sessions; step 1 proves it with a refused `git push origin develop` |
| No secrets, no `.env` | unchanged; the runner sets no environment variable for the site |
| Cost runaway | `--max-budget-usd` per station plus a per-run cap; a hit is a stop, never a silent retry |
| One build at a time per `.next/` | one runner per worktree; the lock enforces it |

## Migration

1. **Task loop only.** `scripts/factory/` runs `/do-this`'s task loop and Completion, reusing the
   gate scripts. Add the schemas and align each worker's "Report" section with its schema. Prove the
   guard hook fires headless.
2. **Shadow run** on the next feature: compare the events against what `log.md` would have recorded.
3. Port the spec stage, then the goal level (discover, accept, PR).
4. Shrink `run-this` / `agentic-run` to launchers; delete the prose state machine; update `CLAUDE.md`
   § Pipeline and the profile.

## Decisions needed

- **D1** — "Orchestrator is Opus" now means: the operator session and every judgement are Opus, and
  control flow is code. Accept, or keep an Opus chat session driving each transition (no runner)?
- **D2** — Commit `events.jsonl` per feature (metrics survive the container; a few KB per feature) or
  keep it git-ignored?
- **D3** — Station permissions: `bypassPermissions` inside the container with per-station tool
  allowlists and the guard hook as the backstop, or `acceptEdits` plus explicit Bash allowlists
  (safer, more upkeep)?
- **D4** — Budget caps: proposed defaults $2 per worker call, $1 per foreman call, $40 per feature run.
