# Design: monthly-card-spending

Status: reviewed
Intent: docs/requirements/monthly-card-spending-intent.md
Decomposition: docs/requirements/monthly-card-spending.md

## Shape in one paragraph

Cards and monthly amounts are one small store with one rule module, one browser client, one browser state hook and two
owner-only routes under `/api/admin/subscriptions/`. Cash is not a card: it is the amount row whose card is null (on
the wire the source `"cash"`), so it can never be deleted or renamed. Both charts are worked out by one figures module
(`spendingFigures.ts`) with one table of source kinds (Subscriptions, a card, Cash, Left over) and one table of notes,
so the pie and the bars cannot disagree on colours, labels, the chart currency or the "not included" names. Each chart
is a new lazy Recharts pair (a panel that loads a chart file with `next/dynamic`), as the intent approves. The new
files never touch the earlier subscriptions goal's modules by name (its boundary B3 stays true):
`SubscriptionsSection.tsx` is the one bridge that turns the loaded income into the plain income value the new modules
take.

## Modules

- `src/lib/admin/spending.ts`: the client-safe rules of the goal, shared by the browser and the server: the types
  (`SpendingCard`, `SpendingAmount`, `SpendingSource`), `CASH_SOURCE`, `CARD_NAME_LIMIT` (60), `checkCard` and
  `checkCardRename` (name through `checkTagName` with the 60 limit, the reserved name "Cash", currency of
  `SUBSCRIPTION_CURRENCIES`), `checkSpendingEntry` (source, month, amount through `checkMoneyAmount`),
  `isSpendingMonth` and `SPENDING_YEARS` (2000 to 2100), `currentSpendingMonth`, `cashCurrency` and the messages.
  May import: `./subscriptions`, `./taskTags`, `./moneyAmount`, `./singaporeDay`, `./months`. Must not import:
  `server-only`, `react`, anything under `@/lib/server/`, any client module.
- `src/lib/admin/moneyAmount.ts`: the one rule of a money amount from 0 to 1,000,000,000 with at most two decimals
  (`MONEY_LIMIT`, `checkMoneyAmount`, `parseMoneyText` which ignores commas and surrounding spaces). May import:
  nothing. Must not import: `server-only`, `react`, `@/lib/server/`.
- `src/lib/admin/spendingClient.ts`: the browser's only caller of `/api/admin/subscriptions/cards/` and
  `/api/admin/subscriptions/spending/` (`createHttpSpendingStore`). May import: `./spending`, `./moneyAmount`,
  `./subscriptions`, `./restClient`, `./wire`. Must not import: `@/lib/server/`, `react`.
- `src/lib/admin/spendingFigures.ts`: the pie and the bars as data, worked out in the browser from the loaded
  subscriptions, plain income, cards and amounts: `SOURCE_KINDS`, `SPENDING_NOTES`, `chartCurrency`,
  `buildMonthPie`, `buildYearBars`. May import: `./spending`, `./subscriptions`, `./subscriptionTotals`. Must not
  import: `server-only`, `react`, `@/lib/server/`, any client module, `./subscriptionBudget`, `./subscriptionIncome`.
- `src/lib/server/spendingSql.ts`: the schema statements and SQL texts of `spending_cards` and `spending_amounts`
  (the same create statements as the migrations). May import: `server-only`. Must not import: anything else.
- `src/lib/server/spendingStore.ts`: the card service and the amount service, one `ownSchemaRunner` step
  (`spending`, cards' statements before amounts'), the stand-in keys `spending_cards` and `spending_amounts`. May
  import: `server-only`, `node:crypto`, `@/lib/admin/spending`, `@/lib/admin/list` (`LIST_ID_PATTERN`),
  `@/lib/admin/wire`, `@/lib/server/database`, `@/lib/server/standin`, `@/lib/server/spendingSql`. Must not import:
  any other store, `@/lib/auth`.
- `src/app/api/admin/subscriptions/cards/route.ts`: owner-only cards (GET, POST, PUT?id=, DELETE?id=). May import:
  `@/lib/auth` (`getPanelState`), `@/lib/server/adminRoute`, `@/lib/server/spendingStore`. Must not import: any other
  server module; must not read `process.env`.
- `src/app/api/admin/subscriptions/spending/route.ts`: owner-only amounts (GET?year=, PUT). Same imports and limits as
  the cards route.
- `src/app/components/admin/useSpending.ts`: the one browser state of cards and amounts (cards list, amounts cached per
  year, add, rename, remove, save, the per-year load). May import: `react`, `@/lib/admin/spending`,
  `@/lib/admin/spendingClient`. Must not import: `@/lib/server/`.
