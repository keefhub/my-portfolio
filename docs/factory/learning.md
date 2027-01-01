# Factory design — 3. Learning (the factory's brain)

Status: **decided** (2026-12-10). Builds on [1. The orchestrator](orchestrator.md) and
[2. Telemetry](telemetry.md). Parallel slices move to part 4: running work side by side multiplies
mistakes, so lessons come first.

## Purpose

Telemetry records what happened. Learning turns it into something the next worker acts on. It has
two halves:

- **Lessons**: what went wrong before, turned into the strongest form that stops it happening again.
- **System knowledge**: what is true about the codebase now, kept current and handed out by area.

And one rule for both: **a worker receives only the lessons and knowledge that match its Step**, so
learning more never means every worker reads more.

## Decisions taken (2026-12-10, by the owner)

| # | Decision |
| --- | --- |
| K1 | **Opus approves lessons.** A candidate lesson becomes active when the manager approves it; no human gate. Every approval is a `decision` event and is listed in the pull request for visibility. |
| K2 | **Mine the history.** A one-off pass over the existing 82 features proposes lessons and seeds the knowledge base, so future agents start from a base. (Events still start fresh, telemetry T1.) |
| K3 | **Learn after every feature, and whenever code changes enough to matter.** See Triggers. |
| K4 | **Split `CLAUDE.md` into domain files.** |

## Stores

```
docs/knowledge/
  <domain>.md            system knowledge of one area (tasks, publish, auth, …)
docs/lessons/
  L-0001-<short-name>.md one lesson per file
```

### A domain file

```markdown
---
domain: tasks
owns: ["src/lib/server/task*.ts", "src/app/api/admin/tasks/**", "src/app/components/admin/Task*.tsx", "e2e/*task*.spec.ts"]
verified_at: <commit>
---
# Tasks board

- A task has a finish date exactly when it is in the done column. [src: src/lib/server/taskStore.ts]
- The Singapore day comes only from `src/lib/admin/singaporeDay.ts`. [src: src/lib/admin/singaporeDay.ts]
```

- **Every fact names its source files.** That is what makes staleness checkable.
- `owns` decides which Steps receive the file: a Step whose manifest touches an owned path gets it.
- A domain file has a soft size limit (about 8 KB). Past it, the knowledge worker splits the domain.

Starting domains, taken from what `CLAUDE.md` holds today (the split may refine them): **public site
and kept reads**, **publish**, **auth and owner access**, **content lists** (profile, experience,
projects, certifications, tech stack), **blog**, **images**, **knowledge base** (notes, search, Ask,
study, usage), **tasks**, **reminders**, **database and migrations**, **settings**, **design system**,
**testing (Playwright and stand-ins)**.

### What stays in `CLAUDE.md`

Identity, commands, the six invariants, "Never violate", a **domain map** (domain → file → owned
paths) and pointers to the pipeline docs. The routes table moves: each route row goes to its domain,
and `CLAUDE.md` keeps only the two route families. Target: under 15 KB, from 79 KB today.
Sessions outside the pipeline read the map and open the domain file for the paths they touch.

### A lesson

```markdown
---
id: L-0007
status: active                 # candidate | active | retired
form: template-rule            # gate-check | template-rule | agent-rule | domain-note
applies_to:
  paths: ["e2e/**"]
  stations: ["tests"]
evidence: ["add-tasks-to-board log Task 4", "task-checklists log Task 2", "ev:r-20261211-…#14"]
approved: { by: opus, at: 2026-12-11, event: "ev:…" }
implemented_in: <commit>       # for gate-check, template-rule, agent-rule
---
Never assert an exact key set with `toEqual` on an object another feature can extend; assert the
keys this feature owns with `toMatchObject`.

Why: two later features added a key and broke earlier specs' assertions, blocking tasks twice.
```

The rule text is what a worker reads: at most five lines, an instruction, not a story.

## The ladder: every lesson goes as high as it can

| Rung | Form | Example | How it is applied |
| --- | --- | --- | --- |
| 1 (strongest) | **gate-check** | "a locked test that passes before the change" → the red check | code in `scripts/`; can no longer be forgotten |
| 2 | **template-rule** | the `toEqual` lesson above | a line in the spec or test template |
| 3 | **agent-rule** | "the implementer reports every file it read outside the manifest" | a line in one agent definition |
| 4 | **domain-note** | "a new child table of `tasks` needs `on delete cascade`" | in the packet when the Step touches the domain |

Rungs 1–3 change the factory itself. They are built through the normal task path (a Sonnet worker,
the gate, a review: a change to `scripts/` or `.claude/` is high tier), and the lesson links the commit.

## Stations

