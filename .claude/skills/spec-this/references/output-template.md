# Output templates

Two files: `spec.md` (five parts) and `impact.md` (the facts the spec rests on). The review criteria are in
[gates.md](gates.md); the Step block is in [plan-step-template.md](plan-step-template.md). Ids are `E2E-01`,
`E2E-02`, … unique within the feature folder. No file name carries a date; the date lives in the header.

**Budget.** A slice's `spec.md` is about 5,000 words. `npm run check:spec` warns above 5,000 and fails above 7,500.
A spec grows long by repeating itself: the story's Gherkin, a standing rule, a test row inside a Step. Link or name
those instead. A small story gives a short spec; do not pad it.

## `docs/features/<slug>/spec.md`

```markdown
# <Feature Title> — Feature Specification

> Story: [story.md](story.md). Impact: [impact.md](impact.md). Design: <docs/requirements/<goal>-design.md, or none>.
> Version 1 · <today, ISO 8601>

## 1. Scenarios

The story's Gherkin scenarios are the acceptance criteria. They are not copied here; each is named and given the
test rows that prove it.

| Scenario (story.md) | Test rows |
| --- | --- |
| <the scenario's title, as the story writes it> | E2E-01, E2E-02 |

## 2. Decisions

One line each, tagged. A standing rule is cited by name (`CLAUDE.md` Invariant 1, intent §5), never copied.

- D1 — <what was decided, and why in a clause> [auto]
- D2 — <a decision the intent rules> [human: intent §4]
- D3 — <a decision that narrows what was asked, and what it narrows> [auto: narrows story]

## 3. Contract

What other code and the owner depend on, and nothing else. Use the headings the feature needs; leave out the rest.

### Data
Types (in the repo's own language) for anything stored or passed between modules; table, column and key names.

### Routes
Method, address, body, the answers and their status codes, who may call it.

### Visible text
Every message, label and button text the owner sees, exactly.

### Shared pieces
Each existing module, helper or component the slice reuses, with its path and signature, and the new ones other
code will use.

### Must not
What must not be added or changed: a route, a dependency, a public page, a stored shape.

## 4. Test rows

One row per check. Literal values: the test author turns each row into a test with no product choice, and picks
the mechanics itself.

| ID | Scenario | Method | Start | Action | Expected |
| --- | --- | --- | --- | --- | --- |
| E2E-01 | <scenario title> | e2e | <the state before: data, signed in or not, viewport> | <what the owner or the request does> | <the exact text, count, address, status or stored value after> |

`Method` is `e2e` (the norm: anything the runner can drive), `compiler` (a type shape the checker proves) or
`manual` (only what the runner cannot observe; `Start` says why). A removed row keeps its id with `—` as its method.

## 8. Steps

The Step list keeps the number 8: the conveyor reads `## 8.` and `### Step N`. One `### Step N` block per Step, as
in plan-step-template.md.
```

## `docs/features/<slug>/impact.md`

```markdown
# <Feature Title> — Impact

> Spec: [spec.md](spec.md). Date: <today, ISO 8601>.

## Files

| Path | Class | Verified | Callers affected | Why |
| ---- | ----- | -------- | ---------------- | --- |

`Class` is `add`, `change`, `read-only` or `don't-touch`. `Verified` says how it was checked (`git ls-files`, an
opened file); for `add`, that the path is free.

Every path classed `add` or `change` is in some Step's Files (`check:spec` IMPACT).

## Older tests

- replaces "<a visible text the feature removes or rewords, exactly as it reads today>"
- unaffected `e2e/<file>.spec.ts` — <why the change does not break it>
- none — <reason>          <!-- only when the feature rewords nothing and no older test is named -->

Required when a Step changes a screen. One bullet per text and per file (an `unaffected` bullet may name several files
that share one reason). `check:spec` OLDER-TESTS finds the older tests that still read a replaced text, or that name a
source file the Steps change; each goes in the Files of the Step that breaks it, or here as `unaffected`.

## Safety facts

Per `references/blast-radius.md`, for each change that could break something else.

| Change | Safety fact | Level reached (1–5) | Proof |
| ------ | ----------- | ------------------- | ----- |

**Risks**: how it breaks, `file:line`, and where the spec carries it (a Decision, a test row or a Step's Stop-if).
**Before merge**: the cheapest check that catches the real bug; an e2e one becomes a test row.
```
