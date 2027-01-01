# Assistant Manages Spending Cards — Feature Specification

> Story: [story.md](story.md). Impact: [impact.md](impact.md). Design: docs/requirements/assistant-manages-all-subscriptions-design.md (slice `assistant-manages-spending-cards`).
> Version 2 · 2026-12-18

## 1. Scenarios

The story's Gherkin scenarios are the acceptance criteria. They are not copied here; each is named and given the test rows that prove it.

| Scenario (story.md) | Test rows |
| --- | --- |
| Owner asks the assistant to add a card and approves it | E2E-06 |
| Owner leaves out the currency and the assistant uses SGD (outline) | E2E-02, E2E-03, E2E-04, E2E-05, E2E-07 |
| Owner asks the assistant to rename a card | E2E-08 |
| Owner asks the assistant to delete a card and the proposal names what goes with it | E2E-17, E2E-18, E2E-20 |
| Owner does not go through with a proposal (outline) | E2E-09 |
| A card the section cannot hold is shown marked and cannot be approved (outline) | E2E-10, E2E-11, E2E-15 |
| The card named is not one single card | E2E-12 |
| Nothing stored about cards or subscriptions is sent to the answer service | E2E-16, E2E-19 |
| Saving an approved card change fails | E2E-14 |

Rows not tied to one scenario: E2E-01 (shared snapshot look-up), E2E-13 (story assumption 7 and the empty list), E2E-21 (the `cannot` sentence).

## 2. Decisions

- D1 — Cards become one more list section of the assistant's list kit, key `spending-cards`, noun "card", content `{ name, currency }`, entry id the card id; no family, card component or approve path of its own (design "Shape"). Cash is never an entry, so it can never be found, renamed or deleted. [auto]
- D2 — When no currency is named, an added card or an added subscription takes SGD and the row is marked "Suggested"; the question about a missing subscription currency is gone. A change that names no currency keeps the stored one and marks nothing. [human: intent §4]
- D3 — The default is a new suggestion policy `"default"` of `SUGGEST_FIELDS`: marked when the value was not typed, never asked about, never read as judgement or worded. `subscriptions.currency` moves from `needed-fact` to `default`; the new subject `spending-cards` is `{ name: "needed-fact", currency: "default" }`. [auto]
- D4 — The model sends `currency: null` when the owner named none (the instruction text says so, as it does for a subscription); the server fills SGD. A currency the model fills that the owner did not type is the unclear reply, as for a subscription (the typed-in check), so the default is never the model's guess. [auto]
- D5 — A typed currency outside SGD, USD, EUR, GBP, MYR, AUD, JPY is kept as typed and shown as the problem `Choose one of the supported currencies.` on the Currency row (the text of `cardProblemMessage`); it is never replaced by SGD. The subscription's own text for an unlisted currency (`Choose a currency from the list.`) is unchanged. [auto]
- D6 — A card's currency never changes: an edit whose `set.currency` differs from the stored one (ignoring capitals) shows the typed currency on the Currency row with the problem `A card's currency cannot be changed.`, Approve is off, and the stored currency is what a rename would keep. A `set.currency` equal to the stored one changes nothing. A rename sends the name only, never a currency. [human: intent §5]
- D7 — Names follow the cards area: trimmed, 1 to 60 characters, never Cash in any capitals (`checkCard`), unique ignoring capitals through the kit rule `uniqueName` (the edited card excluded, so `Visa` to `VISA` is allowed). Each is a marked problem on the Name row with Approve off; the texts are those of `cardProblemMessage`. [auto]
- D8 — A card is found like a tag (design D5 of the tags slice): an exact full name (ignoring capitals) wins, else `findTarget` of `assistantReader.ts` as for every list target: one match picks it, several give the which-one question, none or a blank target gives not-found. The owner's reply to the question is read on the server and sends nothing to the answer service. [auto]
- D9 — A delete proposal names what goes with the card through `SectionExtras.dependents`, read fresh with `readMoneyData`: its monthly amounts (one fixed line, no count: no all-years amount reader exists and none is added), its repayments (counted) and its payment links (counted, the subscriptions named, at most 10 then "and N more"). The subscriptions are kept and read Not set. Payment links are counted as `createSubscriptionPaymentService().list()` answers them (only a card of the subscription's own currency). [human: intent §2.4]
- D10 — Approve saves through the cards route only (`createHttpSpendingStore` `addCard`, `renameCard`, `removeCard`), after a fresh read and a compare of the stored name and currency (the approve core); a delete needs the separate confirmation. A duplicate refused by the route (a double press) is the not-saved text. [auto]
- D11 — `MoneyData` gains `cards`, `payments` and `offsets`, each read with the existing services' read methods only, in `readMoneyData`; `cardDependents(cardId, data)` answers `{ subscriptions, repayments }`. A failed read is the plain "unavailable" reply (a failed read of the cards also fails a tag delete's dependents). [auto]
- D12 — No saved version, no publish, no public page, no outside service; the card kinds are in the instruction text with no stored value. [human: intent §5]
- D13 — Older rules widened, in the Step that first breaks each, in the older design file and its spec test alike: `monthly-card-spending` B2 (`spendingStore` importers gain `src/lib/server/assistantBoard.ts`; `spendingClient` importers gain `src/lib/admin/assistantMoneyApprove.ts`), B3 (the route text `subscriptions/cards` is also allowed in `assistantMoneyApprove.ts`) and B5 (the word `spending` is also allowed in each file of this feature that holds it); `subscription-paid-by-card` B8 (`spendingStore` allowed only in `assistantBoard.ts`, `spendingClient` only in `assistantMoneyApprove.ts`) and B10 (`subscriptionPayment` allowed in each file of this feature that holds it); `spending-friend-offsets` B6 and B7 (the repayment words allowed in `assistantMoneyData.ts`, `assistantSectionSpendingCards.ts` and `assistantBoard.ts`; `answer.ts` and the charts stay clear). Only listed files are added. [auto]
- D14 — The `cannot` sentence names cards; the eight specs holding it change their literal in the same Step. [auto]
- D16 — A currency-only edit must reach the problem card: in `assistantLists.ts` a section problem on the edited row takes precedence over the "nothing to change" reply, and `keepStored` keeps the remembered typed currency; the card's `toData` still never holds it. Step 3 changes `assistantLists.ts` for this. [auto]
- D17 — Step 3 is large but one coherent unit (the section, its approve, its wiring and the widened designs cannot be tested apart); the size is accepted. [auto]
- D15 — Taxonomy sweep (story assumptions 10 to 14). Empty and zero: E2E-13 (no cards, Cash as a target, a blank name). Boundaries: 60 characters passes and 61 does not (E2E-11). Invalid input: E2E-10, E2E-11. State conflicts and persistence failure: E2E-14. Multi-actor: E2E-14 (a card gone or renamed elsewhere) and E2E-16. Navigation: the chat is never stored (E2E-09). Offline and time: not applicable. Presentation: E2E-20. [auto]

## 3. Contract

### Data

```ts
// src/lib/admin/assistantMoneyData.ts (client-safe; relative imports only)
export type MoneyData = { subscriptions; tags; tagLinks; cards: SpendingCard[]; payments: SubscriptionPayment[]; offsets: SpendingOffset[] };
export function cardDependents(cardId: string, data: MoneyData): { subscriptions: Subscription[]; repayments: number };
// subscriptions: those whose payer is the card id, in the list's own order; repayments: offsets whose source is the card id

