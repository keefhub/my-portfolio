# Monthly credit card and cash spending: decomposition

- **Intent:** `docs/requirements/monthly-card-spending-intent.md`
- **Date:** 2026-12-15

## Restatement

In the admin panel's Subscriptions section the owner keeps a list of credit cards, records each card's and cash's total per month, and sees one month's whole budget as a pie and one year's spending as stacked bars with the income as a line (matches intent §1).

## Impact analysis

### Touched modules

| Path | read / write | Why |
| --- | --- | --- |
| `src/app/components/admin/SubscriptionsSection.tsx` | write | Mounts the cards area, the monthly entry area and the two new charts |
| `src/app/components/admin/SubscriptionBudget.tsx`, `SubscriptionPie.tsx` | read | The existing tag pie stays unchanged; its lazy Recharts loading is the precedent |
| `src/app/components/admin/subscriptions.module.css` | write | Styles for the new areas, tokens only, 375 px |
| `src/lib/admin/subscriptionTotals.ts` (`monthlyCents`), `subscriptionBudget.ts` | read | Subscription monthly cost and income currency choice are reused, not changed |
| `src/lib/admin/singaporeDay.ts`, `subscriptionClock.ts` | read | Default chosen month and year come from today's Singapore day |
| `src/lib/admin/subscriptionIncome.ts`, `useSubscriptionIncome.ts` | read | The income amount and currency drive the Left over slice and the income line |
| `src/lib/server/subscriptionIncomeSql.ts`, `subscriptionTagSql.ts` | read | Precedent for table creation on first use |
| `src/app/api/admin/subscriptions/income/route.ts`, `tags/route.ts` | read | Precedent for the owner-first route shape |
| `supabase/migrations/` | write | Two new migrations (cards, monthly amounts) |
| `e2e/sprint-burndown.spec.ts` (line ~843, the Recharts importer list) and `CLAUDE.md` Recharts sentence | write | The standing rule listing the Recharts importers is amended (intent §4 last row) |
| `docs/approved-dependencies.json`, `package.json` | read | No change: Recharts is already approved and installed |

### New surface

Nothing about cards or monthly amounts is persisted today. New:

- Tables `spending_cards` (id, name 1 to 60 characters, currency of the seven, creation order) and `spending_amounts` (card id or the fixed cash source, month as `YYYY-MM`, amount in cents; one row per source and month; a foreign key to `spending_cards` with `on delete cascade`). Created by migrations and on first use with their own first-use step, stand-in keys for the test run.
- Owner-only routes under `/api/admin/subscriptions/` (the only path family the mechanical gate allows for new routes): `cards/` (GET, POST, PUT?id=, DELETE?id=) and `spending/` (GET?year=, PUT for one source and month). The owner check runs first, before the body, the query or any database call.
- Browser modules in `src/lib/admin/` for the rules, the clients and the chart figures, and components in `src/app/components/admin/` for the cards area, the monthly entry, the monthly pie and the yearly bar chart.
- Cash is a fixed source, not a row in `spending_cards`; its currency is the income's currency (SGD when no income is set).

### Migration risk

None for existing data: only new tables are created with `if not exists`; the existing subscriptions, tags, tag links and income tables are not touched.

### What already covers part of this

- The subscription income and the Left over slice of the tag pie (`subscription-pie-left-over`) give the income, its currency and the over-income wording.
- `monthlyCents` already turns a subscription into its monthly cost, a yearly price as a twelfth.
- `SubscriptionPie.tsx` and the burndown chart show how Recharts is loaded lazily (`next/dynamic`) so no public page loads it.
- Tags, income and their routes show the owner-first route, first-use table and stand-in pattern.

## Slices

| Slug | Title | User goal | Intent lines served | Scenarios (est.) | Depends on | Needs (intent §4) |
| --- | --- | --- | --- | --- | --- | --- |
| manage-spending-cards | Keep a list of credit cards | Add, rename and delete (after a confirmation) a credit card with a name and currency; cash is always there and cannot be deleted | §1, §2.4 (owner only, cards and cash, confirm delete), §5 (owner-first refusal, name and currency limits, cash not deletable, nothing public or outside, no new dependency, 375 px), §6 line 1 and line 8 | 8 | none | Data store: new owner-only tables (approved) |
| record-monthly-spending | Record a month's total per card and cash | Pick a month, type one total for each card and for cash, change it later, see "not recorded" for an empty month | §2.4 (one total per month, empty month is 0 and not recorded, no categories), §5 (amount limits, owner-first refusal, removal only on confirmed card delete, nothing public or outside, 375 px), §6 line 2, line 3 and line 8 | 8 | manage-spending-cards | Data store: new owner-only table (approved) |
| monthly-budget-pie | See one month's whole budget as a pie | Choose a month and see Subscriptions, each card, Cash and Left over with amount and share; other-currency cards named as not included | §2.4 (pie rules, income currency only, never mixed), §2.5 (not set, over income), §5 (no currency mixing, existing tag pie unchanged, nothing public or outside, themes, 375 px), §6 line 4, line 5, line 6 and line 9 | 8 | record-monthly-spending | Other choice: Recharts reused and the Recharts importer rule amended (approved) |
| yearly-spending-bars | See the year's spending month by month | Choose a year and see a stacked bar per month by card, cash and subscriptions with the income as a line | §2.4 (bar rules, same currency rule), §2.5 (income not set), §5 (no currency mixing, existing features unchanged, nothing public or outside, themes, 375 px), §6 line 5, line 6, line 7 and line 9 | 7 | record-monthly-spending, monthly-budget-pie | Other choice: Recharts reused (approved) |

