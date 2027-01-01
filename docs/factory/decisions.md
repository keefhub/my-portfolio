# Decisions keep what was asked

Status: **contract** (2026-12-13). Improvement 2 of [run-1-review.md](run-1-review.md).

## Why

In run 1 the spec writer's rule "take the smaller option" removed a capability the owner asked for ("tidy up /
rewrite": the model never sees saved text), and nothing noticed: the decision was a plain `[auto]` line among
dozens. A decision may still narrow a capability, because the run must not stop for every product question, but
it must say so, the owner must see it first in the pull request, and a decision that drops part of the definition
of done is never the agent's to make.

## The tag

A decision that removes or narrows a capability named by the intent or the story is tagged, in place of `[auto]`:

| Tag | Where | Means |
| --- | --- | --- |
| `[auto: narrows intent §<n>]` (also `§<n>.<m>`) | `story.md` (`## Assumptions`) or `spec.md` (Decisions) | narrows a capability the intent's section `<n>` names |
| `[auto: narrows story]` | `spec.md` only | narrows a capability the story's narrative names (never a scenario: a decision may still not drop or weaken a scenario) |

- Any text that starts `[auto: narrows` and is not one of these forms is **malformed**. `[auto: narrows story]` in a
  `story.md` is malformed.
- A tag inside a fenced code block is not read.
- Plain `[auto]`, `[human: …]` and other `[auto: <words>]` forms that do not start with `narrows` (older specs hold
  `[auto: the name]`) are not narrowing tags and are ignored.
- `[auto: narrows intent §6]` (the definition of done, any `§6.<m>`) is well-formed but **forbidden**: it stops the
  build (below). The writer still records it honestly; hiding it is the failure the reviewers look for.

## The command: `factory decisions <slug> [<slug>…] [--markdown | --check]`

A reader; it writes nothing, takes no lock, needs no work branch.

- For each slug it reads `docs/features/<slug>/story.md` and, when present, `docs/features/<slug>/spec.md`. A slug
  with no `story.md` is REFUSED `no-story-<slug>`, with nothing printed before it. No slug: REFUSED `no-slug`.
- A REFUSED answer is the CLI's usual `FACTORY: decisions REFUSED <reason>`, exit 2.
- Without `--markdown` it prints one line per narrowing tag, in slug order, then file order (story, spec), then line
  order:
  `NARROWS <slug> <file>:<line> <source> — <the line's text, tag removed, trimmed>`
  where `<file>` is `story.md` or `spec.md` and `<source>` is `intent §<n>` (as written) or `story`.
  A malformed tag prints `MALFORMED <slug> <file>:<line> <the tag as written>`.
- With `--markdown` it prints the pull request section instead:

  ```
  ## Decisions that narrow what you asked for

  - **<slug>** (`spec.md:31`, intent §2): <text>
  ```

  one bullet per narrowing in the same order, or the heading followed by a line `None.` A forbidden or malformed tag
  is still listed, marked `**stops the run**` / `**malformed**` after the source.
- Last line: `FACTORY: decisions OK <n> narrowing(s)`, exit 0; or `FACTORY: decisions FAIL narrows-malformed`,
  exit 1, when any tag is malformed; else `FACTORY: decisions FAIL narrows-done`, exit 1, when any tag cites §6.
  Malformed wins over §6 when both occur. The listing is printed in full before the last line either way.

## Where it bites

1. **`check:spec` rule NARROWS** (`scripts/check-spec.sh`, through `factory decisions <slug> --check`, Hardening
   rule 6): `PASS NARROWS <n> narrowing decision(s) tagged` (also for 0); `FAIL NARROWS <file>:<line> malformed
   tag <tag>` per malformed tag; `WARN NARROWS <file>:<line> narrows the definition of done: the build will stop for
   the owner` per §6 tag. A §6 tag is a warning, not a failure, on purpose: a failing check invites the writer to
   delete the tag, and the stop is the owner's question.
