# Intent: Offset friends' repayments against a card bill

- **Slug:** `spending-friend-offsets`
- **Owner:** Keith (the site owner)
- **Status:** draft

## 1. Goal

The owner sometimes pays for friends with a credit card (or cash), and the friends later pay their share back. The spending area of the admin panel's Subscriptions section should let the owner record each repayment as an offset against the card (or Cash) and month it belongs to, so the monthly budget pie and the yearly spending bars show what the owner really spent, not the full card bill.

## 2. Business context

### 2.1 The problem today

The owner records one monthly bill per card. When part of that bill was paid for friends and returned, the charts overstate the owner's own spending, and there is nowhere to note who paid back what.

### 2.2 Why now, and what success looks like

The spending cards, monthly amounts, budget pie and yearly bars now exist, so the overstated figures are visible. Success: after recording a friend's repayment, that card's month in the pie and bars drops by exactly that amount, and the owner can see the repayment listed for that month.

### 2.3 Users and their situation

The owner alone, in the admin panel's Subscriptions section, a few times a month when a friend pays them back. No visitor of the public site is affected.

### 2.4 Business rules

- An offset is one repayment: a note (who paid, or what for), an amount, a card or Cash, and a month.
- The owner can add, change and delete an offset.
- An offset is in the currency of its card (Cash in the chart's currency, as Cash amounts already are); currencies are never added or converted.
- An offset lowers only how a card's month is drawn in the monthly budget pie and the yearly spending bars; the bill the owner entered stays exactly as entered.
- A card's month is never drawn below zero, however large the offsets.
- An offset is only money already returned; nothing tracks money still owed.
- Deleting a card removes its offsets; deleting an offset never changes a bill.
- Offsets are owner-only and private.

### 2.5 What happens when it goes wrong

A wrong offset makes the owner's budget look better or worse than it is. Must never happen: the entered bill silently changes, a figure goes negative, an offset is counted against the wrong card or month, or another person sees the owner's repayments.

## 3. Non-goals

- No tracking of money a friend still owes, reminders or "mark as returned".
- No Overview assistant support for offsets (entered by hand only).
- No splitting of a bill between friends, no friend list or contacts.
- No change to the subscriptions' monthly totals or the spend pie by tag.
- Nothing on the public site, feed or sitemap.

## 4. Pre-approved decisions

| Kind | What is approved | Why it is needed, and what it changes | Alternatives ruled out, and why | Cost or risk accepted |
| --- | --- | --- | --- | --- |
| New dependency | None | | | |
| New environment variable | None | | | |
| External service or provider | None | | | |
| Data store, sign-in or hosting change | One new owner-only table for the offsets in Supabase, added by a new migration and on first use, like the spending cards and amounts; a card's offsets removed with the card | Remembers each repayment | One total per card per month (owner wants to see who paid back what); changing the saved bill (owner wants the bill kept as entered) | One more table in Supabase; never published |
| Other choice the agent would otherwise guess | None | | | |

## 5. Hard constraints

- The monthly amount the owner entered for a card is never changed by adding, changing or deleting an offset.
- No card or Cash slice, bar segment or total in the monthly budget pie or yearly spending bars is ever below zero.
- An offset lowers only its own card (or Cash) in its own month.
- An offset is never added to or converted into another currency.
- Every read and write of offsets goes through an owner-only route, checked before the body or any database call.
- Offsets are not published, not tracked by Publish, not in global search, Ask, the menu counts or the Overview, not sent to any outside service, and on no public page, feed or sitemap.
- The subscriptions' monthly totals and the spend pie by tag are unchanged.
- The Overview assistant never reads or writes offsets.

## 6. Definition of done

- [ ] In the Subscriptions section's spending area, the owner can add an offset with a note, an amount, a card or Cash, and a month, and sees it listed for that month.
- [ ] The owner can change and delete an offset; the change is still shown after a reload.
- [ ] With a card bill of 300 for a month and an offset of 80 on that card and month, the monthly budget pie and the yearly spending bars show that card's month as 220, and the bill still reads 300.
- [ ] Offsets larger than the bill draw that card's month as 0, never negative.
- [ ] An offset on one card or month leaves every other card and month unchanged.
- [ ] Deleting a card removes its offsets; other cards' offsets remain.
- [ ] A signed-out visitor or a non-owner gets no offset data from any route.
- [ ] The public site shows nothing about offsets.

## 7. Human-only items

- Merging the pull request.
- Checking the look of the offsets list on a phone (375 px) and in dark mode.

## 8. Notes for the agent (optional)

- Interview in short mode. Inferred, not said: the note's length limit, the amount limits (follow the spending amounts: up to 1,000,000,000, at most two decimals, above zero), Cash allowed as a source, and how offsets combine with the existing subtraction of subscriptions paid by a card (subtract both, floor at zero).
- Follow the spending cards and spending amounts pattern (`SpendingArea.tsx`, `useSpending`, `spendingFigures.ts`, `chargeCents`).
- Single owner; decide scale the simple way.
