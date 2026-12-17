# Factory design — 11. Sharing the factory with other repos

Status: **decided** (2026-12-17), rulings S1–S4 below. Nothing below is built yet. The factory still lives only in this repo.

## Why

The factory has run on one product. Every after-action review (AAR, `docs/factory/reviews/`) and every run record
therefore describes the same codebase, so a lesson learned here may be a lesson about this site and not about the
factory. Running the factory on other repos gives the AARs a second and third subject, and shows which suggestions
hold everywhere and which are portfolio-only.

## Decisions taken (2026-12-17, by the owner)

| # | Decision |
| --- | --- |
| S1 | **The shared factory lives in its own repository** (the owner creates it; working name `factory`). This repo becomes its first consumer, not its home. |
| S2 | **A consumer takes the factory by sync, not by package.** `npm run factory:sync` copies a pinned version of the core into the consumer's own `.claude/`, `scripts/` and `docs/factory/`. The conveyor keeps running from the working directory exactly as it does today (`dispatch.ts` reads `.claude/agents/<agent>.md`; the guard hook is wired in `.claude/settings.json`). No npm package, no Claude plugin. |
| S3 | **AARs stay in the repo that ran the goal** (`docs/factory/reviews/<goal>.md`, committed by `review-run` as today). Nothing is pushed to the factory repo automatically. `factory aar-collect` reads them from the consumers on demand and builds one cross-repo summary. |
| S4 | **Factory changes still go in one pull request each, owner-approved**, now into the factory repo. A consumer never edits its synced core: it changes `factory.config.json` or its own repo files, or proposes the change upstream. |

## What is core and what stays in the repo

Measured on this repo (2026-12-17): about 7,400 lines in `scripts/factory/`, `scripts/*.sh`, `scripts/verify/` and `.claude/agents/`.

| Part | Goes to | Notes |
| --- | --- | --- |
| `scripts/factory/*.ts` | core | Needs the portfolio's test and build commands lifted out (see below) |
| `scripts/verify/*` | core | Already generic: runs a command, keeps the log, prints a digest |
| `scripts/step-packet.sh` | core | |
| `scripts/guard-bash.sh` | core | `PROTECTED_BRANCHES` already comes from the environment; `PR_BASE_BRANCH` is hard-coded to `develop` and moves to config. Its `.env` and `git add -A` rules stay |
| `scripts/check-spec.sh` | core, after review | Section parsing is generic; the Playwright wording (`E2E-`, `npm run test:e2e`) moves to config |
| `scripts/check-task.sh` | **split** | Generic: manifest, tests named by the Step, tier, new-dependency check. Portfolio-only (lines about 435–535): raw colours in `src/app/**`, Tailwind `dark:`, Server Actions and API routes outside the two admin families, `toLocale*String`, `https://thegoldenpothos…`, `CLAUDE.md` route warnings, the sensitive-path list. These move to a repo-owned `scripts/check-task.repo.sh` that the core calls if it exists |
| `.claude/agents/*` | core | `factory-orchestrator`, every `pipeline-*` agent, the reviewers. `code-search` too |
| Skills: `agentic-*`, `run-this`, `spec-this`, `do-this`, `ship-this`, `enhance-this-spec`, `help-discover-this`, `thermos`, thermo-nuclear reviews | core | They cite `.claude/repo-profile.md` for repo facts (24 references), which is the adapter point |
| Skills: `design-taste-frontend`, `redesign-existing-projects`, `bugfix`, `write-bug-report`, `user-story-creator` | repo | Frontend and workflow habits of this site; a consumer brings its own |
| `docs/factory/*.md` (design docs, `conveyor.md`) | core | `conveyor.md` is checked by a test against `stops.ts`, so it travels with it |
| `e2e/factory-*.spec.ts` (12 files) | core | They test the conveyor, so they run in the factory repo. A consumer does not run them |
| `.claude/repo-profile.md`, `CLAUDE.md`, `Reference.md`, `docs/features/**`, `docs/requirements/**`, `docs/approved-dependencies.json` | repo | Each consumer writes its own. A starter `repo-profile.template.md` ships in core |

## The seam: `factory.config.json`