- `src/app/components/admin/SpendingCards.tsx`, `MonthlySpending.tsx`, `MonthlyBudget.tsx`, `YearlySpending.tsx`: the
  four areas; they get everything as props from `SubscriptionsSection.tsx` and never fetch. May import:
  `@/lib/admin/spending`, `@/lib/admin/spendingFigures`, `@/lib/admin/moneyAmount`, `@/lib/admin/subscriptions`
  (`amountText`, `SUBSCRIPTION_CURRENCIES`), `./formParts`, `./MonthPicker`, `./subscriptions.module.css`, and for the
  two panels `next/dynamic`. Must not import: `@/lib/admin/spendingClient`, `@/lib/server/`, `recharts`.
- `src/app/components/admin/MonthlyBudgetPie.tsx`, `YearlySpendingBars.tsx`: the only new `recharts` importers; each
  is loaded only by its panel with `next/dynamic`. May import: `recharts`, `@/lib/admin/spendingFigures`. Must not
  import: anything else.

## Shared helpers

- `checkMoneyAmount`, `parseMoneyText`, `MONEY_LIMIT` in `src/lib/admin/moneyAmount.ts`: the amount rule (0 to
  1,000,000,000, two decimals, problem codes `amount-required`, `amount-not-number`, `amount-negative`,
  `amount-too-large`, `amount-decimals`) and the typed-text reader. The existing `checkIncome` delegates its amount
  part to it, keeping its codes and messages. Used by: `record-monthly-spending`.
- `checkTagName` in `src/lib/admin/taskTags.ts` (existing), given an optional fourth argument `limit` (default
  `TAG_NAME_LIMIT`): the trimmed, unique-ignoring-capitals name rule. `checkCard` calls it with `CARD_NAME_LIMIT`.
  Used by: `manage-spending-cards`.
- `checkCard`, `checkCardRename`, `CARD_NAME_LIMIT`, `CASH_SOURCE` in `src/lib/admin/spending.ts`: the card rules,
  run by the form and by the server. Used by: `manage-spending-cards`, `record-monthly-spending`.
- `checkSpendingEntry`, `isSpendingMonth`, `SPENDING_YEARS` in `src/lib/admin/spending.ts`: one amount entry
  (`{ source, month, amount }`) and the 2000-01 to 2100-12 month range, run by the form, the server, the month
  choices and the year choice. Used by: `record-monthly-spending`, `monthly-budget-pie`, `yearly-spending-bars`.
- `currentSpendingMonth` in `src/lib/admin/spending.ts`: the Singapore month (`YYYY-MM`) of the section's `today`
  (from `readSingaporeToday`), or of `singaporeDay(new Date())` while that is not known. Used by:
  `record-monthly-spending`, `monthly-budget-pie`, `yearly-spending-bars`.
- `cashCurrency` in `src/lib/admin/spending.ts`: the income's currency, SGD when no income is set or it cannot be
  read. The entry rows' Cash currency and the charts' currency both come from it. Used by: `record-monthly-spending`,
  `monthly-budget-pie`, `yearly-spending-bars`.
- `createHttpSpendingStore` in `src/lib/admin/spendingClient.ts`: the one browser client of both routes. Used by:
  `manage-spending-cards`, `record-monthly-spending`.
- `useSpending` in `src/app/components/admin/useSpending.ts`: the one browser state; the entry area, the pie and the
  bars read the same cached year, so a saved amount or a deleted card redraws every area at once. Used by:
  `manage-spending-cards`, `record-monthly-spending`, `monthly-budget-pie`, `yearly-spending-bars`.
- `chartCurrency`, `buildMonthPie`, `buildYearBars` in `src/lib/admin/spendingFigures.ts`: the charts as data;
  `chartCurrency` is `cashCurrency` of the plain income; cards and subscriptions in another currency become one
  `not-included` note; the subscriptions figure is `monthlyCents` of today's subscriptions in the chart currency.
  Used by: `monthly-budget-pie`, `yearly-spending-bars`.
- `MonthPicker` in `src/app/components/admin/MonthPicker.tsx` (existing): the month choice of the entry area and of the
  pie, with `reasonFor` refusing months outside `isSpendingMonth` and `opensOn` returning `currentSpendingMonth`.
  Used by: `record-monthly-spending`, `monthly-budget-pie`.
- `monthlyCents` in `src/lib/admin/subscriptionTotals.ts` (existing): a yearly price counted as a twelfth. Used by:
  `monthly-budget-pie`, `yearly-spending-bars`.
