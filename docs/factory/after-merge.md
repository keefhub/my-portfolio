# Factory design — 6. After the merge

Status: **decided** (2026-12-10). Details rungs 4 and 5 of [5. Verification](verification.md).

## Purpose

The factory's work does not end at the pull request. After a human merges, Vercel deploys, and only
then does the code meet the real database, real storage, real settings and real content. This part
watches that moment, and every day after it, and turns anything red into a healing run before the
owner opens the app.

## Decisions taken (2026-12-10, by the owner)

| # | Decision |
| --- | --- |
| A1 | **The after-deploy checks run in GitHub Actions**, woken by Vercel's deploy status. A narrow exception to "no e2e in CI": a short, read-only Playwright smoke of the *deployed* site. The e2e suite itself still never runs in CI. |
| A2 | **A failure opens a GitHub issue** labelled `factory-escape`; **a scheduled Claude cloud task heals it** with a bugfix run and a pull request into `develop`. |
| A3 | **Daily checks of SIT and production**, as well as after every deploy, for breakages with no deploy (a paused Supabase project, an expired key, published content). |

## What GitHub already sees (checked 2026-12-10)

- Vercel posts a commit status with context **`Vercel`** (`pending`, then `success` or `failure`) on
  each deployed commit, for `develop` (SIT) and `master` (production).
- `database.yml` reports its own check run, **`Deploy to sit`** (or production), on the same commit.
- So "this commit is live, with its migrations applied" is: `Vercel` = `success` **and** the
  database deploy check = `success`, on that commit.

## Flow

```
merge → Vercel deploys → status "Vercel: success" on <sha>
  → deployed.yml: wait for "Deploy to <env>" success on <sha> (at most 15 min)
  → smoke + probe against <env>   (one automatic retry of a failed check, 2 min apart)
  → green: close any open factory-escape issue for <env> that no healer has picked up
  → red:   open or update the factory-escape issue for <env>
       → scheduled Claude task (every 3 h): picks the oldest open issue
         → classify → bugfix run → pull request into develop → comment on the issue
```

## The workflow: `.github/workflows/deployed.yml`

| | |
| --- | --- |
| Triggers | `status` (context `Vercel`, state `success`); `schedule` daily at 19:17 UTC (03:17 in Singapore, away from the reminder cron at 00:00 UTC); `workflow_dispatch` by hand |
| Environment | `develop` → GitHub environment `sit`, origin `https://sit.thegoldenpothos.xyz`; `master` → `production`, origin `https://thegoldenpothos.xyz`. The daily run checks both |
| Secret | `PROBE_SECRET`, per GitHub environment (set by the owner). Only the probe step reads it |
| Permissions | `contents: read`, `issues: write`; nothing else. It never pushes, never comments on a pull request, never deploys |
| Input trust | uses only the event's commit sha and branch; no text from the event reaches a shell |
| Runs | `npx playwright test --config playwright.deployed.config.ts`, then the probe check |
| Time | about 2 minutes |