// src/lib/admin/assistantMoneyApprove.ts (relative imports; the client by import() on first use)
export const CARDS_ENDPOINT = "/api/admin/subscriptions/cards/";
export type CardContent = { name: string; currency: string };
export function cardApprove(store?: CardStoreLike): SectionApprove<CardContent>;   // CardStoreLike: list, addCard, renameCard, removeCard of SpendingStore
```

Stored shape: a card is `{ id, name, currency }` of `/api/admin/subscriptions/cards/` (`POST`, `PUT?id=` with `{ name }`, `DELETE?id=`). Nothing new is stored and no route, table or migration is added (design B4).

Wire (model to server): `{"kind":"card-add","name":string,"currency":string|null,"leftOut":string[]}`; `{"kind":"card-edit","target":string,"set":{"name":string,"currency":string},"leftOut":string[]}`; `{"kind":"card-delete","target":string}`, all three read when cut off. Wire (server to browser): the existing `list-add`, `list-edit`, `list-delete` replies with `section: "spending-cards"`; an add's `suggested` may hold `currency`; a delete's `deletion.dependents` holds the lines below. On an edit the working content may carry an optional extra field that remembers the typed currency so the problem can be shown (carried through `keepStored` and the "nothing" check of `assistantLists.ts`, per D16; `toData` and the saved values never hold it).

### Visible text

| Where | Text |
| --- | --- |
| Add card | label `Proposed card`, title `Add the card "Visa"`, rows `Name` = `Visa`, `Currency` = `SGD` |
| Default | the `Currency` row carries the mark `Suggested` only when the owner typed no currency; a typed one carries none |
| Edit card | label `Proposed card change`, title `Change to the card "Visa"`, row `Name` changed from `Visa` to `Visa Gold`, row `Currency` reads `Unchanged: USD` |
| Delete card | label `Proposed card deletion`, title `Delete the card "Visa"`, rows `Name`, `Currency`, then the dependents lines, then Approve; confirm question `Delete "Visa"? This cannot be undone.` |
| Dependents | `Its monthly amounts will be removed.`; repayments: `2 repayments will be removed.`, `1 repayment will be removed.` or `No repayments are recorded on it.`; payment links: `The payment links of 2 subscriptions will be removed: Netflix, Spotify.`, `The payment link of 1 subscription will be removed: Netflix.` (more than 10: the first 10 names, then ` and 2 more` before the full stop) or `No subscription is paid by this card.`; last line `The subscriptions are kept.` |
| Done | `Card added.`, `Card saved.`, `Card deleted.`; failed: `The card was not saved. Try again.`; failed delete `The card was not deleted. Try again.`; gone `The card no longer exists. Nothing was saved.`; changed `The card changed since the proposal was made. Nothing was saved. Ask again for a fresh proposal.`; rejected `Nothing was changed.`; declined confirm `Nothing was deleted.` |
| Problems (on the row) | Name: `A card with that name already exists.`, `Cash is always listed; use another name.`, `A card name can be at most 60 characters.`, `Give the card a name.`, `Remove the character that cannot be saved.`; Currency: `Choose one of the supported currencies.` and `A card's currency cannot be changed.` |
| Not found | `No card matching "Visa" was found. Nothing was changed.` |
| Which one | `Which card do you mean: "Visa Gold" or "Visa Debit"? Nothing was changed.` (no Approve) |
| Missing name | `What is the name of this card?` (reason `ask`, no Approve) |
| Subscription with no price or day | `What are the price and renewal day of the subscription "Hulu"?` (no currency named in it) |
| `cannot` | `The assistant cannot do that yet. It can add, change or delete a task, a certification, an experience entry, a project or a tech stack category, change the profile, draft, change or delete a blog post, add, change or delete a study note, add, change or delete a subscription, add, rename or delete a subscription tag or set a subscription's tag, and add, rename or delete a spending card.` |

