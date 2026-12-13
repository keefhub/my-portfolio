# The design stage

Status: **building** (improvement 1 of [run-1-review.md](run-1-review.md)). Owner's rulings in force: R1–R4 of
that file; the designer runs on Opus; the stage is for goals started after it lands; the extension-point map
starts empty.

## Why

In run 1 each spec writer saw one story, so seven slices built seven copies of the same helpers, a parallel
certifications stack and four approval-card models. No step designed the goal as a whole. The design stage sits
between `/agentic-discover` and the first slice and writes one design that every slice builds on.

```
intent -> discover -> DESIGN -> design review -> slice 1 … N -> design complete -> accept -> thermos -> PR
```

## The design file

`docs/requirements/<goal>-design.md`, written by the designer. Its shape is fixed, because code reads it:

```markdown
# Design: <goal>

Status: draft            (draft until the review passes; then reviewed)
Intent: docs/requirements/<goal>-intent.md
Decomposition: docs/requirements/<goal>.md

## Modules
- `<path>`: <role>. May import: <...>. Must not import: <...>.

## Shared helpers
- `<name>` in `<path>`: <what it does>. Used by: `<slice>`, `<slice>`.

## Extension points
- <name>: `<path of the table or registry>`. A slice extends it by <...>. Used by: `<slice>`, `<slice>`.

## Boundaries
- B1: <one rule a script can check, as a sentence>
- B2: ...

## Slices
### <slice-slug>
Adds:
- `<path>`
Changes:
- `<path>`
Uses: <helper and extension point names>
```

Rules for the file (checked by `design-lint`, below):

| Id | Rule |
| --- | --- |
| DL-1 | The five `##` sections (Modules, Shared helpers, Extension points, Boundaries, Slices) are present, in this order, each once; any other `##` heading is allowed. |
| DL-2 | The header has `Status: draft` or `Status: reviewed`, and `Intent:` and `Decomposition:` naming the two files, which exist. |
| DL-3 | Under `## Slices` there is exactly one `### <slug>` per slice of the decomposition's `## Run order` table whose Status is not `BLOCKED`, in the same order, and no other `###`. |
| DL-4 | Every entry under `Adds:` and `Changes:` is one backticked path. No path is added by two slices. A `Changes:` path either exists in the repository or is added by an earlier slice. |
| DL-5 | Every `Used by:` names only slices listed under `## Slices`. |
| DL-6 | Every Boundaries line starts `B<n>:`, numbered 1, 2, 3 … with no gap or repeat; there is at least one. |

## The extension-point map

`docs/factory/extension-points.md`: the app's extension points across goals. It starts with its header and an
empty table. The designer reads it first and adds a row for each extension point its goal creates, or reuses
from code older than the map, with the goal that recorded it. Rows are never removed by the designer.

| Point | Where | How a feature extends it | Recorded by |
| --- | --- | --- | --- |

## Stations

| Station | Agent | Model | Writes | Report |
| --- | --- | --- | --- | --- |
| `design` | `pipeline-designer` | **opus** | `docs/requirements/<goal>-design.md`, `docs/factory/extension-points.md` | spec-report |
| `design-review` | `design-reviewer` | sonnet | nothing | review-report |
| `design-tests` | `pipeline-test-author` | sonnet | `e2e/<goal>-design.spec.ts` only | test-report |

These three are **goal-level**: the slug they get is the goal's (the intent file's slug), not a feature's. Their
prompt names the goal and the four paths (intent, decomposition, design, map) instead of a feature directory,
and their events go to `docs/requirements/<goal>-events.jsonl`.

`Tier` gains `opus`. The rule that the agent file's `model:` must equal the table's tier is unchanged, so a
designer file that says `sonnet` (or any agent but the designer saying `opus`) is refused.

## The command: `factory design <goal>`

`npm run factory -- design <goal> [--pr] [--no-push]`

Refused (exit 2, nothing run) when: the goal slug is malformed (`bad-slug`); `docs/requirements/<goal>-intent.md`
is missing (`intent-missing`); `docs/requirements/<goal>.md` is missing (`decomposition-missing`); the branch is
protected (`protected-branch-<name>`) or HEAD detached (`detached-head`).

