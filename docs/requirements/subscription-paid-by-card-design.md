# Design: subscription-paid-by-card

Status: reviewed
Intent: docs/requirements/subscription-paid-by-card-intent.md
Decomposition: docs/requirements/subscription-paid-by-card.md

## Shape in one paragraph

Who pays a subscription is one link, stored apart from the subscription exactly as its tag is (intent §8): the table
`subscription_payments` (one row per paid subscription, `subscription_id` the primary key; a row whose `card_id` is null
is Cash, no row is Not set; both references `on delete cascade`, so deleting a card or a subscription removes only the
link). One server service (`subscriptionPaymentStore.ts`) behind one owner-only route (`/api/admin/subscriptions/payment/`)
reads and sets it, and one client-safe rule module (`subscriptionPayment.ts`) holds every rule about a payer: the choices
for a currency, the currency check, the label, the clearing on a currency change and the match of a typed card name. The
subscriptions route, the tag route and the card route never touch a payer, so saving the six values, a tag or a card
rename can never change one. The section reads the payments and the payer cards through one browser hook; the spending
area tells it when a card changed, so a deleted card's subscriptions read Not set at once. The charts take the payments
as one more input of `spendingFigures.ts`, and the one month rule of what a subscription takes off its payer
(`chargeCents`) sits beside `monthlyCents` in `subscriptionTotals.ts`. The assistant reads the payer cards on the server
through one new record loader and matches the typed name there; no card name or id goes into the model's message.

The SQL of the link table lives in `spendingSql.ts`, because its foreign key names `spending_cards` and that text is
pinned to `spendingSql.ts` and `spendingStore.ts` (monthly-card-spending B3, `e2e/manage-spending-cards.spec.ts` E2E-10).
The service reads the cards through the existing card service (`createSpendingCardService().list()`), never a second
card reader. Two lines of the monthly-card-spending design are amended by the first slice (its B2 importer list and its
B5 list of files that may hold the word `spending`), with the same change to `e2e/monthly-card-spending-design.spec.ts`.

## Modules

- `src/lib/admin/subscriptionPayment.ts`: the client-safe rules of the goal, run by the form, the server, the figures
  and the assistant: the types `SubscriptionPayment` (`{ subscriptionId, payer }`, payer `CASH_SOURCE` or a card id;
  a subscription with no entry is Not set) and `PayerCard` (`Pick<SpendingCard, "id" | "name" | "currency">`),
  `PAYMENT_TEXTS` (`Not set`, `Cash`, the line prefix, the messages), `payerChoices(currency, cards)` (Not set, Cash,
  then each card of that currency in card order), `checkPayer(payer, currency, cards)` (problems `invalid`,
  `card-not-found`, `payer-currency`), `paymentOf(subscriptionId, payments)`, `paymentLabel(payer, cards)`,
  `paymentLineText`, `payerAfterCurrency(payer, cards, currency)` (a card payer of another currency becomes Not set,
  Cash stays) and, from the third slice, `matchPayer(typed, cards)` (Not set, Cash, one card by its full name ignoring
  capitals through `tagKey`, or no match / several matches). May import: `./spending` (`CASH_SOURCE`, `SpendingCard`),
  `./subscriptions`, `./taskTags` (`tagKey`). Must not import: `server-only`, `react`, anything under `@/lib/server/`,
  any client module.
- `src/lib/admin/subscriptionPaymentClient.ts`: the only caller of `/api/admin/subscriptions/payment/`
  (`createHttpSubscriptionPaymentStore`: `list()` answers `{ payments, cards }`, `set(subscriptionId, payer)`; errors
  `SubscriptionPaymentRejected` with its problem and `SubscriptionPaymentGone`). May import: `./subscriptionPayment`,
  `./restClient`, `./wire`, `./subscriptions`. Must not import: `@/lib/server/`, `react`, `./spending`, `./spendingClient`.
