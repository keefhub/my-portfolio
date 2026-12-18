# Assistant Manages Subscription Tags — Feature Specification

> Story: [story.md](story.md). Impact: [impact.md](impact.md). Design: docs/requirements/assistant-manages-all-subscriptions-design.md (slice `assistant-manages-subscription-tags`).
> Version 2 · 2026-12-18

## 1. Scenarios

The story's Gherkin scenarios are the acceptance criteria. They are not copied here; each is named and given the test rows that prove it.

| Scenario (story.md) | Test rows |
| --- | --- |
| The assistant adds or renames a tag and saves it after Approve | E2E-03, E2E-04 |
| The assistant names what goes with a tag before it is deleted | E2E-05, E2E-06 |
| The assistant sets or clears the tag of a subscription | E2E-14, E2E-15, E2E-16, E2E-20, E2E-21 |
| A change that does not mention the tag keeps the tag | E2E-17 |
| A tag name that cannot be saved is shown marked and cannot be approved | E2E-07, E2E-08, E2E-18 |
| An instruction that fits more than one tag or subscription is asked about | E2E-09, E2E-19 |
| Rejecting a tag proposal saves nothing | E2E-10 |
| Stored tag and subscription names stay on the site and only the owner can ask | E2E-22 |

Rows not tied to one scenario (empty list, stale and failed saves, phone layout, the shared pieces) are listed under the scenario they protect or under the Steps: E2E-01, E2E-02, E2E-23 (shared pieces), E2E-11 (story assumption 7), E2E-12 (story assumption 10, empty), E2E-13 (story assumption 10, presentation).

## 2. Decisions

