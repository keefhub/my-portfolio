# Design: subscription-tags-and-budget

Status: reviewed
Intent: docs/requirements/subscription-tags-and-budget-intent.md
Decomposition: docs/requirements/subscription-tags-and-budget.md

The goal adds four things to the admin panel's Subscriptions section: tags, one tag per subscription, an on-screen
tag filter, one monthly income, and a pie of the income currency's monthly spend by tag. Two owner-only routes sit
under the existing subscriptions address. Each has its own tables and first-use step. Neither route touches the
`subscriptions` table's shape or the `/api/admin/subscriptions/` answer.

The browser loads the tags and links once, through one hook, and the income once, through another. The section
passes them to every part that needs them: the tag area, the tag choice, the filter, the income form and the chart.
No part fetches on its own.

Three facts about the current code shaped this design:

- `e2e/subscriptions-tracker-acceptance.spec.ts` and `e2e/assistant-manages-subscriptions.spec.ts` compare the
  subscriptions list answer key for key. A tag on that answer would break them, and so would a tag the assistant's
  six-value `PUT` could clear. So a subscription's tag lives in its own link table, and the links are answered by
  the tags route.
- `e2e/add-subscriptions.spec.ts` E2E-14 pins the importers of `@/lib/server/subscriptionStore`. The new stores
  never import it. They read the `subscriptions` table directly, only to check that a subscription exists.
- `e2e/sprint-burndown.spec.ts` pins `recharts` to `BurndownChart.tsx` and `next/dynamic` to `BurndownPanel.tsx`.
  Intent §4 approves a second chart, so `subscription-spend-pie` amends those two lines of that test to name the
  pie's two files as well. The amendment widens nothing else.

## Modules

- `src/lib/admin/subscriptionTags.ts`: the tag and link types (`SubscriptionTag` = id and name, `SubscriptionTagLink`
  = subscriptionId and tagId), the sort order (alphabetical ignoring capitals), the owner-facing messages, the delete
  question and `tagOfSubscription`. Client-safe. May import: `@/lib/admin/taskTags` (the shared tag-name rule only),
  `@/lib/admin/subscriptions`. Must not import: anything under `@/lib/server/`, `react`, any `*Client` module.
- `src/lib/admin/subscriptionTagsClient.ts`: the browser store for `/api/admin/subscriptions/tags/` (list, add,
  rename, remove, setForSubscription). May import: `@/lib/admin/restClient`, `@/lib/admin/wire`,
  `@/lib/admin/storeErrors`, `@/lib/admin/subscriptionTags`, `@/lib/admin/taskTags`. Must not import:
  `@/lib/server/*`.
- `src/lib/server/subscriptionTagSql.ts`: the first-use statements and SQL text of `subscription_tags` and
  `subscription_tag_links`, plus the one existence check on `subscriptions` (`SUBSCRIPTION_EXISTS_SQL`, which selects
  the id only). May import: `server-only`. Must not import: anything else.
