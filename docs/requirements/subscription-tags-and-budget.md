# Subscription tags and monthly budget: decomposition

- **Intent:** `docs/requirements/subscription-tags-and-budget-intent.md`
- **Date:** 2026-12-13

## Restatement

In the admin panel's Subscriptions section the owner can tag subscriptions, filter the list by one tag, record a monthly income in one currency, and see a pie chart of that currency's monthly subscription spend by tag with a Left over slice, all owner-only and never public (matches intent §1).

## Impact analysis

### Touched modules

| Path | read / write | Why |
| --- | --- | --- |
| `src/app/components/admin/SubscriptionsSection.tsx` | write | Hosts the tag manager, the filter, the income form and the chart |
| `src/app/components/admin/SubscriptionEntry.tsx` | write | Shows and sets a subscription's tag |
| `src/app/components/admin/subscriptions.module.css` | write | Styles for the new parts, tokens only, 375 px |
| `src/lib/admin/subscriptions.ts`, `subscriptionsClient.ts` | read / write | The tag key on the wire; browser stores for tags and income |
| `src/lib/admin/subscriptionTotals.ts` | read | Reuse the yearly-as-a-twelfth rule for the chart |
| `src/lib/server/subscriptionSql.ts`, `subscriptionStore.ts` | read / write | The list answer carries each subscription's tag; first-use steps for the new tables |
| `src/app/api/admin/subscriptions/route.ts` | read | Stays unchanged in access rules; the owner check pattern is copied |
| `src/app/api/admin/tasks/tags/route.ts`, `src/lib/admin/taskFilter.ts` | read | Precedent for tags and an on-screen filter |
| `src/app/components/admin/BurndownChart.tsx`, `BurndownPanel.tsx` | read | Precedent for the lazy-loaded Recharts chart |
| `src/lib/admin/assistantSectionSubscriptions.ts`, `assistantSubscriptionStore.ts` | read | Must keep working: the assistant's change replaces the six values and must not clear a tag |
| `CLAUDE.md`, `Reference.md` | write | Amend the Recharts rule, add routes, tables and the isolation facts |
| `supabase/migrations/` | write | New migration files for the tag and income tables |

### New surface

Persisted today: the `subscriptions` table (six values per row), no tags, no income.

