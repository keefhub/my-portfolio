# The Overview assistant handles everything in Subscriptions: decomposition

- **Intent:** `docs/requirements/assistant-manages-all-subscriptions-intent.md`
- **Date:** 2026-12-18

## Restatement

The Overview assistant proposes (and the owner approves) changes to subscription tags, a subscription's tag, spending cards, the monthly income, monthly spending amounts and friend repayments, and answers questions about the stored Subscriptions data from the server's own reading, with no stored value sent to Anthropic (intent §1).

## Impact analysis

### Touched modules

| Path | read / write | Why |
| --- | --- | --- |
| `src/lib/admin/assistantSectionSubscriptions.ts`, `assistantSubscriptionPayment.ts`, `assistantSubscriptionStore.ts` | write | Precedent for the subscriptions section; the missing-currency question becomes an SGD default marked "Suggested" |
| `src/lib/admin/assistantFamilies.ts`, `assistantFamily.ts`, `assistant.ts` (`MESSAGE_REASONS`) | write | New reply families / kinds for tag, card, income, spending, repayment proposals and read answers |
| `src/lib/admin/assistantSuggest.ts` (`SUGGEST_FIELDS`) | write | New subjects: default currency SGD and default Singapore month marked "Suggested" |
| `src/lib/admin/assistantQuestion.ts`, `assistantReader.ts`, `assistantParse.ts`, `assistantClient.ts` | write | Which-one questions (card, tag, repayment), parsing of the new kinds, browser guards |
| `src/lib/server/assistantStore.ts`, `assistantBoard.ts` | write | Fresh server reads of tags, cards, income, amounts, payments, repayments; server-built answers |
| `src/lib/server/answer.ts` | write | Model instruction text names the new kinds; it still receives only typed words |
| `src/lib/admin/subscriptionTotals.ts`, `subscriptionRenewal.ts`, `spendingFigures.ts`, `spendingOffsets.ts`, `subscriptionTags.ts`, `subscriptionIncome.ts`, `spending.ts`, `moneyAmount.ts` | read | The rules the proposals check and the answers reuse so they match the screen |
| `src/app/components/admin/AssistantCardParts.tsx` and the assistant card/approve components | write | Proposal cards, "Suggested" marks, delete lists of dependents, marked unapprovable rows |
| `src/app/api/admin/assistant/route.ts` | write | Replies carry the new proposals and answers; still writes nothing |
| `src/app/api/admin/subscriptions/{tags,income,cards,spending,spending-offsets,payment}/route.ts` | read | Approve saves through these existing routes; unchanged |
| `CLAUDE.md` (assistant paragraph, routes row), `docs/features/OVERVIEW.md` | write | Amend the "assistant never reads or writes repayments" ruling and the missing-currency question |

### New surface

No new table, route, migration, dependency or setting. New: assistant proposal kinds (tag add/edit/delete, tag set/clear, card add/rename/delete, income set, spending set, repayment add/edit/delete), a read-answer reply kind built on the server, the "Suggested" subjects for currency and month, and e2e specs. Nothing about the assistant chat is persisted today and nothing is added.

### Migration risk

None. No stored data changes shape. Delete proposals for a card or tag use the existing `on delete cascade`; the proposal must name what goes with it before Approve.

### What already covers part of this

`assistant-manages-subscriptions`, `assistant-sets-subscription-payment` and `assistant-suggests-note-and-subscription-fields` give the subscriptions section, the payment match, the question turn and the "Suggested" mark. The routes, stores and screen figures for tags, cards, income, spending and repayments are built (`manage-subscription-tags`, `tag-a-subscription`, `set-monthly-income`, `manage-spending-cards`, `record-monthly-spending`, `record-friend-repayments`).

## Slices

| Slug | Title | User goal | Intent lines served | Scenarios (est.) | Depends on | Needs (intent §4) |
| --- | --- | --- | --- | --- | --- | --- |
| `assistant-manages-subscription-tags` | Assistant manages tags and a subscription's tag | Add, rename, delete a tag and set or clear a subscription's tag from the chat | §2.4 tag rules, delete names tag links, unapprovable duplicates; §5 tag/payment left alone, approve-only, no stored value to Anthropic; §6 lines 1, 2, 12, 13 | 8 | none | None |
| `assistant-manages-spending-cards` | Assistant manages spending cards and defaults currency to SGD | Add, rename, delete a card; a missing currency becomes SGD marked "Suggested" (subscriptions too) | §2.4 card rules, SGD default, delete names amounts, repayments and payment links; §5 currency never changed; §6 lines 3, 4, 12 | 8 | tags (shared family and proposal shape) | Default SGD (approved) |
| `assistant-records-income-and-spending` | Assistant sets income and records monthly spending | Set income; record or change a card's or Cash's amount for a month, month defaulting to current Singapore month | §2.4 income, spending, month default, out-of-range marked; §6 lines 5, 6, 12 | 8 | cards | Default SGD and month (approved) |
| `assistant-manages-friend-repayments` | Assistant records friend repayments | Add, change, delete a repayment from the chat | §2.4 repayments (overrides earlier ruling); §5 delete confirmation; §6 lines 7, 12 | 6 | income-and-spending (month default), cards | Default month (approved) |
| `assistant-answers-subscription-questions` | Assistant answers questions about stored Subscriptions data | Ask about monthly totals, renewals this week, a card's month, income, tags, cards, repayments and get a server-built answer | §2.4 read rule; §3 no model-written answer; §5 fresh server read; §6 lines 8, 9, 10, 11, 13 | 8 | none (tags, cards and repayments lists in answers are covered by their slices' stores, read only) | None |

