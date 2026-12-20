# Factory design — 2. Telemetry

Status: **decided** (2026-12-10). Builds on [1. The orchestrator](orchestrator.md).

## Purpose

Every later decision about the factory is made on data: whether the manager sized work right,
which checks earn their cost, where defects slip through, how much the Opus/Sonnet/Haiku split
saves. Today that data is free text in `log.md` and can only be counted by hand.

## Decisions taken (2026-12-10, by the owner)

| # | Decision |
| --- | --- |
| T1 | **Start fresh.** Events begin with the first factory run. The 82 existing `log.md` files stay as they are, read-only, and are never parsed into events. |
| T2 | **`log.md` is generated.** It stays committed for people and reviewers, rendered from `events.jsonl` by the conveyor, never hand-written. |
| T3 | **Metrics are seen in three places:** a CLI report, a section in each pull request, and a committed `docs/factory/metrics.md`. |
| T4 | **Session id only.** An event keeps the worker's session id; transcripts are not copied or committed. |

## Files

| File | Holds | Committed |
| --- | --- | --- |
| `docs/features/<slug>/events.jsonl` | every event of that feature, append-only | yes, with each conveyor commit |
| `docs/requirements/<goal>-events.jsonl` | goal-level events (discover, accept, pull request) | yes |
| `docs/features/<slug>/log.md` | rendered from the feature's events (T2) | yes, re-rendered on each conveyor commit |
| `docs/factory/metrics.md` | rendered across all events (T3) | yes, at each feature's completion |
| `docs/features/<slug>/PROGRESS.md` | rendered position, for people | no (git-ignored, as today) |
| `.run-logs/<slug>/` | gate output, packets, briefs, reports | no (as today) |

**Write path.** The conveyor appends each event to the feature's `events.jsonl` as it happens and
stages the file with the next conveyor commit (`factory commit`, a spec commit, or `factory stop`,
which commits pending events as `chore(<slug>): record events`). A commit is itself not an event:
git and its `Factory-*` trailers already record it, and the renderers read both.

Old features have no `events.jsonl`; every renderer skips them.

## The event

One JSON object per line, validated against `scripts/factory/schemas/event.json` before it is
written. A malformed event is a conveyor bug: the write fails loudly and the run stops.

```json
{
  "v": 1,
  "ts": "2026-12-11T03:14:07Z",
  "run": "r-20261211-0314-a1b2",
  "goal": "task-board",
  "feature": "recurring-tasks",
  "step": 3,
  "type": "dispatch",
  "station": "implement",
  "attempt": 1,
  "level": "L2",
  "model": "claude-sonnet-5-5",
  "session": "0a3b2141-2788-4fcb-bfc6-aad2e70a189c",
  "outcome": "done",
  "ms": { "wall": 412000, "api": 298000 },
  "tokens": { "in": 1830, "out": 21400, "cache_read": 905000, "cache_write": 61000 },
  "files": ["src/lib/server/taskStore.ts"],
  "decisions": ["kept the copy in the move transaction"],
  "deviations": [],
  "findings": [],
  "refs": { "packet": ".run-logs/recurring-tasks/step-3.md", "brief": ".run-logs/recurring-tasks/brief-3.md" }
}
```

Fields not relevant to a type are omitted, never filled with placeholders.

A `spec-revise` dispatch always carries why the spec was revised in `detail`, as `reason=<R>`: `review`, `lint`, `ruling`, `blocked[:<step>]` or `thermos-fix[:<id>]` (`dispatch --reason`, required for that station; docs/factory/conveyor.md § dispatch). Events written before 2026-12-17 have none; the after-action review counts them as "none recorded". A dispatch whose report is `BLOCKED` or `FAIL` also carries the worker's own reason as `why=<first line of its summary, at most 160 characters>`, last in `detail`; a reason that looks like an environment value, a secret or a path outside the repo is left out (`eventWhy` in `scripts/factory/stop.ts`). The after-action review lists each blocked worker with it. The after-action review (`review-run`) adds two tables from the events: **Cost by station** (calls, input tokens = fresh + cache read + cache write, output tokens, summed over the goal's slices, largest input first) and **Why the specs were revised** (per slice, the count of each reason).

### Event types

| `type` | Written by | When | Type-specific fields |
| --- | --- | --- | --- |
| `dispatch` | `factory dispatch` | a worker returned a valid answer | `station`, `level`, `model`, `session`, `outcome`, `ms`, `tokens`, `files`, `decisions`, `deviations`, `findings` |
| `fault` | `factory dispatch` | a worker's answer was invalid, timed out or hit its turn cap | `station`, `model`, `session`, `reason` (`invalid-answer`, `timeout`, `turn-cap`) |
| `wait` | `factory dispatch` | a usage limit was hit; written when the wait ends | `model`, `ms.wall` (time waited) |
| `gate` | `factory gate` | each gate run | `outcome` (`pass`, `fail`), `tier`, `tier_reasons`, `red_check` (`pass`, `fail`, `skipped`), `warn` (count), `fail_lines` (count) |
| `decision` | `factory decide` | the manager records a judgement | `kind` (below), `choice`, `reason` (one line) |
| `stop` | `factory stop` | a run stops | `condition`, `mode` (`interactive`, `autonomous`), `resolution` (`asked`, `approved-by-intent`, `draft-pr`) |
| `manager` | the conveyor, autonomous mode only | the manager session ends | `model`, `session`, `ms`, `tokens` |

