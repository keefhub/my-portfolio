# Factory design — 5. Verification and self-healing

Status: **decided** (2026-12-10). R1–R5 approved by the owner. Builds on parts 1–4.

## Goal

**A defect the owner could see in the app is caught by the factory first, and most are fixed by the
factory without anyone asking.** Code leaves the factory production-ready: it has been checked
against the code path production runs, at the screen sizes the owner uses, against every invariant,
and against everything built before it.

Self-healing only works when the failure signal can be trusted. So the plan rests on four principles:

1. **Test the code production runs.** A green test of the stand-in proves the stand-in.
2. **A red signal means a real defect.** Flakes are separated from failures, environment faults from
   product faults, or the healer chases noise.
3. **Every failure is diagnosable without a human**: a digest, the failing step, a trace, a screenshot.
4. **Every escape becomes a check.** A bug the owner finds is a factory defect first: it gets a
   reproducing test at the layer that should have caught it, and a lesson (part 3).

## Evidence (from the analysis, 2026-12-10)

| Gap | Evidence |
| --- | --- |
| Production code path untested | 26 server modules run either a JSON stand-in or SQL; every e2e test uses the stand-in. 658 lines of SQL in 16 `*Sql.ts` files, and the transactions, locks, cascades and vector search, are first run on SIT |
| No regression check | 1,813 tests in 81 specs; only the feature's own spec runs. At least 2 tasks were blocked by earlier specs, and 2 fix commits had to "align" or "adapt" earlier specs |
| Look and phone layout found by the owner | fixes after features: the Ask course list under the phone's bottom bar, the Ask text size, the Home link and the section links on the blog pages |
| Manual checks never run | 37 `manual` rows; 65 log entries with manual checks pending |
| Invariants without a check | nothing asserts that public pages stay static, or that every admin route refuses a caller who is not signed in |
| Untrustworthy signal | 23 tests passed before the change, 21 vacuous tests, 11 flaky findings |
| Nothing checks SIT or production | the site and its database are first exercised for real after a merge |

## The verification ladder

Cheapest first. A failing rung stops the rungs above it and goes to healing. "Snapshot" is the
throwaway copy from part 4.

### Rung 0 — Spec (before any code)

- **Production-readiness rows.** The spec template gains a checklist the spec writer must answer for
  every screen and route the feature touches. Each item becomes an `E2E-` row or is marked "not
  applicable, because …":
  empty state · error state · loading or slow state · database unreachable · not signed in ·
  input at each limit and one past it · 375 px and desktop · light and dark theme · keyboard only ·
  two tabs editing at once · reload mid-action.
- The spec reviewers (`spec-cold-reader`, `spec-codebase-verifier`) check that the checklist is
  answered and that every story scenario maps to a row.

### Rung 1 — Every task, in its snapshot

| Check | New? | Catches |
| --- | --- | --- |
| typecheck, `lint:new`, build | exists | type, lint and build errors |
| repo-rule checks of `check:task` | exists | forbidden imports, raw colours, `dark:`, manifest breaches |
| **invariant checks** | new | from the build output: every public route (`/`, `/blog/`, `/blog/<slug>/`, `/rss.xml`, `/sitemap.xml`, `/robots.txt`) is still static; no client chunk of a public page contains admin, sign-in or server-only code; no key-shaped string in the diff |
| **red check** | new (part 1) | locked tests that already pass before the change |
| locked tests of the Step | exists | the Step's behaviour |
| **affected regression specs** | new | earlier features this change can break (below) |
| **global page guard** | new | any console error, hydration warning, unhandled rejection or failed request (4xx/5xx not expected by the test) fails the test, in every spec, through a shared fixture |
| **flake rule** | new | a failing test is run once more in the same snapshot; fail-then-pass is recorded as `flaky`, still counts as a failure, and becomes a lesson. A test is never skipped or quarantined |

