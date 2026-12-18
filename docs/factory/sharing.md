# Factory design: sharing the factory between repositories

The factory (the conveyor, its agents and skills, its design docs and its conformance specs) lives in its own
repository, the **factory repository**. Each repository that uses it, a **consumer**, holds a copy of the factory's
files, pulled with `npm run factory:sync`, and its own rules. Lessons travel back the other way: the factory repository
pulls every consumer's after-action reviews (AARs) and turns their suggestions into one backlog.

```
factory repository                                 consumer repository
  factory/   ── npm run factory:sync ───────────▶    managed files (listed in factory.lock.json)
  templates/ ── npm run factory:sync -- --init ─▶    repository-owned files, created once if missing
  aars/      ◀── npm run harvest (gh api, read) ──   docs/factory/reviews/<goal>.md (written by factory review-run)
```

## Who owns which file

| Owner | Files | How it changes |
| --- | --- | --- |
| **Factory** (managed) | `scripts/factory/**`, `scripts/verify/**`, `scripts/check-spec.sh`, `scripts/step-packet.sh`, `scripts/needs-server.ts`, `scripts/factory-sync.mjs`, the pipeline agents in `.claude/agents/`, the pipeline skills in `.claude/skills/`, the factory design docs in `docs/factory/`, `e2e/factory-*.spec.ts`, `e2e/support/factory-fixtures.ts` | A pull request to the factory repository, then `npm run factory:sync` in each consumer. Never edit a managed file in a consumer: the next sync refuses to overwrite it (`local-edits`) until the change is moved upstream or dropped with `--force`. |
| **Consumer** | `factory.config.json`, `CLAUDE.md`, `Reference.md`, `.claude/repo-profile.md`, `.claude/settings.json`, `scripts/check-task.sh`, `scripts/guard-bash.sh`, `docs/factory/extension-points.md`, `docs/factory/reviews/`, every other agent and skill, `docs/features/`, `docs/requirements/` | Ordinary commits in the consumer. `--init` creates the missing ones from the factory's `templates/`. |

`factory.lock.json` is the list of managed files: its `files` map holds every path a sync wrote and the hash it wrote,
`commit` the factory commit they came from. `npm run factory:sync -- --check` changes nothing and fails when a managed
file was edited or removed.

## What a consumer configures

`factory.config.json` at the consumer's root; every key is optional (`scripts/factory/config.ts` holds the defaults):

| Key | Meaning | Default |
| --- | --- | --- |
| `baseBranch` | the branch pull requests target, and a slice's fallback base | `develop` |
| `protectedBranches` | branches a run never writes to (the base branch is always added) | `develop`, `main`, `master` |
| `buildCommand` | the production build, before the completion e2e spec and when the build is stale | `npm run build` |
| `sourceDir` | the directory whose newest change makes the build stale; `null`: never build first | `src` |
| `buildStamp` | the file the build writes, compared with `sourceDir` | `.next/BUILD_ID` |
| `screenPrefix` | files under it are screens: a revision that newly brings one into a Step is a rule revision | `src/app/` |
| `standingDocs` | documents a Step may amend only when its Files name them | `CLAUDE.md`, `Reference.md`, `.claude/repo-profile.md` |

## What the factory takes for granted

These are the factory's conventions; a consumer that cannot meet one cannot use it yet:

- Node 22 with `tsx` as a devDependency, git, and the GitHub CLI (`gh`) for pull requests.
- Playwright is the test runner and specs live under `e2e/`; the factory's own specs run there without a server
  (`scripts/needs-server.ts`, which `playwright.config.ts` uses to skip its `webServer`).
- Stories and specs under `docs/features/<slug>/`, goals under `docs/requirements/`, run logs under `.run-logs/`
  (git-ignored), after-action reviews under `docs/factory/reviews/`.
