# Design: assistant-fills-missing-fields

Status: reviewed
Intent: docs/requirements/assistant-fills-missing-fields-intent.md
Decomposition: docs/requirements/assistant-fills-missing-fields.md

The goal teaches the existing Overview assistant three things. It can hold a short conversation about one open
proposal. It can ask one short question. It can fill in judgement fields as marked suggestions. It adds no route,
table, setting, dependency or outside service. All six slices extend the same pipeline, and every step already has
one home:

```
AssistantChat.tsx --(instruction + earlier turns)--> assistantClient.ts --POST /api/admin/assistant/-->
route.ts (owner check first) --> assistantStore.ts --(turns, tag names, date, task summary)--> answer.ts --> Anthropic
assistantStore.ts --(model reply)--> ASSISTANT_FAMILIES readers --(checked reply + suggested keys)--> route.ts
route.ts --(reply body unchanged + model turn in the x-assistant-turn header)--> assistantClient.ts --> card
```

Five facts about the current code shaped this design:

- 146 exact `toEqual` checks in the nine older assistant specs pin the reply bodies. So the follow-up mechanism
  leaves every reply body as it is. The model's own reply text (the "turn") goes back to the browser in one response
  header, `x-assistant-turn` (base64url of the UTF-8 text). The old body check (`{ instruction: "a", extra: 1 }` is
  400) also stays true: the request accepts exactly `instruction`, or `instruction` and `turns`.
- The earlier turns sent to Anthropic are the owner's messages and **the model's own earlier reply texts**. They are
  never the server-built cards or question texts. Those can hold stored values: the `before` of an edit, the titles
  a which-one question names, a note's stored text after an append. A follow-up therefore carries the open proposal
  as the model wrote it, and no stored content (intent §5, story `assistant-asks-when-unsure` assumption 9, story
  `assistant-suggests-profile-and-post-fields` scenario 4).
- The which-one question already exists as the reply `{ kind: "message", reason: "ambiguous", text }`, built on the
  server from `findTarget` (`assistantReader.ts`) in all four readers that find a target. The question turn reuses
  this reply shape. A question is a `message` whose reason is in `QUESTION_REASONS` (`ambiguous`, plus the new `ask`
  for a model-written which-section question and a server-built missing-fact question). No new reply kind is
  added, so `REPLY_CHECKS` and `specOf` in the chat stay as they are.
- The readers' typed-in checks (`assistantText.ts`, `typedChecks`, `valuesTyped`, `proseSafe`) already refuse a
  name, link, month or number nobody typed. They stay the wall against invented facts. From slice 1 on they read
  **the owner's words**: every owner message of the open conversation joined. So a price given in a reply counts as
  typed.
- `tasks.updated_at` exists in the runtime schema (`taskSql.ts`), but no task read returns it. The task summary
  needs a new recent-first read on the existing task service.

## Modules

- `src/lib/admin/assistantThread.ts` (new): the conversation's wire rules, and nothing else. It holds the
  `AssistantTurn` type `{ instruction: string; reply: string }`, where `reply` is the model's reply text.
  `ASSISTANT_TURN_LIMIT = 10`. `readAssistantRequest(body)` gives `{ instruction, turns }` or null: the trimmed
  instruction by `checkInstruction`, at most 10 turns, each instruction checked by `checkInstruction`, each reply at
  most `TURN_MAX_BYTES = 9000` bytes of UTF-8, and no other key. `ownerWords(request)` joins every turn's instruction and the new one with
  newlines. `TURN_HEADER = "x-assistant-turn"`, with `encodeTurn` and `decodeTurn` (base64url of UTF-8, working in
  both Node and the browser). `turnFits(text)` is true when the text is at most `TURN_MAX_BYTES` bytes of UTF-8. So
  the header is at most 12,000 characters. That keeps all of a reply's headers under Node's default 16 KB header
  limit, which is the limit of `next start` and of the Node client that Playwright's `request` uses. `keepTurns(turns, turn)` appends a turn and keeps the 10 most recent. Client-safe. May
  import: `./assistant` (`checkInstruction`), `./wire`. Must not import: `@/lib/server/*`, `server-only`, `react`,
  `./restClient`, any reader module.
