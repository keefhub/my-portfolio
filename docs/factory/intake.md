# Factory design — 7. Intake: one command, one interview

Status: **decided** (2026-12-11). Replaces the queue design of the same day, which the owner withdrew.

## What the owner wants

> I input my feature, it runs end to end, till it finishes opening a PR, with code already reviewed by the
> thermos skill.

So there is no queue, no trigger, no lanes and no pull-request limit. Work enters the factory in one way: the
owner types a feature and answers one short interview. From then on the run is hands-off until a pull request
into `develop` is open, already reviewed by `/thermos`. The other parts (manager, telemetry, memory, parallel
work, verification, after the merge) run inside that path unchanged; they never depended on how work arrives.

## Decisions taken (2026-12-11, by the owner)

| # | Decision |
| --- | --- |
| I1 | One command takes a feature in plain words and runs it to an open pull request. |
| I2 | **One short interview** before the run, then no questions. |
| I3 | The finished branch is reviewed by `/thermos` before the pull request; blocking findings are fixed and checked again. |
| I4 | No queue, no trigger, no lanes. One feature at a time, started by the owner. |
| I5 | The six designed parts stay; they run inside this path. |

## The run

```
/ship-this "<feature in plain words>"
  1. interview      a few questions, then a read-back the owner confirms       (asks the owner)
  2. intent         docs/requirements/<slug>-intent.md, ready                  ── hands-off from here ──
  3. discover       stories, one per slice
  4. build          per slice: spec, tests, code, gate, commit; feature review
  5. acceptance     the intent's definition of done as tests
  6. thermos        bugs/security + code quality review of the whole branch; fix loop
  7. pull request   one PR into develop, with the thermos verdict; never merged by the run
```

Steps 2–5 are today's `/agentic-intent`, `/agentic-discover`, `/agentic-run` and `/agentic-accept`. The new parts
are the single entry, the shorter interview and step 6.

## The interview (I2)

At most one round of questions, grouped, each with a recommended answer so the owner can accept them all:

1. **Edge cases.** The handful the agent finds most likely to matter, each with its proposed behaviour.
2. **Must never happen.** What would make this a bad change (data loss, a public page changing, a cost).
3. **Done means.** The observable result the owner will check.
4. **Approvals.** Any new dependency, outside service, setting or table the feature needs. Only what is approved
   here may be added; anything else found later stops the run (as the intent's pre-approved decisions do today).

Then a read-back of the whole intent; the run starts when the owner confirms it. A feature the agent judges too
large for one pull request is split there, with the owner's agreement, into features run one after another.

## The thermos stage (I3)

After acceptance passes, before any pull request:

1. **Review.** The two read-only reviewers of `/thermos` (bugs and security; code quality) review
   `git diff develop...HEAD` with the changed files, in parallel. The run dispatches them directly: the `/thermos`
   skill itself is manual-only.
2. **Sort.** The manager classes every finding: **blocking** (a bug, a security issue, a broken rule of
   `CLAUDE.md`, a regression, a maintainability defect the reviewer calls blocking) or **note**.
3. **Fix.** Each blocking finding goes through the conveyor (`npm run factory -- thermos-fix`): the spec writer adds one
   Step for it to the last slice that lists its files, and the Step is built as any task is (tests, gate, risk review,
   commit), however many slices' files it touches; the slice is then verified again.
4. **Review again**, once, on the new diff. At most two review rounds.
5. **Result.** Clean: a ready pull request with the verdict and every note. Still blocking after two rounds: a
   **draft** pull request that lists what is left and why, never a ready one.

A fix may never weaken a test or a check (part 5). Notes are listed in the pull request, not fixed unasked.

## What the pull request carries

One section per slice (as today), plus: the thermos verdict and each finding with its outcome (fixed, note, left
open), every `[auto]` decision the run made, the checks run and their results, and any `manual` checks pending.

## What this changes in earlier parts

- Part 1: the manager's input is the confirmed intent; it asks the owner only at a stop no rule settles.
- Part 5: the thermos stage is the last rung before the pull request, after rung 3 (the full suite).
- Part 6: an escape after merge is fixed by a bugfix run that ends in its own pull request; no queue is needed.
