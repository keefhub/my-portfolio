# Assistant Manages Friend Repayments — Feature Specification

> Story: [story.md](story.md). Impact: [impact.md](impact.md). Design: docs/requirements/assistant-manages-all-subscriptions-design.md (slice `assistant-manages-friend-repayments`).
> Version 4 · 2026-12-18

## 1. Scenarios

The story's Gherkin scenarios are the acceptance criteria. They are not copied here; each is named and given the test rows that prove it.

| Scenario (story.md) | Test rows |
| --- | --- |
| Owner records a repayment with the month named | E2E-02, E2E-03 |
| Owner records a repayment without naming the month | E2E-01, E2E-04 |
| Owner changes a repayment | E2E-06 |
| Owner deletes a repayment only after a separate confirmation | E2E-07 |
| Owner asks for an amount the section cannot hold | E2E-05, E2E-09 |
| Owner's wording fits more than one repayment | E2E-08 |
| Owner rejects a repayment proposal | E2E-10 |
| Stored repayment details stay on the site | E2E-11, E2E-15 |

Rows not tied to one scenario: E2E-12 (saving fails, stale), E2E-13 (empty, blank, nothing to change, a source that is not one card), E2E-14 (the model's words not typed), E2E-16 (presentation), E2E-17 (the `cannot` sentence), E2E-18 (the instruction text names the kinds).

## 2. Decisions

- D1 — Repayments become one more list section of the assistant's list kit, key `spending-offsets`, noun "repayment", entry id the repayment id; no family, card component or approve path of its own (design "Shape", B9, B10). [auto]
- D2 — A missing month is the current Singapore month (`currentSpendingMonth(ctx.today)`), shown marked "Suggested"; a typed month is never marked. The mark is the existing policy `"default"` of `SUGGEST_FIELDS` on the new subject `spending-offsets`. [human: intent §4]
- D3 — No currency is typed or stored on a repayment. It takes its card's currency, Cash takes the income's currency (SGD with no income, `cashCurrency`), no conversion. The content carries the currency for display only (`toData` never holds it). A currency the owner types is not read. [auto]
- D4 — This slice overrides the earlier ruling that the assistant never reads or writes repayments; `CLAUDE.md` is amended in Step 3 and the older design rules that forbid it are widened to exactly the files this feature adds or changes, in the Step that first breaks each. [human: intent §4]
- D5 — The model sends `note`, `amount`, `source` (the card or Cash words as typed) and `month` (the month words as typed), each null when the owner did not say it. It never sends an id, a card name it was not given, a currency or a stored value. A note, amount, source or month the owner did not type is the unclear reply (the typed-in check), so no default is ever the model's guess. [auto]
- D6 — The server resolves the typed source through `matchSource` against the cards of a fresh `readMoneyData`, and the typed month through `monthOfWords(value, ctx.today)`. A source that is not one single card or Cash is the one `ask` question of `sourceQuestion` ("anything but one match", design); a source never named on an add is the same question, asked after the note and amount (`askAmong` is `["note","amount"]`). The assistant never picks a source the owner did not name. [auto]
- D7 — A month the section cannot read (`monthOfWords` answers null, or the year is outside 2000 to 2100) stays as the owner typed it and is the marked problem `Choose a month from January 2000 to December 2100.` on the Month row; the model's words are never replaced by the current month. [auto]
- D8 — Values follow `checkOffset` (note 1 to 100 characters, amount above 0 up to 1,000,000,000 with at most two decimals, a valid month), worded by `offsetProblemMessage`; the first problem is shown on its row and Approve is off. A duplicate note is allowed (two "Alex" repayments are normal), so the section sets no `uniqueName` and `sameEntry` never matches. [human: intent §2.4]
- D9 — A repayment is found by its note like every list target (`findTarget`: an exact note ignoring capitals first, then a note that contains the words; a blank target finds nothing). Several matches give the which-one question whose lines name each by note, month and amount; the lines are also the labels the owner's reply is read against, so "November" or "the second" picks one on the server and sends nothing to the answer service. This replaces, for every section that gives `disambiguate`, the plain labels in `findEntry` with those lines. [auto]
- D10 — A change keeps every value the owner did not mention (note, amount, source, month, and so the currency of the stored source). A change that names a source resolves it as in D6; moving a repayment to another card shows the Source row changed and the Amount row's currency follow the new card. [auto]
- D11 — Approve saves through the repayments route only (`createHttpSpendingStore` `addOffset`, `changeOffset`, `removeOffset`) after a fresh read and an exact compare of note, amount, source and month (the approve core); a delete needs the separate confirmation. The route's "repayment gone" and "card gone" answers are both the approve core's gone (`The repayment no longer exists. Nothing was saved.`), which is the usual message for a card removed meanwhile. A failed save is the usual not-saved text with the proposal kept. [auto]
- D12 — The kit gains two small generic pieces, used here first: `suggestDefaults` may be a function of the Singapore day (the object form keeps working), and a section's resolver receives `ctx.today`. [auto]
- D13 — The server reads the repayments through `readMoneyData` (cards and income give each entry's source label and currency); the read is fresh per request and read-only; a failed read is the plain unavailable reply with nothing proposed. No stored note, amount, card name or id goes to the answer service (design B3); the instruction text names the three kinds and their keys only. [human: intent §5]
- D14 — No saved version, no publish, no public page, no outside service beyond the existing answer-service request. `assistantQuestion.ts` is not changed: `missingQuestion` already shows an unlisted fact name as written, so `note` and `amount` read as they are. [auto]
- D15 — Older rules widened, each in the Step that first breaks it, in the older design file and its spec test alike, adding only the files this feature adds or changes: `spending-friend-offsets` B2 (the texts `spending-offsets` / `spending_offsets` in `assistantSuggest.ts` from Step 1, and in `assistantMoneyApprove.ts`, `assistantListSections.ts`, `assistantSectionSpendingOffsets.ts` and `assistantBoard.ts` from Step 2), B6 and B7 (the repayment words also in `assistantSuggest.ts` from Step 1, in those Step 2 files, in `answer.ts` for its instruction text only from Step 3, and in `assistant.ts` for the `cannot` sentence only from Step 4); `monthly-card-spending` B5 (the word `spending` in the new descriptor file, Step 2). [auto]
- D16 — Taxonomy sweep (story assumption 12). Empty and zero: E2E-13, E2E-05. Boundaries: 100 and 101 characters, amounts 1,000,000,000 and 1,000,000,000.01 (E2E-09). Many matches: E2E-08. Failure: E2E-12. Permissions and stored details: E2E-11. Navigation, offline: not applicable (the chat is never stored, E2E-10). Time: E2E-04. Presentation: E2E-16. Multi-actor: E2E-12. [auto]

## 3. Contract

### Data

```ts
// src/lib/admin/assistantSectionSpendingOffsets.ts (relative-free @/ imports like the cards section)
export type OffsetDraft = { note: string; amount: number; source: string; sourceLabel: string; currency: string | null; month: string };
export const spendingOffsetsSection: SectionDescriptor<OffsetDraft>;
// fields: note (text, role name, both, nullOnAdd), amount (number, plain, both, nullOnAdd), source (text, plain, both, nullOnAdd), month (text, plain, both, nullOnAdd)

// src/lib/admin/assistantMoneyApprove.ts (relative imports; the client by import() on first use)
export const OFFSETS_ENDPOINT = "/api/admin/subscriptions/spending-offsets/";
export type OffsetContent = OffsetDraft;
export type OffsetStoreLike = Pick<SpendingStore, "listOffsets" | "addOffset" | "changeOffset" | "removeOffset">;
export function offsetApprove(store?: OffsetStoreLike): SectionApprove<OffsetContent>;

// src/lib/admin/assistantSectionKit.ts
suggestDefaults?: Readonly<Record<string, string>> | ((today: string) => Readonly<Record<string, string>>);
export type Resolver<C> = (values, ctx: { stored: C | null; loaders: SectionLoaders; today: string }) => Promise<ResolveResult>;
```

The saved repayment is `{ note, amount, source, month }` of the existing route (`POST`, `PUT?id=`, `DELETE?id=`; `source` is a card id or `cash`). Nothing new is stored; no route, table or migration is added (design B4).

Wire (model to server): `{"kind":"repay-add","note":string|null,"amount":number|null,"source":string|null,"month":string|null,"leftOut":string[]}`; `{"kind":"repay-edit","target":string,"set":{"note"?:string,"amount"?:number,"source"?:string,"month"?:string},"leftOut":string[]}`; `{"kind":"repay-delete","target":string}`, all three read when cut off. Wire (server to browser): the existing `list-add`, `list-edit`, `list-delete` replies with `section: "spending-offsets"`; an add's `suggested` may hold `month`.

Resolver (server, before the proposal is built): the typed `source` becomes `source` (id or `cash`), `sourceLabel` (the card's name or `Cash`) and `currency`; the typed `month` becomes `YYYY-MM`. `chainResolvers` is not needed (one resolver).

### Visible text

| Where | Text |
| --- | --- |
| Add | label `Proposed repayment`, title `Add the repayment "Alex"`, rows `Note` = `Alex`, `Amount` = `SGD 80.00`, `Source` = `Visa`, `Month` = `November 2026` |
| Default | the `Month` row carries `Suggested` only when the owner named no month; note, amount and source never carry it |
| Edit | label `Proposed repayment change`, title `Change to the repayment "Alex"`, the changed row shows old and new (`SGD 80.00` to `SGD 90.00`), the others read `Unchanged: …` |
| Delete | label `Proposed repayment deletion`, title `Delete the repayment "Alex"`, rows `Note`, `Amount`, `Source`, `Month`, then Approve; confirm question `Delete "Alex"? This cannot be undone.` |
| Done | `Repayment added.`, `Repayment saved.`, `Repayment deleted.`; `The repayment was not saved. Try again.`; `The repayment was not deleted. Try again.`; `The repayment no longer exists. Nothing was saved.`; `The repayment changed since the proposal was made. Nothing was saved. Ask again for a fresh proposal.`; `Nothing was changed.`; `Nothing was deleted.` |
| Problems (on the row) | Note: `The note is required. Use 1 to 100 characters.`, `Remove the character that cannot be saved.`; Amount: `The amount is not valid. Use a number above 0 up to 1,000,000,000 with at most two decimals.`; Month: `Choose a month from January 2000 to December 2100.` |
| Not found | `No repayment matching "Alex" was found. Nothing was changed.` |
| Nothing to change | `That would not change the repayment. Nothing was changed.` |
| Which one | `Which repayment do you mean: "Alex (November 2026, SGD 80.00)" or "Alex (October 2026, USD 60.00)"? Nothing was changed.` (no Approve; each line is `Note (Month Year, CUR 0.00)` with `CUR 0.00` made by `amountText`; the example is Visa, an SGD card, and Amex, a USD card) |
| Missing facts | `What is the amount of the repayment "Alex"?`; with no note `What are the note and amount of this repayment?` (reason `ask`) |
| Source question | `What is the card (Visa, Amex or Cash) of the repayment "Alex"?` (the cards of the list, then Cash; reason `ask`; asked when the source is not named, matches no card or matches several) |
| Unclear | `The assistant could not prepare a repayment change from that. Nothing was changed. Try rewording it.` |
| `cannot` | `The assistant cannot do that yet. It can add, change or delete a task, a certification, an experience entry, a project or a tech stack category, change the profile, draft, change or delete a blog post, add, change or delete a study note, add, change or delete a subscription, add, rename or delete a subscription tag or set a subscription's tag, add, rename or delete a spending card, set the monthly income or record a card's or Cash's spending for a month, and add, change or delete a friend repayment.` |

### Shared pieces

- `checkOffset`, `offsetProblemMessage`, `SpendingOffset`, `OffsetInput` (`src/lib/admin/spendingOffsets.ts`): the rules and texts, never copied. `isSpendingMonth`, `spendingMonthReason`, `currentSpendingMonth`, `cashCurrency`, `CASH_SOURCE` (`spending.ts`), `amountText` (`subscriptions.ts`).
- `matchSource(typed, cards)`, `sourceQuestion(noun, label, cards)` (`assistantMoneySource.ts`); `monthOfWords(value, today)`, `monthWordTyped`, `wordTyped`, `monthText` (`assistantMonth.ts`); `readMoneyData` loader and `MoneyData` (`assistantMoneyData.ts`, `assistantBoard.ts`); `findTarget`, `pickFrom`, `missingQuestion`.
- `createHttpSpendingStore` (`spendingClient.ts`): errors `SpendingOffsetGone` and `SpendingOffsetCardGone` map to the approve core's gone, as `cardApprove` maps `SpendingCardGone`. `cardApprove` of `assistantMoneyApprove.ts` is the pattern for `offsetApprove` (gone mapping, exact compare, re-check before sending); `spendingCardsSection` is the pattern for the descriptor (members, `findOptions`, `blankTargetFindsNothing`, `parse` with its extra display keys, `approve`, `typed`).
- The kit as it stands: `SectionExtras.resolve`, `SectionLoaders`, `suggestDefaults`, `askAmong`, `disambiguate`, `approveSection*`, the delete card, `AssistantListCards.tsx` and `AssistantCardParts.tsx` (the `suggested` prop is the only way "Suggested" is shown); nothing of them is rebuilt.
- `SUGGEST_FIELDS` gains the subject `spending-offsets`: `{ note: "needed-fact", amount: "needed-fact", source: "needed-fact", month: "default" }`.

### Must not

- No new route, table, migration, environment variable, dependency, family, card component or approve path (design B4, B9, B10).
- No stored note, amount, card name or id in the request to the answer service; `answer.ts` imports no `spending`, `subscription`, `assistantBoard` or `assistantMoney` module and holds none of `readMoneyData`, `MoneyData` (B3).
- `addOffset`, `changeOffset`, `removeOffset` appear only in `assistantMoneyApprove.ts`; `spendingClient` is named in an import only there (B2, B12); `spendingStore` is imported by `assistantBoard.ts` only (B1).
- No "Suggested" mark on a note, amount, source, a change or a delete; no currency conversion; no change to the repayments route, its client, the charts or how repayments lower a card's month; no saved version; no publish.
- `assistantSectionSpendingOffsets.ts` contains no `dark:`, raw colour, `localStorage`, `fetch(`, `/api/`, `process.env`, `console.` (B5, B11) and is imported only by `assistantListSections.ts` (B10).

## 4. Test rows

Fixtures: the owner signed in; stand-in database; the model's reply written to the stand-in file (`assistant-reply`) and the requests the stand-in answer service received read back; cards, subscriptions, income and repayments seeded through their routes (`/api/admin/subscriptions/cards/`, `/api/admin/subscriptions/income/`, `/api/admin/subscriptions/spending-offsets/`). The assistant chat is on the Overview: a row that reads the Repayments area opens Subscriptions and returns to the Overview (its nav button) before the next instruction. "Reload" is `page.reload()` of the panel; the Subscriptions section's Repayments area (month chosen) is the check of what is listed, and `GET /api/admin/subscriptions/spending-offsets/` the check of what is stored. Viewport 1280 unless stated. Cards are `Visa` (SGD) and `Amex` (USD); there is no income unless a row says so. "The Singapore month" is read from the server clock (`GET /api/admin/tasks/time/`, `now`) and formatted in Asia/Singapore as `YYYY-MM`, its text as `monthText`.

| ID | Scenario | Method | Start | Action | Expected |
| --- | --- | --- | --- | --- | --- |
| E2E-01 | Owner records a repayment without naming the month | e2e | `assistantSuggest.ts` loaded in plain Node | call `suggestedKeys("spending-offsets", { note: "Alex", amount: 80, source: "Visa", month: "2026-12" }, "Alex paid me back 80 on Visa")`, the same with `month: "November"` and the words `... on Visa in November`; `missingFacts("spending-offsets", { note: "", amount: null, source: null, month: null }, ["note", "amount"])`; the same with `{ note: "Alex", amount: 80, source: null, month: null }` and no `among`; the guard `isSuggestedKeys(["month"])` | the marks are `["month"]` and `[]`; the missing facts are `["note", "amount"]` and `["source"]`; the guard accepts `["month"]` |
| E2E-02 | Owner records a repayment with the month named | e2e | cards Visa and Amex; reply `{"kind":"repay-add","note":"Alex","amount":80,"source":"Visa","month":"November","leftOut":[]}`; today is in 2026-12 | owner types `Alex paid me back 80 on Visa in November`; read the card; `GET` the repayments route; press Approve; reload with November 2026 chosen | the card shows `Proposed repayment`, `Add the repayment "Alex"`, `Note` = `Alex`, `Amount` = `SGD 80.00`, `Source` = `Visa`, `Month` = `November 2026` with no `Suggested` on any row, Approve on; stored repayments before Approve are `[]`; the chat says `Repayment added.`; after reload `Alex` 80.00 on `Visa` is listed under `Repayments`; the stored repayment is `{ note: "Alex", amount: 80, month: "2026-11" }` with the id of Visa as its source |
| E2E-03 | Owner records a repayment with the month named | e2e | cards as above; income `{ amount: 3000, currency: "USD" }`; replies in turn: add `Bea` 12.5 `Amex` month `2025-03`; add `Cy` 7 `Cash` month `March 2025`; add `Di` 9 `Visa` month `Nov` | ask each, read each card | `Amount` = `USD 12.50` and `Month` = `March 2025`; `Amount` = `USD 7.00` (Cash takes the income's currency) and `Month` = `March 2025`; `Month` = the most recent November up to the Singapore month; no `Suggested` anywhere |
| E2E-04 | Owner records a repayment without naming the month | e2e | card Visa; reply `repay-add` with note `Alex`, amount 80, source `Visa`, month null | owner types `Alex paid me back 80 on Visa`; read the card; press Approve; reload with the Singapore month chosen | `Month` shows the Singapore month's text with the mark `Suggested`; `Note`, `Amount` and `Source` have none; no question is asked; after Approve and reload the repayment is listed under the Singapore month and stored with `month` = the Singapore month |
| E2E-05 | Owner asks for an amount the section cannot hold | e2e | card Visa; instruction pattern `Alex paid me back <amount> on Visa in November` (for the months `... on Visa in last month` and `... on Visa in March 1999`; for the notes `A` repeated 100 or 101 times replaces `Alex`); replies in turn, each with its amount or month typed in the instruction: amount `0`; `1000000000`; `1000000000.01`; `1.234`; note of 100 characters; note of 101 characters; month `last month`; month `March 1999`; count requests to the repayments route | ask each in turn, read each card | `0`, `1000000000.01` and `1.234` show `Amount` with `The amount is not valid. Use a number above 0 up to 1,000,000,000 with at most two decimals.` and Approve disabled; `1000000000` shows `SGD 1,000,000,000.00` with no problem and Approve on; the 100-character note has no problem and the 101-character one shows `The note is required. Use 1 to 100 characters.`; `last month` and `March 1999` show the typed month with `Choose a month from January 2000 to December 2100.`; no request but `GET` reached the repayments route |
| E2E-06 | Owner changes a repayment | e2e | repayment `Alex` 80 on Visa for 2026-11 and Netflix paid by Visa; reply `{"kind":"repay-edit","target":"Alex","set":{"amount":90},"leftOut":[]}` for `change Alex's repayment to 90`; then reply setting `source` `Amex` for `move Alex's repayment to Amex`; then `set: { note: "Alexa" }` for `rename Alex's repayment to Alexa`; count requests to the repayments route | ask the first, read the card, press Approve and reload; then ask the second and the third in turn and read each card (a proposal is approved before the next is asked, since an earlier proposal is marked `Replaced` and loses its buttons) | first: `Change to the repayment "Alex"`, `Amount` changed `SGD 80.00` to `SGD 90.00`, `Note`, `Source` and `Month` read `Unchanged: …`, no `Suggested`; the chat says `Repayment saved.`; after reload the repayment shows 90.00 with note, source and month as before and exactly one `PUT` carried `{ note: "Alex", amount: 90, source: <Visa id>, month: "2026-11" }`; second card: `Source` changed `Visa` to `Amex` and `Amount` reads `USD 90.00`; third: `Note` changed `Alex` to `Alexa` only |
| E2E-07 | Owner deletes a repayment only after a separate confirmation | e2e | repayment `Alex` on Visa for 2026-11; reply `{"kind":"repay-delete","target":"Alex"}`; count `DELETE` requests | owner types `delete Alex's repayment`; read the card; press Approve; read the confirm; read the stored repayments; press Confirm; reload; then repeat and press Decline | the card shows `Delete the repayment "Alex"` with rows `Note`, `Amount`, `Source`, `Month`; after Approve the confirm reads `Delete "Alex"? This cannot be undone.`, no `DELETE` was sent and the repayment is still stored; after Confirm the chat says `Repayment deleted.` and after reload the repayment is gone; after Decline the chat says `Nothing was deleted.` and it is still stored |
| E2E-08 | Owner's wording fits more than one repayment | e2e | repayments `Alex` 80 on Visa for 2026-11 and `Alex` 60 on Amex for 2026-10; reply `repay-delete` target `Alex`; count requests the stand-in answer service received and `DELETE` requests | owner types `delete Alex's repayment`; read the answer; owner types `November`; read the card; then start again and answer `the second one` | the first answer is `Which repayment do you mean: "Alex (November 2026, SGD 80.00)" or "Alex (October 2026, USD 60.00)"? Nothing was changed.` with no Approve and no write; `November` gives the delete card for the November repayment; `the second one` gives the October one; the service received exactly one request per instruction; nothing is deleted |
| E2E-09 | Owner asks for an amount the section cannot hold | e2e | card Visa; reply `repay-add` with amount `0` for `Alex paid me back 0 on Visa in November` | owner types it; read the card; try to press Approve; reload | `Amount` shows `SGD 0.00` with the amount problem text, `Approve` is present and disabled, no request but `GET` reached the repayments route and no repayment is listed after reload |
| E2E-10 | Owner rejects a repayment proposal | e2e | repayment `Alex` 80 on Visa; one proposal on screen for each of: add, change, delete (Approve pressed, confirmation shown) | press Reject on the first two and Decline on the third; reload each time | `Nothing was changed.` for the first two and `Nothing was deleted.` for the third; no request but `GET` reached the repayments route; after reload the repayments are exactly `Alex` 80 on Visa |
| E2E-11 | Stored repayment details stay on the site | e2e | repayments `Zq-Repay-Note` 41.23 on card `Zq-Card-Hidden` (EUR); a subscription `Netflix Premium 4K` at 17.35; an income of 5555; a signed-out request and a signed-in non-owner request to the assistant route | send both requests; then in one chat the owner types `delete the Zq-Repay-Note repayment` (reply a delete), `Zq paid me back 8 on Zq-Card-Hidden` (reply an add with note `Zq`, amount 8, source `Zq-Card-Hidden` and month null) and a change (a follow-up carries the earlier turns, so the model's earlier reply texts echo the typed words); read the requests the stand-in received; `GET` the publish status; read `/`, `/blog/`, `/rss.xml` and `/sitemap.xml` | both refused before anything is read or sent (401 signed out, 403 non-owner); the received requests hold none of `41.23`, `Netflix Premium 4K`, `17.35`, `5555`, and, once the typed instructions and the earlier-turn reply texts (the model's own echo of what the owner typed) are removed from them, none of `Zq-Repay-Note` and `Zq-Card-Hidden`; the publish status lists no repayment change and no public page or feed holds a repayment word or `Zq-Repay-Note` |
| E2E-12 | Saving an approved change fails or is stale (no scenario of its own) | e2e | cases: A add proposal, the repayments route answers 500 to the first `POST`; B change proposal, the repayment deleted through the route; C change proposal, the repayment changed to amount 70 through the route; D change proposal, the card deleted through the cards route; E add proposal, Approve pressed twice at once | press Approve in each case; reload after A and E | A: `The repayment was not saved. Try again.`, the proposal stays with Approve on, nothing stored; B and D: `The repayment no longer exists. Nothing was saved.`; C: `The repayment changed since the proposal was made. Nothing was saved. Ask again for a fresh proposal.` and the stored amount is 70; E: the repayment is stored once |
| E2E-13 | Empty, blank and unmatched wording (no scenario of its own) | e2e | no repayments; replies: edit target `Alex`; delete target `Alex`; delete with target ` `; then (repayment `Alex` 80 on Visa) edit target `Alex` with `set: { amount: 80 }`; add with note `Alex`, amount 80, source null; add with source `Vis`; add with source `Zed`; add with note null and amount 80; add with note `Alex` and amount null | ask each in turn with the instructions `change Alex's repayment to 90` (the first edit reply sets amount 90), `delete Alex's repayment`, `delete the repayment`, `change Alex's repayment to 80`, `Alex paid me back 80`, `Alex paid me back 80 on Vis`, `Alex paid me back 80 on Zed`, `I was paid back 80` (note null), `Alex paid me back` (amount null) | `No repayment matching "Alex" was found. Nothing was changed.` for the first two and `No repayment matching "" was found. Nothing was changed.` for the blank one; `That would not change the repayment. Nothing was changed.`; the source question `What is the card (Visa, Amex or Cash) of the repayment "Alex"?` for a null source and for `Zed`; for `Vis` (a part of one name) the one card Visa is used and its card shows `Source` = `Visa`; `What are the note and amount of this repayment?` and `What is the amount of the repayment "Alex"?`; none has Approve |
| E2E-14 | The model's words not typed (no scenario of its own) | e2e | card Visa; replies: add with note `Alex` for `add a repayment of 80 on Visa`; add with amount 90 for `Alex paid me back 80 on Visa`; add with source `Visa` for `Alex paid me back 80`; add with month `November` for `Alex paid me back 80 on Visa`; edit `Alex` setting amount 99 for `change Alex's repayment to 90` | ask each | each answer is `The assistant could not prepare a repayment change from that. Nothing was changed. Try rewording it.`; nothing but `GET` reaches the repayments route; no value the owner did not type is shown on a card |
| E2E-15 | Stored repayment details stay on the site (failed read) | e2e | the E2E-11 data; reply a delete for `Zq-Repay-Note`; then the repayments route answers 500 to `GET` | owner types `delete the Zq-Repay-Note repayment`; then repeat with the failing read | the chat shows the delete card first; with the failing read it shows `The assistant is not available right now. Nothing was changed.`, no Approve, and the repayment is still stored after reload |
| E2E-16 | Presentation (no scenario of its own) | e2e | a 100-character note proposal, the which-one question of E2E-08 and the problem of E2E-05 on screen | read them at 375 px wide in the light and the dark theme | the chat's `scrollWidth` is not above its `clientWidth`; the long note wraps; the problems and the `Suggested` mark are visible text, not colour alone |
| E2E-17 | The `cannot` sentence (no scenario of its own) | e2e | owner signed in; the reply is the plain `cannot` kind | owner types `play some music` | the chat shows the `cannot` sentence of the Contract exactly, naming friend repayments |
| E2E-18 | The instruction text names the kinds (no scenario of its own) | e2e | owner signed in; the plain `cannot` reply; the requests the stand-in answer service received | owner types `play some music`; read the received request's instruction text | the text names `repay-add`, `repay-edit`, `repay-delete` and the keys `note`, `amount`, `source`, `month`, and holds none of the seeded stored values |

## 8. Steps

## Phase 1 — The assistant manages friend repayments

**Delivers:** the owner can add, change and delete friend repayments through the assistant, each saved only after Approve (a delete after a separate confirmation) through the existing repayments route, with a missing month defaulting to the Singapore month marked "Suggested".

### Step 1 — The suggestion subject and the kit's day-based default

- **Tests:** E2E-01
- **Depends on:** none
- **Files:**
  - change `src/lib/admin/assistantSuggest.ts`
  - change `src/lib/admin/assistantSectionKit.ts`
  - change `src/lib/admin/assistantLists.ts`
  - change `docs/requirements/spending-friend-offsets-design.md`
  - change `e2e/spending-friend-offsets-design.spec.ts`
  - change `e2e/spending-friend-offsets-acceptance.spec.ts`
  - add `e2e/assistant-manages-friend-repayments.spec.ts`
- **Reuse:** `SUGGEST_FIELDS` and the policy `"default"` (the cards slice added it); `buildReply` of `assistantLists.ts` already applies `suggestDefaults` before `missingFacts`.
- **Risk:** low — a table entry and two widened types; every existing section passes an object default and ignores `today`.
- **Verify:**
  - `npx playwright test e2e/assistant-manages-friend-repayments.spec.ts -g "E2E-01"` → 1 passed
  - `npx playwright test e2e/assistant-manages-spending-cards.spec.ts e2e/assistant-manages-subscriptions.spec.ts e2e/assistant-manages-subscription-tags.spec.ts e2e/spending-friend-offsets-design.spec.ts e2e/spending-friend-offsets-acceptance.spec.ts e2e/assistant-manages-all-subscriptions-design.spec.ts --workers=1` → all passed
- **Stop-if:** `SUGGEST_FIELDS` has no policy `"default"`, or `assistantLists.ts` no longer reads `suggestDefaults` before `missingFacts`.
- **Notes:** add the subject `spending-offsets` (Contract, Shared pieces) and add it to `SuggestSubject`. In the kit, `suggestDefaults` may also be a function of today and `Resolver`'s `ctx` gains `today: string`. In `assistantLists.ts`, `readListReply`'s context gains `today: string` (the family passes its `ReaderContext`, which has it), the function form is called with it and `resolveValues` hands it to the resolver. The existing resolvers (`resolveSubscriptionPayment`, `resolveSubscriptionTag`) need no change. The design file, its spec and the acceptance spec are widened (D15) for `assistantSuggest.ts` only. The new spec file starts with the shared fixtures and E2E-01; later Steps add to it.

### Step 2 — Repayments as a list section

- **Tests:** E2E-02, E2E-03, E2E-04, E2E-05, E2E-06, E2E-07, E2E-08, E2E-09, E2E-10, E2E-11, E2E-12, E2E-13, E2E-14, E2E-15, E2E-16
- **Depends on:** Step 1
- **Files:**
  - add `src/lib/admin/assistantSectionSpendingOffsets.ts`
  - change `src/lib/admin/assistantMoneyApprove.ts`
  - change `src/lib/admin/assistantListSections.ts`
  - change `src/lib/admin/assistantLists.ts`
  - change `src/lib/admin/assistantSectionKit.ts`
  - change `src/lib/server/assistantBoard.ts`
  - change `docs/requirements/spending-friend-offsets-design.md`
  - change `e2e/spending-friend-offsets-design.spec.ts`
  - change `e2e/spending-friend-offsets-acceptance.spec.ts`
  - change `docs/requirements/monthly-card-spending-design.md`
  - change `e2e/monthly-card-spending-design.spec.ts`
  - change `e2e/assistant-manages-friend-repayments.spec.ts`
- **Reuse:** the cards section `assistantSectionSpendingCards.ts` is the pattern for the descriptor and `cardApprove` for `offsetApprove`; `matchSource`, `sourceQuestion`, `monthOfWords`, `wordTyped`, `monthText`, `checkOffset`, `offsetProblemMessage`, `amountText`, `readMoneyData`, the kit's `resolve`, `typed`, `disambiguate`, `askAmong`, `suggestDefaults` and the existing list cards, approve and confirm path; no family, card component or approve path of its own.
- **Risk:** high — implements the rules that a saved repayment change needs Approve (a delete a separate confirmation), that an amount, note or month the section cannot hold cannot be approved, that the assistant never picks a source the owner did not name, and that no stored value reaches the answer service.
- **Verify:**
  - `npx playwright test e2e/assistant-manages-friend-repayments.spec.ts -g "E2E-02|E2E-03|E2E-04|E2E-05|E2E-06|E2E-07|E2E-08|E2E-09|E2E-10|E2E-11|E2E-12|E2E-13|E2E-14|E2E-15|E2E-16"` → 15 passed
  - `npx playwright test e2e/assistant-manages-spending-cards.spec.ts e2e/assistant-manages-subscriptions.spec.ts e2e/assistant-manages-subscription-tags.spec.ts e2e/assistant-asks-when-unsure.spec.ts e2e/assistant-manages-all-subscriptions-design.spec.ts e2e/monthly-card-spending-design.spec.ts e2e/spending-friend-offsets-design.spec.ts e2e/spending-friend-offsets-acceptance.spec.ts --workers=1` → all passed
- **Stop-if:** `SpendingStore` has no `addOffset`, `changeOffset` and `removeOffset`, or `readMoneyData` no longer answers `cards`, `offsets` and `income`; or `findTarget` prefers a contained note over an exact one; or a Step 1 hook (`today` in the resolver, the function `suggestDefaults`) is missing.
- **Notes:** add `A + "AssistantMoneyCards.tsx"` to the allow-list of `DESIGN-B5` in `e2e/monthly-card-spending-design.spec.ts` (that file already holds the word and the test fails on the branch's last commit, so this corrects the older test, not the file); a delete card renders its rows as a description list, so E2E-07 checks them by their visible text; the descriptor's content is `OffsetDraft`; its model kinds are `repay-add`, `repay-edit`, `repay-delete` (flattened set, all read when cut off), registered by adding `"spending-offsets": resolve(spendingOffsetsSection)` to the `SECTIONS` table of `assistantListSections.ts` as the cards section is; rows `Note`, `Amount` (`amountText(currency, cents)`, raw the amount with its currency, so a move to a card of another currency shows the row changed), `Source` (the label, raw the id) and `Month` (`monthText` when valid, else as typed; raw the month); `check` runs `checkOffset` and puts its one problem on the Note, Amount or Month row; `edit` keeps every unmentioned stored value, and when an edit moves the source the Amount row's currency is the new card's, or `cashCurrency(income)` for Cash (SGD with no income); `rules`: `findOptions` `{ containsOnly: false, blankFindsNothing: true }`, `blankTargetFindsNothing`, no `uniqueName`, `acceptsProblems` for the four row keys; `sameEntry` never matches; `askAmong` `["note","amount"]`; `suggestDefaults` a function of today giving `{ month: currentSpendingMonth(today) }`; `typed` accepts a number as typed when a number of the instruction (commas removed) has that value, a source or month as typed when the instruction holds its words as a whole word (a blank passes, `monthWordTyped` for the month); `disambiguate` gives `Note (Month Year, CUR 0.00)` for every entry (`CUR 0.00` is `amountText`). The kit `assistantSectionKit.ts` gains one optional `SectionExtras` option `askTogether?: boolean` (comment: when the first asked fact is missing, every asked fact is asked in one question, the ones given included); the repayments descriptor sets it, and `assistantLists.ts` reads it from `sectionOf(section)` where it decides what the missing-fact question names. Both `assistantLists.ts` and `assistantSectionKit.ts` are generic files and must stay free of section names: none of `repayment`, `spendingOffset`, `spending_offsets`, `spending-offsets`, `offsetCents` may appear in them (no hard-coded `ASK_TOGETHER` set of sections), and neither is added to any older design or acceptance allow-list. In `assistantLists.ts` only `findEntry` and that read of `askTogether` change: it labels a `many` result with the section's `disambiguate` lines when the section gives them (D9; `buildReply` already uses them for the which-one question, so only the labels the owner's reply is read against change, and for subscriptions from identical plain labels to the lines). `parse` accepts the display keys `sourceLabel` and `currency`, `toData` and the save never hold them; `fromData` reads the stored `{ note, amount, source, month }`. The resolver reads `readMoneyData` only when a source or month is typed or the add names no source, and answers the `ask` of `sourceQuestion` (D6). `offsetApprove` loads through `listOffsets`, saves through `addOffset`, `changeOffset` (all four values) and `removeOffset`, compares note, amount, source and month exactly, re-checks with `checkOffset` before sending, and maps `SpendingOffsetGone` and `SpendingOffsetCardGone` to gone. `SECTION_READERS["spending-offsets"]` reads `readMoneyData` and answers each repayment with `sourceLabel` (the card's name or `Cash`) and `currency` (the card's, or `cashCurrency(income)`). The older designs are widened as D15 says, in the design file and its spec test alike, only for what this Step's files break (the other design specs of Verify must pass). Never add a `###` slice heading, an `Adds:` or a `Changes:` list to `docs/requirements/spending-friend-offsets-design.md` or any other older design: two designs would then name this slice and the conveyor refuses the Step with `design-ambiguous`; this slice is named only by `assistant-manages-all-subscriptions-design.md`. Widen the way its B2 and B7 already are: in B6 of `spending-friend-offsets-design.md` add a sentence, with the parenthesis "(widened by the assistant-manages-friend-repayments feature, which names these files)", that also allows exactly `src/lib/admin/assistantSectionSpendingOffsets.ts`, `src/lib/admin/assistantMoneyApprove.ts`, `src/lib/admin/assistantListSections.ts`, `src/lib/server/assistantBoard.ts` and `src/lib/admin/assistantSuggest.ts`; in B7 of the same file and of its spec the same exact files (the first three are new to its exclusion list; the other two already are) are excluded from the "no repayment word" check. In `e2e/spending-friend-offsets-design.spec.ts`, DESIGN-B6 gets those same exact files as an explicit extra allow list added to the files the design's Slices list, every other part of the assertion unchanged, and DESIGN-B7 gets the three new files in its exclusion list. `src/lib/admin/assistantLists.ts` and `src/lib/admin/assistantSectionKit.ts` hold no repayment words and are added to no allow-list. `e2e/spending-friend-offsets-acceptance.spec.ts` gets the same allow-list edit in its last check, and no other line.

### Step 3 — The instruction text names the kinds

- **Tests:** E2E-18
- **Depends on:** Step 2
- **Files:**
  - change `src/lib/server/answer.ts`
  - change `docs/requirements/spending-friend-offsets-design.md`
  - change `e2e/spending-friend-offsets-design.spec.ts`
  - change `e2e/spending-friend-offsets-acceptance.spec.ts`
  - change `e2e/assistant-manages-friend-repayments.spec.ts`
- **Reuse:** the existing instruction text of `answer.ts` for the other list sections, edited in place; no second text.
- **Risk:** high: it is the one place text reaches the answer service (B3); no import is added.
- **Verify:**
  - `npx playwright test e2e/assistant-manages-friend-repayments.spec.ts -g "E2E-18"` → 1 passed
  - `npx playwright test e2e/assistant-manages-all-subscriptions-design.spec.ts e2e/spending-friend-offsets-design.spec.ts e2e/spending-friend-offsets-acceptance.spec.ts e2e/assistant-manages-spending-cards.spec.ts --workers=1` → all passed
- **Stop-if:** `answer.ts` would need to import a `spending`, `subscription`, `assistantBoard` or `assistantMoney` module.
- **Notes:** the text names the three kinds and their keys, says each key is null when the owner did not say it, and holds no stored value. The older design file and specs are widened for `answer.ts` (instruction text only).

### Step 4 — The `cannot` sentence and the standing documents

- **Tests:** E2E-17
- **Depends on:** Step 3
- **Files:**
  - change `src/lib/admin/assistant.ts`
  - change `docs/requirements/spending-friend-offsets-design.md`
  - change `e2e/spending-friend-offsets-design.spec.ts`
  - change `e2e/spending-friend-offsets-acceptance.spec.ts`
  - change `CLAUDE.md`
  - change `Reference.md`
  - change `e2e/assistant-writes-study-notes.spec.ts`
  - change `e2e/assistant-manages-subscription-tags.spec.ts`
  - change `e2e/assistant-drafts-blog-posts.spec.ts`
  - change `e2e/assistant-edits-profile.spec.ts`
  - change `e2e/assistant-manages-other-lists.spec.ts`
  - change `e2e/assistant-manages-certifications.spec.ts`
  - change `e2e/assistant-manages-spending-cards.spec.ts`
  - change `e2e/assistant-records-income-and-spending.spec.ts`
  - change `e2e/assistant-adds-task.spec.ts`
  - change `e2e/assistant-manages-subscriptions.spec.ts`
  - change `e2e/assistant-manages-friend-repayments.spec.ts`
- **Reuse:** the existing `ASSISTANT_MESSAGES.cannot` constant, edited in place; no second copy of the sentence.
- **Risk:** low — one constant, documentation and ten literals.
- **Verify:**
  - `npx playwright test e2e/assistant-manages-friend-repayments.spec.ts -g "E2E-17"` → 1 passed
  - `npx playwright test e2e/assistant-writes-study-notes.spec.ts e2e/assistant-manages-subscription-tags.spec.ts e2e/assistant-drafts-blog-posts.spec.ts e2e/assistant-edits-profile.spec.ts e2e/assistant-manages-other-lists.spec.ts e2e/assistant-manages-certifications.spec.ts e2e/assistant-manages-spending-cards.spec.ts e2e/assistant-records-income-and-spending.spec.ts e2e/assistant-adds-task.spec.ts e2e/assistant-manages-subscriptions.spec.ts e2e/spending-friend-offsets-design.spec.ts e2e/spending-friend-offsets-acceptance.spec.ts --workers=1` → all passed
  - `npx playwright test e2e/assistant-manages-friend-repayments.spec.ts` → 18 passed
- **Stop-if:** `git grep "set the monthly income or record a card's or Cash's spending"` in `e2e/` finds a spec outside the ten named here.
- **Notes:** the new sentence is the Contract's `cannot` row. The older design file and specs are widened for `assistant.ts` (the `cannot` sentence only; B6, B7). In `CLAUDE.md`, the sentence "read by the assistant only to count what a card delete removes, never written" about the friend repayments becomes "read and written by the assistant: friend repayments are proposed and saved through the existing repayments route after Approve (a delete after Approve and a separate confirmation), the server reads them through `readMoneyData` to find one and to show its old values, none of it is sent to the answer service, a missing month is the current Singapore month marked 'Suggested', nothing is published and no saved version is kept"; the `/api/admin/assistant/` route row and the Content storage paragraph gain the same rule, and the Settings and Routes text change nowhere else. `Reference.md` gains the matching "Assistant friend repayments" paragraph beside the spending cards one.

### Step 5 — thermos fix (Q2): one `goneOn` helper for the four approve paths

- **Tests:** none new (structure only; every existing spec of the touched slices stays green)
- **Depends on:** Step 4
- **Files:**
  - change `src/lib/admin/assistantApproveCore.ts` (adds `goneOn`)
  - change `src/lib/admin/assistantMoneyApprove.ts`
- **Reuse:** `assistantApproveCore.ts` already holds `isGone` and the generic gone handling of the approve core and no section words, so the shared helper goes there; no new file.
- **Risk:** high — the one browser save path of the whole goal.
- **Done when:**
  - `assistantApproveCore.ts` exports `goneOn<T>(names: readonly string[], run: () => Promise<T>): Promise<T>`: it awaits `run`, and when the error is an `Error` whose `name` is in `names` it throws an `Error` carrying `code: "gone"`, otherwise rethrows unchanged; it holds no section-specific word.
  - `orGone`, `cardOrGone` and `offsetOrGone` no longer exist in `assistantMoneyApprove.ts`, and `approveSpending` has no inline try/catch for `SpendingAmountCardGone`.
  - The tag approve calls `goneOn(["SubscriptionTagGone"], …)`, the card approve `goneOn(["SpendingCardGone"], …)`, `approveSpending` `goneOn(["SpendingAmountCardGone"], …)` and the repayment approve `goneOn(["SpendingOffsetGone", "SpendingOffsetCardGone"], …)`; each wrapped call is the same call as before.
  - `assistantMoneyApprove.ts` imports `goneOn` from `./assistantApproveCore` (relative), and `git grep -n 'code: "gone"' src/lib/admin` finds it in `assistantApproveCore.ts` only.
  - The header comment of `assistantMoneyApprove.ts` says it holds the browser save paths of the tag and tag setter, card, income, spending amount and friend repayment approves, one section per store, each with its own endpoint constant, and no longer says it is only about tags.
  - No new file under `src/`: the per-store split is not made, because the locked design tests (`DESIGN-B2`, `DESIGN-B8`, `DESIGN-B12` of `e2e/assistant-manages-all-subscriptions-design.spec.ts` and the allow lists of the other design specs) name `assistantMoneyApprove.ts` as the one file that imports the money clients and calls their save methods, and no locked test may change; the file stays a set of per-store sections over the shared helper.
- **Verify:**
  - `npm run typecheck`
  - `npm run lint:new`
  - `npx playwright test e2e/assistant-manages-friend-repayments.spec.ts e2e/assistant-records-income-and-spending.spec.ts e2e/assistant-manages-spending-cards.spec.ts e2e/assistant-manages-subscription-tags.spec.ts e2e/assistant-manages-all-subscriptions-design.spec.ts e2e/spending-friend-offsets-design.spec.ts e2e/monthly-card-spending-design.spec.ts e2e/subscription-tags-and-budget-design.spec.ts --workers=1` → all passed
- **Stop-if:** a locked spec reads the message text of the gone error ("The tag is gone.", "The card is gone.", "The repayment is gone."); keep that message per call then.

### Step 6 — thermos fix (Q3): one `numberTokens` for the income and the repayment readers

- **Tests:** none new (structure only; every existing spec of the touched slices stays green)
- **Depends on:** Step 5
- **Files:**
  - change `src/lib/admin/assistantMonth.ts` (adds the exported `numberTokens`)
  - change `src/lib/admin/assistantMoney.ts`
  - change `src/lib/admin/assistantSectionSpendingOffsets.ts`
- **Reuse:** `assistantMonth.ts` already holds `wordTyped` and `monthWordTyped`, the "was it typed" checks both readers import, with no section words, so the shared extractor goes there; no new file. The one extractor is the existing one of `assistantMoney.ts` (a leading minus, digits with commas and decimals, commas dropped), which both callers then use.
- **Risk:** high — the typed-number check of two readers that feed the proposal cards.
- **Done when:**
  - `assistantMonth.ts` exports `numberTokens(instruction: string): number[]` with the body now in `assistantMoney.ts` (match `-?\d[\d,]*(?:\.\d+)?` globally, commas removed, `Number`), and holds no section-specific word.
  - `assistantMoney.ts` has no local `numberTokens` and imports it from `./assistantMonth` (relative, in its existing import of that file); its two call sites are unchanged.
  - `assistantSectionSpendingOffsets.ts` has no inline number regex (the `replace(/(\d),(?=\d)/g` and `match(/\d+(?:\.\d+)?/g)` expressions are gone) and `typedValues` calls `numberTokens(instruction).includes(amount)`, imported from `@/lib/admin/assistantMonth` in its existing import of that file.
  - No number-token extractor exists in `src/lib/admin` outside `assistantMonth.ts` (a `git grep` for `match(/-?\\d` and `match(/\\d+` finds none elsewhere).
  - The only behaviour change is the minus sign: an instruction "-5" no longer counts as typing a repayment amount of 5; no locked spec types a negative number for a repayment.
- **Verify:**
  - `npm run typecheck`
  - `npm run lint:new`
  - `npx playwright test e2e/assistant-manages-friend-repayments.spec.ts e2e/assistant-records-income-and-spending.spec.ts e2e/assistant-manages-all-subscriptions-design.spec.ts e2e/spending-friend-offsets-design.spec.ts --workers=1` → all passed
- **Stop-if:** a locked spec types a minus-signed or comma-split number ("-5", "1,2") for a repayment and expects it counted as typed; then keep the sign handling per caller by passing it in, never by a second extractor.

### Step 7 — thermos fix (Q4): one blank-target flag and one unique-name path

- **Tests:** none new (structure only; every existing spec of the touched slices stays green)
- **Depends on:** Step 6
- **Files:**
  - change `src/lib/admin/assistantSectionKit.ts` (removes `blankTargetFindsNothing` from `SectionRules` and `DEFAULT_RULES`)
  - change `src/lib/admin/assistantLists.ts`
  - change `src/lib/admin/assistantListSections.ts`
  - change `src/lib/admin/assistantSectionSpendingCards.ts`
  - change `src/lib/admin/assistantSectionSpendingOffsets.ts`
  - change `src/lib/admin/assistantSectionSubscriptionTags.ts`
- **Reuse:** `SectionRules.findOptions(forDelete).blankFindsNothing` already says that a blank target finds nothing, so the typed check reads it; `uniqueNameProblem`, `sameEntry` and the section's `duplicate` text in `assistantListSections.ts` already hold the duplicate rule, so the one path is made there; no new file.
- **Risk:** high — the typed check and the add and edit proposals of every list section.
- **Done when:**
  - `blankTargetFindsNothing` no longer exists anywhere under `src` (`git grep -n blankTargetFindsNothing src` finds nothing): not in `SectionRules`, `DEFAULT_RULES` or the three section descriptors.
  - The `typed` callback of `readListReply` in `assistantLists.ts` decides a blank target from `sectionOf(section).rules.findOptions(kind === "list-delete").blankFindsNothing` and has no other section test; for the three new sections its `blank ? null : target` result is the same as before.
  - `assistantListSections.ts` has one function that answers whether another entry holds the same name (`sameEntry`) and gives the duplicate text (the section's `duplicate`, else the "is already in the list." sentence); that sentence is written once in the file.
  - `buildAdd` calls that one function once: a section with `rules.uniqueName` puts its text on the first row key as a problem, any other section puts it in `duplicates`; `buildEdit` calls the same function (the edited entry excluded) for the unique-name problem; `buildAdd`'s `!d.rules.uniqueName && entries.some(...)` branch and `uniqueNameProblem` are no longer two copies of the check.
  - The shape returned by `buildAdd` and `buildEdit` and every duplicate text are unchanged.
  - No section-specific word is added to `assistantSectionKit.ts`, `assistantLists.ts` or `assistantListSections.ts`.
  - The one behaviour change, stated: a blank target in a Subscriptions reply (its `findOptions` already says `blankFindsNothing: true`) reads as the not-found reply instead of the unclear reply, as in the three new sections; no locked spec types a blank target for a subscription.
- **Verify:**
  - `npm run typecheck`
  - `npm run lint:new`
  - `npx playwright test e2e/assistant-manages-friend-repayments.spec.ts e2e/assistant-manages-spending-cards.spec.ts e2e/assistant-manages-subscription-tags.spec.ts e2e/assistant-manages-subscription-tags-fix-f1.spec.ts e2e/assistant-manages-subscriptions.spec.ts e2e/assistant-manages-certifications.spec.ts e2e/assistant-manages-other-lists.spec.ts e2e/assistant-manages-all-subscriptions-design.spec.ts e2e/spending-friend-offsets-design.spec.ts e2e/monthly-card-spending-design.spec.ts e2e/subscription-tags-and-budget-design.spec.ts --workers=1` → all passed
- **Stop-if:** a locked spec expects the unclear reply for a blank Subscriptions target, or a duplicate text or a problem row that differs after the merge; then keep that behaviour by a per-section `findOptions` or `duplicate` value, never by a second flag or a second path.

### Step 8 — thermos fix (Q7): the text helpers leave the month file

- **Tests:** none new (structure only; every existing spec of the touched slices stays green; a locked test of `e2e/assistant-records-income-and-spending.spec.ts` still calls `monthWordTyped` of `assistantMonth` by name)
- **Depends on:** Step 7
- **Files:**
  - change `src/lib/admin/assistantText.ts` (adds `wordTyped`, `numberTokens` and `escapeRegExp`)
  - change `src/lib/admin/assistantMonth.ts` (loses the three; keeps `monthWordTyped` as a one-line alias)
  - change `src/lib/admin/assistantSuggest.ts` (imports `escapeRegExp` instead of declaring it)
  - change `src/lib/admin/assistantMoney.ts`
  - change `src/lib/admin/assistantSectionSpendingOffsets.ts`
  - change `src/lib/admin/assistantSectionSpendingCards.ts`
- **Reuse:** `assistantText.ts` already holds the general text helpers of the assistant's reply checkers (`typedIn`, `normalise`, `quotedList`), is client-safe and import-free, so the three helpers move there; no new file. `monthWordTyped` stays in `assistantMonth.ts` because a locked test calls it by name; it is a pass-through note, not a second implementation.
- **Risk:** high — the typed-value checks of the income, spending, repayment and card readers that feed the proposal cards.
- **Done when:**
  - `assistantText.ts` exports `wordTyped(value, instruction)`, `numberTokens(instruction)` and `escapeRegExp(text)` with the bodies they have now, imports nothing outside itself, and holds no section-specific word.
  - `assistantMonth.ts` declares no `wordTyped`, `numberTokens` or `escapeRegExp` and has no import of `./assistantSuggest`; it imports `wordTyped` from `./assistantText` (relative) and keeps only `monthOfWords`, `monthWordTyped` and `monthText`.
  - `monthWordTyped(value, instruction)` is still exported from `assistantMonth.ts`, as the one line `return wordTyped(value, instruction);`.
  - `escapeRegExp` is declared once in `src/lib/admin` (in `assistantText.ts`); `assistantSuggest.ts` imports it from `./assistantText` and no longer declares it, and its own uses are unchanged.
  - `assistantMoney.ts`, `assistantSectionSpendingOffsets.ts` and `assistantSectionSpendingCards.ts` import `wordTyped` and `numberTokens` (where used) from `assistantText` (`./` or `@/lib/admin/` as the file already imports), and import only `monthOfWords`, `monthText` and `monthWordTyped` from `assistantMonth`; no file under `src` imports `wordTyped` or `numberTokens` from `assistantMonth` (`git grep -n "wordTyped\|numberTokens" src` shows declarations only in `assistantText.ts`).
  - No e2e file is changed, and no behaviour changes: the three helpers keep their bodies.
  - `docs/requirements/assistant-manages-all-subscriptions-design.md` and `docs/factory/extension-points.md` name no `wordTyped` or `numberTokens` in `assistantMonth.ts` (checked by `git grep`; none do, so neither file is edited).
- **Verify:**
  - `npm run typecheck`
  - `npm run lint:new`
  - `npx playwright test e2e/assistant-manages-friend-repayments.spec.ts e2e/assistant-records-income-and-spending.spec.ts e2e/assistant-manages-spending-cards.spec.ts e2e/assistant-answers-subscription-questions.spec.ts e2e/assistant-manages-all-subscriptions-design.spec.ts e2e/spending-friend-offsets-design.spec.ts e2e/monthly-card-spending-design.spec.ts --workers=1` → all passed
- **Stop-if:** a locked design test (B5 or B7) fails because `assistantText.ts` is not on its allow list or `escapeRegExp` is pinned to `assistantSuggest.ts`; then keep `escapeRegExp` where the test pins it and move only `wordTyped` and `numberTokens`, never edit the test.

### Step 9 — thermos fix (Q6): the approve file splits by store job

- **Tests:** none new (structure only; no e2e file is added or changed; every existing spec of the touched slices stays green, and the locked `e2e/assistant-records-income-and-spending.spec.ts` still loads `assistantMoneyApprove` by name)
- **Depends on:** Step 8
- **Files:**
  - add `src/lib/admin/assistantTagApprove.ts`
  - add `src/lib/admin/assistantCardApprove.ts`
  - add `src/lib/admin/assistantOffsetApprove.ts`
  - change `src/lib/admin/assistantMoneyApprove.ts`
  - change `src/lib/admin/assistantSubscriptionStore.ts`
  - change `src/lib/admin/assistantSectionSubscriptionTags.ts`
  - change `src/lib/admin/assistantSectionSpendingCards.ts`
  - change `src/lib/admin/assistantSectionSpendingOffsets.ts`
- **Reuse:** the design (amended in 7f1a8ff: Modules, B2, B8, B11, B12) already names the three new files and `docs/factory/extension-points.md` already lists them, so neither is edited. Each new file is built on `approveEdit`, `goneOn` and `ApproveStore` of `assistantApproveCore.ts` and the `SectionApprove` type of `assistantSectionApprove.ts`, exactly as the code moved does today; bodies move unchanged. `goneOn` stays in `assistantApproveCore.ts`. Each file keeps its own one-line lazy loader of its client (the loaders return different store types, and a shared one would have to name `spendingClient` in a file the design's B2 does not allow).
- **Risk:** high — the one browser save path of the whole goal, moved between files.
- **Done when:**
  - `assistantTagApprove.ts` holds `TAGS_ENDPOINT`, `TagContent`, `TagStoreLike`, `TagSetterLike`, `TagSetter`, `tagApprove` and `subscriptionTagSetter`, and it is the only assistant file that imports `subscriptionTagsClient`.
  - `assistantCardApprove.ts` holds `CARDS_ENDPOINT`, `CardContent`, `CardStoreLike` and `cardApprove`.
  - `assistantOffsetApprove.ts` holds `OFFSETS_ENDPOINT`, `OffsetContent`, `OffsetStoreLike` and `offsetApprove`.
  - `assistantMoneyApprove.ts` holds only `IncomeEditSave`, `IncomeStoreLike`, `SpendEditSave`, `SpendingAmountStoreLike`, `approveIncome` and `approveSpending` (both still exported from this file by those names), and mentions no tag, card or repayment in code or header.
  - `defaultCardStore` no longer exists: `git grep -n defaultCardStore src` finds nothing. Each file loads the spending client in a helper named for what it serves and typed to that one store: `defaultSpendingCardStore` in `assistantCardApprove.ts`, `defaultAmountStore` in `assistantMoneyApprove.ts`, `defaultOffsetStore` in `assistantOffsetApprove.ts`.
  - `assistantSubscriptionStore.ts` imports `subscriptionTagSetter` and `TagSetter` from `./assistantTagApprove` and nothing from `assistantMoneyApprove`.
  - `assistantSectionSubscriptionTags.ts` imports from `@/lib/admin/assistantTagApprove`, `assistantSectionSpendingCards.ts` from `@/lib/admin/assistantCardApprove` and `assistantSectionSpendingOffsets.ts` from `@/lib/admin/assistantOffsetApprove`; `AssistantMoneyCards.tsx` still imports `approveIncome` and `approveSpending` from `assistantMoneyApprove` unchanged; `git grep -n assistantMoneyApprove src` lists only `AssistantMoneyCards.tsx`.
  - `goneOn` is still declared once, in `assistantApproveCore.ts`; each new file and `assistantMoneyApprove.ts` imports it from `./assistantApproveCore` (relative), and each wrapped call is the same call with the same gone names as before.
  - Each of the four approve files starts with a header comment that says which store job it holds (tags and a subscription's tag; cards; income and monthly amounts; friend repayments), that imports are relative only, and that the client is loaded by `import()` on first use.
  - No e2e file is changed and no behaviour changes: every body moves as it is.
- **Verify:**
  - `npm run typecheck`
  - `npm run lint:new`
  - `npx playwright test e2e/assistant-manages-friend-repayments.spec.ts e2e/assistant-records-income-and-spending.spec.ts e2e/assistant-manages-spending-cards.spec.ts e2e/assistant-manages-subscription-tags.spec.ts e2e/assistant-manages-subscriptions.spec.ts e2e/assistant-manages-all-subscriptions-design.spec.ts e2e/spending-friend-offsets-design.spec.ts e2e/monthly-card-spending-design.spec.ts e2e/subscription-tags-and-budget-design.spec.ts e2e/subscription-paid-by-card-design.spec.ts --workers=1` → all passed
- **Stop-if:** a locked design or slice spec fails because a new file is missing from its allow list (B2, B8, B12 and the importer lists already name the three files); then report BLOCKED, never edit the test.

### Step 10 — thermos fix (Q8): one spending-store loader and one approve-store builder

- **Tests:** none new (structure only; no e2e file is added or changed; every existing spec of the touched slices stays green)
- **Depends on:** Step 9
- **Files:**
  - change `src/lib/admin/assistantApproveCore.ts`
  - change `src/lib/admin/assistantMoneyApprove.ts`
  - change `src/lib/admin/assistantCardApprove.ts`
  - change `src/lib/admin/assistantOffsetApprove.ts`
  - change `src/lib/admin/assistantTagApprove.ts`
  - change `docs/factory/extension-points.md` (the "Assistant Subscriptions saves" row names the shared loader and builder)
  - change `docs/requirements/assistant-manages-all-subscriptions-design.md` (the Modules text of the approve files names the shared loader and builder; no `B<n>` text changes)
- **Reuse:** builds on `approveEdit`, `goneOn` and `ApproveStore` of `assistantApproveCore.ts`. No new file: the locked design specs (B2, B8, B12) allow `spendingClient` to be named only in the card, money and repayment approve files, so the one loader lives in `assistantMoneyApprove.ts`, and the section-free builder lives in `assistantApproveCore.ts`. Bodies keep their behaviour.
- **Risk:** high — the one browser save path of the whole goal.
- **Done when:**
  - `assistantMoneyApprove.ts` exports one `loadSpendingClient()` that loads `./spendingClient` by `import()` and returns `createHttpSpendingStore()`; `git grep -n 'import("./spendingClient")' src` finds that one line only, and `defaultAmountStore`, `defaultSpendingCardStore` and `defaultOffsetStore` no longer exist.
  - `assistantCardApprove.ts` and `assistantOffsetApprove.ts` import `loadSpendingClient` from `./assistantMoneyApprove` (relative, no cycle: `assistantMoneyApprove.ts` imports neither) and pass it as their loader; `approveSpending` uses it too.
  - `assistantApproveCore.ts` exports `usedStore<T>(store: T | undefined, load: () => Promise<T>): () => Promise<T>`, the one place of the `store ?? default()` wrapper; `git grep -n 'store ?? default' src/lib/admin` finds nothing, and `approveIncome`, `approveSpending`, `tagApprove`, `subscriptionTagSetter`, `cardApprove` and `offsetApprove` call `usedStore` instead of declaring `used`.
  - `assistantApproveCore.ts` exports `approveStoreFrom<Client, Stored, Written>(use, gone, ops)`, which builds an `ApproveStore` from a client getter, the gone error names and the four operations (`load`, `add`, `change`, `remove`, each taking the client), wrapping `change` and `remove` (and `add` when `ops.goneOnAdd` is true) in `goneOn(gone, …)`; `tagApprove`, `cardApprove` and `offsetApprove` build their stores with it (offsets set `goneOnAdd`, tags and cards do not), and none of the three calls `goneOn` directly. `approveSpending` keeps `goneOn(["SpendingAmountCardGone"], …)` inside its own `change`.
  - `assistantApproveCore.ts` contains no tag, card, spending, income or repayment word, and still imports nothing but `./storeErrors`.
  - `goneOn` is still declared once, in `assistantApproveCore.ts`, with the same gone names per call as before.
  - `docs/factory/extension-points.md` and the design's Modules text name `loadSpendingClient()` of `assistantMoneyApprove.ts`, `usedStore` and `approveStoreFrom` of `assistantApproveCore.ts`.
  - No e2e file is changed and no behaviour changes.
- **Verify:**
  - `npm run typecheck`
  - `npm run lint:new`
  - `npx playwright test e2e/assistant-manages-friend-repayments.spec.ts e2e/assistant-records-income-and-spending.spec.ts e2e/assistant-manages-spending-cards.spec.ts e2e/assistant-manages-subscription-tags.spec.ts e2e/assistant-manages-subscriptions.spec.ts e2e/assistant-manages-all-subscriptions-design.spec.ts e2e/spending-friend-offsets-design.spec.ts e2e/monthly-card-spending-design.spec.ts e2e/subscription-tags-and-budget-design.spec.ts e2e/subscription-paid-by-card-design.spec.ts --workers=1` → all passed
- **Stop-if:** a locked design or slice spec fails because of the loader's home or a word in a shared file; then report BLOCKED, never edit the test.

## Version history

| Version | Date | Change |
| ------- | ---- | ------ |
| 1 | 2026-12-18 | First version. |
| 2 | 2026-12-18 | Review round: older-rule widening per Step (assistantBoard, assistant.ts, assistantSuggest), answer.ts split into Step 3 with E2E-18, literal instruction texts, Which-one currency, 18 rows. |
| 3 | 2026-12-18 | Blocked Step 2: rows E2E-05 (month typed), E2E-06 (approve before the next ask), E2E-11 and E2E-15 (target typed), E2E-13 (amount typed) corrected; Step 2 notes (DESIGN-B5 allow-list, Amount raw, delete rows). |
| 4 | 2026-12-18 | Blocked Step 2 again: E2E-11 also strips the earlier-turn reply texts (the echo of typed words) and gives the add reply month null; fixtures say the chat is on the Overview. |
| 5 | 2026-12-18 | Plan correction, Step 2 only (Section 8): `assistantSectionKit.ts` added to Files with the `askTogether` descriptor option; generic list files stay free of section names. |
| 6 | 2026-12-18 | Plan correction, Step 2 only (Section 8): older design widened by naming exact files in B6 and B7 text and spec allow lists, never by a new slice block (`design-ambiguous`). |
| 7 | 2026-12-18 | Added Step 5, thermos fix (Q2): one `goneOn` helper replaces the four gone try/catch copies; header of `assistantMoneyApprove.ts` corrected. |
| 8 | 2026-12-18 | Added Step 6, thermos fix (Q3): one `numberTokens` in `assistantMonth.ts` for the income and repayment readers. |
| 9 | 2026-12-18 | Added Step 7, thermos fix (Q4): `blankTargetFindsNothing` derived from `findOptions`; one unique-name path in `assistantListSections.ts`. |
| 10 | 2026-12-18 | Added Step 8, thermos fix (Q7): `wordTyped`, `numberTokens` and `escapeRegExp` move to `assistantText.ts`; `monthWordTyped` stays as an alias. |
| 11 | 2026-12-18 | Added Step 9, thermos fix (Q6): `assistantMoneyApprove.ts` splits into tag, card, offset and money approve files; `defaultCardStore` renamed per store. |
| 12 | 2026-12-18 | Added Step 10, thermos fix (Q8): one `spendingStore()` loader, `usedStore` and `approveStoreFrom` for the four approvers. |
| 13 | 2026-12-18 | Plan correction, Step 10 only (Section 8): the shared loader is named `loadSpendingClient()`, since no assistant file may contain the text `spendingStore` (DESIGN-B8). |