- `src/lib/admin/assistantQuestion.ts` (new): the question turn. It holds `QUESTION_REASONS`,
  `isQuestionReply(reply)` and `ASK_KIND = "ask"`. `askFamily` reads the model's `{ "kind": "ask", "text": string }`
  (a which-section question) into `{ kind: "message", reason: "ask", text }`, through `readGuarded`. `pickFrom(found,
  pick)` narrows a `Found<T>` of kind `many` to the picked item. `resolvePick(text, labels)` reads the owner's reply
  ("the second one", "2", a title, a distinguishing word) as an index, or null. `ASK_REPEAT_LIMIT = 3`. From slice
  `assistant-suggests-list-fields` on, it also holds `missingQuestion(noun, label, facts)`, the one short question
  that names every missing fact at once. Client-safe. May import: `./assistantFamily` and `./assistantParse`
  (types), `./assistantReader`, `./assistantText`, `./wire`. Must not import: `@/lib/server/*`, `server-only`,
  `react`, any other reader module.
- `src/lib/admin/assistantSuggest.ts` (new): the suggestion rules. It holds the `FieldPolicy` union, the
  `SuggestSubject` union and the `SUGGEST_FIELDS` table (see Extension points). `suggestedKeys(subject, values,
  ownerWords)` gives the keys of the values to mark. `missingFacts(subject, values)` gives the `needed-fact` keys
  that are empty. `isSuggestedKeys`, the wire guard of an optional `suggested` list, is used by `assistantClient.ts`
  and `assistantTaskWire.ts`. Client-safe. May import: `./assistantText`, `./wire`, `./assistantListSections` (the
  `ListSection` type only). Must not import: `@/lib/server/*`, `server-only`, `react`, any reader module (the readers
  import it, never the reverse).
- `src/lib/server/assistantTaskSummary.ts` (new): `readTaskSummary()` reads the `TASK_SUMMARY_LIMIT = 30` most
  recently changed tasks. Each one is its title, priority, points and tag names. The read also gives the board's
  column names and sprint names, as `TaskSummary = { tasks: { title; priority; points; tags }[]; columns: string[];
  sprints: string[] }`. It only reads. May import: `server-only`, `@/lib/server/taskStore`,
  `@/lib/server/taskTagStore`, `@/lib/server/taskColumnStore`, `@/lib/server/taskSprintStore`, `@/lib/admin/tasks`
  and `@/lib/admin/taskTags` (types and `tagKey`). Must not import: the checklist, note, time, link or repeat
  stores, `@/lib/server/assistantBoard`, `@/lib/server/answer`.
