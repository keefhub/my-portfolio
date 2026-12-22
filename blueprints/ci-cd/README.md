# CI/CD blueprint

Installs a tested pipeline into a new or existing GitHub repository.

```
feature branch ──PR──▶ develop (staging) ──PR──▶ main (production)
                 │         │                       │
              checks    checks → migrate → check the site    (same on production)
```

| Part | Installed | What it does |
| --- | --- | --- |
| Checks | always | Your typecheck, lint, test and build commands |
| Repository policy | always | No `.env` file or key-shaped text in the current files; optionally only approved dependencies |
| `CI passed` | always | The one check branch rules require; fails unless every other check succeeded |
| Release source | two branches | Only the integration branch may merge into production |
| Database | Supabase migrations found, or `--database supabase` | Tries every migration on a throwaway Postgres, then applies pending ones per environment after the checks pass |
| Check after deploy | `--smoke-*` given | Waits for the host's commit status, then requests your pages |
| Security scan | Node, Python, Go, or `--codeql` | CodeQL, and `npm audit` or `pnpm audit`; on push and weekly; advisory |

**The site itself is deployed by the host's own Git integration (such as Vercel), not by this pipeline.**

## Install

Needs Node 22 or later and git. Setting up GitHub also needs the `gh` CLI, signed in as a repository admin.

**1. Plan, then write.** From the repository root, on a new branch:

```sh
node <path>/ci-cd/init.mjs --production main            # shows the plan
node <path>/ci-cd/init.mjs --production main --write    # writes the files
```

Read the plan: it lists the branches, commands and files. `init` stops rather than guess or replace a file it did not make. Run each listed check locally first; a command that fails today will fail in CI.

**2. Create the branches and environments.** Both branches must exist on GitHub. Then:

```sh
node <path>/ci-cd/github-setup.mjs --repo owner/name            # shows the plan
node <path>/ci-cd/github-setup.mjs --repo owner/name --apply
```

**3. With a database only.** On each environment, set the secret `SUPABASE_DB_URL` to that project's *Session pooler* connection string (port 5432; GitHub's runners cannot reach the direct address). Then list what would run, for each database:

```sh
npx supabase@3.5.0 db push --dry-run --remote "<connection string>"
```

If it lists a migration whose tables are already there, and the migration is not safe to run twice, stop: record it as applied with `supabase migration repair --status applied <version> --remote "<connection string>"` before you merge.

**4. Open a pull request** into the integration branch. Merge it once `CI passed` is green.

**5. Turn on the branch rules.** Run the `--apply` command of step 2 again. It adds the rules now that the check exists.

**6. By hand, where you want them:**
- Host: set the production branch, and each environment's settings.
- Settings > Environments > production: add a required reviewer.
- Vercel, Settings > Deployment Checks: require `CI passed` before a production deployment goes live.
- A protected staging site: save Vercel's automation bypass secret as the *repository* secret `VERCEL_BYPASS_SECRET`.

## Options of `init.mjs`

| Option | Default |
| --- | --- |
| `--production <branch>` | The remote's default branch, if known; otherwise required |
| `--integration <branch>` / `--trunk` | `develop` / one branch only |
| `--stack node\|python\|go\|other` | Detected |
| `--version <x>` | The repository's version file; Node falls back to 24 |
| `--check "<command>"` (repeat) | Node: the typecheck, lint, test and build scripts that exist. Go: vet, build, test. Otherwise required, install steps included |
| `--database supabase\|none` | Detected |
| `--db-image <image>` | `pgvector/pgvector:pg17`; match your Postgres version |
| `--env-production`, `--env-integration` | `production`, `staging` |
| `--smoke-production`, `--smoke-integration <https address>` | Off |
| `--smoke-path </path>` (repeat) | `/` |
| `--smoke-status <name>` | `Vercel`; the exact name of the host's commit status |
| `--codeql <languages>\|none` | From the stack |
| `--approve-dependencies` | Off |
| `--target <folder>`, `--write`, `--update` | Current folder, off, off |

Choices are saved in `.github/cicd/config.json`. To change one, or to take a newer blueprint, run `init` again with `--update --write`. A false alarm from the policy goes in `policyIgnore` there, as a file path.

## Rules to keep

- **A migration must work with the code already live.** The host deploys at the same time as the migration, not after it. Add first, use it in the next release, remove last.
- **Never edit a merged migration.** CI refuses it; add a new one.
- **Merge `develop` into production with a merge commit.** A squash makes the two branches drift apart.

## Limits

- GitHub only, and the project must be in the repository root. npm, pnpm and yarn; for Bun or anything else use `--stack other`.
- Branch rules, environments and CodeQL can need a paid plan on a private repository.
- The throwaway Postgres has small stand-ins for Supabase's `auth` and `storage` schemas (`prelude.sql`). A migration that needs more fails in CI.
- The key scan reads current files, not history. It does not replace GitHub's secret scanning.
- The action versions are pinned to exact commits, so they do not update themselves. The Supabase CLI is pinned to 3.5.0.

## Changing the blueprint

Run `node selftest.mjs`. With `actionlint` on the PATH it also checks every generated workflow.
