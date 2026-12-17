---
name: agentic-run
description: "Run the stories that /agentic-discover wrote, from spec to one pull request, with nobody answering questions: every slice is specced (/spec-this) and built (/do-this) in order on one feature branch, the intent file's pre-approved decisions answer the stops that would normally ask the user, a stop nothing pre-approves ends in a draft pull request carrying the failure digest and what is left, the intent's definition of done is checked at the end (/agentic-accept), and one pull request into develop is opened with a section per slice. Never merges. Resumes from what is on disk when run again. Use when asked to run, build or continue an autonomous goal after /agentic-discover, including in a cloud session."
---

# /agentic-run

The autonomous counterpart of [`/run-this`](../run-this/SKILL.md). It reuses `/spec-this` and `/do-this` unchanged, one slice after another on **one feature branch**, and differs from `/run-this` in four ways: it takes its slices from the decomposition, it never asks the user (a stop becomes a draft pull request), it checks the intent's definition of done after the last slice, and it runs the thermos review before the pull request. [`/ship-this`](../ship-this/SKILL.md) is the usual way in.

```
/agentic-run <slug>            # <slug> = the intent file's slug; run, or resume, every runnable slice in order
/agentic-run <slug> local      # the same, but never push and never open a pull request
```

```
docs/requirements/<slug>.md  (Run order)
  -> design stage                             one design for the whole goal, reviewed; npm run factory -- design <slug>
  -> per slice: /spec-this -> /do-this        one branch, commits grouped by slice; each spec and gate held to the design
  -> design complete                          every file the design adds exists, its boundary tests pass
  -> /agentic-accept <slug>                   the intent's definition of done, once
  -> thermos stage                            bugs/security + code-quality review of the branch; blocking findings fixed
  -> one pull request into develop            ready if all green, draft if anything stopped
```

## Hard rules

1. **Never ask the user.** There may be nobody to answer. A stop is resolved by the intent's pre-approved decisions (step 3 below) or ends the run in a draft pull request.
2. **One branch, one pull request.** No per-slice branches, no stacked pull requests, no waiting for a merge between slices. The branch is a feature branch; on `develop`, `main` or `master`, create `feat/<slug>` first.
3. **Pre-approved decisions are the whole safety boundary.** Only what intent §4 lists may be treated as a `[human]` ruling. Nothing else is ever approved on the user's behalf: no new dependency, environment variable name, external service or guessed choice beyond it.
4. **Never write a secret.** Environment variable values, keys and tokens are the user's; intent §7 lists them as human-only. Never read or edit `.env`, and never set an environment variable or a secret anywhere.
5. **Never merge, approve or close a pull request.** Never force push, to any branch. Never `git add -A`, `.` or `commit -a`.
6. **This session orchestrates the slices; the build stage is the `factory-orchestrator` agent's.** It reads no story, spec, packet or source file; it hands paths and slugs. The acceptance, thermos and pull request stages stay in this session.
7. **Do not stop to report progress, confirm a stage or ask whether to continue.**

## Before the first stage

1. Branch as in rule 2. `docs/requirements/<slug>-intent.md` must exist with `Status: ready`, and `docs/requirements/<slug>.md` must exist. If not: stop and offer `/agentic-intent <slug>` or `/agentic-discover <slug>`.
2. `node_modules` is installed (`npm ci`) and Playwright's Chromium is available. If not, run `npm ci` once; if that fails, stop (step 3, with nothing built yet).
3. `git status --short`: only files this run produced are acceptable. Any other dirty tracked file: stop and list it.
4. **The runnable list** is `Run order` in the decomposition: slices with status `written`, in order. A slice still marked `pending` whose `docs/features/<slice>/story.md` exists was written by a discover that did not update its status: set it to `written` in the same commit as the first spec, and run it. A `BLOCKED` slice, and every slice that depends on one, is skipped and listed in the pull request. If the list is empty, stop.

## Design stage, before the first slice

No commit with the trailers `Factory-Stage: design` and `Factory-Goal: <slug>`: run `npm run factory -- design <slug> --pr` (`--no-push` instead of `--pr` when `local`). It writes `docs/requirements/<slug>-design.md` (the designer, on Opus), lints it, has it reviewed, writes the design's boundary tests (`e2e/<slug>-design.spec.ts`) and commits them; [`docs/factory/design-stage.md`](../../../docs/factory/design-stage.md) is the whole procedure. **OK** (or `already-done`): go on to the loop. **FAIL**: the conveyor wrote the stop (`design-failed`) and, with `--pr`, the draft pull request: end the run. **REFUSED**: report the reason and end the run.

