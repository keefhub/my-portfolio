# CI/CD blueprint

GitHub Actions for a Node or Next.js project on Vercel, with or without a Supabase database.

```
feature branch ──PR──▶ develop (staging) ──PR──▶ main (production)
              checks                     checks
                          │                        │
                 migrate the database, Vercel deploys, check the site
```

| Part | What it does | Blocks a merge? |
| --- | --- | --- |
| Checks | Your typecheck, lint, test and build scripts | Yes |
| Leaked secrets | No `.env` file or key-shaped text in the files | Yes |
| Migrations (if there are any) | Tries them all on a throwaway Postgres; refuses edits to merged ones | Yes |
| Release source | Only `develop` may merge into `main` | Yes |
| Migrate database | Applies pending migrations after a merge | |
| Check the site | After Vercel deploys, requests your pages | |
| Security scan | CodeQL and a dependency audit, on push and weekly | No, it only reports |
| Dependabot | Weekly update pull requests into `develop`, without major versions | |

Vercel deploys the site through its own Git integration. Everything here is free on a public repository. On a private one with GitHub's Free plan, use `--no-codeql`; the checks still run, but branch rules and environments need a paid plan, so a failed check cannot stop a merge.

## Install

Needs Node 22 or later, git, and the `gh` CLI signed in as a repository admin.

**1. Plan, then write.** From the repository root, on a new branch:

```sh
node <path>/ci-cd/init.mjs --production main \
  --production-url https://example.com --staging-url https://staging.example.com
```

That only shows the plan. Run the checks it lists, since one that fails today will fail in CI. Then run it again with `--write`. It never replaces a file it did not make.

**2. Set up GitHub.** Both branches must exist on GitHub. This also shows a plan until you add `--apply`:

```sh
node <path>/ci-cd/github-setup.mjs --repo owner/name
```

**3. With a database only.** In Settings > Environments, set the secret `SUPABASE_DB_URL` on `staging` and on `production` to that project's *Session pooler* connection string (port 5432). Then see what would run on each:

```sh
npx supabase@3.5.0 db push --dry-run --remote "<connection string>"
```

If it lists a migration whose tables are already there, and the migration is not safe to run twice, stop: record it as applied with `supabase migration repair --status applied <version> --remote "<connection string>"` before you merge.

**4. Open a pull request** into `develop`. Merge it once `CI passed` is green.

**5. Turn on the branch rules.** Run step 2 with `--apply` again; it adds them now that the check exists.

**6. In Vercel,** set `main` as the production branch and give `develop` your staging address. If the staging site asks for a Vercel login, save its automation bypass secret as the *repository* secret `VERCEL_BYPASS_SECRET`.

## Options of `init.mjs`

| Option | Default |
| --- | --- |
| `--production <branch>` | The remote's default branch, if known; otherwise required |
| `--staging <branch>` | `develop` |
| `--production-url`, `--staging-url` | None; a site without one is not checked |
| `--page </path>` (repeat) | `/` |
| `--check "<command>"` (repeat) | The typecheck, lint, test and build scripts in `package.json` |
| `--node-version <x>` | The repository's version file, else 24 |
| `--database supabase\|none` | Supabase when `supabase/migrations/` exists |
| `--deploy-status <name>` | `Vercel`; the exact name of the status Vercel puts on a commit |
| `--no-codeql` | CodeQL is on |
| `--target <folder>`, `--write`, `--update` | Current folder, off, off |

Choices are saved in `.github/cicd/config.json`. To change one, or to take a newer blueprint, run `init` again with `--update --write`. For a false alarm from the leaked-secret check, add the file's path to `policyIgnore` there.

## Rules to keep

- **A migration must work with the code already live.** Vercel deploys at the same time as the migration, not after it. Add first, use it in the next release, remove last.
- **Never edit a merged migration.** Add a new one.
- **Merge `develop` into `main` with a merge commit.** A squash makes the branches drift apart.
- **Leave Dependabot *security* updates off** while `main` is the default branch. GitHub opens those against the default branch, where the release source check refuses them. The weekly updates and the audit cover this.
- **After Dependabot changes a workflow,** a later `init --update` puts back the version this blueprint pins.

## Limits

- The project must be in the repository root and use npm, pnpm or yarn.
- The throwaway Postgres has small stand-ins for Supabase's `auth` and `storage` schemas. A migration that needs more fails in CI.
- Vercel reports success even when its Ignored Build Step skips a commit. The site check then warns that the pages are from an earlier commit.
- The leaked-secret check reads current files, not history.

## Changing the blueprint

Run `node selftest.mjs`. With `actionlint` on the PATH it also checks every generated workflow.
