# Assistant Records Income And Spending — Feature Specification

> Story: [story.md](story.md). Impact: [impact.md](impact.md). Design: docs/requirements/assistant-manages-all-subscriptions-design.md (slice `assistant-records-income-and-spending`).
> Version 2 · 2026-12-18

## 1. Scenarios

The story's Gherkin scenarios are the acceptance criteria. They are not copied here; each is named and given the test rows that prove it.

| Scenario (story.md) | Test rows |
| --- | --- |
| Owner sets the monthly income and approves it | E2E-05 |
| Owner sets the income without naming a currency | E2E-06 |
| Owner records a month's spending for a card that already has an amount | E2E-11 |
| Owner records spending without naming the month | E2E-12 |
| Owner asks for an amount the section cannot hold | E2E-07, E2E-13 |
| Owner names a card that matches no single card | E2E-14 |
| Owner rejects a proposal | E2E-08, E2E-15 |
| No stored figure leaves the site while the owner works with income and spending | E2E-17 |

Rows not tied to one scenario: E2E-01 to E2E-04 (shared pieces), E2E-09 (story assumptions 7 and 8), E2E-10 (typed-in checks), E2E-16 (Cash), E2E-18 (failed reads), E2E-19 (story assumption 9), E2E-20 (the `cannot` sentence).

## 2. Decisions

