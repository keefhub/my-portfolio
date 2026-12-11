---
name: do-this
description: "Build a feature from docs/features/<slug>/spec.md (Section 8), task by task, on the conveyor (`npm run factory`): the session dispatches the `factory-orchestrator` agent, which runs each task end to end (test author, red check, implementer, mechanical gate, one fix, risk review for a high-tier task, commit), then the build, the feature's own e2e spec and one feature review. The run is autonomous: a blocked task is resolved by an automatic spec revision, and a stop ends in a draft pull request. Use when asked to run, execute or implement a feature's spec. State is on disk (commit trailers, events.jsonl), so a dead session resumes with the same command. Does not write specs (see spec-this)."
---

# /do-this

Build one feature from Section 8 of `docs/features/<slug>/spec.md`. Each `### Step N` block is one task (Task N = Step N). The work is done by the conveyor ([`docs/factory/conveyor.md`](../../../docs/factory/conveyor.md)), driven by the [`factory-orchestrator`](../../agents/factory-orchestrator.md) agent. This session never writes code or tests, never reads the spec, a packet or a diff, and passes paths only.

## Usage

```
/do-this <slug>            # build every task not yet committed, then Completion
/do-this <slug> restart    # forget the run's scratch state (.run-logs/<slug>/) and begin at Task 1; commits stay
```

The run goes on, without asking, until the feature is complete or a stop condition holds. If the session dies, run the same command.

## Enforced by the conveyor

Per task the conveyor runs, in order and in code: the test author, the red check (the new tests must fail before any code), the implementer, the mechanical gate (`check:task`), one fix on a gate failure, the risk review when the tier is high, and the commit (explicit paths, `Factory-*` trailers). It owns the attempt count (a task fails after two attempts), locked tests, the tier rule, the file manifest and the commit refusals. None of that is repeated here; read [docs/factory/conveyor.md](../../../docs/factory/conveyor.md) when something is refused. Dispatches are `npm run factory -- dispatch <station> <slug> [step]`, one at a time.

## Setup (once per run)

1. **Branch and tree.** Not `develop`, `main` or `master`: if it is, `git checkout -b feat/<slug>`. `git status --short` shows no tracked file modified, apart from [`.claude/repo-profile.md`](../../repo-profile.md) § Known-dirty paths. Other dirt: stop and list it.
2. **Environment.** `npm ci` has run and Playwright's Chromium is available. Run `npx next typegen` if typecheck needs generated Next types.
3. **Spec.** `docs/features/<slug>/spec.md` exists, else stop and offer `/spec-this`. A spec with no Section 8 is thin: see **Thin specs**.
4. **Where it stands.** `npm run factory -- brief <slug>`: steps done and total (from the `Factory-Step` commit trailers, so a resumed run needs no state file), the current step, the last gate, any open stop. With `restart`, delete `.run-logs/<slug>/` first and say so. An open stop from an earlier run is removed only when the user has fixed its cause.

## Run

Dispatch the agent with the slug and nothing else:

```
Agent(subagent_type: "factory-orchestrator", prompt: "Slug: <slug>")      # add "local" to skip pushing
```

If this session is itself running as `factory-orchestrator`, do not dispatch: follow that agent's procedure here.

The agent runs `npm run factory -- step <slug> <N>` for each task. On `BLOCKED` (the spec is silent or wrong on something a worker may not decide) it has the spec writer revise the spec (`[auto]`), at most twice per feature, and runs the task again; this is not a failed attempt and not a question for the user. On `FAIL` or any other stop below it runs `npm run factory -- stop <slug> <reason> --pr`, which writes the stop, pushes and opens or updates the draft pull request into `develop`. After the last task it runs Completion.

## Completion

Done by the agent, in this order: the build and the feature's own spec only (never the full suite; `.claude/repo-profile.md` § Verification commands), one fix if it fails; `close`; the feature review (`dispatch feature-review`), one fix and one re-review if it fails; `log` (renders `log.md` from `events.jsonl`); the `docs(<slug>): mark implementation complete` commit and push.

**Docs.** Workers cannot edit `CLAUDE.md`, `Reference.md` or the profile. When the feature changed what they describe (a route, module or layout path, a persisted key, a runtime dependency, a documented component or token), this session updates the named section after the agent reports `DONE`, from the steps' `Decisions:` lines in `log.md`, and commits those paths as `docs(<slug>): update the docs`, then pushes.

## Report

From the agent's report: tasks and commits, every auto-revision and what it decided, the feature review verdict, the e2e result, and every **manual check still pending** by `E2E-` id. Those were never run and must not be reported as passed. Add the decisions that `[auto]` tags in the spec made (`grep -c '\[auto\]' docs/features/<slug>/spec.md`).

## Stop conditions

These are the only reasons to stop and ask the user (the agent's `STATUS: STOPPED`, with a draft pull request):

- a task failed twice;
- two auto-revisions are used, or the spec writer reported `BLOCKED` (the story conflicts with a standing rule, needs a new dependency or secret, is ambiguous about stored data or permissions, or lacks a scenario);
- the Completion run still fails after one fix, or the feature review failed twice;
- the tree is dirty with files no task owns, or the state on disk disagrees with `git log`.

Say which task, what was observed (quote the stop's detail) and the options with your recommendation. When the user's answer changes what is built, send it through `/spec-this <slug> revise` before resuming, so it is in the spec the workers read.

## Thin specs

A thin spec has no Section 8, so there is no packet and no conveyor run. It is short by definition: dispatch `pipeline-implementer` (`model: "sonnet"`) once per item of its **Implementation order** list with the path of `spec.md` and the item's number, run `npm run -s verify -- npm run typecheck` and the same for `lint`, `build` and `test` yourself (read each digest, not its log), commit by explicit path, skip the risk review, then run `npm run factory -- dispatch feature-review <slug>` and Completion's last steps as usual.
