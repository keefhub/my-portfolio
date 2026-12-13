# Factory design — 9. Review of the first run

Status: **decided** (2026-12-12). Source: the overview-assistant run, PR #26 (7 slices, 2026-12-11).

## What the owner ruled

| # | Ruling |
| --- | --- |
| R1 | **Quality is the gate; throughput is not a goal.** A run that finishes with known structural debt has not finished. |
| R2 | **Sequential.** Slices run one at a time, and so do the steps inside a slice. Parallel work (build plan step 7) is parked until a run of several features ships with no deferred quality finding. |
| R3 | **Step by step.** Each improvement below lands as its own pull request and is proven by a real feature before the next one starts. |
| R4 | **Pipeline only** (2026-12-13). The improvements change how future runs are built, never what run 1 or any earlier run built: no change to `src/`, to an existing feature's specs or `e2e/support/`, to `playwright.config.ts`, `next.config.ts` or the dependencies. They change `.claude/`, the factory's scripts (`scripts/factory/`, the gate, the spec check, the guard, the e2e runner), `docs/factory/` and the pipeline sections of `CLAUDE.md` and the profile. |

## What went wrong, and why the design allowed it

| What happened in run 1 | Why the design let it happen |
| --- | --- |
| Seven slices produced seven copies of the same helpers, a parallel certifications stack and four approval models in one chat screen. The final quality review said "do not merge as is". | Each spec writer sees one story only (on purpose, to keep context small). No step designs the whole goal, and every review before the end sees one slice's diff. |
| "The model never sees saved text" cut the "tidy up / rewrite" ability the owner asked for. A plan correction changed the Posts list to read "Status: Draft". | The spec writer's rule is "take the smaller option" so the run never stops. Nothing checks that a decision keeps what the intent asks for. |
| About a dozen revisions and corrections were spent on spec rows that contradicted the real app: a "Blog posts" button that is "Posts", a status shown as a badge not text, `@/` imports that tests loading by path cannot resolve (twice). | No check compares a spec's claims about the app with the code. The spec reviewers read parts of the spec and returned no proof of the version they read. |
| A real bug (a valid profile change refused as "unclear") was labelled a "note" by the feature review. A regression in an older spec (the Posts list) was found by luck. | Severity is the reviewer's word. Completion runs only the slice's own spec. |
| The orchestrator killed a running step with a short timeout, tried to open a pull request it should not have, and left commits and completion-fix briefs for a person to write. | The procedure is prose that a model follows, not code. |
| The owner had to ask "what is it doing" and "why is it slow". | No status view. |

## The improvements, in order

Each is one pull request into `develop`, reviewed by two thermos rounds with no blocking finding, then proven by the
next real feature. Nothing starts before the one above it has merged.

### 0. Finish PR #26 to the standard (before any factory change)

The four restructurings deferred in round 1, one commit each, the full assistant test set run in isolation after
each, then two fresh thermos rounds:

1. Certifications folded into the generic list sections; the three certification files deleted.
2. One table-driven reply check in place of `assistantClient.ts`'s hand-written ladder.
3. The model reply parsed once and dispatched through one table in `assistantStore.ts` and the route.
4. One self-contained card model in `AssistantChat.tsx`.

No slice is added: the app stays as run 1 and item 0 left it (R4).

**Done when:** both thermos rounds report no blocking and no should-fix finding, and every assistant spec and the
acceptance spec pass.

### 1. One design for the whole goal

- A new station between `agentic-discover` and the first spec: `design`. It reads the intent, the decomposition
  and the code it extends, then writes `docs/requirements/<slug>-design.md`. That file holds:
  - the modules and their boundaries;
  - the shared helpers;
  - the extension points (for example "a section registers its reader, its card and its route entry in one table");
  - the file layout;
  - what each slice adds to it.
- Every spec writer gets the design as a required input. The spec check fails a spec that creates a module or a
  helper the design does not name, or copies one it does.
