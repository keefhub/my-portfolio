# Assistant Manages Spending Cards — Impact

> Spec: [spec.md](spec.md). Date: 2026-12-18.

## Files

| Path | Class | Verified | Callers affected | Why |
| ---- | ----- | -------- | ---------------- | --- |
| `src/lib/admin/assistantSectionSpendingCards.ts` | add | `git ls-files`: path free; tags section `assistantSectionSubscriptionTags.ts` opened as the pattern | imported by `assistantListSections.ts` only (design B10) | the card descriptor |
| `e2e/assistant-manages-spending-cards.spec.ts` | add | path free | none | this feature's own spec |
| `src/lib/admin/assistantSectionKit.ts`, `src/lib/admin/assistantSectionSubscriptionTags.ts` | change | opened: the tags section builds its dependents lines privately (`dependentLines`) | the tags section only; its text and rows do not change | one shared "at most 10 names" helper (Step 4) |
| `src/lib/admin/assistantListSections.ts` | change | opened: `SECTIONS` holds six lines | `assistantLists.ts`, `AssistantListCards.tsx`, `assistantClient.ts`, `assistantSectionApprove.ts` read `sectionOf`/`LIST_SECTIONS`; types follow the new line | one `SECTIONS` line |
| `src/lib/admin/assistantMoneyData.ts` | change | opened: `MoneyData` has `subscriptions`, `tags`, `tagLinks` | `assistantSectionSubscriptionTags.ts`, `assistantSubscriptionTag.ts`, `assistantBoard.ts` build or read it; fields are added, none removed | `cards`, `payments`, `offsets`, `cardDependents` |
| `src/lib/admin/assistantMoneyApprove.ts` | change | opened: `tagApprove`, `subscriptionTagSetter`, `TAGS_ENDPOINT` | the tag section and the subscription store import it; additions only | `cardApprove`, `CARDS_ENDPOINT`, `CardContent` |
| `src/lib/admin/assistantSectionSubscriptions.ts` | change | opened: `suggestDefaults: { period: "monthly" }`, `askAmong` lists `currency` | `assistantLists.ts` reads both; three e2e specs assert the currency question | SGD default, no currency question |
| `src/lib/admin/assistantSuggest.ts` | change | opened: `FieldPolicy` has five policies, `subscriptions.currency` is `needed-fact` | `assistantLists.ts`, `assistant.ts`, `assistantProfile.ts`, `assistantNotes.ts`, `assistantPosts.ts` call `suggestedKeys`/`missingFacts`; `isSuggestedKeys` guard in the browser | policy `"default"`, subject `spending-cards` |
| `src/lib/admin/assistant.ts` | change | opened: `ASSISTANT_MESSAGES.cannot` at line 20 | eight e2e specs hold the sentence literally | names cards |
| `src/lib/server/assistantBoard.ts` | change | opened: `readMoneyData`, `SECTION_READERS` (a `Record<ListSection, …>`, a type error until the new key is added) | `assistantStore.ts` calls `readListEntries`/`readMoneyData` | reads cards, payments, repayments, one reader |
| `src/lib/server/answer.ts` | change | opened: instruction text is one string at line 400 | `e2e/assistant-*.spec.ts` read it for kinds | the three card kinds; currency note |
| `docs/requirements/monthly-card-spending-design.md`, `e2e/monthly-card-spending-design.spec.ts` | change | B2, B3, B5 opened; test at lines 75–113 opened | none | allowed-file lists widened (D13) |
| `docs/requirements/subscription-paid-by-card-design.md`, `e2e/subscription-paid-by-card-design.spec.ts` | change | B8, B10 opened; tests at lines 162–195 opened | none | allowed-file lists widened (D13) |
| `docs/requirements/spending-friend-offsets-design.md`, `e2e/spending-friend-offsets-design.spec.ts` | change | B6, B7 opened; tests at lines 112–128 opened | none | allowed-file lists widened (D13) |
| `e2e/assistant-manages-subscriptions.spec.ts`, `e2e/assistant-suggests-note-and-subscription-fields.spec.ts`, `e2e/assistant-fills-missing-fields-acceptance.spec.ts` | change | grep `currency`: the currency question is asserted at `assistant-manages-subscriptions.spec.ts:180`, `assistant-suggests-…:290–293, 530–534, 676` | none | the assertions of the replaced question (D2) |
| `e2e/assistant-writes-study-notes.spec.ts`, `assistant-drafts-blog-posts`, `assistant-edits-profile`, `assistant-manages-other-lists`, `assistant-manages-certifications`, `assistant-adds-task`, `assistant-manages-subscription-tags` (and `assistant-manages-subscriptions`, above) | change | `git grep` of the `cannot` sentence in `e2e/` finds these eight files | none | the literal sentence |
| `CLAUDE.md`, `Reference.md` | change | opened | read by every session | the card rules of the assistant; the repayments sentence |
| `src/lib/admin/spending.ts`, `spendingClient.ts`, `spendingOffsets.ts`, `subscriptionPayment.ts`, `subscriptionTags.ts`, `taskTags.ts` | read-only | opened | many | reused rules and the client; never edited |
| `src/lib/server/spendingStore.ts`, `subscriptionPaymentStore.ts`, `subscriptionStore.ts` | read-only | opened: `createSpendingCardService().list()`, `createSpendingOffsetService().list()`, `createSubscriptionPaymentService().list()` | many | read through their read methods only |
| `src/lib/admin/assistantLists.ts` | change | opened: `buildReply` answers "nothing" when `sameSectionContent` is equal, before any problem is read | every list section; a row problem now takes precedence over "nothing" (D16) | a currency-only edit shows its problem card |
| `src/lib/admin/assistantSectionKit.ts`, `assistantSectionSubscriptionTags.ts` | change | opened: tags hard-code the capped names text | tags e2e | shared `cappedNames` |
| `src/lib/admin/assistantFamily.ts`, `assistantStore.ts`, `assistantClient.ts`, `AssistantListCards.tsx`, `assistantSectionApprove.ts` | read-only | opened: `dependents`, `uniqueName`, `readMoneyData` loader and the dependents card lines already landed with the tags slice | all assistant sections | reused as they are |
| `src/app/api/admin/subscriptions/cards/route.ts`, any migration, any other route | don't-touch | `git ls-files` | none | design B4: no route, no migration |