- Tables: `subscription_tags` (id, name 1 to 30 characters, unique ignoring capitals), `subscription_tag_links` (subscription id unique, tag id; both `on delete cascade`, so a tag delete leaves the subscription Untagged and a subscription delete removes its link), `subscription_income` (one row: amount and currency). Each created by a migration and on first use with its own first-use step.
- Routes under `/api/admin/`: `subscriptions/tags/` (GET, POST, PUT?id=, DELETE?id=, PATCH?subscriptionId= to set or clear one subscription's tag) and `subscriptions/income/` (GET, PUT). Owner check first, before the body, the query or any database call.
- Modules: `src/lib/admin/subscriptionFilter.ts` (the tag filter rule), `src/lib/admin/subscriptionBudget.ts` (the per-tag spend, Left over and over-budget rule for the income's currency), `src/app/components/admin/SubscriptionPie.tsx` (the only new Recharts importer, loaded with `next/dynamic`).
- Screens: a tags area, a tag choice on each subscription, a filter, an income form and a chart panel, all inside the Subscriptions section.

### Migration risk

Only additive new tables; `subscriptions` is not altered, so existing rows are untouched and start Untagged. No data is lost. Migration files are new, `if not exists`, and mirrored by first-use steps.

### What already covers part of this

- Monthly totals (`subscriptionTotals.ts`) already give the yearly-as-a-twelfth rule and the per-currency separation.
- The task tags and task filters give the tag shape, the unique-ignoring-capitals rule, the owner-only tag route and the on-screen-only filter pattern.
- The burndown chart gives the lazy-loaded Recharts pattern and the approved dependency (`recharts` 3.11.3 in `docs/approved-dependencies.json`).

## Slices

| Slug | Title | User goal | Intent lines served | Scenarios (est.) | Depends on | Needs (intent §4) |
| --- | --- | --- | --- | --- | --- | --- |
| `manage-subscription-tags` | Create, rename and delete subscription tags | Group subscriptions under names I choose | §1; §2.4 owner-only, delete rule; §5 owner-only refusal, no public/outside data, no new dependency; DoD 1, 9 | 7 | none | New private table (approved) |
| `tag-a-subscription` | Give a subscription a tag, or remove it | Put each subscription in one group | §2.4 one tag, Untagged; §5 one tag, delete keeps subscription; DoD 2, 4 | 6 | `manage-subscription-tags` | New private link table (approved) |
| `filter-subscriptions-by-tag` | Show only one tag's subscriptions | Look at one group at a time | §2.4 filter rule; §5 filter changes nothing; DoD 3 | 5 | `tag-a-subscription` | None |
| `set-monthly-income` | Record the monthly income and its currency | Say what I earn each month | §2.4 one amount, seven currencies; §5 owner-only, refusal of bad income, no public data; DoD 5, 9 | 7 | none | New private table (approved) |
| `subscription-spend-pie` | Pie of monthly spend by tag | See which group costs most each month | §1; §2.4 chart rules, other currencies named, amount and share; §5 no mixed currencies, 375 px both themes, no new dependency; DoD 7 (slices and Untagged), 8 (other currency, income not set), 10 | 8 | `tag-a-subscription`, `set-monthly-income` | Recharts reuse and rule amendment (approved) |
| `subscription-pie-left-over` | Left over slice and over-budget note | See what share of income is left | §1; §2.2; §2.4 Left over; §2.5 over-budget; §5 no mixed currencies; DoD 6 (Left over), 8 (over income) | 5 | `subscription-spend-pie` | None |

## Run order

| # | Slug | Why here | Status |
| --- | --- | --- | --- |
| 1 | `manage-subscription-tags` | First: carries the tag table, the owner-only tags route and the tag area every later slice uses | pending |
| 2 | `tag-a-subscription` | Needs tags to exist; settles the link table so the assistant's six-value change cannot clear a tag | pending |
| 3 | `filter-subscriptions-by-tag` | Needs tagged subscriptions to filter | pending |
| 4 | `set-monthly-income` | Independent of tags; must exist before the chart can show income | pending |
| 5 | `subscription-spend-pie` | Needs tags on subscriptions and the income currency; brings the chart, the Recharts use and the standing-rule amendment | pending |
| 6 | `subscription-pie-left-over` | Adds the Left over slice and over-budget message on the chart that exists | pending |

## Coverage of the intent

| Intent line (§5 constraint or §6 definition of done) | Slice(s) |
| --- | --- |
| §5 non-owner request refused before any database call | `manage-subscription-tags`, `tag-a-subscription`, `set-monthly-income` |
| §5 no tag, income or chart data public, in Publish, search, Ask, counts, Overview or sent outside | `manage-subscription-tags`, `set-monthly-income`, `subscription-spend-pie` (each pins its own isolation; the last amends the standing docs) |
| §5 a filter never changes a subscription | `filter-subscriptions-by-tag` |
| §5 deleting a tag never deletes a subscription | `manage-subscription-tags`, `tag-a-subscription` |
| §5 at most one tag per subscription | `tag-a-subscription` |
| §5 no mixed currencies, no conversion | `subscription-spend-pie`, `subscription-pie-left-over` |
| §5 bad income refused by the server | `set-monthly-income` |
| §5 no new dependency, setting, service or scheduler | all (Recharts already approved) |
| §5 375 px, both themes, tokens only | `manage-subscription-tags`, `filter-subscriptions-by-tag`, `set-monthly-income`, `subscription-spend-pie`, `subscription-pie-left-over` (each new surface) |
| DoD 1 tags create, rename, delete, kept after reload | `manage-subscription-tags` |
| DoD 2 tag a subscription, shown after reload | `tag-a-subscription` |
| DoD 3 filter and clear | `filter-subscriptions-by-tag` |
| DoD 4 deleted tag in use leaves Untagged | `tag-a-subscription` |
| DoD 5 income and currency kept after reload | `set-monthly-income` |
| DoD 6 pie with slices, Untagged, Left over, amount and share | `subscription-spend-pie`, `subscription-pie-left-over` |
| DoD 7 other currency not in the pie and named | `subscription-spend-pie` |
| DoD 8 over income and income not set | `subscription-pie-left-over` (over), `subscription-spend-pie` (not set) |
| DoD 9 signed-out or non-owner refused | `manage-subscription-tags`, `tag-a-subscription`, `set-monthly-income` |
| DoD 10 375 px both themes | `subscription-spend-pie` (chart), earlier slices for their parts |

## Decisions

1. [human: intent §4] Storage: new private Supabase tables, created by a migration and on first use. Why: the intent approves exactly this.
2. [auto] A subscription's tag lives in a separate link table (`subscription_tag_links`, subscription id unique), not a column on `subscriptions`. Why: the existing subscriptions route and the assistant replace the six values on a change, which would clear a tag; a link table is untouched by them and `subscriptions` stays unaltered.
3. [auto] A tag has a name only (1 to 30 characters, unique ignoring capitals, trimmed), no colour. Why: the intent asks for none; chart slices take their colours from `globals.css` tokens in a fixed order.
4. [auto] Setting or clearing a tag goes through `PATCH ?subscriptionId=` on the tags route, as task tags do, and is one atomic save. Why: follows the existing precedent and keeps `/api/admin/subscriptions/` unchanged.
5. [auto] The income route is `/api/admin/subscriptions/income/` with GET and PUT; there is no delete, and a stored income is replaced by a PUT. Amount is 0 to 1,000,000,000 with at most two decimals, currency one of the seven; negative, non-number or other currencies answer 400. Why: the intent forbids history and the same limits as prices; the simplest shape.
6. [auto] A new route under `/api/admin/` is used for each (the panel's mechanical gate allows only the `/api/admin/` family). Why: invariant 1.
7. [auto] The filter is a single tag choice with a clear option, plus an "Untagged" choice; worked out in the browser on the loaded list, lost on reload, nothing stored. Why: intent §8 inferred a single choice; Untagged is a tag state the chart also shows.
8. [auto] Deleting a tag asks for the owner's confirmation first, as a subscription delete does. Why: matches the existing confirmed-delete pattern; deletion still never removes a subscription.
9. [auto] With income set, the chart covers the income's currency. With no income set, the chart covers the first currency in the order SGD, USD, EUR, GBP, MYR, AUD, JPY that has a subscription, says income is not set, and shows no Left over slice. Why: the intent requires spend by tag with no income but a pie cannot mix currencies; a fixed order is deterministic and needs no extra control. Inferred, not said by the owner.
10. [auto] Slice shares are shown as whole percentages of the pie's total (spend plus Left over when present); a slice amount is the monthly sum rounded once to two decimals, as `subscriptionTotals.ts` does. Why: same rounding rule as the existing totals.
11. [auto] A tag with no subscriptions in the chart's currency has no slice. Why: intent §6 says one slice per tag used by subscriptions in that currency.
12. [auto] When spend is zero and income is set, the chart shows only the Left over slice; when both are zero, it shows a plain "Nothing to chart" line. Why: avoids an empty pie and a division by zero.
13. [auto] The chart's amounts and shares are also listed as text beside the pie, so the figures are readable at 375 px and by assistive technology. Why: accessible labels (intent §4 row 5).
14. [auto] The pie is split into two slices: spend by tag first, then Left over and over-budget on top. Why: the first is demonstrable without income (the not-set case) and the second is a separate rule; both under the 5 to 8 scenario size.
15. [auto] The standing Recharts rule is amended in `CLAUDE.md` (in the `subscription-spend-pie` slice) to name `SubscriptionPie.tsx` as a second importer, loaded with `next/dynamic` only when the chart shows. Why: approved in intent §4 last row; `docs/approved-dependencies.json` already lists `recharts`.
16. [auto] The assistant gains no tag or income ability, and the Overview, global search, Ask, menu counts, Publish and Not live list read none of it. Why: intent §3 non-goals; each slice's spec pins the isolation.
17. [auto] Tags and income keep no saved versions. Why: the subscriptions keep none; nothing in the intent asks for history.

## Human-only

- None (no secret or setting is added; the owner merges the pull request).

## Rejected splits

- One slice per layer (tables, then routes, then screens): rejected, nobody could act it out in the app.
- Tags and tagging a subscription in one slice: rejected, a tag area with no use is thin but tagging adds the link table, the list answer change and the delete-to-Untagged rule, which is a separate behaviour with its own edge cases.
- Income folded into the chart slice: rejected, setting and keeping an income stands on its own and is testable by itself.
- A single chart slice with Left over, over-budget and not-set: rejected as 11 or more scenarios; split as in decision 14.

## Open findings

None.
