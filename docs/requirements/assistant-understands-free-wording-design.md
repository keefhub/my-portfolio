# Design: assistant-understands-free-wording

Status: draft
Intent: docs/requirements/assistant-understands-free-wording-intent.md
Decomposition: docs/requirements/assistant-understands-free-wording.md

## Shape in one paragraph

Today each section decides on its own whether a value "was typed", and refuses the whole reply when one was not. This
goal puts one pipeline in front of every section and removes those checks. **The model understands and quotes; the site
verifies, works out dates and marks.** The model's reply gains one common envelope beside its existing kinds: `from` says
which of the owner's words a value came from. Every value then passes one function, `readFacts` (`assistantWorkedOut.ts`),
driven by the fact kind that every field of every section and reply kind must declare. A value is *copied* (no mark), *worked out*
(marked with the owner's words), *unread* (a question that names those words) or *absent* (today's missing-fact question,
also when the model invented it). No list of accepted words decides whether a message is taken. Every named entry is
found by one function, `locateTarget` (`assistantTarget.ts`), on one rule of how a typed word fits a stored word
(`assistantWordFit.ts`), which also backs short forms and typos in new values. Drafted text passes one check,
`checkDraftedText` (`assistantDraft.ts`). What the three find travels in one optional `marks` object on every proposal; the
browser reads it in one guard and the cards show it in one place. Follow-ups after Approve add a reference to the
approved entry, which goes to our own server only. Moving a task and task questions become a kind of the existing edit
family and of the existing answer family. No table, route, setting or dependency is added.

## The reply pipeline

1. `parseModelText` (`assistantParse.ts`) takes the envelope keys off the model's JSON, so `value` stays exactly what
   the section guards check today. `ModelReply` gains optional keys; a reply without them behaves as today. An envelope
   key that is malformed counts as absent and never makes a reply unclear.

   | Key | Holds | Added by |
   | --- | --- | --- |
   | `from` | `{ field, words, value? }[]`: the owner's words a field (or one item or figure of it) came from; `value: null` in the field with `from` words means "said, but not understood" | slice 1 |
   | `given` | the points the owner gave, each as the owner wrote it | slice 3 |
   | `names` | every tool, product, person, company or place the drafted text names | slice 3 |
   | `alsoAsked` | other changes the same message asked for, as the owner wrote them | slice 5 |

2. The family's reader runs its shape guard and the emoji check as today, then `readFacts` in place of its typed-in checks.
3. A target goes through `locateTarget`; a question ends here.
4. Drafted fields go through `checkDraftedText`.
5. The section's own rules run as today (limits, duplicates, problems).
6. The reader returns its reply with `marks` when there is something to mark, and with no `marks` key otherwise. A
   message that works today therefore gives the same JSON.

`ReplyMarks` (declared in `assistantWorkedOut.ts`) is `{ worked?, unbacked?, lines? }` at the top level of a proposal reply:

- `worked: { key, words, value? }[]`. `key` is the card's row key, or `entry` for the name of the entry acted on. `value`
  is given when only part of a field was worked out (one tool of a list, one figure of a text).
- `unbacked: { key, text }[]`: a figure, name or link in a draft with no basis in the owner's words. Any entry turns Approve off.
- `lines: string[]`: finished sentences about what was left out, shown in the chat after the card.

The existing `suggested` key stays where it is, inside the proposal, and is added to the edit kinds that lack it (slice 3
for list edits, slice 4 for task and note edits). A value has one mark: `suggestedKeys` takes the worked keys and leaves them out.

## Fact kinds

A fact kind is declared where the field itself is declared, so there is no second table to forget. `FactKind`, the type
`FactsOf<G>` and `FACT_READERS: Record<FactKind, …>` (one reader per kind) live in `assistantWorkedOut.ts`; the declarations do not.

- **List sections** (certifications, experience, projects, tech stack, subscriptions, subscription tags, spending cards, repayments):
  `SectionField` of `assistantSectionKit.ts` gains the required member `fact: FactKind`, which replaces `role` and the type
  `FieldRole`. A field without one is a compile error, and `ListSection` is derived from these descriptors, so no section can be
  outside the rule.
- **Every other reply kind** (profile, posts, notes, task edit and delete, income, spending, the subscription question, and later the
  move and the task question): `ReplyFamily` takes a required `facts`, one record per model kind, in place of the hand-written
  `kinds`; the store reads the claimed kinds as the keys of `facts`. Each record is written `satisfies FactsOf<typeof GUARD>`, where
  `GUARD` is the kind's own shape guard: every key the guard accepts needs a fact kind, a nested `set` or a list of objects is
  followed inward, and a key left out is a compile error. A kind with no fields holds `{}`. The list family fills its records from
  the descriptors' `fields`.
- **A new task** is read outside the families: `TASK_FACTS` in `assistant.ts` is `satisfies FactsOf<…>` of its own guard.

A declaration may name the card row it marks when that differs from the field (`due` marks `dueDate`, `start` marks the start row).

`SUGGEST_FIELDS` keeps its one job: which values may be suggested and which missing ones are asked for. `SuggestSubject` becomes
`ListSection` plus the other subjects it has today, so `subscription-tags` is added, a later list section without a block is a compile
error, and `suggestSubject` never answers null for a section. A certification's name and a tag's name become needed facts there, so
an invented one is asked about.

