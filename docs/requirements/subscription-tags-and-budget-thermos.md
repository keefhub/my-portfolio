# Thermos record: subscription-tags-and-budget

The branch's whole-goal review before the pull request (`/agentic-run` § Thermos stage). Two read-only reviewers (bugs and security; code quality) on the diff against `origin/develop`: code, migrations, tests, and the `CLAUDE.md` and `Reference.md` amendments. Specs, stories and run logs are left out of the input.

## Round 1

Inputs: `.run-logs/subscription-tags-and-budget/thermos-1-input.md` (three parts). Reports: `thermos-1-bugs.md`, `thermos-1-quality.md`.

| # | From | Finding | Class | Reason | Outcome |
| - | ---- | ------- | ----- | ------ | ------- |
| Q3 | quality | `SubscriptionEntry.tsx` gained five tag props (14 in all) and hosts the tag choice | blocking | marked blocking by the reviewer (prop drilling into a shared component) | fixed in f9b2fef |
| Q5 | quality | `subscriptionTagStore.ts` carries a stand-in body and a SQL body in each of four methods, a near-copy of the task-tag service | blocking | marked blocking by the reviewer | fixed in 3ca9810 (helpers inside the store file; a shared tag service would touch the task-tag files, which no Step of this goal owns) |
| Q1 | quality | render-time `setChoice` duplicates `effectiveChoice` | note | cleanup | note |
| Q2 | quality | `buildBudget` called only for the failed constant; income-state mapping inline | note | cleanup | note |
| Q4 | quality | repeated CSS blocks; bare-element selector; `.filterButtonOn` border width shifts layout | note | cosmetic | note |
| Q6 | quality | tag errors reuse the `SubscriptionGone` kind; stringly `what` flag | note | naming | note |
| Q7 | quality | pass-through `checkSubscriptionTagName`; re-listed problem codes and messages | note | cleanup | note |
| Q8 | quality | two casts in `SubscriptionBudget.tsx` | note | typing | note |
| Q9 | quality | "Left over" label twice; long `buildBudget`; shares can total 99% or 101% | note | cleanup | note |
| Q10 | quality | casts after `checkIncome` in the income store | note | typing | note |
| Q11 | quality | hand-rolled prop-to-state sync in `SubscriptionIncome.tsx` | note | cleanup | note |
| Q12 | quality | exact importer list in `sprint-burndown.spec.ts` is brittle | note | test style | note |
| Q13 | quality | `CLAUDE.md` Content storage paragraph grows without bound | note | docs | note |
| B1 | bugs | per-tag rounding can differ by cents from the overall spend | note | accepted by the spend-pie spec D-04 | note |
| B2 | bugs | a tag's pie colour follows its slice index | note | cosmetic | note |
| B3 | bugs | a failed income read hides the form until reload | note | the story's failure behaviour | note |

## Round 2

Inputs: `.run-logs/subscription-tags-and-budget/thermos-2-input.md` (three parts). Reports: `thermos-2-bugs.md` (0 blocking; both round-1 fixes keep every behaviour), `thermos-2-quality.md` (1 blocking). Round 2 fixes nothing.

| # | From | Finding | Class | Reason | Outcome |
| - | ---- | ------- | ----- | ------ | ------- |
| R2-Q1 | quality | `SubscriptionTagManager.tsx` `finish()` decides that a tag is gone by comparing the outcome's message text with `subscriptionTagGoneMessage(goneName)`; the hook's `TagOutcome` should carry a typed `gone` flag | blocking | marked blocking by the reviewer (control flow on message text) | fixed in c3de02f at the owner's request after round 2 (outside the round's rules: it touches the Step 1 type and the Step 2 manager and hook); verified by typecheck, lint, build and all 14 subscription specs, 218 passed |
| R2-Q2 | quality | the tag manager twins `TagManager.tsx`; `remove()` could use `readDeleteReply` | note | reuse | note |
| R2-Q3 | quality | `buildBudget` failed mode | note | same as Q2 | note |
| R2-Q4 | quality | income state modelled three times; "set" with no income is representable | note | typing | note |
| R2-Q5 | quality | database path pre-checks and the foreign-key catch overlap | note | cleanup | note |
| R2-Q6 | quality | `{" "}` spacer in `SubscriptionTagFilter.tsx` for test text | note | test style | note |
| R2-Q7 | quality | slice colour by index | note | same as B2 | note |
| R2-Q8 | quality | "Left over" twice; income cents rounded twice; render-time `setChoice` | note | same as Q1 and Q9 | note |
| R2-B1..3 | bugs | shares can total 99% or 101%; render-time `setChoice`; tag line appears once tags load | note | same as Q9, Q1; cosmetic | note |

Result: pass (after the owner-requested fix of R2-Q1; no blocking finding is open)