### Shared pieces

- `checkCard`, `checkCardRename`, `cardProblemMessage`, `CASH_SOURCE`, `SpendingCard` (`src/lib/admin/spending.ts`): the card rules and their texts, called with an empty card list because uniqueness is the kit's `uniqueName` rule.
- `createHttpSpendingStore` (`src/lib/admin/spendingClient.ts`): the one browser client of the cards route; errors `SpendingCardRejected` and `SpendingCardGone` (name `SpendingCardGone` maps to the approve core's gone, as `tagApprove` maps `SubscriptionTagGone`).
- The list kit as the tags slice left it: `SectionExtras.dependents`, `SectionRules.uniqueName`, `SectionLoaders`, `chainResolvers`, `findTarget`, `pickFrom`, `missingQuestion`, `approveSectionAdd/Edit`, `confirmSectionDelete`, the delete card's dependents lines of `AssistantListCards.tsx`; `tagKey` of `taskTags.ts`.
- `readMoneyData` in `src/lib/server/assistantBoard.ts` (the only declaration, design B7); `createSpendingCardService`, `createSpendingOffsetService`, `createSubscriptionPaymentService`, read methods only.
- `suggestedKeys`, `missingFacts`, `SUGGEST_FIELDS` (`assistantSuggest.ts`), extended with the policy `"default"` (D3).

### Must not

- No new route, table, migration, environment variable or dependency (design B4); no change to the cards route or its client.
- No stored card name, subscription name, price, amount, repayment or id in the request to the answer service; `answer.ts` imports no `spending`, `subscription`, `assistantBoard` or `assistantMoney` module and holds none of `readMoneyData`, `MoneyData` (design B3).
- `addCard`, `renameCard` and `removeCard` appear only in `assistantMoneyApprove.ts`; `spendingClient` is named in an import only there; `spendingStore` is imported by `assistantBoard.ts` only (design B1, B2, B12).
- No second copy of the card name rules, the dependents lines of the tags section (share the "at most 10 names, then and N more" wording by one helper if both sections need it), or the approve core's compare; no new card component, family or route-text copy.
- No "Suggested" mark on a name, a rename or a delete; the assistant never picks a card the owner did not name; no saved version, no publish.

## 4. Test rows

Fixtures: the owner signed in; stand-in database; the model's reply written to the stand-in file (`assistant-reply`) and the requests the stand-in answer service received are read back; cards, subscriptions, payments, repayments and amounts seeded through their own routes (`/api/admin/subscriptions/cards/`, `/api/admin/subscriptions/`, `/api/admin/subscriptions/payment/`, `/api/admin/subscriptions/spending-offsets/`, `/api/admin/subscriptions/spending/`). "Reload" is `page.reload()` of the panel; the Subscriptions section's Cards area is the check of what is listed. Viewport 1280 unless stated. `Netflix` is `{ price: 15.9, currency: "SGD", period: "monthly", day: 14, month: null }`, `Spotify` the same with price 9.9 and day 3.

| ID | Scenario | Method | Start | Action | Expected |
| --- | --- | --- | --- | --- | --- |
| E2E-01 | Shared pieces | e2e | `MoneyData` with cards `Visa` (c1), `Amex` (c2); subscriptions Netflix (s1), Spotify (s2), Hulu (s3); payments s1→c1, s2→c1, s3→`cash`; offsets o1 and o2 with source c1, o3 with source `cash` (module loaded in plain Node) | call `cardDependents` for c1, c2, `cash` and an unknown id | c1 gives subscriptions `[Netflix, Spotify]` and repayments 2; c2 gives `[]` and 0; `cash` gives `[]` and 0; unknown gives `[]` and 0 |
| E2E-02 | Currency default (outline) | e2e | `assistantSuggest.ts` loaded in plain Node | call `missingFacts("subscriptions", { name: "Hulu", price: null, currency: null, day: null })`; `suggestedKeys("subscriptions", { currency: "SGD" }, "add Hulu")` and with `"add Hulu in SGD"`; `suggestedKeys("spending-cards", { currency: "SGD" }, "add a card Amex")`; `missingFacts("spending-cards", { name: "", currency: null })`; call the guard `isSuggestedKeys(["currency"])` | the first holds `price` and `day` and not `currency`; the marks are `["currency"]`, `[]`, `["currency"]`; the missing facts of the card are `["name"]`; the guard accepts `["currency"]` |
| E2E-03 | Currency default (outline row 2) | e2e | no subscription; reply `{"kind":"sub-add","name":"Netflix","price":15.9,"currency":null,"period":"monthly","day":3,"month":null,"payment":null,"tag":null,"leftOut":[]}` | owner types `add a subscription Netflix 15.90 monthly on the 3rd`; read the card; press Approve; reload | the card shows `Currency` = `SGD` with `Suggested`, `Price` and `Billing period` without it; no question is asked; after Approve and reload Netflix is stored as `{ price: 15.9, currency: "SGD", period: "monthly", day: 3 }` |
| E2E-04 | Currency default (typed, unlisted, kept) | e2e | Old Magazine `{ price: 24, currency: "USD", period: "yearly", day: 3, month: 5 }`; replies in turn: add `Hulu` 10 `SGD` monthly day 5; add `Hulu` 10 `CHF` monthly day 5; edit target `Old Magazine` `set: { price: 30 }` | ask each, read each card | typed `SGD`: `Currency` = `SGD` with no `Suggested`; typed `CHF`: `Currency` shows `CHF` with `Choose a currency from the list.`, Approve disabled, not replaced by SGD; the edit card shows `Currency` as `Unchanged: USD` with no `Suggested` and Price changed `24.00` to `30.00` |
| E2E-05 | Currency default (the question is gone) | e2e | reply `sub-add` for `Hulu` with price null, currency null, period `monthly`, day null; then reply with price 10, currency null, day 5 | owner types `add Hulu a month`; read the answer; owner types `add Hulu, 10 a month, renews on the 5th` | the first answer is `What are the price and renewal day of the subscription "Hulu"?` (reason `ask`, no Approve); the second is the add card with `Currency` = `SGD` marked `Suggested` and no question |
| E2E-06 | Owner adds a card and approves it | e2e | no card `Visa`; reply `{"kind":"card-add","name":"Visa","currency":"SGD","leftOut":[]}` | owner types `add a card Visa in SGD`; read the card; `GET /api/admin/subscriptions/cards/`; press Approve; reload | card shows `Proposed card`, `Add the card "Visa"`, `Name` = `Visa`, `Currency` = `SGD` with no `Suggested`, Approve on; cards before Approve are `[]`; the chat says `Card added.`; after reload the Cards area lists `Visa` with `SGD` |
| E2E-07 | Currency default (card, outline row 1) | e2e | reply `card-add` with name `Amex` and currency null | owner types `add a card Amex`; read the card; press Approve; reload | `Currency` = `SGD` with `Suggested`, `Name` without it, no question about the currency; after Approve and reload the Cards area lists `Amex` with `SGD`; a second add typed `add a card Diners in USD` (reply currency `USD`) shows `USD` with no `Suggested` |
| E2E-08 | Owner renames a card | e2e | card `Visa` in `USD`, Netflix paid by it; reply `{"kind":"card-edit","target":"Visa","set":{"name":"Visa Gold"},"leftOut":[]}`; count requests to the cards route | owner types `rename the Visa card to Visa Gold`; read the card; press Approve; reload | card shows `Change to the card "Visa"`, `Name` changed `Visa` to `Visa Gold`, `Currency` reads `Unchanged: USD`, no `Suggested`; cards before Approve are `[Visa]`; the chat says `Card saved.`; after reload the Cards area lists `Visa Gold` with `USD` and Netflix still reads it as its payment; the one request sent was `PUT` with the body `{"name":"Visa Gold"}` |
| E2E-09 | Owner does not go through with a proposal (outline) | e2e | cards `Visa` in `SGD` with an amount and a repayment; a proposal on screen for each of: add `Visa2`, rename `Visa` to `Visa3`, delete `Visa` (Approve pressed, the confirmation shown) | press Reject on the first two; press Decline on the confirmation of the third; reload each time | `Nothing was changed.` for the first two and `Nothing was deleted.` for the third; no request reached the cards route except `GET`s; after reload the card list is exactly `[Visa SGD]`, its amount and repayment still read through their routes |
| E2E-10 | A card the section cannot hold (outline) | e2e | card `Visa` in `SGD`; replies: add `visa` `SGD`; add `Cash` `SGD`; add a name of 61 characters; edit `Visa` with `set: { currency: "EUR" }`; add `Zed` with `CHF`; count requests to the cards route | ask each in turn; read each card | `Name` shows `visa` with `A card with that name already exists.`; `Name` shows `Cash` with `Cash is always listed; use another name.`; the 61-character name with `A card name can be at most 60 characters.`; the edit card shows `Currency` `EUR` with `A card's currency cannot be changed.` and `Name` unchanged; `Currency` `CHF` with `Choose one of the supported currencies.`; every Approve is present and disabled and no request but `GET` reached the cards route |
| E2E-11 | Boundaries (decision D7) | e2e | cards `Visa` and `Amex`; replies: add a 60-character name; rename `Visa` to `VISA`; rename `Visa` to `amex`; add `  Diners  ` | ask each in turn; read each card | the 60-character name: no problem, Approve on; `VISA`: no problem, `Name` changed `Visa` to `VISA`, Approve on; `amex`: `A card with that name already exists.`, Approve off; `  Diners  ` shows `Diners` and saves as `Diners` |
| E2E-12 | The card named is not one single card | e2e | cards `Visa Gold` and `Visa Debit`; reply `card-delete` target `Visa`; then (no further model reply) the owner types `Gold`; count requests the stand-in answer service received | owner types `delete my Visa card`; read the answer; owner types `Gold`; read the card | the first answer is `Which card do you mean: "Visa Gold" or "Visa Debit"? Nothing was changed.` with no Approve and no request to the cards route but `GET`; the second is the delete card `Delete the card "Visa Gold"`; the service received exactly one request in all; an exact target `Visa Debit` gives its delete card at once |
| E2E-13 | Empty, Cash and no name (story assumption 7) | e2e | no cards; replies: add with name null and currency `SGD`; edit target `Visa`; delete target `Visa`; then (card `Visa` stored) delete target `Cash`; delete with target ` ` | ask each | the add gives `What is the name of this card?` with no Approve; the edit and the delete give `No card matching "Visa" was found. Nothing was changed.`; the Cash target gives `No card matching "Cash" was found. Nothing was changed.`; the blank target gives `No card matching "" was found. Nothing was changed.`; the stored card is still there |
| E2E-14 | Saving fails, stale | e2e | case A: add proposal for `Visa`, the cards route answers 500 to the first `POST`; case B: rename proposal for `Visa`, the card deleted through the route; case C: the card renamed to `Media` through the route; case D: add proposal, Approve pressed twice at once | press Approve in each case; reload after A and D | A: `The card was not saved. Try again.`, the card stays with Approve on, the list is unchanged after reload; B: `The card no longer exists. Nothing was saved.`; C: `The card changed since the proposal was made. Nothing was saved. Ask again for a fresh proposal.` and the stored name is `Media`; D: the list holds the card once |
| E2E-15 | A card the section cannot hold (the model's words) | e2e | no cards; replies: add with name `Visa` for the instruction `add a card in SGD`; add `Amex` with currency `EUR` for the instruction `add a card Amex`; edit target `Visa` currency `USD` for the instruction `rename Visa to Gold` | ask each | each answer is the unclear text `The assistant could not prepare a card change from that. Nothing was changed. Try rewording it.`; nothing reaches the cards route but `GET`; a name or a currency the owner did not type is never shown on a card |
| E2E-16 | Nothing stored is sent; only the owner; no publish | e2e | cards `Zq-Card-Hidden` (EUR) and `Visa`; subscription `Netflix Premium 4K` at 17.35 paid by `Zq-Card-Hidden`; a repayment noted `Zq-Repay-Note` of 41.23; an amount 88.88; a signed-out request and a signed-in non-owner request | send both requests; then the owner types `rename the Visa card to Visa Gold` (reply a rename) and `add a card Amex`; read the requests the stand-in answer service received; `GET` the publish status; read `/`, `/blog/`, `/rss.xml` and `/sitemap.xml` | both refused before anything is read or sent (401 signed out, 403 non-owner, as in `assistant-manages-subscription-tags.spec.ts`); the received requests hold the typed words and hold none of `Zq-Card-Hidden`, `Netflix Premium 4K`, `17.35`, `Zq-Repay-Note`, `41.23`, `88.88`; the publish status lists no card change and no public page or feed holds `Visa Gold`, `Amex` or `Zq-Card-Hidden` |
| E2E-17 | Delete names what goes with it | e2e | card `Visa` (SGD) with Netflix and Spotify paid by it, two repayments and an amount of 120 for 2026-11; reply `{"kind":"card-delete","target":"Visa"}` | owner types `delete my Visa card`; read the card; press Approve; read the confirm; read the cards before confirming; press Confirm; reload | the card shows `Delete the card "Visa"` with the lines `Its monthly amounts will be removed.`, `2 repayments will be removed.`, `The payment links of 2 subscriptions will be removed: Netflix, Spotify.`, `The subscriptions are kept.` before Approve; the confirm text is `Delete "Visa"? This cannot be undone.`; the card is still listed before Confirm; after Confirm the chat says `Card deleted.`; after reload the Cards area has no `Visa`, both subscriptions are listed and read `Payment: Not set`, the repayments list is empty and the amount is gone |
| E2E-18 | Dependents wording and cap | e2e | three cards: `Solo` paid for Netflix only with one repayment; `Empty` with nothing; `Big` paying 12 subscriptions `Sub 01` to `Sub 12` | ask to delete each (a reply per card) and read the lines | `Solo`: `1 repayment will be removed.` and `The payment link of 1 subscription will be removed: Netflix.`; `Empty`: `No repayments are recorded on it.` and `No subscription is paid by this card.`; `Big`: `The payment links of 12 subscriptions will be removed: Sub 01, Sub 02, Sub 03, Sub 04, Sub 05, Sub 06, Sub 07, Sub 08, Sub 09, Sub 10 and 2 more.`; every one ends with `The subscriptions are kept.` |
| E2E-19 | Delete: nothing stored is sent, a failed read | e2e | the E2E-16 data; the reply `card-delete` for `Zq-Card-Hidden`; then the repayments route answers 500 to `GET` (the read of the data) | owner types `delete the Zq card`; read the request the stand-in received; then repeat with the failing read | the received request holds the typed words and none of the stored names, `17.35`, `41.23` or `88.88`; with the failing read the chat shows `The assistant is not available right now. Nothing was changed.`, no Approve and the card is still listed after reload |
| E2E-20 | Presentation | e2e | the delete proposal of E2E-18 (`Big`) and the 61-character problem of E2E-10 on screen | read them at 375 px wide in the light and the dark theme | the chat's `scrollWidth` is not above its `clientWidth`; the long name wraps; the problem and the dependents lines are visible text, not colour alone |
| E2E-21 | Shared pieces (decision D14) | e2e | owner signed in; the reply is the plain `cannot` kind | owner types `play some music` | the chat shows the `cannot` sentence of the Contract exactly, naming spending cards |

## 8. Steps

## Phase 1 — The assistant manages spending cards

**Delivers:** the owner can add, rename and delete spending cards through the assistant, each saved only after Approve (a delete after a confirmation that follows a proposal naming what goes with it), through the existing cards route, with SGD marked "Suggested" when no currency is named, for a card and for a subscription.

### Step 1 — The SGD default and the replaced question

- **Tests:** E2E-02, E2E-03, E2E-04, E2E-05
- **Depends on:** none
- **Files:**
  - change `src/lib/admin/assistantSuggest.ts`
  - change `src/lib/admin/assistantSectionSubscriptions.ts`
  - change `src/lib/server/answer.ts`
  - change `e2e/assistant-manages-subscriptions.spec.ts`
  - change `e2e/assistant-suggests-note-and-subscription-fields.spec.ts`
  - change `e2e/assistant-fills-missing-fields-acceptance.spec.ts`
  - add `e2e/assistant-manages-spending-cards.spec.ts`
- **Reuse:** the kit's `suggestDefaults` and the add path of `assistantLists.ts` (it already fills a default, marks it and asks only `missingFacts`); `suggestedKeys` and `missingFacts` extended in place, not copied.
- **Risk:** low — the subscription add path and one suggestion table change; saved values are unchanged.
- **Verify:**
  - `npx playwright test e2e/assistant-manages-spending-cards.spec.ts -g "E2E-02|E2E-03|E2E-04|E2E-05"` → 4 passed
  - `npx playwright test e2e/assistant-manages-subscriptions.spec.ts e2e/assistant-suggests-note-and-subscription-fields.spec.ts e2e/assistant-fills-missing-fields-acceptance.spec.ts e2e/assistant-sets-subscription-payment.spec.ts e2e/assistant-manages-subscription-tags.spec.ts --workers=1` → all passed
- **Stop-if:** `SUGGEST_FIELDS` no longer has `subscriptions.currency` as `needed-fact`, or `assistantLists.ts` no longer applies `suggestDefaults` before `missingFacts`.
- **Notes:** `FieldPolicy` gains `"default"`; `suggestedKeys` marks `judgement`, `worded` and `default`, `suggestible()` and `isSuggestedKeys` (`assistantSuggest.ts` near lines 209-218) also accept `default` keys, `missingFacts` asks `needed-fact` only; `subscriptions.currency` becomes `default`; `suggestDefaults` of the subscriptions descriptor is `{ period: "monthly", currency: "SGD" }` and `askAmong` drops `currency` (a yearly one still adds `month`). The model's instruction text keeps "put null for a currency the owner did not give" and adds that the program then uses SGD; it holds no stored value. The three older specs change only the assertions of the missing-currency question (`assistant-manages-subscriptions.spec.ts` around line 180, `assistant-suggests-note-and-subscription-fields.spec.ts` around lines 290–293, 530–534 and 676, `assistant-fills-missing-fields-acceptance.spec.ts` where it counts the currency among the asked or the unmarked rows); the rows that refuse a currency the owner did not type stay as they are.

### Step 2 — The snapshot holds cards, payments and repayments

- **Tests:** E2E-01
- **Depends on:** none
- **Files:**
  - change `src/lib/admin/assistantMoneyData.ts`
  - change `src/lib/server/assistantBoard.ts`
  - change `docs/requirements/monthly-card-spending-design.md`
  - change `e2e/monthly-card-spending-design.spec.ts`
  - change `docs/requirements/subscription-paid-by-card-design.md`
  - change `e2e/subscription-paid-by-card-design.spec.ts`
  - change `docs/requirements/spending-friend-offsets-design.md`
  - change `e2e/spending-friend-offsets-design.spec.ts`
  - change `e2e/assistant-manages-spending-cards.spec.ts`
- **Reuse:** `MoneyData` and `subscriptionsOfTag` of `assistantMoneyData.ts` (the new look-up sits beside them); `createSpendingCardService`, `createSpendingOffsetService` and `createSubscriptionPaymentService` through their read methods; no second snapshot loader.
- **Risk:** low — adds fields and read-only reads; no behaviour the owner sees changes.
- **Verify:**
  - `npx playwright test e2e/assistant-manages-spending-cards.spec.ts -g "E2E-01"` → 1 passed
  - `npx playwright test e2e/monthly-card-spending-design.spec.ts e2e/subscription-paid-by-card-design.spec.ts e2e/spending-friend-offsets-design.spec.ts e2e/assistant-manages-all-subscriptions-design.spec.ts e2e/assistant-manages-subscription-tags.spec.ts --workers=1` → all passed
- **Stop-if:** `createSubscriptionPaymentService().list()` no longer answers `{ payments, cards }`, or `createSpendingOffsetService().list()` no longer answers `{ offsets }`.
- **Notes:** `readMoneyData` reads the cards, the payments and the repayments in the same `Promise.all` as the subscriptions and tags and calls read methods only. The older designs are widened as D13 says, in this Step, for exactly what this Step's two files break: B2 (`assistantBoard.ts` imports `spendingStore`), B5 (the word `spending` in `assistantMoneyData.ts` and `assistantBoard.ts`), `subscription-paid-by-card` B8 (`spendingStore` in `assistantBoard.ts`) and B10 (`subscriptionPayment` in `assistantMoneyData.ts`), `spending-friend-offsets` B6 and B7 (the repayment words in `assistantMoneyData.ts` and `assistantBoard.ts`). Each older spec's allowed list gets the same files.

### Step 3 — Cards as a list section: add, rename, delete

- **Tests:** E2E-06, E2E-07, E2E-08, E2E-09, E2E-10, E2E-11, E2E-12, E2E-13, E2E-14, E2E-15, E2E-16
- **Depends on:** Steps 1 and 2
- **Files:**
  - add `src/lib/admin/assistantSectionSpendingCards.ts`
  - change `src/lib/admin/assistantMoneyApprove.ts`
  - change `src/lib/admin/assistantListSections.ts`
  - change `src/lib/admin/assistantLists.ts`
  - change `src/lib/admin/assistantSuggest.ts`
  - change `src/lib/server/assistantBoard.ts`
  - change `src/lib/server/answer.ts`
  - change `docs/requirements/monthly-card-spending-design.md`
  - change `e2e/monthly-card-spending-design.spec.ts`
  - change `docs/requirements/subscription-paid-by-card-design.md`
  - change `e2e/subscription-paid-by-card-design.spec.ts`
  - change `docs/requirements/spending-friend-offsets-design.md`
  - change `e2e/spending-friend-offsets-design.spec.ts`
  - change `e2e/assistant-manages-spending-cards.spec.ts`
- **Reuse:** the tags section `assistantSectionSubscriptionTags.ts` is the pattern (same descriptor members, same `uniqueName`, `findOptions`, `blankTargetFindsNothing`, `approve`); `tagApprove` of `assistantMoneyApprove.ts` is the pattern for `cardApprove` (its gone mapping, exact compare, re-check before sending); `checkCard`, `cardProblemMessage`, `createHttpSpendingStore`, the kit's `suggestDefaults` for the SGD default; no family, card component or approve path of its own.
- **Risk:** high — implements the rule that a saved card change needs Approve (a delete a separate confirmation), that a duplicate, Cash, an over-long name and a currency change cannot be approved, and that no stored value reaches the answer service.
- **Verify:**
  - `npx playwright test e2e/assistant-manages-spending-cards.spec.ts -g "E2E-06|E2E-07|E2E-08|E2E-09|E2E-10|E2E-11|E2E-12|E2E-13|E2E-14|E2E-15|E2E-16"` → 11 passed
  - `npx playwright test e2e/assistant-manages-subscription-tags.spec.ts e2e/assistant-manages-subscriptions.spec.ts e2e/assistant-asks-when-unsure.spec.ts e2e/assistant-manages-all-subscriptions-design.spec.ts e2e/monthly-card-spending-design.spec.ts e2e/subscription-paid-by-card-design.spec.ts e2e/spending-friend-offsets-design.spec.ts --workers=1` → all passed
- **Stop-if:** `SectionRules.uniqueName` or `SectionExtras.dependents` is missing from the kit (the tags slice did not land); or `findTarget` prefers a contained name over an exact one.
- **Notes:** the descriptor has content `{ name, currency }`, fields `name` (role `name`, both) and `currency` (role `plain`, both, `nullOnAdd`), rows `Name` and `Currency`, model kinds `card-add`, `card-edit`, `card-delete` (flattened set, all read when cut off), `rules.requiredAdd: ["name"]`, `findOptions` `{ containsOnly: false, blankFindsNothing: true }`, `blankTargetFindsNothing`, `uniqueName`, `acceptsProblems` accepting only the `name` and `currency` rows, `suggestDefaults: { currency: "SGD" }`, a `typed` check (a currency counts as typed only when the instruction holds it as a whole word, ignoring capitals, like the subscription currency check; blank passes) and `approve: () => cardApprove()`. `check` runs `checkCard` with an empty list and puts each problem on its row; `edit` keeps the stored currency unless `set.currency` is given, and then D6 applies. `cardApprove` loads, adds (`addCard(name, currency)`), renames (`renameCard(id, name)`, name only) and removes through `createHttpSpendingStore`, compares name and currency exactly and re-checks before sending. `SECTION_READERS["spending-cards"]` answers the cards as `{ id, content: { name, currency } }`. `SUGGEST_FIELDS` gains the subject `spending-cards` (D3). The instruction text of `answer.ts` names the three kinds and their keys, says a card holds a name and one currency, that currency is null when the owner named none, and that these kinds are for spending cards only; it holds no stored name. The older designs' B3 and B5 are widened here for `assistantMoneyApprove.ts` (route text `subscriptions/cards` via `CARDS_ENDPOINT`), `assistantSectionSpendingCards.ts`, `assistantListSections.ts`, `assistantSuggest.ts`, `answer.ts` (the word `spending`), and B10 and the repayment words for `assistantSectionSpendingCards.ts` if it holds them; `subscription-paid-by-card` B8 allows `spendingClient` in `assistantMoneyApprove.ts`; `monthly-card-spending` B2 allows its import there. **Out of scope for this Step (owned by later Steps, do not touch them here):** `src/lib/admin/assistant.ts` and the eight older assistant e2e specs holding the `cannot` sentence (Step 5, E2E-21); `src/lib/admin/assistantSectionKit.ts` and `assistantSectionSubscriptionTags.ts` (Step 4, the shared `cappedNames`). Step 3's rows E2E-06 to E2E-16 assert no `cannot` sentence and no dependents text, and the older specs in Verify keep passing on the old sentence. If a Step 3 row seems to need one of these files, report BLOCKED instead of widening.
  **Must not touch in Step 3** (any change to one of these 11 paths fails the MANIFEST gate; they are changed only in the Step named): `src/lib/admin/assistant.ts` (Step 5), `src/lib/admin/assistantSectionKit.ts` (Step 4), `src/lib/admin/assistantSectionSubscriptionTags.ts` (Step 4), `e2e/assistant-adds-task.spec.ts`, `e2e/assistant-drafts-blog-posts.spec.ts`, `e2e/assistant-edits-profile.spec.ts`, `e2e/assistant-manages-certifications.spec.ts`, `e2e/assistant-manages-other-lists.spec.ts`, `e2e/assistant-manages-subscription-tags.spec.ts`, `e2e/assistant-manages-subscriptions.spec.ts` and `e2e/assistant-writes-study-notes.spec.ts` (all Step 5; `assistant-manages-subscriptions.spec.ts` is also in Step 1 and its Step 1 edit is already committed). In Step 3 the `cannot` sentence stays the old text and the dependents wording and `cappedNames` are not written; the delete card of Step 3 has no dependents lines (Step 4 adds them). Step 3 does not pull Step 4's or Step 5's work forward.

### Step 4 — A delete names what goes with the card

- **Tests:** E2E-17, E2E-18, E2E-19, E2E-20
- **Depends on:** Step 3
- **Files:**
  - change `src/lib/admin/assistantSectionSpendingCards.ts`
  - change `src/lib/admin/assistantSectionSubscriptionTags.ts`
  - change `src/lib/admin/assistantSectionKit.ts`
  - change `e2e/assistant-manages-spending-cards.spec.ts`
- **Reuse:** `dependentLines` of the tags section: extract only the capped names text into one shared helper `cappedNames(names: string[]): string` (first 10 joined by `, `, then ` and N more`), exported from `assistantSectionKit.ts` and used by both sections; each section keeps its own sentence frame; `cardDependents` and `readMoneyData` of Step 2; the delete card's dependents lines of `AssistantListCards.tsx` as they are.
- **Risk:** high — implements the rule that a card's dependent records are named before Approve and that nothing stored is sent.
- **Verify:**
  - `npx playwright test e2e/assistant-manages-spending-cards.spec.ts -g "E2E-17|E2E-18|E2E-19|E2E-20"` → 4 passed
  - `npx playwright test e2e/assistant-manages-subscription-tags.spec.ts e2e/assistant-manages-all-subscriptions-design.spec.ts --workers=1` → all passed
- **Stop-if:** `dependents` is not carried by the delete reply to the browser (`AssistantListCards.tsx` draws no lines), or `assistantClient.ts` caps `dependents` below 4 lines.
- **Notes:** the lines are those of the Contract's Dependents row; the first (amounts) is fixed text, the other two come from `cardDependents`. The tag section's own lines and test rows stay as they are; only where the "at most 10, then and N more" text is built moves. A failed read of the data is the plain unavailable reply.

### Step 5 — The `cannot` sentence and the standing documents

- **Tests:** E2E-21
- **Depends on:** Step 4
- **Files:**
  - change `src/lib/admin/assistant.ts`
  - change `CLAUDE.md`
  - change `Reference.md`
  - change `e2e/assistant-writes-study-notes.spec.ts`
  - change `e2e/assistant-drafts-blog-posts.spec.ts`
  - change `e2e/assistant-edits-profile.spec.ts`
  - change `e2e/assistant-manages-other-lists.spec.ts`
  - change `e2e/assistant-manages-certifications.spec.ts`
  - change `e2e/assistant-adds-task.spec.ts`
  - change `e2e/assistant-manages-subscriptions.spec.ts`
  - change `e2e/assistant-manages-subscription-tags.spec.ts`
  - change `e2e/assistant-manages-spending-cards.spec.ts`
- **Reuse:** the existing `ASSISTANT_MESSAGES.cannot` constant, edited in place; no second copy of the sentence.
- **Risk:** low — one constant, documentation and eight literals.
- **Verify:**
  - `npx playwright test e2e/assistant-manages-spending-cards.spec.ts -g "E2E-21"` → 1 passed
  - `npx playwright test e2e/assistant-writes-study-notes.spec.ts e2e/assistant-drafts-blog-posts.spec.ts e2e/assistant-edits-profile.spec.ts e2e/assistant-manages-other-lists.spec.ts e2e/assistant-manages-certifications.spec.ts e2e/assistant-adds-task.spec.ts e2e/assistant-manages-subscriptions.spec.ts e2e/assistant-manages-subscription-tags.spec.ts --workers=1` → all passed
  - `npx playwright test e2e/assistant-manages-spending-cards.spec.ts` → 21 passed
- **Stop-if:** `git grep "add, rename or delete a subscription tag or set a subscription's tag"` in `e2e/` finds a spec outside the eight named here.
- **Notes:** `CLAUDE.md` and `Reference.md` gain the card rules of the assistant: spending cards are proposed and saved through the existing cards route after Approve (a delete after Approve and a separate confirmation); the server reads the cards, the payment links and the repayments only to find a card and to name what goes with a deleted one, none of it is sent to the answer service; SGD is the default currency of an added card or subscription and is marked "Suggested"; a card's currency is never changed; nothing is published and no saved version is kept. The sentence "never read or written by the assistant" about the friend repayments becomes "read by the assistant only to count what a card delete removes, never written", and the missing-currency question wording of the assistant's route row and suggestion paragraph is replaced by the SGD default.

## Version history

| Version | Date | Change |
| ------- | ---- | ------ |
| 1 | 2026-12-18 | First version. |
| 2 | 2026-12-18 | Review round: currency-only edit reaches the problem card (`assistantLists.ts`), shared `cappedNames`, notes. |
| 2.1 | 2026-12-18 | Plan correction (Section 8 only): Step 3 Notes name the files that belong to Steps 4 and 5 and must not be changed there. |
| 2.2 | 2026-12-18 | Plan correction (Section 8 only): Step 3 Notes gain a "Must not touch" list naming the 11 files of Steps 4 and 5. |
