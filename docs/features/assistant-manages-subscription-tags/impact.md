# Assistant Manages Subscription Tags — Impact

> Spec: [spec.md](spec.md). Date: 2026-12-18.

## Files

Verified by `git ls-files`, `Grep` and opened files on 2026-12-18. `add` paths were free.

| Path | Class | Verified | Callers affected | Why |
| ---- | ----- | -------- | ---------------- | --- |
| `src/lib/admin/assistantMoneyData.ts` | add | free; named in the design `Adds:` | none yet | `MoneyData` (subscriptions, tags, links) and `tagOf`, `subscriptionsOfTag` |
| `src/lib/admin/assistantSectionSubscriptionTags.ts` | add | free | `assistantListSections.ts` only (design B10) | the tags list section |
| `src/lib/admin/assistantSubscriptionTag.ts` | add | free | `assistantSectionSubscriptions.ts` | `resolveSubscriptionTag` |
| `src/lib/admin/assistantMoneyApprove.ts` | add | free | the tags descriptor, `assistantSubscriptionStore.ts` | the one browser save path through `subscriptionTagsClient` (design B2, B12) |
| `src/lib/admin/assistantSectionKit.ts` | change | opened (231 lines) | every descriptor imports it; the new members are optional, so the five existing descriptors compile unchanged | `dependents`, `uniqueName`, `SectionLoaders`, `chainResolvers` |
| `src/lib/admin/assistantListSections.ts` | change | opened; `SECTIONS` at line 66, `buildAdd`/`buildEdit` at lines 106 and 118 | `assistantLists.ts`, `assistantListApprove.ts`, `AssistantListCards.tsx`, `assistantClient.ts` | one `SECTIONS` line; a duplicate name becomes a row problem when `uniqueName` is set |
| `src/lib/admin/assistantLists.ts` | change | opened (291 lines); `type Loaders` at line 161, delete branch at line 215 | `listFamily` is the only caller of `readListReply` outside specs | pass the loaders and entries on, fill `ListDeletion.dependents` |
| `src/lib/admin/assistantSectionSubscriptions.ts` | change | opened (338 lines) | `assistantListSections.ts`; specs that load it | `tag` field and row, `chainResolvers`, edit/blank/parse/check/toData, partial text |
| `src/lib/admin/assistantSubscriptionStore.ts` | change | opened (120 lines) | `assistantSectionSubscriptions.ts`; `e2e/assistant-sets-subscription-payment.spec.ts` loads it by path | `tag` on the draft, tag read on load, tag follow-up |
| `src/lib/admin/assistantSubscriptionPayment.ts` | change | opened (51 lines); private `orList` at line 15 | `assistantSectionSubscriptions.ts` only | `orList` replaced by `joinWith` of `assistantText.ts` |
| `src/lib/admin/assistantFamily.ts` | change | opened (33 lines) | `ReaderContext` is built only in `assistantStore.ts` `contextOf` and in specs | `readMoneyData` on `RecordLoaders` |
| `src/lib/admin/assistantClient.ts` | change | opened; `listDelete` at line 124 | the browser reads every reply through it | `dependents` accepted on a delete |
| `src/lib/admin/assistant.ts` | change | opened; `cannot` at line 20 | seven e2e specs hold the literal (below) | the sentence names tags |
| `src/lib/server/assistantBoard.ts` | change | opened (164 lines); `SECTION_READERS` at line 111 | `assistantStore.ts` | `readMoneyData`, tags reader, `tag` on the subscriptions reader; the one new importer of `subscriptionTagStore` |
| `src/lib/server/assistantStore.ts` | change | opened; `contextOf` at line 87 | the route | fill `readMoneyData` |
| `src/lib/server/answer.ts` | change | opened; the instruction text is line 400 | the route only | three new kinds, a `tag` key on `sub-add` and `sub-edit` |
| `src/app/components/admin/AssistantListCards.tsx` | change | opened (117 lines) | `AssistantChat.tsx` | delete card shows dependents lines |
| `docs/requirements/subscription-tags-and-budget-design.md`, `e2e/subscription-tags-and-budget-design.spec.ts` | change | opened B2 (line 175), B3 (line 176); spec tests at lines 65 and 75 | the older goal's design tests | amendment named in the goal design |
| `e2e/assistant-writes-study-notes.spec.ts`, `assistant-drafts-blog-posts.spec.ts`, `assistant-edits-profile.spec.ts`, `assistant-manages-other-lists.spec.ts`, `assistant-manages-certifications.spec.ts`, `assistant-adds-task.spec.ts`, `assistant-manages-subscriptions.spec.ts` | change | `grep -rln "and add, change or delete a subscription"` lists exactly these | each holds the `cannot` sentence as a literal | replace the literal only |
| `e2e/assistant-sets-subscription-payment.spec.ts` | change | line 579 holds the partial-save sentence | one assertion | replace that literal only |
| `e2e/assistant-manages-subscription-tags.spec.ts` | add | free | none | this feature's rows |
| `CLAUDE.md`, `Reference.md` | change | opened | read by every run | the tag rules of the assistant |
| `src/lib/admin/subscriptionTags.ts`, `subscriptionTagsClient.ts`, `taskTags.ts`, `assistantReader.ts`, `assistantQuestion.ts`, `assistantText.ts`, `assistantSectionApprove.ts`, `assistantApproveCore.ts`, `src/lib/server/subscriptionTagStore.ts` | read-only | opened | n/a | reused as they are (`checkTagName`, `tagOfSubscription`, `findTarget`, `pickFrom`, `missingQuestion`, `joinWith`, `approveSectionAdd/Edit`, `createSubscriptionTagService().list()`) |
| `src/app/api/admin/subscriptions/tags/route.ts`, `src/app/api/admin/subscriptions/route.ts`, `src/app/api/admin/assistant/route.ts`, `supabase/migrations/**` | don't-touch | opened | n/a | no new route, no table, no migration (design B4) |
| `src/app/components/admin/AssistantChat.tsx`, `AssistantCardParts.tsx` | don't-touch | opened | n/a | list replies are drawn generically; the `suggested` prop is not used here |