- `src/lib/server/spendingSql.ts` (existing, changed): gains `SUBSCRIPTION_PAYMENT_SCHEMA_STATEMENTS` (the same
  statements as the migration) and the link's SQL texts (list, set by upsert, clear, the subscriptions' ids and
  currencies). `SPENDING_SCHEMA_STATEMENTS` is unchanged. May import: `server-only`.
- `src/lib/server/subscriptionPaymentStore.ts`: the payment service `createSubscriptionPaymentService()` with
  `list()` → `{ payments, cards }` and `set(subscriptionId, body)`; its own `ownSchemaRunner` step
  `subscriptionPayments` whose statements are `SUBSCRIPTION_SCHEMA_STATEMENTS`, then `SPENDING_SCHEMA_STATEMENTS`, then
  `SUBSCRIPTION_PAYMENT_SCHEMA_STATEMENTS` (referenced tables first, as the tag step does); stand-in key
  `subscription_payments`; one `standInWriteQueue`. `list()` answers only links whose subscription exists and whose payer
  is Cash or an existing card of the subscription's own currency (so a deleted card, a deleted subscription or a changed
  currency reads as Not set on the stand-in and the database alike). May import: `server-only`, `@/lib/admin/subscriptionPayment`,
  `@/lib/admin/subscriptions`, `@/lib/admin/list` (`LIST_ID_PATTERN`), `@/lib/admin/wire`, `@/lib/server/database`,
  `@/lib/server/standin`, `@/lib/server/spendingSql`, `@/lib/server/subscriptionSql`, `@/lib/server/spendingStore`
  (`createSpendingCardService` only). Must not import: `@/lib/server/subscriptionStore` (its importers are pinned),
  `@/lib/auth`, any other store.
- `src/app/api/admin/subscriptions/payment/route.ts`: owner-only `GET` (the payments and the payer cards) and
  `PUT?subscriptionId=` with the body exactly `{ payer }` (null, `"cash"` or a card id); 400 `invalid`, 400
  `payer-currency`, 404 `not-found`, 404 `card-not-found`, 503 `unavailable`. May import: `@/lib/auth` (`getPanelState`),
  `@/lib/server/adminRoute`, `@/lib/server/subscriptionPaymentStore`. Must not read `process.env`.
- `src/app/components/admin/useSubscriptionPayments.ts`: the one browser state of the payments and the payer cards
  (`load`, `payments`, `cards`, `retry`, `reload`, `setPayment`). May import: `react`, `@/lib/admin/subscriptionPayment`,
  `@/lib/admin/subscriptionPaymentClient`. Must not import: `@/lib/server/`, `@/lib/admin/spending`, `./useSpending`.
- `src/app/components/admin/SubscriptionPaymentChoice.tsx`: the form's payment field, a native `select` (keyboard
  alone, readable at 375 px) whose options are `payerChoices` of the form's chosen currency; shows the load failure with
  Try again. May import: `react`, `@/lib/admin/subscriptionPayment`, `./formParts`, `./subscriptions.module.css`. Must
  not import: any client or store, `@/lib/server/`.
- `src/app/components/admin/SubscriptionsSection.tsx` (existing, changed): the one bridge. It calls
  `useSubscriptionPayments`, renders `SubscriptionPaymentChoice` in the add and change form, saves the subscription
  first and then the payment when the choice differs from the stored one (a failed payment save says so and the stored
  payment stays), passes each row its payment line, passes `payments.reload` to `SpendingArea` as `onCardsChange`, and
  (second slice) passes the payments to `SpendingArea`.
- `src/app/components/admin/SpendingArea.tsx` (existing, changed): calls `onCardsChange` after a card add, rename or
  delete succeeds (in the handler, never in an effect); from the second slice hands the payments to `buildMonthPie` and
  `buildYearBars`. It stays the only user of `useSpending`.
- `src/lib/admin/subscriptionTotals.ts` (existing, changed by the second slice): gains `chargeCents(plan, month)`.
- `src/lib/admin/spendingFigures.ts` (existing, changed by the second slice): `spendSources` takes the payments and
  subtracts. May import, beyond its existing list: `./subscriptionPayment` (types and `paymentOf` only).