- These npm scripts: `"factory": "tsx scripts/factory/cli.ts"`, `"factory:sync": "node scripts/factory-sync.mjs"`,
  `"verify": "tsx scripts/verify/run.ts"`, `"check:task": "bash scripts/check-task.sh"`,
  `"check:spec": "bash scripts/check-spec.sh"`, `"step:packet": "bash scripts/step-packet.sh"`, plus `typecheck` and
  `lint:new` (the gate runs them).
- `scripts/check-task.sh` (the mechanical gate) is the consumer's, because most of its checks are that repository's
  rules (its colours, its routes, its imports). It must keep the gate's contract, which the conformance specs check:
  the `PASS|FAIL|WARN|SKIP <CHECK> <text>` lines, the MANIFEST, LOCKED, E2E and DEPS checks, and the closing `MECH:`,
  `TIER:` and `ESCALATE:` lines. The template is the reference gate. `scripts/guard-bash.sh` is the same: the
  consumer's, from the template, keeping the background rule E2E-92 checks.

## Adopting the factory in a new repository

```bash
curl -fsSL https://raw.githubusercontent.com/<owner>/<factory>/main/factory/scripts/factory-sync.mjs -o scripts/factory-sync.mjs
# (for a private factory repository: gh api -H "Accept: application/vnd.github.raw" repos/<owner>/<factory>/contents/factory/scripts/factory-sync.mjs > scripts/factory-sync.mjs)
node scripts/factory-sync.mjs --repo <owner>/<factory> --ref main --init
```

Then edit what `--init` created (`factory.config.json`, `scripts/check-task.sh`, `.claude/settings.json`), write
`CLAUDE.md` and `.claude/repo-profile.md` for the repository, add the npm scripts above, and run the conformance
specs: `npx playwright test e2e/factory-*.spec.ts`. Finally add the repository to the factory's `consumers.json` so its
after-action reviews are harvested.

## Updating

`npm run factory:sync` pulls the lock's `ref` (a branch, a tag or a commit) and records the commit; pass `--ref <tag>`
to move to a release. Commit the synced files and `factory.lock.json` together, on a feature branch like any change,
and run the conformance specs before pushing. A consumer that wants a change to the factory opens a pull request on the
factory repository; a factory developer tries it in a consumer with
`npm run test:consumer -- <path to the consumer>` (from the factory repository) before merging.

## After-action reviews: how the factory learns from every consumer

`factory review-run <goal>` writes the run's AAR to `docs/factory/reviews/<goal>.md` in the consumer, and its
"Suggested factory improvements" name changes to the factory. The factory repository **pulls** them; consumers never
push to it, and need no access to it beyond the read their sync uses:

- `npm run harvest` (in the factory repository) reads `docs/factory/reviews/*.md` of every repository in
  `consumers.json` through `gh api`, on the configured branch (default: the consumer's default branch), and the
  consumer's `factory.lock.json` to learn which factory commit the run used.
- Each review is copied to `aars/<owner>/<repo>/<goal>.md` with a header (source, ref, blob, goal, factory commit,
  time). An unchanged blob is not fetched again; a review deleted upstream is kept and marked `removedUpstream`.
- `aars/INDEX.md` lists every review; `aars/SUGGESTIONS.md` gathers every suggestion with its source and factory commit.
  That file is the factory's backlog: the owner decides which suggestions are made, each in its own pull request, as
  before. A suggestion made at an older factory commit may already be done.
- The `Harvest AARs` workflow runs it every day, by hand, or on a `repository_dispatch` of type `aar-published`, and
  opens a pull request with what is new. It reads private consumers with the `CONSUMER_READ_TOKEN` secret (read-only
  Contents access), set by the owner and never in the repository.
- A consumer may announce a new review at once instead of waiting for the daily run:
  `gh api repos/<owner>/<factory>/dispatches -f event_type=aar-published` (needs a token allowed to dispatch on the factory
  repository). This is optional; the harvest still pulls, so nothing is lost without it.
