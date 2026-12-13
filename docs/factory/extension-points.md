# Extension points

The app's extension points across goals: the tables, registries and shared modules a feature extends instead of
building its own. The design stage ([design-stage.md](design-stage.md)) reads this before designing a goal and adds
a row for each point the goal creates, or reuses from code older than this map. A row is never removed or rewritten
by another goal's designer.

The map started empty on purpose (owner's ruling, 2026-12-13): it is not back-filled from features built before
the design stage.

| Point | Where | How a feature extends it | Recorded by |
| --- | --- | --- | --- |
| Pie slice kinds of the subscription budget | `src/lib/admin/subscriptionBudget.ts` `SLICE_KINDS` (`Record<PieSliceKind, …>`) | Add the kind to the `PieSliceKind` union and its label and token colour to `SLICE_KINDS`; a missing entry is a compile error. The pie and its text list read only this table | subscription-tags-and-budget |
| Notes of the subscription budget | `src/lib/admin/subscriptionBudget.ts` `BUDGET_NOTES` (`Record<BudgetNote["kind"], …>`) | Add a member to the `BudgetNote` union and its text to `BUDGET_NOTES`; a missing text is a compile error. `SubscriptionBudget.tsx` renders notes only through it | subscription-tags-and-budget |
| Lazy Recharts chart | One chart file imports `recharts`, one panel file loads it with `next/dynamic` (`BurndownChart.tsx`/`BurndownPanel.tsx`, `SubscriptionPie.tsx`/`SubscriptionBudget.tsx`) | A new pair only with the owner's approval, named in the `recharts` and `next/dynamic` importer lists of `e2e/sprint-burndown.spec.ts` and in the CLAUDE.md Recharts rule | subscription-tags-and-budget |
| First-use schema step | `src/lib/server/database.ts` `ownSchemaRunner` | A new table group makes its own runner: a step name, its statements (the referenced tables' statements first), an unreachable marker and a code | subscription-tags-and-budget |
| Owner-only admin route | `src/lib/server/adminRoute.ts` (`ownerRefusal`, `guarded`, `problemReply`, `deleteReply`) | A route under `src/app/api/admin/` builds `ownerRefusal(getPanelState)` once and starts every handler with `const refused = await refusal();` | subscription-tags-and-budget |
| Tag name rule | `src/lib/admin/taskTags.ts` `checkTagName`, `tagKey`, `TAG_NAME_LIMIT` | A kind of tag calls `checkTagName` with any `{ id, name }` list and keeps only its wording in its own module | subscription-tags-and-budget |
| Monthly amount of subscriptions | `src/lib/admin/subscriptionTotals.ts` `monthlyCents` | Any per-currency monthly figure (totals, pie, Left over) calls `monthlyCents`: a yearly price is a twelfth, rounded once | subscription-tags-and-budget |
