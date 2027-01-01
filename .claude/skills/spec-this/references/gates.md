# Review criteria

What a finished spec must meet. The writer checks it before reporting; `spec-codebase-verifier` and `spec-cold-reader`
(the two reviewers `/spec-this` dispatches once) and `/enhance-this-spec` judge against the same list. A criterion
changes here or nowhere. `npm run check:spec -- <slug>` checks the mechanical ones (marked **lint**); the reviewers
spend their round on the rest.

A criterion that cannot be met is never marked met. The writer decides what it can (`[auto]`, writer.md § Decide, do
not ask) and reports `BLOCKED` only for a stop condition.

## The whole spec

- **lint** Five parts, in order: `## 1. Scenarios`, `## 2. Decisions`, `## 3. Contract`, `## 4. Test rows`,
  `## 8. Steps`.
- **lint** About 5,000 words: a warning above 5,000, a failure above 7,500.
- Nothing is said twice. The story's Gherkin, a standing rule (`CLAUDE.md`, the intent, the design) and a test row
  each live in one place and are named elsewhere.
- Every fact about the repo (a file exists, a signature, a caller, a route) was taken from `git`, `Grep` or an opened
  file, and `impact.md` says how.

## 1. Scenarios

- Every scenario of `story.md` is a row, under its own title; none is dropped, weakened or added.
- **lint** Every row names at least one test row, and every id it names is in `## 4. Test rows`.

## 2. Decisions

- Every product question the story leaves open (what the owner sees, what is stored, who may do what, a limit, an
  order, a message's wording) is settled here or in the Contract.
- **lint** (warning) Every decision carries a tag: `[auto]`, `[auto: narrows …]` or `[human: …]`.
- **lint** A narrowing tag is well formed (docs/factory/decisions.md); one that narrows the definition of done is a
  warning, and the build stops for the owner.
- No decision drops, weakens or adds a scenario.

## 3. Contract

- Every name other code or the owner depends on is stated once: types and stored shapes, routes and their answers,
  every visible text exactly, the shared pieces with path and signature, and what must not be added.
- A change to a stored shape that existing data already uses says what happens to that data.
- It agrees with the goal's design: the modules, helpers and extension points it names are used, not rebuilt.
- No function bodies; a short snippet only for boundary-prone logic.

## 4. Test rows

- Every row can fail: its probe values are ones at which the bug under test shows, a boundary is probed at the
  boundary, and the arithmetic is right.
- Literal values in Start and Expected: a test author writes the test with no product choice.
- `e2e` for anything the runner can drive; `manual` only for what it cannot observe, with the reason.
- Every "Before merge" check of `impact.md` that an e2e test can observe is a row.

## 8. Steps

- **lint** Every Step has `Tests`, `Risk` (high or low, with a reason), `Verify` and `Stop-if`.
- **lint** Every e2e row is named by exactly one Step's `Tests` and run by some Verify.
- **lint** No Step copies a test row (a `| E2E-NN |` line, or a Start, Action or Expected cell repeated word for word).
- **lint** Every `change` path exists or is added by an earlier Step; every `add` path is free; when a design names
  the slice, every non-test `add` path is in its `Adds:`.
- **lint** Every Files line is one verb and one path; every path `impact.md` classes `add` or `change` is in a Step's Files.
- **lint** When a Step changes a screen, `impact.md` § Older tests lists the texts replaced; every older test that still
  reads one is in a Step's Files or called unaffected. Older tests that name a changed source file are a warning: open each.
- **lint** No open-decision wording (choose, decide, or similar, as appropriate, TBD).
- **lint** A Verify that runs several spec files passes `--workers=1`.
- Steps are ordered: a Step depends only on earlier ones.
- Read with only the packet (Decisions, Contract, the Step, its rows), a capable implementer can build the Step
  without a product choice. Files cover everything it must touch.
- `Risk: high` on every Step that implements a safety fact or a rule about who may see or change data.
- Every `unproven` safety fact of `impact.md` is some Step's Stop-if.

## impact.md

- Every file the feature reaches is a row classified `add`, `change`, `read-only` or `don't-touch`, with how it was
  verified and the callers affected.
- Safety facts cover every `change` that could break something else, each with the ladder level it reached
  (`blast-radius.md`) or marked `unproven`.

## Reviewer mapping

| Reviewer agent | Checks |
| --- | --- |
| `spec-codebase-verifier` | Every claim about the repo (a file, a signature, a caller, "already exists", "reuse") and every safety-fact proof, against the real code |
| `spec-cold-reader` | The Steps read as the implementer with only the packet: guesses, open choices, missing Files, rows that cannot fail |