Today the conveyor assumes Playwright, `e2e/<slug>.spec.ts`, `npm run build`, a `develop` base and the spec parser's
`npx playwright test …` wording. Those assumptions sit in a few places, and each becomes a config value read in one module:

| Hard-coded today | Where | Config key |
| --- | --- | --- |
| `npm run build && npx playwright test e2e/<slug>.spec.ts` | `complete.ts:80` | `commands.build`, `commands.featureTest` (with `{slug}`) |
| `e2e/<goal>-design.spec.ts`, `-thermos-<id>.spec.ts`, `-acceptance.spec.ts` | `designModel.ts:10`, `thermosFix.ts`, `stations.ts` | `testDir`, `testFileTemplate` |
| `Bash(npx playwright test*)`, `Edit(e2e/**)` in station tool lists | `stations.ts` | derived from `testDir` and `commands.*` |
| Spec parser recognising `npx playwright` | `spec.ts:99` | `commands.singleTest` pattern |
| `develop main master`, base `develop` | `lib.ts:115`, `reviewInput.ts:29`, `guard-bash.sh:67-68` | `protectedBranches`, `prBase` |
| Doc files the gate treats as doc edits | `gates.ts:386` | `docFiles` |

A consumer with no browser tests sets `commands.featureTest` to its own runner. Stations that exist only to write
Playwright tests keep working because `testDir` and the command are theirs.

## Consuming it

```
factory repo                         consumer repo
  core/            ──factory:sync──▶  .claude/agents, .claude/skills (core ones), scripts/…, docs/factory/
  factory.manifest.json (file list)   .factory-version  (the commit synced, committed)
  repo-profile.template.md            factory.config.json, .claude/repo-profile.md, CLAUDE.md (consumer-owned)
```

- `factory:sync` reads the manifest, copies core files, writes `.factory-version`, refuses to overwrite a core file the consumer edited (it shows the diff and stops).
- A consumer's first run is `factory:sync --init`: copies core, writes a config and a profile from the templates, and prints what the owner must fill in (the `Verification commands` table and the `Layers`).
- Upgrading is one sync and one pull request in the consumer.

## Reading AARs across repos (S3)

`factory aar-collect --repos <owner/name,…>` (lists kept in the factory repo's `consumers.json`):

1. For each consumer, list `docs/factory/reviews/*.md` through `gh api repos/{owner}/{repo}/contents/…`.
2. Write them to `.run-logs/aar/<repo>/<goal>.md` (untracked) and one `summary.md` with the facts table of every run side by side: slices, Steps, failed gates, stops, spec revisions by reason, cost by station.
3. Group the `suggestions` by the file they name. A suggestion that appears in two repos is the one worth a pull request; one that appears in one repo goes to that repo's `repo-profile.md` or `check-task.repo.sh`.

Read-only; no write access to a consumer is needed. A consumer's AAR contains its own paths and decisions, so the
list of consumers is the owner's to keep.

## Build order

Each step is its own pull request and runs through the pipeline (a change to `scripts/` or `.claude/` is high tier).

1. **Config seam, in this repo.** Add `factory.config.json` and read the six values above. No behaviour change here; the 12 `factory-*` specs still pass.
2. **Split `check-task.sh`** into core and `check-task.repo.sh`. This repo's output must be identical.
3. **Manifest and `factory:sync`**, with a test that syncing into an empty directory yields a tree the conveyor's own specs accept.
4. **Create the factory repo** (owner), move core there with history kept if wanted, and make this repo its first consumer through `factory:sync`.
5. **`factory aar-collect`.**
6. **First other consumer.** Run `factory:sync --init`, write its profile, run one small goal, read its AAR with step 5.

Steps 1–3 can happen before the factory repo exists, and prove the seam on a repo that already works.

## Risks

- **Drift.** A consumer that edits synced files diverges. Mitigated by sync refusing to overwrite them, and by S4.
- **Core still leaks portfolio rules.** The split of `check-task.sh` is the likeliest place. Step 2's identical-output test is the check; a second repo is the real test.
- **Pinned versions disagree with AARs.** `review-run` does not record the factory version today. Step 3 makes it write the `.factory-version` commit into the AAR's facts table, so a suggestion is never judged against newer code.
- **Cost.** Each run spends Opus orchestration and many Sonnet dispatches; the cost table in the AAR is how a new repo's cost is judged before more goals are run.
