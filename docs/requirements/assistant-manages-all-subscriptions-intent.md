# Intent: The Overview assistant handles everything in Subscriptions

- **Slug:** `assistant-manages-all-subscriptions`
- **Owner:** Keith (the site owner)
- **Status:** ready

## 1. Goal

The Overview assistant should be able to help with all of the admin panel's Subscriptions section, not only the subscriptions themselves. It should add, change and delete subscription tags (and set or clear a subscription's tag), spending cards, the monthly income, the monthly spending amounts and the friend repayments, and it should answer the owner's questions about what is stored there. The owner can then manage their money tracking from one chat line instead of moving through each area by hand.

## 2. Business context

### 2.1 The problem today

The assistant can add, change and delete a subscription and set how it is paid. Everything else in the section has to be entered by hand: tags, cards, income, spending amounts and repayments. The assistant also cannot answer a question about the stored figures ("what do I spend a month?", "what renews this week?"). The owner has to open the section and read or work it out themselves.

### 2.2 Why now, and what success looks like

The Subscriptions section is now complete: tags, cards, income, spending, payment and repayments all exist. The assistant is the one part that lags behind it. Success means the owner types one sentence for any of those items and gets a proposal they can approve, or a correct answer worked out from their own stored figures, without opening the section.

### 2.3 Users and their situation

The owner alone, in the admin panel's Overview, a few times a week when a bill arrives, a friend pays back or a subscription changes. No visitor of the public site is affected.

### 2.4 Business rules

- The assistant may propose to add, change or delete a subscription tag, and to set, replace or clear a subscription's one tag.
- The assistant may propose to add, rename or delete a spending card. A card's currency is set when the card is added and never changed, as today. "Cash" is never a card.
- The assistant may propose to set the monthly income.
- The assistant may propose to record or change a card's or Cash's spending amount for a month.
- The assistant may propose to add, change or delete a friend repayment. This overrides the earlier ruling in `spending-friend-offsets-intent.md` that the assistant never reads or writes repayments. [human: this intent]
- Read: the assistant answers questions about the stored subscriptions, tags, cards, income, spending amounts, payments and repayments. The model only works out what is being asked. The server reads the stored data and writes the answer, so no stored name, price, amount or id is sent to Anthropic. [human: this intent]
- When the owner records a spending amount or a repayment without naming the month, the assistant fills in the current Singapore month and marks it "Suggested" on the proposal.
- When the owner names no currency (for a subscription, a card or the income), the assistant uses SGD and marks it "Suggested". This replaces the current question about a missing currency when a subscription is added. [human: this intent]
- Every change is a proposal the owner approves. Nothing is saved without Approve, and a delete also needs a separate confirmation.
- Before a card or a tag is deleted, its proposal names what goes with it: a card's monthly amounts, repayments and payment links, or a tag's links to subscriptions.
- A proposal whose values a section cannot hold (an amount out of range, a card of another currency for a subscription, a duplicate name) is shown marked and cannot be approved, as subscription proposals already are.
- Amended 2027-01-02: a value may be worked out from the owner's words and is then marked with those words; this replaces the exact-words rule (`assistant-understands-free-wording-intent.md` §4).

### 2.5 What happens when it goes wrong

A wrong proposal approved by mistake could change the owner's figures or remove a card along with its history. A wrong answer could mislead the owner about their budget. Must never happen: something saved without Approve, a card's or tag's dependent records removed without the proposal saying so first, the owner's stored figures sent to an outside service, or anything about subscriptions appearing on the public site.

## 3. Non-goals

- No new section, chart or screen in Subscriptions. The assistant saves through the routes that already exist.
- No currency conversion and no exchange rates.
- No assistant action beyond Subscriptions in this goal (other sections are unchanged).
- No storing of the assistant chat. It stays in the open page, as today.
- No publishing, and no change to Publish.
- No answer written by the model from stored data. Answers come from the server's own reading of the data.

## 4. Pre-approved decisions

