# Assistant Answers Subscription Questions — Feature Specification

> Story: [story.md](story.md). Impact: [impact.md](impact.md). Design: docs/requirements/assistant-manages-all-subscriptions-design.md (slice `assistant-answers-subscription-questions`).
> Version 2 · 2026-12-18

## 1. Scenarios

The story's Gherkin scenarios are the acceptance criteria. They are not copied here; each is named and given the test rows that prove it.

| Scenario (story.md) | Test rows |
| --- | --- |
| Owner asks what they spend a month on subscriptions | E2E-01, E2E-15, E2E-17, E2E-19 |
| Owner asks what renews this week | E2E-02, E2E-03 |
| Owner asks what a card spent in a month | E2E-04, E2E-06 |
| Owner asks about a month with no amount recorded | E2E-05 |
| Owner asks for the income and for a list of tags, cards or repayments | E2E-07, E2E-08, E2E-11, E2E-16 |
| Owner asks about a card name that fits more than one card | E2E-09, E2E-10 |
| Owner asks and the stored data cannot be read | E2E-12 |
| Stored values never reach the outside answer service | E2E-13, E2E-18 |
| Someone who is not the owner asks the assistant a question | E2E-14 |

## 2. Decisions

- D1 — The model only classifies: one new model kind `sub-question` names which of eight questions is meant and copies the typed card and month words; the server finds the data fresh and writes every word of the answer. No stored name, figure or id is ever sent to the answer service. [human: intent §2.4]
- D2 — Nothing is saved, published or changed by an answer; an answer shows in the open chat only and has no Approve. [human: intent §3]
- D3 — Currencies are never added or converted: one figure per currency, a card's amount in the card's own currency, Cash's in `cashCurrency(income)` (SGD with no income). [human: intent §8]
- D4 — The eight questions are the fixed set `QuestionKind`: `monthly-total`, `renewals`, `card-month`, `income`, `left-over`, `tags`, `cards`, `repayments`. A reply whose `question` is anything else is the unclear message. Free-form analysis stays deferred (story). [auto]
- D5 — One family, `answerFamily` in `src/lib/admin/assistantAnswers.ts`, claims the kind `sub-question`; it is added to `ASSISTANT_FAMILIES`. The route, the store and the browser's reply checks need no change, because an answer is a plain message with the new reason `answer`, added to `MESSAGE_REASONS` and not to `QUESTION_REASONS`. [auto]
- D6 — Every figure comes from the screen's own modules, never a second calculation: `monthlyTotals` (totals), `nextRenewal`, `isComingUp`, `renewalDateText` (renewals, on the server's Singapore day `ctx.today`), `buildMonthPie` with the payments and repayments it already takes (left over), `amountText` (every amount) and `sortTags` (tag order). The design's B6 pins this. [auto]
- D7 — A card or Cash is found with `matchSource`; several matches go through `pickFrom` as the existing which-one question (`which("card", labels, true)`), so the owner's reply ("Daily") is read on the server by the existing replay and no request goes to the answer service for it; none is the not-found message (`notFoundText("card", words)`); a card question that names no card is the `ask` of `sourceQuestion`. [auto]
- D8 — A month the owner leaves out is the current Singapore month (`currentSpendingMonth(ctx.today)`), and the answer always names the month it used with `monthText`. A month word is read by `monthOfWords`; a month the model copied that the owner did not type (`monthWordTyped`), or one outside January 2000 to December 2100 (`spendingMonthReason`), is the unclear message. [auto]
- D9 — A month with no recorded amount is "No amount is recorded for <card> in <month>.", never zero. A recorded amount of 0 is an amount and reads "USD 0.00". [auto]
- D10 — A typed word counts only if the instruction holds it: `source` by `typedChecks(...).target`, `month` by `monthWordTyped`. A failed typed check, a bad parse or a cut-off reply is the unclear message (`cutOffKinds` is empty). The question does not need a source or month for the other six kinds; if the model supplies one they are checked and then ignored. [auto]
- D11 — An unreadable store: any failed read while the answer is built (`readMoneyData`, `readSpendingAmounts`) is caught in the family and answered with `ANSWER_TEXTS.unavailable` (reason `unclear`) and no figure, never zero. A refused or unreachable answer service stays the existing 503 and "The assistant is not available right now. Nothing was changed." [auto]
- D12 — An answer is at most 1,500 characters (the browser's message limit): a list that would pass it ends with " and N more." where N counts the items left out, the cut is made on whole items and the 1,500 characters include the suffix; items are joined with "; " (renewals, repayments) or ", " (tags, cards), and the suffix replaces the final full stop, e.g. `Repayments: A, Visa, November 2026: USD 1.00; B, Visa, November 2026: USD 2.00 and 38 more.` [auto]
- D13 — The left-over answer takes its row or note from `buildMonthPie`: the `left-over` row when it exists, else the over-income note, else the income-not-set note, else "Nothing is left over in <month>." It never invents a figure and names the pie's currency (the income's). [auto]
- D14 — `assistantMoneyData.ts` is not changed: `subscriptionsOfTag` already counts a tag's subscriptions, so the design's listing of it under Changes needs no new look-up. [auto]
- D15 — The `cannot` sentence of `ASSISTANT_MESSAGES` gains the clause that the assistant answers questions about the subscriptions, tags, cards, income and repayments, edited in place; the literal in the eleven e2e specs that hold the old sentence changes with it (and the clause "totalling subscriptions or advising on renewals" leaves the model's `cannot` list in `answer.ts`). [auto]
- D16 — Older design rules widen only by naming the exact file in the rule's own text: where an older design's allow-list or word list now fails for `src/lib/admin/assistantAnswers.ts` (the words `spending`, `repayment`, `spendingOffset`, `subscriptionTag`, or a path-contains-`assistant` exclusion), that rule and its spec test name `assistantAnswers.ts` (and `answer.ts` for its instruction text only). No `###` slice heading, `Adds:` or `Changes:` list is added to any older design. Only the rules that actually fail are widened. [auto]
- D17 — Generic shared files (`assistantFamilies.ts`, `assistant.ts`, `assistantClient.ts`, `assistantStore.ts`) name no section or question: the only addition to them is the family, the reason `answer` and the `cannot` clause. All question words live in `assistantAnswers.ts`. [auto]
- D18 — The panel needs no new component: `AssistantChat.tsx` already shows a message as the assistant's text, and the Overview's intro line is unchanged. [auto]
- D19 — Taxonomy sweep (story assumption 11). Empty state: E2E-03, E2E-08. Boundaries: 7 days in, 8 out (E2E-02); a recorded 0 (E2E-05); the 1,500-character cap (E2E-16). Invalid input and duplicates: E2E-10. Failure: E2E-12. Permissions and stored details: E2E-13, E2E-14. Time: the Singapore day (E2E-02, E2E-06). Phone width and dark mode: E2E-17 (manual). Two tabs and persistence failure: not applicable, answers read fresh and write nothing. [auto]

## 3. Contract

### Data

```ts
// src/lib/admin/assistantAnswers.ts (client-safe; relative imports only; no server-only, react, fetch, process.env or console)
export const QUESTION_KINDS = ["monthly-total", "renewals", "card-month", "income", "left-over", "tags", "cards", "repayments"] as const;
export type QuestionKind = (typeof QUESTION_KINDS)[number];
export type AnswerReply = { kind: "message"; reason: "answer" | "unclear" | "ask" | "ambiguous" | "not-found"; text: string };
export const SUBSCRIPTION_QUESTIONS: { [Q in QuestionKind]: (data: MoneyData, args: QuestionArgs) => string | Promise<string> };
export const ANSWER_TEXTS: { unclear: string; unavailable: string };
export const answerFamily: ReplyFamily<AnswerReply>; // kinds ["sub-question"], cutOffKinds []
```

`QuestionArgs` is private to the module: the resolved card or Cash (`Source`), the month (`YYYY-MM`), the month's recorded amounts and `ctx.today`. The family reads `ctx.readMoneyData()` once per answer and `ctx.readSpendingAmounts(year)` only for `card-month` and `left-over`.

Wire, model to server: `{"kind":"sub-question","question":"monthly-total"|"renewals"|"card-month"|"income"|"left-over"|"tags"|"cards"|"repayments","source":string|null,"month":string|null}`. Server to browser: the existing `message` reply with `reason: "answer"`. No new reply kind, route, table, migration, setting or dependency (design B4).

### Routes

None new. The existing `POST /api/admin/assistant/` answers the new kind; its owner check still runs first (401 signed out, 403 another user) before the body or any database call.

### Visible text

An answer is one line. `<month>` is `monthText` ("November 2026"); amounts are `amountText` ("USD 420.00", "SGD 3,000.00").

| Question | Text |
| --- | --- |
| `monthly-total` | `Monthly total: SGD 20.00, USD 5.50.` (the `text` of each `monthlyTotals` entry, in its order); none stored: `No subscriptions are stored.` |
| `renewals` | `Coming up soon: Netflix (Renews 14 Dec 2026); Spotify (Renews 19 Dec 2026).` (subscriptions with `isComingUp(next, today)`, by renewal day then name ignoring capitals, `renewalDateText(next)` inside the brackets); none: `Nothing renews in the next 7 days.` |
| `card-month`, recorded | `Visa, November 2026: USD 420.00.` |
| `card-month`, none | `No amount is recorded for Visa in October 2026.` |
| `income` | `Monthly income: SGD 3,000.00.`; none: `No monthly income is set.` |
| `left-over`, row | `Left over in December 2026: SGD 2,500.00.` |
| `left-over`, over | `December 2026: Spending is SGD 400.00 over your income.` (the over-income note of `noteText`, then a full stop) |
| `left-over`, no income | `December 2026: Income is not set.` |
| `left-over`, exactly spent | `Nothing is left over in December 2026.` |
| `tags` | `Tags: Streaming (2), Work (0).` (`sortTags`, the count is `subscriptionsOfTag`); none: `No tags are stored.` |
| `cards` | `Cards: Visa (USD), Amex (SGD).` (the cards' own order); none: `No cards are stored.` |
| `repayments` | `Repayments: Alex, Visa, November 2026: USD 80.00; Sam, Cash, December 2026: SGD 15.00.` (stored order; a Cash repayment is in `cashCurrency(income)`); none: `No repayments are stored.` |
| which card | `Which card do you mean: "Visa Travel" or "Visa Daily"? Nothing was changed.` (reason `ambiguous`, `which("card", labels, true)`) |
| no card named | `What is the card (Visa, Amex or Cash) of this spending question?` (reason `ask`, `sourceQuestion("spending question", null, cards)`) |
| card not found | `No card matching "Amex" was found. Nothing was changed.` (reason `not-found`) |
| `ANSWER_TEXTS.unclear` | `The assistant could not answer that. Nothing was changed. Try rewording it.` |
| `ANSWER_TEXTS.unavailable` | `The answer is not available right now. Nothing was changed.` |
| `ASSISTANT_MESSAGES.cannot` | The existing sentence with its ending `, and add, change or delete a friend repayment.` replaced by `, add, change or delete a friend repayment, and answer questions about the subscriptions, tags, cards, income and repayments.` |

### Shared pieces

Reused, never rewritten: `monthlyTotals` (`subscriptionTotals.ts`), `nextRenewal`, `isComingUp`, `renewalDateText` (`subscriptionRenewal.ts`), `buildMonthPie`, `noteText` (`spendingFigures.ts`), `amountText`, `MONTH_NAMES` (`subscriptions.ts`), `sortTags` (`subscriptionTags.ts`), `subscriptionsOfTag`, `MoneyData` (`assistantMoneyData.ts`), `matchSource`, `sourceQuestion` (`assistantMoneySource.ts`), `monthOfWords`, `monthWordTyped`, `monthText` (`assistantMonth.ts`), `pickFrom`, `missingQuestion` (`assistantQuestion.ts`), `findTarget`, `notFoundText`, `readGuarded`, `typedChecks`, `message` (`assistantReader.ts`), `which`, `joinWith` (`assistantText.ts`), `currentSpendingMonth`, `cashCurrency`, `spendingMonthReason` (`spending.ts`), `offsetCents` is taken only through `buildMonthPie`. The income is handed to `buildMonthPie` through `plainIncomeOf({ state: "set", income })` of `spendingFigures.ts` or as `{ state: "not-set" }`, so the module writes no dollars-to-cents arithmetic of its own for it. A card's or Cash's recorded amount for `card-month` is shown through `amountText`, and no line of `assistantAnswers.ts` contains `amount * 100`; if a dollars-to-cents step is unavoidable it is one local helper `toCents(recorded)` using `Math.round(recorded * 100)`. `card-month` answers the recorded amount itself, not the Monthly budget pie's reduced figure (which takes paid subscriptions and repayments off); only `left-over` follows the pie. `noteText` is declared in `budgetSlices.ts` and re-exported by `spendingFigures.ts`; either import path works.

New and shared with later code: `answerFamily`, `SUBSCRIPTION_QUESTIONS`, `QuestionKind` in `src/lib/admin/assistantAnswers.ts` (design B7); the reason `answer` in `MESSAGE_REASONS`.

### Must not

No new route, table, migration, setting, dependency, chart or screen; no write, publish or saved version; no stored name, price, amount or id in the request to the answer service (design B3: `answer.ts` imports no `subscription`, `spending`, `income`, `assistantBoard`, `assistantMoney` or `assistantAnswers` module and holds none of `readMoneyData`, `readSpendingAmounts`, `MoneyData`, `SUBSCRIPTION_QUESTIONS`); no `price * 100`, `/ 12`, `offset.amount` or `amount * 100` in `assistantAnswers.ts` (B6); no sum or conversion across currencies; no `@/lib/server/` import in the client-safe module.

## 4. Test rows

Fixtures: the stand-in clock gives Singapore today 2026-12-12 (`taskTimeNow` of the stand-in database file); data is stored through the existing owner-only routes; the model's reply is the stand-in `assistant-reply` marker; each row asks through `POST /api/admin/assistant/` as the owner unless it says "in the chat".

| ID | Scenario | Method | Start | Action | Expected |
| --- | --- | --- | --- | --- | --- |
| E2E-01 | Owner asks what they spend a month on subscriptions | e2e | Subscriptions: "A" SGD 10.00 monthly, "B" SGD 120.00 yearly, "C" USD 5.50 monthly; reply `{"kind":"sub-question","question":"monthly-total","source":null,"month":null}` | "what do I spend a month on subscriptions?" | 200, a message with reason `answer` and text `Monthly total: SGD 20.00, USD 5.50.` equal to the `text` values of `monthlyTotals` of the stored list joined by ", "; the stored list is unchanged |
| E2E-02 | Owner asks what renews this week | e2e | Monthly subscriptions "Today" day 12, "Edge" day 19, "Late" day 20 and "Far" day 21 (today is 2026-12-12) and a yearly "Year" on 24 Dec | "what renews this week?" with reply `question: "renewals"` | text `Coming up soon: Today (Renews 12 Dec 2026); Edge (Renews 19 Dec 2026).`; "Late" (8 days), "Far" and "Year" are absent |
| E2E-03 | Owner asks what renews this week | e2e | (a) Only "Far" day 21 stored; (b) no subscription stored | "what renews this week?" for each | (a) and (b) both `Nothing renews in the next 7 days.` |
| E2E-04 | Owner asks what a card spent in a month | e2e | Card "Visa" USD; USD 420 recorded for 2026-11; reply `{"kind":"sub-question","question":"card-month","source":"Visa","month":"November"}` | "what did Visa spend in November?" | `Visa, November 2026: USD 420.00.` |
| E2E-05 | Owner asks about a month with no amount recorded | e2e | Card "Visa" USD with only November recorded, and a second card "Zero" with 0 recorded for 2026-10 | "what did Visa spend in October?" then "what did Zero spend in October?" | `No amount is recorded for Visa in October 2026.` (no "0.00" in it); then `Zero, October 2026: USD 0.00.` |
| E2E-06 | Owner asks what a card spent in a month | e2e | Income EUR 2,000; Cash EUR 15 for 2026-12 and card "Visa" USD 40 for 2026-12 | "what did I spend in cash?" with `source: "Cash"`, `month: null`; then "what did Visa spend?" with `source: "Visa"` | `Cash, December 2026: EUR 15.00.`; `Visa, December 2026: USD 40.00.` |
| E2E-07 | Owner asks for the income and for a list of tags, cards or repayments | e2e | Income SGD 3,000; tags "Work" (0 subscriptions) and "Streaming" (2 subscriptions); cards "Visa" USD and "Amex" SGD; repayments Alex USD 80 on Visa for 2026-11 and Sam 15 on Cash for 2026-12 | One question each: income, tags, cards, repayments | `Monthly income: SGD 3,000.00.`; `Tags: Streaming (2), Work (0).`; `Cards: Visa (USD), Amex (SGD).` (the stored order of the cards list); `Repayments: Alex, Visa, November 2026: USD 80.00; Sam, Cash, December 2026: SGD 15.00.`; stored data unchanged |
| E2E-08 | Owner asks for the income and for a list of tags, cards or repayments | e2e | Nothing stored | The five questions `monthly-total`, `income`, `tags`, `cards`, `repayments` | `No subscriptions are stored.`, `No monthly income is set.`, `No tags are stored.`, `No cards are stored.`, `No repayments are stored.` |
| E2E-09 | Owner asks about a card name that fits more than one card | e2e | Cards "Visa Travel" and "Visa Daily" (USD); USD 50 recorded for "Visa Daily" in 2026-11; reply names `source: "Visa"`, `month: "November"` | "what did Visa spend in November?"; then, with the earlier turn, "Daily" | First: reason `ambiguous`, text `Which card do you mean: "Visa Travel" or "Visa Daily"? Nothing was changed.` (the two names in the cards list's own order); then reason `answer`, `Visa Daily, November 2026: USD 50.00.`; the second request reaches the answer service zero times |
| E2E-10 | Owner asks about a card name that fits more than one card | e2e | Cards "Visa" USD and "Amex" SGD | (a) `source: null`; (b) `source: "Mastercard"` typed; (c) `source: "Amex"` where the instruction never says Amex; (d) `question: "total-everything"` | (a) reason `ask`, `What is the card (Visa, Amex or Cash) of this spending question?`; (b) reason `not-found`, `No card matching "Mastercard" was found. Nothing was changed.`; (c) and (d) reason `unclear`, `The assistant could not answer that. Nothing was changed. Try rewording it.` |
| E2E-11 | Owner asks for the income and for a list of tags, cards or repayments | e2e | Income SGD 3,000; subscription "S" SGD 20.00 monthly paid by card "Visa" (SGD); Visa SGD 500 recorded for 2026-12 | "what is left over this month?" with `question: "left-over"`; then income set to SGD 100; then income removed | `Left over in December 2026: SGD 2,500.00.` (equal to the Left over row of the Monthly budget pie); `December 2026: Spending is SGD 400.00 over your income.`; `December 2026: Income is not set.` |
| E2E-12 | Owner asks and the stored data cannot be read | e2e | Subscriptions stored; the stand-in database file has `spendingUnreachable: true` | "what do I spend a month on subscriptions?" | 200, reason `unclear`, `The answer is not available right now. Nothing was changed.`; no "0.00" and no total; with the flag removed the next ask answers normally |
| E2E-13 | Stored values never reach the outside answer service | e2e | Stored: subscription "Zq-Sub" SGD 77.77, tag "Zq-Tag", card "Zq-Card" SGD with 4,321 recorded for 2026-11, income SGD 9,876, repayment note "Zq-Note" 55; `received.jsonl` cleared | Ask the eight questions one after another in one chat (each next request carrying the earlier turns) | Every recorded request body holds the typed instructions and the earlier typed and model-written texts and none of the stored ids (the test reads the subscription, tag, card and repayment ids back from the owner-only list routes and checks none appears in any body) and none of `Zq-Sub`, `77.77`, `Zq-Tag`, `Zq-Card`, `4,321`, `4321`, `9,876`, `9876`, `Zq-Note`, nor any stored id |
| E2E-14 | Someone who is not the owner asks the assistant a question | e2e | `[guard]` (the test title carries it: the owner check already exists). Subscriptions stored; `received.jsonl` cleared | The question with no cookie, then with a session of another email | 401 then 403; no figure in either body; zero requests recorded |
| E2E-15 | Owner asks what they spend a month on subscriptions | e2e | Signed in on the panel's Overview with subscriptions in SGD and USD | Type "what do I spend a month on subscriptions?" in the assistant | The log shows `Monthly total: …` as the assistant's line, no card, no Approve and no Reject button; each total equals the text of the matching total line the Subscriptions section shows (read from the panel's text); reload: stored subscriptions unchanged |
| E2E-16 | Owner asks for the income and for a list of tags, cards or repayments | e2e | 40 repayments with 100-character notes | The `repayments` question | Reason `answer`; text length at most 1,500, whole items only, and it ends with ` and N more.` where N is 40 minus the items shown |
| E2E-17 | Owner asks what they spend a month on subscriptions | manual | Phone width 375 px in both themes (the runner cannot judge the look); a long answer in the chat | Ask the renewals and the repayments questions | The line wraps inside the chat with no sideways scroll and stays readable in both themes |
| E2E-18 | Stored values never reach the outside answer service | e2e | A question asked once | Read the recorded request's instruction text | It names the kind `sub-question` and the eight question words, holds no stored value, and no longer holds "totalling subscriptions or advising on renewals" |
| E2E-19 | Owner asks what they spend a month on subscriptions | e2e | Any instruction answered by the reply `{"kind":"cannot"}` | "play some music" | The `cannot` text of the Contract, ending `…add, change or delete a friend repayment, and answer questions about the subscriptions, tags, cards, income and repayments.` |

## 8. Steps

### Step 1 — The answer family: the eight questions on the server

- **Tests:** E2E-01, E2E-02, E2E-03, E2E-04, E2E-05, E2E-06, E2E-07, E2E-08, E2E-09, E2E-10, E2E-11, E2E-12, E2E-13, E2E-14, E2E-15, E2E-16
- **Depends on:** none
- **Files:**
  - add `src/lib/admin/assistantAnswers.ts`
  - change `src/lib/admin/assistantFamilies.ts`
  - change `src/lib/admin/assistant.ts`
  - change `docs/requirements/monthly-card-spending-design.md`
  - change `e2e/monthly-card-spending-design.spec.ts`
  - change `docs/requirements/spending-friend-offsets-design.md`
  - change `e2e/spending-friend-offsets-design.spec.ts`
  - change `e2e/spending-friend-offsets-acceptance.spec.ts`
  - change `docs/requirements/subscription-tags-and-budget-design.md`
  - change `e2e/subscription-tags-and-budget-design.spec.ts`
  - add `e2e/assistant-answers-subscription-questions.spec.ts`
- **Reuse:** `moneyFamily` (`assistantMoney.ts`) is the pattern for a family that reads `readMoneyData` and `readSpendingAmounts` and guards typed words with `readGuarded`; `matchSource`, `pickFrom`, `which`, `sourceQuestion`, `monthOfWords`, `monthWordTyped`, `monthText`, `monthlyTotals`, `nextRenewal`, `isComingUp`, `renewalDateText`, `buildMonthPie`, `noteText`, `amountText`, `sortTags`, `subscriptionsOfTag` and `MoneyData` as in the Contract; no second figure rule, no new reply kind, route or card.
- **Risk:** high — implements the rules that no answer writes or reveals anything to a visitor, that a figure equals the screen's, and that an unreadable store is never a zero.
- **Verify:**
  - `npx playwright test e2e/assistant-answers-subscription-questions.spec.ts -g "E2E-01|E2E-02|E2E-03|E2E-04|E2E-05|E2E-06|E2E-07|E2E-08|E2E-09|E2E-10|E2E-11|E2E-12|E2E-13|E2E-14|E2E-15|E2E-16"` → 16 passed
  - `npx playwright test e2e/assistant-manages-all-subscriptions-design.spec.ts e2e/monthly-card-spending-design.spec.ts e2e/spending-friend-offsets-design.spec.ts e2e/spending-friend-offsets-acceptance.spec.ts e2e/subscription-tags-and-budget-design.spec.ts e2e/assistant-records-income-and-spending.spec.ts --workers=1` → all passed
- **Stop-if:** `readMoneyData` no longer answers `subscriptions`, `tags`, `tagLinks`, `cards`, `payments`, `offsets` and `income`; or `buildMonthPie` has no `left-over` row kind; or the stand-in database file has no `spendingUnreachable` switch, or that switch does not make `readMoneyData` fail.
- **Notes:** the module is client-safe with relative imports only (a test loads it in plain Node). The family reads the answer inside one `try`, so a failed read is `ANSWER_TEXTS.unavailable` (D11). A `card-month` or `left-over` month is read only after the month is valid. The Left over figure is the pie's row for the income's currency, built with the cards, the month's amounts, the payments and the repayments of the one `readMoneyData` snapshot, so it matches the section. The new spec file starts here with the shared fixtures and later Steps add to it. The older designs are widened (D16) only where their tests now fail for `assistantAnswers.ts`: `monthly-card-spending` B5 (the word `spending`), `spending-friend-offsets` B6 and B7 (repayment words and the assistant-path exclusion) and `subscription-tags-and-budget` B3 (the word `subscriptionTag`, through the `sortTags` import path), each by adding `src/lib/admin/assistantAnswers.ts` to that rule's own text and to the matching assertion, with "(widened by the assistant-answers-subscription-questions feature, which names this file)". `assistant.ts` gains the reason `answer` in `MESSAGE_REASONS` only; never in `QUESTION_REASONS`.

### Step 2 — The instruction text names the kind

- **Tests:** E2E-18
- **Depends on:** Step 1
- **Files:**
  - change `src/lib/server/answer.ts`
  - change `docs/requirements/spending-friend-offsets-design.md`
  - change `e2e/spending-friend-offsets-design.spec.ts`
  - change `e2e/spending-friend-offsets-acceptance.spec.ts`
  - change `e2e/assistant-answers-subscription-questions.spec.ts`
- **Reuse:** the existing instruction text of `answer.ts` for the other kinds, edited in place; no second text and no import.
- **Risk:** high — it is the one place text reaches the answer service (B3).
- **Verify:**
  - `npx playwright test e2e/assistant-answers-subscription-questions.spec.ts -g "E2E-18"` → 1 passed
  - `npx playwright test e2e/assistant-manages-all-subscriptions-design.spec.ts e2e/spending-friend-offsets-design.spec.ts e2e/spending-friend-offsets-acceptance.spec.ts e2e/subscription-paid-by-card-design.spec.ts --workers=1` → all passed
- **Stop-if:** `answer.ts` would need to import a `subscription`, `spending`, `income`, `assistantBoard`, `assistantMoney` or `assistantAnswers` module.
- **Notes:** the text gives the shape in the Contract's Wire line, says `question` is one of the eight words and that `source` and `month` are copied exactly as typed or null, tells the model to use this kind for a question about the owner's subscriptions, cards, income, tags or repayments and the existing kinds for a request to change something, and drops "totalling subscriptions or advising on renewals" from the `cannot` list. It holds no stored value. E2E-13 (Step 1) already checks that the request bodies hold no stored value. The older designs are widened for `answer.ts` (instruction text only) only where their tests fail.

### Step 3 — The `cannot` sentence and the standing documents

- **Tests:** E2E-19
- **Depends on:** Step 2
- **Files:**
  - change `src/lib/admin/assistant.ts`
  - change `CLAUDE.md`
  - change `Reference.md`
  - change `e2e/assistant-answers-subscription-questions.spec.ts`
  - change `e2e/assistant-adds-task.spec.ts`
  - change `e2e/assistant-drafts-blog-posts.spec.ts`
  - change `e2e/assistant-edits-profile.spec.ts`
  - change `e2e/assistant-manages-certifications.spec.ts`
  - change `e2e/assistant-manages-friend-repayments.spec.ts`
  - change `e2e/assistant-manages-other-lists.spec.ts`
  - change `e2e/assistant-manages-spending-cards.spec.ts`
  - change `e2e/assistant-manages-subscription-tags.spec.ts`
  - change `e2e/assistant-manages-subscriptions.spec.ts`
  - change `e2e/assistant-records-income-and-spending.spec.ts`
  - change `e2e/assistant-writes-study-notes.spec.ts`
- **Reuse:** the existing `ASSISTANT_MESSAGES.cannot` constant, edited in place; no second copy of the sentence.
- **Risk:** low — one constant, documentation and eleven literals.
- **Verify:**
  - `npx playwright test e2e/assistant-answers-subscription-questions.spec.ts -g "E2E-19"` → 1 passed
  - `npx playwright test e2e/assistant-adds-task.spec.ts e2e/assistant-drafts-blog-posts.spec.ts e2e/assistant-edits-profile.spec.ts e2e/assistant-manages-certifications.spec.ts e2e/assistant-manages-friend-repayments.spec.ts e2e/assistant-manages-other-lists.spec.ts e2e/assistant-manages-spending-cards.spec.ts e2e/assistant-manages-subscription-tags.spec.ts e2e/assistant-manages-subscriptions.spec.ts e2e/assistant-records-income-and-spending.spec.ts e2e/assistant-writes-study-notes.spec.ts --workers=1` → all passed
  - `npx playwright test e2e/assistant-answers-subscription-questions.spec.ts` → 18 passed (E2E-17 is manual and not run)
- **Stop-if:** `git grep "and add, change or delete a friend repayment\."` in `e2e/` finds a spec outside the eleven named here.
- **Notes:** `assistant.ts` is widened for the `cannot` sentence only (spending-friend-offsets B7 already allows it). In `CLAUDE.md` the `/api/admin/assistant/` route row and the Content storage paragraph gain the rule "the assistant answers read questions about the Subscriptions data: the model only names one of eight questions and copies the typed card and month words, the server reads the stored data fresh through `readMoneyData` and `readSpendingAmounts` and writes the answer with the screen's own figure modules (`monthlyTotals`, `nextRenewal`, `buildMonthPie`), a figure is one per currency and never added or converted, a month with no amount is 'none recorded', no stored value is sent to the answer service, an answer saves, publishes and changes nothing and has no Approve"; the line that the assistant is "not for totalling subscriptions" (if present) is removed. `Reference.md` gains the matching "Assistant subscription questions" paragraph beside the repayments one. Each of the eleven specs changes only the literal of the sentence.

### Step 4 — thermos fix (Q9): delete the `monthWordTyped` wrapper

- **Tests:** none new (structure only; no e2e file is added or changed; every existing spec of the touched slices stays green)
- **Depends on:** Step 3
- **Files:**
  - change `src/lib/admin/assistantMonth.ts`
  - change `src/lib/admin/assistantAnswers.ts`
  - change `src/lib/admin/assistantMoney.ts`
  - change `src/lib/admin/assistantSectionSpendingOffsets.ts`
  - change `docs/requirements/assistant-manages-all-subscriptions-design.md`
  - change `docs/factory/extension-points.md`
- **Reuse:** `wordTyped` of `src/lib/admin/assistantText.ts` already is the "was it typed" check and is already imported by `assistantMonth.ts`; the three callers use it directly, so nothing new is added. This Step supersedes the mentions of `monthWordTyped` in D8, D10 and the Contract of this spec: the month check is `wordTyped(month, instruction)`.
- **Risk:** high — it touches the typed-word guard of every month the assistant reads.
- **Verify:**
  - `npm run typecheck`
  - `npm run lint:new`
  - `npx playwright test e2e/assistant-answers-subscription-questions.spec.ts e2e/assistant-records-income-and-spending.spec.ts e2e/assistant-manages-friend-repayments.spec.ts e2e/assistant-manages-all-subscriptions-design.spec.ts --workers=1` → all passed
- **Stop-if:** an e2e file under `e2e/` still names `monthWordTyped` (a locked test would have to change).
- **Done when:**
  - `monthWordTyped` is declared nowhere: `git grep -n monthWordTyped -- src e2e` finds nothing.
  - `assistantMonth.ts` exports `monthOfWords` and `monthText` only (no `monthWordTyped`), and keeps no unused import of `wordTyped`.
  - `assistantAnswers.ts` imports `wordTyped` from `./assistantText` (relative) and its `typed` check calls `wordTyped(p.month, c.instruction)`; it imports only `monthOfWords` and `monthText` from `./assistantMonth`.
  - `assistantMoney.ts` calls `wordTyped(parsed.month, c.instruction)` for the month and imports only `monthOfWords` and `monthText` from `./assistantMonth` (it imports `wordTyped` from `assistantText` once, not twice).
  - `assistantSectionSpendingOffsets.ts` calls `wordTyped(month, instruction)` and imports only `monthOfWords` and `monthText` from `@/lib/admin/assistantMonth`, with `wordTyped` from `@/lib/admin/assistantText`.
  - Behaviour is the same: the month check is the same whole-word, case-insensitive test as before, in all three callers.
  - `assistantMonth.ts`, `assistantText.ts` and the three callers hold no new section-specific word.
  - `docs/requirements/assistant-manages-all-subscriptions-design.md` no longer names `monthWordTyped` (its lines on the month helpers name `monthOfWords` and `monthText` of `assistantMonth.ts` and `wordTyped` of `assistantText.ts` for the typed check, and its `Uses:` list drops it).
  - `docs/factory/extension-points.md` row "Month from typed words" lists `monthOfWords(value, today)` and `monthText` only, and names `wordTyped` of `assistantText.ts` for the typed check.
  - No file under `e2e/` changes.

### Step 5 — thermos fix (Q10): typed question arguments, no casts, one compare helper

- **Tests:** none new (structure only; no e2e file is added or changed; every existing spec of the touched slices stays green)
- **Depends on:** Step 4
- **Files:**
  - change `src/lib/admin/assistantAnswers.ts`
  - change `docs/requirements/assistant-manages-all-subscriptions-design.md` (only if its text on `SUBSCRIPTION_QUESTIONS` names `QuestionArgs` or the handler signature)
  - change `docs/factory/extension-points.md` (only if the "Assistant subscription questions" row names the handler signature)
- **Reuse:** the existing `QuestionKind`, `QUESTION_KINDS`, `Source`, `MoneyData`, `readGuarded` and `pickFrom` stay as they are; the fix is made inside `assistantAnswers.ts` with TypeScript types and one local helper; no new file, no new module, no new import beyond types already used. This Step supersedes the single `QuestionArgs` shape in the Contract: `QuestionArgs` stays private to the module, now per kind. `SUBSCRIPTION_QUESTIONS` stays exported under that name as a map from every `QuestionKind`, and `answerFamily` and every reply text are unchanged.
- **Risk:** high — it reshapes how the one answer family resolves a card, a month and the amounts before it dispatches.
- **Verify:**
  - `npm run typecheck`
  - `npm run lint:new`
  - `npx playwright test e2e/assistant-answers-subscription-questions.spec.ts e2e/assistant-manages-all-subscriptions-design.spec.ts e2e/monthly-card-spending-design.spec.ts e2e/spending-friend-offsets-design.spec.ts e2e/subscription-tags-and-budget-design.spec.ts e2e/assistant-records-income-and-spending.spec.ts --workers=1` → all passed
- **Stop-if:** an e2e file under `e2e/` reads the handler signature or `QuestionArgs` (a locked test would have to change); or `SUBSCRIPTION_QUESTIONS` can no longer be declared as a map over every `QuestionKind`.
- **Done when:**
  - `git grep -n " as Source\| as QuestionKind" -- src/lib/admin/assistantAnswers.ts` finds nothing: no cast of the source or the question kind remains.
  - `QuestionArgs` is no longer one shape with a nullable `source`: it is a type per kind (a discriminated union, or a map from each `QuestionKind` to its own argument type) in which `card-month` carries a non-null `Source`, `card-month` and `left-over` carry `month` and `amounts`, `renewals` carries `today`, and the other kinds carry none of them.
  - Each handler of `SUBSCRIPTION_QUESTIONS` takes the argument type of its own kind; `recordedAmount` reads `args.source` with no cast, and `leftOver` and `recordedAmount` no longer receive a `today` or `source` they do not use.
  - `isQuestionKind` is a type guard (`value is QuestionKind`) and its narrowed kind is what `answer` dispatches on: the `READ` parse returns the question already typed as `QuestionKind`, so `answer` holds no `parsed.question as QuestionKind`.
  - The dispatch in `answer` resolves the source (for `card-month`), the month and the amounts (for `card-month` and `left-over`) in one place per kind, with the same order of checks as before: read the data, then the card (many → `ambiguous`, none and typed empty → `ask`, none typed → `not-found`), then the month (unreadable or `spendingMonthReason` → `UNCLEAR`), then the amounts of the month's year.
  - The `renewals` sort comparator is no longer a nested ternary: it is one small local compare helper (or one `localeCompare` on next day then name) with the same order, soonest day first, then name ignoring capitals.
  - `assistantAnswers.ts` still has relative imports only (a test loads it in plain Node) and holds no new section-specific word outside this file.
  - Behaviour is the same: every answer text, reply reason, limit and the `unavailable` path are unchanged.
  - The design and `extension-points.md` name no handler signature that no longer exists; `SUBSCRIPTION_QUESTIONS` and `QuestionKind` keep their names and exports.
  - No file under `e2e/` changes.

## Version history

| Version | Date | Change |
| --- | --- | --- |
| 1 | 2026-12-18 | First version. |
| 2 | 2026-12-18 | Review round: B6-safe income and cents wording, card-month is the recorded amount, list cut rule, Step 3 files, test-row details. |
| 3 | 2026-12-18 | Added Step 4, thermos fix (Q9): the `monthWordTyped` wrapper is deleted; callers use `wordTyped`. |
| 4 | 2026-12-18 | Added Step 5, thermos fix (Q10): per-kind question arguments, no casts, one compare helper in `assistantAnswers.ts`. |
