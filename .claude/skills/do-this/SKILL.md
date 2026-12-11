---
name: do-this
description: "Build a feature from docs/features/<slug>/spec.md (Section 8), task by task, on the conveyor (`npm run factory`): the session dispatches the `factory-orchestrator` agent, which is the whole build procedure (setup, each task end to end, then the build, the feature's own e2e spec and one feature review). The run is autonomous: a blocked task is resolved by an automatic spec revision, and a stop ends in a draft pull request. Use when asked to run, execute or implement a feature's spec. State is on disk (commit trailers, events.jsonl), so a dead session resumes with the same command. Does not write specs (see spec-this)."
---

# /do-this

Build one feature from Section 8 of `docs/features/<slug>/spec.md`. Each `### Step N` block is one task. The procedure is the [`factory-orchestrator`](../../agents/factory-orchestrator.md) agent's, on the conveyor ([`docs/factory/conveyor.md`](../../../docs/factory/conveyor.md)); this file only starts it and relays what it reports. This session never writes code or tests, never reads the spec, a packet or a diff, and passes paths only.

## Usage

```
/do-this <slug>            # build every task not yet committed, then Completion
/do-this <slug> local      # the same, but never push and never open a pull request
/do-this <slug> restart    # a fresh start: committed steps stay, the unfinished step's work and .run-logs/<slug>/ are discarded
```

The run goes on, without asking, until the feature is complete or a stop. If the session dies, run the same command.

## Run

1. `docs/features/<slug>/spec.md` must exist, else offer `/spec-this`. If it has no Section 8 (`grep -c '^## 8' docs/features/<slug>/spec.md` is 0) it is thin: see **Thin specs**.
2. Dispatch the agent with the slug and the flags, nothing else:

   ```
   Agent(subagent_type: "factory-orchestrator", prompt: "Slug: <slug> [local] [restart]")
   ```

   Its setup (branch, tree, environment), spec stage, per-task `npm run factory -- step`, spec revisions on `BLOCKED`, Completion and stops are in its file; do not repeat them here.
3. Read its report (`STATUS`, steps done, auto-revisions, the stop token and detail path, the pull request, manual checks pending).

## Docs

Workers cannot edit `CLAUDE.md`, `Reference.md` or the profile. After the agent reports `DONE`, when the feature changed what they describe (a route, module or layout path, a persisted key, a runtime dependency, a documented component or token), this session updates the named section from `## Decisions and deviations` of `docs/features/<slug>/log.md` (`awk '/^## /{p=($0=="## Decisions and deviations")} p' docs/features/<slug>/log.md`), commits those paths as `docs(<slug>): update the docs`, and pushes unless `local`.

## Report

Tasks and commits, every auto-revision and what it decided, the feature review verdict, the e2e result, and every **manual check still pending** by `E2E-` id; those were never run and must not be reported as passed. Add the decisions that `[auto]` tags in the spec made (`grep -c '\[auto\]' docs/features/<slug>/spec.md`).

## A stop (`STATUS: STOPPED`)

The stop's reasons are listed in [docs/factory/conveyor.md § Stops](../../../docs/factory/conveyor.md) and the agent file; each ends in a draft pull request (none when `local`). Ask the user: say which task, what was observed (quote the stop's detail, `.run-logs/<slug>/stop.md`) and the options with your recommendation. When the answer changes what is built, send it through `/spec-this <slug> revise` before resuming, so it is in the spec the workers read; then `/do-this <slug>` again.

## Thin specs

A thin spec has no Section 8, so there is no packet and no conveyor run. It is short by definition: dispatch `pipeline-implementer` (`model: "sonnet"`) once per item of its **Implementation order** list with the path of `spec.md` and the item's number, run `npm run -s verify -- npm run typecheck` and the same for `lint`, `build` and `test` yourself (read each digest, not its log), commit by explicit path, skip the risk review, then run `npm run factory -- dispatch feature-review <slug>` and finish as the agent's Completion does (steps 2 to 5 of its file's Completion section).
