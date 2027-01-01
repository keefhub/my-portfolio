# Assistant Records Income And Spending — Impact

> Spec: [spec.md](spec.md). Date: 2026-12-18.

## Files

| Path | Class | Verified | Callers affected | Why |
| ---- | ----- | -------- | ---------------- | --- |
| `src/lib/admin/assistantMonth.ts` | add | `git ls-files`: path free; `currentSpendingMonth` (`spending.ts`), `MONTH_NAMES` (`subscriptions.ts`) opened | imported by `assistantMoney.ts` only | month words and the Singapore-month default |
| `src/lib/admin/assistantMoneySource.ts` | add | `git ls-files`: path free; `findTarget`/`Found` (`assistantReader.ts`), `missingQuestion` (`assistantQuestion.ts`), `joinWith` (`assistantText.ts`) opened | imported by `assistantMoney.ts` only | card-or-Cash match and its question |
| `src/lib/admin/assistantMoney.ts` | add | `git ls-files`: path free; `profileFamily` (`assistantProfile.ts`) opened as the pattern | claimed through `assistantFamilies.ts` only (design B7, B9) | `moneyFamily`, `MONEY_MESSAGES` |
| `src/app/components/admin/AssistantMoneyCards.tsx` | add | `git ls-files`: path free; `AssistantProfileCard.tsx` and `AssistantCardParts.tsx` opened | imported by `AssistantChat.tsx` only | the two proposal cards |
| `e2e/assistant-records-income-and-spending.spec.ts` | add | `git ls-files`: path free | none | this feature's own spec |
| `src/lib/admin/assistantMoneyData.ts` | change | opened: `MoneyData` has six fields, no income | `assistantBoard.ts` builds it; tag, card and subscription-tag modules read it; a field is added, none removed | `income` |
| `src/lib/admin/assistantMoneyApprove.ts` | change | opened: `tagApprove`, `subscriptionTagSetter`, `cardApprove`, `defaultStore` by `import()` | the tag and card sections and `assistantSubscriptionStore.ts` import it; additions only | `approveIncome`, `approveSpending` |
| `src/lib/admin/assistantSuggest.ts` | change | opened: `SuggestSubject` has ten subjects, `FieldPolicy` already has `default` | `assistantLists.ts`, `assistantProfile.ts`, `assistantNotes.ts`, `assistantPosts.ts` call `suggestedKeys`/`missingFacts`; `isSuggestedKeys` in `assistantClient.ts` | subjects `income`, `spending` |
| `src/lib/admin/assistantFamily.ts` | change | opened: `RecordLoaders` has eight loaders | `assistantStore.ts` `contextOf`; every family reader receives the context | `readSpendingAmounts(year)` |
| `src/lib/admin/assistantFamilies.ts` | change | opened: six families | `assistantStore.ts` derives the reply type and the kind table | `moneyFamily` joins |
| `src/lib/admin/assistantClient.ts` | change | opened: `REPLY_CHECKS` typed `{ [K in Kind]: … }` | `AssistantChat.tsx`; `ReplyKindsMatch` in `assistantStore.ts` | checks for `income-set`, `spend-set` |
| `src/lib/admin/assistant.ts` | change | opened: `ASSISTANT_MESSAGES.cannot` at line 20 | nine e2e specs hold the sentence literally | names income and spending |
| `src/lib/server/assistantBoard.ts` | change | opened: `readMoneyData` reads five services | `assistantStore.ts` calls it; tag and card sections read the snapshot | income read; `readSpendingAmounts` |
| `src/lib/server/assistantStore.ts` | change | opened: `contextOf` lists the loaders | the one place a `ReaderContext` is built in production | fills the new loader |
| `src/lib/server/answer.ts` | change | opened: instruction text is one string (line 400) | `e2e/assistant-*.spec.ts` read the stand-in's received requests | the two kinds and their keys |
| `src/app/components/admin/AssistantChat.tsx` | change | opened: `specOf` is an exhaustive switch | the chat only | two cases |
| `docs/requirements/subscription-tags-and-budget-design.md`, `e2e/subscription-tags-and-budget-design.spec.ts` | change | B2, B3 opened; tests at lines 67–82 opened (`ASSISTANT_TAG_FILES` at line 36) | none | allowed files widened (D15) |
| `docs/requirements/monthly-card-spending-design.md`, `e2e/monthly-card-spending-design.spec.ts` | change | B5 opened; test at lines 109–113 opened | none | allowed files widened (D15) |
| `e2e/assistant-writes-study-notes.spec.ts`, `assistant-manages-subscription-tags`, `assistant-drafts-blog-posts`, `assistant-edits-profile`, `assistant-manages-other-lists`, `assistant-manages-certifications`, `assistant-manages-spending-cards`, `assistant-adds-task`, `assistant-manages-subscriptions` | change | `git grep "add, rename or delete a spending card" e2e` finds these nine files | none | the literal sentence |
| `CLAUDE.md`, `Reference.md` | change | `CLAUDE.md` assistant row and paragraph opened | read by every session | the new assistant actions |
| `src/lib/admin/spending.ts`, `subscriptionIncome.ts`, `moneyAmount.ts`, `spendingClient.ts`, `subscriptionIncomeClient.ts`, `assistantApproveCore.ts`, `assistantReader.ts`, `assistantQuestion.ts`, `assistantText.ts`, `AssistantCardParts.tsx` | read-only | opened | many | reused rules, clients and parts; never edited |
| `src/lib/server/spendingStore.ts`, `subscriptionIncomeStore.ts` | read-only | opened: `createSpendingAmountService().list(year)`, `createSubscriptionIncomeService().read()` | their routes | read through their read methods only |
| `src/lib/admin/assistantQuestion.ts` | read-only | opened: `missingQuestion` falls back to the fact's own word, so `amount` needs no `FACT_WORDS` entry | every family | the design lists a possible change; none is needed |
| `src/app/api/admin/subscriptions/income/route.ts`, `…/spending/route.ts`, `src/app/api/admin/assistant/route.ts`, any migration, any other route | don't-touch | `git ls-files` | none | design B4: no route, no migration |