- `src/lib/server/subscriptionTagStore.ts`: the tag service (list tags and links, add, rename, delete, set or clear
  one subscription's tag), against SQL or the stand-in file. It has its own `ownSchemaRunner` step, whose statements
  are `SUBSCRIPTION_SCHEMA_STATEMENTS` followed by the tag statements, because the links reference `subscriptions`.
  May import: `@/lib/server/database`, `@/lib/server/standin`, `@/lib/server/subscriptionTagSql`,
  `@/lib/server/subscriptionSql` (its schema statements only), `@/lib/admin/subscriptionTags`,
  `@/lib/admin/taskTags`, `@/lib/admin/list`, `@/lib/admin/wire`. Must not import: `@/lib/server/subscriptionStore`,
  `@/lib/server/taskTagStore`, `@/lib/server/taskRunners`. It reads a subscription through one function only,
  `subscriptionIdExists(id)`: in SQL it runs `SUBSCRIPTION_EXISTS_SQL`; in the stand-in it reads the `subscriptions`
  key with `readStandInList` and looks only at each element's `id` string, never at the other stored fields, so the
  stored subscription shape is parsed only by `readStored` in `subscriptionStore.ts`. The stand-in list's dropping of
  links whose subscription is gone uses the same id-only reading (`standInSubscriptionIds`, private to the store).
- `src/app/api/admin/subscriptions/tags/route.ts`: the owner-only tags route (`GET`, `POST`, `PUT?id=`,
  `DELETE?id=`, `PATCH?subscriptionId=`). May import: `@/lib/auth`, `@/lib/server/adminRoute`,
  `@/lib/server/subscriptionTagStore`. Must not import: any other `@/lib/server/*` module.
- `src/lib/admin/subscriptionFilter.ts`: the on-screen tag filter rule (the choice type, the filter, the clearing of a
  choice whose tag is gone, and the "N of M subscriptions" text). Pure. May import: `@/lib/admin/subscriptions`,
  `@/lib/admin/subscriptionTags`. Must not import: any store, client, `react` or `@/lib/server/*`.
- `src/lib/admin/subscriptionIncome.ts`: the income type, its limits (0 to 1,000,000,000, at most two decimals, one
  of `SUBSCRIPTION_CURRENCIES`), the one `checkIncome` used by the server and the form, and the messages. Client-safe.
  May import: `@/lib/admin/subscriptions`. Must not import: `@/lib/server/*`, `react`.
- `src/lib/admin/subscriptionIncomeClient.ts`: the browser store for `/api/admin/subscriptions/income/` (read,
  save). May import: `@/lib/admin/restClient`, `@/lib/admin/wire`, `@/lib/admin/subscriptionIncome`. Must not
  import: `@/lib/server/*`.
- `src/lib/server/subscriptionIncomeSql.ts`: the first-use statements and SQL text of the one-row
  `subscription_income` table. May import: `server-only`. Must not import: anything else.
- `src/lib/server/subscriptionIncomeStore.ts`: the income service (read, replace), against SQL or the stand-in file,
  with its own `ownSchemaRunner` step. May import: `@/lib/server/database`, `@/lib/server/standin`,
  `@/lib/server/subscriptionIncomeSql`, `@/lib/admin/subscriptionIncome`, `@/lib/admin/wire`. Must not import:
  `@/lib/server/subscriptionStore`, `@/lib/server/subscriptionTagStore`.
- `src/app/api/admin/subscriptions/income/route.ts`: the owner-only income route (`GET`, `PUT`). May import:
  `@/lib/auth`, `@/lib/server/adminRoute`, `@/lib/server/subscriptionIncomeStore`. Must not import: any other
  `@/lib/server/*` module.
- `src/lib/admin/subscriptionBudget.ts`: the pie model. From the loaded subscriptions, tags, links and income it
  works out the chart's currency, its slices and its notes. It holds the two registries below. Pure. May import:
  `@/lib/admin/subscriptions`, `@/lib/admin/subscriptionTags`, `@/lib/admin/subscriptionIncome`,
  `@/lib/admin/subscriptionTotals`. Must not import: any store, client, `react`, `recharts` or `@/lib/server/*`.
- `src/app/components/admin/useSubscriptionTags.ts`: the one browser loader of tags and links, with their load state
  (`loading`, `failed`, `ready`) and the write actions. It is the only user of `subscriptionTagsClient`. May import:
  `react`, `@/lib/admin/subscriptionTags`, `@/lib/admin/subscriptionTagsClient`, `@/lib/admin/taskTags`. Must not
  import: `@/lib/server/*`.
- `src/app/components/admin/useSubscriptionIncome.ts`: the one browser loader of the income, with its load state
  (`loading`, `failed`, `not-set`, `set`) and the save action. It is the only user of `subscriptionIncomeClient`. May
  import: `react`, `@/lib/admin/subscriptionIncome`, `@/lib/admin/subscriptionIncomeClient`. Must not import:
  `@/lib/server/*`.
- `src/app/components/admin/SubscriptionTagManager.tsx`: the tags area (list, new, rename, confirmed delete). May
  import: `react`, `@/lib/admin/subscriptionTags`, `@/lib/admin/taskTags`, `@/lib/admin/list`, `./formParts`,
  `./subscriptions.module.css`. Must not import: any `*Client` module, `./TagManager`, `./TagParts`,
  `./taskBoard.module.css`.
- `src/app/components/admin/SubscriptionTagChoice.tsx`: the tag choice on one subscription entry. May import:
  `react`, `@/lib/admin/subscriptionTags`, `./formParts`, `./subscriptions.module.css`. Must not import: any
  `*Client` module.
- `src/app/components/admin/SubscriptionTagFilter.tsx`: the filter control and its count line. May import: `react`,
  `@/lib/admin/subscriptionFilter`, `@/lib/admin/subscriptionTags`, `./formParts`, `./subscriptions.module.css`.
  Must not import: any `*Client` module.
- `src/app/components/admin/SubscriptionIncome.tsx`: the income line ("SGD 4,200.00" or "Monthly income is not set")
  and its form. May import: `react`, `@/lib/admin/subscriptionIncome`, `@/lib/admin/subscriptions`, `./formParts`,
  `./subscriptions.module.css`. Must not import: any `*Client` module.
- `src/app/components/admin/SubscriptionBudget.tsx`: the chart panel. It shows the text list of slices (amount and
  share), the notes, and the "Not in this chart" line. It loads `./SubscriptionPie` with `next/dynamic` (`ssr:
  false`) only when there is a slice to draw. May import: `react`, `next/dynamic`, `@/lib/admin/subscriptionBudget`,
  `./formParts`, `./subscriptions.module.css`. Must not import: `recharts`, any `*Client` module.
- `src/app/components/admin/SubscriptionPie.tsx`: the Recharts pie, and nothing else. May import: `recharts`,
  `@/lib/admin/subscriptionBudget` (types and the slice registry). Must not import: any `*Client` module, any store.
- Existing, changed: `src/app/components/admin/SubscriptionsSection.tsx` composes the parts above and calls the two
  hooks. `src/app/components/admin/SubscriptionEntry.tsx` shows the tag and hosts `SubscriptionTagChoice`.
  `src/lib/admin/subscriptions.ts` gains `amountText`. `src/lib/admin/subscriptionTotals.ts` gains `monthlyCents`.
  `src/lib/admin/taskTags.ts` widens the parameter type of `checkTagName`. The subscriptions route, its client, its
  store and its SQL are not changed.

## Shared helpers

- `checkTagName`, `tagKey`, `TAG_NAME_LIMIT`, `TAG_NAME_PROBLEMS` in `src/lib/admin/taskTags.ts`: the tag-name rule.
  A name is trimmed, 1 to 30 characters, and unique ignoring capitals; a rename may change only the capitals of its
  own name. `checkTagName`'s list parameter widens from `TaskTag[]` to `readonly { id: string; name: string }[]`, a
  type-only change that leaves the task tags untouched. The subscription tag server and browser both call it. Only
  the wording lives in `subscriptionTags.ts`. Used by: `manage-subscription-tags`.
- `sortTags`, `tagOfSubscription` and `SUBSCRIPTION_TAG_MESSAGES` in `src/lib/admin/subscriptionTags.ts`.
  `sortTags` is the tags area's order, alphabetical ignoring capitals. `tagOfSubscription` gives a subscription's one
  tag, or null for Untagged; a link whose tag is gone counts as Untagged. Used by: `manage-subscription-tags`,
  `tag-a-subscription`, `filter-subscriptions-by-tag`, `subscription-spend-pie`.
- `useSubscriptionTags` in `src/app/components/admin/useSubscriptionTags.ts`: the one loader of tags and links, plus
  their writes. Used by: `manage-subscription-tags`, `tag-a-subscription`, `filter-subscriptions-by-tag`,
  `subscription-spend-pie`.
- `checkIncome` and `INCOME_LIMIT` in `src/lib/admin/subscriptionIncome.ts`: the one income rule, run by the form
  and again by the server. It uses `SUBSCRIPTION_CURRENCIES` and `parsePriceText` from `subscriptions.ts` and never
  copies them. Used by: `set-monthly-income`.
- `useSubscriptionIncome` in `src/app/components/admin/useSubscriptionIncome.ts`: the one loader of the income and
  its save. Used by: `set-monthly-income`, `subscription-spend-pie`, `subscription-pie-left-over`.
- `amountText(currency, cents)` in `src/lib/admin/subscriptions.ts`: the currency code and the amount with thousands
  separators and two decimals, for example "SGD 4,250.00". It is the only formatter of the income, a slice amount,
  the Left over amount and the over-income amount. Used by: `set-monthly-income`, `subscription-spend-pie`,
  `subscription-pie-left-over`.
- `monthlyCents(plans)` in `src/lib/admin/subscriptionTotals.ts`: the monthly amount in whole cents of a group of
  subscriptions in one currency. A yearly price counts as a twelfth, and the sum is rounded once. `monthlyTotals` is
  rewritten to call it, so the totals and the pie share one rule. Used by: `subscription-spend-pie`,
  `subscription-pie-left-over`.
- `buildBudget` in `src/lib/admin/subscriptionBudget.ts`: the one pie model. Inputs: the subscriptions, the tags,
  the links, and the income state (`set`, `not-set` or `failed`). Output: either "chart failed", or the chart's
  currency, its slices (kind, label, cents, whole-percent share), its notes, and the subscriptions not in the chart
  (name and currency). Used by: `subscription-spend-pie`, `subscription-pie-left-over`.
- `subscriptionIdExists` in `src/lib/server/subscriptionTagStore.ts` (with `SUBSCRIPTION_EXISTS_SQL` in
  `subscriptionTagSql.ts`): the one id-only read of the `subscriptions` table and of the stand-in's `subscriptions`
  key. No other new file reads that table or key. Used by: `tag-a-subscription`.
- `ownSchemaRunner` in `src/lib/server/database.ts`: one first-use step per table group, with its own unreachable
  marker for the stand-in. The tag store and the income store each make one; no shared runner file is added.
  Used by: `manage-subscription-tags`, `tag-a-subscription`, `set-monthly-income`.
- `ownerRefusal`, `guarded`, `paramOf`, `readBody`, `reply`, `problemReply` and `deleteReply` in
  `src/lib/server/adminRoute.ts`: the owner-only route pattern. Every handler starts with
  `const refused = await refusal();`. Used by: `manage-subscription-tags`, `tag-a-subscription`,
  `set-monthly-income`.

## Extension points

- Pie slice kinds: `src/lib/admin/subscriptionBudget.ts`, `SLICE_KINDS: Record<PieSliceKind, { label: (slice) =>
  string; colour: (index: number) => string }>`. Each colour is a `var(--…)` token of `globals.css`. A slice extends
  it by adding its kind to the `PieSliceKind` union and its entry to `SLICE_KINDS`; a kind without an entry is a
  compile error. `subscription-spend-pie` adds `tag` and `untagged`, and `subscription-pie-left-over` adds
  `left-over`, whose colour is none of the tag colours. `SubscriptionPie.tsx` and the text list both read colour and
  label from this table only. Used by: `subscription-spend-pie`, `subscription-pie-left-over`.
- Budget notes: `src/lib/admin/subscriptionBudget.ts`, `BUDGET_NOTES: Record<BudgetNote["kind"], (note) => string>`,
  where `BudgetNote` is a discriminated union. A slice extends it by adding a member to the union and its text to
  `BUDGET_NOTES`; a member without a text is a compile error. `subscription-spend-pie` adds `income-not-set`,
  `nothing-to-chart` and `not-in-chart`, and `subscription-pie-left-over` adds `over-income` and
  `income-unreadable`. `SubscriptionBudget.tsx` renders notes only through this table. Used by:
  `subscription-spend-pie`, `subscription-pie-left-over`.
- Lazy Recharts chart (reused from the burndown): one chart file is the only importer of `recharts`, and one panel
  file loads it with `next/dynamic`. This goal adds the pair `SubscriptionPie.tsx` and `SubscriptionBudget.tsx`,
  and the pair is named in B1. Used by: `subscription-spend-pie`.
- First-use schema step (reused): `src/lib/server/database.ts` `ownSchemaRunner`. Used by:
  `manage-subscription-tags`, `tag-a-subscription`, `set-monthly-income`.

## Boundaries

- B1: In `src/`, `recharts` is imported only by `src/app/components/admin/BurndownChart.tsx`, `src/app/components/admin/SubscriptionPie.tsx`, `src/app/components/admin/MonthlyBudgetPie.tsx` and `src/app/components/admin/YearlySpendingBars.tsx`, `next/dynamic` appears only in `src/app/components/admin/BurndownPanel.tsx`, `src/app/components/admin/SubscriptionBudget.tsx`, `src/app/components/admin/MonthlyBudget.tsx` and `src/app/components/admin/YearlySpending.tsx`, and `./SubscriptionPie` is imported only by `src/app/components/admin/SubscriptionBudget.tsx`.
- B2: `@/lib/server/subscriptionTagStore` is imported only by `src/app/api/admin/subscriptions/tags/route.ts` and `src/lib/server/assistantBoard.ts` (the assistant's read-only loader), `@/lib/server/subscriptionIncomeStore` only by `src/app/api/admin/subscriptions/income/route.ts` and `src/lib/server/assistantBoard.ts` (the assistant's read-only loader), `@/lib/admin/subscriptionTagsClient` only by `src/app/components/admin/useSubscriptionTags.ts` and `src/lib/admin/assistantTagApprove.ts` (the assistant's tag approve, loaded by `import()`; widened by thermos fix Q6 of assistant-manages-all-subscriptions, which names this file), and `@/lib/admin/subscriptionIncomeClient` only by `src/app/components/admin/useSubscriptionIncome.ts` and `src/lib/admin/assistantMoneyApprove.ts` (the assistant's approve, loaded by `import()`).
- B3: In `src/` and `public/`, the words `subscriptionTag`, `subscriptionIncome`, `subscriptionBudget`, `subscriptionFilter`, `SubscriptionPie`, `subscriptions/tags` and `subscriptions/income` (matched ignoring capitals) appear only in files listed under some slice's `Adds:` in this design and in `src/app/components/admin/SubscriptionsSection.tsx` and `src/app/components/admin/SubscriptionEntry.tsx`, and in the files assistant-manages-subscription-tags adds or changes that name a tag store, a tag client or the word `subscriptionTag` (`src/lib/admin/assistantMoneyData.ts`, `src/lib/server/assistantBoard.ts`, `src/lib/admin/assistantSectionSubscriptionTags.ts`, `src/lib/admin/assistantMoneyApprove.ts`, `src/lib/admin/assistantTagApprove.ts` (widened by thermos fix Q6 of assistant-manages-all-subscriptions, which names this file) and `src/lib/admin/assistantListSections.ts`, which imports the tag section, and `src/lib/admin/assistantSubscriptionTag.ts`, `src/lib/admin/assistantSectionSubscriptions.ts` and `src/lib/admin/assistantSubscriptionStore.ts`, which carry a subscription's tag, and `src/lib/admin/assistantMoney.ts`, which names the income, and `src/lib/admin/assistantAnswers.ts`, which imports `sortTags` from `subscriptionTags` (widened by the assistant-answers-subscription-questions feature, which names this file); later Steps of that slice add theirs).
- B4: In `src/`, the table names `subscription_tags`, `subscription_tag_links` and `subscription_income` appear only in `src/lib/server/subscriptionTagSql.ts`, `src/lib/server/subscriptionTagStore.ts`, `src/lib/server/subscriptionIncomeSql.ts` and `src/lib/server/subscriptionIncomeStore.ts`.
- B5: In each of `src/app/api/admin/subscriptions/tags/route.ts` and `src/app/api/admin/subscriptions/income/route.ts` that exists, `ownerRefusal(getPanelState)` comes before the first handler, every exported handler's body starts with `const refused = await refusal();`, the file has `export const dynamic = "force-dynamic"`, and it does not contain `process.env`.
- B6: `src/lib/admin/subscriptionsClient.ts`, `src/lib/server/subscriptionStore.ts`, `src/lib/server/subscriptionSql.ts` and `src/app/api/admin/subscriptions/route.ts` contain neither `tag` nor `income` (ignoring capitals), and no file in `supabase/migrations/` other than `20261212000000_subscriptions.sql` contains `alter table subscriptions` followed by a space.
- B7: Each of `src/lib/admin/subscriptionFilter.ts`, `src/app/components/admin/SubscriptionTagFilter.tsx`, `src/lib/admin/subscriptionBudget.ts`, `src/app/components/admin/SubscriptionBudget.tsx` and `src/app/components/admin/SubscriptionPie.tsx` that exists contains none of `fetch(`, `/api/`, `process.env`, `localStorage`, `sessionStorage` or `Client"`.
- B8: `export const TAG_NAME_LIMIT` is defined in `src/` only in `src/lib/admin/taskTags.ts`, and `src/lib/admin/subscriptionTags.ts`, when it exists, imports `checkTagName` from `@/lib/admin/taskTags` or, so plain Node loads it, `./taskTags`.
- B9: `src/lib/admin/subscriptionBudget.ts`, when it exists, imports `monthlyCents` from `@/lib/admin/subscriptionTotals` or `./subscriptionTotals` and does not contain `price * 100` or `/ 12`.
- B10: Every file listed under some slice's `Adds:` in this design that ends in `.ts`, `.tsx` or `.css` and exists contains no `dark:`, `rgb(`, `hsl(`, `oklch(` or hex colour (`#` followed by 3 to 8 hex digits and a word boundary), and none of them contains `console.`.
- B11: Each migration listed under some slice's `Adds:` in this design that exists contains `create table if not exists` and `enable row level security` and, outside `--` comment lines and matched ignoring capitals, no `insert into`, no `delete from`, no `drop` followed by a space, and no `truncate`; `on delete cascade` is allowed.