`decision.kind` is one of: `size` (level chosen for a piece of work), `accept`, `return` (work sent back
with a brief), `split` (work divided), `extra-review`, `revise-spec`, `warn-cleared`, `escalate`, and for lessons
([3. Learning](learning.md)) `lesson-approve`, `lesson-reject`, `lesson-retire`, `lesson-promote`.
A `dispatch` event also lists the `lessons` and `domains` its packet carried.

### Fixed vocabularies

| Field | Values |
| --- | --- |
| `station` | `spec-write`, `spec-revise`, `spec-review-codebase`, `spec-review-cold`, `spec-apply`, `tests`, `implement`, `fix`, `docs`, `risk-review`, `feature-review`, `search`, `discover`, `accept`, `retro`, `knowledge`, `mine` |
| `outcome` (dispatch) | `done`, `blocked`, `failed`, `pass`, `fail` |
| `level` | `L1`, `L2`, `L3`, `L4` |
| `finding.class` | `regression`, `conformance`, `edge-case`, `test-gap`, `vacuous-test`, `spec-defect`, `doc`, `a11y`, `ux`, `flaky`, `security`, `nit` (the classes seen in the existing logs, merged where they meant the same thing) |
| `finding.severity` | `blocking`, `note` |
| `finding.disposition` | `fixed`, `logged`, `deferred` |

A finding also carries `file`, `line` and `summary` (one line).

## What the event can and cannot measure

- **Workers and the autonomous manager are measured exactly.** The headless answer carries model,
  tokens, wall and API time.
- **The interactive manager is not.** When the manager is this chat session, its own token use is not
  visible to the conveyor. Its decisions are still recorded (`decision` events); its tokens are
  reported as "not measured" rather than estimated.
- **No dollar figures.** On the Max plan the notional cost in the answer is not what you pay, so it is
  not stored (orchestrator D4). Tokens by model are the cost measure.

## Metrics

Computed by `npm run factory -- metrics [--feature <slug> | --goal <slug> | --since <date>]`.

| Metric | Definition | Answers |
| --- | --- | --- |
| **First-pass yield** per station | dispatches whose first answer was accepted (no `fix`, no `return`, no retry) ÷ dispatches | which stations do work right first time |
| **Clean-task rate** | tasks committed on attempt 1 with no fix, no return and no spec revision ÷ tasks | the factory's overall yield |
| **Sizing misses** | L1/L2 tasks that needed a fix, return, retry or revision (under-managed); L3/L4 tasks that passed clean with no `return` (possibly over-managed) | is the manager sizing work right |
| **Review yield** | per review station: blocking findings ÷ reviews; reviews that changed code ÷ reviews | does each review earn its run |
| **Red-check catches** | gates with `red_check: fail` ÷ gates with tests | how often tests that prove nothing are caught before review |
| **Escapes** | blocking findings of the feature review on a file a low-tier task changed; later `fix(<slug>)` commits after the feature completed | what the per-task checks let through |
| **Cycle time** | feature: first event to the `mark implementation complete` commit; task: first `dispatch` to its commit. Split into worker time, gate time and usage-limit waits | where the time goes |
| **Token use by model** | tokens per feature for Opus, Sonnet, Haiku | whether delegation is saving tokens |
| **Faults** | `fault` events by station and reason | flaky stations, schemas that are too strict |
| **Stops** | `stop` events by condition and resolution | what still needs a human |

## Rendered views

**`log.md` (T2).** The same entry shape as today per task (Summary, Decisions, Deviations, Files
changed, Tests, Attempts, Auto-revisions, Gate, Tier, Review, Findings) and the same `Completion` entry,
so the reviewers and the pull request body keep reading it unchanged. Every field is filled from typed
event fields, so it cannot drift into prose. The `Summary` line is the implementer's `summary` field.

**Pull request section (T3).** Per feature: clean-task rate, sizing misses, review yield, red-check
catches, cycle time with waits, tokens by model. Six lines, no charts.

**`docs/factory/metrics.md` (T3).** All features with events: the metrics table per feature, then
totals and the trend of the last five features. Re-rendered and committed at each feature's
completion. Because it is generated, a merge conflict in it is resolved by rendering it again.

**CLI report (T3).** The same tables as `metrics.md`, filtered by the flags above.

## How the manager uses past events

`factory brief <slug>` reads every earlier feature's events and adds to the complexity signals:

- for each path the coming Step's manifest names, the earlier blocking findings, returns, retries
  and revisions that touched it;
- the current sizing-miss rate per level, so the manager can see if it has been under-managing.

## Migration

1. `schemas/event.json` and the write path in the conveyor (part of orchestrator migration step 1).
2. The `log.md` renderer, checked against the hand-written entries of the shadow-run feature.
3. `factory metrics`, the pull request section and `metrics.md`.
4. The brief's history signals, once there are events from at least three features.

## Open

Nothing. Anything found while building that these decisions do not settle comes back to the owner.
