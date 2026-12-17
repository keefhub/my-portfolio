# Design: factory-config-seam

Status: reviewed
Intent: docs/requirements/factory-config-seam-intent.md
Decomposition: docs/requirements/factory-config-seam.md

The goal moves six repository facts out of the conveyor's code into one root file, `factory.config.json`, read by
one TypeScript module (`scripts/factory/config.ts`). Every other TypeScript file of the conveyor asks that module, the
two lint scripts ask it through one CLI command (`factory config <key>`), and the Bash guard is the only second reader,
because it must work with no `tsx` and must never be weaker than today. With this repository's values in the file,
every command, gate, completion run and guard decision is the same as before (intent §5).

The file this goal writes (slice 1 writes it whole, with every key; see "The settings file" below):

```json
{
  "commands": {
    "build": "npm run build",
    "featureTest": "npx playwright test e2e/{slug}.spec.ts",
    "singleTest": "npx playwright test"
  },
  "testDir": "e2e",
  "testFileTemplate": "{slug}.spec.ts",
  "protectedBranches": ["develop", "main", "master"],
  "prBase": "develop",
  "docFiles": ["CLAUDE.md", "Reference.md", ".claude/repo-profile.md"]
}
```

## Modules

- `factory.config.json`: the owner's settings file at the repository root; names, commands and paths only, never a
  secret. Read by `scripts/factory/config.ts` (the conveyor) and `scripts/guard-bash.sh` (the guard) and nothing else.
  Created whole by `factory-reads-build-and-test-settings`; after that commit no conveyor commit may change it
  (see `ownerFileChanges` below), so the two later slices only start reading keys that are already in it.
  **Who creates it.** No file exists at the start of the run and the owner is not asked to add one: the implementer
  of slice 1 writes it, in the same Step (and so the same commit) that adds `config.ts` and makes `cli.ts` load the
  settings. The worker block and the owner-file check both key on "`HEAD` already holds the file"
  (`settingsFileAtHead()`), so that one Step may create it and every later worker, gate and commit treats it as the
  owner's. Until that Step the conveyor runs today's code, which reads no settings, so the red check of slice 1 needs
  no file; the fixtures never read the repository's own copy (see `writeFactoryConfig`).
- `scripts/factory/config.ts`: the one reader and checker of the settings file, and the one home of every value
  derived from it (test file names, the feature-test command, single-test recognition, protected-branch and
  documentation-file membership). Loads `factory.config.json` from the current directory (the CLI has already
  `chdir`ed to the repository root), checks every key through `KEY_RULES`, caches the result per absolute path for the
  life of the process, and throws `FactoryConfigError` (file, key or null, problem) on a missing file, a file that is
  not a JSON object, or a key that is missing or wrong. Unknown keys are ignored. It never falls back to a built-in
  value. Also `settingsFileAtHead()` (`git cat-file -e HEAD:<SETTINGS_FILE>` in the current directory, true when it
  exits 0). May import: `node:fs`, `node:path`, `node:child_process`. Must not import: any other `scripts/factory/`
  module (in particular `./lib`, which imports it: no cycle), any package.
- `scripts/factory/configCli.ts`: `cmdConfig(args)`, the `factory config <key>` command: prints the key's value on
  standard output (a list one item per line, a scalar on one line) for the Bash scripts. May import: `./config`,
  `./lib`. Must not import: anything else of the conveyor.
- `scripts/factory/cli.ts` (existing): loads the settings once, right after `process.chdir(repoRoot())` and before
  any command runs; a `FactoryConfigError` ends the command `FACTORY: <command> REFUSED <reason>` with exit 2 and
  nothing run. Reasons: `settings-missing <err.file>`, `settings-unreadable <err.file>` (not JSON, or not an object),
  `settings-bad-value <err.file> <key>: <problem>`; the file name in them always comes from the error (which takes it
  from `SETTINGS_FILE`), never from a literal in `cli.ts`. Registers `config` in its command table. Every command
  loads it, `stop`, `log` and `brief` included: a bad file is loud everywhere. Because of this, the load in `cli.ts`,
  `config.ts` and `factory.config.json` must land in one Step of slice 1: a Step that made `cli.ts` load the settings
  without the file in the working tree would have the conveyor's own `gate` and `commit` refuse that Step.
- `scripts/factory/stations.ts` (existing): the station table keeps tool entries as text with tokens; `stationTools`
  resolves them. May import: `./config`.
