# Intent: Say which card or Cash paid each subscription, so spending is not counted twice

- **Slug:** `subscription-paid-by-card`
- **Owner:** the site owner (Keith Lim)
- **Status:** ready

## 1. Goal

When the owner adds or changes a subscription in the admin panel, they can say how it is paid: one of their
spending cards or Cash. The Monthly budget pie and the Yearly spending bars then stop counting a subscription
twice once the owner records a card's (or Cash's) monthly statement amount, which already contains the
subscriptions charged to it.

## 2. Business context

### 2.1 The problem today

The Subscriptions section draws every subscription as its own "Subscriptions" slice and, on top of it, each card's
recorded monthly amount and Cash. A card statement already includes the subscriptions charged to that card, so
those subscriptions are counted twice and the charts overstate spending (and understate what is left over).

### 2.2 Why now, and what success looks like

The spending cards, monthly amounts, budget pie and yearly bars have just shipped; the owner is now entering
statements and sees inflated totals. Success: for a month where a card's statement is entered, the chart's total
spend equals the sum of the statements entered plus only the subscriptions not paid by a card or Cash with a
recorded amount — no subscription counted twice.

### 2.3 Users and their situation

The owner alone, in the admin panel's Subscriptions section, when adding or changing a subscription and when
reading the monthly and yearly charts after entering statements (a few times a month). Nobody else sees any of it.

### 2.4 Business rules

- Each subscription has one payment method: a spending card, Cash, or Not set.
- Existing subscriptions start as Not set and are counted exactly as today.
- Only Cash or a card in the same currency as the subscription can be picked.
- The Subscriptions slice keeps showing every subscription; the double count is removed from the card (or Cash)
  that paid it: that source's slice is its recorded amount minus the subscriptions it paid for that month, never
  below zero.
- A monthly subscription takes its monthly price off its payer each month; a yearly subscription takes its whole
  price off its payer in its renewal month only, and nothing in other months (it is on the statement once a year).
- With no amount recorded for a card (or Cash) in a month, nothing is taken off it and the subscriptions it paid
  still count in the Subscriptions slice, so no spending is lost before the statement is entered.
- Deleting a card sets the subscriptions it paid back to Not set; the subscriptions themselves are kept.
- Each subscription row shows its payment method.
- The Overview assistant may propose the payment method when it adds or changes a subscription (shown on the
  proposal, saved only after Approve); a change that does not mention payment never clears or changes it.

### 2.5 What happens when it goes wrong

A wrong figure leads the owner to misjudge their budget. Worst outcomes: a subscription counted twice, or silently
dropped from every slice; a saved subscription losing its payment method because some other change was saved
(a field edit, a tag change, an assistant change); a card's spending shown as a negative amount.

## 3. Non-goals

- No splitting one subscription across several cards.
- No per-month history of which card paid (the choice is current, not dated).
- No change to the Subscriptions monthly totals, the renewal dates, the tag filter or the spend pie by tag.
- No currency conversion; no paying a subscription with a card in another currency.
- No import of statements or automatic detection of which card paid.
- Nothing published, nothing on a public page, feed or sitemap.

## 4. Pre-approved decisions

| Kind | What is approved | Why it is needed, and what it changes | Alternatives ruled out, and why | Cost or risk accepted |
| --- | --- | --- | --- | --- |
| New dependency | None | | | |
| New environment variable | None | | | |
| External service or provider | None new. The existing Overview assistant call (Anthropic) may carry the owner's typed payment wording, as it already carries the typed instruction | The assistant may propose a payment method | Assistant never setting it (owner chose that it may) | No stored card name or id is sent |
| Data store, sign-in or hosting change | One new stored link of subscription to payer (card or Cash), added by a new migration and on first use, like the subscription tags | Remembers who pays each subscription | Recomputing from statements (not possible) | One more table or column in Supabase; never published |
| Other choice the agent would otherwise guess | None | | | |

## 5. Hard constraints

- No subscription is counted twice in the Monthly budget pie or the Yearly spending bars when its payer has an amount recorded for that month.
- No subscription is left out of every slice: the Subscriptions slice still counts every subscription in the chart's currency.
- No card or Cash slice, bar segment or total is ever below zero.
- Saving a subscription's other values, its tag, or an assistant change that does not mention payment never changes its payment method.
- A card in a different currency than the subscription can never be saved as its payer (the server refuses it).
- Deleting a card never deletes a subscription; its subscriptions become Not set.
- The payment method is owner-only: every read and write goes through an owner-only route, checked before any database call.
- Nothing about it is published, tracked by Publish, sent to any outside service (beyond the owner's own typed assistant instruction), or on any public page, feed or sitemap.
- No stored card name or id is sent to Anthropic; the assistant matches a typed card name on the server.
- The monthly subscription totals and the spend pie by tag do not change.

## 6. Definition of done

- [ ] Adding a subscription offers a payment choice of Not set, Cash and every card in the subscription's currency, and the choice is shown on the row after saving and after a reload.
- [ ] Changing a subscription can set, change or clear its payment method; changing its name or price keeps the payment method.
- [ ] With a monthly SGD subscription of 20 paid by card "Visa" and Visa's amount for the month recorded as 100, the Monthly budget pie shows Subscriptions 20 and Visa 80 (total 100, not 120).
- [ ] With the same subscription paid by Cash and Cash recorded as 50, the pie shows Cash 30.
- [ ] With Visa recorded as 10 for the month and a 20 subscription paid by Visa, Visa shows 0, never a negative amount.
- [ ] With no amount recorded for Visa that month, the subscription still counts 20 in Subscriptions and Visa shows nothing.
- [ ] A yearly subscription of 120 paid by Visa, renewing in March, takes 120 off Visa's March bar and nothing off other months in the Yearly spending bars.
- [ ] A subscription with payment Not set is counted exactly as before.
- [ ] The payment choice offers no card whose currency differs from the subscription's, and the server refuses such a save.
- [ ] Deleting a card leaves its subscriptions in the list with payment Not set.
- [ ] Changing a subscription's tag keeps its payment method.
- [ ] Asking the assistant to add a subscription "paid by Visa" shows Visa as the payment on the proposal and saves it after Approve; asking it to change a subscription's price keeps its payment method.
- [ ] A signed-out visitor cannot read or change any payment method (the owner-only routes refuse).

## 7. Human-only items

- Merging the pull request into `develop`, and later into `master`.
- Checking the charts against a real statement in SIT.

## 8. Notes for the agent (optional)

- Inferred from the feature text, not said: §2.1–2.3 wording, the non-goals and most hard constraints (proposed from the standing rules for subscriptions, tags and spending cards).
- Precedent: the subscription tag link (`subscription_tag_links`, its own route, the subscriptions route never touching it) shows how to keep the assistant's six-value change from clearing a link; follow it.
- The figures live in `src/lib/admin/spendingFigures.ts` (`spendSources`); renewal months come from `src/lib/admin/subscriptionRenewal.ts`.
- Single owner, tiny data: decide scale the simple way.
