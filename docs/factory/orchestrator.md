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

**The orchestrator is an Opus agent that thinks and decides; the runner is a toolbox that does the
mechanics and enforces the rules.** Opus reads, analyses, plans, delegates and judges. Code counts,
gates, commits, records and refuses what the rules forbid. Workers are headless sessions dispatched
through the toolbox, so they are full sessions that can use Haiku search.

(Revised 2026-12-10 after D1: "orchestrator" means the agent that delegates and makes the decisions
and does most of the hard thinking. An earlier draft limited Opus to four judgement calls; that is
withdrawn.)

## Roles: brain, hands, eyes, conveyor

| Role | Who | Model | Does |
| --- | --- | --- | --- |
| **Brain** | `factory-orchestrator` (one agent definition) | **Opus** | reads the story, intent and spec; analyses impact; plans and re-plans; chooses what to dispatch next and with what brief; diagnoses failures; decides blocked tasks, warnings, stops; writes the PR |
| Thinking stations | spec writer, spec reviewers, risk reviewer, feature reviewer | **Opus** (proposed, see D5) | the analysis the brain delegates when one context should not hold it all |
| **Hands** | test author, implementer (implement and fix), docs | **Sonnet** | write tests, code and doc edits to a brief |
| **Eyes** | `code-search` | **Haiku** | lookups for any of the above |
| **Conveyor** | `scripts/factory/` CLI | none (code) | packets, gates, attempt and revision limits, tier check, commits with trailers, events, push, rate-limit waits |

The brain decides **what** happens; the conveyor decides only **whether it is allowed**. A decision the
rules forbid (a third attempt, a commit with a failing gate, an edited locked test, a worker on the
wrong model, a push to a protected branch) is refused by code whatever the brain chose.

### The brain reads

The old rule "the orchestrator never reads the spec" is dropped: the brain is the analyst. Its
context is kept healthy another way:

- **One brain session per feature.** It starts from a briefing the conveyor writes
  (`factory brief <slug>`: position from git, open decisions, last verdicts) and ends at the feature's
  completion or a stop. A goal run is a sequence of such sessions, so no session carries 80 features.
- Worker reports come back as schema-checked JSON, short by construction. Logs stay in files; the
  brain opens one when it is diagnosing, not by default.

### Two hosts, one brain

| Mode | Host | A stop |
| --- | --- | --- |
| `interactive` | this chat session, started on Opus, following `factory-orchestrator` | the brain asks you |
| `autonomous` | `claude -p --agent factory-orchestrator --model opus "run <slug>"`, in the background or later in CI | the brain applies intent §4, otherwise a draft PR |

Same agent definition, same toolbox, same rules: only who answers a stop differs. This replaces the
`/run-this` and `/agentic-run` pair.

## Toolbox (the conveyor's CLI)

| Command | Does | Refuses when |
| --- | --- | --- |
| `factory brief <slug>` | position, limits used, open decisions, last verdicts | — |
| `factory dispatch <station> <slug> [step] [--brief <file>]` | runs one headless worker on its fixed model, validates its JSON, records the event | the station's agent file names another model; a limit is used up |
| `factory gate <slug> <step>` | `step:packet`, the red check, `check:task`; prints the verdict lines | — |
| `factory commit <slug> <step>` | stages the declared files, commits with trailers, pushes, appends the event | the gate has not passed; a high-tier task has no PASS review; an unexpected path is staged |
| `factory stop <slug> <reason>` | writes `stop.md`; in autonomous mode opens or updates the draft PR | — |

The brain may pass a short `--brief` file to a worker (its analysis of what went wrong, the file to
look at first). That is the brain doing its job; the packet stays the worker's contract.

## Station contract

Verified in this container (2026-12-10): `claude` 2.1.341 runs headless (`-p`) and supports `--agent`,
`--model`, `--json-schema`, `--output-format json` (the answer carries model, tokens, duration),
`--max-turns` and `--worktree`.

Every station is one call:

```
claude -p "<paths only>" --agent <name> --model <tier> \
  --json-schema scripts/factory/schemas/<station>.json --output-format json \
  --max-turns <cap> --permission-mode <per station> [--allowed-tools <per station>]
```

| Rule | Why |
| --- | --- |
| The prompt is paths and ids, never pasted text | unchanged principle; the packet is the input |
| The answer is validated against the station's schema | the runner never parses prose |
| Invalid answer, timeout or turn cap hit = **station fault**, retried once, then a stop | a fault is not a failed attempt and must not burn one |
| The runner refuses to start if an agent file's `model:` differs from the tier table | the Opus/Sonnet/Haiku rule is enforced, not remembered |
| Each call appends one event: run id, station, slug, step, attempt, outcome, model, tokens, cost, duration | telemetry comes for free from the JSON answer |

Tier table (one place: `scripts/factory/stations.ts`):

| Station | Agent | Model | Tools |
| --- | --- | --- | --- |
| spec-write / spec-revise | `pipeline-spec-writer` | opus (D5) | edit `docs/features/<slug>/` only |
| spec-review ×2 | `spec-codebase-verifier`, `spec-cold-reader` | opus (D5) | read-only |
| tests | `pipeline-test-author` | sonnet | edit `e2e/` only |
| implement / fix | `pipeline-implementer` | sonnet | edit, Bash (guarded) |
| docs | new `pipeline-docs` (takes over the orchestrator's doc edits) | sonnet | edit `CLAUDE.md`, `Reference.md`, profile |
| risk-review, feature-review | `pipeline-risk-reviewer`, `pipeline-feature-reviewer` | opus (D5) | read-only |
| search (called by any station) | `code-search` | haiku | read-only |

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

## Constraints and how the design meets them

| Constraint | Handling |
| --- | --- |
| A background command in this cloud session is stopped after 2 h | the conveyor is resumable from git and the brain session is per feature; the operator restarts it on exit code 4 (`time-slice ended`); `--until <stage>` runs a bounded slice |
| Guard hook must hold inside headless stations | project `.claude/settings.json` loads in `-p` sessions; step 1 proves it with a refused `git push origin develop` |
| No secrets, no `.env` | unchanged; the runner sets no environment variable for the site |
| Plan usage limits (Max plan: cost is not the limit, the usage window is) | the conveyor recognises a usage-limit answer, records it, waits for the window to reset and retries the same call; it is never counted as an attempt. `--max-turns` per station stops a worker that loops |
| One build at a time per `.next/` | one conveyor per worktree; the lock enforces it |

## Migration

1. **Toolbox first.** `scripts/factory/` with `brief`, `dispatch`, `gate`, `commit`, `stop`, reusing the
   gate scripts; JSON schemas for every station, and each agent's "Report" section aligned with its
   schema. **Prove the guard hook fires inside a headless station** with a refused command, run with
   your approval (an automated probe was rightly blocked by the permission classifier).
2. **`factory-orchestrator` agent**: the brain's definition, written from the rules of `run-this`,
   `spec-this`, `do-this` and `agentic-run`, minus everything the conveyor now enforces.
3. **Shadow run** on the next feature in interactive mode; compare events with what `log.md` would
   have recorded.
4. Autonomous host; then shrink `run-this` / `agentic-run` to launchers and update `CLAUDE.md`
   § Pipeline and the profile.

## Decisions

- **D1 — settled.** The orchestrator is Opus and does the delegating, deciding and most of the
  analysis; the conveyor is code.
- **D2 — settled.** `events.jsonl` is committed per feature.
- **D3 — open, default proposed.** Workers run with `bypassPermissions`, a per-station tool allowlist,
  and the guard hook as the backstop, once step 1 proves the hook fires headless. If it does not, fall
  back to `acceptEdits` with explicit Bash allowlists.
- **D4 — settled.** Cost is not a constraint (Max plan). No dollar caps; usage-limit waits and turn
  caps instead.
- **D5 — open.** Move the thinking stations (spec writer, spec reviewers, risk and feature reviewers)
  from Sonnet to Opus. This changes the tier rule committed earlier ("every other worker on Sonnet"),
  so it needs your yes.
