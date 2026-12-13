# Intent: Subscription tags and monthly budget

- **Slug:** `subscription-tags-and-budget`
- **Owner:** Keith (the site owner)
- **Status:** ready

## 1. Goal

In the admin panel's Subscriptions section the owner can group subscriptions under tags, narrow the list to one
tag, record how much they earn a month, and see a pie chart of where their monthly subscription money goes by tag
and how much of their income is left, so they can judge at a glance whether their subscriptions are reasonable.

## 2. Business context

### 2.1 The problem today

The owner sees a flat list of subscriptions and one monthly total per currency. There is no way to group them
(work, entertainment, and so on), to look at one group, or to compare the spending with what they earn; that
comparison is done in their head or not at all.

### 2.2 Why now, and what success looks like

The subscriptions tracker exists and holds the data; this makes it useful for budgeting. Success: opening the
Subscriptions section, the owner can tell which group costs the most each month and what share of their income
the subscriptions take, without a calculator.

### 2.3 Users and their situation

Only the owner, signed in to the admin panel, now and then, on a laptop or a phone. Nobody else sees or is
affected by any of it.

### 2.4 Business rules

- Only the owner may create, rename or delete a tag, tag a subscription, set the monthly income, or see any of it.
- A subscription has at most one tag; a subscription with no tag counts as "Untagged".
- The monthly income is one amount in one of the seven supported currencies (SGD, USD, EUR, GBP, MYR, AUD, JPY).
- The pie chart covers only the subscriptions in the income's currency: one slice per tag (and one for Untagged),
  plus a "Left over" slice of income minus that spend; a yearly price counts as a twelfth, as the monthly totals do.
- Subscriptions in other currencies are named under the chart as not in it; amounts of different currencies are
  never added together and never converted.
- Each slice shows its amount and its share.
- The tag filter only hides rows on screen; it never changes, moves or deletes a subscription.
- Deleting a tag never deletes a subscription; its subscriptions become Untagged.

### 2.5 What happens when it goes wrong

Income is personal financial information: if it leaked onto the public site, a feed, or to an outside service,
that would be a real privacy harm. A filter or a tag delete that removed a subscription would lose data the owner
typed in. A pie that silently mixed currencies would mislead the budget. When the income is not set, the chart
shows the spend by tag with no Left over slice and says income is not set; when spend exceeds income, there is no
Left over slice and the chart says by how much spend is over income (inferred, §8).

## 3. Non-goals

- No exchange-rate conversion and no chart or total across currencies.
- No more than one income amount, and no income history or per-month records.
- No several tags on one subscription.
- The Overview assistant does not manage tags or income.
- No tags, income or chart in Publish, global search, Ask, the menu counts or the Overview.
- No link to a bank or any outside source of income or spending.

## 4. Pre-approved decisions

| Kind | What is approved | Why it is needed, and what it changes | Alternatives ruled out, and why | Cost or risk accepted |
| --- | --- | --- | --- | --- |
| New dependency | None (Recharts, already installed and approved, is reused; see last row) | | | |
| New environment variable | None | | | |
| External service or provider | None | | | |
| Data store, sign-in or hosting change | New private tables in the owner's Supabase database for the subscription tags and the monthly income, created by a migration and on first use like the existing subscriptions table | Tags and income must be kept between visits and devices | Browser-only storage: lost across devices | More tables in the free database; owner-only like the rest |
| Other choice the agent would otherwise guess | Recharts draws the pie, loaded only when the Subscriptions section shows the chart, so no public page loads it; the standing rule that only the burndown chart imports Recharts is amended to allow this one use | A readable, accessible pie with labels on phone and desktop | A hand-drawn chart: more code to get right | Recharts loads in the admin panel's Subscriptions section too |

## 5. Hard constraints

- A request to read or change tags or the income from anyone but the owner's verified Google account is refused, before any database call.
- No tag, income or chart data appears on any public page, feed or sitemap, in Publish or the Not live list, in global search, Ask, the menu counts or the Overview, or is sent to any outside service.
- A filter never changes, moves or deletes a subscription.
- Deleting a tag never deletes a subscription.
- A subscription never has more than one tag.
- No total, slice or Left over figure adds amounts of different currencies, and nothing is converted.
- An income that is negative, not a number, or in a currency outside the seven is refused by the server.
- No new dependency, setting, outside service or scheduler is added.
- The Subscriptions section, the chart included, works at 375 pixels wide with no sideways scrolling, in the light and the dark theme, using only the tokens in `globals.css`.

## 6. Definition of done

- [ ] Signed in as the owner, the owner can create a tag, rename it and delete it in the Subscriptions section, and the change is still there after a reload.
- [ ] The owner can give a subscription a tag or remove it, and the subscription shows its tag in the list after a reload.
- [ ] Choosing a tag in the filter shows only the subscriptions with that tag; clearing it shows them all again, and no subscription was changed.
- [ ] Deleting a tag in use leaves its subscriptions in the list, shown as Untagged.
- [ ] The owner can set the monthly income with a currency, and it is still there after a reload.
- [ ] With income set, the section shows a pie with one slice per tag used by subscriptions in the income's currency, an Untagged slice when there are untagged ones, and a Left over slice; each slice shows its monthly amount and its share.
- [ ] A subscription in another currency is not in the pie and is named as not in this chart.
- [ ] With spend above income, the chart shows no Left over slice and says how much spend is over income; with no income set, it shows spend by tag and says income is not set.
- [ ] A signed-out or non-owner request to the tags or income is refused.
- [ ] At 375 pixels wide, in both themes, the section and the chart show with no sideways scrolling.

## 7. Human-only items

- None (no secret or setting is added; the owner merges the pull request).

## 8. Notes for the agent (optional)

- Inferred, not said by the owner: the not-set and over-budget behaviour in §2.5 and §6; that the filter is a
  single tag choice with a clear option; that income is one amount for the whole month.
- Precedent: the task tags (name, colour, unique ignoring capitals) and the task filters; the subscriptions'
  monthly totals rule (`subscriptionTotals.ts`) for a yearly price as a twelfth; the burndown's lazy-loaded chart.