2. **`factory step`** checks the slug's decisions first, after the argument refusals, the work-branch check and the
   lock, and before the already-done answer and any worker (so a completion fix and a resume are checked too). On
   `narrows-malformed` or `narrows-done` it stops with that token (`failWithStop`, step and attempt null): the stop
   detail lists each offending `NARROWS`/`MALFORMED` line and, for `narrows-done`, the question:
   `Only the owner can drop part of the definition of done. Answer with a ruling (/spec-this <slug> revise) or amend the intent's §6.`
   A slice with no `story.md` is read from its spec alone (Hardening rule 5). No worker runs, nothing is committed, `--pr` opens the draft pull request as every stop does.
3. **The pull request.** `/agentic-run` and `/run-this` put the output of
   `npm run factory -- decisions <every slice> --markdown` first in the body (after a Stop section when there is
   one), before the per-slice sections.
4. **The writers.** `writer.md` rule 1 becomes: take the smaller option **that keeps every capability the intent or
   the story names**; a decision that still removes or narrows one is tagged as above. The slice author
   (`agentic-discover`) tags an Assumption the same way (intent sources only).
5. **The reviewers.** An `[auto]` decision or Assumption that removes or narrows a capability the story or intent
   names and is not tagged is a **blocking** finding: in `coverage-review.md` (check 12) for stories, and for the spec
   reviewer that compares the spec with the story (`spec-codebase-verifier`).

## New stop tokens

| Token | Where |
| --- | --- |
| `narrows-done` | `step`: a decision in the story or spec narrows the intent's definition of done (§6) |
| `narrows-malformed` | `step`: a `[auto: narrows …]` tag in the story or spec is malformed |

## Tests: `e2e/factory-decisions.spec.ts`

Node-only, on the factory fixtures (a throwaway repository, `CLAUDE_STUB`).

