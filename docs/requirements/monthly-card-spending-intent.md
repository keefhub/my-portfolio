# Intent: Monthly credit card and cash spending

- **Slug:** `monthly-card-spending`
- **Owner:** Keith (the site owner)
- **Status:** ready

## 1. Goal

In the admin panel's Subscriptions section the owner can keep a list of their credit cards, record how much each
card and cash spent in each month, and see a pie chart of one month's whole budget (subscriptions, each card, cash
and what is left of the income) and a bar chart of the spending month by month across a year, so they can see how
much they spend, on which card, and how their habits change over the year.

## 2. Business context

### 2.1 The problem today

The Subscriptions section shows what the subscriptions cost and how much of the monthly income is left after them,
but most spending happens on several credit cards and in cash, and none of it is recorded. The owner has to add up
statements by hand to know what is really left each month, and cannot see a trend across the year.

### 2.2 Why now, and what success looks like

The income and the Left over balance already exist; adding card and cash spending turns them into a real monthly
budget. Success: opening the Subscriptions section, the owner can say for any month how much each card and cash
spent and how much of the income was left, and can see from the bar chart which months were heavy, without a
calculator or a spreadsheet.

### 2.3 Users and their situation

Only the owner, signed in to the admin panel, typically once a month when card statements arrive, on a laptop or a
phone. Nobody else sees or is affected by any of it.

### 2.4 Business rules

- Only the owner may add, rename or delete a card, record or change a month's amount, or see any of it.
- The owner keeps a list of credit cards; each card has a name and one of the seven supported currencies (SGD, USD,
  EUR, GBP, MYR, AUD, JPY). Cash is always there as its own spending source.
- For each card and for cash, the owner records one total per month (no individual transactions) and can correct it
  later. A month with nothing recorded counts as 0 and is shown as not recorded.
- Spending is never split into categories.
- The pie chart shows one month chosen by the owner: one slice for the subscriptions (their monthly cost, a yearly
  price counted as a twelfth), one slice per card, one for cash, and a Left over slice of income minus all of them.
  Each slice shows its amount and its share. The existing pie of subscriptions by tag stays as it is.
- The bar chart shows one year chosen by the owner: one bar per month, January to December, stacked by card, cash
  and subscriptions, with the monthly income drawn as a line so months over the income stand out.
- Only amounts in the income's currency count toward the charts and the Left over figure; cards in other currencies
  are named as not included. Amounts of different currencies are never added together and never converted.
- Deleting a card asks the owner first and removes that card's monthly amounts.

### 2.5 What happens when it goes wrong

Card spending and income are personal financial information: if they leaked onto the public site, a feed, or to an
outside service, that would be a real privacy harm. A wrong total or a chart that silently mixed currencies would
mislead the budget. Losing recorded months, other than by a confirmed card delete, would lose data the owner typed
in. When the income is not set, the charts show the spending without a Left over slice or income line and say
income is not set; when spending exceeds income in a month, the pie has no Left over slice and says by how much the
spending is over the income (inferred, §8).

## 3. Non-goals

- No individual transactions, categories, merchants or receipts.
- No link to a bank, a card provider or any outside source of spending, and no statement import.
- No exchange-rate conversion and no chart or total across currencies.
- No income history: the one monthly income already stored is used for every month.
- No budget limits, alerts or reminders about spending.
- The Overview assistant does not manage cards or monthly amounts.
- No cards, amounts or charts in Publish, global search, Ask, the menu counts or the Overview.
- The existing tag pie, tag filter and monthly totals are not changed.

## 4. Pre-approved decisions

| Kind | What is approved | Why it is needed, and what it changes | Alternatives ruled out, and why | Cost or risk accepted |
| --- | --- | --- | --- | --- |
| New dependency | None (Recharts, already installed and approved, is reused; see last row) | | | |
| New environment variable | None | | | |
| External service or provider | None | | | |
| Data store, sign-in or hosting change | New private, owner-only tables in the owner's Supabase database for the cards and the monthly amounts, created by a migration and on first use like the existing subscriptions tables | The cards and months must be kept between visits and devices | Browser-only storage: lost across devices | More tables in the free database; owner-only like the rest |
| Other choice the agent would otherwise guess | Recharts draws the new monthly pie and the yearly bar chart, loaded only when the Subscriptions section shows them, so no public page loads it; the standing rule listing the files that import Recharts is amended to allow these uses | Readable, accessible charts on phone and desktop, consistent with the existing pie | Hand-drawn charts: more code to get right | Recharts loads in the admin panel's Subscriptions section, as it already does |

## 5. Hard constraints

- A request to read or change cards or monthly amounts from anyone but the owner's verified Google account is refused, before any database call.
- No card, amount or chart data appears on any public page, feed or sitemap, in Publish or the Not live list, in global search, Ask, the menu counts or the Overview, or is sent to any outside service.
- No total, slice, bar or Left over figure adds amounts of different currencies, and nothing is converted.
- A monthly amount that is negative, not a number, has more than two decimals or is over 1,000,000,000 is refused by the server; a card name that is empty or longer than 60 characters, or a currency outside the seven, is refused.
- A card's monthly amounts are removed only when the owner confirms deleting that card.
- Cash cannot be deleted.
- The existing subscriptions, tags, tag filter, income, monthly totals and tag pie behave exactly as before.
- No new dependency, setting, outside service or scheduler is added.
- The Subscriptions section, the new charts included, works at 375 pixels wide with no sideways scrolling, in the light and the dark theme, using only the tokens in `globals.css`.

## 6. Definition of done

- [ ] Signed in as the owner, the owner can add a card with a name and currency, rename it, and delete it after a confirmation, and the change is still there after a reload.
- [ ] The owner can record a month's total for a card and for cash, change it later, and the amounts are still there after a reload.
- [ ] Deleting a card with recorded months asks first; after confirming, the card and its amounts are gone and other cards' amounts are unchanged.
- [ ] For a chosen month with income set, the section shows a pie with a Subscriptions slice, one slice per card in the income's currency, a Cash slice and a Left over slice, each with its amount and share.
- [ ] A card in another currency is not in the charts and is named as not included.
- [ ] With a month's spending above income, the pie shows no Left over slice and says how much spending is over income; with no income set, the charts show spending and say income is not set.
- [ ] For a chosen year, the section shows a bar per month from January to December, stacked by card, cash and subscriptions, with the income as a line; a month with nothing recorded shows only its subscriptions.
- [ ] A signed-out or non-owner request to the cards or monthly amounts is refused.
- [ ] At 375 pixels wide, in both themes, the section and both new charts show with no sideways scrolling.

## 7. Human-only items

- None (no secret or setting is added; the owner merges the pull request).

## 8. Notes for the agent (optional)

- Inferred, not said by the owner: the not-set and over-income behaviour in §2.5 and §6; that cash's currency is the
  income's currency (SGD when no income is set); the limits on names and amounts in §5; that the subscriptions slice
  and bar use today's subscriptions for every month (there is no subscription history); that the chosen month and
  year default to the current Singapore month and year.
- Precedent: the subscription tags and income (tables, first-use step, owner-only routes), `subscriptionTotals.ts`
  (`monthlyCents`) and `subscriptionBudget.ts` for the pie, `SubscriptionPie.tsx` and the burndown's lazily loaded
  Recharts chart, `singaporeDay.ts` for today.