- `amountText` in `src/lib/admin/subscriptions.ts` (existing): "SGD 1,250.40" from whole cents. Used by:
  `record-monthly-spending`, `monthly-budget-pie`, `yearly-spending-bars`.
- `ownSchemaRunner`, `ownerRefusal`, `guarded`, `problemReply`, `deleteReply`, `paramOf`, `readBody` (existing, in
  `src/lib/server/database.ts` and `src/lib/server/adminRoute.ts`). Used by: `manage-spending-cards`,
  `record-monthly-spending`.

## Extension points

- Spending source kinds: `src/lib/admin/spendingFigures.ts` `SOURCE_KINDS` (`Record<SpendingSourceKind, { label,
  colour }>`, kinds `subscriptions`, `card`, `cash`, `left-over`; a card's colour is `var(--tag-N)` by its place in
  the card list). A slice extends it by adding the kind to `SpendingSourceKind` and its entry; a missing entry is a
  compile error. The pie, the bars and both text lists read labels and colours only through it. Used by:
  `monthly-budget-pie`, `yearly-spending-bars`.
- Spending chart notes: `src/lib/admin/spendingFigures.ts` `SPENDING_NOTES` (`{ [K in SpendingNote["kind"]]: … }`,
  kinds `income-not-set`, `income-unreadable`, `over-income`, `not-included`, `spending-unreadable`). A slice extends
  it by adding a member to `SpendingNote` and its text; a missing text is a compile error. Both panels render notes
  only through it. Used by: `monthly-budget-pie`, `yearly-spending-bars`.
- Spending schema step: the one `ownSchemaRunner` step `spending` in `src/lib/server/spendingStore.ts`, statements
  `SPENDING_SCHEMA_STATEMENTS` of `src/lib/server/spendingSql.ts`. A slice extends it by appending its table's
  statements to that list (referenced tables first) and a migration with the same statements. Used by:
  `manage-spending-cards`, `record-monthly-spending`.
- Lazy Recharts chart (existing, in the map): a new chart file and its panel, named in the `recharts` and
  `next/dynamic` importer lists of `e2e/sprint-burndown.spec.ts`, `e2e/subscription-tags-and-budget-acceptance.spec.ts`
  and `e2e/subscription-tags-and-budget-design.spec.ts` and in the CLAUDE.md Recharts sentence (intent §4 approves
  `MonthlyBudgetPie.tsx`/`MonthlyBudget.tsx` and `YearlySpendingBars.tsx`/`YearlySpending.tsx`). Used by:
  `monthly-budget-pie`, `yearly-spending-bars`.
- Owner-only admin route (existing, in the map): both new routes build `ownerRefusal(getPanelState)` once and start
  every handler with `const refused = await refusal();`. Used by: `manage-spending-cards`, `record-monthly-spending`.

## Boundaries