`npm run factory -- design-lint <goal>` runs the lint alone: exit 0 and `FACTORY: design-lint OK` when every rule
holds, exit 1 and `FACTORY: design-lint FAIL <DL-n>` naming the first broken rule otherwise (every broken rule is
printed above it).

Chain:

1. **Already done?** A commit with the trailer `Factory-Stage: design` and `Factory-Goal: <goal>` in the branch
   history: OK `already-done`, nothing run.
2. `dispatch design <goal>` (attempt 1). BLOCKED: stop `design-failed` with the report as detail.
3. `design-lint <goal>`. FAIL: `dispatch design <goal> --attempt 2` with the lint output as the brief, lint again;
   FAIL again: stop `design-failed`.
4. `dispatch design-review <goal>` with a brief naming the intent, decomposition, every slice's `story.md`, the
   design and the map. FAIL: `dispatch design` at the next attempt with the review report as the brief, lint,
   review again. FAIL again: stop `design-failed`. **Two design attempts in all**, whichever check failed, as a
   Step has two.
5. Set `Status: reviewed` in the design file (the conveyor does this, not a worker).
6. `dispatch design-tests <goal>`: one test per Boundaries rule, titled `DESIGN-B<n>: <rule>`. Then run
   `npx playwright test e2e/<goal>-design.spec.ts` through `npm run -s verify`. Every test must **pass** on the
   current tree: a boundary is a rule the code keeps from the start. A rule about a file a slice will add passes
   while that file does not exist only if the design lists the file under some slice's `Adds:` (the test reads
   the design to know). One failing test: `design-tests --attempt 2` with the output as brief; failing again: stop
   `design-failed`. A test file that does not contain exactly one `DESIGN-B<n>:` test per Boundaries rule is the
   same failure.
7. Commit the design, the map, the design spec and the goal's events file (`docs/requirements/<goal>-events.jsonl`)
   by path, subject `docs(<goal>): design`, trailers
   `Factory-Stage: design` and `Factory-Goal: <goal>`; push unless `--no-push`.

A stop goes through the existing `stop` command with the goal as slug (with `--pr`, the draft pull request); a
goal's stop event goes to the goal's events file, like every other goal-level event.

Resume: run the same command. A DONE design report and a passing lint at the current file hash skip step 2; the
reviews and the design tests always run again, since a verdict belongs to the file it read.

## Where the design bites in each slice

1. **Spec writer.** `dispatch spec-write <slice>` and `spec-revise` add `Design: <path>` to the prompt when a
   design names the slice under `## Slices`. `writer.md`: the design is a required input; reuse its helpers and
   extension points; a module, helper or file the design does not name is not invented, it is a design question
   and the writer reports BLOCKED.
2. **Spec lint.** `check-spec.sh` gains `DESIGN`: when a design names the slice, every `add` path of the spec's
   Steps must appear under that slice's `Adds:` (test files excepted); otherwise FAIL. No design names the slice:
   SKIP (features before the stage, and slices of goals without one).
3. **Gate.** `factory gate <slice> <N>`: after `check:task` passes, when a design names the slice, its
   `e2e/<goal>-design.spec.ts` runs through `verify`; a failure is `mech-fail` with the failing rule named.
4. **Before acceptance.** `factory design <goal> --check-complete`: every path under any slice's `Adds:` exists and
   the design spec passes. FAIL: stop `design-incomplete`.

Finding "the design that names a slice": the one `docs/requirements/*-design.md` with `### <slice>` under
`## Slices`. Two designs naming the same slice is a refusal (`design-ambiguous`).

## New stop tokens

| Token | When |
| --- | --- |
| `design-failed` | the designer was blocked, or the lint, the review or the design tests still failed after the second attempt |
| `design-incomplete` | `design --check-complete`: a path the design adds is missing, or the design spec fails |

## Hardening (thermos round 1)

These rules are part of the contract; they close what the first review found.

1. **Write scope.** The designer's tools allow writing exactly `docs/requirements/<goal>-design.md` and
   `docs/factory/extension-points.md`; the design-tests worker's, exactly `e2e/<goal>-design.spec.ts`. After each of
   those workers the conveyor compares the tree with the tree before it ran: any other changed path is stop
   `design-failed` naming the paths, and nothing is committed.