- Existing, changed: `src/lib/server/answer.ts` remains the only file that builds and sends the Anthropic request.
  `assistantFromInstruction(instruction, context)` gains `context.turns` (sent before the new user message as
  alternating user and assistant messages, the same way `messageBody` already sends Ask's earlier turns) and
  `context.summary`. The summary lines are written into the user text before the final `Instruction: …` line, so
  that line stays last. It may import types from `@/lib/admin/assistantThread` and
  `@/lib/server/assistantTaskSummary`. It must not import any store, `assistantBoard`, `database`, `noteDatabase` or
  `profile` module.
- Existing, changed: `src/lib/server/assistantStore.ts` stays the one orchestrator. Its steps: read the body with
  `readAssistantRequest`; build the `ReaderContext` with `instruction = ownerWords(request)`; from slice 2 on, try a
  pick (below); from slice 3 on, read the summary; call `answer.ts`; hand the parsed reply to the family table. It
  answers `{ result, turn }`, where `turn` is the model reply text the result came from. When `turnFits`
  is false for a model reply text, the answer is `{ kind: "unavailable" }`, the same as a failed call. So a header
  over the cap is never built and cannot fail silently. The owner sees the existing failure message, and the open
  card stays as it was. `ASSISTANT_MAX_TOKENS` is 1024 today and 1536 from slice `assistant-suggests-task-fields`.
  Either keeps an ordinary reply well under the cap: 1536 tokens of English is about 6,000 bytes. It only reads.
- Existing, changed: `src/app/api/admin/assistant/route.ts` keeps the owner check first. It answers `result` as the
  body, as today, and sets `TURN_HEADER` to `encodeTurn(turn)` on a 200 reply. It imports from `@/lib/server/` only
  `adminRoute` and `assistantStore`.
- Existing, changed: `src/lib/admin/assistantClient.ts`. `send(instruction, turns)` posts `{ instruction, turns }`
  and answers `{ reply, turn }`, reading `turn` from the header with `decodeTurn`. A missing or unreadable header on
  a 200 reply is `AssistantUnavailable`.
- Existing, changed: `src/app/components/admin/AssistantChat.tsx` holds the open conversation in React state only.
  That is the turns since the last thing opened, plus which card or question is open. Turns are sent only while a
  card is pending or a question is open. A new card closes the previously open card as `replaced`. A message that is
  not a question leaves the open card pending. A failed send keeps the owner's line and the open card as they were,
  and adds no turn.
- Existing, changed: `src/app/components/admin/AssistantCardParts.tsx` gains the `replaced` card state and a way for
  the chat to close a pending card from outside (slice 1). It also gains the one "Suggested" mark: a `suggested`
  prop on `Line` and `Changed`, shown as the word "Suggested" and never as colour alone (slice 3). Every card file
  shows the mark only through these parts.
- Existing, changed per section: the readers `src/lib/admin/assistant.ts` (task add), `assistantEdit.ts` (task
  change and delete), `assistantLists.ts` with `assistantListFields.ts` and the `assistantSection*.ts` descriptors,
  `assistantProfile.ts`, `assistantPosts.ts` and `assistantNotes.ts`. Each one calls `pickFrom` after `findTarget`
  (slice 2) and `suggestedKeys` and `missingFacts` when it builds a proposal (its section's slice). A proposal
  carries `suggested?: string[]`, which is left out when empty. The card files `AssistantChangeCards.tsx`,
  `AssistantListCards.tsx`, `AssistantProfileCard.tsx`, `AssistantPostCards.tsx` and `AssistantNoteCards.tsx` read
  it.
- Existing, changed: `src/lib/server/taskStore.ts` and `src/lib/server/taskSql.ts` gain one read-only
  `listRecent(limit)`, recent first (`order by updated_at desc, seq desc limit $1`; in the stand-in, in the order the
  stand-in records changes). `assistantTaskSummary.ts` is its only caller.

## Shared helpers

- `readAssistantRequest`, `ownerWords`, `keepTurns`, `ASSISTANT_TURN_LIMIT`, `TURN_MAX_BYTES`, `turnFits`,
  `TURN_HEADER`, `encodeTurn` and `decodeTurn` in `src/lib/admin/assistantThread.ts`. These are the one request shape, the one owner's-words rule,
  the one 10-turn cap and the one header codec. The route, the client and the chat never spell the header or the
  cap themselves. Used by: `assistant-chat-follow-ups`, `assistant-asks-when-unsure`,
  `assistant-suggests-task-fields`, `assistant-suggests-note-and-subscription-fields`.
- `QUESTION_REASONS` and `isQuestionReply` in `src/lib/admin/assistantQuestion.ts`. A question is a `message` whose
  reason is one of them. The chat opens a conversation on one, and it shows no card or button for one. Used by:
  `assistant-asks-when-unsure`, `assistant-suggests-list-fields`, `assistant-suggests-profile-and-post-fields`,
  `assistant-suggests-note-and-subscription-fields`.
- `pickFrom` and `resolvePick` in `src/lib/admin/assistantQuestion.ts`. A pick works like this. When the request
  carries turns, `assistantStore.ts` reads the last turn's `reply` (the model's earlier reply) through the family
  table again, with the entries read fresh. If the answer is an `ambiguous` question, `resolvePick(new message,
  labels)` is tried. A resolved index is passed as `ReaderContext.pick`, and that same model reply is read once
  more, so `pickFrom` settles the target. Nothing is sent to Anthropic for a resolved pick. A pick that does not
  resolve goes to the model with the turns, as any message does. Every reader that finds a target calls `pickFrom`.
  None of them reads the reply words itself. Used by: `assistant-asks-when-unsure`.
- `askFamily` in `src/lib/admin/assistantQuestion.ts`: the model's which-section question, registered in
  `ASSISTANT_FAMILIES`. Used by: `assistant-asks-when-unsure`.
- `missingQuestion` in `src/lib/admin/assistantQuestion.ts` and `missingFacts` in
  `src/lib/admin/assistantSuggest.ts`. When a fact a save needs is empty, the reader answers one `ask` question that
  names every missing fact, and no proposal. The next reply goes to the model with the turns. Used by:
  `assistant-suggests-list-fields` (an Experience start month), `assistant-suggests-profile-and-post-fields` (a
  social link's address, an email), `assistant-suggests-note-and-subscription-fields` (a note's course; a
  subscription's price, currency, renewal day and month).
- `suggestedKeys` in `src/lib/admin/assistantSuggest.ts`. This is the one rule for the mark, and it runs on the
  server. It does not trust the model to say what it guessed. A `judgement` or `worded` value is marked unless the
  owner's words contain it exactly (for a task due day, the model's raw weekday, relative day or date is compared,
  never the resolved date). A `fact` or `needed-fact` value is never marked: the existing typed-in checks already
  require it to be typed. A `rule` value is never marked. Used by: `assistant-suggests-task-fields`,
  `assistant-suggests-list-fields`, `assistant-suggests-profile-and-post-fields`,
  `assistant-suggests-note-and-subscription-fields`.
- `isSuggestedKeys` in `src/lib/admin/assistantSuggest.ts`: the browser's check of `suggested` on every proposal
  kind. Used by: `assistant-suggests-task-fields`, `assistant-suggests-list-fields`,
  `assistant-suggests-profile-and-post-fields`, `assistant-suggests-note-and-subscription-fields`.
- The "Suggested" mark (`suggested` on `Line` and `Changed`) in `src/app/components/admin/AssistantCardParts.tsx`,
  styled in `panel.module.css` with the existing tokens only. Used by: `assistant-suggests-task-fields`,
  `assistant-suggests-list-fields`, `assistant-suggests-profile-and-post-fields`,
  `assistant-suggests-note-and-subscription-fields`.
- `readTaskSummary` and `TASK_SUMMARY_LIMIT` in `src/lib/server/assistantTaskSummary.ts`. Used by:
  `assistant-suggests-task-fields`.
- Reused, unchanged in role: `findTarget`, `readGuarded`, `readGuardedAsync` and `typedChecks` in `assistantReader.ts`;
  `proseSafe` and `valuesTyped` in `assistantListFields.ts` (the wall against a figure or link nobody typed in
  suggested prose); `dueDay` and `resolveWeekday` in `assistant.ts` (the model never works out a date); `checkTagName`
  and `tagKey` in `taskTags.ts`; `ownerRefusal` in `adminRoute.ts`; each section's existing approve module (the
  saves stay the panel's own owner-only routes, so no approve file changes).

## Extension points

- Reply families (reused, older than the map): `src/lib/admin/assistantFamilies.ts`, `ASSISTANT_FAMILIES`. A slice
  extends it by adding one `ReplyFamily` whose kinds no other family claims. The server's reply type is derived from
  the list, and `ReplyKindsMatch` in `assistantStore.ts` makes a kind missing on the browser side a compile error.
  `assistant-asks-when-unsure` adds `askFamily` (kind `ask`, which answers a `message`, so the browser's kinds do
  not change). Used by: `assistant-asks-when-unsure`.
- Message reasons (reused, made one list): `MESSAGE_REASONS` in `src/lib/admin/assistant.ts`, as a `const` tuple.
  The `AssistantMessage["reason"]` union is derived from it, and the browser's `messageReply` guard in
  `assistantClient.ts` uses it in place of its own copy. A slice extends it by adding a reason there.
  `assistant-asks-when-unsure` makes the list and adds `ask`. `QUESTION_REASONS` is a typed subset of it. The
  readers' own reason unions in `assistantLists.ts`, `assistantNotes.ts` and `assistantPosts.ts` are subsets today.
  They become `Extract<MessageReason, …>` of the list. So in every reader, a reason that is not in `MESSAGE_REASONS`
  is a compile error, and the browser's guard follows the list without its own copy. Used by:
  `assistant-asks-when-unsure`.
- Suggestion fields (new): `src/lib/admin/assistantSuggest.ts`, `SUGGEST_FIELDS: { [S in SuggestSubject]:
  Record<string, FieldPolicy> }`. `FieldPolicy` is `"judgement" | "worded" | "fact" | "needed-fact" | "rule"`.
  `judgement` means the model may fill it, and it is marked unless typed exactly. `worded` means it must be typed,
  allowing for capitals and spacing, and it is marked unless typed exactly (a tidied name). `fact` means it is
  typed or left empty and never marked. `needed-fact` is the same, and when empty it is asked about by
  `missingQuestion`. `rule` means it is set by a section rule and never marked (a post's Draft status). A slice
  extends the table by adding its subjects to the `SuggestSubject` union and one entry per subject. A subject left
  out is a compile error. Each entry is written as `<subject>: {` with one `key: "policy",` per line, which B10
  reads. `assistant-suggests-task-fields` adds `task`. `assistant-suggests-list-fields` adds `experience`,
  `projects`, `tech-stack` and `certifications` (every certification key `fact`). Then
  `assistant-suggests-profile-and-post-fields` adds `profile` and `post`, and
  `assistant-suggests-note-and-subscription-fields` adds `note` and `subscriptions`. Used by:
  `assistant-suggests-task-fields`, `assistant-suggests-list-fields`, `assistant-suggests-profile-and-post-fields`,
  `assistant-suggests-note-and-subscription-fields`.
- Approval card states (reused, older than the map): `src/app/components/admin/AssistantCardParts.tsx`,
  `CARD_STATE_TEXT` (the `CardState` union is derived from it). A slice extends it by adding one state and its text.
  `assistant-chat-follow-ups` adds `replaced` ("Replaced"). A card in that state has no buttons, like every settled
  state. Used by: `assistant-chat-follow-ups`.
- List section descriptors (reused, older than the map): `src/lib/admin/assistantListSections.ts`, `SECTIONS`. A
  section's own wording and checks stay in its `assistantSection*.ts` file. The suggestion slices change only how a
  section's add reads judgement fields (prose allowed from the model, still under `proseSafe`). No slice adds a
  section. Used by: `assistant-suggests-list-fields`, `assistant-suggests-note-and-subscription-fields`.

## Boundaries

- B1: In `src/`, the texts `api.anthropic.com` and `ANTHROPIC_API_KEY` appear only in `src/lib/server/answer.ts`, and `src/lib/server/answer.ts` has no import whose path contains `Store`, `assistantBoard`, `database`, `noteDatabase` or `/profile`.
- B2: `src/lib/server/assistantTaskSummary.ts`, when it exists, contains `TASK_SUMMARY_LIMIT = 30`, imports from `@/lib/server/` only `taskStore`, `taskTagStore`, `taskColumnStore` and `taskSprintStore`, and contains none of `description`, `checklist`, `Checklist`, `taskNote`, `taskTime`, `taskLink` or `taskRepeat`.
- B3: `src/app/api/admin/assistant/` holds only `route.ts`, and in it `ownerRefusal(getPanelState)` comes before `export async function POST`, the body of `POST` starts with `const refused = await refusal();`, the file has `export const dynamic = "force-dynamic"`, it does not contain `process.env`, and it imports from `@/lib/server/` only `adminRoute` and `assistantStore`.
- B4: None of `src/app/components/admin/AssistantChat.tsx`, `src/app/components/admin/AssistantCardParts.tsx`, `src/lib/admin/assistantClient.ts`, `src/lib/server/assistantStore.ts`, `src/lib/server/answer.ts`, `src/app/api/admin/assistant/route.ts` or, when they exist, `src/lib/admin/assistantThread.ts`, `src/lib/admin/assistantQuestion.ts`, `src/lib/admin/assistantSuggest.ts` and `src/lib/server/assistantTaskSummary.ts` contains `console.`, `localStorage`, `sessionStorage`, `indexedDB` or `document.cookie`.
- B5: None of `src/lib/server/assistantStore.ts`, `src/lib/server/assistantBoard.ts` or, when it exists, `src/lib/server/assistantTaskSummary.ts` contains `.add(`, `.update(`, `.remove(`, `.save(`, `.move(`, `revalidateTag`, `insert into` or `delete from` (matched ignoring capitals).
- B6: No file of `src/` other than the one named declares (as `export const <name>`, `export function <name>` or `export async function <name>`) these names: `ASSISTANT_TURN_LIMIT`, `TURN_MAX_BYTES`, `turnFits`, `TURN_HEADER`, `readAssistantRequest`, `ownerWords`, `encodeTurn` and `decodeTurn` only in `src/lib/admin/assistantThread.ts`; `QUESTION_REASONS`, `pickFrom`, `resolvePick`, `missingQuestion` and `askFamily` only in `src/lib/admin/assistantQuestion.ts`; `SUGGEST_FIELDS`, `suggestedKeys`, `missingFacts` and `isSuggestedKeys` only in `src/lib/admin/assistantSuggest.ts`; `readTaskSummary` and `TASK_SUMMARY_LIMIT` only in `src/lib/server/assistantTaskSummary.ts`.
- B7: In `src/`, the text `x-assistant-turn` (matched ignoring capitals) appears only in `src/lib/admin/assistantThread.ts`, and the text `/api/admin/assistant/` appears only in `src/lib/admin/assistantClient.ts`.
- B8: In `src/app/components/`, the word `Suggested` (matched with its capital) appears only in `src/app/components/admin/AssistantCardParts.tsx` and `src/app/components/admin/panel.module.css`.
- B9: Each of `src/lib/admin/assistantThread.ts`, `src/lib/admin/assistantQuestion.ts` and `src/lib/admin/assistantSuggest.ts` that exists has no import of `server-only`, `react` or any path under `@/lib/server/`, and contains neither `fetch(` nor `process.env`.
- B10: In `src/lib/admin/assistantSuggest.ts`, when it exists, no line that declares one of the keys `link`, `badge`, `github`, `demo`, `email`, `resumeLink`, `socialLinks`, `social`, `price`, `currency`, `day`, `month`, `start`, `end`, `current`, `company` or `course` (the key followed by `:`) contains `"judgement"` or `"worded"`, and the block that starts `certifications: {` contains neither `"judgement"` nor `"worded"` before its closing `}`.
- B11: No file in `supabase/migrations/` and no file matching `src/lib/server/*Sql.ts` contains the lowercase text `assistant_` (matched with case), so the chat has no table.

## Slices

### assistant-chat-follow-ups
Adds:
- `src/lib/admin/assistantThread.ts`
Changes:
- `src/lib/server/answer.ts`
- `src/lib/server/assistantStore.ts`
- `src/app/api/admin/assistant/route.ts`
- `src/lib/admin/assistantClient.ts`
- `src/app/components/admin/AssistantChat.tsx`
- `src/app/components/admin/AssistantCardParts.tsx`
- `src/app/components/admin/panel.module.css`
- `CLAUDE.md`
- `Reference.md`
- `docs/features/OVERVIEW.md`
Uses: `readAssistantRequest`, `ownerWords`, `keepTurns`, `ASSISTANT_TURN_LIMIT`, `TURN_MAX_BYTES`, `turnFits`, `TURN_HEADER`, `encodeTurn` and `decodeTurn`, and approval card states (`replaced`). A model reply over `TURN_MAX_BYTES` is answered `unavailable`. `ASSISTANT_MAX_TOKENS` stays 1024 in this slice. Wire: the request is `{ instruction }` or `{ instruction, turns: AssistantTurn[] }` (at most 10), and anything else is 400 `invalid` before anything is read or sent. The reply body is unchanged for every kind. A 200 reply carries `x-assistant-turn`. The Anthropic request carries the turns as alternating user (`Instruction: …`) and assistant (the model's own earlier reply text) messages before the new user message. The fixed instruction text gains one paragraph: earlier messages are the same conversation; a reply that adjusts the open proposal is answered with that proposal's kind, in full, for the same entry. The rule "leave every field the instruction does not state as null or empty" stays in this slice. A reply that breaks a rule is the reader's existing `rule` message, and the card on screen stays pending. In the stand-in, a test changes the `assistant-reply` marker between sends; no new marker is needed. CLAUDE.md's "one request per instruction … the chat is kept only in the open page" sentences are amended: the browser sends the 10 most recent turns of the open conversation, and the model's earlier reply texts never carry a stored value.

### assistant-asks-when-unsure
Adds:
- `src/lib/admin/assistantQuestion.ts`
Changes:
- `src/lib/admin/assistant.ts`
- `src/lib/admin/assistantFamily.ts`
- `src/lib/admin/assistantFamilies.ts`
- `src/lib/admin/assistantReader.ts`
- `src/lib/admin/assistantText.ts`
- `src/lib/admin/assistantEdit.ts`
- `src/lib/admin/assistantLists.ts`
- `src/lib/admin/assistantNotes.ts`
- `src/lib/admin/assistantPosts.ts`
- `src/lib/admin/assistantClient.ts`
- `src/lib/server/assistantStore.ts`
- `src/lib/server/answer.ts`
- `src/app/components/admin/AssistantChat.tsx`
- `CLAUDE.md`
- `Reference.md`
Uses: `QUESTION_REASONS`, `isQuestionReply`, `pickFrom`, `resolvePick`, `askFamily`, `ASK_REPEAT_LIMIT`, `ownerWords`, the reply families point (`askFamily`) and the message reasons point (`MESSAGE_REASONS`, adding `ask`). The reason unions of `assistantLists.ts`, `assistantNotes.ts` and `assistantPosts.ts` become `Extract<MessageReason, …>` of the list, and `messageReply` in `assistantClient.ts` reads `MESSAGE_REASONS` in place of its own copy. `ReaderContext` gains `pick: number | null` (null on every first read). The which-one reply keeps its current shape and wording (`which` in `assistantText.ts`). With more than five candidates, it names the first five and asks for the full title. Each existing exact text in the older specs has at most three candidates, so those specs stay as they are. The which-section question is the model's `{ "kind": "ask", "text": … }`, read through `readGuarded`, so a text with an emoji or a name nobody typed is unclear. The repeat count of an unresolved pick is the number of trailing turns whose `reply` is the same model reply. At `ASK_REPEAT_LIMIT`, the answer is a plain message asking for the full title.

### assistant-suggests-task-fields
Adds:
- `src/lib/admin/assistantSuggest.ts`
- `src/lib/server/assistantTaskSummary.ts`
Changes:
- `src/lib/admin/assistant.ts`
- `src/lib/admin/assistantTaskWire.ts`
- `src/lib/server/assistantStore.ts`
- `src/lib/server/answer.ts`
- `src/lib/server/taskStore.ts`
- `src/lib/server/taskSql.ts`
- `src/app/components/admin/AssistantCardParts.tsx`
- `src/app/components/admin/AssistantChangeCards.tsx`
- `src/app/components/admin/panel.module.css`
- `e2e/assistant-adds-task.spec.ts`
- `CLAUDE.md`
- `Reference.md`
- `docs/features/OVERVIEW.md`
Uses: `suggestedKeys`, `isSuggestedKeys`, the "Suggested" mark, `readTaskSummary`, `TASK_SUMMARY_LIMIT`, `dueDay`, `checkTagName`, `tagKey`, and suggestion fields (`task`: title `fact`; description, priority, points, tags, checklist and due `judgement`). Only the task add gains `suggested?: string[]`. That is `taskProposal` in `assistantTaskWire.ts`, which `assistantClient.ts` already uses for the `proposal` kind, so `assistantClient.ts` does not change in this slice. The task change (`taskEdit`) and the task delete (`taskDeletion`) gain no `suggested`. A change keeps every field the owner did not name at its stored value, as a `list-edit` does, and a delete fills nothing. This slice raises `ASSISTANT_MAX_TOKENS` in `answer.ts` from 1024 to 1536, and the raise holds for every later slice. So a suggested description and checklist fit in one reply, and so do a suggested note or post body later. A longer reply is still read through the existing cut-off kinds. Ordinary text stays under `TURN_MAX_BYTES`. A suggested tag that is not a board tag is dropped before the proposal is built. A tag the owner typed that the board lacks stays `isNew`, as before. The user text gains `Recent tasks:` (one line per task: title, priority, points, tags), `Columns:` and `Sprints:` lines before `Instruction:`. The fixed instruction text replaces "leave every field the instruction does not state as null or empty" for a task with the judgement-field rule, and keeps "never work out a date yourself". `e2e/assistant-adds-task.spec.ts` is amended only where intent §4's replaced rule changes a pinned answer: a `suggested` list on a proposal whose stand-in reply holds untyped wording, and E2E-11's untyped new tag, which is now dropped. CLAUDE.md's "carries only the assistant's fixed instruction text, today's weekday and Singapore date, the names of the board's tags and the owner's typed instruction (no task, column or note …)" is amended to name the task summary and the column and sprint names.

### assistant-suggests-list-fields
Adds:
Changes:
- `src/lib/admin/assistantSuggest.ts`
- `src/lib/admin/assistantQuestion.ts`
- `src/lib/admin/assistantLists.ts`
- `src/lib/admin/assistantListFields.ts`
- `src/lib/admin/assistantSectionExperience.ts`
- `src/lib/admin/assistantSectionProjects.ts`
- `src/lib/admin/assistantSectionTechStack.ts`
- `src/lib/admin/assistantClient.ts`
- `src/lib/server/answer.ts`
- `src/app/components/admin/AssistantListCards.tsx`
- `e2e/assistant-manages-other-lists.spec.ts`
- `CLAUDE.md`
- `Reference.md`
Uses: `suggestedKeys`, `missingFacts`, `missingQuestion`, `isSuggestedKeys`, the "Suggested" mark, list section descriptors, and suggestion fields (`experience`: title and company `needed-fact`, start `needed-fact`, end and current `fact`, description and details `judgement`; `projects`: title `needed-fact`, description and tech `judgement`, github and demo `fact`; `tech-stack`: category `needed-fact`, tools `judgement`; `certifications`: name `needed-fact`, link and badge `fact`). Suggestions apply to a `list-add`. A `list-edit` keeps every unnamed field at its stored value, so it gains no marks. A suggested tool has no icon. `proseSafe` still refuses a figure or link in suggested prose that nobody typed. The certification add is unchanged: no key is marked and no field is filled, so `e2e/assistant-manages-certifications.spec.ts` is not touched. `e2e/assistant-manages-other-lists.spec.ts` is amended only where a pinned `list-add` answer now carries `suggested`.

### assistant-suggests-profile-and-post-fields
Adds:
Changes:
- `src/lib/admin/assistantSuggest.ts`
- `src/lib/admin/assistantProfile.ts`
- `src/lib/admin/assistantPosts.ts`
- `src/lib/admin/assistantClient.ts`
- `src/lib/server/answer.ts`
- `src/app/components/admin/AssistantProfileCard.tsx`
- `src/app/components/admin/AssistantPostCards.tsx`
- `e2e/assistant-edits-profile.spec.ts`
- `e2e/assistant-drafts-blog-posts.spec.ts`
- `CLAUDE.md`
- `Reference.md`
Uses: `suggestedKeys`, `missingFacts`, `missingQuestion`, `isSuggestedKeys`, the "Suggested" mark, and suggestion fields (`profile`: headline and about `judgement`, only when the owner asks for them to be written or reworded; name, email, resumeLink and socialLinks `needed-fact` when named, never filled; `post`: title, excerpt, tags, body, slug and date `judgement`; status `rule`, always Draft; cover `fact`, never set). The model writes a new headline or excerpt from the owner's words only. The server never sends the saved profile or a post's text, and the edit card's `before` stays on the server's answer and out of every turn. A suggested post date is a day the server works out (today, or a weekday through `resolveWeekday`), never a date the model works out. "Write and publish" proposes a draft and adds the existing "the assistant does not publish" note. The two older specs are amended only where a pinned answer now carries `suggested`.

### assistant-suggests-note-and-subscription-fields
Adds:
Changes:
- `src/lib/admin/assistantSuggest.ts`
- `src/lib/admin/assistantNotes.ts`
- `src/lib/admin/assistantLists.ts`
- `src/lib/admin/assistantSectionSubscriptions.ts`
- `src/lib/admin/assistantClient.ts`
- `src/lib/server/answer.ts`
- `src/app/components/admin/AssistantNoteCards.tsx`
- `src/app/components/admin/AssistantListCards.tsx`
- `e2e/assistant-writes-study-notes.spec.ts`
- `e2e/assistant-manages-subscriptions.spec.ts`
- `CLAUDE.md`
- `Reference.md`
Uses: `suggestedKeys`, `missingFacts`, `missingQuestion`, `ownerWords`, `isSuggestedKeys`, the "Suggested" mark, list section descriptors (subscriptions), and suggestion fields (`note`: title and text `judgement`, where the text keeps only the owner's figures and claims, under the existing typed-in prose check, and a topic with no points gets headings only; course `needed-fact`, asked with the courses the notes already use, which the server reads and never sends; `subscriptions`: name `worded`, period `judgement` (monthly when the owner gave none), price, currency and day `needed-fact`, month `needed-fact` for a yearly plan). One `ask` question names every missing fact at once. The owner's answer goes to the model with the turns, and its figures count as typed through `ownerWords`. A note saved on Approve is set up for searching by the existing note approve, unchanged. `e2e/assistant-manages-subscriptions.spec.ts` is amended only where a sub-add with a missing price, currency or day now answers a question instead of a proposal with a problem, and where a tidied name now carries `suggested`. `e2e/assistant-writes-study-notes.spec.ts` is amended only where a pinned `note-add` answer now carries `suggested`, or where a note with no course now answers a question.