The smoke specs live in `e2e/deployed/` with their own config (`playwright.deployed.config.ts`: base
URL from the environment, no `webServer`, no stand-ins, traces and screenshots on failure, uploaded
as the run's artifacts). The normal suite's config excludes that folder, so the suite never runs them.

`pipeline.yml` is unchanged; this is a separate workflow, as `database.yml` is.

## The smoke: what it checks

Read-only. It never signs in, never saves, never publishes.

| Check | SIT | Production |
| --- | --- | --- |
| every public route answers 200 at its slashed address; the unslashed address redirects to it | ✓ | ✓ |
| each public page renders its main landmark with no console error, hydration warning or failed request | ✓ | ✓ |
| `/rss.xml` has the RSS content type and parses; `/sitemap.xml` parses and lists only `/blog/<slug>/` addresses that answer 200 | ✓ | ✓ |
| every post in the sitemap renders | ✓ | ✓ |
| the panel page answers with the sign-in screen (not an error) and carries `noindex`; it is not in the sitemap or `robots.txt` | ✓ | ✓ |
| admin-route sweep: every `/api/admin/*` route refuses a caller who is not signed in (except the one public read of published posts) | every method | `GET` only |
| layout at 375 px and 1280 px on `/` and `/blog/`: no sideways scroll, nothing under a fixed bar | ✓ | ✓ |

On production the sweep sends only `GET`, so even a broken owner check could not cause a write there.

## The health probe: `GET /api/admin/health/`

A read-only route that exercises what the smoke cannot reach without signing in.

| | |
| --- | --- |
| Access | `Authorization: Bearer <PROBE_SECRET>`. Anything else answers **404**, the same as an unknown address, so the route does not advertise itself. Without the setting the route always answers 404 |
| Reader | `PROBE_SECRET` is read in one file, `src/lib/server/probeAuth.ts`, following `cronAuth.ts`; never logged, never sent to the browser |
| Database | for each table the app owns: one read query (`select 1 from <table> limit 1`), its time, and whether it succeeded |
| Migrations | the newest migration version applied in the database |
| Storage | the `images` bucket can be listed |
| Settings | for each optional feature (search, answers, reminders) whether its settings are present: `true` or `false`, never a value |
| Answer | `{ status: "ok" \| "degraded" \| "down", migration, checks: [{ name, ok, ms, code }] }`, `Cache-Control: no-store`. Never a row, a title, an id or a setting's value |
| Outside services | the search and answer services are **not** called (their use is counted and costs); only their settings' presence is reported |
| Never | writes, publishes, is linked from any page, is in the sitemap, or is tracked by Publish |

The workflow fails the probe check when `status` is not `ok`, or when `migration` is older than the
newest file in `supabase/migrations/` at the deployed commit (a migration that did not reach the
database).

## The escape issue

| | |
| --- | --- |
| Label | `factory-escape`, plus `sit` or `production` |
| One per failure | keyed by environment and check name; a repeat adds a comment with the new run and sha instead of a new issue |
| Body | environment, sha, the failing checks with their digest lines, links to the run and its traces and screenshots. No secret, no setting value, no content beyond what the public pages show |
| Recovery | a later green run comments "passing again since <sha>" and closes the issue, unless a healer has labelled it `factory-healing` (then the healer's pull request closes it) |
| Owner-only causes | a probe failure that is a connection failure for every table, or a storage failure for every call, is labelled `ops` as well: likely a paused project or a changed key, which no code change fixes |

## The healer: a scheduled Claude cloud task

| | |
| --- | --- |
| Schedule | every 3 hours, a fresh session each time (created at build time with your approval) |
| Picks | the oldest open `factory-escape` issue without `factory-healing`; one per firing; ends at once if there is none |
| `ops` issue | no code change: comments what the owner must do (restore the Supabase project, renew a key) and labels it `needs-owner` |
| Other issues | labels `factory-healing`; runs the bugfix run of part 5 on a new branch from `develop`: `write-bug-report` from the issue, a test that reproduces the failure at the lowest rung that could have caught it (it must fail first), the fix, the whole ladder, a pull request into `develop` that references the issue, an escape event and a lesson (part 3) |
| Cannot reproduce | comments what it tried, labels `needs-owner`, removes `factory-healing` |
| Never | merges, pushes to `develop` or `master`, changes production, or touches a setting |

A production escape is healed the same way: the fix goes into `develop`, is checked on SIT after its
merge, and reaches production only when you promote `develop` to `master`.

## Telemetry

Escape events go to `docs/factory/escapes.jsonl`, written by the healer in its pull request:
environment, check, sha that broke, rung that should have caught it, issue, pull request.

New metrics: **escapes by rung**, **time to detect** (deploy to issue), **time to heal** (issue to pull
request), **ops incidents** (by cause).

## What the owner sets (never an agent)

| Setting | Where |
| --- | --- |
| `PROBE_SECRET` | Vercel, for SIT and Production; and the GitHub environments `sit` and `production`. The same value per environment pair; a different value for SIT and production |
| The healer's scheduled task | approved when it is created |

Until `PROBE_SECRET` is set, the probe answers 404, the workflow skips the probe check and says so in
its summary, and the smoke still runs.

## Doc amendments this part makes (at build time)

- `CLAUDE.md` and the profile: "never e2e in CI" gains the exception for `deployed.yml`'s smoke of the
  deployed site; the route table gains `/api/admin/health/`; the settings list gains `PROBE_SECRET`
  (thirteen settings).

## Migration

1. `probeAuth.ts` and the health route, with their e2e rows (through the factory, as a normal feature).
2. `e2e/deployed/` and `playwright.deployed.config.ts`; run by hand against SIT to prove them.
3. `deployed.yml`, first with `workflow_dispatch` only, then the `status` and `schedule` triggers.
4. The healer's scheduled task, once the bugfix run of part 5 exists.

## Open

Nothing.