**Affected-spec selection.** The conveyor keeps an impact map, rebuilt from the build's module graph:
each spec → the URLs it visits and calls → the route and page files → their import closure. A task
that changed file F also runs every spec whose closure contains F. A change to a hot file
(`layout.tsx`, `globals.css`, `database.ts`, `AdminPanel.tsx`, `playwright.config.ts`) runs every
spec of the domains that import it. An admin-route sweep spec runs on any change under `src/app/api/`.

**Admin-route sweep.** One spec, generated from the files under `src/app/api/admin/**/route.ts`: every
exported method, called without sign-in, must be refused, and must not touch the database (the
stand-in records the attempt). A new route is covered the moment it exists.

### Rung 2 — Feature completion

| Check | New? | Catches |
| --- | --- | --- |
| build and the feature's own spec, stand-in mode | exists | the feature's behaviour |
| **the feature's spec and affected specs on a real Postgres** | new (R2) | SQL errors, constraint and cascade behaviour, transactions and locks, anything the stand-in imitates wrongly |
| **migration check** | new here (CI has it) | the feature's migrations applied twice to the local Postgres, as the CI Validate job does, before the pull request rather than after |
| **layout checks** | new | on every page and panel section the feature touched, at 375 px and 1280 px, in both themes: no horizontal scroll, no element outside the viewport or under a fixed bar, no overlapping interactive elements, text at least 14 px, tap targets at least 44 px |
| **visual review** | new (R4) | screenshots of the same pages; a Sonnet reviewer compares them with the story and the design tokens and reports what a person would notice. A blocking finding goes to healing |
| **accessibility scan** | new (R3) | `@axe-core/playwright` on the same pages; `serious` and `critical` are blocking |
| feature review | exists | the diff against the spec |
| **security review** | new | a Sonnet reviewer (the existing `thermo-nuclear-review-subagent` brief) on any feature touching sign-in, admin routes, settings, uploads or raw HTML |

Mechanical layout checks run before the visual review, so the reviewer only judges what code cannot.
Screen-reader announcements stay `manual` and are listed as pending; nothing else may be `manual`
without the spec writer saying why no check can observe it.

### Rung 3 — The goal, before the pull request

| Check | New? |
| --- | --- |
| **the full suite**, stand-in mode, split over the two test slots of part 4 | new (R1) |
| **every spec that reaches the database**, on the real Postgres | new (R2) |
| the intent's acceptance specs (`/agentic-accept`) | exists |

The pull request is marked ready only when all three are green. CI stays as it is (typecheck, lint,
build, migrations, CodeQL); e2e still never runs in CI.

### Rung 4 — After a merge into `develop` (SIT)

| Check | New? |
| --- | --- |
| **public smoke on SIT**: every public route answers, renders, has no console error, keeps its trailing slash and serves the published content | new |
| **health probe** on SIT: a read-only route that runs each table's read query, checks storage is reachable and reports the newest migration applied; protected by a secret, never by the owner's sign-in | new (R5) |

Signing in as the owner cannot be automated (Google), so admin flows on SIT are not driven by the
factory; the health probe covers the database and storage underneath them. A test-only sign-in on SIT
is not proposed: it would be a back door into the panel.

### Rung 5 — After a merge into `master` (production)

The same public smoke and health probe against production, read-only. A failure never triggers an
automatic change to production: it opens a bugfix run whose pull request a human merges.

## Self-healing

### Classify before fixing

Every red result is classified by the conveyor before the manager sees it:

| Class | Signal | Who heals |
| --- | --- | --- |
| **environment** | port in use, snapshot build could not start, browser crash, usage limit | the conveyor: rebuild the snapshot and retry once; never counted as an attempt |
| **flaky** | failed, then passed on the immediate re-run | a `fix` worker on the test or the code (races, waits), with a lesson; still a failure until fixed |
| **product** | a test or check fails twice in a row | a `fix` worker on the code |
| **test** | the test author or the manager judges the test itself wrong (impossible assertion, wrong fixture) | the test author, with the manager's approval |
| **spec** | the code and test agree, but the spec cannot be satisfied | `spec-revise` (part 1's auto-revision) |

### The healing loop

```
red → classify → manager sizes it (L1–L4) → fix worker gets: the digest, the trace,
the screenshots, the packet, a brief from L2 up → re-run the rung that failed
and the affected specs → green: commit · red: second attempt · red again: stop
```

Limits stay as in part 1: two attempts per task, two spec revisions per feature, one fix per gate
or review, two feature reviews. Healing at rung 3 is a `fix` task against the feature that broke.

### Healing must never weaken a check

- A test change made during healing goes through the `test` class only, with the reason recorded.
- The gate compares the old and new version of every changed test: fewer `expect` calls, a weaker
  matcher (`toEqual` → `toMatchObject` → `toBeTruthy`), a removed `E2E-` id or a widened timeout is
  flagged, and the change goes to the risk reviewer, who must accept it explicitly.
- Never `skip`, `fixme`, `only`, a deleted test or a lowered threshold (already refused by the gate).

### Healing after a merge

A red rung 4 or 5 starts a **bugfix run** on a new branch from `develop`:

1. `write-bug-report` turns the probe or smoke output into a report;
2. a test that reproduces the failure is written first, at the lowest rung that could have caught it,
   and must fail;
3. `bugfix`, then the full ladder;
4. a pull request into `develop`, which a human merges. Production is never changed without a merge.

### Escapes

A bug the owner finds in the app is recorded as an **escape**: the bugfix run above, plus
a lesson (part 3) naming the rung that should have caught it. Telemetry counts escapes per rung;
part 3 moves a repeated escape up the lesson ladder until a mechanical check exists.

## Definition of production-ready

A feature is production-ready when every rung 0–2 check passed, no `blocking` finding is open, the
only pending `manual` rows are screen-reader rows, and the goal's rung 3 is green. The pull request
shows each rung's result. Rungs 4 and 5 then confirm it where it runs.

## Approvals (all granted by the owner, 2026-12-10)

| # | Change | Why it needed the owner |
| --- | --- | --- |
| R1 | Full suite once per goal, before the pull request, inside the factory | today's rule: "never the full suite as a gate" |
| R2 | A real-Postgres test mode, using the Postgres 16 already in this container; `pgvector` from Docker's `pgvector/pgvector` image if the Docker daemon runs here, otherwise built from source, otherwise the notes specs stay on the stand-in and are listed as a known gap | a new way of running tests; `playwright.config.ts` changes |
| R3 | `@axe-core/playwright` as a dev dependency | a new dependency |
| R4 | The visual-review station (Sonnet, reads screenshots) | a new station, and visual judgement by a model |
| R5 | A read-only health-probe route under `/api/admin/health/` and one new setting, `PROBE_SECRET`, which you set in Vercel for SIT and Production | a new route and a new setting |

**Later, not now:** retire the JSON stand-in and run every test on real Postgres, so the duplicate
code paths in 26 modules disappear. That is a large refactor; it should be its own goal once the
real-Postgres mode has proven stable.

## Baseline

A full-suite run on the current `develop` code was started on 2026-12-10 to measure where rung 3
starts from: how many of the 1,813 tests pass today, how long the suite takes, and which fail.
Result: pending.

## Migration

1. Baseline: the full suite's state and duration.
2. Rung 1 additions that need no approval: invariant checks, red check, global page guard, flake
   rule, impact map and affected specs, admin-route sweep, healing classes, the weakened-test check.
3. Rung 0: the production-readiness checklist in the spec template.
4. Rung 2 layout checks; then R2, R3, R4 as approved.
5. Rung 3 (R1); then rungs 4 and 5 (R5), designed in detail in part 6 (after the merge).
