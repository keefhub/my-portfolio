# Factory design — 7. Intake and the queue

Status: **decided** (2026-12-11), with one open point (I1) for the build plan.

## Purpose

Today a feature exists only in a chat with the owner, so nothing can start the factory without the owner in the
loop. This part gives every piece of work one stored place, one path from idea to pull request, and the rules
for what runs next, so that a run can be started by hand or by a trigger.

## Decisions taken (2026-12-11, by the owner)

| # | Decision |
| --- | --- |
| Q1 | The queue lives in **GitHub Issues**: one issue per item, its stage and lane as labels. |
| Q2 | **Critical** means the production site is broken (down, wrong, or showing the wrong content) or there is a security or data problem (a leak, an exposed secret, data lost or corrupted). Nothing else jumps the queue. |
| Q3 | Critical work **runs alongside** a running feature, on its own branch. The feature is not paused. |
| Q4 | A run starts **when an item becomes ready** and a slot is free; a daily sweep picks up anything missed. The owner can also start one by hand. |
| Q5 | The **Opus manager sizes** every item. |
| Q6 | At most **2 unmerged factory pull requests**; at 2, normal work waits. The limit is a setting and may grow. |

## Where work comes from

| Source | Becomes an issue by | Needs the owner? |
| --- | --- | --- |
| The owner's idea (chat, phone, a one-line note) | the owner, or Claude when asked in chat | yes: vetting |
| An intent for a hands-off goal | `/agentic-intent` | yes: the interview |
| An escape found after merge | `deployed.yml` (part 6), label `factory-escape` | no |
| A chore the factory found (a doubtful test, a stale doc) | the manager, as a proposal | yes: approval |

## Stages (labels)

One `stage:` label at a time; the manager moves it, except where marked.

| Label | Meaning | Who moves it on |
| --- | --- | --- |
| `stage:idea` | Raw idea, not yet a story | the owner, through `/help-discover-this` |
| `stage:vetted` | `story.md` (or the intent's stories) committed; issue links it | the manager, after the readiness checklist (part 5, rung 0) |
| `stage:ready` | Sized and queued | the trigger, when a slot is free |
| `stage:running` | A run owns it; the issue links the branch | the conveyor, at the pull request |
| `stage:pr` | Pull request open, waiting for the owner | GitHub, at merge (closes the issue) |
| `stage:blocked` | A stop no rule settles; the issue holds the question | the owner, by answering |

A story that fails the readiness checklist goes back to `stage:idea` with the gaps listed. The factory never
vets a story by itself and never starts an item in `stage:idea` or `stage:blocked`.

## Sizing

At `stage:vetted` the manager reads the story and records on the issue, as a comment and as labels:

- `size:S|M|L` — S is one task, M a handful, L a fork-join feature (part 4).
- `level:L1..L4` — how much is delegated (part 1).
- `mode:interactive|autonomous` — autonomous only when an intent file's pre-approved decisions cover it.
- `lane:normal|critical`.

An item too large for one pull request is split into several issues, ordered, each sized on its own.

## Lanes and order

- **Normal lane**: one item runs at a time, first in first out by when it became ready. The owner reorders by
  setting `priority:high` on an issue; nothing else changes the order.
- **Critical lane**: an item that meets Q2. The manager may classify an escape as critical from the evidence
  (the failing smoke check, the probe, the issue) and says why on the issue; the owner can remove the label. A
  critical item starts at once on its own branch beside any running feature (Q3), may go over the
  pull-request limit (Q6), and is a bugfix: L1 or L2, a reproducing test first, the full gate.
- At most one critical run at a time; a second critical item waits for it.

## Starting a run

- **By hand**: the owner says "run next" or names an issue; the session runs it as the manager.
- **On ready**: when an item reaches `stage:ready`, it starts if its lane has a free slot and the pull-request
  limit allows it.
- **Daily sweep**: once a day the manager checks the queue, starts what is startable, and reports stuck items
  (blocked for over 3 days, a pull request open for over 7).

The trigger never vets, never answers a blocked question, never merges and never changes a label the owner set.

## Open point for the build plan

**I1. How "on ready" reaches a Claude session.** GitHub cannot wake a Claude cloud session directly. Two ways:
(a) a scheduled Claude task every hour (the shortest interval) checks the queue: no new secret or workflow, up to
an hour's delay; (b) a GitHub Actions workflow on the label event runs Claude Code with an owner-set token: starts
at once, but adds a workflow (an entry in `docs/approved-dependencies.json`) and a secret. Decide in part 8.

## What this changes in earlier parts

- Part 1: the manager's inputs are issues, not chat; its stop questions are posted on the issue (`stage:blocked`).
- Part 2: each issue's stage changes are telemetry events (`intake`, `sized`, `started`, `blocked`).
- Part 6: an escape issue enters this queue; the 3-hourly healer becomes the critical lane's trigger.
- CLAUDE.md's implementation-order table becomes a view generated from the queue, not edited by hand.