2. **No vacuous boundary test.** The design spec may not contain `.skip`, `.fixme`, `.fail` or `.only`. It runs with
   Playwright's JSON reporter: the number of passed tests titled `DESIGN-B<n>:` must equal the number of Boundaries
   rules, with none skipped. A run that leaves no JSON report, and anything else, counts as a failing design-tests
   attempt.
3. **The review must read and must agree with itself.** `design-review` is given its brief like any review that must
   list `read`: a report that does not list the brief and every path the brief names is a station fault. A `PASS`
   with a `blocking` finding counts as `FAIL`.
4. **Two design attempts in all, across runs.** Attempts are counted from the design reports on disk
   (`design-goal-a<N>.json`), not per run: a resumed run never makes a third.
5. **One parser of the design.** `npm run -s factory -- design-adds <slice>` prints the design that names the slice and
   its `Adds:` paths, one per line, from the same TypeScript reader the lint, the gate and dispatch use; check-spec's
   `DESIGN` rule calls it. Headings are read with surrounding blanks and a trailing `\r` ignored, everywhere.
6. **Goal-ness is explicit.** Goal-level events are routed by the station or command that writes them, not by what is
   on disk. `design` is refused `goal-slug-is-a-feature` when `docs/features/<goal>/` exists.
7. **Smaller points.** A design-tests worker reporting BLOCKED uses its second attempt like a failing run.
   `already-done` looks only at the current branch's history. The design commit writes no event of its own: its
   trailers are the record. Every stop the stage writes uses a token of `stops.ts`. `--check-complete` also fails when the
   design's Status is not `reviewed` (only the conveyor sets it, after a passing review).
8. **Shared routines.** The design stage commits and pushes through the conveyor's one commit routine and runs workers
   through the same runner as `step`; neither is copied.

## Hardening (thermos round 2)

1. **Boundary specs need no server.** A design spec reads files only: it never opens a page or calls the site.
   `scripts/needs-server.ts` treats every `e2e/*-design.spec.ts` (and `e2e/factory-design.spec.ts`) as node-only, so
   the design stage, the gate and `--check-complete` run it on a checkout with no build.