- D1 — Two model kinds in one new family, `moneyFamily` (`src/lib/admin/assistantMoney.ts`): `income-set` and `spend-set`, both read when cut off. Neither is a list section: the income is one record and an amount is keyed by card and month (design "Shape"). A reply holds no `leftOut`; anything else the owner asks is the `cannot` reply. [auto]
- D2 — With no currency named, the income takes SGD and the `Currency` row is marked "Suggested"; a typed one is never marked. The model sends `currency: null` when the owner named none. [human: intent §4]
- D3 — With no month named, a spending amount takes the current Singapore month (`currentSpendingMonth(ctx.today)`), and the `Month` row is marked "Suggested". [human: intent §4]
- D4 — A month the model copies is read by `monthOfWords`: a month name or three-letter name, 1 to 12, `YYYY-MM`, or a name followed by a four-digit year. Without a year it is the most recent such month up to the current Singapore month; with a year it is that month, even a later one. Anything else is the unclear reply; a month with a year outside 2000 to 2100 is kept and shown as a problem. [auto]
- D5 — Every value the model sends must be typed in the instruction, as for every other kind: an amount counts as typed when a number token of the instruction (a leading `-`, digits with commas and decimals; commas dropped) equals it, a month by `monthWordTyped` (whole word, ignoring capitals), a source by the kit's typed-name check, a currency as a whole word ignoring capitals. A value the owner did not type makes the whole reply unclear; the default is never the model's guess. [auto]
- D6 — Marks: `income.currency` and `spending.month` are policy `default` in `SUGGEST_FIELDS`; the amount and the card are `needed-fact`, never marked, and asked about when missing (one question each, built with `missingQuestion`). [auto]
- D7 — The income and an amount are checked by the section's own rules: `checkIncome` with `incomeProblemMessage`, `checkSpendingEntry` with `spendingProblemMessage`. A problem is shown on its row, Approve is off, and nothing is sent. An amount that fails its check is shown as typed (`SGD 2000000000`), one that passes as `amountText`. [auto]
- D8 — A card's amount is in the card's own currency, Cash's in `cashCurrency(income)`. A typed currency that differs (or is unlisted) is the problem `<Visa|Cash> amounts are in <own>, not <typed>.` on the `Amount` row. A typed income currency outside SGD, USD, EUR, GBP, MYR, AUD, JPY is kept and shown as the problem `Choose a currency from the list.` on the `Currency` row. (story assumptions 4 and 5). [auto]
- D9 — The card or Cash is found on the server by `matchSource` over the card names and Cash (exact name ignoring capitals first, else contains), through `findTarget`; a typed `cash` beats a card named `Cash Back`. One match is used; several give the which-one question (`ambiguous`, resolved on the server from the owner's reply, nothing sent to the answer service); none, or a null source, gives the one question naming every card and Cash (reason `ask`, no Approve). [auto]
- D10 — Old values are read fresh for the request: the income from `MoneyData.income`, a card's amount through the new loader `readSpendingAmounts(year)`. They read `Not set` and `None recorded` when absent. A proposal whose new value equals the old shows `Unchanged: …`; Approve stays on and writes the same value. [auto]
- D11 — Approve saves through the existing income and spending routes only (`createHttpSubscriptionIncomeStore` `save`, `createHttpSpendingStore` `saveAmount`), after a fresh read and a compare with the proposal's old value (`approveEdit`); a changed value saves nothing and says so; a failed save keeps the card open with Approve on and leaves the stored figures as they were. No saved version, no publish. [auto]
- D12 — `MoneyData` gains `income: Income | null`, read in `readMoneyData` with `createSubscriptionIncomeService().read()`; a failed income read fails every request that reads the snapshot (tag and card deletes too) with the existing "not available" reply. The reads happen outside the unclear guard. [auto]
- D13 — Clearing the income or deleting a month's amount is not offered; the intent lists set, record and change only. [auto: narrows intent §2.4]
- D14 — One proposal covers one card or Cash and one month; several months in one sentence are deferred (story). [auto]
- D15 — Older design rules widened, in the Step that first breaks each, in the design file and its spec test alike, only for the files that newly hold the word: `subscription-tags-and-budget` B2 (`subscriptionIncomeStore` importers gain `assistantBoard.ts`; `subscriptionIncomeClient` importers gain `assistantMoneyApprove.ts`) and B3 (the word `subscriptionIncome`); `monthly-card-spending` B5 (the word `spending`). Run the design specs to learn the exact files; the widened rule lists only the files the Step names, and the design file and its spec carry the same list. The income and spending have no record id: `approveEdit` is keyed by a synthetic id (`income`; the card id plus month), an internal choice pinned by E2E-04. `SuggestSubject` gains `income` and `spending`. [auto]
- D16 — Steps 3 and 4 are each large but one coherent unit (a family kind, its browser check, its card and its chat case do not type-check or test apart); the size is accepted. [auto]
- D17 — Nothing loads on screen on its own. A read inside one request that fails answers `The assistant is not available right now. Nothing was changed.`; the owner sends again, with no reload. The chat sends one message at a time, so no older answer overtakes a newer one. [auto]
- D18 — Taxonomy sweep (story assumptions 7 to 11). Empty and zero: E2E-06, E2E-07 (0 passes), E2E-14. Boundaries: 1,000,000,000 passes and 1,000,000,000.01 does not (E2E-07, E2E-13). Invalid input: E2E-07, E2E-10, E2E-13. State conflicts and persistence failure: E2E-09, E2E-15. Multi-actor: E2E-09 and E2E-15 (changed elsewhere). Navigation: the chat is never stored (E2E-08). Offline and time: E2E-01 (month at the year boundary), E2E-18. Presentation: E2E-19. [auto]

## 3. Contract

### Data

```ts
// src/lib/admin/assistantMoneyData.ts: MoneyData gains  income: Income | null   (Income of subscriptionIncome.ts)
// src/lib/admin/assistantFamily.ts: RecordLoaders gains
readSpendingAmounts(year: number): Promise<SpendingAmount[]>;   // read only, year 2000..2100
// server: `createSpendingAmountService().list(String(year))` answers `{ amounts } | { problem }`; a `problem` result THROWS, so the request gets the "not available" reply (D17), never an empty list that would read `None recorded`

// src/lib/admin/assistantMonth.ts (relative imports only; plain Node loads it)
export function monthOfWords(value: string, today: string): string | null;   // "YYYY-MM" or null
export function monthWordTyped(value: string, instruction: string): boolean;
export function monthText(month: string): string;                              // "2026-11" -> "November 2026"

// src/lib/admin/assistantMoneySource.ts (relative imports only)
export type Source = { source: string; label: string; currency: SubscriptionCurrency | null };   // card id or CASH_SOURCE; null for Cash
export function matchSource(typed: string, cards: readonly SpendingCard[]): Found<Source>;       // many: cards in list order, then Cash
export function sourceQuestion(noun: string, label: string | null, cards: readonly SpendingCard[]): string;

// src/lib/admin/assistantMoneyApprove.ts (relative imports; clients by import() on first use)
export type IncomeEditSave = { before: Income | null; after: { amount: number; currency: string } };
export type SpendEditSave = { source: string; month: string; before: number | null; after: number };
export function approveIncome(edit: IncomeEditSave, store?: Pick<SubscriptionIncomeStore, "read" | "save">): Promise<EditResult>;
export function approveSpending(edit: SpendEditSave, store?: Pick<SpendingStore, "listAmounts" | "saveAmount">): Promise<EditResult>;
```

`approveIncome` and `approveSpending` go through `approveEdit` of `assistantApproveCore.ts`: the stored value is read fresh (the income; `listAmounts(year of month)` and the entry of that source and month), compared exactly with `before` (`null` equals none), re-checked with `checkIncome` or `checkSpendingEntry`, and written once (`save(amount, currency)`; `saveAmount({ source, month, amount })`). A value that fails its check is `not-saved` with no write; an error named `SpendingAmountCardGone` is `gone`; any other write error is `not-saved`. They call no `announceContentChange`.

Wire (model to server): `{"kind":"income-set","amount":number|null,"currency":string|null}`; `{"kind":"spend-set","source":string|null,"month":string|null,"amount":number|null,"currency":string|null}`. Wire (server to browser):

```ts
{ kind: "income-set"; edit: { before: Income | null; after: { amount: number; currency: string };
    problems: { amount?: string; currency?: string }; suggested?: string[] } }       // suggested: ["currency"] only
{ kind: "spend-set"; edit: { source: string; sourceLabel: string; month: string; currency: SubscriptionCurrency;
    before: number | null; after: number; problems: { amount?: string; month?: string }; suggested?: string[] } }   // suggested: ["month"] only
```

Plus the existing `message` reply with reasons `unclear`, `ask` and `ambiguous`. `suggestedKeys` subjects: `income` `{ amount: "needed-fact", currency: "default" }`, `spending` `{ source: "needed-fact", month: "default", amount: "needed-fact" }`. For the month mark the value handed to `suggestedKeys` is the typed month word, or the default month text when none was typed.

Nothing new is stored; no route, table, migration, environment variable or dependency is added (design B4).

### Visible text

| Where | Text |
| --- | --- |
| Income card | label `Proposed income change`, title `Change to the monthly income`; field `Monthly income` (`Before: SGD 4,000.00` / `After: SGD 5,000.00`, or `Before: Not set`; equal values `Unchanged: SGD 5,000.00`); field `Currency` (the new currency, with `Suggested` when marked) |
| Spending card | label `Proposed spending`, title `Spending for Visa in November 2026` (`Cash` for Cash); fields `Card` (`Visa`), `Month` (`November 2026`, with `Suggested` when marked), `Amount` (`Before: SGD 300.00` / `After: SGD 420.00`, or `Before: None recorded`; equal `Unchanged: SGD 420.00`) |
| Income problems | `The income can be at most 1,000,000,000.`, `The income cannot be negative.`, `The income can have at most two decimals.`, `The income must be a number, for example 4200.` (on `Monthly income`); `Choose a currency from the list.` (on `Currency`); shown as `Problem: <text>` |
| Spending problems | `The amount is not valid. Use a number from 0 to 1,000,000,000 with at most two decimals.` and `Visa amounts are in SGD, not EUR.` / `Cash amounts are in EUR, not SGD.` (on `Amount`); `Choose a month from January 2000 to December 2100.` (on `Month`) |
| Done | `Income saved.`, `Amount saved.`; failed `The income was not saved. Try again.`, `The amount was not saved. Try again.`; changed `The income changed since the proposal was made. Nothing was saved. Ask again for a fresh proposal.` and `The amount changed since the proposal was made. Nothing was saved. Ask again for a fresh proposal.`; gone `The card no longer exists. Nothing was saved.`; rejected `Nothing was changed.` |
| Unclear | `The assistant could not prepare an income change from that. Nothing was changed. Try rewording it.` and `The assistant could not prepare a spending change from that. Nothing was changed. Try rewording it.` |
| Questions | `What is the amount of this monthly income?`; `What is the amount of the spending "Visa"?`; `What is the card (Visa, Amex or Cash) of this spending amount?` (reason `ask`); `Which card do you mean: "Visa Gold" or "Visa Debit"? Nothing was changed.` (reason `ambiguous`); none has Approve |
| `cannot` | `The assistant cannot do that yet. It can add, change or delete a task, a certification, an experience entry, a project or a tech stack category, change the profile, draft, change or delete a blog post, add, change or delete a study note, add, change or delete a subscription, add, rename or delete a subscription tag or set a subscription's tag, add, rename or delete a spending card, and set the monthly income or record a card's or Cash's spending for a month.` |

### Shared pieces

- `findTarget`, `Found` (`assistantReader.ts`), `pickFrom`, `missingQuestion` (`assistantQuestion.ts`), `joinWith`, `which` (`assistantText.ts`): the card match and every question.
- `checkIncome`, `incomeProblemMessage`, `incomeCents` (`subscriptionIncome.ts`); `checkSpendingEntry`, `spendingProblemMessage`, `currentSpendingMonth`, `cashCurrency`, `CASH_SOURCE`, `SpendingCard`, `SpendingAmount` (`spending.ts`); `amountText`, `MONTH_NAMES` (`subscriptions.ts`); `checkMoneyAmount` (`moneyAmount.ts`). No second copy of any rule or text.
- `suggestedKeys`, `missingFacts`, `SUGGEST_FIELDS` (`assistantSuggest.ts`, policy `default` already exists).
- `approveEdit`, `EditResult` (`assistantApproveCore.ts`); the clients `createHttpSubscriptionIncomeStore` and `createHttpSpendingStore`, loaded by `import()` in `assistantMoneyApprove.ts` only.
- `ChangeCard`, `Changed`, `Field`, `Line`, `Problem`, `changeOutcome`, the `suggested` prop (`AssistantCardParts.tsx`); `readGuarded`/`readGuardedAsync`, `message`, `typedChecks` (`assistantReader.ts`).
- `readMoneyData` and the new `readSpendingAmounts` in `src/lib/server/assistantBoard.ts` (the only declarations, design B7), through `createSubscriptionIncomeService().read()` and `createSpendingAmountService().list(String(year))`, read methods only.
- New: `moneyFamily` (`assistantMoney.ts`, with `MONEY_MESSAGES` holding the texts above), `incomeSetSpec(reply)` and `spendSetSpec(reply)` (`AssistantMoneyCards.tsx`, each a `ChangeCardSpec`).

### Model instruction

`answer.ts` names both kinds and their keys, says: copy the amount, the card name (or the word cash), the month (as written, with a year only when written) and any currency exactly as typed; put null for a month, a currency or an amount the owner did not give (the program uses SGD for the income, the card's own currency for a card, the current Singapore month for a month); never guess a card; when the earlier reply left the amount or the card unmatched and the newest message gives it, reply with the same kind in full. It holds no stored value.

### Must not

- No new route, table, migration, environment variable or dependency; no change to the income, spending or cards routes or their clients.
- No stored income, card name, amount or id in the request to the answer service; `answer.ts` imports no `subscription`, `spending`, `income`, `assistantBoard`, `assistantMoney` or `assistantAnswers` module and holds none of `readMoneyData`, `readSpendingAmounts`, `MoneyData` (design B3).
- `saveAmount` appears only in `assistantMoneyApprove.ts`; `subscriptionIncomeStore` and `spendingStore` are imported by `assistantBoard.ts` only; the two clients are named in an import only in `assistantMoneyApprove.ts` (design B1, B2, B12). The new `.ts` files hold no `fetch(`, `/api/`, `process.env`, `console.`, `dark:`, raw colour or browser storage (B5, B11).
- No mark on the amount or the card; no delete or clear action; no saved version, no publish.

## 4. Test rows

Fixtures: owner signed in; stand-in database with the clock `taskTimeNow: "2026-12-12T02:00:00.000Z"` (Singapore day 2026-12-12); the model's reply written to the stand-in file (`assistant-reply`) and the requests the stand-in answer service received read back, as in `e2e/assistant-manages-spending-cards.spec.ts`; the income, cards and amounts seeded through `/api/admin/subscriptions/income/`, `/cards/` and `/spending/` (`PUT {source, month, amount}`, read by `GET ?year=2026`). "Reload" is `page.reload()` of the panel. Viewport 1280 unless stated. Rows 01 to 04 load the modules in plain Node.

| ID | Scenario | Method | Start | Action | Expected |
| --- | --- | --- | --- | --- | --- |
| E2E-01 | Shared pieces | e2e | `assistantMonth.ts` loaded in plain Node | call `monthOfWords` with today `2026-12-12` for `November`, `nov`, `december`, `January`, `11`, `2026-03`, `March 2025`, `November 1999`, `Smarch`, `13`, ``; with today `2026-01-05` for `December`; `monthText("2026-11")`, `monthText("1999-12")`; `monthWordTyped("November","Visa spent 420 in November")`, `("November","Visa spent 420")`, `("nov","spent in Nov")` | `2026-11`, `2026-11`, `2026-12`, `2026-01`, `2026-11`, `2026-03`, `2025-03`, `1999-11`, null, null, null; `2025-12`; `November 2026`, `December 1999`; true, false, true |
| E2E-02 | Shared pieces | e2e | `assistantMoneySource.ts` loaded in plain Node; cards Visa (c1, SGD), Amex (c2, USD), Visa Debit (c3, SGD) | `matchSource` for `amex`, `Visa`, `debit`, `cash`, `Mastercard`, ``, `a`; `sourceQuestion("spending amount", null, cards)` and with no cards | `one` c2 (`{source:"c2",label:"Amex",currency:"USD"}`); `one` c1 (exact beats Visa Debit); `one` c3; `one` `{source:"cash",label:"Cash",currency:null}`; `none`; `none`; `many` with labels `Visa, Amex, Visa Debit, Cash`; `What is the card (Visa, Amex, Visa Debit or Cash) of this spending amount?` and `What is the card (Cash) of this spending amount?` |
| E2E-03 | Shared pieces | e2e | `assistantSuggest.ts` loaded in plain Node | `suggestedKeys("income",{amount:5000,currency:"SGD"},"set the monthly income to 5000")` and with `"... 5000 sgd"`; `suggestedKeys("spending",{month:"2026-12",amount:420},"Visa spent 420")`, `({month:"November",amount:420},"Visa spent 420 in November")`; `missingFacts("spending",{source:null,month:null,amount:null})`, `missingFacts("income",{amount:null,currency:null})`; `isSuggestedKeys` of `["month"]`, `["amount"]`, `["source"]` | `["currency"]`, `[]`; `["month"]`, `[]`; `["source","amount"]`, `["amount"]`; true, false, false |
| E2E-04 | Shared pieces | e2e | `assistantMoneyApprove.ts` loaded in plain Node; injected stores that count calls | `approveIncome` (before `{4000,SGD}`, after `{5000,SGD}`) with a store holding `{4000,SGD}`, then `{4100,SGD}`, then a `save` that throws; before null with a store holding none, then holding `{1,SGD}`; after `{-1,SGD}`. `approveSpending` (Visa c1, `2026-11`, before 300, after 420) with `listAmounts` giving `[c1 2026-11 300, c1 2026-10 50]`, then 310; before null with none stored and a `saveAmount` that throws an error named `SpendingAmountCardGone`, then a generic error | `{ok:true}` with one `save(5000,"SGD")`; `changed`, no save; `not-saved`; `{ok:true}` with one save; `changed`; `not-saved` with no save and no read of a write. Spending: `{ok:true}`, one `saveAmount({source:"c1",month:"2026-11",amount:420})`, `listAmounts` called with 2026; `changed`, no write; `gone`; `not-saved` |
| E2E-05 | Owner sets the monthly income and approves it | e2e | income `{4000,SGD}`; reply `{"kind":"income-set","amount":5000,"currency":"SGD"}`; count requests to the income route | owner types `set my monthly income to 5000 SGD`; read the card; `GET` income; press Approve; reload | label `Proposed income change`, title `Change to the monthly income`, `Monthly income` shows `Before: SGD 4,000.00` and `After: SGD 5,000.00`, `Currency` shows `SGD` without `Suggested`, Approve on; the `GET` before Approve still reads 4000 SGD; the chat says `Income saved.`; one `PUT` with `{"amount":5000,"currency":"SGD"}`; after reload the Monthly income group reads `SGD 5,000.00` |
| E2E-06 | Owner sets the income without naming a currency | e2e | no income; replies in turn `{"kind":"income-set","amount":5000,"currency":null}` and `{"kind":"income-set","amount":5000,"currency":"EUR"}` | owner types `set my monthly income to 5000`, then (new chat) `set my monthly income to 5000 EUR`; read each card; Approve the first; reload | first: `Before: Not set`, `After: SGD 5,000.00`, `Currency` = `SGD` with `Suggested`, `Monthly income` without it, no question; after Approve and reload the section reads `SGD 5,000.00`; second: `Currency` = `EUR` with no `Suggested` |
| E2E-07 | Owner asks for an amount the section cannot hold | e2e | income `{4000,SGD}`; replies for `set my monthly income to <v> SGD` with v = `2000000000`, `-5`, `100.555`, `1000000000`, `1000000000.01`, `0`; and for `... 5000 CHF` currency `CHF`; count requests to the income route | ask each; read each card | `SGD 2000000000` with `Problem: The income can be at most 1,000,000,000.`; `SGD -5` with `Problem: The income cannot be negative.`; `SGD 100.555` with `Problem: The income can have at most two decimals.`; `SGD 1,000,000,000.00` no problem; `SGD 1000000000.01` with the at-most problem; `SGD 0.00` no problem; `CHF` row `Currency` with `Problem: Choose a currency from the list.`; every problem card has Approve disabled and no `PUT` reaches the income route; the stored income is still `{4000,SGD}` |
| E2E-08 | Owner rejects a proposal | e2e | income `{4000,SGD}`; an income proposal of 5000 SGD on screen | press Reject; reload | the chat says `Nothing was changed.`; the card reads `Rejected`; no request but `GET` reached the income route; after reload the section reads `SGD 4,000.00` |
| E2E-09 | Assumptions 7 and 8 | e2e | case A: income `{4000,SGD}`, the income route answers 500 to the first `PUT`; case B: the same proposal, the income set to 4100 through the route before Approve; case C: income `{5000,SGD}`, reply 5000 SGD; case D: no income, proposal 5000 SGD, income set to 3000 through the route before Approve | press Approve in each; in A press Approve again once the route works; reload after A and C | A: `The income was not saved. Try again.`, the card stays with Approve on, the stored income is unchanged after the failure, the second Approve says `Income saved.`; B and D: `The income changed since the proposal was made. Nothing was saved. Ask again for a fresh proposal.` and the stored income is 4100 and 3000, with no `PUT` from the assistant; C: the card shows `Unchanged: SGD 5,000.00`, Approve says `Income saved.`, income still `{5000,SGD}` |
| E2E-10 | Typed-in checks | e2e | no income; replies for each instruction: amount 5000 for `set my monthly income`; amount null for `set my monthly income`; amount 5000 for `set my monthly income to 5,000`; amount 5000 with currency `USD` for `set my monthly income to 5000` | ask each | the first is `The assistant could not prepare an income change from that. Nothing was changed. Try rewording it.`; the second `What is the amount of this monthly income?` (reason `ask`, no Approve); the third the card with `After: SGD 5,000.00`; the fourth the unclear text; nothing reaches the income route but `GET` |
| E2E-11 | Owner records a month's spending for a card that already has an amount | e2e | card Visa (c1, SGD) with amounts 2026-11 = 300 and 2026-10 = 250; reply `{"kind":"spend-set","source":"Visa","month":"November","amount":420,"currency":null}` | owner types `Visa spent 420 in November`; read the card; `GET` amounts for 2026; press Approve; reload; `GET` amounts for 2026 | label `Proposed spending`, title `Spending for Visa in November 2026`, `Card` = `Visa`, `Month` = `November 2026` without `Suggested`, `Amount` `Before: SGD 300.00` and `After: SGD 420.00` without `Suggested`, Approve on; the `GET` before Approve reads 300; the chat says `Amount saved.`; one `PUT` with `{"source":"<c1>","month":"2026-11","amount":420}`; afterwards 2026-11 = 420 and 2026-10 = 250 |
| E2E-12 | Owner records spending without naming the month | e2e | card Visa (c1, SGD), no amount for 2026-12; replies `spend-set` Visa with month null and month `December 2026`, amount 420 | owner types `Visa spent 420`, then (new chat) `Visa spent 420 in December 2026`; read each card; Approve the first; `GET` amounts | first: `Month` = `December 2026` with `Suggested`, `Amount` `Before: None recorded` and `After: SGD 420.00` without it, `Card` without it; after Approve 2026-12 = 420; second: `Month` = `December 2026` without `Suggested` |
| E2E-13 | Owner asks for an amount the section cannot hold | e2e | card Visa (c1, SGD); income `{4000,EUR}`; count requests to the spending route | replies for `Visa spent <v> in November` with v = `-1`, `1000000000.01`, `12.345`, `1000000000`, `0`; `Visa spent 90 EUR in November` (currency `EUR`); `Cash spent 60 SGD in March` (source `cash`, currency `SGD`); `Visa spent 5 in 1999-12` (month `1999-12`) | `SGD -1`, `SGD 1000000000.01`, `SGD 12.345` each with `Problem: The amount is not valid. Use a number from 0 to 1,000,000,000 with at most two decimals.`; `SGD 1,000,000,000.00` and `SGD 0.00` with no problem; `Problem: Visa amounts are in SGD, not EUR.`; `Problem: Cash amounts are in EUR, not SGD.`; `Month` = `December 1999` with `Problem: Choose a month from January 2000 to December 2100.`; every problem card has Approve disabled and no `PUT` reaches the spending route |
| E2E-14 | Owner names a card that matches no single card | e2e | cards Visa and Amex; later cards Visa Gold and Visa Debit; count the requests the stand-in service received | replies `spend-set` source `Mastercard` for `Mastercard spent 90 in March`; source null for `spent 90 in March`; source `Visa` for `spent 90 in March`; with Visa Gold and Visa Debit: source `Visa` for `Visa spent 90 in March`, then the owner types `Gold`; amount null for `Visa spent in March` (card Visa) | the first two answers are `What is the card (Visa, Amex or Cash) of this spending amount?` (reason `ask`, no Approve); the third is the unclear spending text (the source was not typed); the which-one answer is `Which card do you mean: "Visa Gold" or "Visa Debit"? Nothing was changed.` with no Approve, then the card for `Visa Gold` with exactly one request received in all; the last answer is `What is the amount of the spending "Visa"?`; nothing is saved (amounts for 2026 are empty) |
| E2E-15 | Owner rejects a proposal | e2e | card Visa (c1) with 2026-11 = 300; a proposal of 420 for November on screen; then cases: the spending route answers 500 to the first `PUT`; the amount set to 310 through the route before Approve; no amount and the card deleted before Approve; amount 420 already stored and proposal 420 | press Reject; in each later case press Approve | `Nothing was changed.`, no `PUT`, amount still 300; `The amount was not saved. Try again.` with the card open and Approve on, the amount unchanged; `The amount changed since the proposal was made. Nothing was saved. Ask again for a fresh proposal.` with the stored amount 310; `The card no longer exists. Nothing was saved.`; the equal proposal shows `Unchanged: SGD 420.00` and Approve says `Amount saved.` with 420 stored |
| E2E-16 | Cash | e2e | income `{4000,EUR}`; cards Visa (SGD) and `Cash Back` (SGD); replies `spend-set` source `cash`, month `March`, amount 60; with no income stored the same | owner types `Cash spent 60 in March` and `cash spent 60 in March`; read the card; press Approve; `GET` amounts | `Card` = `Cash`, title `Spending for Cash in March 2026`, `Month` = `March 2026` without `Suggested`, `Before: None recorded`, `After: EUR 60.00` (`SGD 60.00` with no income); the lower-case `cash` finds Cash, not `Cash Back`; one `PUT` with `{"source":"cash","month":"2026-03","amount":60}`; 2026-03 for Cash = 60 |
| E2E-17 | No stored figure leaves the site while the owner works with income and spending | e2e | income `{4321.09,EUR}`; cards `Zq-Card-Hidden` (EUR) and Visa; an amount 88.88 on `Zq-Card-Hidden`; subscription `Netflix Premium 4K` at 17.35; a signed-out request and a signed-in non-owner request | send both requests; the owner types `set my monthly income to 5000 SGD` (income reply), then `Visa spent 420 in November` (spend reply) as a follow-up in the same chat; read the requests the stand-in received; `GET` the publish status; read `/`, `/blog/`, `/rss.xml`, `/sitemap.xml` | both refused before anything is read or sent (401 signed out, 403 non-owner); the received requests hold the typed words and the earlier turn's reply text and none of `Zq-Card-Hidden`, `4321.09`, `88.88`, `Netflix Premium 4K`, `17.35`; the publish status lists no income or spending change; no public page or feed holds `Zq-Card-Hidden` or `4321.09` |
| E2E-18 | Failed reads (decision D17) | e2e | income `{4000,SGD}`, card Visa; the income route answers 500 to `GET`; later the spending route answers 500 to `GET` | owner types `set my monthly income to 5000 SGD`; then `Visa spent 420 in November`; then, with the fault cleared, the same sentence again | each failing request shows `The assistant is not available right now. Nothing was changed.` with no Approve and nothing stored; the repeat gives the proposal card without a reload |
| E2E-19 | Assumption 9 | e2e | the E2E-07 income problem (`SGD 2000000000`) and the E2E-13 `Cash amounts are in EUR, not SGD.` and `Month` `Suggested` cards on screen | read them at 375 px wide in the light and the dark theme | the chat's `scrollWidth` is not above its `clientWidth`; the problem lines and the `Suggested` marks are visible text, not colour alone |
| E2E-20 | Shared pieces (decision D1) | e2e | owner signed in; the reply is the plain `cannot` kind | owner types `play some music` | the chat shows the `cannot` sentence of the Contract exactly |

## 8. Steps

## Phase 1 — The assistant sets the income and records spending

**Delivers:** the owner can set the monthly income and record a card's or Cash's amount for a month through the assistant, each saved only after Approve through the existing routes, with SGD and the current Singapore month marked "Suggested" when not named.

### Step 1 — The month and card-or-Cash look-ups

- **Tests:** E2E-01, E2E-02
- **Depends on:** none
- **Files:**
  - add `src/lib/admin/assistantMonth.ts`
  - add `src/lib/admin/assistantMoneySource.ts`
  - add `e2e/assistant-records-income-and-spending.spec.ts`
  - change `docs/requirements/monthly-card-spending-design.md`
  - change `e2e/monthly-card-spending-design.spec.ts`
- **Reuse:** `findTarget` and `Found` for the match, `missingQuestion` and `joinWith` for the question, `currentSpendingMonth` and `MONTH_NAMES` for the month; no second month or name matcher.
- **Risk:** low — pure look-ups, nothing wired.
- **Verify:**
  - `npx playwright test e2e/assistant-records-income-and-spending.spec.ts -g "E2E-01|E2E-02"` → 2 passed
  - `npx playwright test e2e/monthly-card-spending-design.spec.ts e2e/assistant-manages-all-subscriptions-design.spec.ts --workers=1` → all passed
- **Stop-if:** `findTarget`, `missingQuestion`, `joinWith` or `currentSpendingMonth` is missing or has another signature.
- **Notes:** the two modules use relative imports only. The design spec change widens the allowed files of `monthly-card-spending` B5 to the two new files (D15).

### Step 2 — The snapshot, the amounts loader, the suggestion subjects and the approve functions

- **Tests:** E2E-03, E2E-04
- **Depends on:** Step 1
- **Files:**
  - change `src/lib/admin/assistantMoneyData.ts`
  - change `src/lib/admin/assistantMoneyApprove.ts`
  - change `src/lib/admin/assistantSuggest.ts`
  - change `src/lib/admin/assistantFamily.ts`
  - change `src/lib/server/assistantBoard.ts`
  - change `src/lib/server/assistantStore.ts`
  - change `e2e/assistant-records-income-and-spending.spec.ts`
  - change `docs/requirements/subscription-tags-and-budget-design.md`
  - change `e2e/subscription-tags-and-budget-design.spec.ts`
  - change `docs/requirements/monthly-card-spending-design.md`
  - change `e2e/monthly-card-spending-design.spec.ts`
- **Reuse:** `approveEdit` and the pattern of `cardApprove` and `tagApprove` (client by `import()`, error name mapped to gone); `SUGGEST_FIELDS` with the existing policy `default`; `readMoneyData` extended, never a second snapshot loader.
- **Risk:** high — implements the rule that nothing is written without a fresh read and a compare with the proposal's old value.
- **Verify:**
  - `npx playwright test e2e/assistant-records-income-and-spending.spec.ts -g "E2E-03|E2E-04"` → 2 passed
  - `npx playwright test e2e/subscription-tags-and-budget-design.spec.ts e2e/monthly-card-spending-design.spec.ts e2e/assistant-manages-all-subscriptions-design.spec.ts e2e/assistant-manages-subscription-tags.spec.ts e2e/assistant-manages-spending-cards.spec.ts --workers=1` → all passed
- **Stop-if:** `SubscriptionIncomeStore` has no `read` and `save`, `SpendingStore` has no `listAmounts` and `saveAmount`, or `createSpendingAmountService().list` no longer takes the year as text.
- **Notes:** `MoneyData.income` and `RecordLoaders.readSpendingAmounts` are required; `contextOf` fills the loader. Widen `subscription-tags-and-budget` B2 and B3 and `monthly-card-spending` B5 only for the files this Step changes that newly hold the word (D15). The income read is part of `readMoneyData`, so a failing income read fails the tag and card deletes' dependents read (D12).

### Step 3 — The income, end to end

- **Tests:** E2E-05, E2E-06, E2E-07, E2E-08, E2E-09, E2E-10
- **Depends on:** Step 2
- **Files:**
  - add `src/lib/admin/assistantMoney.ts`
  - add `src/app/components/admin/AssistantMoneyCards.tsx`
  - change `src/lib/admin/assistantFamilies.ts`
  - change `src/lib/admin/assistantClient.ts`
  - change `src/lib/server/assistantStore.ts` (only if the new kind needs an edit beside the type-level `ReplyKindsMatch`)
  - change `src/app/components/admin/AssistantChat.tsx`
  - change `src/lib/server/answer.ts`
  - change `e2e/assistant-records-income-and-spending.spec.ts`
  - change `docs/requirements/subscription-tags-and-budget-design.md`
  - change `e2e/subscription-tags-and-budget-design.spec.ts`
  - change `docs/requirements/monthly-card-spending-design.md`
  - change `e2e/monthly-card-spending-design.spec.ts`
- **Reuse:** the kit's family shape (`ReplyFamily`, `readGuarded`, `typedChecks`) as `profileFamily` uses it; `ChangeCard`, `Changed`, `Field`, `Problem` and the `suggested` prop as `AssistantProfileCard.tsx` does; `REPLY_CHECKS` with `shapeWith` and `marks`; no new card shell or approve path.
- **Risk:** high — implements the rule that no stored figure goes to the answer service and that Approve is off while a problem stands.
- **Verify:**
  - `npx playwright test e2e/assistant-records-income-and-spending.spec.ts -g "E2E-05|E2E-06|E2E-07|E2E-08|E2E-09|E2E-10"` → 6 passed
  - `npx playwright test e2e/subscription-tags-and-budget-design.spec.ts e2e/monthly-card-spending-design.spec.ts e2e/assistant-manages-all-subscriptions-design.spec.ts --workers=1` → all passed
- **Stop-if:** `ReplyKindsMatch` no longer forces the browser check of a new server kind, or `ASSISTANT_FAMILIES` is not the one list the store claims kinds from.
- **Notes:** `moneyFamily` is built here with `income-set` only (`cutOffKinds: ["income-set"]`); the income card needs the family, the browser check and the chat case together to type-check. Loads (`readMoneyData`) are awaited outside the unclear guard (D12). The instruction text of `answer.ts` names `income-set` and its keys.

### Step 4 — The monthly spending, end to end

- **Tests:** E2E-11, E2E-12, E2E-13, E2E-14, E2E-15, E2E-16, E2E-17, E2E-18, E2E-19
- **Depends on:** Step 3
- **Files:**
  - change `src/lib/admin/assistantMoney.ts`
  - change `src/app/components/admin/AssistantMoneyCards.tsx`
  - change `src/lib/admin/assistantClient.ts`
  - change `src/app/components/admin/AssistantChat.tsx`
  - change `src/lib/server/answer.ts`
  - change `e2e/assistant-records-income-and-spending.spec.ts`
- **Reuse:** `matchSource`, `sourceQuestion`, `monthOfWords`, `monthWordTyped`, `monthText` of Step 1; `pickFrom` for the which-one question, so the owner's reply is read on the server as every other which-one question; `approveSpending` of Step 2; the income reading of Step 3 for the shared amount checks.
- **Risk:** high — implements the rules that nothing stored reaches the answer service, that only the owner reaches the route, and that Approve is off while a problem stands.
- **Verify:**
  - `npx playwright test e2e/assistant-records-income-and-spending.spec.ts -g "E2E-11|E2E-12|E2E-13|E2E-14|E2E-15|E2E-16|E2E-17|E2E-18|E2E-19"` → 9 passed
  - `npx playwright test e2e/assistant-records-income-and-spending.spec.ts --workers=1` → 19 passed
- **Stop-if:** `pickFrom` and the `ctx.pick` replay of `assistantStore.ts` do not handle a family that is not a list section.
- **Notes:** the spend kind is added to the existing family (`cutOffKinds` gains `spend-set`). The card id of the proposal is the stored card's id (or `cash`); the model never supplies an id. The old value is read with `readSpendingAmounts` only after the source and month are resolved and valid.

### Step 5 — The `cannot` sentence and the standing documents

- **Tests:** E2E-20
- **Depends on:** Step 4
- **Files:**
  - change `src/lib/admin/assistant.ts`
  - change `e2e/assistant-records-income-and-spending.spec.ts`
  - change `e2e/assistant-writes-study-notes.spec.ts`
  - change `e2e/assistant-manages-subscription-tags.spec.ts`
  - change `e2e/assistant-drafts-blog-posts.spec.ts`
  - change `e2e/assistant-edits-profile.spec.ts`
  - change `e2e/assistant-manages-other-lists.spec.ts`
  - change `e2e/assistant-manages-certifications.spec.ts`
  - change `e2e/assistant-manages-spending-cards.spec.ts`
  - change `e2e/assistant-adds-task.spec.ts`
  - change `e2e/assistant-manages-subscriptions.spec.ts`
  - change `CLAUDE.md`
  - change `Reference.md`
- **Reuse:** the existing `ASSISTANT_MESSAGES.cannot` constant; the nine specs change only their literal copy of the sentence.
- **Risk:** low — one constant and documents; no behaviour changes.
- **Verify:**
  - `npx playwright test e2e/assistant-records-income-and-spending.spec.ts -g "E2E-20"` → 1 passed
  - `npx playwright test e2e/assistant-writes-study-notes.spec.ts e2e/assistant-manages-subscription-tags.spec.ts e2e/assistant-drafts-blog-posts.spec.ts e2e/assistant-edits-profile.spec.ts e2e/assistant-manages-other-lists.spec.ts e2e/assistant-manages-certifications.spec.ts e2e/assistant-manages-spending-cards.spec.ts e2e/assistant-adds-task.spec.ts e2e/assistant-manages-subscriptions.spec.ts --workers=1` → all passed
- **Stop-if:** `git grep` of the old sentence in `e2e/` finds a file not listed above.
- **Notes:** `CLAUDE.md` (the `/api/admin/assistant/` row and the assistant paragraph of Content storage) and `Reference.md` say that the assistant now proposes setting the monthly income and recording a card's or Cash's amount for a month; that the server only reads them (the income through `readMoneyData`, a month's amounts through `readSpendingAmounts`); that the browser saves an approved change through the existing income and spending routes after Approve; that SGD and the current Singapore month are marked "Suggested"; that no stored figure is sent to the answer service; and that nothing is published and no saved version is kept.

### Step 6 — thermos fix (Q1): one whole-word matcher, one escape helper

- **Tests:** none new; structure-only fix, behaviour unchanged. The existing specs of the touched slices must still pass.
- **Depends on:** Step 5
- **Files:**
  - change `src/lib/admin/assistantSectionSpendingCards.ts`
  - change `src/lib/admin/assistantMonth.ts`
  - change `src/lib/admin/assistantSuggest.ts`
- **Reuse:** `wordTyped` of `src/lib/admin/assistantMonth.ts` (the whole-word, case-insensitive, escaped match) and `escapeRegExp` of `src/lib/admin/assistantSuggest.ts`; no new file.
- **Risk:** high — shared assistant matching code used by several sections.
- **Done when:**
  - `typedValues` in `assistantSectionSpendingCards.ts` keeps its blank-currency pass and otherwise returns `wordTyped(currency, instruction)`, imported from `@/lib/admin/assistantMonth`; it holds no `RegExp` and no escape pattern.
  - `assistantSectionSpendingCards.ts` contains no `new RegExp`.
  - `escaped()` no longer exists in `assistantMonth.ts`; `wordTyped` escapes with `escapeRegExp` imported (relative path) from `./assistantSuggest`.
  - `escapeRegExp` in `assistantSuggest.ts` is exported and is the only escape-regex function in `src/lib/admin/` (a `git grep` of the escape pattern finds one place).
  - `assistantMonth.ts` still uses relative imports only, and `monthWordTyped` and `wordTyped` keep their signatures and results.
  - No section-specific word is added to `assistantMonth.ts` or `assistantSuggest.ts`; no design rule text is widened.
- **Verify:**
  - `npm run typecheck`
  - `npm run lint:new`
  - `npx playwright test e2e/assistant-records-income-and-spending.spec.ts e2e/assistant-manages-spending-cards.spec.ts e2e/assistant-manages-friend-repayments.spec.ts --workers=1` → all passed
  - `npx playwright test e2e/assistant-suggests-list-fields.spec.ts e2e/assistant-suggests-task-fields.spec.ts e2e/assistant-suggests-note-and-subscription-fields.spec.ts e2e/assistant-suggests-profile-and-post-fields.spec.ts --workers=1` → all passed
- **Stop-if:** importing `./assistantSuggest` from `assistantMonth.ts` makes a plain-Node test load fail or creates an import cycle; no e2e file may be changed.

## Version history

| Version | Date | Change |
| ------- | ---- | ------ |
| 2 | 2026-12-18 | Appended Step 6 (thermos fix Q1: one whole-word matcher and one escape helper); no earlier text changed. |