- The assistant (third slice): `assistantFamily.ts` (`RecordLoaders` gains `readPayersForAssistant`),
  `assistantBoard.ts` (its reader, and the subscriptions entries carry their current payer, both through
  `createSubscriptionPaymentService().list()`), `assistantStore.ts` (`contextOf` fills the loader),
  `assistantSectionKit.ts` (one optional `resolve` extra), `assistantLists.ts` (calls it before building),
  `assistantSectionSubscriptions.ts` (a `payment` row; the currency check as a row problem, so a card of another currency
  is shown marked and cannot be approved), `assistantSubscriptionStore.ts` (saves the payment after the subscription,
  through a lazy `import("./subscriptionPaymentClient")`, as it loads the subscriptions client), `assistantSuggest.ts`
  (`payment` is a `fact`: never suggested, never marked), `answer.ts` (the `payment` key of `sub-add` and `sub-edit`,
  copied as typed; it leaves `leftOut`), `assistantSectionApprove.ts` and `AssistantCardParts.tsx` (the saved-without-payment
  outcome and its text). No assistant file imports a spending module.
- `src/lib/admin/assistantSubscriptionPayment.ts` (third slice, added by the thermos fix T3): the one home of the
  assistant's payer matching (through `matchPayer`), the payer-read gate (whether a proposal holds a typed payment, so
  `readPayersForAssistant` is read only then) and the text of the payment question; called by the subscriptions
  section's `resolve` in `assistantSectionSubscriptions.ts`, so the generic `assistantLists.ts` and
  `assistantSectionKit.ts` hold no payment wording or matching. May import: `./subscriptionPayment`,
  `./assistantQuestion`, `./assistantFamily`, `./assistantSectionKit` (types). Imported only by
  `src/lib/admin/assistantSectionSubscriptions.ts`. Must not import: `@/lib/server/`, `react`, a spending module.

## Shared helpers

- `payerChoices`, `checkPayer`, `paymentOf`, `paymentLabel`, `paymentLineText`, `payerAfterCurrency`, `PAYMENT_TEXTS`
  in `src/lib/admin/subscriptionPayment.ts`: the form's options, the server's and the assistant's currency check, the row
  label and the clearing on a currency change, all one rule. Used by: `set-subscription-payment-method`,
  `no-double-count-paid-subscriptions`, `assistant-sets-subscription-payment`.
- `matchPayer` in `src/lib/admin/subscriptionPayment.ts`: a typed payment to Not set, Cash or one card (full name,
  ignoring capitals through `tagKey`), or the cards to ask among. Used by: `assistant-sets-subscription-payment`.
- `createSubscriptionPaymentService` in `src/lib/server/subscriptionPaymentStore.ts`: the one reader and writer of the
  link and the one place the server lists payer cards (through `createSpendingCardService().list()`). Used by:
  `set-subscription-payment-method`, `assistant-sets-subscription-payment`.
- `createHttpSubscriptionPaymentStore` in `src/lib/admin/subscriptionPaymentClient.ts`: the one browser client of the
  payment route; the section's hook and the assistant's approve both save through it. Used by:
  `set-subscription-payment-method`, `assistant-sets-subscription-payment`.
- `useSubscriptionPayments` in `src/app/components/admin/useSubscriptionPayments.ts`: the one browser state the rows,
  the form and the charts read. Used by: `set-subscription-payment-method`, `no-double-count-paid-subscriptions`.
- `chargeCents` in `src/lib/admin/subscriptionTotals.ts`: what one subscription takes off its payer in a month (a
  monthly price every month; a yearly price whole in its stored renewal month, the same `month` field `nextRenewal`
  reads, and nothing in other months), rounded as `monthlyCents` rounds a price. Used by:
  `no-double-count-paid-subscriptions`.