## Run order

Dependency order, earliest first. Status is one of `pending`, `written`, `BLOCKED: <what it needs>`.

| # | Slug | Why here | Status |
| --- | --- | --- | --- |
| 1 | manage-spending-cards | Carries the card table, the owner-only route and the cards area every later slice sits on; one screen the owner can act out | written |
| 2 | record-monthly-spending | Needs cards to exist to record against; adds the amounts table, the month picker and the entry form | written |
| 3 | monthly-budget-pie | Needs recorded amounts to draw; brings the new Recharts use, the figures module (income currency, other-currency names, over-income) and the amendment of the Recharts importer rule | written |
| 4 | yearly-spending-bars | Reuses the figures module and the chart loading of the pie; adds the year choice and the stacked bars | written |

## Coverage of the intent

| Intent line (§5 constraint or §6 definition of done) | Slice(s) |
| --- | --- |
| §5 non-owner request refused before any database call | manage-spending-cards, record-monthly-spending |
| §5 nothing on a public page, feed, sitemap, Publish, Not live, global search, Ask, menu counts, Overview, or sent outside | manage-spending-cards, record-monthly-spending, monthly-budget-pie, yearly-spending-bars |
| §5 no total, slice, bar or Left over adds or converts currencies | monthly-budget-pie, yearly-spending-bars |
| §5 amount limits refused by the server | record-monthly-spending |
| §5 card name and currency limits refused | manage-spending-cards |
| §5 amounts removed only on confirmed card delete | manage-spending-cards, record-monthly-spending |
| §5 cash cannot be deleted | manage-spending-cards |
| §5 existing subscriptions, tags, filter, income, totals and tag pie unchanged | manage-spending-cards, monthly-budget-pie, yearly-spending-bars |
| §5 no new dependency, setting, outside service or scheduler | all four |
| §5 375 px, both themes, tokens only | all four |
| §6 add, rename, delete a card, kept after reload | manage-spending-cards |
| §6 record and change a month's total for a card and cash, kept after reload | record-monthly-spending |
| §6 deleting a card with months asks first, others unchanged | manage-spending-cards (the confirmation and the removal), record-monthly-spending (other cards' amounts unchanged) |
| §6 month pie with Subscriptions, cards, Cash, Left over, amount and share | monthly-budget-pie |
| §6 other-currency card not in charts and named as not included | monthly-budget-pie, yearly-spending-bars |
| §6 over income and income not set | monthly-budget-pie, yearly-spending-bars |
| §6 year bars January to December stacked with income line, empty month shows subscriptions only | yearly-spending-bars |
| §6 signed-out or non-owner request refused | manage-spending-cards, record-monthly-spending |
| §6 375 px and both themes, no sideways scroll | all four |

## Decisions

1. [human: intent §4] Storage: two new owner-only Supabase tables, created by migrations and on first use like the subscription tables. Why: the intent approves it.
2. [auto] Cash is a fixed source in `spending_amounts` (a reserved source key), not a row of the cards table: this makes "cash cannot be deleted" true by construction. Why: simplest shape that cannot be broken by a delete.
3. [human: intent §8] Cash's currency is the income's currency (SGD when no income is set); the chosen month and year default to the current Singapore month and year.
4. [auto] New routes sit under `/api/admin/subscriptions/` (`cards/`, `spending/`). Why: CLAUDE.md says the mechanical gate allows no other new route path; same family as tags and income.
5. [auto] Amounts are stored as whole cents (integer), shown with two decimals; accepted 0 to 1,000,000,000 with at most two decimals. Why: matches the intent limits and avoids float sums.
6. [auto] A card's currency can be set when adding and is kept when renamed; changing a currency is not offered. Why: the intent says add, rename and delete only; a currency change would silently reinterpret recorded amounts.
7. [auto] Card names are unique ignoring capitals, as tags are. Why: avoids two cards that look identical in a pie.
8. [auto] Four slices, the pie before the bars. Why: the bars reuse the pie's figures module and chart loading; the month entry is its own slice because it holds the amounts table and the amount rules.
9. [auto] The subscriptions figure of every month and of the bars is today's subscriptions (no subscription history), as the intent notes. Why: [human: intent §8].
10. [auto] Amounts are stored per card and month with a changed value replacing the old one; no saved versions are kept. Why: the existing subscriptions, tags and income keep none, and the intent asks for none.
11. [auto] The standing Recharts importer rule (CLAUDE.md and the importer list asserted in `e2e/sprint-burndown.spec.ts`) is amended in monthly-budget-pie, which first adds a chart file. Why: intent §4 last row approves it; the yearly slice adds its file under the same amendment.

## Human-only

None (no secret or setting is added; the owner merges the pull request).

## Rejected splits

- One slice per table layer (cards table, amounts table, charts) with no screen: rejected, a layer-only foundation nobody can act out; the cards and the month entry each have their own screen.
- Cards and monthly amounts in one slice: rejected, too large (two tables, two routes, two forms, over 15 scenarios).
- Pie and bars in one slice: rejected, two charts with separate rules (over-income only on the pie, January to December and the income line only on the bars) and over 15 scenarios together.

## Open findings

None.