## Slices

### manage-subscription-tags
Adds:
- `supabase/migrations/20261213010000_subscription_tags.sql`
- `src/lib/admin/subscriptionTags.ts`
- `src/lib/admin/subscriptionTagsClient.ts`
- `src/lib/server/subscriptionTagSql.ts`
- `src/lib/server/subscriptionTagStore.ts`
- `src/app/api/admin/subscriptions/tags/route.ts`
- `src/app/components/admin/useSubscriptionTags.ts`
- `src/app/components/admin/SubscriptionTagManager.tsx`
Changes:
- `src/lib/admin/taskTags.ts`
- `src/app/components/admin/SubscriptionsSection.tsx`
- `src/app/components/admin/subscriptions.module.css`
- `CLAUDE.md`
- `Reference.md`
Uses: checkTagName and tagKey (shared tag-name rule), sortTags, SUBSCRIPTION_TAG_MESSAGES, useSubscriptionTags, ownSchemaRunner (step `subscriptionTags`, stand-in marker `subscriptionTagsUnreachable`, stand-in key `subscription_tags`), the adminRoute owner-only pattern. Wire: `GET` answers `{ tags, links }` from this slice on, with `links` always `[]` until `tag-a-subscription` creates the link table. The shape is fixed now so that a later slice never changes an answer an earlier test pinned. `POST` and `PUT?id=` take `{ name }` and answer `{ tag }`; 400 carries a `TAG_NAME_PROBLEMS` code, 409 `duplicate`, 404 `not-found`. `DELETE?id=` answers `{ deleted: true }`. The `subscription_tags` table: id, name, name_key with a unique index, created_at.

