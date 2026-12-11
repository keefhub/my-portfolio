# The conveyor CLI

`npm run factory -- <command> ...` (`tsx scripts/factory/cli.ts`). Every command prints human lines and ends with one machine line:

    FACTORY: <command> <OK|REFUSED|FAIL> <short reason>

Exit codes: 0 OK, 1 FAIL (the work ran and failed), 2 REFUSED (a precondition was not met; nothing was done).

| Command | Does |
| --- | --- |
| `dispatch <station> <slug> [step] [--attempt N] [--level L1..L4] [--brief <file>] [--timeout-min M]` | One headless `claude -p` worker. Refused if the agent file is missing or its `model:` differs from `stations.ts`. The prompt is paths and ids only. The answer is validated against `schemas/<report>.json`; a fault (non-zero exit, timeout, `is_error`, missing or invalid structured output) is retried once, then FAIL `station-fault`. Writes `.run-logs/<slug>/reports/<station>-<step\|feature>-a<N>.json` |
| `red <slug> <step>` | Runs the Step's single-test commands on the tree that holds the new tests and no code. OK only if the report was read, at least one test ran, none was skipped, the run had no errors and every test failed; else FAIL `tests-pass-before-code` or `red-not-proven`. Builds first only if `.next` is older than `src/` |
| `gate <slug> <step>` | `step:packet` if the packet is missing, then `check:task`; writes `.run-logs/<slug>/gate-<step>.json` `{mech, tier, escalate, treeHash}` |
| `commit <slug> <step> [--attempt N] [--no-push]` | Refused on a detached HEAD, unless the gate passed for the current tree (the gate itself FAILs `tree-changed-during-gate` if the tree moved while `check:task` ran), a high tier has a PASS `risk-review-<step>-a<N>.json` whose recorded `treeHash` (written by `dispatch risk-review`) is the current tree, nothing is staged outside the declared paths, and every changed path is in the Step's Files, the `e2e/` files it names or `docs/features/<slug>/{events.jsonl,log.md,PROGRESS.md}`; refused on `develop`, `main`, `master`. Stages explicit paths (literal pathspecs), commits with `--only` those paths, `feat(<slug>): step <N> <title>` with `Factory-Run/Stage/Step/Attempt` trailers, then appends the `commit` event (with the sha; a failed commit appends a `fault` event instead), which travels with the next commit, pushes with `git push -u origin HEAD` |
| `stop <slug> <reason> [--detail <file>]` | Writes `.run-logs/<slug>/stop.md` and a `stop` event. Opening the draft pull request stays with the skills |
| `brief <slug>` | Steps done/total (from `Factory-Step` trailers), current step and attempt, last gate, open stop, limits used |

## Files

- `stations.ts`: the one station table (agent, tier, turn cap, permission mode, tools, report kind).
- `schemas/*.json`: one per report kind plus `event.json`. `schema.ts` is the small checker (no dependency).
- `docs/features/<slug>/events.jsonl`: one event per line (`dispatch`, `fault`, `gate`, `red`, `commit`, `stop`); no prompt text, report text or dollar figure. Committed with the next task.
- `.run-logs/factory.lock`: the pid of the running command; a dead pid is taken over with a warning, a live one refuses.
- `.run-logs/<slug>/run-id`: the run id (or `$FACTORY_RUN`).
- `$FACTORY_CLAUDE_BIN` replaces `claude` (the tests use a stub).

Tests: `npx playwright test e2e/factory-conveyor.spec.ts` (node only, no build, no server).