- A design reviewer (read-only) checks the design against the intent and the code before any slice starts.
- **The designer runs on Opus** (owner's ruling, 2026-12-13): the design is the one document every slice builds on.
  It is the only worker not on Sonnet, so the pull request that adds it also amends the model rule in `CLAUDE.md`
  § Never violate and the profile's Models section to name this one exception. The design reviewer stays on Sonnet.
- The design also requires, from what the item 0 cleanup showed:
  - **Rules as tests.** Each boundary the design names becomes a layering test before the first slice, as
    `e2e/support/assistantLayering.ts` does for the assistant.
  - **Registries.** Where several slices extend one feature, each slice adds itself to one table, and leaving it out
    is a type error (as `SECTION_READERS` and `ASSISTANT_FAMILIES` are now).
  - **One map of the app.** The design reads and updates `docs/factory/extension-points.md`, the app's extension
    points across goals, so a later goal reuses one instead of building a parallel copy (PR #27 built subscriptions
    as a second list stack because no such map existed).
- **For future runs only** (owner's ruling, 2026-12-13). The design stage runs for goals started after it lands.
  Existing features get no design file, and the extension-point map is not seeded from them: it starts empty and
  each run's designer adds the points its goal creates or uses. When a goal extends code that predates the map,
  the designer reads that code itself (it is handed the code it extends) and records the point it reuses.
- **The proof is the next real run**, whatever feature that is; no existing feature is rebuilt to prove it.
- **Proof from run 1:** the design would have named the list-section registry, the shared text helpers and the
  single card model up front.

### 2. Decisions keep what the intent asks for

Contract: [decisions.md](decisions.md). Owner ruling (2026-12-13), amending R3 for this pair: improvements 1 and 2 are
proven together by one mini feature run after 2 merges, instead of 1 being proven before 2 starts.

- The spec writer's rule becomes: take the smaller option **that keeps every capability the intent or the story
  names**. A decision that removes or narrows a capability is tagged `[auto: narrows …]` and goes at the top of the
  pull request under "Decisions that narrow what you asked for".
- A `[auto: narrows …]` decision on a definition-of-done line is not allowed; it stops the run (a draft pull request
  with the question), because only the owner can drop part of the goal.
- An existing screen is never changed to match a story's wording (already in `writer.md`; the conveyor treats a
  newly listed `src/app/` file as a rule revision, ec137c9).

### 3. Specs are checked against the code

- `spec-verify` must grep every label, button name, heading, selector, route, import path and file a spec row or
  Step names, and list each with its file and line or `NOT FOUND`. Any `NOT FOUND` that the spec does not create is
  a blocking finding.
- Each spec reviewer echoes the packet's sha256. The conveyor rejects a report with a missing or wrong hash, and
  a report whose `read` does not cover the whole spec.
- The red check refuses a test that loads by path a module with an `@/` runtime import, before the implementer runs, so the conflict is caught at once instead of after two revisions. The test harness itself is not changed (R4).

### 4. Reviews that block what is wrong, and tests beyond the slice

- A review finding that describes wrong behaviour (a wrong result, a refused valid input, a lost or overwritten
  write) is blocking whatever its label. The review schema gains `kind: behaviour | structure | style`; any
  `behaviour` finding blocks.
- Completion runs, besides the slice's own spec, every older spec that names a file, route or screen the slice
  changed (affected-spec selection, build plan step 3).
- **A quality review after every slice:** the thermos quality reviewer runs on the goal's whole diff so far, with
  the design as its yardstick. Its blocking findings are fixed (`step --fix`) before the next slice starts.

### 5. The factory improves itself after every build

Owner's ask (2026-12-13): a self-improving loop at the end of every build. This brings the `retro` station of
[part 3](learning.md) forward from build plan step 5, with the rules below for changing the factory itself.

- **When.** After every build: after the pull request is opened, and also after a stop (as part 3's trigger 3).
- **Input.** Everything that went wrong in the run:
  - gate and red failures, retries, spec revisions and plan corrections;
  - feature-review, per-slice quality and thermos findings, with their type (improvement 4);
  - a cleanup pull request needed after the merge, and any correction the owner made in review;
  - active lessons that were carried but did not prevent a repeat.
- **Output.** For each mistake that can recur, one change at the highest rung that catches it (part 3's ladder):
  1. a gate check or a layering test, when a script can see the mistake;
  2. a line in the spec or test template;
  3. a line in one agent's definition;
  4. a domain note handed to the Steps that touch that area;
  5. an entry in the extension-point map (improvement 1).

  At most five changes per run, the most frequent mistake first, so the factory never churns.
- **Pipeline paths only** (R4). A layering test the loop adds is a factory check over future goals, never an edit of an existing feature's spec.
- **Ratchet: only tighter, never looser.** The loop may add or tighten a check. It may never remove, loosen or
  skip one: a line removed from `check-task.sh`, `guard-bash.sh`, a report schema or an agent's "Never" list is
  refused by the gate when the loop's pull request is built.
- **Every new check is proven.** It must fail on the mistake that caused it (replayed from the run's commit or a
  minimal copy of it) and pass on current `develop`. A check that never fails is not added.
- **Its own pull request.** A change to the factory never rides in the feature's pull request. The loop opens
  `factory: lessons from <slug>` into `develop`, reviewed by thermos, and the owner merges it (R3). Domain notes and
  lesson text follow part 3's K1 (Opus approves) but travel in the same pull request, so the owner sees them all.
- **Did it work.** Each lesson is counted against its mistake in later runs (part 3, "Does a lesson work?"). The run
  measure: the first thermos round of each run finds fewer blocking findings than the run before.
- **First input:** run 1 itself. The item 0 cleanup (PR #28) and its three review rounds are the seed.
- **Proof:** the next real feature ends with a lessons pull request whose every check was shown to fail on its
  cause.

### 6. The whole run in code

- `factory run <slug>` does the spec stage, every step, revisions and corrections, completion, the fix of blocking
  findings, and `complete --finish`. Models do only the work itself.
- Writing the completion-fix brief from blocking findings becomes code, not a person's job.
- Wider than one slice: `factory goal <slug>` runs discover, every slice in order, the per-slice quality review,
  acceptance, the thermos stage, the pull request and the loop of improvement 5. Run 1's orchestrator mistakes
  (a killed step, a wrong pull request) all happened in the stages outside the conveyor.
- The orchestrator agent shrinks to "run `factory goal`, report each stop".
- Timeouts, flags and pushes are decided in code, so no model can kill a step or open a pull request by mistake.

### 7. A status view the owner can read

- `factory status` and a page (an artifact, refreshed after every event) show:
  - the slice and step;
  - what is running and for how long;
  - the limits used;
  - the last finding;
  - what would stop the run next.

### 8. Smaller fixes, bundled into one pull request

- `red` checks that every E2E id a Step names has a titled test, before the implementer runs.
- The conveyor clears `NODE_OPTIONS` for the worker build.
- The factory runs every e2e spec through the isolated runner (`scripts/e2e-isolated.ts`, one process and one stand-in database per spec), never several specs in one Playwright process.
- Assistant details move from `CLAUDE.md` to `Reference.md` (`CLAUDE.md` is loaded into every session and grew by a
  paragraph per slice).
- Thermos also reviews the factory code in a pull request that changes it.
- A load timeout like E2E-ACC-05's (fails when three specs run at once, passes alone) is classed by the factory as a flake under part 5's flake rule: rerun alone, recorded, and listed in the pull request. The test itself is not changed (R4).

## How the build plan changes

- Improvements 1 to 4 come before build plan steps 3 to 6, because they decide the quality of what ships. Step 3's
  affected-spec selection is pulled into improvement 4.
- Improvement 5 pulls build plan step 5's `retro` station forward. The rest of step 5 (the `CLAUDE.md` split, mining
  the 81 earlier features, the `knowledge` station) stays where it is.
- Build plan step 7 (parallel parts) is parked by R2.
- Speed work (spec the next slice while one builds, build reuse) is dropped by R1.
