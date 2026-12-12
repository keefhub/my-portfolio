# Intent: A private subscriptions tracker in the admin panel

- **Slug:** `subscriptions-tracker`
- **Owner:** Keith Lim, the site owner and the only user of this feature
- **Status:** draft

## 1. Goal

Give the owner one private place in the admin panel where every paid subscription is listed with
its price, currency, billing period and renewal day, so they can see at a glance what they spend each
month in each currency (yearly plans counted at their monthly share), see which renewals are coming
up in the next week, and be reminded a few days before a subscription renews, so no renewal is a
surprise. The owner can also add, change or delete a subscription by asking the Overview assistant,
which proposes the change for the owner to approve, as it already does for the other sections.

## 2. Business context

### 2.1 The problem today

Nothing exists today in the panel. The owner's subscriptions are scattered across accounts and card
statements, so the monthly cost is unknown and renewals arrive unnoticed. (Inferred from the feature
request.)

### 2.2 Why now, and what success looks like

The owner asked for it. Success: the owner opens the Subscriptions section and reads their monthly
total per currency without doing sums, and gets the 8am notification three days before any
subscription renews.

### 2.3 Users and their situation

The owner alone, in the admin panel at `/bright-warm-greenhouse/`, on a phone or a desktop,
occasionally to add or change a subscription and whenever they want to check their spending. Nobody
else uses it or is affected by it; visitors to the public site never see it.

### 2.4 Business rules

- Only the owner's verified Google account may see, add, change or delete a subscription.
- A subscription has a name, a price, a currency, a billing period (monthly or yearly) and a renewal day: a day of the month for a monthly plan, a day and month for a yearly plan.
- The currency is one of SGD, USD, EUR, GBP, MYR, AUD or JPY. [human: interview]
- Totals are shown per currency and never converted between currencies; a currency with no subscription shows no total.
- The monthly total of a currency is the sum of its monthly prices plus each yearly price divided by 12.
- A renewal day that does not exist in a month (29, 30, 31, or 29 February) falls on that month's last day. [auto, inferred]
- "Coming up soon" means renewing today or within the next 7 days, counted in Singapore days, like the task board. [human: interview]
- The existing 8am (Singapore) daily notification also lists the subscriptions that renew in 3 days and those that renew today; on a day with renewals and no due tasks it is sent for the renewals alone, and still at most one notification per Singapore day. [human: interview]
- A cancelled subscription is deleted; there is no inactive state. A delete asks for confirmation and is permanent. [human: interview]
- The Overview assistant can propose adding, changing or deleting one named subscription; nothing is saved until the owner presses Approve, and a delete also needs the separate confirmation the other sections use. The assistant never saves on its own. [human: follow-up request]
- Only the owner's typed instruction is sent to Anthropic, as for the other sections; the stored subscriptions are read on the server to find the named one and show its old values, and are never sent. [human: follow-up request, auto: follows the assistant's existing rule]

### 2.5 What happens when it goes wrong

A wrong total or a missed reminder means an unwanted charge or a wrong picture of spending. A leak of
the list would expose the owner's private spending. What must never happen: a subscription visible to
anyone but the owner, a subscription lost without the owner's confirmed delete, a total that mixes
currencies, or a renewal reminder sent on the wrong day.

## 3. Non-goals

- No exchange-rate conversion and no combined total across currencies.
- No connection to a bank, card, email inbox or payment provider; subscriptions are only typed in by the owner.
- No inactive, paused or trial states, and no history of past charges or price changes.
- No email or text reminders; only the existing browser notification.
- No billing periods other than monthly and yearly (no weekly or quarterly).
- No subscription data in Publish, global search, Ask, or the Overview cards (the Overview assistant is in scope, §2.4).

## 4. Pre-approved decisions

| Kind | What is approved | Why it is needed, and what it changes | Alternatives ruled out, and why | Cost or risk accepted |
| --- | --- | --- | --- | --- |
| New dependency | None | | | |
| New environment variable | None | | | |
| External service or provider | None | | | |
| Data store, sign-in or hosting change | A new private `subscriptions` table in the owner's Supabase database, created by a migration and on first use like the Tasks tables | The subscriptions must be kept between visits and devices | Browser-only storage: lost across devices | One more table on the free plan |
| Other choice the agent would otherwise guess | The existing daily reminder (the same 00:00 UTC scheduler, push keys and subscriptions) also carries upcoming renewals | Renewal reminders without a new scheduler, setting or dependency | A second daily notification or scheduler: more moving parts | The daily notification's text now covers tasks and renewals |

## 5. Hard constraints

- A request for subscriptions from anyone but the owner's verified Google account is refused, before any database call.
- No subscription data appears on any public page, feed or sitemap, in Publish or the Not live list, or is sent to any outside service; the only text that may name a subscription and leave the site is the owner's own typed instruction to the Overview assistant, sent to Anthropic.
- The Overview assistant never saves, changes or deletes a subscription without the owner's Approve, and never deletes one without the separate confirmation.
- A subscription is never removed except by the owner's confirmed delete.
- A total never adds amounts of different currencies together.
- A currency outside SGD, USD, EUR, GBP, MYR, AUD and JPY, a billing period other than monthly or yearly, a negative or missing price, an empty name or a renewal day that is not a valid day is refused by the server.
- The renewal reminder names a subscription only on the Singapore day 3 days before its renewal and on the renewal day itself, never on another day.
- At most one daily notification is sent per Singapore day, whatever it carries.
- No new dependency, setting, outside service or scheduler is added.
- The Subscriptions section works at 375 pixels wide with no sideways scrolling, in the light and the dark theme, using only the tokens in `globals.css`.

## 6. Definition of done

- [ ] The owner sees a Subscriptions section in the admin panel menu; a visitor or another Google account cannot open it or read its data.
- [ ] The owner can add a subscription with a name, price, currency, billing period and renewal day, and it is still there after a reload.
- [ ] The owner can change a subscription, and delete one only after confirming; a cancelled confirmation keeps it.
- [ ] With an SGD monthly plan of 10 and an SGD yearly plan of 120, the section shows an SGD monthly total of 20; a USD plan alongside shows its own USD total and leaves the SGD total unchanged.
- [ ] A subscription renewing within the next 7 Singapore days is marked as coming up soon; one renewing in 8 days is not.
- [ ] A monthly plan renewing on day 31 shows its next renewal on the last day of a shorter month.
- [ ] When the daily reminder runs 3 days before a subscription's renewal, and on the renewal day, the notification names it; on other days it does not.
- [ ] Asking the Overview assistant to add, change or delete a named subscription shows a proposal (old and new values for a change); after Approve (and, for a delete, the confirmation) the Subscriptions section shows the change, and after Reject nothing changes.
- [ ] No public page, feed or sitemap contains a subscription's name.

## 7. Human-only items

- Checking a real renewal notification arrive on the owner's phone (the reminder settings are already set by the owner).

## 8. Notes for the agent (optional)

Follow the Tasks precedent: owner-only route under `/api/admin/`, a `*Sql.ts` first-use step plus a
migration, the stand-in for tests, and the Singapore day only from `src/lib/admin/singaporeDay.ts`.
The assistant part follows the `assistantNotes` / certification proposal pattern of `/api/admin/assistant/`, saving through the subscriptions route.
The renewal reminder extends `src/lib/server/dailyReminderStore.ts` and the existing daily route; the
reply still names no title or date. Inferred rather than said: §2.1–2.3, the end-of-month rule, the
one-notification-per-day rule carried over from the task reminder. Single owner, a few dozen rows at
most: no paging or scale concerns.