| Kind | How the site treats it | Fields |
| --- | --- | --- |
| `number` | The site computes the value from the quoted words (`assistantNumbers.ts`). Equal to the model's: worked. A range, a vague amount, two different values, or a value that disagrees: unread | price, amounts, points, renewal day |
| `choice` | A closed set. The model's reading stands when its `from` words are in the owner's words. No words and not typed: absent, or the existing default | currency (a spending amount's too), period, priority, repeats, current job, renewal month |
| `month`, `day` | The model copies the owner's words and never sends a date it worked out. The site turns them into a month or day from `ctx.today`. Not readable: unread | spending and repayment month, start, end, due, post date |
| `name` | Each word of the value must be typed or fit an owner's word (`backsName`). A value that is not backed falls back to the owner's own quoted words; with no quoted words it is absent | titles, companies, tool, tech and tag names, social labels, courses, a repayment's note |
| `exact` | Only an exact copy counts, never worked out | links, email, resume link, badge |
| `drafted` | Not a fact: goes to `checkDraftedText` | descriptions, details, about, body, note text, checklist, headline, excerpt |
| `target` | Names a stored record. The words must be the owner's own, or the quoted `from` words are used; with neither it is absent. Found by today's search in slice 1, by `locateTarget` from slice 2 | the entry named, card or Cash, payment, a subscription's tag, main topic, sprint, links, task tags, removed tools and tech, a column |
| `plain` | Not a value of the owner's: passed through | `leftOut`, `more`, `question`, a move's `to` |

Two rules sit on top of `choice` for a currency. "$", "dollars" and "bucks" name no currency, so the SGD default applies. A code
the site does not hold, or words that the runtime's own currency names (`Intl.DisplayNames`) tie to another currency, are
unread, so "baht" never becomes SGD. When a value is neither copied nor quoted in `from`, `readFacts` looks for the phrase in the
owner's words itself, so a mark survives a follow-up whose reply forgot `from`. `ownerWords` (every owner message of the open
chat) stays the text that is searched.

## Questions and refusals

Every question about a fact is `factQuestion` in `assistantQuestion.ts`, which extends `missingQuestion`: one sentence for each unread
part (`"baht" was not understood.`), then the one existing question that names every missing and unread fact. Its reason is
`ask`. No section words its own. The section texts with "Try rewording it" stay only for a reply of the model that cannot
be read at all (not JSON, a wrong shape, an emoji). For a message with no usable part, the model is told to use the existing
`ask` kind and quote the part it could not read.

## Modules