A goal whose first slice was specced before the design stage existed has no design and needs none: if any slice of the goal already has a `spec.md` and there is no design commit, skip this stage and say so in the pull request.

## The loop, per slice

Choose the stage from the disk, never from memory, exactly as `/run-this` does:

| On disk | Do |
| --- | --- |
| no `story.md` | The decomposition is stale. Stop and offer `/agentic-discover <slug>`. |
| `story.md`, no `spec.md` | Follow [`/spec-this`](../spec-this/SKILL.md) for this slice, with the rulings below. |
| `spec.md`, no `docs(<slice>): mark implementation complete` commit | Hand the slice to the `factory-orchestrator` agent, as [`/do-this`](../do-this/SKILL.md) says, with `local` when the run is `local` (it runs the conveyor, `npm run factory -- step`, per task). |
| that commit exists | Next slice. |

After the last slice, when the goal has a design: `npm run factory -- design <slug> --check-complete`. **FAIL** is the stop `design-incomplete` (the conveyor writes it): end the run. Then: no `docs/requirements/<slug>-acceptance.md`, run Acceptance; then the Thermos stage, as its
record says; then the Pull request.

Read a stage's skill file when you reach it, not before. After each stage, each completed slice and each thermos
fix, push with a plain `git push -u origin HEAD` unless the run is `local`. A rejected push is not retried: end the run (step 3) and say the remote has commits this branch lacks.

**Rulings handed to `/spec-this`.** In the invocation text for a slice, name the intent path and say: "Intent §4 approves exactly these, record each as `[human: intent §4]` and treat it as settled: <the slice's `Needs` from the decomposition>. Intent §5 hard constraints and §3 non-goals bind the spec. Everything else the story cannot settle is yours to decide as `[auto]`." A slice with no `Needs` gets no ruling line.

## A stop is never a question

`/spec-this` and `/do-this` list their stop conditions. When one hits, in this order:

1. **Is the answer in the intent?** If the stop is a dependency, environment variable name, external service or choice that intent §4 approves, or a decision a hard constraint or non-goal settles, send the answer through `/spec-this <slice> revise` naming the intent line as a `[human: intent §N]` ruling, then resume the loop. Count it toward the spec's two automatic revisions as the `factory-orchestrator` does (its file, § Build stage).
2. **Otherwise the run ends here, as a draft pull request.** Do not guess, loosen a test, skip a check or retry past the stage's own limit (a task failed twice, two revisions used up, the feature review failed twice, a rejected push, a missing human-only item).

   - Run `npm run factory -- stop <slice> <token> [--detail <file>] --pr` (the token is one of `scripts/factory/stops.ts`, listed in `docs/factory/conveyor.md` § Stops: `acceptance-failed`, `thermos-failed`, `needs-owner-decision`, or the more specific one that fits; `stop` refuses any other) (unless `local`, then without `--pr`): it writes `.run-logs/<slice>/stop.md`, pushes the branch and opens or updates the **draft** pull request into `develop`. A stop the conveyor or the `factory-orchestrator` already ran (every failed `step` is one) is not run again. Add the slice, the stage, the path of the failing digest and the slices still pending to `.run-logs/<slug>/stop.md` for the body.
   - The pull request step below updates that draft with the stop at the top of the body; it never opens a second.
   - Print the same, and end the session's work. Re-running `/agentic-run <slug>` resumes from the disk once the user has fixed the cause, and finishes the same pull request.

## Acceptance

After the last runnable slice completes, follow [`/agentic-accept`](../agentic-accept/SKILL.md) for `<slug>`: it turns the intent's definition of done and hard constraints into end-to-end tests and runs them. If that skill is not installed, record "intent acceptance not run" in the pull request and open it as a draft. A failing acceptance is a stop: it ends the run as a draft pull request, with the failing outcome named.

## Thermos stage

After acceptance passes, and before any pull request, the whole branch gets the review [`/thermos`](../thermos/SKILL.md)
gives, run headlessly (that skill is manual-only). Rule 6 still holds: this session never reads the diff or the code.

Its record is `docs/requirements/<slug>-thermos.md`, committed after each round, so a resumed run knows the round
and the result: one section per round with every finding, its class (**blocking** or **note**), its reason and its
outcome (fixed in `<commit>`, note, open), and a last line `Result: pass` or `Result: stop`.

