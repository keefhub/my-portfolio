# Factory design — 1. The orchestrator

Status: **decided** (2026-12-10). Parts: 1 orchestrator, 2 [telemetry](telemetry.md), 3 [learning](learning.md), 4 [parallel work](parallel-work.md), 5 [verification](verification.md), 6 [after the merge](after-merge.md), 7 [intake](intake.md), 8 [build plan](build-plan.md);
next: build step 1, `/ship-this`.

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

**The orchestrator is an Opus project manager; Sonnet does the work, planning and specs included;
code runs the conveyor.** Opus decides what gets done, by whom, how closely to supervise it and what
to do when it goes wrong. It hands planning, specs, tests, code and reviews to Sonnet workers, sized
to their complexity, and reads deeply only when a decision needs it. That is where the token saving
comes from: the expensive model reads verdicts and summaries, not the whole feature.

(Revised 2026-12-10, twice. D1: the orchestrator delegates and decides. D5: it is a project manager,
not the analyst; analysis is delegated to Sonnet and the thinking stations stay on Sonnet.)

## Roles

| Role | Who | Model | Does |
| --- | --- | --- | --- |
| **Project manager** | `factory-orchestrator` (one agent definition) | **Opus** | sizes each piece of work, picks the delegation level, writes briefs, accepts or returns work, decides blocked tasks, warnings and stops, re-plans, writes the PR |
| **Workers** | spec writer, spec reviewers, test author, implementer (implement and fix), docs, risk reviewer, feature reviewer | **Sonnet** | plans, specs, tests, code, doc edits and reviews, to a packet and an optional brief |
| **Search** | `code-search` | **Haiku** | lookups for anyone above |
| **Conveyor** | `scripts/factory/` CLI | none (code) | packets, gates, attempt and revision limits, tier check, complexity signals, commits with trailers, events, push, usage-limit waits |

The manager decides **what** happens and **who** does it; the conveyor decides only **whether it is
allowed**. A step the rules forbid (a third attempt, a commit with a failing gate, an edited locked
test, a worker on the wrong model, a push to a protected branch) is refused by code whatever the
manager chose.

### Delegation by complexity

Every piece of work goes to Sonnet. Complexity changes **how the manager manages it**, not who does it.
The conveyor computes the signals (`factory brief`) so sizing costs the manager a few lines of reading:

| Signal (computed) | Source |
| --- | --- |
| scenarios, `E2E-` rows, Steps | story, spec |
| new table, route, dependency, setting, migration | story, spec, `impact.md` |
| `Risk: high` Steps, sensitive paths touched | spec, the profile's path list |
| earlier failures, revisions and blocking findings in the same paths | `events.jsonl` of past features |

| Level | When | The manager | Reads |
| --- | --- | --- | --- |
| **L1 routine** | low signals (most tasks: ~92% passed first time) | dispatches with the packet only | the verdict JSON |
| **L2 involved** | one heavy signal, or a domain with past failures | adds a short brief: constraints, pitfalls, the file to start from | the verdict plus the worker's summary |
| **L3 complex** | several heavy signals, cross-cutting change, or a retry | splits the work smaller, or orders a second Sonnet review; checks the output against the story | the relevant sections of the output |
| **L4 exception** | a stop, conflicting rulings, a second failed attempt, a story that cannot be specified | decides itself, after reading what the decision needs | what the decision needs |

The manager never writes production code, tests or specs itself; at L4 it writes a **decision** and
hands it back to a worker. The level chosen is recorded in the event, so the telemetry part can check
whether the sizing was right (an L1 task that failed is a sizing miss).

### The manager's context

- **One manager session per feature.** It starts from the briefing the conveyor writes
  (`factory brief <slug>`: position from git, limits used, open decisions, complexity signals, last
  verdicts) and ends at the feature's completion or a stop. A goal run is a sequence of such sessions.
- Worker reports come back as schema-checked JSON, short by construction. Logs stay in files; the
  manager opens one only at L3 or L4.

### Two hosts, one manager

| Mode | Host | A stop |
| --- | --- | --- |
| `interactive` | this chat session, started on Opus, following `factory-orchestrator` | the manager asks you |
| `autonomous` | `claude -p --agent factory-orchestrator --model opus "run <slug>"`, in the background or later in CI | the manager applies intent §4, otherwise a draft PR |

Same agent definition, same conveyor, same rules: only who answers a stop differs. This replaces the
`/run-this` and `/agentic-run` pair.

## Toolbox (the conveyor's CLI)

