# Assistant Manages Friend Repayments — Impact

> Spec: [spec.md](spec.md). Date: 2026-12-18.

## Files

| Path | Class | Verified | Callers affected | Why |
| ---- | ----- | -------- | ---------------- | --- |
| `src/lib/admin/assistantSectionSpendingOffsets.ts` | add | `git ls-files` finds none; named in design `Adds:`, B8, B10 | imported by `assistantListSections.ts` only (B10) | the repayments descriptor |
| `src/lib/admin/assistantSectionKit.ts` | change | opened; `suggestDefaults` at line 197, `Resolver` at 207 | `git grep suggestDefaults`: `assistantLists.ts` reads it; cards and subscriptions descriptors give objects | function-form default, `today` in the resolver ctx |
| `src/lib/admin/assistantLists.ts` | change | opened; `buildReply`, `resolveValues`, `findEntry`, `readListReply` | `listFamily.read` is the only caller of `readListReply` (`git grep`) | pass `today`, call a function default, label `many` results with `disambiguate` |
| `src/lib/admin/assistantListSections.ts` | change | opened; `SECTIONS` lists seven sections | none | one `SECTIONS` line |
| `src/lib/admin/assistantMoneyApprove.ts` | change | opened; holds `cardApprove`, `approveSpending` | `spendingClient` imported here by `import()` only (B2) | `offsetApprove`, `OFFSETS_ENDPOINT` |
| `src/lib/admin/assistantSuggest.ts` | change | opened; `SuggestSubject`, `SUGGEST_FIELDS` | `suggestSubject(section)` finds the subject by section key | subject `spending-offsets` |
| `src/lib/admin/assistant.ts` | change | `ASSISTANT_MESSAGES.cannot` line 20 | ten e2e specs hold the sentence (`git grep`) | `cannot` names repayments |
| `src/lib/server/assistantBoard.ts` | change | opened; `SECTION_READERS` at 116, `readMoneyData` at 176 | `Record<ListSection, …>` makes a missing entry a type error | reader for `spending-offsets` |
| `src/lib/server/answer.ts` | change | instruction text at line 400 | B3 forbids imports and `readMoneyData` there | names the three kinds and keys (Step 3) |
| `src/lib/admin/assistantQuestion.ts` | don't-touch | `missingQuestion` shows an unlisted fact as written (line 32) | none | design lists it; not needed (D14) |
| `src/lib/admin/spendingOffsets.ts`, `spending.ts`, `assistantMoneySource.ts`, `assistantMonth.ts`, `assistantMoneyData.ts`, `spendingClient.ts` | read-only | opened | reused as they are | rules, matchers, month words, snapshot, client |
| `src/app/components/admin/AssistantListCards.tsx`, `AssistantCardParts.tsx`, `AssistantChat.tsx` | don't-touch | cards of other sections already render generic rows and the `suggested` prop | list replies of any section | no new card |
| `src/app/api/admin/subscriptions/spending-offsets/route.ts`, `spendingStore.ts` | don't-touch | design B4 | none | route and store unchanged |
| `docs/requirements/spending-friend-offsets-design.md`, `e2e/spending-friend-offsets-design.spec.ts` | change | B2, B6, B7 at lines 164 to 169 / spec lines 112 to 125 | the spec test reads the design's allow-lists | D15 widening |
| `e2e/spending-friend-offsets-acceptance.spec.ts` | change | last check (lines 641 to 650) forbids repayment words in assistant files | none | same allow-list widening |
| `docs/requirements/monthly-card-spending-design.md`, `e2e/monthly-card-spending-design.spec.ts` | change | B5 lists files that may hold the word `spending` | none | the new descriptor holds it |
| ten `e2e/assistant-*.spec.ts` specs holding the `cannot` sentence | change | `git grep "set the monthly income or record a card's"` | each asserts the sentence | literal changes with the constant |
| `CLAUDE.md`, `Reference.md` | change | `CLAUDE.md` line 177 holds "read by the assistant only to count" | standing documents | the override of the repayments ruling |
| `e2e/assistant-manages-friend-repayments.spec.ts` | add | `git ls-files` finds none | none | this feature's rows |

## Safety facts

| Change | Safety fact | Level reached (1–5) | Proof |
| ------ | ----------- | ------------------- | ----- |
| `suggestDefaults` function form | the only reader is `buildReply` (`assistantLists.ts:178-183`); two descriptors give objects, so an `typeof` split keeps them | 2 | `git grep suggestDefaults`: `assistantLists.ts:178`, `assistantSectionKit.ts:197`, cards `:106`, subscriptions `:335` |
| `ctx.today` in `Resolver` | the resolvers in use take narrower ctx types (`assistantSubscriptionPayment.ts:29`, `assistantSubscriptionTag.ts:53`), so an extra field is assignable | 2 | opened both files |
| `findEntry` labels a `many` result with `disambiguate` | `disambiguate` is given by one section only (`assistantSectionSubscriptions.ts:344`), whose which-one question already shows those lines (`assistantLists.ts:210`); the pick state keeps `found.labels` (`assistantQuestion.ts:129`), so only `findEntry`'s labels change (`buildReply` already uses `disambiguate`), and only the same-name subscription case differs, from identical plain labels to the lines | 2 | `git grep disambiguate`; the subscriptions and asks-when-unsure specs are in Step 2's Verify |
| The assistant reads and writes repayments | `addOffset`, `changeOffset`, `removeOffset` appear only in `assistantMoneyApprove.ts` (B12); `spendingStore` only in `assistantBoard.ts` (B1); the answer service gets typed words only because values are resolved on the server after the reply (`assistantLists.ts` `resolveValues`) | 2 | `git grep` of the names at the time of writing: only `spendingClient.ts` and its callers; design B1, B3, B12 run as `e2e/assistant-manages-all-subscriptions-design.spec.ts` |
| Older rules widened (D15) | the older design specs are string-list checks of file names; adding exact paths cannot weaken them for other files | 3 | read `e2e/spending-friend-offsets-design.spec.ts:112-125` |

**Risks**

- A card removed between proposal and Approve: the route answers `card-not-found`, the client throws `SpendingOffsetCardGone` (`spendingClient.ts:57`); carried by D11 and E2E-12.
- A month word with no year near January (`Dec` typed in January) resolves to the previous year (`assistantMonth.ts` `monthOfWords`); carried by E2E-03, which compares to the Singapore month.
- Month default at a month rollover: E2E-04 reads the server clock in the same test; a run across midnight on the last day would flake. Accepted.
- The `label` of a many result changing for subscriptions: carried by D9 and the Step 2 Verify list.
- `spending-friend-offsets-acceptance.spec.ts` E2E-ACC-11 forbids repayment words in assistant files, and may already disagree with the cards slice; Step 2 widens it for the files this feature adds and changes (Stop-if if it fails for another reason).

**Before merge**: E2E-02 to E2E-15, E2E-18 (every behaviour the owner can see), E2E-11 and E2E-15 for what leaves the site, and the design boundary spec `e2e/assistant-manages-all-subscriptions-design.spec.ts`.