### tag-a-subscription
Adds:
- `supabase/migrations/20261213020000_subscription_tag_links.sql`
- `src/app/components/admin/SubscriptionTagChoice.tsx`
Changes:
- `src/lib/admin/subscriptionTags.ts`
- `src/lib/admin/subscriptionTagsClient.ts`
- `src/lib/server/subscriptionTagSql.ts`
- `src/lib/server/subscriptionTagStore.ts`
- `src/app/api/admin/subscriptions/tags/route.ts`
- `src/app/components/admin/useSubscriptionTags.ts`
- `src/app/components/admin/SubscriptionTagManager.tsx`
- `src/app/components/admin/SubscriptionsSection.tsx`
- `src/app/components/admin/SubscriptionEntry.tsx`
- `src/app/components/admin/subscriptions.module.css`
- `CLAUDE.md`
- `Reference.md`
Uses: tagOfSubscription, useSubscriptionTags, subscriptionIdExists, ownSchemaRunner (the same `subscriptionTags` step, its statements now ending with the link table; stand-in key `subscription_tag_links`). The `subscription_tag_links` table: subscription_id is the primary key and references `subscriptions (id) on delete cascade`, so a subscription has at most one tag; tag_id references `subscription_tags (id) on delete cascade`, so deleting a tag leaves its subscriptions Untagged and never deletes one. `PATCH?subscriptionId=` takes `{ tagId: string | null }` and answers `{ tagId }`, replacing or clearing the link in one statement; 404 `not-found` for a missing subscription, 404 `tag-not-found` for a missing tag. In the stand-in, the list drops links whose subscription or tag is gone. `/api/admin/subscriptions/` and its store stay unchanged (B6), so the panel's edit and the assistant's six-value change never touch a tag.