| Kind | What is approved | Why it is needed, and what it changes | Alternatives ruled out, and why | Cost or risk accepted |
| --- | --- | --- | --- | --- |
| New dependency | None | | | |
| New environment variable | None | | | |
| External service or provider | None new. The existing Overview assistant call to Anthropic carries the owner's typed instruction, as it already does | The model works out which action or question the owner means | Sending the stored figures to Anthropic so the model can answer freely (the owner chose to answer on the server) | Only the owner's own typed words leave the site |
| Data store, sign-in or hosting change | None | | | |
| Other choice the agent would otherwise guess | SGD as the default currency when none is named, and the current Singapore month as the default month for a spending amount or repayment, each marked "Suggested" | Fewer questions for common entries | Asking every time (the owner chose the defaults) | A wrong default is visible on the proposal before Approve |

## 5. Hard constraints

- Nothing in Subscriptions is saved, changed or deleted by the assistant without the owner's Approve, and a delete without a separate confirmation.
- A card or tag delete proposal names its dependent records (a card's monthly amounts, repayments and payment links; a tag's subscription links) before Approve.
- No stored subscription, tag, card, income, spending amount, payment or repayment value (name, price, amount or id) is sent to Anthropic or any other outside service. Only the owner's typed instruction, and the earlier turns' typed and model-written texts already allowed, are sent.
- A read answer is built on the server from the data it reads fresh for that request.
- Every read and write goes through the existing owner-only routes. The owner check runs before the body or any database call. The assistant route itself writes nothing.
- A card's currency is never changed after the card is added.
- Nothing about subscriptions is published, tracked by Publish, or shown on any public page, feed or sitemap.
- Assistant changes that do not mention a subscription's tag or payment leave that tag and payment as they are.

## 6. Definition of done

- [ ] Asking the assistant to add a tag "Streaming", rename it, and delete it each shows a proposal. Approve saves it, and the Subscriptions section shows the change after a reload.
- [ ] Asking the assistant to tag a subscription "Streaming", or to clear its tag, shows the old and new tag. Approve saves it, and the subscription's price and payment are unchanged.
- [ ] Asking the assistant to add a card "Visa" in SGD, rename it, and delete it each shows a proposal. The delete proposal names that the card's amounts, repayments and payment links go with it, and nothing is deleted before the separate confirmation.
- [ ] Asking the assistant to add a card with no currency shows SGD marked "Suggested".
- [ ] Asking the assistant to set the monthly income to 5000 SGD shows the old and new income and saves it after Approve.
- [ ] Asking "Visa spent 420 in November" shows a spending proposal for Visa, November, 420 and saves it after Approve. The same request without a month shows the current Singapore month marked "Suggested".
- [ ] Asking the assistant to record, change and delete a friend repayment each shows a proposal and saves after Approve (a delete after confirmation).
- [ ] Asking "what do I spend a month on subscriptions?" answers the monthly total per currency, matching the Subscriptions section's totals.
- [ ] Asking "what renews this week?" lists the subscriptions whose next renewal is within the next 7 Singapore days, matching the section's "Coming up soon".
- [ ] Asking "what did Visa spend in November?" answers the stored amount, or says none is recorded.
- [ ] During every request above, no stored subscription, card, tag, amount or repayment value appears in the request sent to Anthropic.
- [ ] Rejecting any proposal saves nothing.
- [ ] A signed-out visitor or a non-owner gets nothing from the assistant route, and the public site shows nothing about subscriptions.

## 7. Human-only items

- Merging the pull request.
- Trying the assistant in the SIT panel with the real Anthropic key (the test run uses the stand-in).
- Checking the new proposal cards on a phone (375 px) and in dark mode.

## 8. Notes for the agent (optional)

- Interviewed in short mode. Inferred, not said: the exact set of read questions (monthly totals, renewals coming up, a card's month, income, a month's budget left over, lists of tags, cards and repayments). Follow the shapes the section already computes (`subscriptionTotals.ts`, `subscriptionRenewal.ts`, `spendingFigures.ts`, `spendingOffsets.ts`) so answers match the screen.
- The owner did not pick "never mix currencies" as a hard rule. The standing rules already never add or convert currencies, so answers give one figure per currency, and this goal does not change that.
- Precedent: the subscriptions section of the assistant (`assistantSectionSubscriptions.ts`, `assistantSubscriptionPayment.ts`), the question turn (`assistantQuestion.ts`) and the "Suggested" mark (`assistantSuggest.ts`). Reuse the list section kit where it fits.
- The goal is large. Split it into slices the owner can act out one by one (for example: tags, cards, income and spending, repayments, read answers).
- Single owner. Decide scale the simple way.
