# Values In Everyday Wording Are Understood And Marked — Impact

> Spec: [spec.md](spec.md). Date: 2027-01-02.

## Files

Verified: "opened" = the file was read; "free" = `git ls-files` lists no such path. All `src/lib/admin` modules below are imported only by the assistant's own modules, its components and `src/lib/server/assistantStore.ts`.

| Path | Class | Verified | Callers affected | Why |
| ---- | ----- | -------- | ---------------- | --- |
| `src/lib/admin/assistantNumbers.ts` | add | free | readers | figures in words |
| `src/lib/admin/assistantDay.ts` | add | free | assistant, posts | days in words |
| `src/lib/admin/assistantWordFit.ts` | add | free | readFacts | typos, short forms |
| `src/lib/admin/assistantWorkedOut.ts` | add | free | every reader | the one value rule |
| `src/lib/admin/assistantDraft.ts` | add | free | lists, profile, posts, notes | one draft check |
| `src/lib/admin/assistantMonth.ts` | change | opened | money, answers, offsets, money cards | more month forms |
| `src/lib/admin/assistant.ts` | change | opened | store, chat, task wire | task facts, due words |
| `src/lib/admin/assistantParse.ts` | change | opened | store, posts | `from` |
| `src/lib/admin/assistantText.ts` | change | opened | readers | typed tests move to the rule |
| `src/lib/admin/assistantQuestion.ts` | change | opened | lists, money, store | `factQuestion` |
| `src/lib/admin/assistantSuggest.ts` | change | opened | readers, task wire, client | policies, period words |
| `src/lib/admin/assistantReader.ts` | change | opened | readers | `typedChecks` removed |
| `src/lib/admin/assistantFamily.ts` | change | opened | every family | `facts`, `earlierFrom` |
| `src/lib/admin/assistantEdit.ts` | change | opened | store, chat | task change |
| `src/lib/admin/assistantTaskState.ts` | change | opened | edit, approve | `suggested` on an edit |
| `src/lib/admin/assistantTaskWire.ts` | change | opened | client | wire guard |
| `src/lib/admin/assistantLists.ts` | change | opened | list cards, client | list reader |
| `src/lib/admin/assistantListFields.ts` | change | opened | lists | typed checks removed |
| `src/lib/admin/assistantListKinds.ts` | change | opened | lists | kinds from descriptors |
| `src/lib/admin/assistantListSections.ts` | change | opened | lists, cards, client | fact declarations |
| `src/lib/admin/assistantSectionKit.ts` | change | opened | every section | `SectionField.fact` |
| `src/lib/admin/assistantSectionCertifications.ts` | change | opened | list sections | facts |
| `src/lib/admin/assistantSectionExperience.ts` | change | opened | list sections | facts |
| `src/lib/admin/assistantSectionProjects.ts` | change | opened | list sections | facts |
| `src/lib/admin/assistantSectionTechStack.ts` | change | opened | list sections | facts |
| `src/lib/admin/assistantSectionSubscriptions.ts` | change | opened | list sections | facts |
| `src/lib/admin/assistantSectionSubscriptionTags.ts` | change | opened | list sections | facts |
| `src/lib/admin/assistantSectionSpendingCards.ts` | change | opened | list sections | facts |
| `src/lib/admin/assistantSectionSpendingOffsets.ts` | change | opened | list sections | facts |
| `src/lib/admin/assistantSubscriptionTag.ts` | change | opened | subscriptions section | unbacked tag |
| `src/lib/admin/assistantMoney.ts` | change | opened | money cards, client | facts |
| `src/lib/admin/assistantAnswers.ts` | change | opened | families | facts |
| `src/lib/admin/assistantProfile.ts` | change | opened | profile card, client | facts |
| `src/lib/admin/assistantPosts.ts` | change | opened | post cards, client | facts, day reader |
| `src/lib/admin/assistantNotes.ts` | change | opened | note cards, client | facts |
| `src/lib/admin/assistantClient.ts` | change | opened | chat | accepts `marks` |
| `src/lib/server/assistantStore.ts` | change | opened | assistant route | earlier `from` |
| `src/lib/server/answer.ts` | change | opened (assistant part) | assistant store | instruction text |
| `src/app/components/admin/AssistantCardParts.tsx` | change | opened | every card | shows marks |
| `src/app/components/admin/AssistantChangeCards.tsx` | change | opened | chat | task marks |
| `src/app/components/admin/AssistantListCards.tsx` | change | opened | chat | marks |
| `src/app/components/admin/AssistantMoneyCards.tsx` | change | opened | chat | marks |
| `src/app/components/admin/AssistantNoteCards.tsx` | change | opened | chat | marks |
| `src/app/components/admin/AssistantPostCards.tsx` | change | opened | chat | marks |
| `src/app/components/admin/AssistantProfileCard.tsx` | change | opened | chat | marks |
| `src/app/components/admin/AssistantChat.tsx` | change | opened | Overview | passes replies on |
| `src/app/components/admin/panel.module.css` | change | grep of the mark class | cards | mark look |
| `e2e/assistant-works-out-values-from-wording.spec.ts` | add | free | none | the feature's spec |
| `CLAUDE.md` | change | in context | — | exact-words rule false |
| `Reference.md` | change | grep | — | same |
| `docs/features/OVERVIEW.md` | change | grep | — | same |
| `docs/requirements/overview-assistant-intent.md` | change | grep | — | amendment |
| `docs/requirements/assistant-fills-missing-fields-intent.md` | change | grep | — | amendment |
| `docs/requirements/assistant-manages-all-subscriptions-intent.md` | change | grep | — | amendment |
| `src/app/api/admin/assistant/route.ts` | read-only | design B9, older design specs | — | unchanged |
| `src/lib/admin/assistantMoneySource.ts` | read-only | opened | money, offsets | the card match stays |