### filter-subscriptions-by-tag
Adds:
- `src/lib/admin/subscriptionFilter.ts`
- `src/app/components/admin/SubscriptionTagFilter.tsx`
Changes:
- `src/app/components/admin/SubscriptionsSection.tsx`
- `src/app/components/admin/subscriptions.module.css`
- `CLAUDE.md`
- `Reference.md`
Uses: tagOfSubscription, sortTags, useSubscriptionTags. The choice is `{ kind: "all" } | { kind: "tag"; tagId } | { kind: "untagged" }`, held in the section's React state only. The filter hides list rows only. The monthly totals and the chart keep reading the whole list.

### set-monthly-income
Adds:
- `supabase/migrations/20261213030000_subscription_income.sql`
- `src/lib/admin/subscriptionIncome.ts`
- `src/lib/admin/subscriptionIncomeClient.ts`
- `src/lib/server/subscriptionIncomeSql.ts`
- `src/lib/server/subscriptionIncomeStore.ts`
- `src/app/api/admin/subscriptions/income/route.ts`
- `src/app/components/admin/useSubscriptionIncome.ts`
- `src/app/components/admin/SubscriptionIncome.tsx`
Changes:
- `src/lib/admin/subscriptions.ts`
- `src/app/components/admin/SubscriptionsSection.tsx`
- `src/app/components/admin/subscriptions.module.css`
- `CLAUDE.md`
- `Reference.md`
Uses: checkIncome, amountText, useSubscriptionIncome, ownSchemaRunner (step `subscriptionIncome`, stand-in marker `subscriptionIncomeUnreachable`, stand-in key `subscription_income`), the adminRoute owner-only pattern. The `subscription_income` table has one row: id fixed at 1, amount_cents from 0 to 100000000000, currency checked against the seven, updated_at. Wire: `GET` answers `{ income: { amount, currency } | null }`. `PUT` takes `{ amount, currency }` and answers `{ income }`; 400 carries a problem code. There is no `DELETE`.

