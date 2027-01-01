---
name: spec-this
description: "Turn ONE feature story into a ready-to-implement specification (docs/features/<slug>/spec.md and impact.md), with this chat session as the orchestrator: it hands the path of story.md to a spec-writer subagent, dispatches two read-only reviewers once, hands their reports back to the writer, and commits the result. The orchestrator passes paths and never reads the story or the spec. The writer decides open questions itself and records them as [auto]; the user is asked only when the story cannot be specified. Use for feature analysis, specification creation, or revising a spec. Processes exactly one feature per invocation."
---

# /spec-this

Produces `docs/features/<slug>/spec.md` and `impact.md` from `docs/features/<slug>/story.md`. Section 8 of `spec.md` is the implementation plan that [`/do-this`](../do-this/SKILL.md) executes.

Steps 2 to 5 below are also the spec stage of the [`factory-orchestrator`](../../agents/factory-orchestrator.md) agent, which follows them as written when `spec.md` is missing, so they stay self-contained.

**This session is the orchestrator.** It does not read `story.md` or write the spec. It dispatches the workers through the conveyor (`npm run factory -- dispatch <station> <slug>`; every worker is Sonnet, fixed in `scripts/factory/stations.ts`), passes each one paths, and reads only their short reports. The procedure the writer follows (the BA and SA roles, the phases, the gates, and how it decides instead of asking) is in [`references/writer.md`](references/writer.md); the orchestrator does not need to load it.

## Usage

```
/spec-this export-report-as-csv            # docs/features/export-report-as-csv/story.md
/spec-this export-report-as-csv revise     # record a ruling, or re-review a spec edited by hand
/spec-this                                 # infer the slug from the conversation; ask if ambiguous
```

One feature per invocation. Several features: run it once per feature, in order.

## Workers

| Agent | Does | Is given |
| --- | --- | --- |
| `pipeline-spec-writer` | The five-part spec (Scenarios, Decisions, Contract, Test rows, Steps), `impact.md`, the spec lint, and applying review findings | the story path and a mode |
| `spec-codebase-verifier`, `spec-cold-reader` | The independent review, read-only, once | the packet paths and hashes |

`npm run check:spec` does the id and coverage bookkeeping. [`/enhance-this-spec`](../enhance-this-spec/SKILL.md) runs the same two reviewers, for up to two rounds, when you ask for a deeper review by hand.

## Procedure

### 1. Check the inputs

`ls docs/features/<slug>`. No `story.md`: stop and offer `/help-discover-this <slug>`; never write a story here. If the current branch is `develop`, `main` or `master`, create `feat/<slug>` and work there. If `spec.md` already exists and this is not a revision, the feature is already specified: say so and go on to `/do-this`; never overwrite it silently.

The writer looks facts up with `git ls-files`, `git grep`, `Grep` and by opening files; this repo has no codebase index, so every fact is read from the tree or from git.

### 2. Write

`npm run factory -- dispatch spec-write <slug>` (the conveyor's station for `pipeline-spec-writer`; it passes the story path and the mode, validates the report and logs the dispatch). Its report is `.run-logs/<slug>/reports/spec-write-feature-a1.json`; exit 1 `station-fault` is retried once by the conveyor, then stops this stage.

Read its report:

- `STATUS: BLOCKED` → one of the writer's stop conditions holds. The orchestrator decides its `Blocked on:` line itself ([docs/factory/stop-routing.md](../../../docs/factory/stop-routing.md): the simple way for this app, within intent §4, nothing that needs a secret or an unapproved dependency). It writes the ruling to `.run-logs/<slug>/briefs/ruling.md` and runs `npm run factory -- dispatch spec-revise <slug> --reason ruling --brief .run-logs/<slug>/briefs/ruling.md`. This stage asks the user nothing.
- `Counts:` 2 or fewer scenarios and 2 or fewer Steps, with no new stored shape in the Contract → skip to step 5. A spec that small gets no review.
- `SPEC-LINT:` not `PASS` → write `Ruling: clear the spec lint` and the lint lines quoted to `.run-logs/<slug>/briefs/lint-ruling.md` and run `npm run factory -- dispatch spec-revise <slug> --reason lint --brief .run-logs/<slug>/briefs/lint-ruling.md`. Still failing: carry on and name the lines in the report; the reviewers will see them.

### 3. Review, once

No script checks `impact.md`; the verifier checks every path, `file:line` citation, symbol and caller itself.

Freeze the packet: `sha256sum` of `spec.md`, `impact.md`, `story.md` and the standing context, plus the spec's `Version` and `Date` (`head -n 12 spec.md`). Write the frozen packet's paths, hashes and version to `.run-logs/<slug>/briefs/review-packet.md`, then run `npm run factory -- dispatch spec-verify <slug> --brief .run-logs/<slug>/briefs/review-packet.md` and `npm run factory -- dispatch spec-cold-read <slug> --brief .run-logs/<slug>/briefs/review-packet.md`, one after the other (the conveyor runs one worker at a time). Each reviewer sees only the packet (no writer reasoning, no cross-visibility; see [`../enhance-this-spec/SKILL.md`](../enhance-this-spec/SKILL.md) § Round procedure steps 2 and 3); reject a report that echoes the wrong hashes. The reports are `.run-logs/<slug>/reports/spec-verify-feature-a1.json` and `spec-cold-read-feature-a1.json`. Do not reconcile them yourself: that needs the spec in context, and the writer already has it.

### 4. Apply

Write the two report paths to `.run-logs/<slug>/briefs/review-reports.md` and run `npm run factory -- dispatch spec-revise <slug> --reason review --brief .run-logs/<slug>/briefs/review-reports.md` (a fresh `pipeline-spec-writer` in revise mode).

There is no second round. What the review did not settle, the writer settles and records as `[auto]`.

### 5. Commit

`git add docs/features/<slug>/spec.md docs/features/<slug>/impact.md` (explicit paths; `impact.md` only if it exists) and commit as `docs(<slug>): add the spec and impact analysis`, or `docs(<slug>): revise the spec` for a revision.

## Revision

`/spec-this <slug> revise`. Write `Ruling:` and the user's answer, quoted, to `.run-logs/<slug>/briefs/ruling.md` and run `npm run factory -- dispatch spec-revise <slug> --reason ruling --brief .run-logs/<slug>/briefs/ruling.md`; the writer records it as a `[human]` Decision. For a spec the user edited by hand, run steps 3 and 4 over it instead. Commit as in step 5. Steps that are already committed are never renumbered. (The `factory-orchestrator` dispatches `spec-revise` itself when a task is blocked; that path does not come through here.)

## Report

To the user, in a few lines: the two paths, the lint result and word count, the counts, each `[auto]` decision in one line (they are the user's to audit, not to approve), any lint line still failing, and what comes next (`/do-this <slug>`).
