# Factory design — 10. The overhaul

Status: **decided** (2026-12-17); rulings O1–O4 below. Nothing below is built yet.

## Why

The four after-action reviews (`docs/factory/reviews/`) and the run records of 32 features
(`docs/features/*/events.jsonl`) show the same pattern:

| Evidence | What it says |
| --- | --- |
| 4 of the last 5 runs ended in a stop or needed the owner at the end | Slices pass alone; the goal fails at the final quality review |
| Thermos blocking findings: a duplicated pie model, the payer rule in three places, structure findings Q1–Q3 | Each spec writer and each feature review sees one slice |
| 4 blocking findings in `assistant-fills-missing-fields` were never fixed | A fix must belong to one Step; cross-slice findings span several |
| 106 spec revisions for 33 specs, about 74 after the build began, none with a recorded reason | Specs predict code that does not exist yet, and go stale |
| Average spec 14,400 words from a 1,300-word story; `mark-a-done-column` 25,000 words | The spec dictates the how, not just the what |
| Spec writing 32.5 % of input tokens and 2.74M tokens written, against 1.01M written by implementers | The factory writes nearly three times more spec than code |
| Test author 24.7 % of input tokens, 180 dispatches for 126 commits | Literal test scripts are expensive to turn into tests and often miss |
| Five workers (decomposer, story author, story reviewer, acceptance author, acceptance reviewer) run as unnamed `general-purpose` agents | No model check, no report check, no event log |

## The principle

**Freedom in how, checks on what.** Agents decide how to build inside a thin contract. Every level still has a
check of behaviour (Playwright, test-first), of structure (the contract and a structure check) and of the
business (the stories and a BA verifier). Verification is never removed; constraints on method are.

## The target factory

```
1 Requirements   intent interview → decomposer → story author per slice → story reviewer → index script
2 Explore        explorer: impact facts (what exists, what depends on it, what tests pin it), no solution
3 Goal spec      goal spec author (one thin contract for the whole goal) → spec lint → BA verifier + SA verifier
                 → one revise → boundary tests
4 Build          per Step: packet → test author → red → implementer → gate (+ structure check) → risk review if high → commit
5 Milestone      per slice: build → own and impacted e2e → slice review → fix if needed → mark complete
6 Goal end       acceptance → quality review (bugs + structure) → goal fix if needed → pull request → after-action review
```

One spec per goal; one continuous build of Steps; slices are milestones with a check at each boundary.

### Never loosened

The intent's approvals, non-goals, hard constraints and definition of done; tests from the spec seen failing before
code (`red`); no change to a locked test's expected value; the gate on every Step; risk review of high-risk Steps;
build and e2e on every slice; acceptance; the whole-branch quality review; the six CLAUDE.md invariants; protected
branches, no secrets, no unapproved dependency.

### The thin spec (five parts, about 5,000 words per slice)

| Part | Holds | Replaces |
| --- | --- | --- |
| Scenarios | A link to each story's Gherkin; the scenarios are the acceptance criteria | §1, §3, §5 |
| Decisions | One line each, tagged; standing rules cited by name, never copied | §2.7 |
| Contract | Data shapes, routes, exact visible text, shared pieces and their users, what must not be added | §2 |
| Test rows | Start, action, expected value; the test author picks the mechanics | §4 |
| Step list | Per Step: files, test rows, order, risk; no pseudocode | §8 |

Removed: §6 contrarian review, gate summary and version history (run logs keep them), test rows copied into Steps.

## Phases

Each phase is one pull request into `develop` from its own branch, reviewed by thermos, changing only the pipeline
(R4): `.claude/`, `scripts/factory/`, `scripts/check-*.sh`, `scripts/step-packet.sh`, `docs/factory/`, the factory's
own `e2e/factory-*.spec.ts` and the pipeline sections of `CLAUDE.md` and `.claude/repo-profile.md`. No change to
`src/`, an existing feature's specs, `e2e/support/` or the dependencies. Each code change has a factory test seen to
fail before it.

### Phase 0 — Measure

- `spec-revise` takes a required reason (`review`, `lint`, `blocked:<step>`, `thermos-fix`, `ruling`) and writes it
  to the event's `detail`.
- The after-action reviewer reads tokens per station and the revision reasons, and compares them with the baseline
  in this file.
- Files: `scripts/factory/revise.ts`, `scripts/factory/dispatch.ts`, `scripts/factory/schemas/event.json`,
  `.claude/agents/pipeline-after-action-reviewer.md`, `docs/factory/telemetry.md`.
- **Done when** a revise without a reason is refused, and the reviewer's report has a token table.

### Phase 1 — Thin the spec

- `writer.md`, `output-template.md`, `plan-step-template.md` and `gates.md` describe the five parts; Steps name
  their test rows and never copy them; test rows state outcomes.