### subscription-spend-pie
Adds:
- `src/lib/admin/subscriptionBudget.ts`
- `src/app/components/admin/SubscriptionBudget.tsx`
- `src/app/components/admin/SubscriptionPie.tsx`
Changes:
- `src/lib/admin/subscriptionTotals.ts`
- `src/app/components/admin/SubscriptionsSection.tsx`
- `src/app/components/admin/subscriptions.module.css`
- `e2e/sprint-burndown.spec.ts`
- `CLAUDE.md`
- `Reference.md`
Uses: buildBudget, monthlyCents, amountText, tagOfSubscription, useSubscriptionTags, useSubscriptionIncome, Pie slice kinds (`tag`, `untagged`), Budget notes (`income-not-set`, `nothing-to-chart`, `not-in-chart`), Lazy Recharts chart. With an income set, the chart's currency is the income's; otherwise it is the first of `SUBSCRIPTION_CURRENCIES` that has a subscription. The chart shows a failure line when the subscriptions or the tags could not be read. When the income could not be read (`failed`), this slice draws the chart as if no income were set but adds no note: the currency is the first of `SUBSCRIPTION_CURRENCIES` that has a subscription, the pie shows spend by tag only, there is no Left over slice, and neither "Income is not set" nor any other income note is shown (the income line of `set-monthly-income` already says the income could not be loaded). `subscription-pie-left-over` then adds the `income-unreadable` note for that state. Two story scenarios describe states the data cannot hold: tag names differing only in capitals (refused by `checkTagName`) and one subscription with several tags (`subscription_id` is the link table's primary key). The spec writer pins them on the rules that make them impossible (a duplicate-name 409 from the tags route, a second `PATCH` replacing the first tag so the pie counts the subscription once), never as a set-up the routes cannot create. The change to `e2e/sprint-burndown.spec.ts` is limited to the `recharts` and `next/dynamic` importer lists, which grow by the two files B1 names; this is the standing-rule amendment approved by intent §4. The CLAUDE.md Recharts sentence is amended the same way.

### subscription-pie-left-over
Adds:
Changes:
- `src/lib/admin/subscriptionBudget.ts`
- `src/app/components/admin/SubscriptionBudget.tsx`
- `src/app/components/admin/SubscriptionPie.tsx`
- `src/app/components/admin/subscriptions.module.css`
- `CLAUDE.md`
- `Reference.md`
Uses: buildBudget, monthlyCents, amountText, useSubscriptionIncome, Pie slice kinds (`left-over`), Budget notes (`over-income`, `income-unreadable`; the latter is shown, with the spend-by-tag pie and no Left over slice, when the income state is `failed`). Left over is the income's cents minus the chart currency's spend, from `monthlyCents` over all of that currency's subscriptions, rounded once. When an income is set, shares are taken of spend plus Left over.