- Every other `scripts/factory/*.ts` that today names a build command, a test command, the test folder, a test file
  name, a protected branch, the pull-request base or a documentation file (`complete.ts`, `gates.ts`, `guards.ts`,
  `spec.ts`, `step.ts`, `dispatch.ts`, `designModel.ts`, `thermosFix.ts`, `lib.ts`, `reviewInput.ts`, `stop.ts`)
  imports the value or helper from `./config` and keeps no literal of its own.
- `scripts/check-task.sh`, `scripts/check-spec.sh` (existing): read a setting only through
  `node "$factory_tsx" "$factory_cli" config <key>` (the same call pattern `check-spec.sh` already uses for
  `design-adds`), keep only the standard-output lines that do not start with `FACTORY: `, and FAIL a check named
  `CONFIG` with the CLI's `FACTORY:` line when it exits non-zero. They never parse JSON themselves. In
  `check-task.sh` every such call sits after the `# ---- the diff` marker: `factory-conveyor.spec.ts` E2E-30 copies the
  script up to that marker into a temporary directory to compare its manifest parse, and a CLI call above the marker
  would resolve `$factory_cli` from that directory.
- `scripts/guard-bash.sh` (existing): reads only `protectedBranches` from
  `${CLAUDE_PROJECT_DIR:-<git top level>}/factory.config.json`, with `jq`, else `node`, else not at all. Its own
  fallback stays `develop main master` and `PR_BASE_BRANCH=develop`; it never reads `prBase`.
- `e2e/support/factory-fixtures.ts` (existing test support): `REPO_SETTINGS`, the object of this repository's eight
  values exactly as in the file shown above, and `writeFactoryConfig(dir, overrides?)`, which writes `REPO_SETTINGS`
  (with optional key overrides, or a raw text for the unreadable case, for the negative tests) as
  `factory.config.json` into a fixture repository. It never reads the repository's own file, so the fixtures work
  before slice 1's implementer has written it (the red check) and after. `makeRepo` calls it and commits the file
  with the rest of the fixture, so every fixture the CLI or the lint scripts run in has this repository's values at
  `HEAD`. Slice 1's spec has one test that the root `factory.config.json` deep-equals `REPO_SETTINGS`, which is what
  proves the committed file holds this repository's values (red until the implementer writes it).
- Not changed, on purpose: `scripts/needs-server.ts` and `playwright.config.ts`. They decide how Playwright itself
  runs in this repository (its `testDir`, and which specs need `next start`), not what the conveyor runs; they are
  Playwright's configuration, and a repository with another test folder changes its own Playwright configuration
  (non-goal §3: no work beyond naming the commands). With this repository's values the guard rule in
  `needs-server.ts` (`DESIGN_SPEC`, `NODE_ONLY_SPECS` under `e2e/`) matches exactly the paths `testFile` builds.
  Likewise `check-task.sh` NAMING and the guard's build-and-test race rule (see slice 1's notes).

## Shared helpers

- `SETTINGS_FILE` in `scripts/factory/config.ts`: the constant `"factory.config.json"`; the only place in the conveyor's
  TypeScript that writes the file name: `gates.ts`, `dispatch.ts` and `cli.ts` name the file only through
  `SETTINGS_FILE`, `settingsFileAtHead()` or `FactoryConfigError.file`, and the two lint scripts only by printing the
  CLI's `FACTORY:` line, so B1 holds on this design's own code. Used by: `factory-reads-build-and-test-settings`, `factory-reads-branch-settings`, `factory-reads-doc-file-settings`.
- `loadFactoryConfig()` / `factoryConfig()` in `scripts/factory/config.ts`: load, check and cache; the typed
  `FactoryConfig`. `FactoryConfigError` carries `file`, `key` (dotted, e.g. `commands.build`, or null for a missing or
  unreadable file) and `problem`. Used by: `factory-reads-build-and-test-settings`, `factory-reads-branch-settings`, `factory-reads-doc-file-settings`.
- `testFile(name)` in `scripts/factory/config.ts`: `<testDir>/<testFileTemplate with {slug} = name>`. Every test path
  the conveyor builds goes through it: the feature's own spec `testFile(slug)`, the design spec
  `testFile("<goal>-design")` (`designModel.designSpecPath` delegates to it), the acceptance spec
  `testFile("<goal>-acceptance")`, the thermos spec `testFile("<goal>-thermos-<id>")`. Used by: `factory-reads-build-and-test-settings`.
