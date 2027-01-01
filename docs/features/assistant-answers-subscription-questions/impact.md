# Assistant Answers Subscription Questions — Impact

> Spec: [spec.md](spec.md). Date: 2026-12-18.

## Files

| Path | Class | Verified | Callers affected | Why |
| ---- | ----- | -------- | ---------------- | --- |
| `src/lib/admin/assistantAnswers.ts` | add | `git ls-files` finds no such path; design Adds | imported by `assistantFamilies.ts` only (design B7, B8) | the answer family, `SUBSCRIPTION_QUESTIONS`, `QuestionKind` |
| `src/lib/admin/assistantFamilies.ts` | change | opened; `ASSISTANT_FAMILIES` lists seven families | `src/lib/server/assistantStore.ts` (the derived reply type, `ReplyKindsMatch`) | one more family; its reply is the existing `message`, so `ReplyKindsMatch` still holds |
| `src/lib/admin/assistant.ts` | change | opened; `MESSAGE_REASONS` and `ASSISTANT_MESSAGES.cannot` at lines 20 and 60 | `assistantClient.ts` (`oneOf(MESSAGE_REASONS)`), the readers' `Extract<MessageReason, …>`, eleven e2e specs assert the full `cannot` sentence and two assert its first words only | the reason `answer`; the `cannot` clause |
| `src/lib/server/answer.ts` | change | opened; one instruction text, line 400 | `assistantFromInstruction` callers only | names the kind `sub-question`; drops the "totalling subscriptions" refusal |
| `CLAUDE.md`, `Reference.md` | change | opened | readers only | the amended assistant rule (design amends the "not for totalling" wording) |
| `src/lib/admin/assistantMoneyData.ts` | read-only | opened; `MoneyData`, `tagOf`, `subscriptionsOfTag`, `cardDependents` all exist | assistant files of slices 1–4 | already carries every field the answers read; design lists it under Changes but no look-up is missing (D14) |
| `src/lib/server/assistantBoard.ts` | read-only | opened; `readMoneyData` and `readSpendingAmounts` exist | `assistantStore.ts` | the two loaders the answers read |
| `src/lib/server/assistantStore.ts` | read-only | opened; `contextOf` fills both loaders, `replayPick` resolves a which-one reply | route | the replay already serves a family that answers `ambiguous` through `pickFrom` |
| `src/lib/admin/assistantClient.ts`, `src/app/components/admin/AssistantChat.tsx` | read-only | opened; a message is shown as text, `messageReply` reads `MESSAGE_REASONS` | panel | no browser change needed (D5, D18) |
| `src/lib/admin/assistantMoneySource.ts`, `assistantMonth.ts`, `assistantQuestion.ts`, `assistantReader.ts`, `assistantText.ts`, `subscriptionTotals.ts`, `subscriptionRenewal.ts`, `spendingFigures.ts`, `subscriptionTags.ts`, `spending.ts` | read-only | opened | many | reused as the Contract lists |
| `docs/requirements/monthly-card-spending-design.md` (B5), `spending-friend-offsets-design.md` (B6, B7), `subscription-tags-and-budget-design.md` (B3) and their `e2e/*-design.spec.ts` / `e2e/spending-friend-offsets-acceptance.spec.ts` | change | opened; each rule restricts a word or an `assistant` path to named files | the four design specs, the acceptance spec | widened only where they fail, by naming `assistantAnswers.ts` (D16); never a slice heading, `Adds:` or `Changes:` |
| `e2e/assistant-answers-subscription-questions.spec.ts` | add | path free | none | the feature's own spec |
| eleven `e2e/assistant-*.spec.ts` files that hold the `cannot` literal | change | `git grep "and add, change or delete a friend repayment\."` in `e2e/` | each asserts the sentence once | the literal changes with the constant |
| `src/app/api/admin/assistant/route.ts`, `supabase/migrations/`, any table, store or client | don't-touch | design B4 | none | no new route, table or migration |

## Safety facts

| Change | Safety fact | Level reached (1–5) | Proof |
| ------ | ----------- | ------------------- | ----- |
| New family `sub-question` | No other family claims the kind, and `claim` throws on a double claim | 3 | `git grep '"sub-question"' src` finds nothing now; `assistantStore.ts` `claim` |
| Message reason `answer` | The browser's `messageReply` and the readers' reason unions read `MESSAGE_REASONS`, so no list needs another edit; `answer` is outside `QUESTION_REASONS`, so no question turn is opened | 3 | `assistantClient.ts:210`; `assistantQuestion.ts` `QUESTION_REASONS` |
| Answers read stored data | The family only calls `readMoneyData` and `readSpendingAmounts`, which call read methods of services; nothing is written | 3 | `assistantBoard.ts` holds no write call; design B1, B5 |
| Stored values stay off the wire | `answer.ts` gets only fixed instruction text; the family's output never reaches `assistantFromInstruction` except as the owner-visible turn header, which carries the model's own reply text, never the server's answer | 3 | `assistantStore.ts` `askModel` passes `request.turns` (owner words and `reply` strings the model wrote) |
| A figure equals the screen | Totals, renewals and left over use the screen's functions (B6) | 3 | `SpendingArea.tsx:59` and `SubscriptionsSection` call the same functions |
| `cannot` sentence | The sentence is asserted in eleven specs; a missed one fails | 2 | `git grep` list in the Step 3 Stop-if |
| Older design rules | Only the rules that fail for the new file are widened, by naming it | 2 | Step 1 Verify runs the four design specs |

**Risks**: (1) A long list overruns the browser's 1,500-character check, which would turn the answer into "unavailable" — carried by D12 and E2E-16. (2) `buildMonthPie` shows only the income's currency, so a left over omits other-currency cards; the answer names the currency, so it is not misleading (D3, D13). (3) The which-one replay needs the model's first reply to be replayed with the same `source` word; carried by E2E-09. (4) An older design rule that is stricter than expected needs a wider edit than named; carried by the Step 1 Verify and its Stop-if.
**Before merge**: run `npx playwright test e2e/assistant-answers-subscription-questions.spec.ts`, then the design specs of Step 1's Verify with `--workers=1`; check 375 px and dark mode by hand (E2E-17).
