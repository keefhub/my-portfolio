# The conveyor CLI

`npm run factory -- <command> ...` (`tsx scripts/factory/cli.ts`). Every command prints human lines and ends with one machine line:

    FACTORY: <command> <OK|REFUSED|FAIL|BLOCKED> <short reason>

Exit codes: 0 OK, 1 FAIL (the work ran and failed), 2 REFUSED (a precondition was not met; nothing was done), 3 BLOCKED (`step` only: a worker reported that the spec needs a decision; no stop is written, the tree is left as the worker left it).

The limits of a run (two attempts per Step, two spec revisions per feature, one completion fix per phase) are counted by the commands, from the commit trailers, the reports and `events.jsonl`; no skill or agent counts them. A command that ends a run in a failure writes the stop itself, with its real token (§ Stops), so a caller never runs `stop` after one.

| Command | Does |
| --- | --- |
| [`dispatch`](#dispatch) | One headless worker on its fixed model; its answer checked against a schema |
| [`red`](#red) | Proves the locked tests fail before any code |
| [`gate`](#gate) | Runs `check:task` and records the verdict for this tree |
| [`commit`](#commit) | Commits a Step's paths, nothing else |
| [`close`](#close) | Commits the events and the log |
| [`step`](#step) | One task end to end |
| [`revise`](#revise) | Answers a BLOCKED worker: one spec revision, then the step's work discarded |
| [`complete`](#complete) | Completion: the e2e run, the feature review, the closing commit |
| [`check-tree`](#check-tree) | Whether the tree holds only bookkeeping and the unfinished step's work |
| [`discard`](#discard) | Throws away one Step's uncommitted work, by path |
| [`stop`](#stop) | Records why a run ended; with `--pr`, opens the draft pull request |
| [`log`](#log) | Renders `docs/features/<slug>/log.md` |
| [`brief`](#brief) | Where a feature stands |
| [`design`](design-stage.md) | One design for a goal, before its first slice: designer, lint, review, boundary tests, commit; `--check-complete` before acceptance |
| [`design-lint`](design-stage.md#the-design-file) | Checks a design file's fixed shape (rules DL-1 to DL-7) |
| [`decisions`](decisions.md) | Lists the decisions that narrow what was asked (`[auto: narrows …]`); `--markdown` prints the pull request's first section; `--check` prints the spec lint's NARROWS lines; `step` and `check:spec`'s NARROWS rule read it |
| [`design-adds`](design-stage.md#hardening-thermos-round-1) | Prints the design that names a slice and its `Adds:` paths; `check:spec`'s DESIGN rule reads the design through it |

## dispatch

`dispatch <station> <slug> [step] [--attempt N] [--level L1..L4] [--brief <file>] [--timeout-min M]`

One headless `claude -p` worker. Refused if the agent file is missing, its `model:` differs from `stations.ts` or its `tools:` lack `StructuredOutput`. The prompt is paths and ids only. The answer is validated against `schemas/<report>.json`; a fault (non-zero exit, timeout, `is_error`, missing or invalid structured output) is retried once, then FAIL `station-fault`. A `--brief` is a file inside the repository, never `.git`, the agent settings, an `.env*` file or a run log other than `.run-logs/<slug>/briefs/` and `reports/`. Writes `.run-logs/<slug>/reports/<station>-<step|feature>-a<N>.json` (a risk review's also records the tree it read). **Faults.** When a structured answer was received but rejected (it fails the schema, `review-incomplete`, a missing guard verdict) the raw answer is kept as `.run-logs/<slug>/reports/<station>-<step|feature>-a<N>.fault-<try>.json` (try 1 or 2) and the fault event's `detail` ends with `[saved <that path>]`, so a stop can be inspected; a fault with no structured answer (timeout, exit code, prose) has nothing to save.

**Review input.** The headless reviewers could not run git, and their Read tool refuses files over 256 KB, so the conveyor writes the diff for them as an index plus part files and passes the index as `--brief`. `.run-logs/<slug>/briefs/risk-review-<N>-input.md` (index: the packet and gate verdict paths, one `PART: <path>` line per part) and `risk-review-<N>-input-<k>.md` (parts: the Step's `git diff HEAD` and the untracked files' contents) are written before each `risk-review`; `feature-review-input.md` (index: the completion digest's path, the base, the files changed, the `PART:` lines) and `feature-review-input-<k>.md` (parts: the diff) before the `feature-review`. Every part is at most 60 KB: the diff is split at file boundaries, and one file's text over the cap is split at line boundaries across consecutive parts (each piece says so in its header); a small diff is still one part. The feature diff covers only the paths touched by commits in `base..HEAD` whose subject contains `(<slug>)` (`feat(<slug>):`, `docs(<slug>):`, `test(<slug>):`, `fix(<slug>):`), diffed `base...HEAD` without `events.jsonl` and `log.md`, so the conveyor's own `fix(factory): ...` commits are left out unless a slice commit touched the same path; base is the parent of the oldest `docs(<slug>): add the spec` or `feat(<slug>)` commit, else `origin/develop`. The prompt says "The diff is in the brief file and the part files it lists; read every one in full. Do not try to run git. List in `read` every file you read, the brief and each part included." The review report has an optional `read` array of paths; for these two stations given an input brief, a report whose `read` does not include the index and every part it lists (found by its `PART:` lines; relative or absolute paths) counts as a fault with the reason `review-incomplete` that names how many parts were missing: retried once like a station fault, then FAIL `review-incomplete` and the stop of that name (`step` and `complete` write it instead of `station-fault`). Run without a `--brief` (a manual dispatch) no `read` is required. **`read` is required in the schema passed to `--json-schema`** for `risk-review` and `feature-review` when given a brief (the conveyor adds `read` to the schema's `required` at dispatch; `schemas/review-report.json` itself keeps it optional, which is what `spec-verify`, `spec-cold-read` and the thermos stations still use), so a reviewer that omits it is refused by the model's own structured output rather than faulted `review-incomplete` after the fact.

**Guards.** `factory red` records every new test whose title contains `[guard]` in `.run-logs/<slug>/briefs/guards-<N>.md` (one `GUARD {"title","file","passedAtRed"}` line each; rewritten on every red run, removed with the step by `discard`). `[guard]` is only for an absence check (something forbidden is absent or unchanged: a file, import, call, write, string); a behaviour test that passes before the code is a wrong test and is rewritten to fail, never retitled. Both review input indexes then carry a section `## Guard tests to judge` with one `GUARD: <title>` line per guard, each followed by a line naming its spec file (the risk review lists the Step's guards, the feature review all steps' guards), and the prompt adds: judge each test listed under Guard tests to judge: `absence` only if it checks that something forbidden is absent or unchanged, `vacuous` if it asserts behaviour that should have needed the change, or would pass with the feature missing. The review report has an optional `guards` array of `{ title, verdict: "absence" | "vacuous", why }`. When the index lists GUARD lines the answer must carry a verdict for every listed title, else it is a `review-incomplete` fault (retried once, then the stop of that name). Any `vacuous` verdict makes the review FAIL even if its status says PASS: the stored report gets status `FAIL` and one synthesized blocking finding per vacuous guard, `{ file: <spec file>, line: 0, severity: "blocking", summary: "vacuous-test \"<title>\": <why>" }`, which then goes through the ordinary review-failed handling (`step`: one fix, one more review, then `risk-review-failed`; `complete`: one completion fix, then `feature-review-failed`).

## red

`red <slug> <step>`

Runs the Step's single-test commands (each limited to 30 minutes; a timeout is `red-not-proven`) on the tree that holds the new tests and no code. Only the tests this step added are judged. A test is new when its spec file is not in `HEAD` (untracked) or its own title (as the Playwright JSON report gives it, a describe-nested test by its own title) matches no title `git show HEAD:<file>` declares: the first argument of a `test(` call (or `test.skip`, `.fixme`, `.only`, `.fail`), a quoted string, or a template literal whose `${...}` parts match any text after a literal prefix of at least six characters (`E2E-05: … (${label})` matches `E2E-05: … (alpha)`; a template that starts with a placeholder declares nothing, so a test it would match reads as new). The others are regression checks (the Step's Verify commands may list existing specs): they are counted in the output, one that does not pass is printed as `WARNING regression check did not pass` and never fails red; the gate catches regressions. A spec that fails to load (no test collected, or a run error) is not a red. A new test the run reports as skipped (a serial spec file skips every test after its first failure) is run again on its own, the same command with `--grep '<its title>$'`, and judged by that result; one that is skipped alone too (`test.skip`, `fixme`) stays unproven. OK only if every report was read, at least one new test ran, no new test was skipped (alone), the run had no errors and every new non-guard test failed; a new test whose title contains `[guard]` (an absence or invariant check the earlier Steps already made true) may pass: red prints `guard (already true): <title>` and does not count it as a failure, a failing guard counts as failing, and a Step whose new tests are all guards is OK with the note "every new test is a guard; nothing proves the change" and the event detail `guards-only`; any other new test that passes is FAIL `tests-pass-before-code` naming it, and its output adds the line telling the test author to add `[guard]` to a by-design guard or else make the test fail for the reason its row describes; no new test ran (or none at all) is FAIL `red-not-proven`. Before the tests run, red runs `npm run -s typecheck` (Playwright transpiles without type checks): a `tsc` error (`file(line,col): error TS...`) in a test file the Step added or changed (under `e2e/` or named `*.spec.ts`/`*.test.ts`) is FAIL `tests-do-not-typecheck` naming the errors, and `step` routes it like `red-not-proven` (the test author retries with the red output as the brief); a type error only in other files is printed as `WARNING type error outside the step's test files` and red goes on. The guard list is deduplicated by title and file (a title that repeats, or a test the run reports twice, is one `GUARD` line in `guards-<N>.md` and in the review indexes). Builds first only if `.next` is older than `src/`. The `red` event records the sha256 of `spec.md`.

## gate

`gate <slug> <step>`

Refused (`check-skip-run-set`) when `CHECK_SKIP_RUN` is set in the environment; the conveyor's own tests opt in with `FACTORY_TEST_SKIP_RUN=1`, which the gate passes on explicitly. Runs `step:packet` if the packet is missing, then `check:task`; writes `.run-logs/<slug>/gate-<step>.json` `{mech, tier, escalate, warnings, treeHash}`. Every `WARN` line of `check:task` is printed again under `WARNINGS to judge (n):` (so `step` shows which warnings the count means) and kept in `warnings`; the risk review's index lists them under `## Gate warnings` for the reviewer to judge. FAIL `tree-changed-during-gate` when the tree moved while the check ran.

## commit

`commit <slug> <step> [--attempt N] [--no-push] [--completion-fix]`

Refused on a detached HEAD, `develop`, `main` or `master`; unless the gate passed for the current tree; unless a high tier has a PASS `risk-review-<step>-a<N>.json` whose recorded tree is the current one; when anything is staged outside the declared paths; and when a changed path is not in the Step's Files, the `e2e/` files it names, `docs/features/<slug>/{events.jsonl,log.md,spec.md,impact.md}`, `package-lock.json` (when the Step lists `package.json`) or `CLAUDE.md`, `Reference.md`, `.claude/repo-profile.md` (the set `check-task.sh` accepts). Stages explicit paths (literal pathspecs), commits with `--only` those paths, `feat(<slug>): step <N> <title>` with `Factory-Run/Stage/Step/Attempt` trailers, then appends the `commit` event (it travels with the next commit) and pushes with `git push -u origin HEAD`. `--completion-fix` makes it `fix(<slug>): step <N> completion fix` with `Factory-Stage: completion-fix`.

## close

`close <slug> [--no-push]`

Removes a previous `stop.md`, renders `log.md` and commits `docs/features/<slug>/events.jsonl` and `log.md` (and nothing else) as `chore(<slug>): factory events` (`Factory-Stage: close`), then pushes. The last `commit` event is written after the last commit, and a commit cannot carry the event that names its own sha, hence this commit. Refused on a protected branch, a detached HEAD or with anything else staged; nothing to do when both files are clean. A feature run ends with `complete --finish` instead; `close` is for a thin spec's completion.

## step

`step <slug> <N> [--pr] [--no-push] [--fix <brief>]`

One task end to end. Refused (plain REFUSED, nothing run) on a detached HEAD, a protected branch or an unknown Step. Creates `.run-logs/<slug>/briefs/` and, unless the Step is already committed (OK `already-done`), removes a previous `stop.md`.

A Step whose Files add or change no `e2e/` file (a docs Step, a compiler-only Step) has no tests to write: the chain skips the build check, the test author and `red`, and goes straight to `dispatch implement` and the gate, which still runs the Step's Verify commands. Chain: build when `.next` is missing or older than `src/` (the same rule as `red`, run in the conveyor's own process with its own environment through `npm run -s verify -- --log .run-logs/<slug>/build-raw.log "npm run build"`, so the output is in the log and a digest is printed; a failed build is stop `build-failed` before any worker is dispatched, because the headless test author cannot build and its tests could not start the server) -> `dispatch tests` (its prompt says a build exists, not to run `npm run build`, and that a test that cannot run for a reason outside the tests is a note, not BLOCKED) -> `red` (FAIL `tests-pass-before-code` / `red-not-proven` / `tests-do-not-typecheck`: `dispatch tests --attempt 2` with the red output as the brief; still failing: stop `tests-not-red`) -> `dispatch implement` -> `gate` (FAIL: `dispatch fix --attempt 2` with the gate output as the brief, then `gate` again; FAIL again: stop `task-failed-twice`) -> when the gate says tier high or lists an escalation, `dispatch risk-review` (FAIL: `dispatch fix`, `gate`, `risk-review` again; FAIL again: stop `risk-review-failed`) -> `commit --attempt <the attempt that passed>`. One fix per Step: implement plus one fix are the two attempts, whichever check failed.

A worker that reports BLOCKED ends it with exit 3 (`FACTORY: step BLOCKED <station>-blocked`, the report path printed, no stop): the caller runs `revise`. Every other failure is a stop written by `step` itself: a station fault `station-fault`, a report that cannot be read `report-unreadable`, any other FAIL of a chained command its own token (an unlisted one is `step-failed`), and a REFUSED of a chained command after a worker has run (or on a resume that found a worker's files) `refused-<token>` (for example `refused-path-outside-the-step`). A REFUSED before any worker ran stays a plain REFUSED. With `--pr` (and without `--no-push`) the stop also pushes the branch and opens or updates the draft pull request, and the machine line is `FACTORY: step FAIL <token> (<pull request outcome>)`; a pull request that could not be opened never hides the token. Only commits are pushed: the work of a failed step stays in the working tree.

`--fix <brief>` is the completion fix of an already-committed Step (the feature's e2e run or the feature review failed; `complete` calls it): one `dispatch fix` with the brief file at the next attempt number after the last report for the Step, then `gate`, `risk-review` when the gate asks for it, and `commit --completion-fix`. No second attempt: a gate FAIL is stop `completion-fix-failed`, a failing review `risk-review-failed`. **A completion fix is limited to the Step's own manifest**: a fix that changes any other path is stop `refused-path-outside-the-step` and, with `--pr`, a draft pull request; the work is not committed.

Resume (run the same command): the Step has a `Factory-Step` trailer in the branch history: OK `already-done`. A `red` event with outcome `pass` for the Step that recorded the sha256 of `spec.md` as it is now and a DONE `tests-<N>-a1` report: tests and red are skipped; then a DONE `implement-<N>-a1` report skips the first implementation and a DONE `fix-<N>-a2` report means attempt 2 was already made. A `spec.md` that changed since (a revision after BLOCKED) runs the test author again. Rerun after a stop `tests-not-red` (the Step's latest `red` event failed and test author reports exist): the stop is cleared, the build check runs, then `red` is judged first on the tree as it stands; if it holds, no test author runs and the Step goes on to `implement`; if not, the test author continues from the next attempt number after the highest `tests-<N>-a<k>` report (reports `a1` and `a2` give `a3`, with the red output as its brief, then `a4`), two tries per run, never over an existing report; a second failure is again `tests-not-red`. The gate and the reviews always run again, since a verdict belongs to the tree it ran on.

## revise

`revise <slug> --brief <report> [--pr] [--no-push]`

The answer to a BLOCKED worker, with the limit in code. **Plan corrections** (`planCorrection.ts`): the writer is handed a brief (`.run-logs/<slug>/briefs/spec-revise-a<N>.md`) that names the blocked report and says how many rule revisions and plan corrections are left. A revision whose spec changes only Section 8 and the Version history (the rules before `## 8.` are byte-for-byte the same, the header's Version row aside and the cells of a `Step` or `Steps` column left out in a traceability table (one that also has an `E2E`, `E2E ID` or `AC` column), since which Step delivers a row is the plan: moving a test row to another Step is a correction) and brings no existing screen into a Step (a path under `src/app/` that the branch already holds, newly listed in any Step's Files: changing one changes what the owner sees) is committed as `docs(<slug>): correct the plan after a blocked task` (`Factory-Stage: correct`, OK `plan correction <n>/3 ...`). It does not count toward the two rule revisions; three are allowed per feature. A writer that changed nothing counts as a rule revision. With the two rule revisions used, the brief says only a plan correction is allowed. A writer that changes a rule anyway, changes nothing or reports BLOCKED has its edits undone and is stop `revisions-exhausted`; with all three corrections also used, the stop comes before any writer runs. Refused on a protected branch, a detached HEAD, a missing brief or a spec with no Section 8. Counts the revisions already made (commits `docs(<slug>): revise the spec after a blocked task`, the count `brief` shows). At two: stop `revisions-exhausted` (a draft pull request with `--pr`, none with `--no-push`; no worker runs). Right before the revision's commit, any staged file of the blocked Step (a test the run locked by staging it) is unstaged, since the discard removes it and the commit refuses anything else staged (a revise that stops earlier leaves the lock as it was); the brief tells the writer that the blocked work is thrown away, so a file the last commit does not hold stays `add`. Otherwise `dispatch spec-revise` at the next free attempt number (one above the highest `spec-revise-feature-a<N>.json` report, so the spec stage's review-apply revise report is never overwritten; `dispatch spec-revise` without `--attempt` does the same) with the report as the brief (a writer that reports BLOCKED: stop `spec-blocked`), commits `docs/features/<slug>/spec.md` and `impact.md` by explicit path (`--only`, literal pathspecs) as `docs(<slug>): revise the spec after a blocked task` (`Factory-Stage: revise`; an empty commit when the writer changed nothing, so the limit is still reached), then copies the blocked step's reports (`<station>-<N>-a<k>.json`) to `.run-logs/<slug>/reports/superseded/<name>.r<revision>.json` (revision = the count after this revise; the output says where they went, and the rerun's `a1` reports are written fresh over the discarded ones, so the brief that served the revise is never lost), then runs the discard of the blocked step (the first one with no commit) with the manifest it had **before** the writer ran together with the one after, so a revision that drops a file from the Step's Files still discards it and a correction that adds a file the blocked worker already changed restores it, and `check-tree` (a leftover that is neither bookkeeping nor the revised Step's is stop `dirty-tree`). Right after the commit the branch is pushed with `git push -u origin HEAD`, as `commit` does (no retry; a failed push is stop `push-failed`), unless `--no-push`. OK `revision <n>/2 committed <sha>; step <N> discarded and pushed` (`(not pushed)` with `--no-push`); the caller runs the same `step` again. A `discard` that refuses (the owner's files are dirty) is stop `refused-dirty-outside-the-step`.

## complete

`complete <slug> --verify [--pr] [--no-push]` and `complete <slug> --finish [--no-push]`

Completion, in two commands because the orchestrator writes `.run-logs/<slug>/completion.md` (the summary only it has) between them. Both are refused unless every Step has a commit and the branch is not protected.

`--verify`: the build and the feature's own e2e spec, never the full suite, through `npm run -s verify -- --log .run-logs/<slug>/completion-raw.log "npm run build && npx playwright test e2e/<slug>.spec.ts"`, its digest kept in `.run-logs/<slug>/briefs/completion.txt`. A failure gets **one** completion fix (`step <last> --fix` with that digest) and a second run into `completion-2.txt`; still failing: stop `completion-e2e-failed`. Then `log.md` is rendered (the reviewer reads its events and decisions) and `dispatch feature-review` runs with the latest digest as its brief; a FAIL gets **one** completion fix (`step <last> --fix` with the review report) and one more review; a second FAIL: stop `feature-review-failed`. The one fix of each phase is recorded as a `completion` event (`e2e-fix`, `review-fix`; also `e2e-pass`, `review-pass`), so repeating the command never makes a second fix: a phase that fails again is a stop at once. After the review's fix the build and the feature's spec run again (into `completion-2.txt` or `completion-3.txt`) before the second review; a failing run is stop `completion-e2e-failed`. A fix that is BLOCKED is stop `completion-fix-failed`, and the fix's uncommitted files are discarded (`discard`'s routine on the last Step's manifest; its reports stay). The passing review is recorded as `review-pass` with the HEAD it reviewed in the event's `detail`. A completion fix is limited to the last Step's manifest (see `step --fix`). `--pr` makes a stop open the draft pull request.

`--finish`: refused `completion-summary-missing` unless `.run-logs/<slug>/completion.md` exists, then refused `completion-not-verified` unless the last `review-pass` event records a HEAD at or after the slug's last `feat(<slug>):`/`fix(<slug>):` commit (so a feature review that failed, never ran, or reviewed older code cannot be finished; `stop.md` is left as it is). Then removes a previous `stop.md`, renders `log.md` and commits it with `events.jsonl` as `docs(<slug>): mark implementation complete` (`Factory-Stage: complete`; made empty when both files are clean, since that commit is how the pipeline knows the feature is done), then `git push -u origin HEAD` unless `--no-push`; a rejected push is stop `push-rejected`. Run again after it succeeded: OK `already committed`, only the push is repeated. A completion fix committed after that commit (a later `--verify` made one, and passed) gets the log and events rendered and committed again as `chore(<slug>): factory log after a completion fix` (once; OK `committed <sha> (log renewed after a completion fix)`).

## check-tree

`check-tree <slug>`

OK when the tree holds nothing but the factory's own bookkeeping (`docs/features/<slug>/events.jsonl` and `log.md`, `AGENTS.md`, `next-env.d.ts`, the run logs), the feature's `spec.md` and `impact.md`, and the unfinished step's own work (a stopped or dead run that `step` resumes: OK `clean apart from the work of step <N>`). Anything else, an untracked story included, is REFUSED `dirty-tree`; the paths are printed and kept in `.run-logs/<slug>/briefs/dirty-tree.md`, which is the detail of the stop the caller writes. Writes nothing else; takes no lock.

## discard

`discard <slug> <N|current>`

Throws away Step N's uncommitted work (`current` is the first Step with no commit). Refused on a protected branch or a detached HEAD, and `step-already-committed` for a Step that has a `Factory-Step` commit. Takes the lock and reads `git status --porcelain -z -uall`. A dirty path is Step N's when it is in the Step's manifest (its Files, the `e2e/` files of its `Tests` field and its Verify commands, `package-lock.json` when it lists `package.json`); `events.jsonl` and `log.md` of the slug, `AGENTS.md`, `next-env.d.ts` and the run logs are bookkeeping and left alone. Any other dirty path is the owner's: the command prints it (`kept (not step N's): ...`) and is REFUSED `dirty-outside-the-step` **before changing anything**. Otherwise it restores the tracked paths (`git restore --source=HEAD --staged --worktree`, literal pathspecs; a path new in the index or marked intent-to-add is removed with `git rm -f`; the old path of a rename is restored unless it is bookkeeping, which is never restored) and removes the untracked ones, by explicit path (never `git clean`, never a glob), and deletes Step N's own run-log files: its reports (`<station>-<N>-a<k>.json`), `gate-<N>.json`, `step-<N>.md` and its briefs. Other steps' reports, `completion.md`, `run-id` and `factory.lock` are kept. It prints what it restored and removed.

## stop

`stop <slug> <token> [--detail <file>] [--pr]`

Writes `.run-logs/<slug>/stop.md` and a `stop` event. The token is one of `stops.ts` (§ Stops); any other is REFUSED `unknown-stop-token`. With `--pr` (checked first: refused on a detached HEAD or a protected branch, before anything is written): pushes the branch, then opens a **draft** pull request into `develop` with `gh api repos/<owner>/<repo>/pulls` (REST only; owner and repo are the last two segments of `remote.origin.url`; `$FACTORY_GH_BIN` replaces `gh`). If a pull request from this head is already open its body gets the new stop section appended with a `PATCH`; when that would pass the size limit the old body is clipped, never the newest section. **The pull request body carries no raw output**: the token, the run id, the step and attempt, the path of the detail file (which is not committed) and at most ten failing lines of it (`FAIL`, `NOT PROVEN`, `PASSES before the code`, `REFUSED`, `MECH: FAIL`, a failed test's title; a line that looks like an environment value, a secret (a run of 24 or more letters, digits, `_` or `-`, `KEY: "value"`, a quoted JSON pair under a secret-sounding name, a bearer value) or a path outside the repository is dropped), then the `brief` output. `stop.md` keeps the whole detail. A failed push is FAIL `push-failed`, a failed `gh` call FAIL `gh-failed` (the stop stays written). Never marks ready, never merges. Only commits are pushed. `stop.md` lives from the stop until the next `step` (not already-done), `revise`, `complete` or `close` removes it.

## log

`log <slug>`

Renders `docs/features/<slug>/log.md`, the one record of a run that reaches the pull request: `## Events` (one row per event), `## Steps` (attempts, outcome; the stops), `## Decisions and deviations` (per Step, the `decisions` and `deviations` of the DONE `implement`/`fix` reports, one line each; `None reported.` when there are none), `## Totals` (events, wall time, tokens by model) and, when `.run-logs/<slug>/completion.md` exists, `## Completion` (its text, headings turned into `###`). Deterministic, overwrites the file, carries no prompt, no worker summary and no raw gate output. REFUSED when there are no events. Rendered by `complete --finish`, `close` and on demand; a consumer cuts a section out by its heading, for example `awk '/^## /{p=($0=="## Completion")} p' docs/features/<slug>/log.md`.

## brief

`brief <slug>`

Steps done/total (from `Factory-Step` trailers), the current step and attempt, the last gate, any open stop and the limits used (spec revisions counted from the `revise` commits).

## Stops

A stop is a `stop` event, `.run-logs/<slug>/stop.md` and, unless the run is `local`, a draft pull request into `develop`. The tokens are the list in `scripts/factory/stops.ts`; a command that writes a stop, and `stop` itself, refuse any other. `e2e/factory-stop.spec.ts` checks that this table and the orchestrator agent's name exactly that list. Every stop ends the run; a caller asks the user only then.

| Token | When |
| --- | --- |
| `dirty-tree` | before any work: `check-tree` found changes that belong to neither the unfinished step nor the factory's own files |
| `environment-not-ready` | before any work: `npm ci`, `npx next typegen` or the Playwright browser install failed |
| `spec-blocked` | the spec writer reported BLOCKED (`revise`, or the agent's spec stage) |
| `revisions-exhausted` | `revise`: two rule revisions already committed and no plan correction could answer (none left, or the writer needed a rule change) |
| `completion-e2e-failed` | `complete --verify`: the build and the feature's own e2e spec still fail after one completion fix |
| `completion-fix-failed` | a completion fix was BLOCKED, or its gate failed |
| `feature-review-failed` | `complete --verify`: the feature review failed again after one completion fix |
| `push-rejected` | `complete --finish`: the push after the last commit was rejected |
| `design-failed` | `design`: the designer was blocked, or the lint, the review or the design tests still failed after the second attempt |
| `narrows-done` | `step`: a decision in the story or spec narrows the intent's definition of done (§6); only the owner can drop part of it |
| `narrows-malformed` | `step`: a `[auto: narrows …]` tag in the story or spec is malformed |
| `design-incomplete` | `design --check-complete`: a path the design adds is missing, or the design's boundary tests fail |
| `acceptance-failed` | `/agentic-run`: `/agentic-accept` reported STOP, the intent's definition of done is not met |
| `thermos-failed` | `/agentic-run`: the thermos stage ended `Result: stop` with an open blocking finding |
| `needs-owner-decision` | `/agentic-run`: a stop no pre-approved intent decision settles (a dependency, a setting, an outside service, a human-only item) |
| `tests-not-red` | `step`: the test author's second attempt still gave no proven red check |
| `task-failed-twice` | `step`: the gate failed after the one fix |
| `risk-review-failed` | `step`: the risk review failed after the one fix |
| `review-incomplete` | `step` or `complete --verify`: a risk or feature review came back twice without the conveyor's input brief and every part file it lists in its `read`, so it never saw the whole diff |
| `station-fault` | a worker faulted twice (non-zero exit, timeout, error answer or an answer that does not match its schema) |
| `report-unreadable` | a worker's report file could not be read |
| `gate-unreadable` | the gate's verdict file could not be read |
| `build-failed` | `red`, or `step` before the test author, could not build first |
| `tests-pass-before-code` | `red`: a locked test passes before any code |
| `red-not-proven` | `red`: no proof that the tests run and fail |
| `tests-do-not-typecheck` | `red`: a test file the Step added or changed fails `tsc`; the test author retries like `red-not-proven` |
| `gate-output-unreadable` | `gate`: `check:task` printed no verdict |
| `tree-changed-during-gate` | `gate`: the tree moved while the check ran |
| `mech-fail` | `gate`: the mechanical check failed |
| `packet-failed` | `step:packet` failed |
| `git-add-failed` | `commit` or `design`: `git add` failed |
| `git-commit-failed` | `commit`, `close`, `revise`, `complete` or `design`: `git commit` failed |
| `push-failed` | `commit`, `close`, `revise`, `complete` or `design`: the push failed |
| `lock-not-taken` | the lock could not be taken |
| `event-invalid` | an event did not match its schema (a conveyor bug) |
| `step-failed` | any other failure of a chained command (the reason is in the detail) |
| `refused-<token>` | a chained command refused after a worker had run (for example `refused-path-outside-the-step`, `refused-staged-outside-the-step`, `refused-dirty-outside-the-step`) |

## Files

- `cli.ts`: argument dispatch and the machine line. `dispatch.ts`, `gates.ts` (red, gate, commit, close), `step.ts`, `revise.ts`, `complete.ts`, `tree.ts` (check-tree, discard), `stop.ts` (stop and the draft pull request), `stops.ts` (the token list), `log.ts`, `brief.ts`, `spec.ts` (Section 8 reader), `lib.ts` (verdicts, git, lock, events, `capture` of printed lines).
- `stations.ts`: the one station table (agent, tier, turn cap, permission mode, tools, report kind).
- `schemas/*.json`: one per report kind plus `event.json`. `schema.ts` is the small checker (no dependency).
- `docs/features/<slug>/events.jsonl`: one event per line (`dispatch`, `fault`, `gate`, `red`, `commit`, `stop`, `completion`); no prompt text, report text or dollar figure. Committed with the next commit; the last events by `complete --finish` (or `close`). State of a run is the `Factory-*` commit trailers, `events.jsonl` and the reports and briefs under `.run-logs/<slug>/`.
- `.run-logs/factory.lock`: the pid of the running command (`step` takes it once and the commands it chains reuse it), linked into place from a private file so it is never empty; an unreadable lock younger than 5 s counts as held; a dead pid is taken over with a warning, a live one refuses.
- `.run-logs/<slug>/run-id`: the run id (or `$FACTORY_RUN`).
- `$FACTORY_CLAUDE_BIN` replaces `claude`, `$FACTORY_GH_BIN` replaces `gh` (the tests use stubs).

Tests (node only: no build, no server): `npx playwright test e2e/factory-conveyor.spec.ts e2e/factory-step.spec.ts e2e/factory-stop.spec.ts e2e/factory-design.spec.ts`. They share `e2e/support/factory-fixtures.ts`; `scripts/needs-server.ts` lists the three conveyor specs and treats every `e2e/*-design.spec.ts` (the design stage's own and each goal's boundary tests) as node-only too.

## The agent's input

`factory-orchestrator` takes the slug and optional flags: `local` (never push, never open a pull request: `--no-push` on `step`, `revise` and `complete`, no `--pr`, no `git push`, `stop` without `--pr`) and `restart` (a fresh start: committed steps stay; `discard <slug> current` throws away the unfinished step's uncommitted work and its run-log files, and the run goes on from that step). The agent file is the only build procedure: setup (`check-tree`, environment), the spec stage (it follows `/spec-this` steps 2 to 5), `step` per task with `revise` on BLOCKED, writing `completion.md`, and `complete`.