- `isTestPath(p)` in `scripts/factory/config.ts`: `p` starts with `<testDir>/`; replaces every `/^e2e\//` test of a
  path (`gates.ts`, `step.ts`, `thermosFix.ts`) and the `e2e` join of a Playwright report path (`gates.ts`
  `isNewTest`, `guards.ts`). `testPathPattern()` gives the regular expression `spec.ts` uses to find test paths in a
  Step's text (`<testDir escaped>/[A-Za-z0-9_./-]+\.ts`, today's pattern with `e2e` replaced). Used by: `factory-reads-build-and-test-settings`.
- `featureTestCommand(slug)` and `completionCommand(slug)` in `scripts/factory/config.ts`: `featureTest` with `{slug}`
  filled, and `<build> && <featureTestCommand(slug)>`, the one command `complete.ts` runs through `verify`. Used by: `factory-reads-build-and-test-settings`.
- `singleTestOf(cmd)` in `scripts/factory/config.ts`: the single-test command a backticked Verify text names, or null:
  it starts with `<singleTest>` followed by a space or the end, or with `<build> && <singleTest>` (then the
  `<build> && ` prefix is dropped). With this repository's values it accepts exactly what
  `/^(npx playwright|npm run build && npx playwright)/` accepts in every spec on disk today (none uses another
  Playwright subcommand). `spec.ts` `readStep` uses it; `check-task.sh` and `check-spec.sh` apply the same rule to the
  value `factory config commands.singleTest` prints. Used by: `factory-reads-build-and-test-settings`.