| ID | Checks |
| --- | --- |
| E2E-01 | `decisions <slug>` on a story and spec with no narrowing tag prints only `FACTORY: decisions OK 0 narrowing(s)`, exit 0 |
| E2E-02 | each narrowing tag of `story.md` and `spec.md` is one `NARROWS` line with the right file, line number, source and text, in story-then-spec, line order; `[auto]`, `[human: intent §2]`, `[auto: the name]` and a tag inside a fenced block are not listed; the count matches |
| E2E-03 | `[auto: narrows]`, `[auto: narrows intent]`, `[auto: narrows §2]` and `[auto: narrows story]` in `story.md` are each a `MALFORMED` line; last line `FAIL narrows-malformed`, exit 1 |
| E2E-04 | `[auto: narrows intent §6]` and `[auto: narrows intent §6.2]` are listed and end `FAIL narrows-done`, exit 1; with a malformed tag as well the result is `narrows-malformed` |
| E2E-05 | a spec-less slug reads `story.md` alone; an unknown slug is REFUSED `no-story-<slug>` with nothing printed before it; no slug is REFUSED `no-slug` |
| E2E-06 | `--markdown` over two slugs prints the heading and one bullet per narrowing in slug order with slug, file:line and source; none prints the heading and `None.`; a §6 tag is marked `**stops the run**` |
| E2E-07 | `check:spec` prints `PASS NARROWS` with the count, `FAIL NARROWS` per malformed tag (and the spec lint fails), and `WARN NARROWS` for a §6 tag (and the lint still passes when nothing else fails) |
| E2E-08 | `step` on a slice whose spec cites §6 stops `narrows-done` with no worker run (the stub's call log is empty), nothing committed, the stop detail naming the decision line and the owner question, and a `stop` event recorded |
| E2E-09 | `step` on a slice whose story holds a malformed tag stops `narrows-malformed` with no worker run |
| E2E-10 | `step` on a step already committed still stops `narrows-done` when a §6 tag is present (the check runs before already-done) |
| E2E-11 | `[guard]` `step` on a slice with only well-formed non-§6 narrowing tags runs as before (the worker is dispatched) |

## Hardening (thermos round 1)

A safety check must fail loudly rather than pass silently. These rules replace anything above that disagrees.

1. **Fences.** A fence opens on a line whose first non-space text is three or more backticks or three or more `~`, and
   closes only on a line of the same character at least as long (and nothing else but spaces). A `~~~` line inside a
   backtick fence, or a shorter run, does not close it. A fence still open at the end of a file is one
   `MALFORMED <slug> <file>:<line of the opening> unclosed fence` line, and the verdict is `narrows-malformed`.
2. **Inline code.** A tag inside an inline code span (between matching backtick runs on one line) is not read, so prose
   that quotes a tag in backticks is not a decision. A tag in plain text is read wherever it is (list, table, heading).
3. **Near misses are malformed, never ignored.** A candidate is any text matching `[`, optional spaces, `auto` (any
   case), optional spaces, `:`, optional spaces, `narrow` (any case), up to the first `]` on the line (or the line's end).
   Only the exact forms `[auto: narrows intent §<n>]`, `[auto: narrows intent §<n>.<m>]` and (spec only)
   `[auto: narrows story]` are well-formed; every other candidate (`[Auto: narrows …]`, `[auto:narrows …]`,
   `[auto: narrow story]`, `[auto:  narrows …]`) is `MALFORMED`.
4. **Section numbers have no leading zero** (`§<n>` with `<n>` from 1, written without a leading 0). `§06` is malformed.
   Section 6 is forbidden whatever follows it (`§6`, `§6.2`).
5. **One reading of a story-less slice.** The `decisions` command reads `story.md` and `spec.md` when present; it is
   REFUSED `no-story-<slug>` only when neither exists. `step`, `check:spec` and the pull request body therefore read
   the same thing, and no caller needs a special option.
6. **One place for the rule.** `factory decisions <slug> --check` prints the spec lint's own lines for the NARROWS rule
   (`PASS NARROWS …`, `FAIL NARROWS …`, `WARN NARROWS …`, as in § Where it bites, item 1) and nothing else, then the usual
   last line; `check:spec` prints those lines as they are and counts their FAILs and WARNs. The §6 and malformed rules
   live only in `decisions.ts`. When the command prints no NARROWS line, `check:spec` prints
   `FAIL NARROWS factory decisions printed nothing (are dependencies installed?)`.
7. **The way out of a `narrows-done` stop.** The owner answers through `/spec-this <slug> revise` (a ruling) or by
   amending the intent's §6. The writer then records the ruling as `[human: ruling]` on that decision in place of the
   tag (or removes the decision when the amended intent no longer asks for the capability); the next `step` then runs.
   `writer.md` says so in its revision rules. A tag in `story.md` (the slice author's Assumptions) is outside the spec
   writer's files: the owner's ruling is recorded there by hand, or by re-running `/agentic-discover` for the slice; the
   stop detail names the file and line of every offending tag.

| ID | Checks |
| --- | --- |
| E2E-12 | a tag inside a ```` fence that holds a ``` line, and inside a ``` fence that holds a `~~~` line, is not listed; a tag after the real close is listed |
| E2E-13 | an unclosed fence ends `FAIL narrows-malformed` with `MALFORMED … unclosed fence` at the opening line |
| E2E-14 | `[Auto: narrows intent §2]`, `[auto:narrows intent §2]`, `[auto: narrow story]` and `[auto:  narrows intent §2]` are each `MALFORMED` |
| E2E-15 | `[auto: narrows intent §06]` is `MALFORMED`; `[auto: narrows intent §6.10]` is `narrows-done` |
| E2E-16 | a tag inside an inline code span is not listed; the same tag in plain text on the same line is |
| E2E-17 | `decisions` on a slug with a spec and no story reads the spec (lists its tags, exit 0); with neither it is REFUSED `no-story-<slug>` |
| E2E-18 | `decisions <slug> --check` prints only `PASS|FAIL|WARN NARROWS` lines and the last line, matching what `check:spec` prints for the same spec |
| E2E-19 | `check:spec` on a slice with a spec and no story prints `PASS NARROWS` (no refusal) |