- `src/lib/admin/assistantNumbers.ts` (new, slice 1): figures in words. `readNumber(words)` answers one value, a range or
  a vague amount, from a composed grammar (digits with commas and decimals, k and m endings, number words, "half", "a
  third", "double", an ordinal). `numberPhrases(text)` lists each phrase with its value. May import: nothing. Must not
  import: `react`, `server-only`, `@/lib/server/`.
- `src/lib/admin/assistantDay.ts` (new, slice 1): the day twin of `assistantMonth.ts`. `dayOfWords(words, today)` reads today,
  tomorrow, yesterday, a number of days or weeks, a weekday, "last" or "next" with a weekday, a written date and `YYYY-MM-DD`.
  It takes over `WEEKDAYS`, `dayOfWeek` and `resolveWeekday` from `assistant.ts` (which re-exports them) and replaces the
  second copy in `assistantPosts.ts`. May import: `./calendar`, `./assistantNumbers`. Must not import: `./assistant`, `react`, `@/lib/server/`.
- `src/lib/admin/assistantMonth.ts` (changed, slice 1): `monthOfWords` also reads "last month", "this month", "last March", "Mar 25",
  "March last year" and a month inside a phrase ("since March 2025"). Its current answers do not change. May import: `./spending`, `./subscriptions`,
  `./assistantNumbers`. Must not import: `react`, `@/lib/server/`.
- `src/lib/admin/assistantWordFit.ts` (new, slice 1): `wordFit(typed, word)` answers `same`, `strong`, `weak` or null (near spelling and short
  form, by the limits of slice 2's assumptions 3 and 4); `phraseFit(typed, title)` scores a phrase against a title (joined words, initials of
  consecutive words, non-naming words left out); `backsName(value, words)` is the other direction. In `backsName`, a value word that no typed
  word fits is allowed only between fitted words of an expanded short form ("Certified" in "aws saa") and never at either end,
  so "acme" does not back "Acme Pte Ltd". A short form may also spell a run of words ("swe"). May import: `./assistantText`. Must not import: `react`, `@/lib/server/`.
- `src/lib/admin/assistantWorkedOut.ts` (new, slice 1): `FactKind`, `FactsOf`, `FACT_READERS`, `readFacts`, `ReplyMarks` with its guard `isReplyMarks`, and
  `workedText(mark)`, the only text that says "Worked out from". May import: `./assistantNumbers`, `./assistantDay`, `./assistantMonth`, `./assistantWordFit`,
  `./assistantText`, `./assistantSuggest`, `./subscriptions`, `./wire`. Must not import: a section module, `react`, `@/lib/server/`, any client store.
- `src/lib/admin/assistantTarget.ts` (new, slice 2): `locateTarget`, the one step from typed words to a stored record. It runs `findTarget`, then
  `pickFrom`, and answers `one` (the item with its `entry` mark), `ask` (a finished which-one message) or `none`, which the caller words. From slice 5 it also resolves the
  word for the approved entry. May import: `./assistantReader`, `./assistantQuestion`, `./assistantText`, `./assistantWorkedOut`, `./assistantApproved`. Must not
  import: `react`, `@/lib/server/`, any client store.
- `src/lib/admin/assistantDraft.ts` (new, slice 3): `checkDraftedText`, the one rule for drafted text (see § Drafting). May import: `./assistantNumbers`,
  `./assistantWordFit`, `./assistantWorkedOut`, `./assistantText`. Must not import: a section module, `react`, `@/lib/server/`.
- `src/lib/admin/assistantApproved.ts` (new, slice 5): `ApprovedRef`, its guard, `APPROVED_TARGET` and the two sentences "which entry do you
  mean" and "is no longer there". The guard takes any short text as the section, so the file needs no section list at run time; a
  section no reader knows leads to the question which entry is meant. May import: `./assistantListSections` (type only), `./wire`. Must not import: `react`, `@/lib/server/`.
- `src/lib/admin/assistantMove.ts` (new, slice 6): `buildMove`, called by `editFamily` for the kind `move`, and the move's texts. May import:
  `./assistantTaskState`, `./assistantTarget`, `./assistantWorkedOut`, `./taskColumns`. Must not import: `react`, `@/lib/server/`, any client store. It declares no family.
- `src/lib/admin/assistantMoveApprove.ts` (new, slice 6): `approveTaskMove`. May import: `./assistantApproveCore`, `./assistantTaskState`, `./taskStores`.
  Must not import: `react`, `@/lib/server/`.
- `src/lib/admin/assistantTaskQuestions.ts` (new, slice 6): `TASK_QUESTIONS`, called by `answerFamily` for the kind `task-question`. May import:
  `./taskOverview`, `./taskDue`, `./calendar` (`formatDay`), `./assistantTarget`, `./assistantTaskState`, `./assistantText`. Must not import: `react`, `@/lib/server/`, any client store.
- `src/app/components/admin/AssistantMoveCard.tsx` (new, slice 6): `taskMoveSpec`, a `ChangeCardSpec` built from `AssistantCardParts.tsx`. May
  import: `./AssistantCardParts`, `@/lib/admin/assistantMove`, `@/lib/admin/assistantMoveApprove`. Must not import: a client store, `@/lib/server/`.
- `src/app/components/admin/AssistantCardParts.tsx` (changed): the only component that shows a mark. `markOf(marks, key)` gives the `worked` prop of
  `Line`, `Changed` and a `Rows` row, beside `suggested`. `ChangeCard` takes `marks` itself, shows the `entry` mark under the title and every `unbacked`
  entry as a `Problem`, and turns Approve off while there is one, so no card file can forget it. Must not import: `@/lib/server/`.
- `src/lib/server/answer.ts` (changed): the instruction text. The wording rules and the drafting rules are each one constant, said once
  for every kind; the sentences "exactly as typed", "never suggest" and "moving a task" that become false are removed. Must not import: any module that reads or holds stored data.

## Finding an entry

`findTarget` (`assistantReader.ts`) is extended in place. Order: an exact name (capitals, repeated blanks and punctuation ignored), then strong
matches, then weak ones. One exact or one strong match is the entry. Several matches, or only weak ones, are a question, even when it
lists one entry. "Found" says whether the name was exact, which decides the mark. `FindOptions` (`containsOnly`, `blankFindsNothing`) and
`SectionRules.findOptions` are removed: the same rule holds everywhere and a blank or non-naming target finds nothing.

These call `locateTarget` in place of their own search: `findEntry` of the list sections, `assistantEdit.ts` (task, sprint and link titles, tags),
`assistantPosts.ts` (title or address), `assistantNotes.ts` (note and main topic), `assistantProfile.ts` (social link labels), `removeNames` and
`resolveNamedItem` of the section kit (tools, tech names, a subscription's tag), and `matchSource` (card or Cash, used by the spending amount, the
repayment, the card question and, from now on, the payment of a subscription, where `matchPayer` keeps Cash and Not set).

When nothing matches, `locateTarget` answers `none` and each caller keeps its own existing words, so none of them needs a second search:
`sourceQuestion` (a card or Cash), the main-topic question of a note, the unmatched tag of a subscription (`unknownTagMessage` on its
row), the payment question and, in slice 6, "found no column" with the columns listed. Every other caller uses `notFoundText`.

A which-one question always has the reason `ambiguous` and offers its labels as candidates, resolvers included, so the
server reads the answer itself and the model never needs a stored title. `ResolveResult` allows that reason for this.
`PickState` keeps a queue of picks: when one message needs two answers (which task, then which column), the earlier
answers are read again from the turns that carry the same model reply. `resolvePick` also takes a loosely typed answer, "yes" when one
entry was listed, and "no", which gives the not-found reply.

## Drafting

`checkDraftedText({ texts, listItems, names, given, backing, ownerWords })` answers `{ worked, unbacked, lines }`.

- A figure is backed when it is typed or when a number phrase gives it ("three" gives 3, "by half" gives 50%); the second is
  marked. List numbers, step numbers and headings are not figures. A link is backed only by an exact copy.
- A name is checked from two sides: every item of the envelope's `names`, and words in the text that look like a name. The second check
  runs only when the owner gave points, so a request with only a topic gives what it gives today. A list item of a tools or tech field is always checked as a name.
- `backing` is the stored text of the same entry, as the prose check allows today, and for a task the board's own tag and column names.
- A point of `given`, or a line of a pasted list, that no word or figure of the draft, of the facts or of `leftOut` covers is
  named in `lines`. The existing `leftOut` note stays for details an entry cannot hold; a task gets the same key.
- A `leftOut`, `given` or `alsoAsked` item that is not the owner's words is dropped, never a refusal.

Each section says which of its keys are `drafted` in its fact kinds, so a later section gets the check by declaring its fields. The
second copies of the prose check (`prose` in `assistantProfile.ts`, `proseTyped` in `assistantPosts.ts`, `proseTyped`, `figuresTyped` and `newTextTyped` in
`assistantNotes.ts`, `proseSafe` in `assistantListFields.ts`) are removed by the slice that moves the section to `checkDraftedText`. Until then they stay.

The owner settles an unbacked fact in the chat; the corrected reply is an ordinary follow-up that replaces the open card.

## Long messages and replies

- `ASSISTANT_INSTRUCTION_LIMIT` is 8,000 characters. The text box loses `maxLength`, which cut a paste without saying so; the chat
  refuses a longer text with one line and keeps it in the box. The server refuses it as `invalid`, as today.
- The reply limit is 4,096 tokens, the wait for the service 45 seconds (`ASSISTANT_REPLY_MS`), the browser's wait 55 seconds (`ASSISTANT_CLIENT_MS`),
  both constants of `assistantThread.ts`; the route sets `maxDuration = 60`. Ask, Study and Summary keep their limits.
- `TURN_MAX_BYTES` is 32,000. A response header cannot hold that, so `packTurn` and `unpackTurn` of `assistantThread.ts` keep the header for
  a turn of at most 9,000 bytes (today's case, same JSON body) and otherwise put it in the body key `turn`. The route and the client call only these two.
- A reply the service stopped for length, or one over `TURN_MAX_BYTES`, is the failure `cut-off` of the assistant's own result type, answered
  as a message with the new reason `too-long` and no turn. The other answer functions still report it as they do today.
- The assistant's stand-in reads the existing `stop-reason` marker.

## Follow-ups after Approve

- The browser keeps one `ApprovedRef` in a ref of `AssistantChat.tsx`. It has two shapes: `{ kind: "entry", section, id }` for anything
  with an id (a task, a post, a note, an entry of a list section) and `{ kind: "record", added? }` for what has none (the profile, the
  income, a month's spending). `Outcome` of `AssistantCardParts.tsx` gains `approved`, and **every** card's `approve` returns one of the
  two, the entry cards from the id they already have (the `id` of an add, the entry id of a change or delete). A change saved without
  all its parts sets it; a failed save does not. Showing another proposal clears it, and rejecting one does not bring it back.
- While either shape is set the earlier turns are kept and sent, as for an open card, and the request body carries the optional key `approved`. Our
  server reads it; `answer.ts` is never handed it, and the model is told only that the last proposal was approved.
- The model names that entry with `APPROVED_TARGET` ("it"). `locateTarget` finds the record by id in the fresh read. No reference, a `record`, or one of another section,
  is the question which entry is meant; an id that is gone is "no longer there". The mark is not shown, because nothing was worked out from a name.
- After a `record` the kept turns do the work. The income and a month's spending have no entry to find, so the model sends the same kind
  in full from the turns ("make it 5500", "make that 1300"); the profile is the one record there is. For its about text `added` holds
  the paragraphs just added, and the new `set` key `rewordAbout` replaces them, so "make it
  more formal" does not add a second paragraph.
- `alsoAsked` becomes one sentence in `lines` for every kind. The existing `more` flag of a task gives the same sentence.

## Moving and asking about tasks

- The kind `move` holds the task's name, `to` (`done`, `start` or null) and the column as typed. `buildMove` uses the marked done column for `done`, and for
  `start` the columns that are neither the first nor the done one: one is proposed, several or none is a which-one question. A named column goes through `locateTarget`.
- The reply kind `move` shows the full title and both columns, and says when finishing makes the next copy or when a finish date goes. `BoardData` gains `doneColumnId`
  and `copyPending` (the ids of the tasks whose next copy is still to be made), read in `readBoard` by two new reads that write nothing:
  - `peek()` of `createTaskDoneColumnService` answers the marked column or, while the board's starting mark is not applied yet, the
    column that mark would take. Unlike `get()` it never applies the mark and never gives a finish date.
  - `pendingCopies()` of `createTaskRepeatService` answers the ids of the tasks with a period and no copy yet. `list()`, the reply of
    the repeats route and the browser's repeats store stay as they are.
- Approve reads the tasks, columns and done column again, through the board's own routes (this is after the owner's Approve, so the
  starting mark may be applied here). The task, its column, the target column or the done column differing from the card is the outcome `stale`. Otherwise it makes one `moveStore.move` to the bottom of the column.
- `TASK_QUESTIONS: { [Q in TaskQuestionKind]: … }` has `overdue`, `due-today`, `due-this-week`, `in-progress`, `in-column` and `task-due`. The first four come from
  `summariseMyTasks` and `dueState`, called as `loadMyTasks.ts` calls them, so they cannot differ from the My tasks card.
- When the board cannot be read, the task summary of the request is left empty and the message is still sent, so a question gets "Your tasks
  could not be loaded."; any other kind of reply then gives today's unavailable message.
- `listText` moves from `assistantAnswers.ts` to `assistantText.ts` with its limit as a parameter. Task answers use the larger `ANSWER_TEXT_LIMIT`
  (20,000), which the client's message guard also reads, so every matching task is listed.

## Loads and failures

The chat loads nothing when it opens. Its one failure state is today's "not available" line; the unsent text goes back into an
empty box, so the owner tries again without retyping. One send runs at a time, so no older reply can overtake a newer one. Every
record is read fresh for each message, and a failed read is never shown as an empty list or a zero.

## Shared helpers

- `readNumber`, `numberPhrases` in `src/lib/admin/assistantNumbers.ts`: figures said in words. Used by: `assistant-works-out-values-from-wording`, `assistant-drafts-experience-from-points`, `assistant-drafts-entries-from-points`.
- `dayOfWords`, `resolveWeekday` in `src/lib/admin/assistantDay.ts`: a Singapore day from the owner's words. Used by: `assistant-works-out-values-from-wording`, `assistant-drafts-entries-from-points`.
- `monthOfWords` in `src/lib/admin/assistantMonth.ts`: a month from the owner's words. Used by: `assistant-works-out-values-from-wording`, `assistant-drafts-experience-from-points`.
- `wordFit`, `phraseFit`, `backsName` in `src/lib/admin/assistantWordFit.ts`: whether typed words fit stored or expanded ones. Used by: `assistant-works-out-values-from-wording`, `assistant-finds-loosely-named-entries`, `assistant-drafts-experience-from-points`, `assistant-drafts-entries-from-points`.
- `readFacts`, `isReplyMarks`, `workedText` in `src/lib/admin/assistantWorkedOut.ts`: the one rule for a value, and the marks. Used by: `assistant-works-out-values-from-wording`, `assistant-finds-loosely-named-entries`, `assistant-drafts-experience-from-points`, `assistant-drafts-entries-from-points`, `assistant-follows-up-after-approve`, `assistant-moves-and-answers-tasks`.
- `factQuestion` in `src/lib/admin/assistantQuestion.ts`: the one question about missing and unread facts. Used by: `assistant-works-out-values-from-wording`, `assistant-drafts-experience-from-points`, `assistant-drafts-entries-from-points`.
- `locateTarget` in `src/lib/admin/assistantTarget.ts`: from typed words to one stored record or a question. Used by: `assistant-finds-loosely-named-entries`, `assistant-follows-up-after-approve`, `assistant-moves-and-answers-tasks`.
- `checkDraftedText` in `src/lib/admin/assistantDraft.ts`: backed, unbacked and unused parts of a draft. Used by: `assistant-drafts-experience-from-points`, `assistant-drafts-entries-from-points`, `assistant-follows-up-after-approve`.
- `packTurn`, `unpackTurn` in `src/lib/admin/assistantThread.ts`: how the model's own reply text reaches the browser. Used by: `assistant-drafts-experience-from-points`, `assistant-drafts-entries-from-points`.
- `markOf` and the `marks` prop of `ChangeCard` in `src/app/components/admin/AssistantCardParts.tsx`: the only look of the marks. Used by: `assistant-works-out-values-from-wording`, `assistant-finds-loosely-named-entries`, `assistant-drafts-experience-from-points`, `assistant-drafts-entries-from-points`, `assistant-moves-and-answers-tasks`.
- `ApprovedRef`, `APPROVED_TARGET` in `src/lib/admin/assistantApproved.ts`: the entry "it" means. Used by: `assistant-follows-up-after-approve`, `assistant-moves-and-answers-tasks`.
- `listText` in `src/lib/admin/assistantText.ts`: a list cut after whole items. Used by: `assistant-moves-and-answers-tasks`.

## Extension points

- Fact kinds: `src/lib/admin/assistantWorkedOut.ts`. A slice extends it by giving each field its kind where the field is declared (`SectionField.fact`, or `ReplyFamily.facts` with `FactsOf`; a missing one is a compile error), or by adding a kind with its reader to `FACT_READERS`. Used by: `assistant-works-out-values-from-wording`, `assistant-drafts-experience-from-points`, `assistant-drafts-entries-from-points`, `assistant-follows-up-after-approve`, `assistant-moves-and-answers-tasks`.
- Reply marks: `src/lib/admin/assistantWorkedOut.ts`. A slice extends it by adding an optional key to `ReplyMarks` and its guard; `ChangeCard` shows it for every kind. Used by: `assistant-works-out-values-from-wording`, `assistant-finds-loosely-named-entries`, `assistant-drafts-experience-from-points`, `assistant-follows-up-after-approve`.
- Model reply envelope: `src/lib/admin/assistantParse.ts`. A slice extends it by adding an optional key that is read once for every kind. Used by: `assistant-works-out-values-from-wording`, `assistant-drafts-experience-from-points`, `assistant-follows-up-after-approve`.
- Entry look-up: `src/lib/admin/assistantTarget.ts`. A slice extends it by calling `locateTarget` with the names and the label of its records. Used by: `assistant-finds-loosely-named-entries`, `assistant-follows-up-after-approve`, `assistant-moves-and-answers-tasks`.
- Approved reference: `src/lib/admin/assistantApproved.ts`. A slice extends it by returning `approved` from its card's `approve`. Used by: `assistant-follows-up-after-approve`, `assistant-moves-and-answers-tasks`.
- Task questions: `src/lib/admin/assistantTaskQuestions.ts`. A slice extends it by adding a kind to `TaskQuestionKind` and its entry to `TASK_QUESTIONS`. Used by: `assistant-moves-and-answers-tasks`.
- Suggestion fields (existing): `src/lib/admin/assistantSuggest.ts`. A slice extends it by changing a field's policy in `SUGGEST_FIELDS`. Used by: `assistant-works-out-values-from-wording`, `assistant-drafts-experience-from-points`, `assistant-drafts-entries-from-points`.
- Message reasons (existing): `src/lib/admin/assistant.ts`. A slice extends it by adding a reason to `MESSAGE_REASONS`. Used by: `assistant-drafts-entries-from-points`.
- Reply kinds of the browser (existing): `src/lib/admin/assistantClient.ts`. A slice extends it by adding the kind to `AssistantClientReply` and `REPLY_CHECKS`. Used by: `assistant-moves-and-answers-tasks`.

## Boundaries

- B1: Each of `assistantNumbers.ts`, `assistantDay.ts`, `assistantWordFit.ts`, `assistantWorkedOut.ts`, `assistantTarget.ts`, `assistantDraft.ts`, `assistantApproved.ts`, `assistantMove.ts` and `assistantTaskQuestions.ts` in `src/lib/admin/`, when it exists, imports no `server-only`, no `react`, nothing from `@/lib/server/` and no module whose name ends in `Client`, and holds no `fetch(`, `process.env` or `console.`.
- B2: The names `readNumber`, `dayOfWords`, `monthOfWords`, `wordFit`, `backsName`, `readFacts`, `FACT_READERS`, `isReplyMarks`, `factQuestion`, `locateTarget`, `findTarget`, `checkDraftedText`, `packTurn`, `unpackTurn`, `APPROVED_TARGET`, `buildMove`, `approveTaskMove` and `TASK_QUESTIONS` are each exported by at most one file under `src/`, the home this design gives it.
- B3: The text `Worked out from` appears in no file under `src/` other than `src/lib/admin/assistantWorkedOut.ts`.
- B4: Once `src/lib/admin/assistantTarget.ts` exists, no file under `src/` other than `assistantText.ts` and `assistantWorkedOut.ts` in `src/lib/admin/` contains the names `typedChecks`, `typedInLenient`, `typedExactly`, `numberTokens`, `CURRENT_WORDS` or `FieldRole`.
- B5: Once `src/lib/admin/assistantDraft.ts` exists, no file under `src/` other than `assistantReader.ts` and `assistantTarget.ts` in `src/lib/admin/` contains the name `findTarget`, and no file under `src/` contains `containsOnly` or `blankFindsNothing`.
- B6: `src/lib/server/answer.ts` imports none of `assistantApproved`, `assistantTarget`, `assistantTaskState`, `assistantMove`, `assistantTaskQuestions`, `assistantMoneyData` and `assistantBoard`.
- B7: Among the files under `src/` whose name starts with `assistant` or `Assistant`, only `src/lib/admin/assistantMoveApprove.ts` contains `moveStore`, `taskMoveClient` or `/api/admin/tasks/move/`.
- B8: `src/lib/admin/assistantTaskQuestions.ts`, when it exists, imports `summariseMyTasks` from the `taskOverview` module and `dueState` from the `taskDue` module, and contains neither `shiftDay` nor `weekEnd`.
- B9: The folder `src/app/api/admin/assistant/` holds only `route.ts`, and no file name in `supabase/migrations/` contains `assistant`, `wording` or `draft`.
- B10: No file under `src/app/components/` other than `AssistantCardParts.tsx` imports `workedText`.
- B11: No file under `src/` that this design lists under an `Adds:` contains `spending`, `repayment` or `subscriptionTag` in any letter case.
- B12: `src/lib/server/assistantBoard.ts` contains no `.get(`, so it never calls the done-column read that applies the starting mark.

## Slices

B4 and B5 each wait for a file of the next slice, because the gate runs these rules after every task and a slice moves its
sections over task by task. The older specs listed under `Changes:` are those that hold a refusal, a text or a limit that becomes false. Only
those assertions change (B11 keeps true the older specs that list which files may name a section, so none of them needs widening); nothing invented and nothing saved before Approve stays checked in each of them.

### assistant-works-out-values-from-wording
Adds:
- `src/lib/admin/assistantNumbers.ts`
- `src/lib/admin/assistantDay.ts`
- `src/lib/admin/assistantWordFit.ts`
- `src/lib/admin/assistantWorkedOut.ts`
- `e2e/assistant-works-out-values-from-wording.spec.ts`
Changes:
- `src/lib/admin/assistantParse.ts`
- `src/lib/admin/assistantMonth.ts`
- `src/lib/admin/assistantText.ts`
- `src/lib/admin/assistantReader.ts`
- `src/lib/admin/assistantSuggest.ts`
- `src/lib/admin/assistantQuestion.ts`
- `src/lib/admin/assistantFamily.ts`
- `src/lib/admin/assistant.ts`
- `src/lib/admin/assistantEdit.ts`
- `src/lib/admin/assistantTaskWire.ts`
- `src/lib/admin/assistantLists.ts`
- `src/lib/admin/assistantListFields.ts`
- `src/lib/admin/assistantListKinds.ts`
- `src/lib/admin/assistantListSections.ts`
- `src/lib/admin/assistantSectionKit.ts`
- `src/lib/admin/assistantSectionCertifications.ts`
- `src/lib/admin/assistantSectionExperience.ts`
- `src/lib/admin/assistantSectionProjects.ts`
- `src/lib/admin/assistantSectionTechStack.ts`
- `src/lib/admin/assistantSectionSubscriptions.ts`
- `src/lib/admin/assistantSectionSubscriptionTags.ts`
- `src/lib/admin/assistantSectionSpendingCards.ts`
- `src/lib/admin/assistantSectionSpendingOffsets.ts`
- `src/lib/admin/assistantSubscriptionTag.ts`
- `src/lib/admin/assistantMoney.ts`
- `src/lib/admin/assistantAnswers.ts`
- `src/lib/admin/assistantProfile.ts`
- `src/lib/admin/assistantPosts.ts`
- `src/lib/admin/assistantNotes.ts`
- `src/lib/admin/assistantClient.ts`
- `src/lib/server/answer.ts`
- `src/lib/server/assistantStore.ts`
- `src/app/components/admin/AssistantChat.tsx`
- `src/app/components/admin/AssistantCardParts.tsx`
- `src/app/components/admin/AssistantChangeCards.tsx`
- `src/app/components/admin/AssistantListCards.tsx`
- `src/app/components/admin/AssistantMoneyCards.tsx`
- `src/app/components/admin/AssistantNoteCards.tsx`
- `src/app/components/admin/AssistantPostCards.tsx`
- `src/app/components/admin/AssistantProfileCard.tsx`
- `src/app/components/admin/panel.module.css`
- `e2e/assistant-adds-task.spec.ts`
- `e2e/assistant-edits-and-deletes-tasks.spec.ts`
- `e2e/assistant-manages-certifications.spec.ts`
- `e2e/assistant-manages-other-lists.spec.ts`
- `e2e/assistant-edits-profile.spec.ts`
- `e2e/assistant-drafts-blog-posts.spec.ts`
- `e2e/assistant-writes-study-notes.spec.ts`
- `e2e/assistant-manages-subscriptions.spec.ts`
- `e2e/assistant-manages-subscription-tags.spec.ts`
- `e2e/assistant-manages-spending-cards.spec.ts`
- `e2e/assistant-records-income-and-spending.spec.ts`
- `e2e/assistant-sets-subscription-payment.spec.ts`
- `e2e/assistant-manages-friend-repayments.spec.ts`
- `e2e/assistant-answers-subscription-questions.spec.ts`
- `e2e/assistant-names-main-topic.spec.ts`
- `e2e/assistant-suggest-typed-values.spec.ts`
- `e2e/assistant-suggests-list-fields.spec.ts`
- `e2e/assistant-suggests-profile-and-post-fields.spec.ts`
- `e2e/assistant-suggests-note-and-subscription-fields.spec.ts`
- `e2e/assistant-fills-missing-fields-acceptance.spec.ts`
- `e2e/assistant-manages-all-subscriptions-acceptance.spec.ts`
- `e2e/overview-assistant-acceptance.spec.ts`
- `docs/requirements/overview-assistant-intent.md`
- `docs/requirements/assistant-fills-missing-fields-intent.md`
- `docs/requirements/assistant-manages-all-subscriptions-intent.md`
- `CLAUDE.md`
- `Reference.md`
- `docs/features/OVERVIEW.md`
Uses: the envelope key `from`, `readFacts`, `SectionField.fact`, `ReplyFamily.facts`, `FactsOf`, `TASK_FACTS`, `factQuestion`, `ReplyMarks`, `markOf`; existing `suggestedKeys`, `missingFacts`, `monthOfWords`, `currentSpendingMonth`, `checkMoneyAmount` through each section's own check, `SUBSCRIPTION_QUESTIONS` unchanged. Experience `start` and `end` take the owner's words as spending months do (`SectionField` gains an optional row key for `start` and `startMonth`). Only the value checks move; the search for an entry stays as it is until the next slice.

### assistant-finds-loosely-named-entries
Adds:
- `src/lib/admin/assistantTarget.ts`
- `e2e/assistant-finds-loosely-named-entries.spec.ts`
Changes:
- `src/lib/admin/assistantWordFit.ts`
- `src/lib/admin/assistantWorkedOut.ts`
- `src/lib/admin/assistantReader.ts`
- `src/lib/admin/assistantText.ts`
- `src/lib/admin/assistantQuestion.ts`
- `src/lib/admin/assistantFamily.ts`
- `src/lib/admin/assistantEdit.ts`
- `src/lib/admin/assistantLists.ts`
- `src/lib/admin/assistantListFields.ts`
- `src/lib/admin/assistantSectionKit.ts`
- `src/lib/admin/assistantSectionExperience.ts`
- `src/lib/admin/assistantSectionProjects.ts`
- `src/lib/admin/assistantSectionTechStack.ts`
- `src/lib/admin/assistantSectionSubscriptions.ts`
- `src/lib/admin/assistantSectionSubscriptionTags.ts`
- `src/lib/admin/assistantSectionSpendingCards.ts`
- `src/lib/admin/assistantSectionSpendingOffsets.ts`
- `src/lib/admin/assistantSubscriptionTag.ts`
- `src/lib/admin/assistantSubscriptionPayment.ts`
- `src/lib/admin/assistantMoneySource.ts`
- `src/lib/admin/assistantMoney.ts`
- `src/lib/admin/assistantAnswers.ts`
- `src/lib/admin/assistantProfile.ts`
- `src/lib/admin/assistantPosts.ts`
- `src/lib/admin/assistantNotes.ts`
- `src/lib/server/answer.ts`
- `src/lib/server/assistantStore.ts`
- `src/app/components/admin/AssistantCardParts.tsx`
- `src/app/components/admin/AssistantChangeCards.tsx`
- `src/app/components/admin/AssistantListCards.tsx`
- `src/app/components/admin/AssistantMoneyCards.tsx`
- `src/app/components/admin/AssistantNoteCards.tsx`
- `src/app/components/admin/AssistantPostCards.tsx`
- `e2e/assistant-asks-when-unsure.spec.ts`
- `e2e/assistant-edits-and-deletes-tasks.spec.ts`
- `e2e/assistant-manages-certifications.spec.ts`
- `e2e/assistant-manages-other-lists.spec.ts`
- `e2e/assistant-drafts-blog-posts.spec.ts`
- `e2e/assistant-writes-study-notes.spec.ts`
- `e2e/assistant-manages-subscriptions.spec.ts`
- `e2e/assistant-manages-subscription-tags.spec.ts`
- `e2e/assistant-manages-spending-cards.spec.ts`
- `e2e/assistant-manages-friend-repayments.spec.ts`
- `e2e/assistant-records-income-and-spending.spec.ts`
- `e2e/assistant-sets-subscription-payment.spec.ts`
- `e2e/assistant-answers-subscription-questions.spec.ts`
- `e2e/assistant-names-main-topic.spec.ts`
- `e2e/assistant-fills-missing-fields-acceptance.spec.ts`
- `e2e/assistant-manages-all-subscriptions-acceptance.spec.ts`
- `e2e/overview-assistant-acceptance.spec.ts`
- `CLAUDE.md`
- `Reference.md`
Uses: `locateTarget` over the extended `findTarget`, `phraseFit`, the `entry` key of `ReplyMarks`, existing `pickFrom`, `resolvePick`, `which`, `notFoundText`, `disambiguate`, `matchSource`, `sourceQuestion`. No section writes its own search or its own which-one text.

### assistant-drafts-experience-from-points
Adds:
- `src/lib/admin/assistantDraft.ts`
- `e2e/assistant-drafts-experience-from-points.spec.ts`
Changes:
- `src/lib/admin/assistant.ts`
- `src/lib/admin/assistantThread.ts`
- `src/lib/admin/assistantParse.ts`
- `src/lib/admin/assistantNumbers.ts`
- `src/lib/admin/assistantMonth.ts`
- `src/lib/admin/assistantWordFit.ts`
- `src/lib/admin/assistantWorkedOut.ts`
- `src/lib/admin/assistantSuggest.ts`
- `src/lib/admin/assistantQuestion.ts`
- `src/lib/admin/assistantLists.ts`
- `src/lib/admin/assistantListFields.ts`
- `src/lib/admin/assistantSectionKit.ts`
- `src/lib/admin/assistantSectionExperience.ts`
- `src/lib/admin/assistantClient.ts`
- `src/lib/server/answer.ts`
- `src/lib/server/assistantStore.ts`
- `src/app/api/admin/assistant/route.ts`
- `src/app/components/admin/AssistantChat.tsx`
- `src/app/components/admin/AssistantCardParts.tsx`
- `src/app/components/admin/AssistantListCards.tsx`
- `src/app/components/admin/panel.module.css`
- `e2e/assistant-adds-task.spec.ts`
- `e2e/assistant-chat-follow-ups.spec.ts`
- `e2e/assistant-manages-other-lists.spec.ts`
- `e2e/assistant-suggests-list-fields.spec.ts`
- `e2e/assistant-fills-missing-fields-acceptance.spec.ts`
- `CLAUDE.md`
- `Reference.md`
Uses: `checkDraftedText`, the envelope keys `given` and `names`, `unbacked` and `lines` of `ReplyMarks`, `factQuestion`, `monthOfWords`, `packTurn`, `unpackTurn`. `SUGGEST_FIELDS.experience.end` becomes a needed fact that `askAmong` leaves out when an end month or a current job is known, so the one question also asks for it. The existing checks of `checkExperience` keep their words for a month in the future.

### assistant-drafts-entries-from-points
Adds:
- `e2e/assistant-drafts-entries-from-points.spec.ts`
Changes:
- `src/lib/admin/assistant.ts`
- `src/lib/admin/assistantDraft.ts`
- `src/lib/admin/assistantWorkedOut.ts`
- `src/lib/admin/assistantSuggest.ts`
- `src/lib/admin/assistantQuestion.ts`
- `src/lib/admin/assistantThread.ts`
- `src/lib/admin/assistantEdit.ts`
- `src/lib/admin/assistantTaskState.ts`
- `src/lib/admin/assistantTaskWire.ts`
- `src/lib/admin/assistantLists.ts`
- `src/lib/admin/assistantListFields.ts`
- `src/lib/admin/assistantSectionProjects.ts`
- `src/lib/admin/assistantSectionTechStack.ts`
- `src/lib/admin/assistantProfile.ts`
- `src/lib/admin/assistantPosts.ts`
- `src/lib/admin/assistantNotes.ts`
- `src/lib/admin/assistantClient.ts`
- `src/lib/server/answer.ts`
- `src/lib/server/assistantStore.ts`
- `src/app/api/admin/assistant/route.ts`
- `src/app/components/admin/AssistantChangeCards.tsx`
- `src/app/components/admin/AssistantNoteCards.tsx`
- `src/app/components/admin/AssistantPostCards.tsx`
- `src/app/components/admin/AssistantProfileCard.tsx`
- `src/app/components/admin/panel.module.css`
- `e2e/assistant-chat-follow-ups.spec.ts`
- `e2e/assistant-manages-other-lists.spec.ts`
- `e2e/assistant-edits-profile.spec.ts`
- `e2e/assistant-drafts-blog-posts.spec.ts`
- `e2e/assistant-writes-study-notes.spec.ts`
- `e2e/assistant-suggests-task-fields.spec.ts`
- `e2e/assistant-suggests-list-fields.spec.ts`
- `e2e/assistant-suggests-profile-and-post-fields.spec.ts`
- `e2e/assistant-suggests-note-and-subscription-fields.spec.ts`
- `e2e/assistant-fills-missing-fields-acceptance.spec.ts`
- `e2e/overview-assistant-acceptance.spec.ts`
- `docs/requirements/assistant-fills-missing-fields-intent.md`
- `CLAUDE.md`
- `Reference.md`
Uses: `checkDraftedText`, `factQuestion`, `MESSAGE_REASONS` (`too-long`), the `cut-off` result. In `SUGGEST_FIELDS` a project's `tech` becomes a fact and a category's `tools` a needed fact. A change of a saved post takes `body`, only as pasted or drafted from pasted points, and its card shows that row. A task reply with points and no day in the owner's words loses its suggested due day. No drafting rule is written in a section file.

### assistant-follows-up-after-approve
Adds:
- `src/lib/admin/assistantApproved.ts`
- `e2e/assistant-follows-up-after-approve.spec.ts`
Changes:
- `src/lib/admin/assistant.ts`
- `src/lib/admin/assistantParse.ts`
- `src/lib/admin/assistantThread.ts`
- `src/lib/admin/assistantFamily.ts`
- `src/lib/admin/assistantTarget.ts`
- `src/lib/admin/assistantWorkedOut.ts`
- `src/lib/admin/assistantEdit.ts`
- `src/lib/admin/assistantLists.ts`
- `src/lib/admin/assistantPosts.ts`
- `src/lib/admin/assistantNotes.ts`
- `src/lib/admin/assistantProfile.ts`
- `src/lib/admin/assistantClient.ts`
- `src/lib/server/answer.ts`
- `src/lib/server/assistantStore.ts`
- `src/app/components/admin/AssistantChat.tsx`
- `src/app/components/admin/AssistantCardParts.tsx`
- `src/app/components/admin/AssistantChangeCards.tsx`
- `src/app/components/admin/AssistantListCards.tsx`
- `src/app/components/admin/AssistantNoteCards.tsx`
- `src/app/components/admin/AssistantPostCards.tsx`
- `src/app/components/admin/AssistantProfileCard.tsx`
- `src/app/components/admin/AssistantMoneyCards.tsx`
- `e2e/assistant-adds-task.spec.ts`
- `e2e/assistant-chat-follow-ups.spec.ts`
- `e2e/assistant-asks-when-unsure.spec.ts`
- `e2e/assistant-fills-missing-fields-acceptance.spec.ts`
- `docs/requirements/assistant-fills-missing-fields-intent.md`
- `CLAUDE.md`
- `Reference.md`
Uses: `ApprovedRef`, `locateTarget`, `lines` of `ReplyMarks`, the envelope key `alsoAsked`, existing `keepTurns` and `changeOutcome`.

### assistant-moves-and-answers-tasks
Adds:
- `src/lib/admin/assistantMove.ts`
- `src/lib/admin/assistantMoveApprove.ts`
- `src/lib/admin/assistantTaskQuestions.ts`
- `src/app/components/admin/AssistantMoveCard.tsx`
- `e2e/assistant-moves-and-answers-tasks.spec.ts`
Changes:
- `src/lib/admin/assistant.ts`
- `src/lib/admin/assistantEdit.ts`
- `src/lib/admin/assistantEditApprove.ts`
- `src/lib/admin/assistantTaskState.ts`
- `src/lib/admin/assistantTaskWire.ts`
- `src/lib/admin/assistantAnswers.ts`
- `src/lib/admin/assistantText.ts`
- `src/lib/admin/assistantClient.ts`
- `src/lib/server/answer.ts`
- `src/lib/server/assistantStore.ts`
- `src/lib/server/assistantBoard.ts`
- `src/lib/server/taskDoneColumnStore.ts`
- `src/lib/server/taskRepeatStore.ts`
- `src/lib/server/taskSql.ts`
- `src/app/components/admin/AssistantChat.tsx`
- `e2e/assistant-adds-task.spec.ts`
- `e2e/assistant-edits-and-deletes-tasks.spec.ts`
- `e2e/assistant-suggests-task-fields.spec.ts`
- `e2e/mark-a-done-column.spec.ts`
- `e2e/overview-assistant-acceptance.spec.ts`
- `CLAUDE.md`
- `Reference.md`
Uses: `locateTarget` for tasks and columns, the queue of picks, `ApprovedRef`, `editFamily`, `answerFamily`, existing `summariseMyTasks`, `dueState`, `MY_TASKS_TEXTS.failed`, `columnsStore`, `doneStore`, `tasksStore` and `moveStore` of `taskStores.ts`, the new `peek()` and `pendingCopies()`, `goneOn` and `changeOutcome`. The move itself, the finish date and the next copy stay in the existing move route.

## Decisions

- [auto] The model quotes the words each value came from and the site verifies them; the site also searches the words itself when a quote is missing.
- [auto] A name the site cannot back falls back to the owner's own words, so an odd short form is saved as typed instead of being refused.
- [auto] "Capitals, spacing and punctuation are ignored" means repeated blanks. Words typed apart ("front end") that are one word in the stored name are a strong match with a mark, as the scenario of slice 2 shows.
- [auto] An exact name goes straight to its entry in a subscription delete too, which asked until now; intent §2.4 wants the same rule in every section.
- [auto] A certification holds no year field and none is added. "Change its year to 2025" changes the year inside its name.
- [auto] The limits: 8,000 characters in, 4,096 tokens out, 45 seconds for the service, 32,000 bytes for one earlier reply.
- [auto] A name check by the look of a word can miss a plain word at the start of a sentence; the envelope's `names` covers that, and the text stays marked "Suggested".
- [auto] The assistant reads the done column with a read that never applies the board's starting mark, and until that mark is applied takes the column it would mark ("Done"), so the request itself writes nothing.
- [auto] Each field's fact kind sits beside the field (the section descriptor or the reply family) and not in a separate table, so a later section cannot miss the rule.
- [auto] After the profile, the income or a month's spending is approved there is no entry id to keep; the chat remembers only that one was approved, and keeps its turns.