- Existing, reused and never copied: `CASH_SOURCE` and `SpendingCard` (`src/lib/admin/spending.ts`);
  `createSpendingCardService` (`src/lib/server/spendingStore.ts`); `tagKey` (`src/lib/admin/taskTags.ts`);
  `LIST_ID_PATTERN` (`src/lib/admin/list.ts`); `hasOnlyKeys`, `isObject` (`src/lib/admin/wire.ts`); `request`,
  `readEnvelope`, `Rejected` (`src/lib/admin/restClient.ts`); `ownSchemaRunner`, `standInWriteQueue`
  (`src/lib/server/database.ts`); `readStandInList`, `writeStandInList` (`src/lib/server/standin.ts`);
  `SUBSCRIPTION_SCHEMA_STATEMENTS` (`src/lib/server/subscriptionSql.ts`); `ownerRefusal`, `guarded`, `problemReply`,
  `paramOf`, `readBody`, `reply` (`src/lib/server/adminRoute.ts`); `inputStyle`, `labelStyle`, `Notice`, `buttonStyle`
  (`src/app/components/admin/formParts.tsx`); `monthlyCents`, `amountText`, `withLeftOver`, `incomeNotes`,
  `notIncludedNotes` (the figures kit); `missingQuestion`, `QUESTION_REASONS` (`src/lib/admin/assistantQuestion.ts`)
  for the which-card question.

## Extension points

- Subscription payer: `src/lib/server/subscriptionPaymentStore.ts` (`createSubscriptionPaymentService`), the route
  `/api/admin/subscriptions/payment/`, the hook `useSubscriptionPayments` and the rules of `subscriptionPayment.ts`. A
  slice extends it by reading `list()` on the server or the hook's `payments` in the browser and saving through `set`;
  never by a column, key or query on the subscriptions, tags or cards routes. Used by: `set-subscription-payment-method`,
  `no-double-count-paid-subscriptions`, `assistant-sets-subscription-payment`.
- Spending chart notes (existing, in the map): `SPENDING_NOTES` of `src/lib/admin/budgetSlices.ts` (re-exported by
  `spendingFigures.ts`). The second slice adds the member `payments-unreadable` ("The payments could not be loaded, so
  nothing is taken off a card or Cash.") and its text; a missing text is a compile error. Used by:
  `no-double-count-paid-subscriptions`.
- Assistant record loaders (existing code, recorded now): `RecordLoaders` of `src/lib/admin/assistantFamily.ts`,
  filled by `contextOf` in `src/lib/server/assistantStore.ts` from `src/lib/server/assistantBoard.ts`. The third slice adds
  `readPayersForAssistant(): Promise<readonly PayerCard[]>`; `contextOf` is a type error until it is filled. A loader's
  result never reaches the model's message. Used by: `assistant-sets-subscription-payment`.
- Assistant section look-up: one optional extra `resolve(values, loaders)` on `SectionExtras` of
  `src/lib/admin/assistantSectionKit.ts`, called by `readListReply` in `assistantLists.ts` before a proposal is built: it
  turns a typed reference to another store's record into a stored value, or into the one short question turn (reason
  `ask`, no Approve). The subscriptions descriptor is its first user. Used by: `assistant-sets-subscription-payment`.
- Assistant list section descriptors (existing, in the map): the subscriptions descriptor gains the `payment` row and
  its check. Used by: `assistant-sets-subscription-payment`.
- Assistant approval card states (existing, in the map): `CARD_STATE_TEXT` gains the state of a subscription saved
  whose payment was not ("Saved. The payment could not be saved; it is still Not set." or its earlier payment). Used by:
  `assistant-sets-subscription-payment`.
- Owner-only admin route (existing, in the map): the payment route builds `ownerRefusal(getPanelState)` once and starts
  each handler with `const refused = await refusal();`. Used by: `set-subscription-payment-method`.
- First-use schema step (existing, in the map): the payment service's own step `subscriptionPayments`, referenced tables
  first. The link is a subscription link like the tag link, not a spending table, so the "one `spending` step" rule of
  the spending tables is kept. Used by: `set-subscription-payment-method`.

## Loads that recover

