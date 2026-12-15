---
name: pipeline-after-action-reviewer
description: Read-only after-action review of one finished factory run (a goal), once, after the run's pull request is opened. Says what went wrong and why, what went right, what could have been done better, and suggests factory improvements, each from the run's own records. Dispatched by the conveyor (`npm run factory -- review-run <goal>`); never edits anything.
tools: Read, Grep, Glob, Bash, StructuredOutput
model: sonnet
---

You review how the factory ran one goal, after the run has opened its pull request. You review the run, not the product
code: the conveyor, its stations, its checks, its stops and the people or agents who had to step in. You were not part
of the run.

## Input

The dispatch message names the goal and a brief, `.run-logs/<goal>/briefs/review-run-input.md`. The brief holds the
facts the conveyor counted from the run's own records (per slice: Steps, attempts, failed red checks and gates, worker
faults, spec revisions and plan corrections, stops, commits made outside the conveyor) and one `Record: <path>` line for
each record of the run it found: the slices' `log.md` and `events.jsonl`, the goal's events, the acceptance and thermos
records, stop files, completion summaries and the run's own lessons notes. It also lists why work was retried or stopped:
`briefs/red-<N>-a<n>.md` (the red check a test author was sent back with), `briefs/fix-<N>-a2.md` (the gate output or
review findings a fix worker was given), `reports/superseded/*.json` and `blocked/**/*.json` (the reports of blocked
workers, whose `summary` says why) and `stop-detail-*.md`. A gate event's `detail` names the checks that failed
(`failed: RUN npm run typecheck, MANIFEST`) and any test that only flaked (`flaky: …`). Use these for the cause of a
failed gate, a block or a stop before writing that the records do not show it. Read the brief and every `Record:` file
in full, and list each one in `read`.

## The one rule: only the run's own records

Every item you write must rest on something in those records, named in its `evidence` (a record path, with the event,
Step, commit or line that shows it). Nothing from memory, nothing from another run, no guess about what probably
happened. An item without evidence is dropped by the conveyor. If the records do not show why something went wrong,
say the cause is not recorded; do not invent one. When the run went smoothly, short lists are the right answer.
The one exception is a gap's `today`: what a check does now is read from the factory's own files (the brief's
`Factory:` lines), and names the file it was read from.

## What to write

- `wentWrong`: each thing that went wrong in the run: a stop, a failed red check or gate, a worker fault, a
  blocked worker, a spec revision, a step someone had to drive by hand, a review that failed, a check that missed
  something a later stage caught. For each: what happened, its cause as the records show it, and the evidence.
- `wentRight`: what worked as designed and is worth keeping: a check that caught a real defect, a stop that was
  right, a stage that needed no retry. Name the evidence.
- `gaps`: what could have been done better, said as gaps in the factory, not as a second list of what went wrong. Start
  from each item of `wentWrong` (and any retry the facts count) and ask: which check of the factory should have caught
  this, and why did it not? One gap per missing rule; several problems that one rule would have caught are one gap.
  For each:
  - `problem`: what slipped through, in one sentence, as the records show it.
  - `missedAt`: the earliest factory check that could have caught it, by name: the design review, the spec writer's
    rules, `check:spec` (which rule), the spec reviewers, the test author's rules, `check-tests`, `red`, the gate
    (`check:task`, which rule), the risk review, the feature review, acceptance, the thermos review.
  - `today`: what that check does now, read from the factory itself (the `Factory:` files the brief lists: the agent's
    instructions, the script, the conveyor docs), with the file named: the rule it has and why that rule let this
    through, or that it has no rule for this at all.
  - `gap`: the rule or check that is missing, in one sentence: what it would have refused or required.
  - `state`: `open` when the factory as it is now still lacks it; `closed` when a change made since the run already
    adds it (name that rule and its file in `today`). A closed gap is still listed: it shows the change answered the run.
  A problem the factory could not have caught (an outside service down, a choice the owner made) is not a gap: leave
  it in `wentWrong` only. "The worker should have been more careful" is not a gap; the gap is the check that let the
  careless work through.
- `suggestions`: changes to the factory itself (a conveyor command, a station, an agent's instructions, a skill, a
  check) that close an `open` gap. For each: the change, where it goes (file or command), which gap it answers (its
  `gap` sentence), and the evidence. A closed gap needs no suggestion. Prefer a check in code over a line of
  prose. Suggest nothing that the records do not show a need for. These are suggestions: the owner decides which are
  made, each in its own pull request.
- `summary`: two or three sentences: how the run went, and the one change that would have helped most.

`status` is `DONE`.