| Station | Model | When | Does |
| --- | --- | --- | --- |
| `retro` | Sonnet | after the feature review, before the feature is marked complete | reads the feature's events and reports; proposes candidate lessons (with evidence and rung), and names active lessons that were relevant but did not prevent a repeat |
| `knowledge` | Sonnet | at feature completion, and when a staleness check fires | updates the domain files from the diff; re-verifies facts whose sources changed; proposes a split when a file passes its limit |
| `mine` | Sonnet | once (K2) | see Mining the history |
| manager | **Opus** | after `retro` and `knowledge` | approves, rejects, merges or re-ranks candidates (K1); assigns rung-1–3 lessons as factory tasks; retires lessons |

## Triggers (K3)

1. **Every feature.** `retro` then `knowledge`, at completion. A feature with no failures, returns,
   revisions or blocking findings still runs `knowledge`; `retro` then only checks that active
   lessons held.
2. **Code that changed enough to matter.** `factory knowledge check` runs at the start of every
   factory run and every brief. For each domain it compares the files its facts cite against
   `verified_at`. **A changed cited file, a deleted cited file, or a new file under an owned path**
   marks the affected facts stale and dispatches `knowledge` for that domain before any worker uses
   it. This also catches changes made outside the pipeline (a hand fix, a `bugfix` run), because the
   check reads git, not the pipeline's events.
3. **After a stop.** The manager may run `retro` on the stopped feature, so the cause becomes a
   candidate even though the feature never completed.

## Retrieval

`step:packet` and `factory brief` add, for the Step at hand:

- the domain files whose `owns` match the Step's manifest;
- the active lessons whose `applies_to` matches the Step's paths **and** the receiving station,
  most specific first, **at most 8**;
- for the manager's brief only: the candidates awaiting approval and the lessons due for review.

A packet records which lesson ids it carried. That is what lets telemetry tell whether a lesson works.

## Does a lesson work?

Each lesson targets a kind of mistake (a finding class, a failure reason, a revision cause) in its
paths. Telemetry counts that mistake in Steps that carried the lesson, before and after activation.

| Signal | Manager's action |
| --- | --- |
| carried in 5 or more Steps and the mistake still recurs | move it up a rung, or rewrite it |
| not carried in any Step for 20 features | retire it as dead |
| contradicted by a newer lesson or a changed invariant | retire it, linking the replacement |

The thresholds (5, 20, 8 per packet, 8 KB per domain) are starting values; the metrics report shows
the data to tune them.

## Mining the history (K2)

A one-off run, before the first factory feature:

1. **Seed the knowledge base.** A `knowledge` worker splits `CLAUDE.md` (and the relevant parts of
   `Reference.md` and the profile) into the domain files, with sources for each fact. A second Sonnet
   worker checks coverage: every rule of the old text is in exactly one domain file or the slim
   `CLAUDE.md`, and nothing contradicts. The manager reviews the result.
2. **Mine lessons, one goal at a time** (8 goals with intent files, plus the features before them).
   A `mine` worker per goal reads that goal's `log.md` files (Findings, Attempts, Auto-revisions,
   feature reviews) and spec Decisions (1,632 `[auto]` decisions across all specs) and proposes
   candidates with evidence. Patterns already known: the 106 edge-case notes, the vacuous tests and
   tests that passed before the change, the exact-key `toEqual` breakages, spec defects found by the
   test author.
3. **The manager dedupes and approves** across goals, picks each lesson's rung, and queues rung-1–3
   lessons as factory tasks.
4. **Audit the drift found so far** (the missing `CLAUDE.md § Layout` and `§ Domain facts`, the
   "seven settings", the garbled `agentic-run` rule): fixed as part of the split.

Mined lessons carry evidence of the form `<feature> log Task <n>`, since old features have no events.

## Telemetry additions

- `station` gains `retro`, `knowledge`, `mine`.
- `decision.kind` gains `lesson-approve`, `lesson-reject`, `lesson-retire`, `lesson-promote`.
- A `dispatch` event gains `lessons` (the ids its packet carried) and `domains` (the files it carried).
- New metric: **lesson effectiveness** (repeat rate of each lesson's target mistake, before and after).

## Migration

1. Domain-file format, the `knowledge check` command and the retrieval in `step:packet`.
2. Mining run: split `CLAUDE.md`, then mine lessons per goal; the manager approves.
3. `retro` and `knowledge` stations at feature completion.
4. Lesson effectiveness in the metrics, once three features have run with lessons.

## Open

Nothing. **Q-K3 settled (2026-12-10):** "meaningful enough to update" means a change to a file a fact
cites, or a new file under a domain's owned paths; tests-only and docs-only changes do not trigger it.
Kept for now; revisit with the metrics.