- The hook `useSubscriptionPayments` has one failure state (`load: "failed"`): the section shows "The payments could not
  be loaded." with a Try again button that reads again without a reload. While it is failed the rows show no payment
  line, the form's payment choice is disabled with the same message and a saved subscription sends no payment request
  (its stored payment stays), and the charts draw as before this goal with the `payments-unreadable` note. Each read is
  numbered; an answer of a read that a newer read (a retry, a card change, a save) has overtaken is ignored, as
  `useSpending` does.
- The assistant's loader failing is a failed read of the turn, answered as the assistant answers any failed read; nothing
  is saved.

## Boundaries

- B1: `@/lib/server/subscriptionPaymentStore` is imported only by `src/app/api/admin/subscriptions/payment/route.ts` and `src/lib/server/assistantBoard.ts`; `subscriptionPaymentClient` (as `@/lib/admin/subscriptionPaymentClient` or `./subscriptionPaymentClient`, in an `import` statement or an `import(...)` call) only by `src/app/components/admin/useSubscriptionPayments.ts` and `src/lib/admin/assistantSubscriptionStore.ts`; and `useSubscriptionPayments` (as `./useSubscriptionPayments` or `@/app/components/admin/useSubscriptionPayments`) only by `src/app/components/admin/SubscriptionsSection.tsx`.
- B2: In `src/` and `public/`, the text `subscription_payments` appears only in `src/lib/server/spendingSql.ts` and `src/lib/server/subscriptionPaymentStore.ts`, and the text `subscriptions/payment` only in `src/lib/admin/subscriptionPaymentClient.ts`.
- B3: In `src/app/api/admin/subscriptions/payment/route.ts`, when it exists, `ownerRefusal(getPanelState)` comes before the first exported handler, every exported handler's body starts with `const refused = await refusal();`, the file has `export const dynamic = "force-dynamic"`, it does not contain `process.env`, and it imports from `@/lib/server/` only `adminRoute` and `subscriptionPaymentStore`.
- B4: None of `src/lib/admin/subscriptionsClient.ts`, `src/lib/server/subscriptionStore.ts`, `src/lib/server/subscriptionSql.ts`, `src/app/api/admin/subscriptions/route.ts`, `src/lib/server/subscriptionTagStore.ts`, `src/lib/admin/subscriptionTagsClient.ts`, `src/app/api/admin/subscriptions/tags/route.ts`, `src/lib/server/spendingStore.ts`, `src/lib/admin/spendingClient.ts`, `src/app/api/admin/subscriptions/cards/route.ts`, `src/lib/admin/subscriptionBudget.ts`, `src/app/components/admin/SubscriptionBudget.tsx`, `src/app/components/admin/SubscriptionTotals.tsx` or `src/lib/admin/subscriptionFilter.ts` contains `payment` or `payer` (matched ignoring capitals).
- B5: The migration `supabase/migrations/20261215030000_subscription_payments.sql`, when it exists, contains `create table if not exists subscription_payments`, `enable row level security` and `on delete cascade`, and, outside `--` comment lines and matched ignoring capitals, no `insert into`, no `delete from`, no `drop` followed by a space, no `truncate` and no `alter table subscriptions`.
- B6: `src/lib/admin/subscriptionPayment.ts`, when it exists, has no import of `server-only`, `react` or any path under `@/lib/server/` and contains neither `fetch(`, `/api/` nor `process.env`; and in `src/` the names `payerChoices`, `checkPayer`, `paymentLabel`, `payerAfterCurrency` and `matchPayer` are declared (as `export const <name>` or `export function <name>`) only in `src/lib/admin/subscriptionPayment.ts`, and `chargeCents` only in `src/lib/admin/subscriptionTotals.ts`.
- B7: Neither `src/lib/admin/spendingFigures.ts` nor `src/lib/admin/budgetSlices.ts` contains `price * 100`, `price*100` or `/ 12`, and `src/lib/admin/spendingFigures.ts`, when it contains the word `payer` or `payments`, imports `chargeCents` from `./subscriptionTotals` or `@/lib/admin/subscriptionTotals`.
- B8: `src/lib/server/answer.ts` and `src/app/api/admin/assistant/route.ts` contain none of `subscriptionPayment`, `PayerCard` or `readPayers` (matched ignoring capitals), and no file of `src/` whose path contains `assistant` (matched ignoring capitals), except `src/lib/server/assistantBoard.ts` for `spendingStore` and `src/lib/admin/assistantMoneyApprove.ts` for `spendingClient` (assistant-manages-spending-cards), and `src/lib/admin/assistantCardApprove.ts` and `src/lib/admin/assistantOffsetApprove.ts` for `spendingClient` (widened by thermos fix Q6 of assistant-manages-all-subscriptions, which names these files), contains `spendingStore`, `spendingSql`, `spendingClient`, `useSpending`, `spending_cards`, `spending_amounts` or `subscription_payments`.
- B9: Every file listed under some slice's `Adds:` in this design that ends in `.ts`, `.tsx` or `.css` and exists contains no `dark:`, `rgb(`, `hsl(`, `oklch(`, hex colour (`#` followed by 3 to 8 hex digits and a word boundary), `console.`, `localStorage` or `sessionStorage`.
- B10: In `src/` and `public/`, the text `subscriptionPayment` (matched ignoring capitals) appears only in files listed under some slice's `Adds:` or `Changes:` in this design.

