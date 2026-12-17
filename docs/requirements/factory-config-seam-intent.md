# Intent: Factory settings file for the repo-specific facts

- **Slug:** `factory-config-seam`
- **Owner:** Keith Lim, the repository owner
- **Status:** ready

## 1. Goal

The factory should learn the few facts that belong to a repository, not to the factory (how to build it, how to run one feature's own tests and where they live, which branches are protected and which one pull requests go to, and which documents count as documentation) from one settings file at the repository's root, instead of from places buried in its own code. With this repository's settings in that file, the factory behaves exactly as it does today. This is the first step toward other repositories using the same factory, so that more feature runs, and more after-action reviews, can come from different products.

## 2. Business context

### 2.1 The problem today

The factory is built only for this repository: the build command, the browser-test command, the folder the tests live in, the protected branch names and the branch pull requests target are written into its code in about six places. Another repository cannot use the factory without someone editing the factory's code, and every such edit would make that copy different from this one. So the factory has only ever been judged on one product, and its after-action reviews describe one codebase.

### 2.2 Why now, and what success looks like

The owner decided (2026-12-17, `docs/factory/sharing.md`) to share the factory with other repositories so that the after-action reviews cover different kinds of features. This is the smallest first step and it can be done and proven here, before a second repository or a new factory repository exists. Success: this repository's factory runs unchanged, and a person can see in one file the facts a new repository would have to supply.

### 2.3 Users and their situation

The owner, who starts and reviews factory runs here and, later, in other repositories. The factory's own workers (agents) are affected without using it directly: they read the facts through the conveyor and must not be able to change them.

### 2.4 Business rules

- The settings file is the owner's: it changes only through the owner's own pull request, never through a factory step.
- The factory's protection of `develop`, `main` and `master` and the rule that pull requests target `develop` hold exactly as today.
- Nothing about this repository's behaviour may change when the file holds this repository's values.
- The file holds names, commands and paths only, never a secret.

### 2.5 What happens when it goes wrong

A mistake here would either quietly weaken the protection of the live branches, let a run report success while it was running the wrong commands, or change how this repository's runs behave without anyone noticing, any of which wastes a long, expensive run or puts the live site at risk. A broken settings file must be loud and stop the factory, not be guessed around.

## 3. Non-goals

- Creating the shared factory repository, or a sync command, or copying the factory into another repository.
- Splitting `scripts/check-task.sh` into core and repository-specific parts (build-order step 2 of `docs/factory/sharing.md`).
- Reading after-action reviews across repositories (`aar-collect`) or recording the factory version in them.
- Making the factory work with a test tool other than Playwright; the file names the commands, nothing more is built.
- Moving, renaming or deleting any existing factory file, skill or agent.

## 4. Pre-approved decisions

None. The goal needs no new dependency, environment variable, outside service, data store or sign-in change; `node`, `jq` and the existing conveyor already provide everything.

| Kind | What is approved | Why it is needed, and what it changes | Alternatives ruled out, and why | Cost or risk accepted |
| --- | --- | --- | --- | --- |
| New dependency | None | | | |
| New environment variable | None | | | |
| External service or provider | None | | | |
| Data store, sign-in or hosting change | None | | | |
| Other choice the agent would otherwise guess | None | | | |

## 5. Hard constraints

- With the settings file at this repository's current values, every conveyor command, gate result, completion run and guard decision is the same as before the change.
- `develop`, `main` and `master` stay protected from direct commits and pushes, and a pull request to any base other than `develop` is still refused.
- If the settings file is missing, unreadable or holds a wrong value, the conveyor stops and names the file and the bad key; no gate, completion run or review reports success in that state.
- If the settings file cannot be read, the Bash guard still protects `develop`, `main` and `master` and still requires `develop` as the pull request base: it is never weaker than today.
- A factory worker (agent) cannot write the settings file.
- The settings file and the code that reads it contain no secret value, and `package.json` and `package-lock.json` gain no dependency.

## 6. Definition of done

- [ ] All twelve `e2e/factory-*.spec.ts` specs pass, each still checking what it checked before.
- [ ] `docs/factory/conveyor.md` and `.claude/repo-profile.md` name the settings file and the six facts it holds, and `npm run typecheck`, `npm run lint:new` and `npm run build` pass.

## 7. Human-only items

- The owner reviews and merges the pull request; no factory step edits the settings file after it is merged.
- Creating the shared factory repository and the first other repository are the owner's later steps and are not part of this run.

## 8. Notes for the agent (optional)

- The six facts and where each is hard-coded today are listed in `docs/factory/sharing.md` § The seam (build command and feature-test command, test folder and test-file names, the single-test command pattern, protected branches and pull-request base, doc files the gate treats as documentation).
- Inferred, not said by the owner: the exact key names and file format are the agent's choice; the format must be readable by `node` and `jq`, because the Bash guard already uses them.
- The owner dropped two proposed definition-of-done lines (a test showing that changing a value changes behaviour; a test showing that a bad settings file is refused with a reason). The hard constraints above still stand, so acceptance turns the bad-file and weakened-protection constraints into negative tests, and the agent should prove the file is actually read; the owner asked only that these not be separate done lines.
- The existing guard already honours a `PROTECTED_BRANCHES` environment variable, and `dispatch.ts` already refuses worker writes to `.claude/settings*`; follow those precedents for the guard's fallback and the worker write block.
- Build-order step 1 of `docs/factory/sharing.md`; later steps depend on this seam and must not be started here.
