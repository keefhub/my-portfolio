# Repo profile — my-portfolio

The pipeline skills (`/help-discover-this`, `/run-this`, `/spec-this`, `/enhance-this-spec`,
`/do-this`, `/thermos`, and the autonomous `/ship-this`, `/agentic-intent`, `/agentic-discover`, `/agentic-run`,
`/agentic-accept`) cite this file for every repo-specific fact instead of carrying copies. Fix a
fact here when it changes.

## Branches

- Main branch: `develop` — the base that `/thermos` and the thermo-nuclear reviews diff against.
  Flow is feature branch → `develop` (Vercel serves it at sit.thegoldenpothos.xyz) → `master` (Vercel production, thegoldenpothos.xyz). The site is deployed by Vercel's Git integration, not by the workflow. Only `develop` may open a pull request into `master` (the `master-source` job in `pipeline.yml`).
- Protected branches: `develop`, `main`, `master`. No agent commits, pushes or writes to them; work on
  a feature branch and open a pull request (the guard in `scripts/guard-bash.sh` enforces it).
- Pull requests always target `develop`. The guard refuses a `gh pr create` without `--base develop`
  and any other base. The pull request description follows `.github/pull_request_template.md`.
- Where `gh pr` is refused (a Claude cloud session), use `gh api` REST instead: list, create and edit a pull
  request through `repos/{owner}/{repo}/pulls` (`draft` set on create). Marking a draft ready needs the
  session's documented ready-for-review endpoint, where one exists; REST alone cannot.
- Commit style: Conventional Commits — `feat(<slug>): …`, `fix(<scope>): …`, `docs(<slug>): …`.

## Models

Three tiers, fixed by role. Never raise or lower a role's tier; retry or re-scope the work instead.