1. **Input, by script.** `git fetch origin develop`, then write `.run-logs/<slug>/briefs/thermos-<round>-input.md` without
   reading it: a `### Git / diff output` section with `git diff origin/develop...HEAD`, then a
   `### Changed file contents` section with each changed file under its path
   (`git diff --name-only origin/develop...HEAD`).
2. **Review.** Run `npm run factory -- dispatch thermos-bugs <slug> --attempt <round> --brief .run-logs/<slug>/briefs/thermos-<round>-input.md`
   and then the same with `thermos-quality`. They are read-only; the conveyor saves each report as
   `.run-logs/<slug>/reports/thermos-<bugs|quality>-goal-a<round>.json` and logs its tokens.
3. **Sort,** from the two reports alone: deduplicate; a finding is **blocking** if either reviewer marks it so, or it
   is a bug, a security issue, a regression or a broken rule of `CLAUDE.md` § Never violate or § Invariants, or one of
   the tidiness defects that are always blocking: logic or markup duplicated across files the branch adds, a failure
   state the owner cannot leave without a reload (no retry, a hidden control), an async result that can overwrite a
   newer one (a stale read), or a module that takes on a second job the design gives another; the rest are **notes**. Write the round into the record and **commit the record by path before any fix**, so the tree is
   clean for the gate.
4. **Fix, every round.** For each blocking finding, in the order of the record, write its brief to
   `.run-logs/<slug>/briefs/thermos-<round>-<id>.md` (the finding's text, its class, why it is blocking and the path of
   the reviewer report that raised it) and run
   `npm run factory -- thermos-fix <slug> <id> --kind <bug|structure> --brief <that file> --files <the source paths the finding names, comma-separated> [--pr]`
   (`--no-push` when `local`). `--kind bug` for a bug, a regression, a security issue or a broken rule (the Step must add the one new e2e test file, which red runs and must see fail first); `--kind structure` otherwise (no e2e file; the Step's Verify names existing e2e specs). The conveyor picks the host slice, has the spec writer add one Step, builds it through
   `step` and re-verifies the slice ([`docs/factory/conveyor.md`](../../../docs/factory/conveyor.md) § thermos-fix);
   this session reads no diff and edits no code. **OK** (it prints the commit): the outcome is `fixed in <sha>`.
   A finding whose fix needs anything intent §4 does not approve (a dependency, a setting, an outside service) is not
   fixed: it stays **open**. Update the record with each outcome and commit it.
   - **A refused or blocked fix is not the end.** Read the stop's detail (`.run-logs/<slice>/stop.md`, the kept
     reports under `.run-logs/<slice>/blocked/thermos-<id>/`) and decide it yourself; the owner is not asked:
     - **Blocked by the goal's design or a structure-only locked check** (a design boundary rule, an "Adds" list, a
       check that only asserts which file imports or declares what): dispatch the `pipeline-designer` (Opus) with a brief
       naming the finding and the blocking rule, to amend `docs/requirements/<slug>-design.md` and the structure-only
       assertions of the locked design and acceptance specs so the tidier structure is allowed. It never weakens an
       assertion of behaviour (what the owner sees, what is stored, sent or refused). Run the changed specs, commit them by
       path as `docs(<slug>): amend the design for thermos fix <id>`, then run the same `thermos-fix` again.
     - **The spec writer edited earlier text** (`thermos-fix-refused` naming an edit before the new Step): run the same
       command again; the brief already says append-only.
     - **A plan that cannot work** (a worker says a listed change is impossible): `npm run factory -- revise <slice> --brief <file>`
       with your ruling, then run `thermos-fix` again.
     - **A completion re-verify that failed only because the fix was already committed** (`FAIL DIFF the working tree has
       no changes`): run `npm run factory -- complete <slice> --verify --pr`, then `--finish`.
     A finding is left **open** only when a second attempt after your ruling still fails, or when its fix needs a
     behaviour assertion of a locked test changed.
5. **Review again** with steps 1–3 on the new diff, and fix again with step 4: at most **3 rounds** in all. A round with
   no blocking finding ends the loop.
6. **Result.** No open blocking finding: `Result: pass`. Otherwise (after round 3, or a finding left open by step 4)
   `Result: stop`, and the run ends as a draft pull request (see "A stop is never a question") that lists the open
   findings. Notes are never fixed unasked. **The pull request is marked ready only on `Result: pass`**: the factory
   ships tidy, bug-free code or a draft that says what is left, never untidy or buggy code marked ready.