## Slices

### set-subscription-payment-method
Adds:
- `supabase/migrations/20261215030000_subscription_payments.sql`
- `src/lib/admin/subscriptionPayment.ts`
- `src/lib/admin/subscriptionPaymentClient.ts`
- `src/lib/server/subscriptionPaymentStore.ts`
- `src/app/api/admin/subscriptions/payment/route.ts`
- `src/app/components/admin/useSubscriptionPayments.ts`
- `src/app/components/admin/SubscriptionPaymentChoice.tsx`
Changes:
- `src/lib/server/spendingSql.ts`
- `src/app/components/admin/SubscriptionsSection.tsx`
- `src/app/components/admin/SubscriptionEntry.tsx`
- `src/app/components/admin/SpendingArea.tsx`
- `src/app/components/admin/subscriptions.module.css`
- `docs/requirements/monthly-card-spending-design.md`
- `e2e/monthly-card-spending-design.spec.ts`
- `CLAUDE.md`
- `Reference.md`
Uses: Subscription payer, `payerChoices`, `checkPayer`, `paymentOf`, `paymentLabel`, `paymentLineText`, `payerAfterCurrency`, `PAYMENT_TEXTS`, `createSubscriptionPaymentService`, `createHttpSubscriptionPaymentStore`, `useSubscriptionPayments`, `CASH_SOURCE`, `createSpendingCardService`, `SUBSCRIPTION_SCHEMA_STATEMENTS`, Owner-only admin route, First-use schema step.

Notes for the spec: the table `subscription_payments` (`subscription_id text primary key references subscriptions (id)
on delete cascade`, `card_id uuid references spending_cards (id) on delete cascade` with null meaning Cash, `updated_at`;
an index on `card_id`; row level security on, no policy), in the migration and in `SUBSCRIPTION_PAYMENT_SCHEMA_STATEMENTS`
alike. Wire: `GET` answers `{ payments: [{ subscriptionId, payer }], cards: [{ id, name, currency }] }`; `PUT?subscriptionId=`
takes exactly `{ payer }` and answers `{ payer }`; null deletes the row. The set checks, in one exclusive run: the
subscription exists (404 `not-found`), the card exists (404 `card-not-found`, also on a foreign-key failure), and its
currency is the subscription's (400 `payer-currency`). The form's choice resets to Not set when its currency changes
to one the chosen card does not have (`payerAfterCurrency`), so a currency change sends the clearing `PUT`; the server's
read never answers a card payer of another currency in any case. The row line reads `Payment: Not set`, `Payment: Cash`
or `Payment: <card name>` in words. The monthly-card-spending amendment: its B2 adds
`src/lib/server/subscriptionPaymentStore.ts` to the importers of `@/lib/server/spendingStore`, and its B5 adds
`src/lib/server/subscriptionPaymentStore.ts` and `src/lib/admin/subscriptionPayment.ts` to the files that may hold the
word `spending`; nothing else of that design changes. The charts do not change in this slice.