| Command | Does | Refuses when |
| --- | --- | --- |
| `factory brief <slug>` | position, limits used, open decisions, complexity signals, last verdicts | — |
| `factory dispatch <station> <slug> [step] [--level L1-L4] [--brief <file>]` | runs one headless worker on its fixed model, validates its JSON, records the event with the level | the station's agent file names another model; a limit is used up |
| `factory gate <slug> <step>` | `step:packet`, the red check, `check:task`; prints the verdict lines | — |
| `factory commit <slug> <step>` | stages the declared files, commits with trailers, pushes, appends the event | the gate has not passed; a high-tier task has no PASS review; an unexpected path is staged |
| `factory stop <slug> <reason>` | writes `stop.md`; in autonomous mode opens or updates the draft PR | — |

From L2 up the manager passes a short `--brief` file (constraints, pitfalls, what went wrong last
time, the file to start from). The packet stays the worker's contract; the brief only steers.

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
| spec-write / spec-revise | `pipeline-spec-writer` | sonnet | edit `docs/features/<slug>/` only |
| spec-review ×2 | `spec-codebase-verifier`, `spec-cold-reader` | sonnet | read-only |
| tests | `pipeline-test-author` | sonnet | edit `e2e/` only |
| implement / fix | `pipeline-implementer` | sonnet | edit, Bash (guarded) |
| docs | new `pipeline-docs` (takes over the orchestrator's doc edits) | sonnet | edit `CLAUDE.md`, `Reference.md`, profile |
| risk-review, feature-review | `pipeline-risk-reviewer`, `pipeline-feature-reviewer` | sonnet | read-only |
| decompose | `pipeline-decomposer` | sonnet | write `docs/requirements/<goal>.md` only |
| story-write | `pipeline-story-author` | sonnet | write its slice's `story.md`, append to the two indexes |
| story-review, accept-review | `pipeline-story-reviewer`, `pipeline-acceptance-reviewer` | sonnet | read-only |
| accept-write | `pipeline-acceptance-author` | sonnet | write `e2e/<goal>-acceptance.spec.ts` and the acceptance document only |
| thermos-bugs, thermos-quality | the two thermo-nuclear reviewers | sonnet | read-only |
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
| A background command in this cloud session is stopped after 2 h | the conveyor is resumable from git and the manager session is per feature; the operator restarts it on exit code 4 (`time-slice ended`); `--until <stage>` runs a bounded slice |
| Guard hook must hold inside headless stations | project `.claude/settings.json` loads in `-p` sessions; step 1 proves it with a refused `git push origin develop` |
| No secrets, no `.env` | unchanged; the runner sets no environment variable for the site |
| Plan usage limits (Max plan: cost is not the limit, the usage window is) | the conveyor recognises a usage-limit answer, records it, waits for the window to reset and retries the same call; it is never counted as an attempt. `--max-turns` per station stops a worker that loops |
| One build at a time per `.next/` | one conveyor per worktree; the lock enforces it |

## Migration

1. **Toolbox first.** `scripts/factory/` with `brief`, `dispatch`, `gate`, `commit`, `stop`, reusing the
   gate scripts; JSON schemas for every station, and each agent's "Report" section aligned with its
   schema. **Prove the guard hook fires inside a headless station** with a refused command, run with
   your approval (an automated probe was rightly blocked by the permission classifier).
2. **`factory-orchestrator` agent**: the manager's definition, with the delegation levels, written from the rules of `run-this`,
   `spec-this`, `do-this` and `agentic-run`, minus everything the conveyor now enforces.
3. **Shadow run** on the next feature in interactive mode; compare events with what `log.md` would
   have recorded.
4. Autonomous host; then shrink `run-this` / `agentic-run` to launchers and update `CLAUDE.md`
   § Pipeline and the profile.

## Decisions

- **D1 — settled.** The orchestrator is Opus; it delegates and decides. The conveyor is code.
- **D2 — settled.** `events.jsonl` is committed per feature.
- **D3 — settled.** Workers run without permission prompts (`bypassPermissions`), each limited to its
  station's tool allowlist, with the guard hook as the backstop. Migration step 1 still proves the hook
  fires inside a headless worker before any worker runs this way; if it does not, the conveyor
  refuses to dispatch until it does.
- **D4 — settled.** Cost is not a constraint (Max plan). No dollar caps; usage-limit waits and turn
  caps instead.
- **D5 — settled: no.** Opus is the project manager. Planning, specs and reviews are delegated to
  Sonnet, supervised more or less closely by complexity (L1–L4). The tier rule committed earlier
  stands unchanged.
