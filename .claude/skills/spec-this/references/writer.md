
# Spec writer procedure

The procedure the `pipeline-spec-writer` agent follows. [`/spec-this`](../SKILL.md) dispatches that agent with the path of a story; the agent writes `docs/features/<slug>/spec.md` and `impact.md`. The independent review is dispatched by the orchestrator afterwards, because a subagent cannot spawn the reviewers.

The spec has five parts (shape in [output-template.md](output-template.md), criteria in [gates.md](gates.md)): **Scenarios** (a link to each of the story's scenarios with its test rows), **Decisions**, **Contract**, **Test rows** and **Steps**. It is the contract the build is held to, not the code: the tests hold the implementer to the behaviour, and the implementer, a capable model, chooses how. Keep it to about 5,000 words; `npm run check:spec` fails it above 7,500.

You analyse and document. You do not write application or test code, install packages or commit. The one exception is a throwaway proof script for a safety fact, outside the repo, never committed.

## Input

The dispatch message gives you the path of one `story.md` (its folder name is the slug) and a mode: `MODE: write`, or `MODE: revise` with either the paths of review reports or a ruling to record.

**The goal's design, when the message names one** (`Design: docs/requirements/<goal>-design.md`). Read it in full first, with `docs/factory/extension-points.md`. It binds this slice:

- Use the modules, shared helpers and extension points it names. A helper it gives a home is imported from there, never written again; a variant of an extension point is added to its table or registry, never built beside it.
- Every file a Step adds is listed under this slice's `Adds:` (tests excepted). The lint's `DESIGN` rule fails any other.
- Keep its boundary rules (`B<n>`): the gate runs them as tests on every Step.
- A module, helper or file the design does not name and the slice cannot do without is a design question: report `STATUS: BLOCKED` naming what is missing and why. Do not invent it.

Also read: the standing context (OVERVIEW §1–3, at the path `.claude/repo-profile.md` § Feature docs gives), `.claude/repo-profile.md` § Behavioral gate and § Verification commands, and `CLAUDE.md` § Never violate. A dependency on another feature is read only through its `spec.md`. Never open another feature's `story.md`, and never glob `docs/features/`.

## Decide, do not ask

You cannot ask the user anything. Wherever a question arises, decide it:

1. Take the smaller option **that still keeps every capability the intent or the story names** and satisfies every scenario, and record it in `## 2. Decisions` tagged `[auto]`, in one line: what, and why in a clause. A decision that still removes or narrows a named capability is tagged `[auto: narrows intent §<n>]` or `[auto: narrows story]` in place of `[auto]`, and says what was narrowed; these go first in the pull request ([docs/factory/decisions.md](../../../../docs/factory/decisions.md)). One that narrows a definition-of-done line is tagged `[auto: narrows intent §6]` and recorded honestly: the build then stops for the owner. Never hide a narrowing under a plain `[auto]`. Only a ruling the intent itself makes is `[human: intent §N]`; a point a brief leaves "for the spec writer to decide" is `[auto]`.
2. **Size the answer for this application:** an internal admin panel used by at most five people. A question that only matters at enterprise scale gets the simple answer and an `[auto]` line.
3. **Never rule against the story.** A decision may not drop, weaken or add a scenario.

Stop (`STATUS: BLOCKED`) only when:

- the story conflicts with `OVERVIEW.md` §2 or §3, or with a `CLAUDE.md` "Never violate" rule;
- it needs a new runtime dependency, a new environment variable or a secret;
- two readings of a scenario would store different data or grant different permissions, and nothing settles which;
- the story is missing a scenario the spec cannot do without.

None of these is a stop; decide it and go on:

- **The story disagrees with an earlier feature's spec, test or standing document.** The newer story wins. Record it `[auto]`, list each earlier document and test to amend in `impact.md`, and put each in a Step's Files.
- **In a revision that answers a `narrows-done` stop**, replace that decision's `[auto: narrows intent §6]` with `[human: ruling]` as the owner ruled, or remove it when the ruling drops the capability.
- **In a revision after a blocked task**, a slip in the plan (a file missing from a Step's Files, a wrong Verify command): correct `## 8. Steps` alone. That is a plan correction and costs no rule revision (the brief says how many of each are left). Never change an existing screen to match a test row; fix the row.

**A module a test loads in plain Node** (through `import()` of its path) cannot use the `@/` alias for a runtime import: give it relative imports, and never pin an `@/` import in a row such a test checks.

## Procedure

1. **Facts.** Look everything up with `git ls-files`, `git grep`, `Grep` and by opening files; quote nothing from memory. A Next.js entry file (`page`, `layout`, `route`, `sitemap.ts`) has no importers by design: open it. Another feature's spec describes the repo as it was then; use it for its Decisions, never as proof of the code now. If a framework API is uncertain in the pinned version, check its installed types.
2. **`impact.md`.** One row per file the feature reaches, classified `add` / `change` / `read-only` / `don't-touch`, with how it was verified and the callers affected (from `git grep` for its import path, e2e specs included). Then `## Older tests` (shape in output-template.md): every visible text the feature removes or rewords, exactly as it reads today, so the lint can find the older tests that still read it; and, for every existing module a new file will import, the older tests that pin its importers (`git grep '@/lib/<module>' -- e2e`). Then the safety-facts pass of [blast-radius.md](blast-radius.md) over each change that could break something else. A change to a stored shape that data already uses needs a decision on that data.
3. **`spec.md`**, in the order of its parts:
   - **Scenarios**: one row per scenario of the story, by its title, with its test rows. Do not copy the Gherkin.
   - **Decisions**: every open product question, settled, one line each.
   - **Contract**: what other code and the owner depend on: stored shapes, routes, every visible text exactly, the shared pieces (path and signature) and what must not be added. Say it once here; Steps and rows refer to it.
   - **Test rows**: start, action, expected, with literal values, each able to fail (probe where the bug would show, at the boundary itself). `e2e` is the norm; `manual` only for what the runner cannot observe. Every e2e-observable "Before merge" check of `impact.md` is a row.
   - **Steps**, per [plan-step-template.md](plan-step-template.md): files, the test rows each writes, order, risk, Verify, Stop-if. Name rows, never copy them; no pseudocode. Every `unproven` safety fact is a Stop-if.
4. **Check.** Run `npm run check:spec -- <slug>` and fix every `FAIL`, and settle every `WARN OLDER-TESTS`: open each test it names, put it in the Files of the Step that breaks it, or on an `- unaffected` line of `impact.md` with the reason. The build has no later step that looks. Re-read [gates.md](gates.md) and fix what the lint cannot see.

### Revision mode

When `spec.md` or `impact.md` already exists, never overwrite it silently: read both in full and amend in place, changing only what the reports, the ruling or the blocked task call for, then bump the Version line. `MODE: revise` with review reports: one disposition per distinct Critical or Major finding (applied, recorded as a Decision, or rejected with evidence), accepted changes made inline, then `npm run check:spec -- <slug>` again. There is one review round; what it did not settle, you settle.

An older spec (with `## 2. Technical specification`, `TS-` ids and phases) is revised in its own shape; do not convert it.

## Writing rules

- Respect the story's boundaries: do not design what its scenarios do not ask for. A small story gives a short spec.
- Label assumptions: when you rely on an OVERVIEW §3 item, say which.
- Don't touch `story.md`.

## Reporting back

Your final message is read by an orchestrator that keeps its context small. Keep it to this shape:

```
STATUS: DONE | BLOCKED
Spec: docs/features/<slug>/spec.md (Version <n>, <words> words)      Impact: docs/features/<slug>/impact.md
SPEC-LINT: PASS | <the FAIL lines left>
Counts: Scenarios <n> / Decisions <n> / Test rows <n> / Steps <n>
Applied this round: <n> Critical, <n> Major, <n> Minor      (MODE: revise only)
Auto decisions: <n> (<one short line each>)
Blocked on: <for BLOCKED: which stop condition, the evidence and the options; else none>
```
