# Factory settings file: decomposition

- **Intent:** `docs/requirements/factory-config-seam-intent.md`
- **Date:** 2026-12-17

## Restatement

The factory reads the six repository facts (build command, feature-test command, test folder and file names, protected branches and pull-request base, documentation files, single-test command pattern) from one root settings file, stops loudly when it is bad, and behaves exactly as today with this repository's values (intent §1).

## Impact analysis

### Touched modules

| Path | read / write | Why |
| --- | --- | --- |
| `factory.config.json` (new, repo root; absent today) | write | The settings file; names, commands and paths only |
| `scripts/factory/` (new loader module, e.g. `config.ts`) | write | One reader; validates and stops with file and key named |
| `scripts/factory/complete.ts:80` | write | Build and feature-test commands |
| `scripts/factory/designModel.ts:10`, `thermosFix.ts:136`, `stations.ts` | write | Test folder and test-file names; station tool lists derived from them |
| `scripts/factory/spec.ts:99`, `scripts/check-spec.sh`, `scripts/check-task.sh` (single-test lines only) | write | Single-test command pattern |
| `scripts/factory/lib.ts:115`, `reviewInput.ts:29`, `stop.ts:144` | write | Protected branches, pull-request base |
| `scripts/guard-bash.sh:67-68` | write | Reads config with node/jq; falls back to today's values when unreadable |
| `scripts/factory/gates.ts:386` (`DOC_EDITS`) | write | Documentation files |
| `scripts/factory/dispatch.ts:83` | write | Workers cannot write the settings file (same refusal as `.claude/settings*`) |
| `docs/factory/conveyor.md`, `.claude/repo-profile.md` | write | Name the file and its six facts |
| `e2e/factory-*.spec.ts` (12) | read | Must still pass unchanged in meaning |

### New surface

One file, `factory.config.json`, and one loader module. No endpoint, screen, table, dependency or environment variable. Nothing is persisted today for these facts; they are literals in code.

### Migration risk

None for data. Behavioural risk: a wrong default or a mistyped value changes gate or guard behaviour; covered by the identical-behaviour constraint and negative tests.

### What already covers part of this

`guard-bash.sh` already honours `PROTECTED_BRANCHES` from the environment and uses node/jq; `dispatch.ts` already refuses worker writes to `.claude/settings*`. `docs/factory/sharing.md` § The seam lists the six facts.

## Slices

| Slug | Title | User goal | Intent lines served | Scenarios (est.) | Depends on | Needs (intent §4) |
| --- | --- | --- | --- | --- | --- | --- |
| factory-reads-build-and-test-settings | Settings file drives build and feature-test commands, test folder and single-test pattern | The owner sees the build command, feature-test command, test folder/names and single-test pattern in one file, and the conveyor uses them; a bad file stops the conveyor | §1, §5 bullets 1, 3, 5, 6; §6 line 1 | 6 | none | None |
| factory-reads-branch-settings | Settings file drives protected branches and pull-request base, guard included | The owner sees the protected branches and PR base in the file; the guard and conveyor use them and never weaken when the file is unreadable | §1, §2.4, §5 bullets 1, 2, 3, 4; §6 line 1 | 5 | factory-reads-build-and-test-settings | None |
| factory-reads-doc-file-settings | Settings file drives documentation files and the docs name all six facts | The owner sees the doc files in the file; the gate treats them as documentation; conveyor.md and repo-profile.md describe the file | §1, §5 bullets 1, 3; §6 lines 1–2 | 3 | factory-reads-branch-settings | None |

## Run order

| # | Slug | Why here | Status |
| --- | --- | --- | --- |
| 1 | factory-reads-build-and-test-settings | Creates the file, the loader, the loud failure and the worker write block that the others reuse; one visible result: a changed build/test value changes the run | written |
| 2 | factory-reads-branch-settings | Highest-risk fact (protection of live branches); needs the loader and the guard fallback pattern | written |
| 3 | factory-reads-doc-file-settings | Smallest fact; last so the docs can name all six | written |

## Coverage of the intent

| Intent line (§5 constraint or §6 definition of done) | Slice(s) |
| --- | --- |
| §5 same behaviour with current values | all three |
| §5 develop/main/master protected, PR base develop | factory-reads-branch-settings |
| §5 missing/unreadable/wrong file stops the conveyor naming file and key | factory-reads-build-and-test-settings (loader), extended in the other two for their keys |
| §5 guard never weaker when file unreadable | factory-reads-branch-settings |
| §5 worker cannot write the file | factory-reads-build-and-test-settings |
| §5 no secret, no dependency | all three (loader uses node only) |
| §6 twelve factory specs pass | all three |
| §6 docs name the file and six facts; typecheck, lint:new, build pass | factory-reads-doc-file-settings |

## Decisions

1. [auto] Number of slices: three, one per group of facts, each runnable by changing one value in the file; a single slice was rejected as too large for one spec. Why: sizing tests; a loader-only slice would be a layer-only foundation.
2. [auto] File name and format: `factory.config.json` at the root, as in `docs/factory/sharing.md`. Why: readable by node and jq (intent §8).
3. [auto] Key names: `commands.build`, `commands.featureTest` (with `{slug}`), `commands.singleTest`, `testDir`, `testFileTemplate`, `protectedBranches`, `prBase`, `docFiles`, as in sharing.md. Why: intent leaves names to the agent; reuse the decided ones.
4. [auto] Failure rule: the loader throws with the file path and bad key; the conveyor turns it into a stop. Why: intent §5 bullet 3.
5. [auto] Guard fallback: if the file cannot be read the guard uses `develop main master` and base `develop`; the `PROTECTED_BRANCHES` environment variable still wins as today. Why: intent §5 bullet 4 and §8 precedent.
6. [auto] Worker write block: add the settings file to the existing `dispatch.ts` refusal. Why: intent §8 precedent.
7. [auto] The negative tests (bad file refused, weakened protection refused, file actually read) are scenarios inside the slices, not separate done lines. Why: intent §8.
8. [auto] `scripts/check-task.sh` is touched only for the single-test pattern line; no core/repo split. Why: non-goal §3.

## Human-only

- The owner reviews and merges the pull request; no factory step edits the settings file after it is merged.
- Creating the shared factory repository and the first other repository are the owner's later steps and are not part of this run.

## Rejected splits

- Loader slice, then consumer slices: the loader alone has no behaviour an owner could act out (layer-only).
- One slice per fact (six): too small to be worth a spec each; facts grouped by the code they touch.

## Open findings

None.
