# Factory Reads Build And Test Settings — Feature Specification

> Story: [story.md](story.md). Impact: [impact.md](impact.md). Design: docs/requirements/factory-config-seam-design.md.
> Version 2 · 2026-12-17

## 1. Scenarios

The story's Gherkin scenarios are the acceptance criteria; each is named here with the rows that prove it.

| Scenario (story.md) | Test rows |
| --- | --- |
| The factory behaves as before when the file holds this repository's values | E2E-01, E2E-02, E2E-03 |
| The owner changes the build command and the next completion run uses it | E2E-04 |
| The owner changes the feature-test command and the test folder | E2E-05, E2E-06, E2E-07 |
| The spec checker recognises the owner's single-test command | E2E-08, E2E-09, E2E-17 |
| A settings file that is missing or cannot be read stops the factory | E2E-10, E2E-11 |
| A settings file with a wrong value stops the factory and names the key | E2E-12 |
| A factory worker cannot change the settings file | E2E-13, E2E-14, E2E-15 |
| The settings file and its reader hold no secret and add no dependency | E2E-16 |

## 2. Decisions

- D1 — The file is `factory.config.json` at the repository root, JSON, keys exactly as the design's file block shows. Slice 1 writes it with all eight keys at this repository's values; later slices only add rules for keys already in it. [auto]
- D2 — Settings load once per command, right after `process.chdir(repoRoot())` and before any command runs (`stop`, `log`, `brief` included), so a bad file is loud everywhere and an edit between runs takes effect on the next command. `factory` with no command or `help` prints usage without loading. [auto]
- D3 — Only this slice's five keys are checked here: unknown keys and the three later keys are not checked (the later slices add their rules). Keys are checked in file order and the first bad one is reported. No value is ever replaced by an old built-in one. [human: intent §5]
- D4 — The file is created by Step 1's implementer in the same Step and commit that adds `config.ts` and the load in `cli.ts` (design Modules). From that commit on `settingsFileAtHead()` is true and the file is the owner's: workers are refused it and no conveyor commit may change it. [auto]
- D5 — A worker refusal is new code (dispatch has only `--allowedTools` today): `dispatch.ts` adds one extra argument pair `--disallowedTools` with the single comma-joined value `Edit(factory.config.json),Write(factory.config.json)` to every station while `settingsFileAtHead()` is true; a new `ownerFileChanges` check at `gate` (FAIL line naming the file) and `commit` (REFUSED `settings-file-is-the-owners`, built on the existing `REFUSED_PREFIX`/`refuse`/`Finish`) covers a write by any other means. [auto]
- D10 — `factory config <key>` takes one dotted key of the file (any key present, not only the five checked, e.g. `protectedBranches`); a list prints one item per line, a string as is. No key, more than one argument, or a key the file lacks prints `FACTORY: config REFUSED unknown-key <key>` (`<key>` empty when none) and exits 2. [auto]
- D11 — Step 3 stays one Step although it touches nine non-test files: each change is the same mechanical swap of an `e2e/` literal for a `config.ts` helper, and splitting would leave literals half-moved between Steps. [auto]
- D6 — "Same as before" is shown by the repository's existing factory specs passing unchanged in what they assert, plus E2E-01 and E2E-03. [human: intent §6]
- D7 — The loader does not scan for secrets or dependencies; the existing secret scan in `e2e/repo-policy.spec.ts` and dependency policy cover the committed file. [human: intent §5]
- D8 — `scripts/needs-server.ts`, `playwright.config.ts`, `scripts/guard-bash.sh`, `check-task.sh` NAMING and the branch, base and documentation facts are not touched (design Modules, non-goal §3). The new spec is not added to `NODE_ONLY_SPECS`, so it runs with the usual `next start` (a build exists whenever the pipeline runs it). [auto]
- D9 — A Step's `<build> && <singleTest>` Verify form is recognised by dropping the `<build> && ` prefix; the single-test rule is the design's `singleTestOf`, and with this repository's values it accepts exactly what `/^(npx playwright|npm run build && npx playwright)/` accepts today. [auto]

## 3. Contract

### Data