## Older tests

- none — no visible text is removed or reworded. Older specs whose refused answers become questions or proposals are in the Files of the Step that changes the behaviour, with the assertion named in its Notes. Step 1's wider month reader already changes `e2e/assistant-manages-friend-repayments.spec.ts` E2E-05 (`last month` row).
- unaffected `e2e/subscriptions-tracker-acceptance.spec.ts` — checks the list cards for raw colours only; none is added
- unaffected `e2e/cms-panel-shell.spec.ts` `e2e/cms-publish-tracking.spec.ts` — the stylesheet gains one token-only class for the mark
- unaffected `e2e/add-subscriptions.spec.ts` `e2e/ask-about-blog-posts.spec.ts` `e2e/ask-follow-ups-in-a-chat.spec.ts` `e2e/ask-from-tasks.spec.ts` `e2e/ask-notes-with-sources.spec.ts` `e2e/ask-within-one-course.spec.ts` `e2e/knowledge-base-acceptance.spec.ts` `e2e/quiz-and-flashcards-from-notes.spec.ts` `e2e/summaries-from-notes.spec.ts` — they cover Ask, Study, Summary or the answer service's imports; only the assistant's instruction text changes
- unaffected `e2e/mark-a-done-column.spec.ts` `e2e/move-tasks-between-columns.spec.ts` `e2e/recurring-tasks.spec.ts` `e2e/set-monthly-income.spec.ts` `e2e/study-note-subtopics-design.spec.ts` `e2e/subscription-tags-and-budget-acceptance.spec.ts` `e2e/tag-tasks.spec.ts` `e2e/task-checklists.spec.ts` `e2e/task-dated-notes.spec.ts` `e2e/task-estimates-and-points.spec.ts` `e2e/task-links.spec.ts` `e2e/task-sprints.spec.ts` `e2e/task-time-tracking.spec.ts` — they check that the answer service and the assistant store hold no task, note or money data and write nothing; neither changes
- unaffected `e2e/support/assistantLayering.ts` — its layering rules still hold: no new server import, no write, no provider name

## Safety facts

| Change | Safety fact | Level reached (1–5) | Proof |
| ------ | ----------- | ------------------- | ----- |
| Replacing the typed checks | Never invented: every value a reader puts in a proposal passes `readFacts` or `checkDraftedText`; `FactsOf` and a required `SectionField.fact` make a missing declaration a compile error | 2 (unproven until Step 8) | today's checks: `assistantListFields.ts` `valuesTyped`, `assistantProfile.ts` `setGuard`, `assistantPosts.ts` `proposalTyped`, `assistantNotes.ts` `proposalTyped`, `assistantMoney.ts` guards, `assistant.ts` tag check |
| `marks` on replies | The browser guard uses exact keys, so an unaccepted `marks` would show as "not available" | 2 | `assistantClient.ts` `REPLY_CHECKS`, `wire.ts` `shape`; E2E-10 drives it in the browser |
| `monthOfWords` | Its current answers are unchanged | 2 | `assistant-records-income-and-spending.spec.ts` E2E-01, run in Step 1 |
| Nothing written by the request | Readers stay read-only | 2 | `assistantStore.ts` uses loaders only; `assistant-fills-missing-fields-design.spec.ts` DESIGN-B5 |

**Risks**: a typed check removed before its replacement covers the same key lets an invented value through (each section Step is `Risk: high`, rows E2E-23, E2E-24, E2E-28). A short-form match that is too generous marks a wrong name: it is shown marked and needs Approve (D7, E2E-04). Older specs with exact comparisons gain `marks` or "Suggested" (in each Step's Files).

**Cleared**: design boundaries B4 and B13 wait for the next slice's file; Step 8's E2E-32 checks them now. No stored shape changes.

**Before merge**: an invented price, email and currency never reach a card (E2E-23, E2E-24, E2E-28).