## Safety facts

| Change | Safety fact | Level reached (1–5) | Proof |
| ------ | ----------- | ------------------- | ----- |
| New `spending-cards` key in `SECTIONS` | `SECTION_READERS` is typed `Record<ListSection, …>`, so a missing reader fails `npm run typecheck` | 4 | `assistantBoard.ts:113` opened |
| `currency` policy `needed-fact` to `default` | `missingFacts` skips every policy but `needed-fact`, so no other section's question changes; only `subscriptions.currency` uses it | 4 | `assistantSuggest.ts:191–203`; `git grep "needed-fact"` shows no other `currency` key |
| `suggestedKeys` marks policy `default` | `isSuggestedKeys` (`suggestible`) must accept `currency`, else the browser reads the reply as unusable | 4 | `assistantSuggest.ts:209–218` opened; E2E-03 |
| `MoneyData` gains three required fields | its only constructors are `readMoneyData` and the specs; the tags slice reads `subscriptions`, `tags`, `tagLinks` only | 4 | `git grep "MoneyData"` in `src/` and `e2e/` |
| `readMoneyData` reads three more stores | a failed card read now also fails a tag delete's dependents read; both end as the plain "unavailable" reply | 3 | `assistantStore.ts` `contextOf`; E2E-19 reads a failure |
| Route text `subscriptions/cards` enters a second file (`CARDS_ENDPOINT`) | `monthly-card-spending` B3 pins it to `spendingClient.ts`; widened in the Step that adds it | 5 | `e2e/monthly-card-spending-design.spec.ts:85–88` opened |
| A card delete removes amounts, repayments and payment links | the database cascades them; the proposal names them first and the delete needs a second confirmation | 4 | CLAUDE.md "spending_amounts … `on delete cascade`"; E2E-17, E2E-18 |
| No stored card, subscription, amount or repayment value reaches the answer service | the instruction text is fixed; the request holds only the typed words and earlier turns | 4 | `answer.ts` imports no assistant data module (design B3); E2E-16, E2E-19 |

**Risks**: (1) The typed-in check refuses a model reply whose currency the owner never typed; a model that fills `SGD` itself turns an add into the "unclear" reply (`assistantSectionSubscriptions.ts` `typedValues`, E2E-15 for cards; the old refusal rows of `assistant-suggests-…:356–362` stay). The instruction text tells the model to send null. (2) The currency-change problem needs the stored currency, which `check(working)` does not receive (`assistantSectionKit.ts:166`); carried by D6 and E2E-10. (3) Two older design tests forbid the words `spending`, `repayment` and `subscriptionPayment` outside listed files; carried by D13 and the Verify lines of Steps 2 and 3. (4) Payment links are counted from `createSubscriptionPaymentService().list()`, which hides a link whose card currency differs from its subscription's; such a link is still removed by the cascade but is not named (D9).

**Before merge**: E2E-01, E2E-06 to E2E-18 and E2E-20 are e2e rows; the older design specs and the three currency specs run in the Verify lines.
