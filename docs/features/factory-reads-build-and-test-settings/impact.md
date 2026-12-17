# Factory Reads Build And Test Settings — Impact

> Spec: [spec.md](spec.md). Date: 2026-12-17.

## Files

| Path | Class | Verified | Callers affected | Why |
| ---- | ----- | -------- | ---------------- | --- |
| `factory.config.json` | add | `git ls-files` finds none | read by `config.ts` only (guard-bash.sh in a later slice) | The settings file |
| `scripts/factory/config.ts` | add | `git ls-files` finds none | every conveyor module below | Reader, checker, derived helpers |
| `scripts/factory/configCli.ts` | add | `git ls-files` finds none | `cli.ts` command table | `factory config <key>` |
| `e2e/factory-reads-build-and-test-settings.spec.ts` | add | `git ls-files` finds none | none | This slice's tests |
| `scripts/factory/cli.ts` | change | opened: `chdir(repoRoot())` then the command table | every `factory` command | Load before any command; register `config` |
| `scripts/factory/complete.ts` | change | opened: line 80 holds the build-and-test literal | `/do-this` completion; `e2e/factory-completion.spec.ts` | `completionCommand` |
| `scripts/factory/gates.ts` | change | opened: `buildIfStale` line 74, `isNewTest` line 112, `DOC_EDITS` line 386 | `git grep buildIfStale`: gates, complete | build command, `isTestPath` (also replaces the `^e2e/` literal in `cmdRed`, line 180), `ownerFileChanges` |
| `scripts/factory/guards.ts` | change | opened: `e2e` join line 62 | gates | test path through `testFile`/`isTestPath` |
| `scripts/factory/spec.ts` | change | opened: pattern line 99, e2e path regex line 107 | `step.ts`, `check-task` parity (E2E-30 of factory-conveyor) | `singleTestOf`, `testPathPattern` |
| `scripts/factory/step.ts` | change | opened: `/^e2e\//` line 74 | `factory step` | `isTestPath` |
| `scripts/factory/stations.ts` | change | opened: tool lists with `e2e/**`, `npx playwright test*` | `git grep STATIONS`: dispatch, design, gates, step, 2 specs | tokens and `stationTools` |
| `scripts/factory/dispatch.ts` | change | opened: lines 98, 107, 172, 207 | every station dispatch | resolved tools, `--disallowedTools`, build prompt line |
| `scripts/factory/designModel.ts` | change | opened: lines 10, 160 | `design.ts`, `factory-design.spec.ts` | `testFile`, single-test command |
| `scripts/factory/thermosFix.ts` | change | opened: lines 134-140, 241-242 | `factory-thermos-fix.spec.ts` | test paths and single-test text |
| `scripts/check-task.sh` | change | opened: lines 267, 282, 290; marker line 207 | `/do-this` gate; autonomy and retries specs | read build and single-test through the CLI |
| `scripts/check-spec.sh` | change | opened: lines 241, 283; CLI vars lines 59-60 | `/spec-this` lint | single-test through the CLI |
| `e2e/support/factory-fixtures.ts` | change | opened: `makeRepo` line 245 | all factory specs on `makeRepo` | `REPO_SETTINGS`, `writeFactoryConfig` |
| `e2e/factory-stations.spec.ts` | change | `git ls-files` | itself | read lists through `stationTools` |
| `e2e/factory-autonomy.spec.ts` | change | line 74 runs `check-task.sh` in a hand-built repo | itself | write and commit the file |
| `e2e/factory-retries.spec.ts` | change | line 30 same | itself | write and commit the file |
| `scripts/guard-bash.sh` | don't-touch | design: next slice | none | Branch facts |
| `scripts/needs-server.ts`, `playwright.config.ts` | don't-touch | design Modules | none | Playwright's own configuration |
| `CLAUDE.md`, `docs/factory/*.md`, `.claude/repo-profile.md` | don't-touch | story Out of Scope | none | Docs slice is later |
| `e2e/repo-policy.spec.ts`, `docs/approved-dependencies.json` | read-only | opened: secret shapes and dependency policy | none | cover E2E-16 |

## Safety facts

| Change | Safety fact | Level reached (1–5) | Proof |
| ------ | ----------- | ------------------- | ----- |
| Load in `cli.ts` | A load without the file in the tree refuses this Step's own gate and commit, so file, `config.ts` and load share Step 1 | 2 | Design Modules; `cli.ts` runs `chdir` then the command |
| `config.ts` helpers | No cycle: `config.ts` imports only `node:` modules, while `lib.ts` imports it | 2 | Design B2; `git grep "from \"./lib\"" scripts/factory` to be re-run by the implementer |
| `check-task.sh` CLI calls | A CLI call above the `# ---- the diff` marker would break `factory-conveyor.spec.ts` E2E-30 | 2 | marker at `check-task.sh:207`; Step 2 Stop-if |
| `singleTestOf` | With the repo values it equals `/^(npx playwright|npm run build && npx playwright)/` | 3 | Walked over `spec.ts:99` and `check-task.sh:267`; Step 4 Stop-if |
| Worker block | The file is the owner's only once `HEAD` holds it, so Step 1 may create it | 2 | Design `settingsFileAtHead`; E2E-13 to E2E-15 |
| Hand-built fixtures | `factory-autonomy` and `factory-retries` run `check-task.sh`, which now needs the file | 2 | spec lines above; Step 1 files |

**Risks**: a spec outside `makeRepo` that runs the CLI is refused for a missing file (`dispatch.ts`/`cli.ts`; likelihood low, cost one red test; Step 1 Stop-if). The new spec needs `next start` (D8). A stale `.next` from a changed build command is the owner's concern.
**Before merge**: E2E-03 and the existing factory specs in Step 4's Verify show nothing changed with the repo values.