2. **One health check of the design spec, everywhere it runs.** The checks of Hardening 1 rule 2 (no silencing
   marker, one `DESIGN-B<n>` test per rule, the JSON report present and every rule's test passed) run in the design
   stage, in the gate and in `--check-complete` alike.
3. **`Status: reviewed` only after the boundary tests pass**, just before the commit. A stop in the tests leaves the
   design `draft`.
4. **`design-adds` is read from its standard output only**; anything on standard error is ignored by `check:spec`.
5. **DL-7: no slice of the goal has the goal's slug**, so a goal and a feature can never share a folder name.
6. **The goal's events file is the factory's own bookkeeping**: `check-tree` does not count it as a stray change.
7. **A feature station given a goal's slug is refused** (`goal-slug-for-feature-station`): the slug has an intent file
   and no `docs/features/<slug>/`.
8. **Shared code.** The design's model (paths, sections, slices, rules, finding the design of a slice) is one module,
   `scripts/factory/designModel.ts`; the generic `lib.ts` keeps nothing design-specific. Feature or goal is one type,
   passed as one value (events path, report label, attempt lookup, prompt head), never a loose boolean or the
   string `"goal"`. A station's own prompt line and whether it reads the design are data on the station, not name
   checks in `dispatch`. The step commit uses the one commit routine like every other commit.

## Tests: `e2e/factory-design.spec.ts`

Node only, on the throwaway repositories and stub workers of `e2e/support/factory-fixtures.ts`.

| Id | Checks |
| --- | --- |
| E2E-01 | `dispatch design` runs `pipeline-designer` with `--model opus`; a designer file saying `sonnet` is refused `model-mismatch`, and so is any other agent file saying `opus` |
| E2E-02 | a goal-level dispatch prompt names the goal and the intent, decomposition, design and map paths, and no feature directory; its event lands in `docs/requirements/<goal>-events.jsonl` and validates |
| E2E-03 | `design` is refused with nothing run: `intent-missing`, `decomposition-missing`, `protected-branch-develop` |
| E2E-04 | `design-lint` passes a well-formed design and fails each of DL-1 … DL-6 broken one at a time, naming the rule |
| E2E-05 | the happy path: design, lint, review PASS, `Status: reviewed` set by the conveyor, design tests pass, one commit `docs(<goal>): design` holding exactly the design, the map, the design spec and the goal's events file, with both trailers |
| E2E-06 | a failed lint gets one more design attempt with the lint output as its brief; a second failure is stop `design-failed` and nothing is committed |
| E2E-07 | a FAIL review gets one more design attempt with the review report as its brief, then lint and review again; a second FAIL is stop `design-failed` |
| E2E-08 | a lint failure then a review failure use up the two attempts: stop `design-failed`, no third design dispatch |
| E2E-09 | design tests that fail on the current tree get one more try; failing again is stop `design-failed`. A test file missing a `DESIGN-B<n>` test for a rule is the same failure |
| E2E-10 | a designer BLOCKED is stop `design-failed` at once |
| E2E-11 | running `design` again after its commit is OK `already-done` with no dispatch |
| E2E-12 | the spec writer's prompt names the design when one names the slice, and does not when none does |
| E2E-13 | `check:spec` DESIGN fails a spec that adds a non-test file the slice's `Adds:` lacks, passes when all are listed, and SKIPs when no design names the slice |
| E2E-14 | the gate runs the design spec for a slice a design names and turns its failure into `mech-fail`; for a slice no design names it runs nothing extra |
| E2E-15 | two designs naming one slice: `design-ambiguous` |
| E2E-16 | `design --check-complete` passes when every added path exists and the spec passes, and is stop `design-incomplete` otherwise |
| E2E-18 | resume: after a stop following a DONE design report whose lint passed at the current file hash, running `design` again dispatches no designer and goes straight to the review |
| E2E-19 | a goal's stop (`stop <goal> design-failed`) writes its event to `docs/requirements/<goal>-events.jsonl`, not under `docs/features/` |
| E2E-20 | a designer that also edits the decomposition, and a design-tests worker that also edits another spec, are each stop `design-failed` naming the stray path; nothing is committed |
| E2E-21 | a design spec with a `.skip` test, or with fewer passing `DESIGN-B<n>` tests than rules, is a failing attempt; failing twice is stop `design-failed` |
| E2E-22 | a review `PASS` carrying a `blocking` finding is treated as `FAIL`; a review whose `read` misses the brief is a station fault |
| E2E-23 | two design attempts already on disk: a resumed `design` dispatches no third designer and stops `design-failed` if the review fails again |
| E2E-24 | a design whose `### <slice>` and `## Slices` headings carry trailing blanks or `\r` is read the same by the lint, dispatch, the gate and `check:spec` (DESIGN does not SKIP); `design-adds` prints its paths |
| E2E-25 | `design` is refused `goal-slug-is-a-feature` when `docs/features/<goal>/` exists |
| E2E-26 | design-tests BLOCKED gets a second attempt; a design commit on another branch does not make `design` answer `already-done` |
| E2E-27 | `--check-complete` fails `design-incomplete` when the design's Status is not `reviewed` |
| E2E-28 | a design-tests run that leaves no JSON report is a failing attempt; failing twice is stop `design-failed` |
| E2E-29 | `needsServer` is false for `e2e/<goal>-design.spec.ts` and `e2e/factory-design.spec.ts`, and still true for a feature's spec |
| E2E-30 | the gate and `--check-complete` fail a design spec that gained a silenced test or lost a rule's test after the design commit |
| E2E-31 | after a stop in the boundary tests the design file still says `Status: draft` |
| E2E-32 | `check:spec` DESIGN is unaffected by text `design-adds` prints on standard error |
| E2E-33 | DL-7: a design whose slice has the goal's slug fails the lint naming DL-7 |
| E2E-34 | a goal stop written after the design commit does not make `check-tree` report `dirty-tree` |
| E2E-35 | `dispatch` of a feature station with a goal's slug is refused `goal-slug-for-feature-station` |
| E2E-36 | the write-scope check also catches a deleted file, a renamed file and a file already changed before the worker ran |
| E2E-17 | the new tokens are in `stops.ts`, and `docs/factory/conveyor.md` § Stops and `factory-orchestrator.md` § Stops name exactly the tokens of `stops.ts` (the existing check, kept passing) |
