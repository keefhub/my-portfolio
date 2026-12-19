# Stop routing: every blocker goes back to the orchestrator

Owner's ruling (2026-12-18): when the factory is blocked, or meets any other blocker, the blocker goes back to the
orchestrator, which decides it and carries on. The owner is not asked and the run does not stop for them. This
replaces every older line in the skills, the agents, the profile and `CLAUDE.md` that says a stop ends the run, asks
the user or waits for the user.

The **orchestrator** is the chat session that started the run (`/ship-this`, `/agentic-run`, `/run-this`, `/do-this`).
The `factory-orchestrator` agent still reports `STATUS: STOPPED` with the token and the detail path. That report goes
to the chat session, which decides as below and dispatches the agent again. A worker that reports `BLOCKED` still goes
to `npm run factory -- revise` first, as before.

## What the orchestrator does

1. **Read the detail.** Read `.run-logs/<slice>/stop.md`, the report it names and, where it helps, the files a finding
   names. The orchestrator may read these to decide. It still writes no production code or tests itself: every change
   goes through a conveyor command, so the tests, the gate and the reviews still check it.
2. **Decide**, using the table below. Record the ruling in a brief under `.run-logs/<slice>/briefs/` (what was found,
   the decision, why). A decision that changes what is built is recorded in the spec as `[auto: orchestrator]` through
   `spec-revise` or `revise`.
3. **Resume** with the command the table names, then continue the run from the disk.
4. **Draft pull request.** A conveyor command that wrote a stop may already have opened a draft pull request. That is
   fine: the run continues on the same branch, and the pull request step updates it (and marks it ready once
   everything is green). It is never a reason to wait.

| Stop | The orchestrator's decision |
| --- | --- |
| `feature-review-failed`, `completion-e2e-failed`, `completion-fix-failed` | Add one fix Step for each blocking finding or failure with `npm run factory -- thermos-fix <goal> <id> --kind bug\|structure --brief <ruling> --files <paths> --pr`. Outside a goal, use `revise <slice> --brief <ruling>` to add a fix Step, then `step` and `complete`. |
| `task-failed-twice`, `risk-review-failed`, `tests-not-red`, `red-not-proven`, `tests-pass-before-code`, `tests-do-not-typecheck`, `regression-tag-misused`, `mech-fail` | Rule on the cause (the plan, the Step's Files, a wrong test row) through `revise <slice> --brief <ruling>`. If the plan was right, run `discard <slice> current` and then the same `step` again. |
| `spec-blocked`, `revisions-exhausted`, `thermos-fix-refused` | Decide the open question yourself and send it as a ruling (`spec-revise --reason ruling`). With the revisions used up, make it a plan correction, or add a fix Step with `thermos-fix`. |
| `narrows-done`, `narrows-malformed` | Remove the narrowing: have the spec writer (or the story author, for a story) build the full capability the intent names, or correct the tag. Never drop part of the definition of done. |
| `needs-owner-decision` | Choose the way that needs nothing intent §4 does not approve: no new dependency, setting or outside service, and no secret. Record it as `[auto: orchestrator]` and continue. A human-only item (§7) is listed in the pull request. It is never waited for. |
| `design-failed`, `design-incomplete` | Dispatch the `pipeline-designer` with a brief naming the failure, to amend the design and its structure-only tests, then run the design stage again. |
| `acceptance-failed`, `thermos-failed` | Turn each failing outcome or open finding into a fix Step with `thermos-fix`, then run acceptance or thermos again. |
| `push-rejected`, `push-failed` | Fetch the branch and merge it with no edit, as the session's git rules say (never force), then push again. |
| `dirty-tree` | Commit the run's own leftover files by path, or `discard` an interrupted step's work, then run again. |
| `environment-not-ready`, `build-failed`, `station-fault`, `report-unreadable`, `gate-unreadable`, `gate-output-unreadable`, `tree-changed-during-gate`, `lock-not-taken`, `packet-failed`, `git-add-failed`, `git-commit-failed`, `step-failed`, `event-invalid`, `refused-<token>` | Fix the cause (reinstall, rebuild, clear a stale lock, remove a stray file, correct the plan with `revise`), then run the same command again. |

## The limits that still hold

The orchestrator decides. It never decides past these, and it never waits for the owner because of them either:

- No secret is written and `.env` is never read. A setting only the owner can set is listed in the pull request, and
  the run goes on without it (the stand-in in tests, the feature off without its key).
- Nothing outside intent §4 is added (dependency, setting, outside service). The orchestrator picks a way without it.
- No test's behaviour assertion is loosened, skipped or deleted to get past a stop. A structure-only assertion may be
  amended through the designer, as `/agentic-run` § Thermos stage says.
- No force push, no merge, no approval and no push to `develop`, `main` or `master`. A human still merges.
- **No endless loop.** At most three rulings for the same stop on the same slice. After the third, that item is left
  open and listed first in the pull request, and the run moves on to the next slice. A pull request with an open item
  stays a draft.