`factory.config.json` (committed whole, this repository's values):

```json
{
  "commands": { "build": "npm run build", "featureTest": "npx playwright test e2e/{slug}.spec.ts", "singleTest": "npx playwright test" },
  "testDir": "e2e",
  "testFileTemplate": "{slug}.spec.ts",
  "protectedBranches": ["develop", "main", "master"],
  "prBase": "develop",
  "docFiles": ["CLAUDE.md", "Reference.md", ".claude/repo-profile.md"]
}
```

Rules (`KEY_RULES`, checked in this order; the problem wording is exact):

| Key | Valid when | Problem text |
| --- | --- | --- |
| `commands.build` | non-empty text | `must not be empty` |
| `commands.featureTest` | non-empty and contains `{slug}` | `must contain {slug}` |
| `commands.singleTest` | non-empty | `must not be empty` |
| `testDir` | non-empty; no leading `/`, no `\`, no `..` segment, no trailing `/` | `must be a relative folder name` |
| `testFileTemplate` | contains `{slug}` and no `/` | `must contain {slug} and no /` |

### Refusals

A `FactoryConfigError(file, key | null, problem)` ends the command with exit 2 before anything runs. Human line first, then the machine line; the file name always comes from `SETTINGS_FILE`:

| Case | Human line | Machine line |
| --- | --- | --- |
| no file | `factory.config.json is missing` | `FACTORY: <command> REFUSED settings-missing factory.config.json` |
| not JSON, or not an object | `factory.config.json is not readable as settings` | `FACTORY: <command> REFUSED settings-unreadable factory.config.json` |
| wrong value | `factory.config.json: <key> <problem text>` | `FACTORY: <command> REFUSED settings-bad-value factory.config.json <key>: <problem text>` |

### Shared pieces

All from the design, in `scripts/factory/config.ts` (imports only `node:` modules; B2): `SETTINGS_FILE`, `loadFactoryConfig()`, `factoryConfig()`, `FactoryConfigError`, `KEY_RULES`, `testFile(name)`, `isTestPath(p)`, `testPathPattern()`, `featureTestCommand(slug)`, `completionCommand(slug)` (`<build> && <featureTestCommand>`), `singleTestOf(cmd)`, `settingsFileAtHead()`. Also `cmdConfig(args)` in `scripts/factory/configCli.ts` (`factory config <key>` prints the value, one list item per line; refusals per D10), `ownerFileChanges(changed)` in `gates.ts`, the `TOOL_TOKENS` table and `stationTools(station, slug)` in `stations.ts` (tokens `{goal}`, `{testDir}`, `{singleTest}`, `{designSpec}`, `{acceptanceSpec}`; an unknown token left over throws), and `REPO_SETTINGS` and `writeFactoryConfig(dir, overrides?)` in `e2e/support/factory-fixtures.ts` (`makeRepo` commits the file). Reuse: `lib.ts` `refuse`/`Finish`/`say` for refusals, `escapeRegExp` of `gates.ts` for `testPathPattern`; no second copy of any literal moved into `config.ts`.

`check-task.sh` and `check-spec.sh` read a setting only through `node "$factory_tsx" "$factory_cli" config <key>` (lines starting `FACTORY: ` dropped), and FAIL a check named `CONFIG` with the CLI's `FACTORY:` line when it exits non-zero; every call in `check-task.sh` sits after the `# ---- the diff` marker, and `factory_tsx` and `factory_cli` are defined there too, after the marker (`check-task.sh` has neither today; `check-spec.sh:59-60` does).

### Must not

No new dependency, route, or key beyond the five; no `jq` or `JSON.parse` in the two lint scripts (B4); no mention of `factory.config.json` under `scripts/` outside `config.ts` and `guard-bash.sh` (B1); no change to the branch, base or documentation behaviour.

## 4. Test rows

Rows use `makeRepo` fixtures with the stub `claude` and `npx`; "the repo values" are `REPO_SETTINGS`. A "no work" check means the stub's calls log is empty and no `.next` was built.

| ID | Scenario | Method | Start | Action | Expected |
| --- | --- | --- | --- | --- | --- |
| E2E-01 | Behaves as before | e2e | The repository's own tree | Parse the root `factory.config.json` | Deep-equals `REPO_SETTINGS`, eight keys |
| E2E-02 | Behaves as before | e2e | Fixture with the repo values | `factory config commands.build`, `commands.featureTest`, `commands.singleTest`, `testDir`, `testFileTemplate`, `protectedBranches` | Prints `npm run build`, `npx playwright test e2e/{slug}.spec.ts`, `npx playwright test`, `e2e`, `{slug}.spec.ts`, then `develop`, `main`, `master` on three lines; exit 0 |
| E2E-03 | Behaves as before | e2e | Fixture with the repo values, every Step committed, verify stub records its command | `factory complete demo --verify` | The recorded command is exactly `npm run build && npx playwright test e2e/demo.spec.ts` |
| E2E-04 | Owner changes the build command | e2e | `commands.build` = `node tools/alt-build.js`; stub records commands | `factory complete demo --verify` | The recorded command starts `node tools/alt-build.js && `; `npm run build` appears in no recorded command |
| E2E-05 | Owner changes feature-test and folder | e2e | `commands.featureTest` = `node tools/other-test.js {slug}` | `factory complete demo --verify` | The recorded command is `npm run build && node tools/other-test.js demo`; `npx playwright test` is absent |
| E2E-06 | Owner changes feature-test and folder | e2e | `testDir` = `tests`, `testFileTemplate` = `{slug}.test.ts` | Dispatch the `tests` and `design-tests` stations for slug `demo` | The `--allowedTools` of `tests` holds `Edit(tests/**)` and `Write(tests/**)` and no `e2e/**`; `design-tests` holds `Edit(tests/demo-design.test.ts)`; `accept-write` holds `Edit(tests/demo-acceptance.test.ts)` |
| E2E-07 | Owner changes feature-test and folder | e2e | `testDir` = `tests`, `testFileTemplate` = `{slug}.test.ts`; the demo spec's Step 1 Files list `add tests/demo.test.ts` and Step 2's list only `add e2e/old.spec.ts` | `factory step demo 1`, then `factory step demo 2` | Step 1's events show a `tests` station dispatch and a red check; Step 2's show no `tests` dispatch |
| E2E-08 | Spec checker recognises owner's command | e2e | `commands.singleTest` = `node tools/one.js`; Step 1's Verify bullets are `` `node tools/one.js tests/demo.test.ts` → 1 passed `` and `` `npx playwright test e2e/x.spec.ts` → 1 passed ``; `CHECK_SKIP_RUN=1` | `check-task.sh demo 1` | The `RUN` line reads `1 single-test command` and names `node tools/one.js tests/demo.test.ts`, not the playwright one |
| E2E-09 | Spec checker recognises owner's command | e2e | Same setting; a spec whose only Verify for a row is `` `node tools/one.js -g E2E-01` `` and one row run only by `` `npx playwright test -g E2E-02` `` | `check-spec.sh` on it | E2E-01 counts as run; E2E-02 fails with "is run by no Step's Verify" |
| E2E-10 | Missing or unreadable | e2e | Fixture with no `factory.config.json` | `factory log demo`, `factory gate demo 1`, `factory complete demo --verify` | Each exits 2, prints `factory.config.json is missing` and `settings-missing factory.config.json`; no work done; no line says OK |
| E2E-11 | Missing or unreadable | e2e | File text `{ not json` in one run, `[]` in another | Same three commands | Each exits 2 with `factory.config.json is not readable as settings` and `settings-unreadable factory.config.json`; no work done |
| E2E-12 | Wrong value | e2e | File equal to the repo values except: `commands.build` `""`; `commands.featureTest` `npx playwright test e2e/demo.spec.ts`; `commands.singleTest` `""`; `testDir` `/e2e`, `../e2e`, `e2e/`, `e\x` and `a/../b`; `testFileTemplate` `demo.spec.ts` and `a/{slug}.spec.ts` (one run each) | `factory complete demo --verify` | Exit 2; the machine line is `settings-bad-value factory.config.json <key>: <problem text>` with that run's key and the Contract's wording; no work done; no build ran under the old value |
| E2E-13 | Worker cannot change the file | e2e | Fixture whose `HEAD` holds the file | `factory dispatch implement demo 1` | The stub `claude` args hold `--disallowedTools Edit(factory.config.json),Write(factory.config.json)` |
| E2E-14 | Worker cannot change the file | e2e | `HEAD` holds the file; a worker run (stub `write`) changes the file's `testDir` | `factory gate demo 1`, then `factory commit demo 1` | The gate prints a FAIL line naming `factory.config.json`; the commit is REFUSED `settings-file-is-the-owners`; the file at `HEAD` is unchanged |
| E2E-15 | Worker cannot change the file | e2e | The file is in the working tree but `HEAD` lacks it (the Step that creates it) | `factory dispatch implement demo 1`, then `factory gate demo 1` | No FAIL names `factory.config.json`; the stub `claude` args carry no `--disallowedTools` |
| E2E-16 | No secret, no dependency | e2e | The root `factory.config.json` | Read every string value; run `repo-policy`'s secret shapes over the file; compare the `dependencies` and `devDependencies` of `package.json` with `docs/approved-dependencies.json` | `[guard]` No value holds 24 or more letters, digits, `_` or `-` in a row; no secret shape matches; every package is listed as approved |
| E2E-17 | Spec checker recognises owner's command | e2e | `commands.singleTest` = `node tools/one.js` | Dispatch the `tests` station | `--allowedTools` holds `Bash(node tools/one.js*)` and no `Bash(npx playwright test*)` |

E2E-16 has `[guard]` in its test title.

## 8. Steps

### Step 1 — The settings module, the file, the load and the owner-only rule

- **Tests:** E2E-01, E2E-02, E2E-10, E2E-11, E2E-12, E2E-13, E2E-14, E2E-15, E2E-16
- **Depends on:** none
- **Files:**
  - add `factory.config.json`
  - add `scripts/factory/config.ts`
  - add `scripts/factory/configCli.ts`
  - change `scripts/factory/cli.ts`
  - change `scripts/factory/gates.ts`
  - change `scripts/factory/dispatch.ts`
  - change `e2e/support/factory-fixtures.ts`
  - change `e2e/factory-autonomy.spec.ts`
  - change `e2e/factory-retries.spec.ts`
  - add `e2e/factory-reads-build-and-test-settings.spec.ts`
- **Risk:** high — implements who may change the settings file and a refusal on every command.
- **Verify:**
  - `npx playwright test e2e/factory-reads-build-and-test-settings.spec.ts -g "E2E-01|E2E-02|E2E-10|E2E-11|E2E-12|E2E-13|E2E-14|E2E-15|E2E-16"` → 9 passed
  - `npx playwright test e2e/factory-conveyor.spec.ts e2e/factory-step.spec.ts e2e/factory-autonomy.spec.ts e2e/factory-retries.spec.ts --workers=1` → 0 failed
- **Stop-if:** `config.ts` would need a relative import (B2), or a factory spec other than `factory-autonomy` and `factory-retries` builds a repository without `makeRepo` and runs the CLI in it (it would be refused).
- **Notes:** the file, `config.ts` and the `cli.ts` load land together (design: a load without the file would refuse this Step's own gate and commit). All five keys' rules are written here; `ownerFileChanges` and the dispatch block key on `settingsFileAtHead()`. `makeRepo` writes and commits the file through `writeFactoryConfig`; the hand-built repositories of `factory-autonomy.spec.ts` (`lockedRepo`) and `factory-retries.spec.ts` (E2E-130) are edited here to write and commit the file the same way, because the load in `cli.ts` refuses them otherwise; fixtures never read the repository's own copy.

### Step 2 — The build and feature-test commands

- **Tests:** E2E-03, E2E-04, E2E-05
- **Depends on:** Step 1
- **Files:**
  - change `scripts/factory/config.ts`
  - change `scripts/factory/complete.ts`
  - change `scripts/factory/gates.ts`
  - change `scripts/factory/dispatch.ts`
  - change `scripts/check-task.sh`
  - change `e2e/factory-reads-build-and-test-settings.spec.ts`
- **Risk:** low — values equal today's literals.
- **Verify:**
  - `npx playwright test e2e/factory-reads-build-and-test-settings.spec.ts -g "E2E-03|E2E-04|E2E-05"` → 3 passed
  - `npx playwright test e2e/factory-completion.spec.ts --workers=1` → 0 failed
- **Stop-if:** `check-task.sh` needs a CLI call above the `# ---- the diff` marker (it would break `factory-conveyor.spec.ts` E2E-30's copy of the script).
- **Notes:** `factory_tsx` and `factory_cli` are defined in `check-task.sh` after the `# ---- the diff` marker (line 207), never above it; `completionCommand` replaces the literal in `complete.ts`; `buildIfStale` runs the configured command through a shell or `verify`, never as split words; the `tests` station's "do not run `<build>`" prompt line and `check-task.sh`'s build run read `commands.build`. E2E-03 is titled `[guard]`: the repo values already give today's command.

### Step 3 — The test folder and test file names

- **Tests:** E2E-06, E2E-07
- **Depends on:** Step 2
- **Files:**
  - change `scripts/factory/config.ts`
  - change `scripts/factory/stations.ts`
  - change `scripts/factory/dispatch.ts`
  - change `scripts/factory/designModel.ts`
  - change `scripts/factory/thermosFix.ts`
  - change `scripts/factory/step.ts`
  - change `scripts/factory/gates.ts`
  - change `scripts/factory/guards.ts`
  - change `scripts/factory/spec.ts`
  - change `e2e/factory-stations.spec.ts`
  - change `e2e/factory-reads-build-and-test-settings.spec.ts`
- **Risk:** low — resolved with the repo values every tool list and path is byte-for-byte today's.
- **Verify:**
  - `npx playwright test e2e/factory-reads-build-and-test-settings.spec.ts -g "E2E-06|E2E-07"` → 2 passed
  - `npx playwright test e2e/factory-stations.spec.ts e2e/factory-design.spec.ts e2e/factory-thermos-fix.spec.ts e2e/factory-step.spec.ts --workers=1` → 0 failed
- **Stop-if:** an existing assertion of `factory-stations.spec.ts` can only pass if its expected list changes.
- **Notes:** `testFile`, `isTestPath`, `testPathPattern` replace every `e2e/` literal the design lists; `designSpecPath` delegates to `testFile`; the `^e2e/` alternative in `cmdRed` (`gates.ts:180`) also goes through `isTestPath`; `thermosFix.ts` builds its `e2e/` paths with `testFile`/`testDir`. `factory-stations.spec.ts` E2E-173 reads write lists through `stationTools(name, "{goal}")` with the same expected lists. The `{singleTest}` token is Step 4.

### Step 4 — The single-test command

- **Tests:** E2E-08, E2E-09, E2E-17
- **Depends on:** Step 3
- **Files:**
  - change `scripts/factory/config.ts`
  - change `scripts/factory/spec.ts`
  - change `scripts/factory/stations.ts`
  - change `scripts/factory/designModel.ts`
  - change `scripts/factory/thermosFix.ts`
  - change `scripts/check-task.sh`
  - change `scripts/check-spec.sh`
  - change `e2e/factory-reads-build-and-test-settings.spec.ts`
- **Risk:** low — with the repo values `singleTestOf` accepts exactly today's pattern.
- **Verify:**
  - `npx playwright test e2e/factory-reads-build-and-test-settings.spec.ts -g "E2E-08|E2E-09|E2E-17"` → 3 passed
  - `npx playwright test e2e/factory-*.spec.ts e2e/repo-policy.spec.ts --workers=1` → 0 failed
- **Stop-if:** a spec on disk uses a Verify form the old pattern accepted that `singleTestOf` with the repo values rejects.
- **Notes:** `check-task.sh` applies `singleTestOf`'s rule to what `config commands.singleTest` prints (Verify filter and the `<build> && ` strip); `check-spec.sh` replaces its two `playwright` greps the same way (lines 241, 283); `{singleTest}` joins `TOOL_TOKENS`; `designModel.ts` runs `<singleTest> <designSpec>`; `thermosFix.ts` replaces the literal `npx playwright test e2e/` Verify check with a test that the Verify command starts with the configured `commands.singleTest` and names a path under `testDir`, and builds its two prompt lines from them.