On resume, the record decides: no record, start round 1; a round without a result, finish it; `Result: pass`, go to
the pull request; `Result: stop`, the draft pull request already says what is left.

## Pull request

When every runnable slice is complete, acceptance passed and the thermos stage passed (or the run stopped, as a draft) and the run is not `local`:

1. If a pull request for this branch exists (`gh pr list --head <branch>`, which includes a draft opened by the conveyor's `stop --pr`), update it with `gh pr edit` (body, and `gh pr ready` once the run is complete and green) and report its URL. Never open a second one.
2. Title: `feat(<slice>): <story title>` for one slice, `feat(<slug>): <goal name>` for several. The goal name is the first heading of the intent file.
3. Body, with one section per slice in `Run order`, each from that slice's `log.md`, reading only its `## Completion` section (`awk '/^## /{p=($0=="## Completion")} p' docs/features/<slice>/log.md`) and its `## Decisions and deviations` section (the same `awk` with that heading):
   - **Stop** (only if the run stopped): the contents of `.run-logs/<slug>/stop.md`, first.
   - **Decisions that narrow what you asked for:** the output of `npm run factory -- decisions <every slice in Run order> --markdown`, verbatim, before anything else but the Stop.
   - **Summary** of the goal, from the intent.
   - **Per slice:** summary; verification (the e2e pass counts and the build result); deviations from the spec; the decisions made without a human (`grep -n '\[auto\]' docs/features/<slice>/spec.md` and the story's Assumptions, one per line, so the reviewer can audit them), and those the intent made (`[human: intent §N]`).
   - **Thermos review:** the verdict, then every finding with its class and outcome, from
     `docs/requirements/<slug>-thermos.md`.
   - **Intent acceptance:** from `docs/requirements/<slug>-acceptance.md` (on a failed acceptance, from `.run-logs/<slug>/acceptance-failures.md`): which definition-of-done lines and hard constraints passed by test id, which are `manual` and why, and any that did not pass.
   - **Skipped slices:** each BLOCKED slice and what it needs.
   - **Human-only items:** intent §7, verbatim, as never done by the agent.
   - **Manual checks still pending**, by `E2E-` id, stated plainly as never run.
   - **Open findings** from the decomposition, and follow-ups. No secret, environment value or internal URL.
4. `gh pr create --base develop --head <branch>`, with `--draft` unless the run is complete, acceptance passed and
   the thermos stage passed. Where `gh pr` is refused, use the equivalents `.claude/repo-profile.md` § Branches
   names; if a draft cannot be marked ready that way, leave it a draft and say so in the report. The base is always `develop`; `scripts/guard-bash.sh` refuses any other.
5. After opening it, if the `ccd_pr` tools exist: `get_status`, and `bind_pr` if it does not report this pull request. Never schedule or poll CI yourself; never enable auto-merge.
6. Never merge, approve or close it. A human merges.

## After-action review

Once the pull request exists (ready or draft, including a run that ended in a stop), run `npm run factory -- review-run <slug> --pr` (`--no-push` instead of `--pr` when `local`), with `run_in_background` and wait for it. It counts the run's facts from its own records (events, commits, stops), has one read-only reviewer (`pipeline-after-action-reviewer`, Sonnet) say what went wrong and why, what went right, what could have been done better and which factory changes it suggests, each with evidence from those records, writes `docs/factory/reviews/<slug>.md`, commits and pushes it, and adds it to the pull request. **OK** (or `already-done`): report it. **FAIL**: report the reason; the pull request stands as it is. Do not make any suggested change: the owner decides which are made, each in its own pull request.

## Report

Per slice, one line when it completes. Then the after-action review's path and its suggested factory improvements, one line each. At the end: the pull request URL and whether it is draft, the `[auto]` decisions by slice, the BLOCKED slices and what each needs, any stop, the human-only items, and every manual check still pending by `E2E-` id. Nothing else.

## Red flags — stop

- Asking the user anything, or waiting for an answer
- Approving something intent §4 does not list
- A second branch, a stacked or second pull request, or opening against a base other than `develop`
- Loosening, skipping or deleting a test or check to get past a stop
- Reading a story, spec or source file in this session
- Setting a secret, touching `.env`, or any force push
- Marking the pull request ready while a stop, a failed acceptance or an unrun acceptance stands
- Marking the pull request ready while the thermos stage is unrun or a blocking finding is open