- B1: In `src/`, `recharts` is imported only by `src/app/components/admin/BurndownChart.tsx`, `src/app/components/admin/SubscriptionPie.tsx`, `src/app/components/admin/MonthlyBudgetPie.tsx` and `src/app/components/admin/YearlySpendingBars.tsx`; `next/dynamic` appears only in `src/app/components/admin/BurndownPanel.tsx`, `src/app/components/admin/SubscriptionBudget.tsx`, `src/app/components/admin/MonthlyBudget.tsx` and `src/app/components/admin/YearlySpending.tsx`; `./MonthlyBudgetPie` is imported only by `src/app/components/admin/MonthlyBudget.tsx` and `./YearlySpendingBars` only by `src/app/components/admin/YearlySpending.tsx`.
- B2: `@/lib/server/spendingStore` is imported only by `src/app/api/admin/subscriptions/cards/route.ts` and `src/app/api/admin/subscriptions/spending/route.ts`; `@/lib/admin/spendingClient` only by `src/app/components/admin/useSpending.ts`; and `useSpending` (as `./useSpending` or `@/app/components/admin/useSpending`) only by `src/app/components/admin/SubscriptionsSection.tsx`.
- B3: In `src/`, the texts `spending_cards` and `spending_amounts` appear only in `src/lib/server/spendingSql.ts` and `src/lib/server/spendingStore.ts`, and the texts `subscriptions/cards` and `subscriptions/spending` appear only in `src/lib/admin/spendingClient.ts`.
- B4: In each of `src/app/api/admin/subscriptions/cards/route.ts` and `src/app/api/admin/subscriptions/spending/route.ts` that exists, `ownerRefusal(getPanelState)` comes before the first exported handler, every exported handler's body starts with `const refused = await refusal();`, the file has `export const dynamic = "force-dynamic"`, it does not contain `process.env`, and it imports from `@/lib/server/` only `adminRoute` and `spendingStore`.
- B5: In `src/` and `public/`, the word `spending` (matched ignoring capitals) appears only in files listed under some slice's `Adds:` in this design, in `src/app/components/admin/SubscriptionsSection.tsx`, in `src/app/components/admin/subscriptions.module.css` and in `src/lib/admin/subscriptionBudget.ts`.
- B6: No file listed under some slice's `Adds:` in this design contains (matched ignoring capitals) `subscriptionTag`, `subscriptionIncome`, `subscriptionBudget`, `subscriptionFilter`, `SubscriptionPie`, `subscriptions/tags` or `subscriptions/income`.
- B7: Every file listed under some slice's `Adds:` in this design that ends in `.ts`, `.tsx` or `.css` and exists contains no `dark:`, `rgb(`, `hsl(`, `oklch(`, hex colour (`#` followed by 3 to 8 hex digits and a word boundary), `console.`, `localStorage` or `sessionStorage`.
- B8: Each of `src/lib/admin/spending.ts`, `src/lib/admin/moneyAmount.ts` and `src/lib/admin/spendingFigures.ts` that exists has no import of `server-only`, `react` or any path under `@/lib/server/`, and contains neither `fetch(`, `/api/` nor `process.env`; `src/lib/admin/spendingFigures.ts`, when it exists, imports `monthlyCents` from `@/lib/admin/subscriptionTotals` or `./subscriptionTotals` and contains neither `price * 100` nor `/ 12`.
- B9: In `src/`, these names are declared (as `export const <name>`, `export function <name>` or `export type <name>`) only in the file named: `MONEY_LIMIT`, `checkMoneyAmount` and `parseMoneyText` in `src/lib/admin/moneyAmount.ts`; `CARD_NAME_LIMIT`, `CASH_SOURCE`, `checkCard`, `checkSpendingEntry`, `isSpendingMonth`, `currentSpendingMonth` and `cashCurrency` in `src/lib/admin/spending.ts`; `SOURCE_KINDS`, `SPENDING_NOTES`, `buildMonthPie` and `buildYearBars` in `src/lib/admin/spendingFigures.ts`; and `src/lib/admin/spending.ts`, when it exists, imports `checkTagName` from `./taskTags` or `@/lib/admin/taskTags`.
- B10: Each migration listed under some slice's `Adds:` in this design that exists contains `create table if not exists` and `enable row level security` and, outside `--` comment lines and matched ignoring capitals, no `insert into`, no `delete from`, no `drop` followed by a space, no `truncate` and no `alter table subscription`; `on delete cascade` is allowed.

## Slices

### manage-spending-cards
Adds:
- `supabase/migrations/20261215010000_spending_cards.sql`
- `src/lib/admin/spending.ts`
- `src/lib/admin/spendingClient.ts`
- `src/lib/server/spendingSql.ts`
- `src/lib/server/spendingStore.ts`
- `src/app/api/admin/subscriptions/cards/route.ts`
- `src/app/components/admin/useSpending.ts`
- `src/app/components/admin/SpendingCards.tsx`
Changes:
- `src/lib/admin/taskTags.ts`
- `src/app/components/admin/SubscriptionsSection.tsx`
- `src/app/components/admin/subscriptions.module.css`
- `CLAUDE.md`
- `Reference.md`
Uses: `checkTagName` (with its new `limit` argument), `checkCard`, `checkCardRename`, `CARD_NAME_LIMIT`, `CASH_SOURCE`, `createHttpSpendingStore`, `useSpending`, Spending schema step, Owner-only admin route, `ownSchemaRunner`, `ownerRefusal`, `deleteReply`.

Notes for the spec: the table `spending_cards` (id uuid, name 1 to 60 characters, `name_key` unique for the
ignore-capitals rule, currency of the seven, `created_at` for the order), stand-in key `spending_cards`. Cash is shown
first-class in the cards area with no rename and no delete control; a `DELETE?id=cash` fails the id pattern (400
`invalid`). The delete question names the card and says its monthly amounts will be removed. Problem codes:
`name-required`, `name-too-long`, `name-bad-character`, `duplicate`, `name-reserved`, `currency-invalid`, `invalid`,
`not-found` (404). The currency is set on add only; `PUT?id=` takes `{ name }` alone.