- D1 — Tags become one more list section of the assistant's list kit, key `subscription-tags`, noun "tag", content `{ name }`, entry id the tag id; no family, card component or approve path of its own (design "Shape"). [auto]
- D2 — The model names the changes with three kinds of their own: `sub-tag-add`, `sub-tag-edit` (flattened `set: { name }`) and `sub-tag-delete`, all read when cut off; no `many` kind (one tag at a time is the model's default, a request about several gets the shared unclear/cannot reply). [auto]
- D3 — A subscription's tag is one more key `tag` of `sub-add` and `sub-edit`, resolved on the server like `payment`: the model copies the owner's words, the server matches them against the stored tags and writes the tag shown. [auto]
- D4 — A tag named by an exact full name (ignoring capitals) is that tag; otherwise `findTarget` of `assistantReader.ts` runs as for every list target: one match picks it, several give the one question (reason `ask`), none gives a marked row problem and no Approve. The words `not set` or `none` clear the tag, and count as typed only when the instruction holds a denial word (the same `DENIAL` rule as payment). An exact tag name always wins over those two words. [auto]
- D5 — A tag section's target (rename, delete) is found through `findTarget` with the tag section's `rules.findOptions` returning `{ containsOnly: false, blankFindsNothing: true }` for add, rename and delete (exact name preferred; the kit default would let a blank target match every tag): "Stream" with "Streaming" and "Streaming Video" stored is the `ambiguous` which-one question; "Streaming" is the exact one. No match, or a blank target, is `not-found`. [auto]
- D6 — Uniqueness is a kit rule, `SectionRules.uniqueName`: a name another tag holds (the descriptor's `sameEntry`, ignoring capitals, the edited tag excluded) is a problem on the first row, shown as "A tag with that name already exists.", and replaces the generic "is already in the list" duplicate line for this section. The server refuses it as well. [human: intent §2.4]
- D7 — A delete proposal names what goes with the tag through `SectionExtras.dependents`, shown as lines before Approve; the subscriptions are kept. At most 10 names are listed, then "and N more". The dependents are read fresh with `readMoneyData`; a failed read is the plain "unavailable" answer. [human: intent §5]
- D8 — A tag-only change still saves the six values unchanged through the subscriptions route (as a payment-only change does today), then sets the tag only when the proposal's tag id differs from the stored one; a change that names no tag sends no tag request. [auto]
- D9 — The stored tag is compared at Approve like the payer: the subscriptions store reads the tag links on load, and a stored draft is compared by tag only when they were read. The "was read" mark of payer and tag is one shared mark (one `WeakMap`), not a second `WeakSet` beside the payer one. [auto]
- D10 — A failed tag step after the subscription saved is the partial outcome. The section has one partial line for payment and tag, so it names both; `PAYMENT_TEXTS.saveFailed` stays for the form. [auto]
- D11 — The unmatched typed tag is a draft tag with `tagId: null`; its row shows the typed words, its problem is "There is no tag named "<words>". Pick an existing tag or add it first." and its `raw` is `?` followed by the typed words, so it counts as a change and the "nothing to change" reply is never given for it. [auto]
- D12 — `ASSISTANT_MESSAGES.cannot` names tags; the seven e2e specs that hold the old sentence are amended in the same Step (Step 4). [auto]
- D13 — Taxonomy sweep (story assumption 10). Empty and zero: no tags still allows "add a tag"; rename and delete are `not-found` (E2E-12). Boundaries: 30 characters passes, 31 does not (E2E-08). Invalid input: empty, over-long and duplicate names are marked and not approvable (E2E-07, E2E-08). State conflicts and persistence failure: E2E-11. Navigation: the chat is never stored (nothing to test beyond E2E-10). Offline and time: not applicable. Presentation: E2E-13. Multi-actor: E2E-22. [auto]
- D14 — No saved version, no publish, no public page, no suggestion mark: the tag section and the `tag` row are in no suggestion block, so a typed tag is never marked "Suggested" and the assistant never picks a tag the owner did not name. [human: intent §5]
- D16 — A `tag` the model gives as `not set` or `none` without a denial word in the instruction is not a clear: it is the unmatched typed tag of D11 (row shows the typed words, marked, no Approve). [auto]
- D15 — Older rules widened, in the Steps that first break them: the older design's B2 and B3 (design "Older rules this goal amends"). [auto]

## 3. Contract

### Data

```ts
// src/lib/admin/assistantMoneyData.ts (client-safe; imports only ./subscriptions and ./subscriptionTags)
export type MoneyData = { subscriptions: Subscription[]; tags: SubscriptionTag[]; tagLinks: SubscriptionTagLink[] };
export function tagOf(subscriptionId: string, data: MoneyData): SubscriptionTag | null;          // through tagOfSubscription
export function subscriptionsOfTag(tagId: string, data: MoneyData): Subscription[];             // in the list's own order

// assistantSubscriptionStore.ts
export type DraftTag = { tagId: string | null; label: string };   // tagId null: the typed words matched no tag
export type SubscriptionDraft = { /* as today */ tag?: DraftTag }; // absent = Not set

// assistantSectionKit.ts additions (buildAdd and buildEdit of assistantListSections.ts gain a trailing parameter `entries: { id: string; content: C }[]`, and buildEdit also `selfId: string`, the edited entry's id)
SectionExtras<C>.dependents?(entry: { id: string; content: C }, loaders: SectionLoaders): Promise<string[]>;
SectionRules<C>.uniqueName: boolean;                       // DEFAULT_RULES: false
export type SectionLoaders = Partial<Pick<RecordLoaders, "readPayersForAssistant" | "readMoneyData">>;
export function chainResolvers<C>(...resolvers: Resolver<C>[]): Resolver<C>;   // runs in order, stops at the first message

// assistantFamily.ts: RecordLoaders gains
readMoneyData(): Promise<MoneyData>;

// assistantLists.ts: ListDeletion gains
dependents?: string[];                                      // the fixed lines of the Contract text (the 10-name cap of D7 is inside the first line)

// assistantMoneyApprove.ts (relative imports only; the clients by import() on first use)
export function tagApprove(store?: TagStoreLike): SectionApprove<TagContent>;
export type TagSetter = { set(subscriptionId: string, tagId: string | null): Promise<void>; list(): Promise<{ tags: SubscriptionTag[]; links: SubscriptionTagLink[] }> };
export function subscriptionTagSetter(store?: TagSetterLike): TagSetter;   // set maps to SubscriptionTagsStore.setForSubscription(subscriptionId, tagId); list to its list()
```

`TagContent` is `{ name: string }`. `TagSetter` (above), `TagStoreLike` and `TagSetterLike` (the parts of `SubscriptionTagsStore` they use: `list`, `add`, `rename`, `remove`, `setForSubscription`) are types declared inside `assistantMoneyApprove.ts` (design B2: no other assistant file names the client in an import, type imports included).

Wire (model to server): `{"kind":"sub-tag-add","name":string,"leftOut":string[]}`; `{"kind":"sub-tag-edit","target":string,"set":{"name":string},"leftOut":string[]}`; `{"kind":"sub-tag-delete","target":string}`; `sub-add` gains `"tag":string|null`; `sub-edit`'s `set` may hold `"tag":string`. Wire (server to browser): the existing `list-add`, `list-edit` and `list-delete` replies with `section: "subscription-tags"`; a subscription proposal's content, `before` and `after` may hold `tag` as `DraftTag`; a delete's `deletion` may hold `dependents`.

Stored shapes and routes are those of `manage-subscription-tags` and `tag-a-subscription`: `POST`, `PUT?id=`, `DELETE?id=` and `PATCH?subscriptionId=` of `/api/admin/subscriptions/tags/` through `createHttpSubscriptionTagsStore`. Nothing new is stored and no route is added.

### Visible text

Tag cards (nouns and the default texts of `listMessages`, so "Tag added.", "Tag saved.", "Tag deleted."):

| Where | Text |
| --- | --- |
| Add card | label `Proposed tag`, title `Add the tag "Streaming"`, row `Name` = `Streaming` |
| Edit card | label `Proposed tag change`, title `Change to the tag "Entertainment"`, row `Name` changed from `Entertainment` to `Streaming` |
| Delete card | label `Proposed tag deletion`, title `Delete the tag "Streaming"`, row `Name`, then the dependents lines, then Approve; the confirm question is `Delete "Streaming"? This cannot be undone.` |
| Dependents, one or more | `The tag is removed from 2 subscriptions: Netflix, Spotify.` then `The subscriptions are kept.`; one: `The tag is removed from 1 subscription: Netflix.`; more than 10: the first 10 names then ` and 2 more` before the full stop |
| Dependents, none | `No subscription has this tag.` then `The subscriptions are kept.` |
| Duplicate | on the `Name` row: `A tag with that name already exists.` |
| Too long | `A tag name can be at most 30 characters.` (and the other texts of `subscriptionTagProblemMessage`) |
| Not found | `No tag matching "Streaming" was found. Nothing was changed.` |
| Which one | `Which tag do you mean: "Streaming" or "Streaming Video"? Nothing was changed.` |
| Stale | gone: `The tag no longer exists. Nothing was saved.`; changed: `The tag changed since the proposal was made. Nothing was saved. Ask again for a fresh proposal.`; failed: `The tag was not saved. Try again.` |

Subscription card: a row `Tag` after `Payment`; value the tag's name or `Not set`; on an edit it reads like every row (`Changed` from old to new). Unknown tag problem: `There is no tag named "Nonexistent". Pick an existing tag or add it first.` Question for several matches: `What is the tag (Streaming or Streaming Video) of the subscription "Netflix"?` (reason `ask`, no Approve). Partial: `The subscription was saved, but its payment or its tag could not be saved. The earlier payment and tag are kept.` The deletion card of a subscription shows no Tag row.

`ASSISTANT_MESSAGES.cannot` becomes: `The assistant cannot do that yet. It can add, change or delete a task, a certification, an experience entry, a project or a tech stack category, change the profile, draft, change or delete a blog post, add, change or delete a study note, add, change or delete a subscription, and add, rename or delete a subscription tag or set a subscription's tag.`

### Shared pieces

- `checkTagName(name, tags, selfId)` of `src/lib/admin/taskTags.ts` and `subscriptionTagProblemMessage` of `subscriptionTags.ts`: the tag name check and its wording; the descriptor calls them with an empty list because uniqueness is the kit's `uniqueName` rule.
- `findTarget`, `Found` (`assistantReader.ts`), `pickFrom`, `missingQuestion` (`assistantQuestion.ts`) and `joinWith(items, last)` (`assistantText.ts`): used as they are. `joinWith` replaces the private `orList` of `assistantSubscriptionPayment.ts` (design B7).
- `approveSectionAdd`, `approveSectionEdit`, `confirmSectionDelete` and `SectionApprove.followUp` (`assistantSectionApprove.ts`): used as they are.
- `readMoneyData` in `src/lib/server/assistantBoard.ts` (the only declaration, design B7): reads `createSubscriptionService().list()` and `createSubscriptionTagService().list()`, only their read methods.
- Existing file kept in one place: the "read" mark of a stored draft in `assistantSubscriptionStore.ts` serves both payer and tag.

### Must not

- No new route, table, migration, environment variable or dependency (design B4).
- No stored tag name, subscription name, price or id in the request to the answer service; `answer.ts` imports no `subscription`, `income`, `assistantBoard` or `assistantMoney` module and holds none of `readMoneyData`, `MoneyData` (design B3).
- The words `subscriptionPayment` and `spending` appear in no new file (older design tests B10 and B5); new files whose name holds `SubscriptionTag` hold no `process.env` and no `http(s)://`.
- No "Suggested" mark on a tag, no tag row on a subscription deletion, no saved version, no publish.
- No second copy of the retry or read-mark logic, the question text or the message mapping already in `assistantSubscriptionStore.ts` and `assistantSubscriptionPayment.ts`.

## 4. Test rows

Fixtures: the owner signed in; stand-in database; the model's reply written to the stand-in file (`assistant-reply`); tags and subscriptions seeded through their own routes. "Reload" is `page.reload()` of the panel. Viewport 1280 unless stated. `Netflix` is `{ price: 15.9, currency: "SGD", period: "monthly", day: 14, month: null }`, `Spotify` `{ price: 9.9, currency: "SGD", period: "monthly", day: 3, month: null }`, card `Visa` SGD paid for Netflix.

| ID | Scenario | Method | Start | Action | Expected |
| --- | --- | --- | --- | --- | --- |
| E2E-01 | Shared pieces | e2e | `MoneyData` with tags `Streaming` (t1), `Entertainment` (t2), subscriptions Netflix (s1), Spotify (s2), Hulu (s3), links s1→t1, s2→t1, s3→t2 | call `tagOf` for s1, s3 and an unknown id; `subscriptionsOfTag` for t1, t2 and an unknown id (module loaded in plain Node) | `tagOf` gives Streaming, Entertainment, `null`; `subscriptionsOfTag` gives `[Netflix, Spotify]`, `[Hulu]`, `[]` |
| E2E-02 | Shared pieces | e2e | two resolvers: the first answers `values`, the second answers a `message` with reason `ask`; and a pair whose first answers the message | run `chainResolvers` over each pair, and run it with one resolver | the first pair gives the second resolver's message; the second pair gives the first's message and the second resolver is never called; one resolver gives its own answer |
| E2E-03 | Adds or renames a tag (outline row 1) | e2e | tags `[Entertainment]`; reply `{"kind":"sub-tag-add","name":"Streaming","leftOut":[]}` | owner types `add a tag Streaming`; read the card; `GET /api/admin/subscriptions/tags/`; press Approve; reload | card shows `Proposed tag`, `Add the tag "Streaming"`, `Name` = `Streaming`, Approve on; tags before Approve are exactly `[Entertainment]`; after Approve the chat says `Tag added.`; after reload the Subscriptions section's Tags area lists `Streaming` and `Entertainment` |
| E2E-04 | Adds or renames a tag (outline row 2) | e2e | tags `[Entertainment]` with Netflix linked to it; reply `{"kind":"sub-tag-edit","target":"Entertainment","set":{"name":"Streaming"},"leftOut":[]}` | owner types `rename the tag Entertainment to Streaming`; read the card; press Approve; reload | card shows `Proposed tag change`, `Change to the tag "Entertainment"`, `Name` changed `Entertainment` to `Streaming`; tags before Approve still `[Entertainment]`; after Approve the chat says `Tag saved.`; after reload the tag list is exactly `[Streaming]` and Netflix still shows the tag `Streaming` (the link kept) |
| E2E-05 | Names what goes with a tag before it is deleted | e2e | tag `Streaming` on Netflix and Spotify; reply `{"kind":"sub-tag-delete","target":"Streaming"}` | owner types `delete the tag Streaming`; read the card; press Approve; read the confirm; before confirming read tags; press Confirm; reload | card title `Delete the tag "Streaming"` with the lines `The tag is removed from 2 subscriptions: Netflix, Spotify.` and `The subscriptions are kept.`; confirm text `Delete "Streaming"? This cannot be undone.`; tags still hold `Streaming` before Confirm; after Confirm the chat says `Tag deleted.`; after reload tags are `[]`, both subscriptions are listed and show no tag |
| E2E-06 | Names what goes with a tag before it is deleted | e2e | three tags: `Solo` on Netflix only, `Empty` on none, `Big` on 12 subscriptions named `Sub 01` to `Sub 12` | ask to delete each (a reply per tag) and read the dependents lines | `The tag is removed from 1 subscription: Netflix.`; `No subscription has this tag.` then `The subscriptions are kept.`; `The tag is removed from 12 subscriptions: Sub 01, Sub 02, Sub 03, Sub 04, Sub 05, Sub 06, Sub 07, Sub 08, Sub 09, Sub 10 and 2 more.` |
| E2E-07 | Name that cannot be saved is marked | e2e | tags `[Streaming]`; reply `sub-tag-add` with name `streaming`; count the requests to the tags route | owner types `add a tag streaming`; read the card | `Name` row shows `streaming` with `A tag with that name already exists.`; the Approve button is present and disabled; no request reached the tags route; tags unchanged |
| E2E-08 | Name that cannot be saved is marked | e2e | tags `[Entertainment, Streaming]`; replies in turn: add a 30-character name, add a 31-character name, rename `Entertainment` to `streaming`, rename `Entertainment` to `ENTERTAINMENT` | ask each in turn and read each card | 30 characters: no problem and Approve on; 31: `A tag name can be at most 30 characters.` and Approve disabled; rename to `streaming`: `A tag with that name already exists.` and Approve disabled; rename to `ENTERTAINMENT`: no problem, `Name` changed `Entertainment` to `ENTERTAINMENT`, Approve on |
| E2E-09 | More than one tag or subscription is asked about | e2e | tags `[Streaming, Streaming Video]`; reply `sub-tag-delete` with target `Stream`; then reply `sub-tag-delete` with target `Streaming Video` | owner types `delete the tag Stream`; read the answer; owner types `Streaming Video`; read the card | first answer is the message `Which tag do you mean: "Streaming" or "Streaming Video"? Nothing was changed.` with no Approve button and no request to the tags route; second answer is the delete card `Delete the tag "Streaming Video"`; an exact `Streaming` target gives the delete card for `Streaming` at once |
| E2E-10 | Rejecting saves nothing | e2e | tags `[Entertainment]` on Netflix; a rename proposal on screen | press Reject; reload | the chat says `Nothing was changed.`; no request reached the tags route; after reload the tags are `[Entertainment]` and Netflix still shows `Entertainment` |
| E2E-11 | Stale and failed saves (story assumption 7) | e2e | a rename proposal for `Entertainment` on screen; case A: the tag deleted through the route; case B: the tag renamed to `Media` through the route; case C: the tags route answers 500 to the first `PUT` | press Approve in each case | A: `The tag no longer exists. Nothing was saved.`; B: `The tag changed since the proposal was made. Nothing was saved. Ask again for a fresh proposal.` and the stored name is `Media`; C: `The tag was not saved. Try again.`, the card stays with Approve on, the stored name is unchanged |
| E2E-12 | Empty and zero (decision D13) | e2e | no tags; replies: add `Streaming`; edit with target `Streaming`; delete with target `Streaming`; then (tag `Streaming` stored) delete with target ` ` | ask each | the add shows its card with Approve on; the edit and the delete each give `No tag matching "Streaming" was found. Nothing was changed.`; the blank-target delete gives `No tag matching "" was found. Nothing was changed.` and the stored tag is still there |
| E2E-13 | Presentation (decision D13) | e2e | the delete proposal of E2E-05 and the duplicate proposal of E2E-07 on screen | read them at 375 px wide in the light and the dark theme | no horizontal scroll (`scrollWidth` not above `clientWidth`) of the chat; the dependents lines and the duplicate text are visible text, not colour alone |
| E2E-14 | Sets or clears the tag (outline row 1) | e2e | Netflix paid by `Visa`, no tag; tag `Streaming`; reply `{"kind":"sub-edit","target":"Netflix","set":{"tag":"Streaming"},"leftOut":[]}` | owner types `tag Netflix as Streaming`; read the card; press Approve; reload | the `Tag` row changed `Not set` to `Streaming`; the `Payment` row is unchanged `Visa`; after reload the tag links hold Netflix to `Streaming`, Netflix still reads `{ price: 15.9, currency: "SGD", period: "monthly", day: 14 }` and its payment is still `Visa` |
| E2E-15 | Sets or clears the tag (outline row 2) | e2e | Netflix paid by `Visa`, tagged `Entertainment`; reply `sub-edit` with `set.tag` `not set` | owner types `clear the tag of Netflix`; read the card; press Approve; reload | the `Tag` row changed `Entertainment` to `Not set`; after reload Netflix has no tag link, the price is 15.9 and the payment is `Visa` |
| E2E-16 | Sets or clears the tag | e2e | Netflix tagged `Entertainment`, tag `Streaming`; reply `sub-edit` with `set.tag` `Streaming`; a second reply with `set.tag` `not set` | owner types `tag Netflix as Streaming`; press Approve; reload; then owner types `tag Netflix as Streaming` again with the second reply and reads the card | the `Tag` row changed `Entertainment` to `Streaming`; after reload the one link of Netflix is `Streaming`; the second card's `Tag` row shows `not set` with `There is no tag named "not set". Pick an existing tag or add it first.`, Approve disabled, and the link of Netflix is unchanged (D16) |
| E2E-17 | Change that does not mention the tag keeps it | e2e | Netflix `SGD 15.90` tagged `Streaming`; reply `{"kind":"sub-edit","target":"Netflix","set":{"price":17.9},"leftOut":[]}`; count the requests to the tags route | owner types `change Netflix to SGD 17.90`; read the card; press Approve; reload | the `Price` row changed `15.90` to `17.90`; the `Tag` row reads `Streaming` with no change mark; zero requests reached the tags route; after reload the price is 17.9 and the link is still `Streaming` |
| E2E-18 | Name that cannot be saved is marked | e2e | tags `[Streaming]`; reply `sub-edit` for Netflix with `set.tag` `Nonexistent` | owner types `tag Netflix as Nonexistent`; read the card | the `Tag` row shows `Nonexistent` with `There is no tag named "Nonexistent". Pick an existing tag or add it first.`; Approve present and disabled; the reply is not `That would not change the subscription`; nothing saved |
| E2E-19 | More than one tag or subscription is asked about | e2e | tags `[Streaming, Streaming Video]`, Netflix; reply `sub-edit` with `set.tag` `Stream`; then `set.tag` `Streaming Video` | owner types `tag Netflix as Stream`; read the answer; owner types `Streaming Video`; read the card | first answer is `What is the tag (Streaming or Streaming Video) of the subscription "Netflix"?` with no Approve and no request to the subscriptions or tags routes; second is the edit card with the `Tag` row changed `Not set` to `Streaming Video` |
| E2E-20 | Sets or clears the tag (add) | e2e | tag `Streaming`; reply `sub-add` for `Hulu`, `SGD 12.50`, monthly, day 9, `tag` `Streaming` | owner types `add Hulu SGD 12.50 monthly on the 9th tagged Streaming`; read the card; press Approve; reload | the `Tag` row reads `Streaming`; after reload Hulu is saved with price 12.5 and is linked to `Streaming`; an add that names no tag shows `Tag` = `Not set` and sends no request to the tags route |
| E2E-21 | Sets or clears the tag (failed tag step) | e2e | Netflix tagged `Entertainment`, tag `Streaming`; the tags route answers 500 to `PATCH`; reply `sub-edit` with price 17.9 and tag `Streaming` | press Approve | the chat says `The subscription was saved, but its payment or its tag could not be saved. The earlier payment and tag are kept.`; the stored price is 17.9 and the link is still `Entertainment` |
| E2E-22 | Names stay on the site and only the owner can ask | e2e | tag `Streaming` and `Zq-Hidden-Tag`; Netflix named `Netflix Premium 4K` at 17.35 | a signed-out request and a signed-in non-owner request; then the owner types `tag Netflix as Streaming`; read the request the stand-in answer service received | both refused before anything is read or sent (the stand-in received no request; status 401 signed out and 403 for the non-owner, as in `assistant-manages-subscriptions.spec.ts`); the one received request holds `tag Netflix as Streaming` and holds none of `Netflix Premium 4K`, `Zq-Hidden-Tag`, `17.35`; `GET` of the tags route shows no change, and no public page, feed or sitemap holds `Streaming` |
| E2E-23 | Shared pieces (decision D12) | e2e | owner signed in; the reply is the plain `cannot` kind | owner types `play some music` | the chat shows the `ASSISTANT_MESSAGES.cannot` sentence of the Contract exactly, naming tags |
| E2E-25 | Shared pieces (thermos fix F1) | e2e | the E2E-01 data; `src/lib/admin/subscriptionTags.ts` loaded in plain Node | import the module; call `tagOfSubscription("s1", tags, links)` and `tagOfSubscription("unknown", tags, links)` | the import succeeds; the first call gives the Streaming tag, the second gives `null` |
| E2E-26 | Shared pieces (thermos fix F1) | e2e | the E2E-01 data; the source text of `src/lib/admin/assistantMoneyData.ts` | read the body of `tagOf`; call `tagOf` and `tagOfSubscription` for s1, s3 and an unknown id | the body calls `tagOfSubscription(` and holds no `.find(` over `tagLinks`; both functions give the same answers (Streaming, Entertainment, `null`) |

## 8. Steps

## Phase 1 — The assistant manages subscription tags

**Delivers:** the owner can add, rename and delete subscription tags and set or clear a subscription's tag through the assistant, each saved only after Approve (a delete after a confirmation), through the existing tags route.

### Step 1 — The shared snapshot, the loader and the resolver chain

- **Tests:** E2E-01, E2E-02
- **Depends on:** none
- **Files:**
  - add `src/lib/admin/assistantMoneyData.ts`
  - change `src/lib/admin/assistantSectionKit.ts`
  - change `src/lib/admin/assistantFamily.ts`
  - change `src/lib/admin/assistantLists.ts`
  - change `src/lib/admin/assistantSubscriptionPayment.ts`
  - change `src/lib/server/assistantBoard.ts`
  - change `src/lib/server/assistantStore.ts`
  - change `docs/requirements/subscription-tags-and-budget-design.md`
  - change `e2e/subscription-tags-and-budget-design.spec.ts`
  - add `e2e/assistant-manages-subscription-tags.spec.ts`
- **Reuse:** `joinWith` of `assistantText.ts` (replaces `orList`), `tagOfSubscription` of `subscriptionTags.ts`, the kit's `Resolver` type.
- **Risk:** low — adds optional members and one read-only loader; no behaviour the owner sees changes.
- **Verify:**
  - `npx playwright test e2e/assistant-manages-subscription-tags.spec.ts -g "E2E-01|E2E-02"` → 2 passed
  - `npx playwright test e2e/assistant-sets-subscription-payment.spec.ts e2e/subscription-tags-and-budget-design.spec.ts e2e/assistant-manages-all-subscriptions-design.spec.ts --workers=1` → all passed
- **Stop-if:** `createSubscriptionTagService().list()` no longer answers `{ tags, links }`, or `joinWith` of `assistantText.ts` no longer joins "a, b or c".
- **Notes:** `MoneyData`, `tagOf` and `subscriptionsOfTag` live only in `assistantMoneyData.ts`. `SectionLoaders` replaces the inline `Pick` of `resolve` and the private `Loaders` type of `assistantLists.ts`. `readMoneyData` calls only read methods; `assistantStore.ts` only fills `readMoneyData` in `contextOf` from the loader of `assistantBoard.ts`. The older design's B2 and B3 (file `docs/requirements/subscription-tags-and-budget-design.md` and its spec test) are widened to allow exactly the files this slice adds or changes that name a tag store, a tag client or the word `subscriptionTag`: `assistantBoard.ts` for the store import, and for the word every Adds or Changes file of this slice that holds it (`assistantMoneyData.ts` now, the others as Steps 2 and 3 add them). The spec test's allowed list gains the same files in the Step that creates them.

### Step 2 — Tags as a list section: add, rename and delete with dependents

- **Tests:** E2E-03, E2E-04, E2E-05, E2E-06, E2E-07, E2E-08, E2E-09, E2E-10, E2E-11, E2E-12, E2E-13
- **Depends on:** Step 1
- **Files:**
  - add `src/lib/admin/assistantSectionSubscriptionTags.ts`
  - add `src/lib/admin/assistantMoneyApprove.ts`
  - change `src/lib/admin/assistantSectionKit.ts`
  - change `src/lib/admin/assistantListSections.ts`
  - change `src/lib/admin/assistantLists.ts`
  - change `src/lib/admin/assistantClient.ts`
  - change `src/lib/server/assistantBoard.ts`
  - change `src/lib/server/answer.ts`
  - change `src/app/components/admin/AssistantListCards.tsx`
  - change `e2e/subscription-tags-and-budget-design.spec.ts`
  - change `docs/requirements/subscription-tags-and-budget-design.md`
  - change `e2e/assistant-manages-subscription-tags.spec.ts`
- **Reuse:** the list kit (`assistantSectionKit.ts`, `assistantListSections.ts`), `findTarget`, `pickFrom`, `approveSectionAdd/Edit`, `confirmSectionDelete`, `checkTagName`, `subscriptionTagProblemMessage`, `createHttpSubscriptionTagsStore`; no family or card of its own.
- **Risk:** high — implements the rule that a saved tag change needs Approve (and a delete a separate confirmation) and that a duplicate name cannot be approved; the browser alone writes, only through the tags route.
- **Verify:**
  - `npx playwright test e2e/assistant-manages-subscription-tags.spec.ts -g "E2E-03|E2E-04|E2E-05|E2E-06|E2E-07|E2E-08|E2E-09|E2E-10|E2E-11|E2E-12|E2E-13"` → 11 passed
  - `npx playwright test e2e/assistant-manages-subscriptions.spec.ts e2e/assistant-manages-certifications.spec.ts e2e/assistant-asks-when-unsure.spec.ts e2e/assistant-manages-all-subscriptions-design.spec.ts --workers=1` → all passed
- **Stop-if:** `SectionRules`, `buildAdd` or `buildEdit` already carry a name-uniqueness rule that this Step would copy; or `findTarget` prefers a contained name over an exact one on a delete.
- **Notes:** The descriptor sets `rules.findOptions` to `{ containsOnly: false, blankFindsNothing: true }` (D5) and reads like the other sections: content `{ name }`, `check` through `checkTagName(name, [])`, `sameEntry` by `tagKey`, `duplicate` giving "A tag with that name already exists.", `messages` left to the defaults, `approve: () => tagApprove()`, `dependents` through `readMoneyData` and `subscriptionsOfTag`, `acceptsProblems` accepting only keys of the name row, the model kinds of D2 with `cutOff`. The `uniqueName` rule is applied in `buildAdd` and `buildEdit` (which also takes the entries and the edited entry's id, so renaming a tag to its own name in other capitals is allowed). `SECTION_READERS["subscription-tags"]` answers the tags as `{ id, content: { name } }`. `AssistantListCards.tsx` draws each `deletion.dependents` line with `Line` before Approve, with no new colour. `tagApprove` loads, adds, renames and removes through `createHttpSubscriptionTagsStore`, compares the stored name exactly, and re-checks the name before it sends. The instruction text of `answer.ts` names the three kinds and their keys and that tag kinds are only for tags of subscriptions (never for the board's task tags); it holds no stored name.

### Step 3 — A subscription's tag

- **Tests:** E2E-14, E2E-15, E2E-16, E2E-17, E2E-18, E2E-19, E2E-20, E2E-21, E2E-22
- **Depends on:** Step 2
- **Files:**
  - add `src/lib/admin/assistantSubscriptionTag.ts`
  - change `src/lib/admin/assistantSectionSubscriptions.ts`
  - change `src/lib/admin/assistantSubscriptionStore.ts`
  - change `src/lib/admin/assistantMoneyApprove.ts`
  - change `src/lib/server/assistantBoard.ts`
  - change `src/lib/server/answer.ts`
  - change `e2e/subscription-tags-and-budget-design.spec.ts`
  - change `docs/requirements/subscription-tags-and-budget-design.md`
  - change `e2e/assistant-sets-subscription-payment.spec.ts`
  - change `e2e/assistant-manages-subscription-tags.spec.ts`
- **Reuse:** `resolveSubscriptionPayment` and the payer "read" mark and follow-up of `assistantSubscriptionStore.ts` (made shared, D9), `findTarget`, `pickFrom`, `missingQuestion`, `chainResolvers` and `readMoneyData` of Step 1, `tagOf` and `subscriptionTagSetter`.
- **Risk:** high — implements the rule that a change which does not name a tag never touches it, and the privacy rule that no stored name reaches the answer service.
- **Verify:**
  - `npx playwright test e2e/assistant-manages-subscription-tags.spec.ts -g "E2E-14|E2E-15|E2E-16|E2E-17|E2E-18|E2E-19|E2E-20|E2E-21|E2E-22"` → 9 passed
  - `npx playwright test e2e/assistant-sets-subscription-payment.spec.ts e2e/assistant-manages-subscriptions.spec.ts e2e/assistant-manages-all-subscriptions-design.spec.ts e2e/subscription-tags-and-budget-design.spec.ts --workers=1` → all passed
- **Stop-if:** the subscriptions route or its client reads or writes a tag (older design B6 forbids it); or `SectionApprove.followUp.change` is not called when only the tag differs.
- **Notes:** The subscriptions descriptor adds the `tag` field (`kind: "text"`, `role: "plain"`, `on: "both"`, `nullOnAdd`), the `Tag` row after `Payment` (value the label or `Not set`, `raw` the tag id or `?` plus the typed words), `resolve: chainResolvers(resolveSubscriptionPayment, resolveSubscriptionTag)`, a `typed` check for the tag (blank passes, `not set` and `none` need a denial word, otherwise the words must be typed, D16), `edit` keeping `c.tag` unless `set.tag` is given, `blank`, `parse` and `toData` for the tag, and the problem in `check`; its `deletionRows` drop the Tag row. `resolveSubscriptionTag` drops a blank `tag`, reads `readMoneyData` only when a tag was named, and follows D4 and D11. The store: `SubscriptionDraft.tag`, the tag links read on load through `subscriptionTagSetter().list`, the shared "read" mark (D9), and the follow-up sets the tag only when its id differs from the stored one (after the payment step). The partial line of D10 replaces the one at line 579 of `e2e/assistant-sets-subscription-payment.spec.ts`. `answer.ts` gains the `tag` key of `sub-add` and `sub-edit` (no stored name).

### Step 4 — The `cannot` sentence and the standing documents

- **Tests:** E2E-23
- **Depends on:** Step 3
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
- **Reuse:** the existing `ASSISTANT_MESSAGES.cannot` constant, edited in place; no second copy of the sentence.
- **Risk:** low — one constant and documentation; the seven specs only change their literal.
- **Verify:**
  - `npx playwright test e2e/assistant-manages-subscription-tags.spec.ts -g "E2E-23"` → 1 passed
  - `npx playwright test e2e/assistant-writes-study-notes.spec.ts e2e/assistant-drafts-blog-posts.spec.ts e2e/assistant-edits-profile.spec.ts e2e/assistant-manages-other-lists.spec.ts e2e/assistant-manages-certifications.spec.ts e2e/assistant-adds-task.spec.ts e2e/assistant-manages-subscriptions.spec.ts --workers=1` → all passed
  - `npx playwright test e2e/assistant-manages-subscription-tags.spec.ts` → 23 passed
- **Stop-if:** `git grep "and add, change or delete a subscription"` in `e2e/` finds a spec outside the seven named here.
- **Notes:** `ASSISTANT_MESSAGES.cannot` gets the Contract sentence and each of the seven specs has that literal replaced. `CLAUDE.md` and `Reference.md` gain the tag rules of the assistant: tags and a subscription's tag are proposed and saved through the existing tags route after Approve (a delete after Approve and a confirmation), the server reads the tags and links only to find them and to name the subscriptions that lose a tag, none of it is sent to the answer service, nothing is published and no saved version is kept; the assistant's route text and the "never read or written by the assistant" wording of the tags are amended in the same words as the payment rule.

### Step 5 — thermos fix (F1): `tagOf` goes through `tagOfSubscription`

- **Tests:** E2E-25, E2E-26, in the new file `e2e/assistant-manages-subscription-tags-fix-f1.spec.ts` (both fail on the tree Step 4 leaves: the module imports `taskTags` through `@/` and `tagOf` holds its own copy of the lookup); the existing rows and specs stay as they are
- **Depends on:** Step 4
- **Files:**
  - change `src/lib/admin/subscriptionTags.ts`
  - change `src/lib/admin/assistantMoneyData.ts`
  - change `e2e/filter-subscriptions-by-tag.spec.ts`
  - add `e2e/assistant-manages-subscription-tags-fix-f1.spec.ts`
- **Reuse:** `tagOfSubscription` of `src/lib/admin/subscriptionTags.ts` (the existing link-then-tag lookup); `assistantSectionKit.ts` already imports its neighbours relatively and is the pattern for the import change. No new production file; the new test file loads the module in plain Node as E2E-01 does.
- **Risk:** high — an import path change in a module that the panel, the filter, the pie and the assistant all load, and that plain Node must now load for the first test row.
- **Done when:**
  - `src/lib/admin/subscriptionTags.ts` imports from `./taskTags` and has no `@/` import left.
  - `tagOf` in `src/lib/admin/assistantMoneyData.ts` returns `tagOfSubscription(subscriptionId, data.tags, data.tagLinks)`, imported from `./subscriptionTags`; the copied `find` over links and over tags and its "plain Node cannot load" comment are deleted.
  - `assistantMoneyData.ts` has no second implementation of the link-then-tag lookup, and `tagOf`'s signature and results are unchanged.
  - In `e2e/filter-subscriptions-by-tag.spec.ts`, E2E-12 only: before its request listener (`seen`) is attached, the test waits until the Subscriptions section's first loads have settled (the responses of `/api/admin/subscriptions/cards/`, `/api/admin/subscriptions/spending-offsets/` and `/api/admin/subscriptions/spending/`, or `page.waitForLoadState("networkidle")`), because the spending area's page-load requests otherwise count as sent by the filter. Every assertion of E2E-12 stays as it is (no request during the filter clicks, the database file unchanged, neither name on a public page or in publish status). No other e2e file is changed.
- **Verify:**
  - `npm run typecheck`
  - `npm run lint:new`
  - `npx playwright test e2e/assistant-manages-subscription-tags.spec.ts` → 23 passed
  - `npx playwright test e2e/assistant-manages-subscription-tags-fix-f1.spec.ts` → 2 passed
  - `npx playwright test e2e/manage-subscription-tags.spec.ts e2e/tag-a-subscription.spec.ts e2e/filter-subscriptions-by-tag.spec.ts e2e/subscription-spend-pie.spec.ts e2e/subscription-pie-left-over.spec.ts --workers=1` → all passed
- **Stop-if:** the first test row can no longer load `assistantMoneyData.ts` in plain Node because another `@/` import is reachable from `subscriptionTags.ts` (change that one to a relative import too and say so in the report).

### Step 6 — thermos fix (Q5): one shared "resolve a named stored item" helper for payment and tag

- **Goal:** `assistantSubscriptionPayment.ts` and `assistantSubscriptionTag.ts` stop duplicating the typed-words check, the not-set denial branch, the exact-then-partial match and the one-question `ask` reply; `tagTyped` stops writing into `values`; the cast-based `ClearedTag` flag becomes a typed result. Behaviour does not change.
- **Tests:** none new (structure-only fix); every existing row and spec of the touched slices must pass unchanged.
- **Depends on:** Step 5
- **Files:**
  - change `src/lib/admin/assistantSectionKit.ts`
  - change `src/lib/admin/assistantSubscriptionTag.ts`
  - change `src/lib/admin/assistantSubscriptionPayment.ts`
  - change `src/lib/admin/assistantSectionSubscriptions.ts`
  - change `src/lib/admin/assistantLists.ts` (only to pass the instruction into the resolver's context where it calls a section's `resolve` and its `typed` check)
- **Reuse:** `chainResolvers`, `Resolver`, `ResolveResult` (`assistantSectionKit.ts`), `findTarget` (`assistantReader.ts`), `missingQuestion` (`assistantQuestion.ts`) and `joinWith` (`assistantText.ts`) stay as they are and are the pieces the new helper is built from. The helper goes into the existing `assistantSectionKit.ts` (already in this slice's Changes in the design); no new file, so the design's `Adds:` and boundary rule B8 are untouched.
- **Risk:** high — both resolvers sit on every subscription add and change, and the kit is shared by every list section.
- **Done when:**
  - `assistantSectionKit.ts` exports one helper (`resolveNamedItem`) that does the whole "resolve a named stored item" job: drop a blank typed field, load the items only when words were typed, try an exact match then the section's partial match, and return a pick, a no-match value or the one `ask` message. The section hands it the loader, the match, the draft each pick builds and the question's wording; the helper contains no section word (no "tag", "payment", "card", "subscription", "Cash" or "Not set").
  - `assistantSectionKit.ts` also exports one typed-words helper (`namedOrDenied`) that answers whether a typed value was typed: blank passes, a section-given not-set word passes only with the section-given denial pattern in the instruction, any other words must satisfy `named`. Both lists are arguments of the helper, not constants of the kit.
  - `resolveSubscriptionPayment` and `resolveSubscriptionTag` each call `resolveNamedItem`, and neither holds its own blank check, load-when-named branch, exact-then-partial match or `{ kind: "message", message: { kind: "message", reason: "ask", text } }` literal. Their `question` functions only compose the wording (`missingQuestion` with `joinWith`).
  - `paymentTyped` in `assistantSectionSubscriptions.ts` and `tagTyped` in `assistantSubscriptionTag.ts` both call `namedOrDenied`; `NOT_SET_WORDS` and `DENIAL` are defined once and passed to it.
  - `tagTyped` writes nothing: no assignment to `values` or any argument remains in it, and it returns a boolean.
  - `ClearedTag` and `isClearedTag` no longer exist anywhere in `src/` or `e2e/`; the resolver decides "clear the tag" itself, as a plain local boolean (a not-set word and the denial pattern in `ctx.instruction`), and an exact tag name still wins over it.
  - The `Resolver` context type of `assistantSectionKit.ts` gains `instruction: string`, filled by the one place that calls `resolve`; no other section's resolver changes.
  - `draftTagOf` and `draftPaymentOf` in `assistantSectionSubscriptions.ts` share one object-shape check (known keys only, exact key count) instead of repeating it; their results are unchanged.
  - `chainResolvers(resolveSubscriptionPayment, resolveSubscriptionTag)` is still the section's `resolve`.
- **Verify:**
  - `npm run typecheck`
  - `npm run lint:new`
  - `npx playwright test e2e/assistant-manages-subscription-tags.spec.ts` → 23 passed
  - `npx playwright test e2e/assistant-manages-subscription-tags-fix-f1.spec.ts` → 2 passed
  - `npx playwright test e2e/assistant-manages-subscriptions.spec.ts e2e/assistant-sets-subscription-payment.spec.ts --workers=1` → all passed
- **Stop-if:** the `typed` check or the `resolve` call cannot reach the instruction without changing a rule of this spec (report BLOCKED); a plain-Node test of `assistantMoneyData.ts` stops loading (use relative imports only in the helper's file).

## Version history

| Version | Date | Change |
| ------- | ---- | ------ |
| 2 | 2026-12-18 | Earlier revision. |
| 2 | 2026-12-18 | Added Step 5, the thermos fix for F1 (`tagOf` reuses `tagOfSubscription`). |
| 2 | 2026-12-18 | Plan correction to Step 5: it also changes `e2e/filter-subscriptions-by-tag.spec.ts` (E2E-12 waits for the section's first loads before it listens). |
| 2 | 2026-12-18 | Plan correction to Step 5: new rows E2E-25 and E2E-26 in a new test file, so the Step has tests that are red before it. |
| 2 | 2026-12-18 | Added Step 6, the thermos fix for Q5 (one shared resolve-a-named-item helper for payment and tag). |
| 2 | 2026-12-18 | Plan correction to Step 6: its fifth Files line now names `src/lib/admin/assistantLists.ts` as a literal path. |