| Role | Model | Set by |
| --- | --- | --- |
| Orchestrators (the chat session and `factory-orchestrator`) | **Opus** | `"model": "opus"` in `.claude/settings.json`; a session started on another model switches to Opus before orchestrating |
| Designer (`pipeline-designer`: one design per goal, the design stage) | **Opus** | `model: opus` in its definition and `tier: "opus"` in `scripts/factory/stations.ts`; the one worker not on Sonnet (owner's ruling, 2026-12-13) |
| Implementer and every other worker that writes or reviews (spec writer, test author, implementer, every reviewer) | **Sonnet** | `model: sonnet` in each definition in `.claude/agents/`, and `model: "sonnet"` on every dispatch |
| File and code search | **Haiku** | the `code-search` agent (`.claude/agents/code-search.md`, `model: haiku`), dispatched with `model: "haiku"` |

- **Orchestrator: Opus.** The chat session that runs the stage skills holds the plan, runs the
  scripts, makes the gate decisions and writes the commits. `"model": "opus"` in `.claude/settings.json` sets it.
- **`factory-orchestrator`: Opus.** The agent `/do-this` dispatches to run one feature's spec and
  build stages through the conveyor (`npm run factory`); it writes no code, tests or specs.
- **Designer: Opus.** `pipeline-designer` writes the one design of a goal that every slice builds on
  (`docs/factory/design-stage.md`); it is the one worker on Opus, by the owner's ruling.
- **Workers: Sonnet, every other one.** The other worker agent definitions in `.claude/agents/` say
  `model: sonnet`, the conveyor's station table (`scripts/factory/stations.ts`) fixes it, and every
  other dispatch the skills write passes `model: sonnet`. Don't raise a worker's tier; retry or
  re-scope it instead.
- **Search: Haiku.** A lookup (where a symbol, route, file, test or string lives; who calls what) goes
  to `code-search` with `model: "haiku"`, never to the built-in `Explore` or `general-purpose`
  agents. A search that needs judgement is a review, not a search: it stays with the Sonnet reviewer
  that owns it.

## Verification commands

| Command | Applies | Success signal |
| --- | --- | --- |
| `npm run typecheck` | Every task | Exits 0, no type errors |
| `npm run lint:new` | Every task. Runs ESLint and ignores only the known baseline error (`ThemeProvider.tsx:25`, `react-hooks/set-state-in-effect`), so any other error fails it. `npm run lint` itself exits 1 on that baseline and is not used as a gate | Last line `lint:new: 0 error(s)…`; exits 0 |
| `npm run build` | Every task (the mechanical gate runs it), and before a feature's plan is marked complete. It builds the site and is the only check that catches server/client boundary violations, `generateStaticParams` gaps and a public page that became dynamic | Exits 0 |
| `npx playwright test e2e/<slug>.spec.ts -g "<E2E-id regex>"` | One browser row. No `npm run build &&` in front: the gate builds once before it runs the command, and a worker builds once before its first browser run and again only after changing code. Needs a current `.next/` build | Exits 0, the matching row passes |
| `npx playwright test e2e/<slug>.spec.ts` | **The only whole-spec e2e run the pipeline requires**: at feature completion, and again before pushing to `develop`. After `npm run build` | Exits 0; every test in the feature's spec file passes |
| `npm run test:e2e` | **Not a gate.** The full suite, run as one isolated Playwright run per spec file (own port, own copy of `.next`, own stand-ins; `E2E_CONCURRENCY`, default 3), optional and on request only. It is slow, so never per task, never at feature completion, never before a push, and **never in CI** | Exits 0, all tests pass |
| `npm run step:packet -- <slug> <step>` | Every task, first: writes the part of `spec.md` a worker reads to `.run-logs/<slug>/step-<N>.md` (`scripts/step-packet.sh`) | Last line `PACKET: <path> (<lines> lines, E2E rows: <n>)`; exits 0 |
| `npm run check:task -- <slug> <step> [--escalate <reasons>]` | Every task: the orchestrator runs it once the implementer has returned, and again after any fix (`scripts/check-task.sh`) | Last three lines `MECH: PASS`, `TIER: high\|low`, `ESCALATE: <reasons or none>`; exits 0 on `PASS`. It runs typecheck, `lint:new`, build and the Step's own single-test commands itself, cheapest first: a failing static check skips the rest, and a failing build skips the single-test commands (`SKIP RUN`) |
| `npm run -s verify -- <command>` | Every test, build, lint or type run a worker, the gate or the orchestrator makes (`scripts/verify/`). Keeps the whole output in a log file (default `.run-logs/verify/<time>-<hash>.log`; `--log <path>` or `VERIFY_LOG` to choose) and prints a digest of at most 90 lines: `VERIFY`, `EXIT`, `LOG`, then per section (`[playwright]`, `[typecheck]`, `[lint]`, `[build]`) the counts and each failure's `file:line`, title and first error lines. Playwright results are read from its JSON report (`VERIFY_PLAYWRIGHT_JSON`, wired in `playwright.config.ts`) | The command's own exit status; the digest's `EXIT` line repeats it |
| `npm run check:spec -- <slug>` | Once per spec, before the review packet is frozen (`/spec-this` step 3, `/enhance-this-spec`) (`scripts/check-spec.sh`; for a five-part spec also the parts, the word budget of about 5,000 (warns above 5,000, fails above 7,500) no test row copied into a Step, one path per Files line, every changed path of `impact.md` in a Step's Files, and the older tests a changed screen breaks) | Last line `SPEC-LINT: PASS`; exits 0 on `PASS` |

**There is no unit-test framework.** Playwright is the only test runner. Don't add Vitest, Jest or
another runner without asking the user first. The database is Supabase PostgreSQL; no PostgreSQL server or test database exists on this machine, so the suite uses the in-repo stand-in (a `POSTGRES_URL` starting with `stand-in:`); it covers storage too (a `SUPABASE_URL` starting with `stand-in:`) and never runs the SQL or the real Storage. The owner's SIT check is the only test of the real database and the real storage.

**Only the feature's own spec runs, not the full suite.** The full suite takes too long to be a
gate. Wherever a skill says "the suite" or "the e2e suite" at completion, it means the build plus
`npx playwright test e2e/<slug>.spec.ts`; the profile overrides the skill. **E2E is not part of
CI:** `.github/workflows/pipeline.yml` stays typecheck, lint and build only. Do not add a
Playwright step.

`npm run build` writes `.next/`, and `npm run dev` shares `.next/`. Never run them at the
same time, and never run two builds at once.

**.env is off limits.** The site reads seven settings by name (`AUTH_SECRET`, `AUTH_GOOGLE_ID`,
`AUTH_GOOGLE_SECRET`, `ADMIN_EMAIL`, `POSTGRES_URL`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`), set by the owner in Vercel and never committed. Do not read, print
or edit `.env*`. The test run sets its own per-run values (`playwright.config.ts` generates them); do not
set any variable yourself.

## Behavioral gate

The behavioral gate is **Playwright** (`@playwright/test`, Chromium): end-to-end tests in `e2e/`, run
against the built site served by `next start` on `http://localhost:3100`, with a per-run `AUTH_SECRET`,
`AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET` and `ADMIN_EMAIL` generated by `playwright.config.ts`. Google is
replaced by a stand-in at the browser boundary; there is no emulator and no Java. The database is replaced by a stand-in file whose path `playwright.config.ts` generates per run. File storage is replaced by a stand-in directory whose path `playwright.config.ts` generates per run; the browser's calls to the stand-in storage host are answered by the tests, and a fake storage server in the test process exercises the real `fetch` code. **`.next/` must be
current**: run `npm run build` first. It covers what the compiler and linter cannot: hydration and
console errors, rendered content, routing and trailing-slash URLs, sign-in and the panel screens, theme
toggle and FOUC, scroll-spy, the mobile drawer, layout at set viewports.

**Test file conventions:**

- One spec file per feature: `e2e/<slug>.spec.ts`, the slug being the feature folder name.
  `e2e/site-smoke.spec.ts` is the baseline (landing page, blog index and post, RSS and sitemap).
- One test per `E2E-` row, its title starting with the id: `E2E-03: <what it checks>`. The
  single-test command above then runs exactly that check.
- Use relative paths with `baseURL`; never a hard-coded origin. Paths come from the route table in
  `CLAUDE.md`.
- Locate by role, label or text; use web-first assertions; never a fixed sleep. Check theme
  behaviour through the `data-theme` attribute and the tokens, not raw colour values.
- Each test starts from a fresh browser context and does not depend on another test's state.
- Traces are off by default (`trace: "off"`); re-run a failing test with `--trace on` to debug.

**`manual` is the exception**, reserved for what no automated check can observe: what a screen
reader announces, and visual judgements that no assertion expresses. A `manual` check is run by a
human in a browser and is reported as pending until they do. Don't claim a UI or flow change works
on the strength of typecheck, lint and build alone.

**Verification methods for an `E2E-` row:** `e2e` (the norm for runtime behaviour), `compiler`
(typecheck, lint or build proves it, for example a type error) or
`manual`.

## Feature docs

Every feature owns one folder, `docs/features/<slug>/`. The slug is the folder name and never
changes; resolve it with `ls docs/features/<slug>`. No file name carries a date or a number.

| File | Written by | Committed |
| --- | --- | --- |
| `docs/requirements/<requirement-slug>.md` | `/help-discover-this` Mode A, `/agentic-discover` | yes |
| `docs/requirements/<slug>-intent.md` | `/agentic-intent` | yes |
| `docs/requirements/<slug>-acceptance.md` | `/agentic-accept` | yes |
| `docs/requirements/<slug>-thermos.md` | `/agentic-run` (thermos stage) | yes |
| `story.md` | `/help-discover-this` Mode B, `/agentic-discover` | yes |
| `spec.md`, `impact.md` | `/spec-this` (five parts; `spec.md` §8 is the Step list) | yes |
| `log.md` | rendered by `npm run factory -- complete <slug> --finish` (and `close`, `log` on demand) from `events.jsonl`, the DONE implementer/fix reports (decisions and deviations) and `.run-logs/<slug>/completion.md`; read by section: `## Decisions and deviations`, `## Completion` | yes |
| `.run-logs/<slug>/` (step packets, gate output, review reports, briefs, `stop.md`, `completion.md`) | `scripts/step-packet.sh`, `npm run factory`, `/spec-this`, `/agentic-run`; `completion.md` by the `factory-orchestrator` | no (git-ignored) |
| `.run-logs/<slug>/reports/<station>-<step\|feature>-a<N>.json` (validated worker reports), `.run-logs/<slug>/gate-<step>.json` (gate verdict and tree hash), `.run-logs/<slug>/run-id`, `.run-logs/factory.lock` | `npm run factory` (`scripts/factory/`) | no (git-ignored) |
| `docs/features/<slug>/events.jsonl` (one event per dispatch, fault, gate, red, commit, stop, completion) | `npm run factory` | yes (with the next task; the last events by `npm run factory -- complete <slug> --finish`) |

`requirement/` (singular) and `spec/` (singular) are the older `/user-story-creator` output folders
and stay as they are. The pipeline never reads or writes them.

- **Standing context:** `docs/features/OVERVIEW.md` §1–3 only. Section 4 is only an index.
- **Orientation map:** `CLAUDE.md` (invariants, commands, routes, conventions), with `Reference.md`
  for the component tree, token catalog and extension points on demand.
- **Design system:** the CSS custom properties in `src/app/globals.css` (`--background`,
  `--foreground`, `--surface`, `--accent-primary`, `--accent-secondary`, `--border`, `--shadow-*`), described
  in `Reference.md`. Read it before specifying or touching UI. It never overrides a story's
  functional scenarios. New UI design direction goes through `design-taste-frontend`; reworking
  existing UI goes through `redesign-existing-projects`.
- **Domain entry point:** the story's `domain:` line, if any. Otherwise start discovery from
  `CLAUDE.md` § Invariants, `src/lib/site.ts`, `src/lib/blog/types.ts` and `src/lib/server/publicPosts.ts`.
- **Verification vocabulary:** an `E2E-` check is `compiler`, `e2e` or `manual` (see § Behavioral
  gate). `e2e` is the norm for runtime behaviour; its test lives in the feature's spec file.
- Another feature is read only through its `spec.md`; never open another feature's `story.md`.

## Layers

Used for a task's `[Layer]` tag in `/do-this` (a label and context; the tier comes from § Gate risk
tiers, not from the layer).

| Layer | Covers |
| --- | --- |
| `data` | `src/lib/blog/types.ts`, `src/lib/server/public*.ts`, `src/lib/public*.ts` (the published reads and their mappers; the content itself lives in the database) |
| `domain` | `src/lib/site.ts`, `src/lib/blog/markdown.ts`, `src/lib/blog/rss.ts`, `src/lib/blog/index.ts`, `formatDate()` |
| `route` | `src/app/**/page.tsx`, `layout.tsx`, `src/app/rss.xml/route.ts`, `sitemap.ts`, `robots.ts`, `next.config.ts`, `vercel.json`, `.github/workflows/` |
| `ui` | `src/app/components/**`, `src/app/globals.css` (tokens), `ThemeProvider.tsx` |
| `e2e` | `e2e/**`, `playwright.config.ts` |
| `tooling` | `scripts/**`, `.claude/**` |

## Model roles and escalation

The chat session starts the run; the `factory-orchestrator` agent (Opus) drives a feature's spec and
build stages through the conveyor, which starts each worker as a headless leaf (`dispatch`). Each worker is handed paths (the story, the step packet, a findings
file), never pasted spec text. The orchestrator does not read the story, the spec or a packet. Each
worker's brief is its agent definition in `.claude/agents/`; every worker is Sonnet (§ Models).

| Role | Agent | Does | Never |
| --- | --- | --- | --- |
| Orchestrator (the chat session) | — | Starts a stage, hands over the slug, runs acceptance, thermos and the pull request of `/agentic-run`, updates the docs the workers cannot, decides every stop and blocker itself ([docs/factory/stop-routing.md](../docs/factory/stop-routing.md)), never asks the user after the intent read-back | Writes production code or tests; reads the spec or a diff |
| Factory orchestrator | `factory-orchestrator` (Opus) | Runs `npm run factory` for one slug: `check-tree`, spec dispatches, `step` per task, `revise` on `BLOCKED`, `complete`, writes `completion.md`; never restores or deletes a file itself (`discard` does, by path) | Writes code, tests or specs; reads the story, spec, a packet or a diff; merges; pushes to a protected branch |
| Spec writer | `pipeline-spec-writer` | Writes `spec.md` and `impact.md` from the story path; applies review findings from report paths; decides open questions itself and records them `[auto]`; revises the spec when a task is blocked on it | Rules against the story; commits |
| Spec reviewers | `spec-codebase-verifier`, `spec-cold-reader` | The independent review of a spec, one round (`/enhance-this-spec` runs the same two, up to two rounds) | Edit files |
| Test author | `pipeline-test-author` | Writes the failing tests for a Step's `E2E-` rows before any implementation | Writes production code |
| Implementer | `pipeline-implementer` | Makes the locked tests pass to the Step's contract, making and reporting its own implementation choices; in fix mode, fixes named findings | Changes what a test checks, makes a product decision, runs the mechanical gate, commits |
| Risk reviewer | `pipeline-risk-reviewer` | The one independent review of a high-tier task's diff, before it is committed (the conveyor's `step`) | Edit files; re-run typecheck, lint or the tests |
| Decomposer, story author, story reviewer | `pipeline-decomposer`, `pipeline-story-author`, `pipeline-story-reviewer` | `/agentic-discover`'s workers, conveyor stations `decompose`, `story-write`, `story-review`: the slices (at most six), one story per slice, one review of the stories against the intent | Write code; edit another slice's story; ask the user |
| Acceptance author, acceptance reviewer | `pipeline-acceptance-author`, `pipeline-acceptance-reviewer` | `/agentic-accept`'s workers, stations `accept-write`, `accept-review`: the intent's acceptance tests and their one review | Edit production code |
| Thermos reviewers | `thermo-nuclear-review-subagent`, `thermo-nuclear-code-quality-review-subagent` | The branch review of an autonomous run, stations `thermos-bugs`, `thermos-quality` | Edit files |
| Feature reviewer | `pipeline-feature-reviewer` | Reviews the whole feature once, after the last task, the build and the feature's own spec. The only LLM review of the low-tier tasks, and the one worker that reads the whole spec | Edit files |

**Escalation chain for one task.** Attempt 1 → (on failure, a second mechanical-gate fail in the same
attempt, or a risk review still failing after one fix) attempt 2, a fresh implementer given the
failed attempt's report → a stop, which the orchestrator decides and resumes from (`docs/factory/stop-routing.md`), never a question for the user. `npm run factory -- step` keeps the count: the
worker reports `.run-logs/<slug>/reports/<station>-<step>-a<N>.json` carry the attempt, so it
survives a restarted session.

**A blocked task is not a failed attempt and not a question for the user.** When a worker reports
`BLOCKED` or a Stop-if condition, `npm run factory -- revise` (run by the `factory-orchestrator`) hands the question to the spec writer, which decides it
(`[auto]`), amends the Step; the command commits the revision, discards the task's own work and run-log files, and the task starts again from a fresh packet. The command counts the
auto-revisions: at most two per feature; after that, or when the writer itself is blocked, it is a stop the orchestrator decides (`docs/factory/stop-routing.md`).

**The pipeline is meant to run without the user.** The only stops are the ones in
`docs/factory/conveyor.md` § Stops (a story that cannot be specified without a new dependency, a
secret, or a ruling on content or hosting; a task that failed; auto-revisions exhausted; the
Completion run or the feature review still failing after one fix; and the like).

## Phases

A spec written since 2026-12-17 has five parts (`## 1. Scenarios`, `## 2. Decisions`, `## 3. Contract`,
`## 4. Test rows`, `## 8. Steps`; `.claude/skills/spec-this/references/output-template.md`) and no phases: its Steps
are one ordered list, each naming the test rows it writes. An older spec groups its Steps into phases
(`## Phase A — <name>`, each with a **Delivers** line listing the `TS-` and `E2E-` ids it completes). Phases order
the work; they are not review points. The one review of the whole feature runs at Completion.

## Known-dirty paths

`npm run factory -- check-tree` and `discard` treat these as bookkeeping, and nothing may stage them:

- `AGENTS.md` — rewritten by `next dev` if it ever appears; never stage it.
- `next-env.d.ts` — generated by Next, already git-ignored.

## Gate risk tiers

Four checks stand between a Step and the pull request, and no more:

| Check | When | By |
| --- | --- | --- |
| Locked tests | every task with `E2E-` rows | a test author, before the code exists |
| Mechanical gate (`npm run check:task`) | every task | a script |
| Risk review | a high-tier task only, before its commit | `pipeline-risk-reviewer` |
| Feature review | once per feature, at Completion | `pipeline-feature-reviewer` |

The tier is computed by the gate script, never judged.

**High tier** when either holds:

- The Step's `Risk:` line says `high`. `/spec-this` sets it when the Step touches `src/lib/**`, the
  build or deploy config, a route handler or metadata route, the root layout, or the server/client
  boundary of the blog barrel (the invariants in `CLAUDE.md`).
- An escalation trigger fired: a file outside the Step's manifest; a locked test changed in how it
  runs (`locked-test-edited`; a change to its titles or assertions fails the gate); the implementer
  reported a deviation; this is attempt 2; a test passed before the change; the script printed a
  warning the orchestrator could not clear. The script sees the first two itself; the orchestrator
  passes the others with `--escalate <reasons>` (comma-separated). More than about 150 changed
  non-test lines, or a Step of more than six non-test files, is a note for the feature review, not
  an escalation.

**Low tier** — everything else: presentation-only changes in `src/app/components/**`, token and
style changes in `globals.css`, docs, and spec-only test
changes under `e2e/`. Nothing reviews the task on its own: the mechanical gate passes it and the
feature review reads its diff.

A diff that touches a sensitive path (`src/lib/**`, `src/app/layout.tsx`, `src/app/blog/**`, the
metadata and RSS routes, `scripts/**`, `package.json`, `next.config.ts`, `vercel.json`,
`playwright.config.ts`, `.github/**`, `.claude/settings.json`) is named on the script's
`TIER-REASONS` line as a note. It does not raise the tier by itself: the spec's `Risk:` line does.

### When to add a check back

Review yield is on record (the risk-review and feature-review reports under
`.run-logs/<slug>/reports/`, the events and decisions in `log.md`), so this is decided on data, not on
worry.

1. A defect a script check should have caught: fix the script.
2. A defect in an unreviewed low-tier task that reaches the pull request or the live site:
   `/spec-this` should have marked that kind of Step `high`. Add the kind to the rule above.
3. Two such defects within three consecutive features: turn the path note back into a tier rule (in
   `scripts/check-task.sh`) for the next two features, then re-evaluate.

**Calibration.** `/thermos` on a finished branch is the independent measure of what these checks let
through. Run it when you want that measure; the interactive pipeline does not run it, and an autonomous run
(`/ship-this`, `/agentic-run`) runs its two reviewers before the pull request.