### record-monthly-spending
Adds:
- `supabase/migrations/20261215020000_spending_amounts.sql`
- `src/lib/admin/moneyAmount.ts`
- `src/app/api/admin/subscriptions/spending/route.ts`
- `src/app/components/admin/MonthlySpending.tsx`
Changes:
- `src/lib/admin/spending.ts`
- `src/lib/admin/spendingClient.ts`
- `src/lib/admin/subscriptionIncome.ts`
- `src/lib/server/spendingSql.ts`
- `src/lib/server/spendingStore.ts`
- `src/app/components/admin/useSpending.ts`
- `src/app/components/admin/SubscriptionsSection.tsx`
- `src/app/components/admin/subscriptions.module.css`
- `CLAUDE.md`
- `Reference.md`
Uses: `checkMoneyAmount`, `parseMoneyText`, `MONEY_LIMIT`, `checkSpendingEntry`, `isSpendingMonth`, `SPENDING_YEARS`, `currentSpendingMonth`, `cashCurrency`, `createHttpSpendingStore`, `useSpending`, `MonthPicker`, `amountText`, Spending schema step, Owner-only admin route.

Notes for the spec: the table `spending_amounts` (card_id uuid null referencing `spending_cards(id)` `on delete
cascade`, null meaning Cash; month text `YYYY-MM` from 2000-01 to 2100-12; amount_cents bigint 0 to 100000000000;
unique on card and month with nulls not distinct), stand-in key `spending_amounts`, appended to the `spending` step
after the cards' statements; the stand-in card delete also drops that card's amounts. Wire: `GET?year=YYYY` answers
`{ amounts: [{ source, month, amount }] }` for existing cards and Cash; `PUT` takes exactly `{ source, month, amount }`
(source a card id or `"cash"`) and replaces that month's one value; 404 `card-not-found`. `checkIncome` keeps its
codes, messages and behaviour and takes its amount checks from `checkMoneyAmount`. The section passes Cash's currency
as `cashCurrency` of the loaded income.

### monthly-budget-pie
Adds:
- `src/lib/admin/spendingFigures.ts`
- `src/app/components/admin/MonthlyBudget.tsx`
- `src/app/components/admin/MonthlyBudgetPie.tsx`
Changes:
- `src/app/components/admin/SubscriptionsSection.tsx`
- `src/app/components/admin/subscriptions.module.css`
- `CLAUDE.md`
- `Reference.md`
- `e2e/sprint-burndown.spec.ts`
- `e2e/subscription-tags-and-budget-acceptance.spec.ts`
- `e2e/subscription-tags-and-budget-design.spec.ts`
- `docs/requirements/subscription-tags-and-budget-design.md`
Uses: `buildMonthPie`, `chartCurrency`, Spending source kinds, Spending chart notes, `currentSpendingMonth`, `isSpendingMonth`, `cashCurrency`, `monthlyCents`, `amountText`, `MonthPicker`, `useSpending`, Lazy Recharts chart.

Notes for the spec: `SubscriptionsSection.tsx` turns the income load into the plain value
`{ state: "set"; cents; currency } | { state: "not-set" } | { state: "failed" }` that `spendingFigures.ts` takes (the
new files never import the income or budget modules). The amendment of the Recharts importer rule (the CLAUDE.md
sentence, the three e2e importer lists and B1 of the subscription-tags-and-budget design) adds exactly
`MonthlyBudgetPie.tsx` and `MonthlyBudget.tsx`. The tag pie, its texts and its files are unchanged.

### yearly-spending-bars
Adds:
- `src/app/components/admin/YearlySpending.tsx`
- `src/app/components/admin/YearlySpendingBars.tsx`
Changes:
- `src/lib/admin/spendingFigures.ts`
- `src/app/components/admin/SubscriptionsSection.tsx`
- `src/app/components/admin/subscriptions.module.css`
- `CLAUDE.md`
- `Reference.md`
- `e2e/sprint-burndown.spec.ts`
- `e2e/subscription-tags-and-budget-acceptance.spec.ts`
- `e2e/subscription-tags-and-budget-design.spec.ts`
- `docs/requirements/subscription-tags-and-budget-design.md`
Uses: `buildYearBars`, `chartCurrency`, Spending source kinds, Spending chart notes, `SPENDING_YEARS`, `currentSpendingMonth`, `cashCurrency`, `monthlyCents`, `amountText`, `useSpending`, Lazy Recharts chart.

Notes for the spec: `buildYearBars` is added beside `buildMonthPie` in `spendingFigures.ts` and reuses its currency,
source and note logic; the income line is the plain income's cents for every month (none when not set or unreadable).
The year choice is a select over `SPENDING_YEARS`. The importer amendment adds exactly `YearlySpendingBars.tsx` and
`YearlySpending.tsx`.