- `check-spec.sh` checks the five parts and a word budget per slice (warning above 5,000, failure above 7,500 to
  start), and fails a Step that copies a test row.
- `step-packet.sh` keeps pulling the named rows from the test rows section, now the only copy.
- **Done when** a new spec of a real feature is within budget and its build needs no more revisions than the
  baseline.

### Phase 2 — Autonomy inside the contract

- The implementer chooses its own internals, may edit the documents its Step names and reports its choices as
  `[auto]`; it may change a locked test only to fix how it runs (a wait, a selector), with the reason in its
  report, never an expected value. The gate checks that no asserted value changed and lists the change for review.
- The test author picks clicks, waits and fixtures for a row's start, action and expected value.
- The six-file and 150-line limits become warnings that the feature review reads; they no longer escalate.
- Files: `.claude/agents/pipeline-implementer.md`, `.claude/agents/pipeline-test-author.md`, `scripts/check-task.sh`,
  `scripts/factory/gates.ts`, `scripts/factory/step.ts`.
- **Done when** a real feature runs with no Step split only for size and no docs Step blocked.

### Phase 3 — Every worker on the conveyor

- New agent files and stations for the decomposer, story author, story reviewer, acceptance author and acceptance
  reviewer, each writing only its own files and returning a checked report; `/agentic-discover` and
  `/agentic-accept` dispatch them through `npm run factory -- dispatch`.
- `/thermos` dispatches the same two stations the conveyor uses.
- `spec-traceability` is deleted; `/enhance-this-spec` runs the remaining reviewers.
- `/help-discover-this` is set so only the owner can invoke it (O4); the "Which skill to use" table in `CLAUDE.md`
  says so.
- Files: `.claude/agents/*`, `scripts/factory/stations.ts`, `scripts/factory/schemas/`, the three skills.
- **Done when** a whole run has no `general-purpose` dispatch and every worker's tokens are in the event log.

### Phase 4 — Explorer and the two verifiers

- An `explore` station (Sonnet) writes `docs/requirements/<goal>-impact.md`: facts with `path:line` evidence,
  callers, shared state, pinned tests, migration risk, never a solution.
- A `ba-verify` station (Sonnet, reads `docs/` only): the spec against the stories and intent.
- `spec-verify` becomes the SA verifier: it absorbs the design review and the cold reader, and adds the structure
  check and "no rule a later slice breaks". The cold reader is deleted.
- **Done when** a real feature's review round has exactly these two reviewers and no cold-read finding is lost
  (compare against the last three cold-read reports).

### Phase 5 — One spec per goal

- The designer and spec writer merge into the goal spec author (Opus): one spec at
  `docs/requirements/<goal>-spec.md` holding the design's shared pieces and rule wording and every slice's
  contract, test rows and Steps, numbered across the goal.
- Slices become milestones: build, own and impacted e2e, slice review (behaviour and structure). A later Step may
  reshape an earlier slice's code when the spec names it.
- `/agentic-run`, `/run-this`, `/spec-this`, `/do-this`, the conveyor's `step` and `complete`, the packet and the
  decomposer's slice cap (6 per goal) change to match.
- **Done when** a real goal of 3–4 slices runs from one spec to one pull request, and its after-action review is
  compared with the last four.

### Phase 6 — Fixes that can reach the finding

- A completion or thermos fix may touch every file the finding names; the goal owns the fix Step.
- A locked test proven flaky (fails on the last commit with the change stashed) may get a missing wait, recorded.
- The earlier specs a Step and a milestone run are those the impact report names.
- **Done when** a thermos stop with a cross-slice finding is fixed by the conveyor without the owner.

## Order and why

0 first because every later phase is judged by it. 1 and 2 cut cost and stops with no new agents. 3 makes the
whole run visible. 4 adds the checks before 5 removes the per-slice reviews. 5 is the largest change, so it comes
once the thin spec and the verifiers are proven. 6 relies on one spec owning every file.

## What the owner ruled (2026-12-17)

| # | Ruling |
| --- | --- |
| O1 | **Cadence, amending R3 for this overhaul.** Phases 0–3 land back to back, each its own pull request, and one real feature proves them together. Phases 4, 5 and 6 are each proven by a real feature before the next starts. |
| O2 | **The explorer runs on Sonnet.** The one named exception to "every search on Haiku"; the pull request that adds it (phase 4) amends `CLAUDE.md` § Never violate and the profile's Models section. `code-search` stays on Haiku for every other lookup. |
| O3 | **A goal has at most 6 slices.** The decomposer splits a bigger goal into several goals. |
| O4 | **`/help-discover-this` stays, but never runs by default.** It runs only when the owner invokes it by name; phase 3 sets its skill so the model does not pick it on its own, and `/ship-this` remains the way in. |
