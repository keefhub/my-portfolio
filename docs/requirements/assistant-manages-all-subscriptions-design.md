# Design: assistant-manages-all-subscriptions

Status: reviewed
Intent: docs/requirements/assistant-manages-all-subscriptions-intent.md
Decomposition: docs/requirements/assistant-manages-all-subscriptions.md

## Shape in one paragraph

The assistant already has a kit that turns one model reply into a checked add, change or delete of a named record and
saves it through the record's own route after Approve: the list section kit (`assistantSectionKit.ts`,
`assistantListSections.ts` `SECTIONS`, `assistantLists.ts`, `AssistantListCards.tsx`, `assistantSectionApprove.ts`).
It is what subscriptions use today. **Tags, spending cards and friend repayments become three more list sections of
that kit**, each one descriptor file and one line in `SECTIONS`. They get no family, card component or approve path of
their own. The kit gains three things all three need, added once: a delete that names its dependent records
(`SectionExtras.dependents`), a name that must be unique and is otherwise a marked problem (`SectionRules.uniqueName`),
and a suggested default that depends on today (`suggestDefaults` as a function of the day). **A subscription's tag is one
more row of the existing subscriptions descriptor**. It works exactly as the payment row does: the server resolves the
typed tag words through a record loader, and Approve saves the six values through the subscriptions route and then the
tag through the tags route, as a follow-up step. So a change that names no tag sends no tag request, and the subscriptions
route never sees a tag. **The income and a month's spending amount are not records of a list.** They are one new family
(`assistantMoney.ts`, model kinds `income-set` and `spend-set`) with one card file (`AssistantMoneyCards.tsx`). **Read
answers are one more family** (`assistantAnswers.ts`, model kind `sub-question`). Its reply is a plain message with the new
reason `answer`, worked out on the server from a fresh read through a typed table of questions. Every figure in an answer
comes from the module the screen uses (`subscriptionTotals.ts`, `subscriptionRenewal.ts`, `spendingFigures.ts`), so the
chat and the section agree. All the server reads go through two new read-only record loaders in `assistantBoard.ts`:
`readMoneyData` (one snapshot) and `readSpendingAmounts(year)`. All the browser saves go through four approve modules, one per store job:
`assistantTagApprove.ts` (tags and a subscription's tag), `assistantCardApprove.ts` (cards), `assistantMoneyApprove.ts`
(income and a month's amount) and `assistantOffsetApprove.ts` (repayments). They are the only assistant files that load
the tags, income and spending clients, each only the client it saves through. The model still gets
only the owner's typed words and the earlier turns that are already allowed. It names a kind and copies typed words, and
the server finds the record and writes every value shown.

## Modules

- `src/lib/admin/assistantMoneyData.ts` (new, slice 1): the client-safe type `MoneyData`, the one snapshot of the
  Subscriptions data that the record loader `readMoneyData` answers, plus small pure look-ups over it. Slice 1 creates it
  with `subscriptions`, `tags` and `tagLinks`. Slice 2 adds `cards`, `payments` and `offsets`, and slice 3 adds `income`;
  each field is added together with its read in `assistantBoard.ts`. Look-ups: `tagOf(subscriptionId, data)` (through
  `tagOfSubscription` of `subscriptionTags.ts`), `subscriptionsOfTag(tagId, data)` (slice 1) and `cardDependents(cardId,
  data)` (slice 2: the card's payment links and repayments, counted). May import (types and pure functions only):
  `./subscriptions`, `./subscriptionTags`, `./spending`, `./subscriptionPayment`, `./spendingOffsets`,
  `./subscriptionIncome`. Must not import: `server-only`, `react`, `@/lib/server/`, any `*Client` module.
- `src/lib/admin/assistantSectionSubscriptionTags.ts` (new, slice 1): the list-section descriptor of subscription tags.
  Its content is `{ name }`. Model kinds `sub-tag-add`, `sub-tag-edit` (flattened `set: { name }`) and `sub-tag-delete`.
  The name check is `checkTagName` of `taskTags.ts`, worded by `subscriptionTagProblemMessage`. It sets
  `rules.uniqueName: true`, so a name another tag holds (ignoring capitals) is a problem on the name row and cannot be
  approved. `dependents` reads `readMoneyData` and names the subscriptions that lose the tag, with their count; the
  subscriptions themselves are kept. `approve: () => tagApprove()`. May import: `./assistantSectionKit`, `./taskTags`,
  `./subscriptionTags`, `./assistantMoneyData`, `./assistantTagApprove`, `./wire`. Must not import: any `*Client`
  module, `@/lib/server/`, `react`.
- `src/lib/admin/assistantSubscriptionTag.ts` (new, slice 1): the tag job of the subscriptions section, the twin of
  `assistantSubscriptionPayment.ts`. `resolveSubscriptionTag(values, ctx)` drops a blank `tag`. Otherwise it reads
  `readMoneyData` and matches the typed words against the tags with `findTarget` of `assistantReader.ts` (an exact name
  ignoring capitals wins). The words `not set` / `none` (with a denial in the instruction) clear the tag. One match gives
  a draft tag `{ tagId, label }`. Several give the one question (reason `ask`), worded with `missingQuestion` and
  `joinWith(…, "or")`. No match gives a draft tag with `tagId: null`, which `check` reports as the marked problem "no such
  tag". The assistant never picks a tag the owner did not name. May import: `./assistantReader`, `./assistantQuestion`,
  `./assistantText`, `./assistantMoneyData`, `./assistantSectionKit` (types). Must not import: `@/lib/server/`, any
  `*Client` module.
- The browser save paths of this goal are four approve modules, one store job each (split by thermos fix Q6, so the
  subscription store no longer depends on every money save). Each loads only the client it saves through, with a relative
  `import()` on first use, as `assistantSubscriptionStore.ts` does today, so plain Node can load the descriptors. Every
  store is passed in optionally, so the specs can inject one. The shared gone-mapping `goneOn` stays in
  `assistantApproveCore.ts`; no approve module declares its own, nor its own `store ?? default` wrapper (`usedStore`) or
  gone-wrapped store (`approveStoreFrom`), both also of `assistantApproveCore.ts`. The one loader of the spending client is
  `loadSpendingClient()` of `assistantMoneyApprove.ts`, which `assistantCardApprove.ts` and `assistantOffsetApprove.ts` import.
  Each may import: `./assistantApproveCore`,
  `./assistantSectionApprove`, its own client (by `import()` only, types by `import type`) and the rules module its
  content is checked by. Must not import: `react`, `@/lib/server/`, any `@/` path (relative only), another approve
  module of this goal.
  - `src/lib/admin/assistantTagApprove.ts` (new, thermos fix Q6, slice 1): `TAGS_ENDPOINT`, `tagApprove():
    SectionApprove<TagContent>` and `subscriptionTagSetter()` (used by the follow-up step in
    `assistantSubscriptionStore.ts`, which imports this module and no other approve module of this goal). The only
    assistant file that loads `./subscriptionTagsClient`. Rules: `./taskTags`.
  - `src/lib/admin/assistantCardApprove.ts` (new, thermos fix Q6, slice 2): `CARDS_ENDPOINT` and `cardApprove()`
    (`addCard`, `renameCard`, `removeCard`; a rename sends the name only, never a currency). Loads `./spendingClient`.
    Rules: `./spending`.
  - `src/lib/admin/assistantMoneyApprove.ts` (new, slice 1; keeps slice 3's saves after thermos fix Q6):
    `approveIncome(edit)` and `approveSpending(edit)` (through `approveEdit` of `assistantApproveCore.ts`: a fresh read,
    a compare with the card's old value, one write). Loads `./subscriptionIncomeClient` and `./spendingClient`. Rules:
    `./subscriptionIncome`, `./spending`. Until the split lands it still holds the other three modules' exports.
  - `src/lib/admin/assistantOffsetApprove.ts` (new, thermos fix Q6, slice 4): `OFFSETS_ENDPOINT` and `offsetApprove()`
    (`addOffset`, `changeOffset`, `removeOffset`). Loads `./spendingClient`. Rules: `./spendingOffsets`.
- `src/lib/admin/assistantSectionSpendingCards.ts` (new, slice 2): the descriptor of spending cards. Its content is
  `{ name, currency }`. Model kinds `card-add`, `card-edit` and `card-delete`. The check is `checkCard` of `spending.ts`
  (1 to 60 characters, never Cash), worded by `cardProblemMessage`, with `rules.uniqueName: true`. An edit's `set` takes
  `name`. A `currency` in `set` is kept on the working content only as the marked problem "a card's currency cannot
  change" on the currency row, so it cannot be approved. `suggestDefaults: { currency: "SGD" }`, and the suggest subject
  `spending-cards` marks it. `dependents` names the card's monthly amounts, repayments and payment links (the last two
  counted through `cardDependents`). `approve: () => cardApprove()`. Cash is never an entry, so it can never be renamed
  or deleted. May import: `./assistantSectionKit`, `./spending`, `./subscriptions` (`SUBSCRIPTION_CURRENCIES`),
  `./assistantMoneyData`, `./assistantCardApprove`, `./wire`. Must not import: any `*Client` module, `@/lib/server/`.
- `src/lib/admin/assistantMonth.ts` (new, slice 3): the month words of the goal. `monthOfWords(value, today)` takes a
  month the model copied (a month name, a three-letter name, 1–12, or `YYYY-MM`). Without a year it answers the most
  recent such month up to the current Singapore month. It answers null for anything else. `monthWordTyped(value,
  instruction)` is the typed-in check. `monthText(month)` gives "November 2026" for answers and cards. Today is always
  the caller's `ctx.today`, which the server takes from the clock and turns into a Singapore day with `singaporeDay`;
  `currentSpendingMonth(today)` of `spending.ts` is the default month. May import: `./spending`, `./subscriptions`
  (`MONTH_NAMES`), `./calendar`. Must not import: `@/lib/server/`, `react`.
- `src/lib/admin/assistantMoneySource.ts` (new, slice 3): the one matcher of "a card or Cash" from the owner's words.
  `matchSource(typed, cards)` returns `Found<Source>` of `assistantReader.ts` (`Source = { source, label, currency }`,
  where `source` is a card id or `CASH_SOURCE`). It works through `findTarget` over the card names plus `Cash`.
  `sourceQuestion(noun, label, cards)` is the one `ask` text that names the cards and Cash, built with `missingQuestion`
  and `joinWith(…, "or")`. May import: `./assistantReader`, `./assistantQuestion`, `./assistantText`, `./spending`. Must
  not import: `@/lib/server/`, any `*Client` module.
- `src/lib/admin/assistantMoney.ts` (new, slice 3): `moneyFamily: ReplyFamily<MoneyReply>`, model kinds `income-set` and
  `spend-set` (both read when cut off). Reply kinds: `income-set` with `edit: { before: Income | null, after: { amount,
  currency }, problems, suggested? }`, and `spend-set` with `edit: { source, sourceLabel, month, currency, before: number
  | null, after: number | null, problems, suggested? }`. Income is checked by `checkIncome` and amounts by
  `checkSpendingEntry`, each with its own wording. With no currency named, the currency is SGD (the income) and marked;
  a typed currency outside the list is a marked problem. A card amount is in the card's own currency, so a different
  typed currency is a marked problem. Cash is in `cashCurrency(income)`. A missing month is `currentSpendingMonth(today)`,
  marked. The marks come from `suggestedKeys` with the subjects `income` and `spending`. A source that is not one single
  card or Cash: several give `ambiguous` through `pickFrom`, so the owner's reply is resolved on the server; none gives
  `ask` through `sourceQuestion`. `MONEY_MESSAGES` holds the card texts (saved, not saved, changed since, rejected). May
  import: `./assistantFamily`, `./assistantParse`, `./assistantReader`, `./assistantQuestion`, `./assistantSuggest`,
  `./assistantMonth`, `./assistantMoneySource`, `./assistantMoneyData`, `./subscriptionIncome`, `./spending`,
  `./moneyAmount`, `./subscriptions`, `./wire`. Must not import: `@/lib/server/`, any `*Client` module, `react`.
- `src/app/components/admin/AssistantMoneyCards.tsx` (new, slice 3): `incomeSetSpec(reply)` and
  `spendSetSpec(reply)`, which build a `ChangeCardSpec` from `AssistantCardParts.tsx` (`Changed`, `Field`, `Line`,
  `Problem`, `changeOutcome`, and the `suggested` prop, which is the only way to show "Suggested"). An old value reads
  "Not set" (income) or "None recorded" (amount). Approve is off while there are problems. It saves through
  `approveIncome` / `approveSpending` of `assistantMoneyApprove.ts`. May import: `@/lib/admin/assistantMoney`,
  `@/lib/admin/assistantMoneyApprove`, `@/lib/admin/assistantMonth`, `@/lib/admin/subscriptions` (`amountText`),
  `./AssistantCardParts`. Must not import: any `*Client` module, `@/lib/server/`.
- `src/lib/admin/assistantSectionSpendingOffsets.ts` (new, slice 4): the descriptor of friend repayments. Its content is
  `{ note, amount, source, sourceLabel, month }`. Model kinds `repay-add`, `repay-edit` and `repay-delete`. The check is
  `checkOffset` of `spendingOffsets.ts` (note 1–100, amount above 0 up to 1,000,000,000 with at most two decimals),
  worded by `offsetProblemMessage`. `resolve` turns the typed source into a card or Cash through `matchSource` (anything
  but one match is the `ask` of `sourceQuestion`) and the typed month through `monthOfWords`. `suggestDefaults: (today) =>
  ({ month: currentSpendingMonth(today) })` gives the default month, marked through the subject `spending-offsets`.
  `disambiguate` names entries by note, month and amount. `approve: () => offsetApprove()`. May import:
  `./assistantSectionKit`, `./spendingOffsets`, `./spending`, `./assistantMoneySource`, `./assistantMonth`,
  `./assistantMoneyData`, `./assistantOffsetApprove`, `./subscriptions` (`amountText`), `./wire`. Must not import: any
  `*Client` module, `@/lib/server/`.
- `src/lib/admin/assistantAnswers.ts` (new, slice 5): `answerFamily: ReplyFamily<AnswerReply>`, model kind `sub-question`
  with `{ question, source: string | null, month: string | null }`. `SUBSCRIPTION_QUESTIONS: { [Q in QuestionKind]:
  (data, args) => string }` holds one entry per question: `monthly-total` (`monthlyTotals`), `renewals` (`nextRenewal`,
  `isComingUp`, `renewalDateText` on `ctx.today`), `card-month` (`readSpendingAmounts(year)`; a missing value reads
  "none recorded", never zero), `income`, `left-over` (`buildMonthPie` of `spendingFigures.ts`, with the payments and
  repayments it already takes), `tags`, `cards` and `repayments`. The reply is `{ kind: "message", reason: "answer",
  text }`, with at most 1500 characters (the message limit; a long list ends with "and N more"). A source that fits
  several cards gives `ambiguous` through `pickFrom`; none gives `not-found`. A failed read answers
  `ANSWER_TEXTS.unavailable` and no figure. It writes nothing. May import: `./assistantFamily`, `./assistantParse`,
  `./assistantReader`, `./assistantQuestion`, `./assistantMoneySource`, `./assistantMonth`, `./assistantMoneyData`,
  `./subscriptionTotals`, `./subscriptionRenewal`, `./spendingFigures`, `./spendingOffsets`, `./subscriptionTags`,
  `./subscriptions`, `./wire`. Must not import: `@/lib/server/`, any `*Client` module, `react`.

Existing modules this goal changes (each named again under its slices):

- `src/lib/admin/assistantSectionKit.ts`. Slice 1 adds `SectionExtras.dependents?(entry, loaders): Promise<string[]>`,
  `SectionRules.uniqueName` (default false), `SectionLoaders = Partial<Pick<RecordLoaders, "readPayersForAssistant" |
  "readMoneyData">>` (replacing the inline `Pick` of `resolve`) and `chainResolvers(...resolvers)`. Slice 4 lets
  `suggestDefaults` be a function of today.
- `src/lib/admin/assistantListSections.ts`: one `SECTIONS` line per new section (slices 1, 2, 4). `buildAdd` and
  `buildEdit` turn a duplicate into a name-row problem when `rules.uniqueName` is set, and `buildEdit` takes the entries
  for that check (slice 1).
- `src/lib/admin/assistantLists.ts`. Slice 1: `ListDeletion.dependents?: string[]`, filled by the descriptor's
  `dependents` on delete; the loaders and `readMoneyData` are passed to `resolve` and `dependents`; the entries are
  passed to `buildEdit`. Slice 4: `ctx.today` is passed to a function `suggestDefaults`.
- `src/lib/admin/assistantSectionSubscriptions.ts`. Slice 1: a `tag` field and row (`on: "both"`, like `payment`), and
  `resolve: chainResolvers(resolveSubscriptionPayment, resolveSubscriptionTag)`. Slice 2: `suggestDefaults` gains
  `currency: "SGD"` and `askAmong` drops `currency`.
- `src/lib/admin/assistantSubscriptionStore.ts` (slice 1): `SubscriptionDraft.tag?: DraftTag`, plus a `followUp` step
  that sets the tag through `subscriptionTagSetter()` of `assistantTagApprove.ts` only when it differs from the stored one. The six values and the
  payment keep their own paths.
- `src/lib/admin/assistantSubscriptionPayment.ts` (slice 1): its private `orList` is replaced by `joinWith(…, "or")` of
  `assistantText.ts`. The tag and source questions use the same helper.
- `src/lib/admin/assistantFamily.ts`: `RecordLoaders` gains `readMoneyData()` (slice 1) and `readSpendingAmounts(year)`
  (slice 3).
- `src/lib/admin/assistantFamilies.ts`: `moneyFamily` (slice 3) and `answerFamily` (slice 5) join `ASSISTANT_FAMILIES`.
- `src/lib/server/assistantBoard.ts`: `readMoneyData` (slice 1; fields added by slices 2 and 3), `readSpendingAmounts`
  (slice 3), the new `SECTION_READERS` entries (slices 1, 2, 4), and the subscriptions reader fills `tag` (slice 1). It is
  the only assistant file that imports `subscriptionTagStore`, `subscriptionIncomeStore` and `spendingStore`, and it
  calls only their read methods.
- `src/lib/server/assistantStore.ts`: `contextOf` fills the new loaders (slices 1, 3). `ReplyKindsMatch` then forces the
  browser checks.
- `src/lib/admin/assistantSuggest.ts`. Slice 2 adds the policy `"default"`: a fact with a fixed default that is marked
  when it was not typed, never asked about and never judgement or worded, plus the subject `spending-cards`, and turns
  `subscriptions.currency` into `"default"`. Slices 3 and 4 add the subjects `income`, `spending` and
  `spending-offsets`.
- `src/lib/admin/assistantQuestion.ts`: `FACT_WORDS` gains the words of the facts these sections ask about (source,
  amount, note) where the question names them (slices 3, 4).
- `src/lib/admin/assistantClient.ts`. Slice 1: `listDelete` accepts the optional `dependents` (at most 20 lines). Slice 3:
  `REPLY_CHECKS` for `income-set` and `spend-set`.
- `src/lib/admin/assistant.ts`: `ASSISTANT_MESSAGES.cannot` names what the assistant now does (slices 1–5).
  `MESSAGE_REASONS` gains `answer` (slice 5).
- `src/app/components/admin/AssistantListCards.tsx` (slice 1): the delete card shows `deletion.dependents` as lines before
  Approve.
- `src/app/components/admin/AssistantChat.tsx` (slice 3): the cases for `income-set` and `spend-set`.
- `src/lib/server/answer.ts`: the assistant's instruction text names each new kind and its keys (slices 1–5). Slice 5
  removes "totalling subscriptions or advising on renewals" from the `cannot` list. Nothing else is sent.

## Shared helpers

- `MoneyData`, `tagOf`, `subscriptionsOfTag` and `cardDependents` in `src/lib/admin/assistantMoneyData.ts`: the one
  snapshot of the Subscriptions data that the server reads fresh for a request, and the look-ups over it. Used by:
  `assistant-manages-subscription-tags`, `assistant-manages-spending-cards`, `assistant-records-income-and-spending`,
  `assistant-manages-friend-repayments`, `assistant-answers-subscription-questions`.
- `readMoneyData` and `readSpendingAmounts` in `src/lib/server/assistantBoard.ts`: the read-only record loaders behind
  `MoneyData` and a year's amounts, through the existing services (`createSubscriptionService`,
  `createSubscriptionTagService`, `createSubscriptionPaymentService`, `createSpendingOffsetService`,
  `createSubscriptionIncomeService`, `createSpendingAmountService`). Used by: `assistant-manages-subscription-tags`,
  `assistant-manages-spending-cards`, `assistant-records-income-and-spending`, `assistant-manages-friend-repayments`,
  `assistant-answers-subscription-questions`.
- The four approve modules, every browser save of this goal through the existing clients and the approve core (`goneOn`
  and `approveEdit` of `src/lib/admin/assistantApproveCore.ts`): `tagApprove` and `subscriptionTagSetter` in
  `src/lib/admin/assistantTagApprove.ts` (used by `assistant-manages-subscription-tags`), `cardApprove` in
  `src/lib/admin/assistantCardApprove.ts` (used by `assistant-manages-spending-cards`), `approveIncome` and
  `approveSpending` in `src/lib/admin/assistantMoneyApprove.ts` (used by `assistant-records-income-and-spending`) and
  `offsetApprove` in `src/lib/admin/assistantOffsetApprove.ts` (used by `assistant-manages-friend-repayments`).
- `chainResolvers` in `src/lib/admin/assistantSectionKit.ts`: runs a section's resolvers in order and stops at the first
  question. Used by: `assistant-manages-subscription-tags`, `assistant-manages-friend-repayments`.
- `joinWith` in `src/lib/admin/assistantText.ts` (existing): the "a, b or c" join of every question that lists choices;
  it replaces the private `orList` of `assistantSubscriptionPayment.ts`. Used by: `assistant-manages-subscription-tags`,
  `assistant-records-income-and-spending`, `assistant-manages-friend-repayments`.
- `findTarget`, `Found` in `src/lib/admin/assistantReader.ts` and `pickFrom`, `missingQuestion` in
  `src/lib/admin/assistantQuestion.ts` (existing): finding a named record, and the question turns. Used by:
  `assistant-manages-subscription-tags`, `assistant-manages-spending-cards`, `assistant-records-income-and-spending`,
  `assistant-manages-friend-repayments`, `assistant-answers-subscription-questions`.
- `matchSource` and `sourceQuestion` in `src/lib/admin/assistantMoneySource.ts`: a card or Cash from the owner's words,
  and the one question that names the cards and Cash. Used by: `assistant-records-income-and-spending`,
  `assistant-manages-friend-repayments`, `assistant-answers-subscription-questions`.
- `monthOfWords`, `monthWordTyped` and `monthText` in `src/lib/admin/assistantMonth.ts`, built on `currentSpendingMonth`
  of `src/lib/admin/spending.ts` (existing): the month a request means and the Singapore-month default. Used by:
  `assistant-records-income-and-spending`, `assistant-manages-friend-repayments`,
  `assistant-answers-subscription-questions`.
- Existing rules reused, never copied: `checkTagName`/`tagKey` (`taskTags.ts`), `subscriptionTagProblemMessage`,
  `checkCard`/`cardProblemMessage`/`CASH_SOURCE`/`cashCurrency` (`spending.ts`), `checkIncome` (`subscriptionIncome.ts`),
  `checkSpendingEntry`, `checkMoneyAmount` (`moneyAmount.ts`), `checkOffset`/`offsetProblemMessage`
  (`spendingOffsets.ts`), `monthlyTotals` (`subscriptionTotals.ts`), `nextRenewal`/`isComingUp`/`renewalDateText`
  (`subscriptionRenewal.ts`), `buildMonthPie` (`spendingFigures.ts`) and `amountText` (`subscriptions.ts`). Used by:
  `assistant-manages-subscription-tags`, `assistant-manages-spending-cards`, `assistant-records-income-and-spending`,
  `assistant-manages-friend-repayments`, `assistant-answers-subscription-questions`.

## Extension points

- Assistant list section descriptors (reused): `src/lib/admin/assistantListSections.ts` `SECTIONS`. A slice extends it
  with one descriptor file and one line; `SECTION_READERS` in `assistantBoard.ts` is then a type error until the section's
  reader exists, and `answer.ts` must name its kinds. Tags, cards and repayments are sections, never families. Used by:
  `assistant-manages-subscription-tags`, `assistant-manages-spending-cards`, `assistant-manages-friend-repayments`.
- Assistant delete dependents (new): `src/lib/admin/assistantSectionKit.ts` `SectionExtras.dependents`, carried as
  `ListDeletion.dependents` and shown by `AssistantListCards.tsx` before Approve. A section whose delete takes other
  records with it gives `dependents(entry, loaders)`, which answers the lines that name them. Used by:
  `assistant-manages-subscription-tags`, `assistant-manages-spending-cards`.
- Assistant unique names (new): `src/lib/admin/assistantSectionKit.ts` `SectionRules.uniqueName`. A section whose route
  refuses a duplicate name sets it, so `buildAdd` and `buildEdit` mark the name row and Approve is off. Used by:
  `assistant-manages-subscription-tags`, `assistant-manages-spending-cards`.
- Assistant suggestion fields (reused, extended): `src/lib/admin/assistantSuggest.ts` `SUGGEST_FIELDS` with the new policy
  `"default"`. A slice adds its subject and fields. A fact with a fixed or day-based default is `"default"`, never
  `"judgement"` or `"worded"`. Used by: `assistant-manages-spending-cards`, `assistant-records-income-and-spending`,
  `assistant-manages-friend-repayments`.
- Assistant section look-up (reused): `SectionExtras.resolve`, now typed by `SectionLoaders` and combined with
  `chainResolvers`. A typed value that names a record of another store is resolved on the server before the proposal is
  built. Used by: `assistant-manages-subscription-tags`, `assistant-manages-friend-repayments`.
- Assistant record loaders (reused): `src/lib/admin/assistantFamily.ts` `RecordLoaders`, filled by `contextOf`. This goal
  adds `readMoneyData` and `readSpendingAmounts`. A later need adds a field to `MoneyData` and its read, never a second
  snapshot loader. Used by: `assistant-manages-subscription-tags`, `assistant-manages-spending-cards`,
  `assistant-records-income-and-spending`, `assistant-manages-friend-repayments`,
  `assistant-answers-subscription-questions`.
- Assistant reply families (reused): `src/lib/admin/assistantFamilies.ts` `ASSISTANT_FAMILIES`. Two families join:
  `moneyFamily` and `answerFamily`. `ReplyKindsMatch` makes a reply kind the browser does not check a compile error.
  Used by: `assistant-records-income-and-spending`, `assistant-answers-subscription-questions`.
- Assistant message reasons (reused): `src/lib/admin/assistant.ts` `MESSAGE_REASONS` gains `answer`. It is not in
  `QUESTION_REASONS`, so an answer has no Approve and is no question. Used by: `assistant-answers-subscription-questions`.
- Assistant subscription questions (new): `src/lib/admin/assistantAnswers.ts` `SUBSCRIPTION_QUESTIONS` (`{ [Q in
  QuestionKind]: … }`). A new question adds its kind to `QuestionKind` and one entry; a missing entry is a compile error.
  The model's instruction text in `answer.ts` must list the kind. Used by: `assistant-answers-subscription-questions`.
- Assistant approval card states (reused): `src/app/components/admin/AssistantCardParts.tsx` `CARD_STATE_TEXT`, and the
  `suggested` prop as the only way to show "Suggested". Used by: `assistant-manages-subscription-tags`,
  `assistant-manages-spending-cards`, `assistant-records-income-and-spending`, `assistant-manages-friend-repayments`.

## Loads that recover

Nothing in this goal loads into the panel on its own. Every server read happens inside one assistant request, after the
owner check, fresh for that request (`readMoneyData`, `readSpendingAmounts`, `SECTION_READERS`). A failed read makes that
one request fail. For a proposal, the chat shows the existing "The assistant is not available right now. Nothing was
changed."; for a question, the answers family says `ANSWER_TEXTS.unavailable` and shows no figure. The owner tries again
by sending again; no reload is needed. The chat already sends one message at a time (`useLockedAction`), so no answer can
be overtaken by a newer one. Every Approve goes through the approve core: a fresh read and a compare with the card's old
value, so a record changed or removed elsewhere since the proposal reads "changed" or "gone" and nothing is written. A
failed save keeps the card open with Approve, so the owner can try again. A save never acts on a read older than the
click.

## Older rules this goal amends

The intent asks the assistant to read and write stores that earlier designs kept away from it. Each amendment below is
made by the first slice that crosses the rule, in both the older design file and its spec. Each one only widens an
allowed-file list to the exact files named here. B1, B2 and B12 below pin those files.

- `subscription-tags-and-budget` B2 (`subscriptionTagStore` and `subscriptionIncomeStore` importers gain
  `src/lib/server/assistantBoard.ts`; `subscriptionTagsClient` importers gain `src/lib/admin/assistantTagApprove.ts`
  and `subscriptionIncomeClient` importers gain `src/lib/admin/assistantMoneyApprove.ts`) and B3 (the word list also allows this design's `Adds:` and `Changes:`
  files): the tag importers in slice 1, the income importers in slice 3.
- `monthly-card-spending` B2 (`spendingStore` importers gain `assistantBoard.ts`; `spendingClient` importers gain
  `assistantCardApprove.ts`, `assistantMoneyApprove.ts` and `assistantOffsetApprove.ts`), B3 (the route texts gain the
  same three files) and B5 (the word `spending` is also allowed in this design's files): slice 2.
- `subscription-paid-by-card` B8 (assistant files may name `spendingStore` only in `assistantBoard.ts` and
  `spendingClient` only in `assistantCardApprove.ts`, `assistantMoneyApprove.ts` and `assistantOffsetApprove.ts`) and B10 (`subscriptionPayment` is also allowed in this design's
  files): slice 2.
- `spending-friend-offsets` B2 (the route text `spending-offsets` gains `assistantOffsetApprove.ts`), B6 (the repayment words are also allowed in this design's files) and B7 (the assistant files
  of this design and `answer.ts` may name repayments; the charts' files stay clear): slice 2, because a card delete must
  name the card's repayments (intent §2.4, §5). Slice 4 then amends the CLAUDE.md ruling "never read or written by the
  assistant" (intent §2.4 [human]).

## Boundaries

- B1: Among the files of `src/` whose path contains `assistant` (ignoring capitals), only `src/lib/server/assistantBoard.ts` imports `@/lib/server/subscriptionTagStore`, `@/lib/server/subscriptionIncomeStore`, `@/lib/server/spendingStore`, `@/lib/server/subscriptionStore` or `@/lib/server/subscriptionPaymentStore`.
- B2: Among the files of `src/` whose path contains `assistant` (ignoring capitals), only `src/lib/admin/assistantTagApprove.ts` and `src/lib/admin/assistantMoneyApprove.ts` name `subscriptionTagsClient`, only `src/lib/admin/assistantMoneyApprove.ts` names `subscriptionIncomeClient`, and only `src/lib/admin/assistantCardApprove.ts`, `src/lib/admin/assistantMoneyApprove.ts` and `src/lib/admin/assistantOffsetApprove.ts` name `spendingClient`, in an `import` statement or an `import(...)` call.
- B3: `src/lib/server/answer.ts` imports no module whose path contains `subscription`, `spending`, `income`, `assistantBoard`, `assistantMoney` or `assistantAnswers` (ignoring capitals), and contains none of `readMoneyData`, `readSpendingAmounts`, `MoneyData` or `SUBSCRIPTION_QUESTIONS`.
- B4: `src/app/api/admin/assistant/` holds only `route.ts`; the files under `src/app/api/admin/subscriptions/` are exactly `route.ts`, `tags/route.ts`, `income/route.ts`, `cards/route.ts`, `spending/route.ts`, `spending-offsets/route.ts` and `payment/route.ts`; and no file name in `supabase/migrations/` contains `assistant`, `answer` or `question`.
- B5: Each of `assistantMoneyData.ts`, `assistantSectionSubscriptionTags.ts`, `assistantSubscriptionTag.ts`, `assistantSectionSpendingCards.ts`, `assistantMonth.ts`, `assistantMoneySource.ts`, `assistantMoney.ts`, `assistantSectionSpendingOffsets.ts` and `assistantAnswers.ts` under `src/lib/admin/` that exists has no import of `server-only`, `react` or any path under `@/lib/server/`, and contains none of `fetch(`, `/api/`, `process.env` or `console.`.
- B6: `src/lib/admin/assistantAnswers.ts`, when it exists, imports `monthlyTotals` from `subscriptionTotals`, `nextRenewal` and `isComingUp` from `subscriptionRenewal`, and `buildMonthPie` from `spendingFigures` (each as `./<module>` or `@/lib/admin/<module>`), and contains none of `price * 100`, `/ 12`, `offset.amount` or `amount * 100`.
- B7: In `src/`, these names are declared (as `export const <name>`, `export function <name>`, `export async function <name>` or `export type <name>`) only in the file named: `MoneyData` in `src/lib/admin/assistantMoneyData.ts`; `matchSource` and `sourceQuestion` in `src/lib/admin/assistantMoneySource.ts`; `monthOfWords` in `src/lib/admin/assistantMonth.ts`; `moneyFamily` in `src/lib/admin/assistantMoney.ts`; `answerFamily` and `SUBSCRIPTION_QUESTIONS` in `src/lib/admin/assistantAnswers.ts`; `readMoneyData` and `readSpendingAmounts` in `src/lib/server/assistantBoard.ts`; and no file of `src/lib/admin/` declares a function named `orList`.
- B8: The files of `src/lib/admin/` and `src/app/components/admin/` whose name starts with `assistant` or `Assistant` and contains `Tag`, `Spend`, `Income`, `Offset`, `Repay`, `Money` or `Answer` are only `assistantSectionSubscriptionTags.ts`, `assistantSubscriptionTag.ts`, `assistantSectionSpendingCards.ts`, `assistantSectionSpendingOffsets.ts`, `assistantMoney.ts`, `assistantMoneyData.ts`, `assistantMoneySource.ts`, `assistantMoneyApprove.ts`, `assistantTagApprove.ts`, `assistantOffsetApprove.ts`, `assistantAnswers.ts` and `AssistantMoneyCards.tsx`.
- B9: A declaration `export const <name>: ReplyFamily<` appears in `src/` only in `src/lib/admin/assistantLists.ts`, `assistantProfile.ts`, `assistantPosts.ts`, `assistantNotes.ts`, `assistantEdit.ts`, `assistantQuestion.ts`, `assistantMoney.ts` and `assistantAnswers.ts` (all under `src/lib/admin/`).
- B10: Each of `src/lib/admin/assistantSectionSubscriptionTags.ts`, `src/lib/admin/assistantSectionSpendingCards.ts` and `src/lib/admin/assistantSectionSpendingOffsets.ts` that exists is imported by `src/lib/admin/assistantListSections.ts` and by no other file of `src/`.
- B11: Every file listed under some slice's `Adds:` in this design that ends in `.ts` or `.tsx` and exists contains no `dark:`, `rgb(`, `hsl(`, `oklch(`, hex colour (`#` followed by 3 to 8 hex digits and a word boundary), `localStorage`, `sessionStorage` or `document.cookie`.
- B12: Among the files of `src/` whose path contains `assistant` (ignoring capitals), only `src/lib/admin/assistantTagApprove.ts` and `src/lib/admin/assistantMoneyApprove.ts` contain `setForSubscription`; only `src/lib/admin/assistantCardApprove.ts` and `src/lib/admin/assistantMoneyApprove.ts` contain `addCard`, `renameCard` or `removeCard`; only `src/lib/admin/assistantMoneyApprove.ts` contains `saveAmount`; and only `src/lib/admin/assistantOffsetApprove.ts` and `src/lib/admin/assistantMoneyApprove.ts` contain `addOffset`, `changeOffset` or `removeOffset`.

## Slices

### assistant-manages-subscription-tags
Adds:
- `src/lib/admin/assistantMoneyData.ts`
- `src/lib/admin/assistantSectionSubscriptionTags.ts`
- `src/lib/admin/assistantSubscriptionTag.ts`
- `src/lib/admin/assistantMoneyApprove.ts`
- `src/lib/admin/assistantTagApprove.ts`
Changes:
- `src/lib/admin/assistantSectionKit.ts`
- `src/lib/admin/assistantListSections.ts`
- `src/lib/admin/assistantLists.ts`
- `src/lib/admin/assistantSectionSubscriptions.ts`
- `src/lib/admin/assistantSubscriptionStore.ts`
- `src/lib/admin/assistantSubscriptionPayment.ts`
- `src/lib/admin/assistantFamily.ts`
- `src/lib/admin/assistantClient.ts`
- `src/lib/admin/assistant.ts`
- `src/lib/server/assistantBoard.ts`
- `src/lib/server/assistantStore.ts`
- `src/lib/server/answer.ts`
- `src/app/components/admin/AssistantListCards.tsx`
- `docs/requirements/subscription-tags-and-budget-design.md`
- `e2e/subscription-tags-and-budget-design.spec.ts`
- `CLAUDE.md`
- `Reference.md`
Uses: Assistant list section descriptors, Assistant delete dependents, Assistant unique names, Assistant section look-up, Assistant record loaders, Assistant approval card states, `MoneyData`, `tagOf`, `subscriptionsOfTag`, `readMoneyData`, `tagApprove`, `subscriptionTagSetter`, `chainResolvers`, `joinWith`, `findTarget`, `pickFrom`, `missingQuestion`, `checkTagName`, `subscriptionTagProblemMessage`, `createSubscriptionTagService`, `createHttpSubscriptionTagsStore`.

### assistant-manages-spending-cards
Adds:
- `src/lib/admin/assistantSectionSpendingCards.ts`
- `src/lib/admin/assistantCardApprove.ts`
Changes:
- `src/lib/admin/assistantListSections.ts`
- `src/lib/admin/assistantMoneyData.ts`
- `src/lib/admin/assistantMoneyApprove.ts`
- `src/lib/admin/assistantSectionSubscriptions.ts`
- `src/lib/admin/assistantSuggest.ts`
- `src/lib/admin/assistant.ts`
- `src/lib/server/assistantBoard.ts`
- `src/lib/server/answer.ts`
- `docs/requirements/monthly-card-spending-design.md`
- `e2e/monthly-card-spending-design.spec.ts`
- `docs/requirements/subscription-paid-by-card-design.md`
- `e2e/subscription-paid-by-card-design.spec.ts`
- `docs/requirements/spending-friend-offsets-design.md`
- `e2e/spending-friend-offsets-design.spec.ts`
- `e2e/assistant-manages-subscriptions.spec.ts`
- `e2e/assistant-suggests-note-and-subscription-fields.spec.ts`
- `e2e/assistant-fills-missing-fields-acceptance.spec.ts`
- `CLAUDE.md`
- `Reference.md`
Uses: Assistant list section descriptors, Assistant delete dependents, Assistant unique names, Assistant suggestion fields (policy `"default"`), Assistant record loaders, Assistant approval card states, `MoneyData`, `cardDependents`, `readMoneyData`, `cardApprove`, `findTarget`, `pickFrom`, `checkCard`, `cardProblemMessage`, `CASH_SOURCE`, `createSpendingCardService`, `createSpendingOffsetService`, `createSubscriptionPaymentService`, `createHttpSpendingStore`. The three `e2e/assistant-*` specs change only where they assert the missing-currency question that intent §2.4 replaces with SGD marked "Suggested".

### assistant-records-income-and-spending
Adds:
- `src/lib/admin/assistantMonth.ts`
- `src/lib/admin/assistantMoneySource.ts`
- `src/lib/admin/assistantMoney.ts`
- `src/app/components/admin/AssistantMoneyCards.tsx`
Changes:
- `src/lib/admin/assistantFamilies.ts`
- `src/lib/admin/assistantFamily.ts`
- `src/lib/admin/assistantMoneyData.ts`
- `src/lib/admin/assistantMoneyApprove.ts`
- `src/lib/admin/assistantSuggest.ts`
- `src/lib/admin/assistantQuestion.ts`
- `src/lib/admin/assistantClient.ts`
- `src/lib/admin/assistant.ts`
- `src/lib/server/assistantBoard.ts`
- `src/lib/server/assistantStore.ts`
- `src/lib/server/answer.ts`
- `src/app/components/admin/AssistantChat.tsx`
- `docs/requirements/subscription-tags-and-budget-design.md`
- `e2e/subscription-tags-and-budget-design.spec.ts`
- `CLAUDE.md`
- `Reference.md`
Uses: Assistant reply families, Assistant record loaders, Assistant suggestion fields, Assistant approval card states, `MoneyData`, `readMoneyData`, `readSpendingAmounts`, `approveIncome`, `approveSpending`, `matchSource`, `sourceQuestion`, `monthOfWords`, `monthWordTyped`, `monthText`, `currentSpendingMonth`, `cashCurrency`, `checkIncome`, `checkSpendingEntry`, `checkMoneyAmount`, `suggestedKeys`, `pickFrom`, `missingQuestion`, `joinWith`, `amountText`, `createSubscriptionIncomeService`, `createSpendingAmountService`, `createHttpSubscriptionIncomeStore`, `createHttpSpendingStore`.

### assistant-manages-friend-repayments
Adds:
- `src/lib/admin/assistantSectionSpendingOffsets.ts`
- `src/lib/admin/assistantOffsetApprove.ts`
Changes:
- `src/lib/admin/assistantSectionKit.ts`
- `src/lib/admin/assistantListSections.ts`
- `src/lib/admin/assistantLists.ts`
- `src/lib/admin/assistantMoneyApprove.ts`
- `src/lib/admin/assistantSuggest.ts`
- `src/lib/admin/assistantQuestion.ts`
- `src/lib/admin/assistant.ts`
- `src/lib/server/assistantBoard.ts`
- `src/lib/server/answer.ts`
- `CLAUDE.md`
- `Reference.md`
Uses: Assistant list section descriptors, Assistant section look-up, Assistant suggestion fields (day-based `suggestDefaults`), Assistant record loaders, Assistant approval card states, `MoneyData`, `readMoneyData`, `offsetApprove`, `chainResolvers`, `matchSource`, `sourceQuestion`, `monthOfWords`, `monthWordTyped`, `currentSpendingMonth`, `checkOffset`, `offsetProblemMessage`, `findTarget`, `pickFrom`, `amountText`, `createSpendingOffsetService`, `createHttpSpendingStore`.

### assistant-answers-subscription-questions
Adds:
- `src/lib/admin/assistantAnswers.ts`
Changes:
- `src/lib/admin/assistantFamilies.ts`
- `src/lib/admin/assistantMoneyData.ts`
- `src/lib/admin/assistant.ts`
- `src/lib/server/answer.ts`
- `CLAUDE.md`
- `Reference.md`
Uses: Assistant reply families, Assistant message reasons (`answer`), Assistant subscription questions, Assistant record loaders, `MoneyData`, `tagOf`, `readMoneyData`, `readSpendingAmounts`, `matchSource`, `monthOfWords`, `monthText`, `pickFrom`, `findTarget`, `monthlyTotals`, `nextRenewal`, `isComingUp`, `renewalDateText`, `buildMonthPie`, `sortTags`, `amountText`.