## Run order

| # | Slug | Why here | Status |
| --- | --- | --- | --- |
| 1 | `assistant-manages-subscription-tags` | First: carries the new reply family, proposal card and delete-with-dependents pattern the later slices reuse | written |
| 2 | `assistant-manages-spending-cards` | Cards must exist for spending and repayments to name; carries the SGD default and amends the missing-currency question | written |
| 3 | `assistant-records-income-and-spending` | Needs cards to record against; carries the month default | story written |
| 4 | `assistant-manages-friend-repayments` | Reuses the card match and the month default; amends the repayments ruling | story written |
| 5 | `assistant-answers-subscription-questions` | Last: reads everything the earlier slices write, and the server-built answer reuses the screen's figure modules | story written |

## Coverage of the intent

| Intent line (§5 constraint or §6 definition of done) | Slice(s) |
| --- | --- |
| §5 Nothing saved without Approve; delete needs separate confirmation | slices 1–4 |
| §5 Card or tag delete names dependent records | slices 1, 2 |
| §5 No stored value sent to Anthropic | slices 1–5 |
| §5 Read answer built on the server from fresh data | slice 5 |
| §5 Existing owner-only routes, owner check first, assistant route writes nothing | slices 1–5 |
| §5 Card currency never changed | slice 2 |
| §5 Nothing published or public | slices 1–5 |
| §5 Changes not mentioning tag or payment leave them | slice 1 (and slice 2 for the subscription currency default) |
| §6 tag add/rename/delete | slice 1 |
| §6 tag or clear a subscription's tag, price and payment unchanged | slice 1 |
| §6 card add/rename/delete, delete names dependents | slice 2 |
| §6 card with no currency shows SGD Suggested | slice 2 |
| §6 income old and new, saved after Approve | slice 3 |
| §6 "Visa spent 420 in November", month Suggested when absent | slice 3 |
| §6 repayment record, change, delete | slice 4 |
| §6 monthly total per currency answer | slice 5 |
| §6 renews this week answer | slice 5 |
| §6 card's month answer or none recorded | slice 5 |
| §6 no stored value in the Anthropic request | slices 1–5 (each slice's e2e checks its own request) |
| §6 Rejecting saves nothing | slices 1–4 |
| §6 Signed-out or non-owner gets nothing; public site shows nothing | slice 5 (route unchanged and checked on every new reply) |

## Decisions

1. [auto] Number of slices: five, one per area the owner can act out, with reads last. Why: each is a screen-level behaviour and stays under the six-slice limit.
2. [auto] The SGD default for a subscription's missing currency lands in the cards slice, the first to need it: it replaces the current question. Why: it has to be one change in one place, and it is the first slice where a currency is defaulted.
3. [auto] The month default (current Singapore month, via `src/lib/admin/singaporeDay.ts`) lands in the income-and-spending slice and repayments reuse it. Why: first user.
4. [auto] Income and spending are one slice. Why: both are amounts under one money rule (`moneyAmount.ts`) and one slice of the proposal card.
5. [auto] Read answers cover totals per currency, renewals within 7 Singapore days, a card's month, income, a month's left over, and lists of tags, cards and repayments, using the section's own figure modules. Why: intent §8; matches the screen.
6. [auto] The model only classifies the instruction into an action or question kind and its typed fields; the server finds the entry and writes the answer text. Why: intent §3 and §5.
7. [auto] A card or tag named in an instruction is found on the server; more than one match becomes the existing server-built which-one question. Why: reuses `assistantQuestion.ts`.
8. [auto] Read answers (slice 5) are independent of the proposal slices and stay last for ordering only. Why: simplest run order.
9. [human: intent §2.4] The assistant may read and write repayments, overriding `spending-friend-offsets-intent.md`.
10. [human: intent §2.4] SGD and the current Singapore month are defaults marked "Suggested"; the missing-currency question for subscriptions goes away.
11. [human: intent §3] Answers are never written by the model from stored data.

## Human-only

- Merging the pull request.
- Trying the assistant in the SIT panel with the real Anthropic key (the test run uses the stand-in).
- Checking the new proposal cards on a phone (375 px) and in dark mode.

## Rejected splits

- One slice per route (tags, cards, income, spending, payment, repayments): six or more slices of near-identical shape; income and spending merged, and payment is already built.
- A "shared proposal kit" foundation slice: a layer-only slice nobody could act out; the kit comes with the first slice.
- Read answers split per question: they share one reply kind and one server reader.

## Open findings

None.

## Open findings

Non-blocking notes from the story review (`.run-logs/assistant-manages-all-subscriptions/reports/story-review-goal-a1.json`), left for the spec writers:

- Cards, income-and-spending and repayments slices: the owner-only and nothing-published constraint is an assumption, not a scenario.
- Cards slice: the SGD default is limited to adds (a change keeps the stored currency).
- Answers slice: a month's left-over answer is promised but no scenario asserts it.
- Cards slice: Assumption 1 calls the tags slice's spec missing; it is only a dependency.