## Safety facts

| Change | Safety fact | Level reached (1–5) | Proof |
| ------ | ----------- | ------------------- | ----- |
| Kit members `dependents`, `uniqueName`, `SectionLoaders` are optional | the five existing sections give none of them, so their proposals are byte-identical | 3 | `Section` is `SectionRequired & Omit<SectionExtras…>`; `resolve()` in `assistantListSections.ts:36` spreads extras; `DEFAULT_RULES` (`assistantSectionKit.ts:43`) gets `uniqueName: false` |
| `ListDeletion.dependents` is optional on the wire | an existing delete reply has no such key and still passes the browser check; a section with no `dependents` never sends the key | 3 | `listDelete` shape at `assistantClient.ts:124` uses `shape({entryId, before})`; the new key is added as optional only |
| A new `tag` key on the subscription draft | a stored draft with no tag is the same as today (`tag` absent = Not set), so a change that does not name a tag never sends a tag request | 3 | `edit()` keeps `c.tag` when `set.tag === undefined`; the follow-up runs only when the two tag ids differ (twin of `payment`, `assistantSubscriptionStore.ts:114`) |
| The subscriptions reader reads the tag data too | a failed tag read makes the request unavailable instead of a proposal that wrongly shows "Not set" | 3 | `SECTION_READERS.subscriptions` already awaits payments in `Promise.all`; the tag read joins it; `askModel` returns `REFUSED` when `readText` throws (`assistantStore.ts:132`) |
| `assistantBoard.ts` imports `subscriptionTagStore` | only read methods are called; the three design tests (B1 of the goal design, B2 and B3 of the older design) name the allowed files | 2 | `git grep subscriptionTagStore` finds `src/app/api/admin/subscriptions/tags/route.ts` and `e2e` only today; B2 at `e2e/subscription-tags-and-budget-design.spec.ts:65` must be widened (Step 1) |
| The word `subscriptionTag` appears in new assistant files | the older design's B3 (`:75`) fails unless its allowed list grows | 2 | `/subscriptionTag/i` matches `assistantSubscriptionTag.ts`, `assistantSectionSubscriptionTags.ts` and any file importing them; widened in Steps 1 and 2 |
| `cannot` sentence changes | every spec that compares the full sentence must change in the same Step | 3 | the seven files above; `assistant-chat-follow-ups.spec.ts` and `overview-assistant-acceptance.spec.ts` match only "The assistant cannot do that yet." and stay green |
| The partial-save sentence of the subscriptions section becomes shared by payment and tag | one assertion in `assistant-sets-subscription-payment.spec.ts:579` changes; the form's own use of `PAYMENT_TEXTS.saveFailed` (`SubscriptionsSection.tsx:293`) is untouched | 3 | `grep saveFailed` shows `assistantSectionSubscriptions.ts:335` as the only assistant use |
| New `*SubscriptionTag*` files carry no `process.env` and no `http(s)://` | the older acceptance spec scans files whose names hold `SubscriptionTag` (`subscription-tags-and-budget-acceptance.spec.ts:786`) | 3 | opened lines 780-790 |
| New files avoid the word `spending` and `subscriptionPayment` | `monthly-card-spending-design.spec.ts` DESIGN-B5 and `subscription-paid-by-card-design.spec.ts` DESIGN-B10 list the only files allowed to hold them; `assistantMoneyData.ts` stays on subscriptions, tags and links | 3 | opened both tests |

**Risks**

- `chainResolvers` order: the payment resolver drops `payment` and may ask a question first; the tag resolver then reads the tags. A payment question therefore wins over an unknown tag (carried by E2E-02).
- Unmatched typed tag counts as a change: its `raw` is `?` plus the typed words so `changedRowKeys` never answers "nothing to change" (carried by E2E-18).
- A tag renamed back and forth in two tabs: the approve compare is by exact stored name, so a rename that left the name equal is not "changed" (carried by E2E-11).
- `readMoneyData` is read fresh per request; a tag deleted between the proposal and Approve is "gone" through the approve core (carried by E2E-11).

**Cleared**

- No new route, table, migration, setting or dependency (design B4). `git grep "process.env"` in the touched files finds none to add.
- The model still gets only typed words: `answer.ts` imports no money module and holds none of the design's banned names (design B3).

**Before merge**

- Delete of a tag keeps both subscriptions (E2E-05); a price-only change sends no tag request (E2E-17); a stored tag or subscription name is absent from the request to the model (E2E-22).