### no-double-count-paid-subscriptions
Adds:
Changes:
- `src/lib/admin/subscriptionTotals.ts`
- `src/lib/admin/spendingFigures.ts`
- `src/lib/admin/budgetSlices.ts`
- `src/app/components/admin/SpendingArea.tsx`
- `src/app/components/admin/SubscriptionsSection.tsx`
- `src/lib/admin/assistantMoneyData.ts`
- `CLAUDE.md`
- `Reference.md`
Uses: `chargeCents`, `paymentOf`, Subscription payer, `useSubscriptionPayments`, Spending chart notes, `monthlyCents`, `withLeftOver`, `amountText`.

Notes for the spec: `buildMonthPie` and `buildYearBars` take `payments: readonly SubscriptionPayment[] | null` (null while
not loaded or failed: the charts as today, and the `payments-unreadable` note when failed). In `spendSources`, a card or
Cash source with a recorded amount for the month is that amount minus the `chargeCents` of every subscription in the
chart currency it pays, floored at zero; a source with no recorded amount is unchanged (nothing is taken off, it reads
`Not recorded` as today). A payer brought down to zero shows `SGD 0.00 (0%)` in the pie's list and a zero part in the
year's month line, not `Not recorded`; a recorded zero that pays nothing keeps today's text, so the existing pie and bar
specs keep passing. The Subscriptions source, `monthlyTotals`, the tag pie and its Left over are untouched; Left over and
the over-income note take the reduced spend. The subscriptions passed to the figures carry `id` and `month`.

### assistant-sets-subscription-payment
Adds:
- `src/lib/admin/assistantSubscriptionPayment.ts`
Changes:
- `src/lib/admin/subscriptionPayment.ts`
- `src/lib/admin/assistantFamily.ts`
- `src/lib/admin/assistantSectionKit.ts`
- `src/lib/admin/assistantLists.ts`
- `src/lib/admin/assistantSectionSubscriptions.ts`
- `src/lib/admin/assistantSubscriptionStore.ts`
- `src/lib/admin/assistantSuggest.ts`
- `src/lib/admin/assistantSectionApprove.ts`
- `src/lib/server/assistantBoard.ts`
- `src/lib/server/assistantStore.ts`
- `src/lib/server/answer.ts`
- `src/app/components/admin/AssistantCardParts.tsx`
- `src/app/components/admin/AssistantListCards.tsx`
- `CLAUDE.md`
- `Reference.md`
Uses: `matchPayer`, `checkPayer`, `paymentLabel`, `payerAfterCurrency`, `createSubscriptionPaymentService`, `createHttpSubscriptionPaymentStore`, Subscription payer, Assistant record loaders, Assistant section look-up, Assistant list section descriptors, Assistant approval card states, `missingQuestion`.

Notes for the spec: the model's `sub-add` gains `"payment":string|null` and `sub-edit`'s `set` may hold `payment`, the
owner's words as typed ("Visa", "cash", "not set"); a payment method no longer goes to `leftOut`. On the server the
section's `resolve` matches it with `matchPayer` against `readPayersForAssistant()`; no match or more than one is a
question turn (reason `ask`) naming the cards it read, built on the server and never sent to Anthropic; the owner's
answer comes back in the earlier turns and is matched again. A card of another currency than the proposal's is a row
problem from `checkPayer` (`payer-currency`), so the card is marked and has no working Approve. An edit whose
instruction names no payment has no payment row change and sends no payment request. Approve saves the six values
through the subscriptions route, then the payment through `createHttpSubscriptionPaymentStore().set`; a failed payment
save (a card deleted in another tab) leaves the subscription saved and shows the saved-without-payment state. The
subscriptions entries the board reads carry their current payment so the edit card shows the old and new value.