## Safety facts

| Change | Safety fact | Level reached (1–5) | Proof |
| ------ | ----------- | ------------------- | ----- |
| `MoneyData.income` required | its only constructor is `readMoneyData`; the specs build snapshots through a loosely typed import | 4 | `git grep -l MoneyData src e2e` (seven e2e, nine src files, one constructor) |
| `RecordLoaders.readSpendingAmounts` required | the only production `ReaderContext` is built in `contextOf`; a missing loader is a type error there | 4 | `assistantStore.ts:69` opened; `git grep readPayersForAssistant e2e` finds no hand-built context |
| `readMoneyData` reads the income too | a failing income read now fails every consumer of the snapshot (tag and card deletes); each already answers the "not available" reply, so no write follows | 3 | `assistantStore.ts` `askModel`/`replayPick` opened; E2E-18 reads the failure for the new kinds |
| New kinds `income-set`, `spend-set` | `claim()` throws on a kind claimed twice and `ReplyKindsMatch` fails the build when the browser lacks a check | 4 | `git grep "income-set\|spend-set" src e2e` finds none now; `assistantStore.ts:44–52` |
| `SUGGEST_FIELDS` gains `income`, `spending` with `month` as policy `default` | `isSuggestedKeys` accepts `month` for every subject, so a subscription reply may now carry `month` as a mark; a loosening that shows nothing wrong | 3 | `assistantSuggest.ts` `suggestible` opened; E2E-03 pins that `amount` and `source` are refused |
| `approveIncome`, `approveSpending` write | a write follows a fresh read and an exact compare, so a value changed elsewhere is never overwritten; the check is repeated before the write | 4 | `assistantApproveCore.ts` `approveEdit` opened; E2E-04, E2E-09, E2E-15 |
| No stored figure sent | the family reads stored values after the model has answered and sends nothing; `answer.ts` imports none of the modules (design B3) | 4 | `assistantStore.ts` `askModel` opened: only `request.instruction`, `turns` and board names go to `assistantFromInstruction`; E2E-17 reads the received requests |
| Older design rules widened | each allowed list gains only files this feature adds or changes | 3 | the four design specs run in the Steps' Verify |

**Risks**: a month word the model copies but `monthOfWords` cannot read becomes the unclear reply (`assistantMoney.ts`, E2E-01, E2E-14); a number typed with a currency sign (`$5000`) still matches by its digits (D5); the card currency of a typed amount is compared to the stored card, which cannot change (design, intent §5), so no stale-currency case exists.

**Before merge**: E2E-04, E2E-09 and E2E-15 (a changed value is never overwritten); E2E-17 (nothing stored in the request); the four design specs and `e2e/assistant-manages-all-subscriptions-design.spec.ts`.
