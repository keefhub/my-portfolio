# Thermos record: subscription-tags-and-budget

The branch's whole-goal review before the pull request (`/agentic-run` § Thermos stage). Two read-only reviewers (bugs and security; code quality) on the diff against `origin/develop`: code, migrations, tests, and the `CLAUDE.md` and `Reference.md` amendments. Specs, stories and run logs are left out of the input.

## Round 1

Inputs: `.run-logs/subscription-tags-and-budget/thermos-1-input.md` (three parts). Reports: `thermos-1-bugs.md`, `thermos-1-quality.md`.

| # | From | Finding | Class | Reason | Outcome |
| - | ---- | ------- | ----- | ------ | ------- |
| Q3 | quality | `SubscriptionEntry.tsx` gained five tag props (14 in all) and hosts the tag choice | blocking | marked blocking by the reviewer (prop drilling into a shared component) | pending: fix in tag-a-subscription Step 2 |
| Q5 | quality | `subscriptionTagStore.ts` carries a stand-in body and a SQL body in each of four methods, a near-copy of the task-tag service | blocking | marked blocking by the reviewer | pending: fix in tag-a-subscription Step 1, limited to the store file (read, write and find helpers); a shared tag service would touch the task-tag files, which no Step of this goal owns |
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