- `isProtectedBranch(name)` and `prBase()` in `scripts/factory/config.ts`: membership in `protectedBranches` and the
  checked base. `lib.ts` `requireWorkBranch`, `reviewInput.ts` `sliceBase` (`origin/<prBase>`, then `<prBase>`) and
  `stop.ts` (the draft pull request's `base=`) use them. Used by: `factory-reads-branch-settings`.
- `isDocFile(p)` in `scripts/factory/config.ts`: `p` is one of `docFiles`; `gates.ts` `cmdCommit` uses the list in
  place of `DOC_EDITS`, and `check-task.sh` MANIFEST reads the same list through `factory config docFiles`. Used by: `factory-reads-doc-file-settings`.
- `settingsFileAtHead()` in `scripts/factory/config.ts`: whether `HEAD` holds `SETTINGS_FILE`. Used by `dispatch.ts`
  (the worker block) and `gates.ts` (`ownerFileChanges`), so the two agree on when the file became the owner's and
  neither writes the file name. Used by: `factory-reads-build-and-test-settings`.
- `ownerFileChanges(changed)` in `scripts/factory/gates.ts`: the changed paths equal to `SETTINGS_FILE` while
  `settingsFileAtHead()` is true; it compares against the imported constant and writes no file name. `cmdGate` turns a non-empty result into a FAIL line
  naming the file (so the fix attempt can undo it) and `cmdCommit` into REFUSED `settings-file-is-the-owners` (after a
  worker, stop `refused-settings-file-is-the-owners` through the existing `REFUSED_PREFIX` rule). It applies whatever a
  Step's Files or `docFiles` list. Creating the file when `HEAD` lacks it is the one exception, which is how slice 1
  adds it. Used by: `factory-reads-build-and-test-settings`.
- `REPO_SETTINGS` and `writeFactoryConfig(dir, overrides?)` in `e2e/support/factory-fixtures.ts`: the one way a
  factory spec gives a throwaway repository its settings file (also for the hand-rolled fixtures of
  `factory-autonomy.spec.ts` and `factory-retries.spec.ts`). Used by: `factory-reads-build-and-test-settings`, `factory-reads-branch-settings`, `factory-reads-doc-file-settings`.

## Extension points

- Settings keys: `scripts/factory/config.ts` `KEY_RULES`, typed `{ [K in ConfigKey]: KeyRule<K> }` where `ConfigKey`
  is the union of dotted key names and `FactoryConfig` is derived from it. A slice extends it by adding its key to
  `ConfigKey` and one rule (read the raw value, return the typed value or a problem in plain words); a key in the
  union without a rule is a compile error, and the loader reports the first bad key by its dotted name. Slice 1 adds
  `commands.build` (non-empty text), `commands.featureTest` (non-empty, contains `{slug}`), `commands.singleTest`
  (non-empty), `testDir` (non-empty relative folder name: no leading `/`, no `\`, no `..` segment, no trailing `/`),
  `testFileTemplate` (contains `{slug}`, no `/`); slice 2 adds `protectedBranches` (a list of non-empty branch names
  that includes `develop`, `main` and `master`; a repeated name counts once) and `prBase` (exactly `develop`); slice 3
  adds `docFiles` (a list, possibly empty, of non-empty relative file names: no leading `/`, no `\`, no `..` segment).
  Used by: `factory-reads-build-and-test-settings`, `factory-reads-branch-settings`, `factory-reads-doc-file-settings`.
- Station tool tokens: `scripts/factory/stations.ts` `TOOL_TOKENS` (`Record<ToolToken, (slug: string) => string>`),
  resolved by `stationTools(station, slug)` (tools) and the same resolver for `promptLine`. Tokens: `{goal}` (the slug,
  as today), `{testDir}`, `{singleTest}`, `{designSpec}` (`testFile("<slug>-design")`), `{acceptanceSpec}`
  (`testFile("<slug>-acceptance")`). The table writes `Edit({testDir}/**)`, `Bash({singleTest}*)`,
  `Edit({designSpec})`, `Edit({acceptanceSpec})` where it writes `e2e/**`, `npx playwright test*` and the two spec
  paths today; resolved with this repository's values every list is byte-for-byte today's. An unknown `{token}` left
  after resolving throws. `dispatch.ts` passes only resolved tools and, for every station, adds
  `--disallowedTools Edit(<SETTINGS_FILE>),Write(<SETTINGS_FILE>)` (built from the constant) whenever
  `settingsFileAtHead()` is true at dispatch. Before slice 1's commit `HEAD` lacks the file, so slice 1's implementer
  (and its fix attempt) may write it; from that commit on every worker of every station is refused it, and a write by
  any other means (a shell command) is caught by `ownerFileChanges` at the gate and the commit. Used by: `factory-reads-build-and-test-settings`.
- Conveyor commands (existing, older than the map): `scripts/factory/cli.ts` command table and `HELP`. A command is one
  `cmd<Name>` function and one entry. Slice 1 adds `config` (`cmdConfig` of `configCli.ts`). Used by: `factory-reads-build-and-test-settings`.

## Boundaries

- B1: Among the files under `scripts/`, only `scripts/factory/config.ts` and `scripts/guard-bash.sh` contain the text `factory.config.json`.
- B2: `scripts/factory/config.ts`, when it exists, imports only `node:` built-in modules: no relative import and no package.
- B3: `scripts/guard-bash.sh` contains the fallback text `develop main master` and the assignment `PR_BASE_BRANCH=develop`, and no other line assigns `PR_BASE_BRANCH`.
- B4: `scripts/check-task.sh` and `scripts/check-spec.sh` contain neither `jq` nor `JSON.parse`: they read settings only through the factory CLI.
- B5: `factory.config.json`, when it exists, parses as a JSON object; when it has `protectedBranches` that list contains `develop`, `main` and `master`, and when it has `prBase` it is `develop`.
- B6: No string value in `factory.config.json`, when it exists, contains a run of 24 or more letters, digits, `_` or `-` (nothing in it looks like a secret).

## Slices

### factory-reads-build-and-test-settings
Adds:
- `factory.config.json`
- `scripts/factory/config.ts`
- `scripts/factory/configCli.ts`
- `e2e/factory-reads-build-and-test-settings.spec.ts`
Changes:
- `scripts/factory/cli.ts`
- `scripts/factory/complete.ts`
- `scripts/factory/gates.ts`
- `scripts/factory/guards.ts`
- `scripts/factory/spec.ts`
- `scripts/factory/step.ts`
- `scripts/factory/stations.ts`
- `scripts/factory/dispatch.ts`
- `scripts/factory/designModel.ts`
- `scripts/factory/thermosFix.ts`
- `scripts/check-task.sh`
- `scripts/check-spec.sh`
- `e2e/support/factory-fixtures.ts`
- `e2e/factory-stations.spec.ts`
- `e2e/factory-autonomy.spec.ts`
- `e2e/factory-retries.spec.ts`
Uses: `SETTINGS_FILE`, `loadFactoryConfig`/`factoryConfig`, `settingsFileAtHead`, `KEY_RULES` (its five keys), `testFile`, `isTestPath`/`testPathPattern`, `featureTestCommand`/`completionCommand`, `singleTestOf`, `ownerFileChanges`, station tool tokens (`stationTools`), the conveyor command table (`config`), `REPO_SETTINGS`/`writeFactoryConfig`.

Notes: `factory.config.json` is added whole, with all eight keys at this repository's values (the two later slices
only add rules for keys already in it), by the implementer, in the one Step that also adds `config.ts` and makes
`cli.ts` load the settings (see `cli.ts` under Modules); that Step lists `add factory.config.json` in its Files.
The three existing specs change only so they keep checking what they check today, no assertion or expected value
weakened: `factory-stations.spec.ts` E2E-173 reads each station's write list through `stationTools(name, "{goal}")`
instead of the raw `s.tools` (the table now holds tokens such as `Edit({acceptanceSpec})`; resolved with the slug
`{goal}` they give exactly today's `e2e/{goal}-acceptance.spec.ts`), with the same expected lists;
`factory-autonomy.spec.ts` `lockedRepo` and `factory-retries.spec.ts` E2E-130 build their repositories by hand and run
`check-task.sh` in them, which now reads settings through the CLI, so each calls `writeFactoryConfig(dir)` and commits
the file with the rest of its fixture, and nothing else. `factory-design.spec.ts` and every other factory spec build
on `makeRepo` and need no edit. Build command: `complete.ts` (through `completionCommand`),
`gates.ts` `buildIfStale` (run through a shell or `verify`, never as split words), `check-task.sh`'s build run and its
`<build> && ` prefix strip, and the `tests` station's "do not run `<build>`" prompt line in `dispatch.ts`. Single-test
command: `spec.ts`, `check-task.sh` (the Verify filter), `check-spec.sh` (its two `playwright` greps), `designModel.ts`
(`<singleTest> <designSpec>`), `thermosFix.ts` (the structure fix's Verify check and the two prompt lines). Test
folder and names: `testFile`/`isTestPath` everywhere the list under Shared helpers names. `check-task.sh` NAMING and
the guard's own build-and-test race rule are portfolio rules of `check-task.sh`'s repository block and of the guard;
they are untouched (non-goal §3).

### factory-reads-branch-settings
Adds:
- `e2e/factory-reads-branch-settings.spec.ts`
Changes:
- `scripts/factory/config.ts`
- `scripts/factory/lib.ts`
- `scripts/factory/reviewInput.ts`
- `scripts/factory/stop.ts`
- `scripts/guard-bash.sh`
Uses: `KEY_RULES` (`protectedBranches`, `prBase`), `isProtectedBranch`, `prBase`, `loadFactoryConfig`, `writeFactoryConfig`.

Notes: the guard's protected set is `PROTECTED_BRANCHES` from the environment when it is set (as today), else
`develop main master` plus every name of the file's `protectedBranches` that matches `^[A-Za-z0-9._/-]+$`; an absent,
unreadable or wrong file, or no `jq` and no `node`, leaves exactly `develop main master`. The guard never stops a
session for a bad file; the conveyor refuses (`settings-bad-value factory.config.json protectedBranches: …`).

### factory-reads-doc-file-settings
Adds:
- `e2e/factory-reads-doc-file-settings.spec.ts`
Changes:
- `scripts/factory/config.ts`
- `scripts/factory/gates.ts`
- `scripts/check-task.sh`
- `docs/factory/conveyor.md`
- `.claude/repo-profile.md`
Uses: `KEY_RULES` (`docFiles`), `isDocFile`, `ownerFileChanges` (the settings file stays the owner's whatever `docFiles` says), `writeFactoryConfig`.

Notes: `conveyor.md` gains a section for the `config` command and a part naming `factory.config.json` and its six
facts (build command and feature-test command, test folder and test-file names, single-test command, protected
branches and pull-request base, documentation files), the refusal reasons, the guard's fallback and the
owner-only write rule; its `commit` text names `docFiles` where it lists the three standing docs.
`.claude/repo-profile.md` names the file and the six facts beside its Verification commands and Branches.
`CLAUDE.md` is not edited: the story names only `conveyor.md` and `repo-profile.md`, and `config` is an internal read
for the lint scripts, documented in `conveyor.md`.

## Not applicable

- Loads that recover: no module reads data for the panel; the goal touches no screen, route, table or store.
