# Design: spending-friend-offsets

Status: reviewed
Intent: docs/requirements/spending-friend-offsets-intent.md
Decomposition: docs/requirements/spending-friend-offsets.md

## Shape in one paragraph

A friend's repayment (an "offset"; "repayment" on screen) is one more spending table, `spending_offsets`, kept by the
spending code that already keeps the cards and the monthly amounts: its statements are appended to the one `spending`
first-use step (`SPENDING_SCHEMA_STATEMENTS` in `spendingSql.ts`), its service `createSpendingOffsetService` sits in
`spendingStore.ts` beside the card and amount services, its browser calls sit in `spendingClient.ts` (the one spending
client) and its browser state sits in `useSpending` (the one spending state), so a card delete drops the card's
amounts and offsets in the same place on the server, on the stand-in and in the browser. One owner-only route,
`/api/admin/subscriptions/spending-offsets/`, reads every offset at once (single owner, a few a month) and adds,
changes and deletes one. Every rule of an offset (note, amount above zero, source, month, the month filter, the sum
taken off a source's month, the texts) has one home, the client-safe `src/lib/admin/spendingOffsets.ts`, run by the
form, the server and the figures. The list and its form are one new area, `SpendingOffsets.tsx`, rendered by
`SpendingArea.tsx` under the monthly amounts and following their chosen month; it gets everything as props and never
fetches. The second slice adds the offsets as one more input of `spendSources` in `spendingFigures.ts`, so the pie and
the bars (and Left over, the over-income note and the year's totals, which sum what is drawn) take them off through one
call of `offsetCents`, after the existing `chargeCents` subtraction, floored at zero. The bill (`spending_amounts`) is
never read or written by any offset code. Two lines of the monthly-card-spending design (its B2 importers of
`spendingStore` and its B5 list of files that may hold the word `spending`) are amended by the first slice, with the
same change to `e2e/monthly-card-spending-design.spec.ts`, as subscription-paid-by-card did.

## Modules

- `src/lib/admin/spendingOffsets.ts` (new): the client-safe rules of the goal. Types `SpendingOffset`
  (`{ id, note, amount, source, month }`, `source` a card id or `CASH_SOURCE`, `amount` a number with at most two
  decimals as `SpendingAmount` has) and `OffsetInput` (`{ note, amount, source, month }`); `OFFSET_NOTE_LIMIT` (100);
  `OFFSET_PROBLEMS` (`note-required`, `note-too-long`, `note-bad-character`, the `MoneyProblem` codes, `amount-zero`,
  `month-invalid`); `checkOffset(input)` (note trimmed through `checkTagName(note, [], undefined, OFFSET_NOTE_LIMIT)`
  with its codes renamed, amount through `checkMoneyAmount` then above zero, month through `isSpendingMonth`; answers
  the trimmed note and the cents); `offsetProblemMessage` (every amount problem: "The amount is not valid. Use a number
  above 0 up to 1,000,000,000 with at most two decimals."; required and too long: "The note is required. Use 1 to 100
  characters."; a bad character: "Remove the character that cannot be saved."; a month: the existing
  `spendingMonthReason` text); `offsetsOfMonth(offsets, month)` (in the order added); `offsetCents(offsets, source,
  month)` (the sum in whole cents of one source's offsets in one month, each rounded once as `figureOf` rounds an
  amount); `offsetDeleteQuestion(note)`; `OFFSET_MESSAGES` (`loading`, `loadFailed` "The repayments could not be
  loaded.", `saveFailed` "The repayment could not be saved.", `deleteFailed`, `goneMessage`, `empty` "No repayments
  recorded for this month.", `saved` "Repayment saved", `deleted`, `add` "Add repayment", `retry` "Try again"). May
  import: `./spending` (`CASH_SOURCE`, `isSpendingMonth`, `spendingMonthReason`, `Load`, `Message`), `./moneyAmount`,
  `./taskTags` (`checkTagName`). Must not import: `server-only`, `react`, anything under `@/lib/server/`, any client
  module, `./spendingFigures`, `./budgetSlices`, any subscription module.
- `src/lib/server/spendingSql.ts` (existing, changed): `SPENDING_SCHEMA_STATEMENTS` gains, after the amounts'
  statements, the offsets' (`create table if not exists spending_offsets (seq bigint generated always as identity, id
  uuid primary key, card_id uuid references spending_cards (id) on delete cascade, note text not null, month text not
  null check (<the amounts' month pattern>), amount_cents bigint not null check (amount_cents > 0 and amount_cents <=
  100000000000), created_at timestamptz not null default now())`, an index on `card_id`, `enable row level security`),
  the same statements as the migration; and the SQL texts `SPENDING_OFFSETS_LIST_SQL` (ordered by `seq`, the card
  null read as `'cash'`), `SPENDING_OFFSET_INSERT_SQL`, `SPENDING_OFFSET_UPDATE_SQL`, `SPENDING_OFFSET_DELETE_SQL`.
  None of them names `spending_amounts`. May import: `server-only`.
- `src/lib/server/spendingStore.ts` (existing, changed): `createSpendingOffsetService()` with `list()` →
  `{ offsets }`, `add(body)`, `change(id, body)`, `remove(id)`, through the existing `runStore`, `exclusive` and the one
  `spending` step; stand-in key `spending_offsets`. The body is exactly `{ note, amount, source, month }` (source
  `"cash"` or a `LIST_ID_PATTERN` id, else `invalid`), checked by `checkOffset`; a card that does not exist is
  `card-not-found` (also on a foreign-key failure, code `23503`); a missing offset is `not-found`. The stand-in list
  answers only offsets whose source is Cash or an existing card, and the stand-in card delete removes the card's
  amounts and offsets in one `writeStandInLists` (the database does it by `on delete cascade`). No offset function
  reads or writes the amounts. May import: what it imports today plus `@/lib/admin/spendingOffsets`. Must not import:
  any other store, `@/lib/auth`. Must not contain `payment`, `payer` (subscription-paid-by-card B4), `answer`,
  `publish` or `embedding` (`e2e/manage-spending-cards.spec.ts` E2E-12).
- `src/app/api/admin/subscriptions/spending-offsets/route.ts` (new): owner-only `GET` (every offset), `POST` (add),
  `PUT?id=` (change), `DELETE?id=` (delete). 400 with a problem code or `invalid`, 404 `not-found` or
  `card-not-found`, 503 `unavailable` (through `guarded`); every reply `no-store` as the other spending routes'. May
  import: `@/lib/auth` (`getPanelState`), `@/lib/server/adminRoute`, `@/lib/server/spendingStore`. Must not read
  `process.env`; must not contain `answer`, `publish` or `embedding`.
- `src/lib/admin/spendingClient.ts` (existing, changed): `SpendingStore` gains `listOffsets()`, `addOffset(input)`,
  `changeOffset(id, input)`, `removeOffset(id)`; the errors `SpendingOffsetRejected` (an `OFFSET_PROBLEMS` code or
  `invalid`), `SpendingOffsetGone` (404 `not-found`) and `SpendingOffsetCardGone` (404 `card-not-found`); the address
  `SPENDING_OFFSETS_URL = "/api/admin/subscriptions/spending-offsets/"`, written here only. Must not contain `payment`
  or `payer`.
- `src/app/components/admin/useSpending.ts` (existing, changed): gains `offsets: { load: Load; list: SpendingOffset[] }`,
  `retryOffsets()`, `addOffset`, `changeOffset`, `removeOffset` (each answering the existing `Outcome` shape through
  the existing `write` guard, so a double press adds one). The offsets are read once with the cards, by the same
  attempt/settled rule as the cards (a local helper shared by both reads, not a copy): an answer of a read that a newer
  read or a completed offset write has overtaken is ignored. `removeCard` also drops that card's offsets from the held
  list. A `card-not-found` answer re-reads the cards and says the card was removed (`cardGoneMessage`); a `not-found`
  answer re-reads the offsets and says the repayment was already removed. It stays the only importer of
  `spendingClient.ts`.
- `src/app/components/admin/SpendingOffsets.tsx` (new): the repayments area: the list of `offsetsOfMonth` of the
  month it is given (note, source name, `amountText` in the card's currency or, for Cash, the `cashCurrency` prop),
  Change and Delete on each row (Delete asks first, inline, as `SpendingCards` does), and one form (note, amount typed
  and read with `parseMoneyText`, a native `select` of Cash first then every card, and the month through the existing
  `MonthPicker`, opening on the given month) used for add and change; a refused or failed save keeps the typed values
  and shows the message through `Notice`. While the offsets are loading it says so; when the read failed it shows
  `OFFSET_MESSAGES.loadFailed` and a Try again button that calls `onRetry`, and no row (never the empty text). May
  import: `react`, `@/lib/admin/spendingOffsets`, `@/lib/admin/spending` (types, `CASH_SOURCE`, `cardGoneMessage`),
  `@/lib/admin/moneyAmount` (`parseMoneyText`), `@/lib/admin/subscriptions` (`amountText`, `SubscriptionCurrency`),
  `./formParts`, `./MonthPicker`, `./subscriptions.module.css`. Must not import: `@/lib/admin/spendingClient`,
  `./useSpending`, `@/lib/server/`, `recharts`, `next/dynamic`, any subscription tag, income, budget or payment module.
- `src/app/components/admin/SpendingArea.tsx` (existing, changed): renders `SpendingOffsets` after `MonthlySpending`,
  handing it `spending.offsets`, `spending.cards`, the amounts' chosen month (`spendingMonth`), the Cash currency
  (`chartCurrency` of the income, as `MonthlySpending` gets), `busy`, the three writes and `retryOffsets`; from the
  second slice it hands `buildMonthPie` and `buildYearBars` the offsets (`null` unless their load is `ready`) and
  `offsetsFailed`. It stays the only user of `useSpending`.
- `src/lib/admin/spendingFigures.ts` (existing, changed by the second slice): `buildMonthPie` and `buildYearBars` take
  `offsets?: readonly SpendingOffset[] | null` and `offsetsFailed?: boolean`; `spendSources` takes the offsets and
  `figureOf` draws a card or Cash month that has a recorded amount as `max(0, recorded − charge − offsetCents(offsets,
  id, month))`, `reduced` when that is zero and something was taken off. May import, beyond its existing list:
  `./spendingOffsets` (`offsetCents` and the type only).
- `src/lib/admin/budgetSlices.ts` (existing, changed by the second slice): `SpendingNote` gains
  `{ kind: "offsets-unreadable" }` and `SPENDING_NOTES` its text ("The repayments could not be loaded, so nothing is
  taken off a card or Cash."), and `noteText` its case.

## Shared helpers

- `checkOffset`, `OFFSET_NOTE_LIMIT`, `OFFSET_PROBLEMS`, `offsetProblemMessage` in `src/lib/admin/spendingOffsets.ts`:
  one rule of an offset, run by the form before sending and by the server before storing. Used by:
  `record-friend-repayments`.
- `offsetsOfMonth`, `offsetDeleteQuestion`, `OFFSET_MESSAGES` in `src/lib/admin/spendingOffsets.ts`: the list's month
  filter, order and every sentence of the repayments area. Used by: `record-friend-repayments`.
- `offsetCents` in `src/lib/admin/spendingOffsets.ts`: what one source's offsets take off one month, in whole cents;
  the only place offsets are summed. Used by: `offsets-lower-card-month`.
- `createSpendingOffsetService` in `src/lib/server/spendingStore.ts`: the one reader and writer of `spending_offsets`.
  Used by: `record-friend-repayments`.
- The offset calls of `createHttpSpendingStore` in `src/lib/admin/spendingClient.ts` and the offsets of `useSpending`:
  the one browser client and the one browser state; the list and both charts read the same held list, so a save or a
  card delete redraws every area at once. Used by: `record-friend-repayments`, `offsets-lower-card-month`.
- Existing, reused and never copied: `checkMoneyAmount`, `parseMoneyText`, `MONEY_LIMIT` (`moneyAmount.ts`);
  `checkTagName` with its `limit` argument (`taskTags.ts`); `CASH_SOURCE`, `isSpendingMonth`, `spendingMonthReason`,
  `cashCurrency`, `cardGoneMessage`, `Load`, `Message` (`spending.ts`); `chartCurrency`, `spendSources`, `figureOf`
  (`spendingFigures.ts`); `chargeCents` (`subscriptionTotals.ts`, unchanged); `amountText` (`subscriptions.ts`);
  `MonthPicker`; `Notice`, `buttonStyle`, `inputStyle`, `labelStyle` (`formParts.tsx`); `request`, `readEnvelope`,
  `readList`, `rejectIfRefused`, `readDeleteReply`, `Rejected` (`restClient.ts`); `hasOnlyKeys`, `isObject`,
  `requestFailure` (`wire.ts`); `LIST_ID_PATTERN` (`list.ts`); `ownSchemaRunner`, `standInWriteQueue`,
  `readStandInList`, `writeStandInLists` (through `spendingStore.ts`); `ownerRefusal`, `guarded`, `problemReply`,
  `deleteReply`, `paramOf`, `readBody`, `reply` (`adminRoute.ts`).

## Extension points

- Spending offsets of a month (new): `offsetCents(offsets, source, month)` of `src/lib/admin/spendingOffsets.ts`. Any
  figure that draws a card's or Cash's month takes its offsets off through it, after `chargeCents`, floored at zero;
  nothing else sums offsets. Used by: `offsets-lower-card-month`.
- Spending schema step (existing, in the map): the offsets' statements are appended to `SPENDING_SCHEMA_STATEMENTS`
  after the cards' and amounts', with a migration holding the same statements; no second runner. Used by:
  `record-friend-repayments`.
- Spending browser state (existing, in the map): `useSpending` gains the offsets; `SpendingOffsets.tsx` gets them as
  props from `SpendingArea.tsx` and never fetches. Used by: `record-friend-repayments`, `offsets-lower-card-month`.
- Money amount rule (existing, in the map): `checkOffset` calls `checkMoneyAmount` and adds only the above-zero check
  and its wording. Used by: `record-friend-repayments`.
- Name rule with a limit (existing, in the map): the note is checked by `checkTagName` with an empty list and
  `OFFSET_NOTE_LIMIT`. Used by: `record-friend-repayments`.
- Owner-only admin route (existing, in the map): the offsets route builds `ownerRefusal(getPanelState)` once and starts
  every handler with `const refused = await refusal();`. Used by: `record-friend-repayments`.
- Spending chart notes (existing, in the map): the member `offsets-unreadable` and its text. Used by:
  `offsets-lower-card-month`.

## Loads that recover

- The offsets have one failure state in `useSpending` (`offsets.load: "failed"`): the repayments area shows "The
  repayments could not be loaded." and a Try again button that calls `retryOffsets` and reads again without a reload;
  no row and never the empty text are shown; the cards, amounts and charts keep working, and from the second slice the
  charts draw as before this goal with the `offsets-unreadable` note. A failed re-read of offsets already loaded keeps
  them, as the cards' read does. Each read is numbered; an answer of a read that a newer read or a completed offset
  write has overtaken is ignored.
- A failed save or delete keeps the typed values (or the row) and shows `OFFSET_MESSAGES.saveFailed` or
  `deleteFailed`; it never empties the list.

## Boundaries

- B1: In `src/app/api/admin/subscriptions/spending-offsets/route.ts`, when it exists, `ownerRefusal(getPanelState)` comes before the first exported handler, every exported handler's body starts with `const refused = await refusal();`, the file has `export const dynamic = "force-dynamic"`, it contains neither `process.env`, `answer`, `publish` nor `embedding`, and it imports from `@/lib/server/` only `adminRoute` and `spendingStore`.
- B2: In `src/` and `public/`, the text `spending_offsets` appears only in `src/lib/server/spendingSql.ts` and `src/lib/server/spendingStore.ts`, and the text `spending-offsets` only in `src/lib/admin/spendingClient.ts` and `src/lib/admin/assistantSuggest.ts` (widened by the assistant-manages-friend-repayments feature, which names the suggestion subject `spending-offsets`), and in `src/lib/admin/assistantMoneyApprove.ts`, `src/lib/admin/assistantListSections.ts`, `src/lib/admin/assistantSectionSpendingOffsets.ts` and `src/lib/server/assistantBoard.ts` (widened by the assistant-manages-friend-repayments feature, which names these files), and in `src/lib/admin/assistantOffsetApprove.ts` (widened by thermos fix Q6 of assistant-manages-all-subscriptions, which names this file).
- B3: `src/lib/admin/spendingOffsets.ts`, when it exists, has no import of `server-only`, `react` or any path under `@/lib/server/`, contains neither `fetch(`, `/api/` nor `process.env`, and imports `checkMoneyAmount` from `./moneyAmount` or `@/lib/admin/moneyAmount` and `checkTagName` from `./taskTags` or `@/lib/admin/taskTags`; and in `src/` the names `OFFSET_NOTE_LIMIT`, `OFFSET_PROBLEMS`, `checkOffset`, `offsetsOfMonth`, `offsetCents` and `OFFSET_MESSAGES` are declared (as `export const <name>`, `export function <name>` or `export type <name>`) only in `src/lib/admin/spendingOffsets.ts`.
- B4: In `src/lib/server/spendingSql.ts`, no `export const` whose name contains `OFFSET` has a value containing `spending_amounts`, `update spending_cards` or `delete from spending_cards`.
- B5: `src/app/components/admin/SpendingOffsets.tsx`, when it exists, imports neither `@/lib/admin/spendingClient`, `./useSpending`, `recharts`, `next/dynamic` nor any path under `@/lib/server/`, and contains no `fetch(`.
- B6: In `src/` and `public/`, the texts `repayment`, `spendingOffset`, `spending_offsets` and `spending-offsets` (matched ignoring capitals) appear only in files listed under some slice's `Adds:` or `Changes:` in this design. The assistant-manages-friend-repayments feature also allows (widened by the assistant-manages-friend-repayments feature, which names these files) exactly `src/lib/admin/assistantSectionSpendingOffsets.ts`, `src/lib/admin/assistantMoneyApprove.ts`, `src/lib/admin/assistantOffsetApprove.ts` (widened by thermos fix Q6 of assistant-manages-all-subscriptions, which names this file), `src/lib/admin/assistantListSections.ts`, `src/lib/server/assistantBoard.ts`, `src/lib/admin/assistantSuggest.ts` `src/lib/server/answer.ts` (its instruction text only), `src/lib/admin/assistant.ts` (the `cannot` sentence only) and `src/lib/admin/assistantAnswers.ts` (widened by the assistant-answers-subscription-questions feature, which names this file).
- B7: No file of `src/` whose path contains `assistant` (matched ignoring capitals), except `src/lib/admin/assistantMoneyData.ts`, `src/lib/admin/assistantSectionSpendingCards.ts`, `src/lib/admin/assistantSectionSpendingOffsets.ts`, `src/lib/admin/assistantMoneyApprove.ts`, `src/lib/admin/assistantOffsetApprove.ts` (widened by thermos fix Q6 of assistant-manages-all-subscriptions, which names this file), `src/lib/admin/assistantListSections.ts` and `src/lib/server/assistantBoard.ts` (owner-approved by the assistant-manages-spending-cards feature, which reads the repayments to name what a card delete removes), and `src/lib/admin/assistantSuggest.ts` (widened by the assistant-manages-friend-repayments feature, which names the suggestion subject `spending-offsets`), and `src/lib/server/answer.ts` (widened by the assistant-manages-friend-repayments feature, for its instruction text only), and `src/lib/admin/assistant.ts` (widened by the assistant-manages-friend-repayments feature, for the `cannot` sentence only), and `src/lib/admin/assistantAnswers.ts` (widened by the assistant-answers-subscription-questions feature, which names this file), and none of `src/lib/admin/subscriptionTotals.ts`, `src/lib/admin/subscriptionBudget.ts`, `src/app/components/admin/SubscriptionBudget.tsx` and `src/app/components/admin/SubscriptionTotals.tsx`, contains `repayment`, `spendingOffset`, `offsetCents`, `spending_offsets` or `spending-offsets` (matched ignoring capitals).
- B8: The migration `supabase/migrations/20261218010000_spending_offsets.sql`, when it exists, contains `create table if not exists spending_offsets`, `references spending_cards (id) on delete cascade` and `enable row level security`, and, outside `--` comment lines and matched ignoring capitals, no `insert into`, no `delete from`, no `update `, no `drop` followed by a space, no `truncate` and no `alter table spending_amounts`.
- B9: `src/lib/admin/spendingFigures.ts`, when it contains the word `offset` (matched ignoring capitals), imports `offsetCents` from `./spendingOffsets` or `@/lib/admin/spendingOffsets` and contains neither `offsets.reduce` nor `offset.amount`.
- B10: Every file listed under some slice's `Adds:` in this design that ends in `.ts`, `.tsx` or `.css` and exists contains no `dark:`, `rgb(`, `hsl(`, `oklch(`, hex colour (`#` followed by 3 to 8 hex digits and a word boundary), `console.`, `localStorage` or `sessionStorage`.

## Slices

### record-friend-repayments
Adds:
- `supabase/migrations/20261218010000_spending_offsets.sql`
- `src/lib/admin/spendingOffsets.ts`
- `src/app/api/admin/subscriptions/spending-offsets/route.ts`
- `src/app/components/admin/SpendingOffsets.tsx`
Changes:
- `src/lib/server/spendingSql.ts`
- `src/lib/server/spendingStore.ts`
- `src/lib/admin/spendingClient.ts`
- `src/app/components/admin/useSpending.ts`
- `src/app/components/admin/SpendingArea.tsx`
- `src/app/components/admin/subscriptions.module.css`
- `docs/requirements/monthly-card-spending-design.md`
- `e2e/monthly-card-spending-design.spec.ts`
- `CLAUDE.md`
- `Reference.md`
Uses: `checkOffset`, `OFFSET_NOTE_LIMIT`, `OFFSET_PROBLEMS`, `offsetProblemMessage`, `offsetsOfMonth`, `offsetDeleteQuestion`, `OFFSET_MESSAGES`, `createSpendingOffsetService`, `createHttpSpendingStore`, `useSpending`, `checkMoneyAmount`, `parseMoneyText`, `checkTagName`, `MonthPicker`, `amountText`, Spending schema step, Spending browser state, Money amount rule, Name rule with a limit, Owner-only admin route.

Notes for the spec: wire `GET` → `{ offsets: [{ id, note, amount, source, month }] }` (every offset, in the order
added; only Cash or existing cards); `POST` and `PUT?id=` take exactly `{ note, amount, source, month }` and answer
`{ offset }`; `DELETE?id=` answers as the other deletes (`deleteReply`). The migration holds exactly the statements
appended to `SPENDING_SCHEMA_STATEMENTS`. The card delete question stays word for word as it is (two specs pin it);
deleting a card still removes its offsets. The area sits under the monthly amounts and follows their month choice; a
saved offset whose month is another month leaves the list of the shown month. Amendment of the monthly-card-spending
design and its spec, nothing else of it: its B2 adds `src/app/api/admin/subscriptions/spending-offsets/route.ts` to the
importers of `@/lib/server/spendingStore`; its B5 adds `src/lib/admin/spendingOffsets.ts`,
`src/app/api/admin/subscriptions/spending-offsets/route.ts` and `src/app/components/admin/SpendingOffsets.tsx` to the
files that may hold the word `spending` (not to its `ADDS`, so its B6 and B7 do not reach them; this design's B10 does).
`CLAUDE.md` gains the route row and the content-storage sentence (table, migration, step, stand-in key, owner-only, not
published, not tracked by Publish, not in global search, Ask, the menu counts or the Overview, never read or written by
the assistant, no saved versions, sent nowhere, on no public page, feed or sitemap); `Reference.md` the same facts
where it lists the spending area. Nothing in this slice changes a chart.

### offsets-lower-card-month
Adds:
Changes:
- `src/lib/admin/spendingFigures.ts`
- `src/lib/admin/budgetSlices.ts`
- `src/app/components/admin/SpendingArea.tsx`
- `src/lib/admin/assistantMoneyData.ts`
- `src/lib/server/assistantBoard.ts`
- `src/lib/admin/assistantSuggest.ts`
- `src/lib/admin/assistantSectionSpendingCards.ts`
- `CLAUDE.md`
- `Reference.md`
Uses: `offsetCents`, Spending offsets of a month, Spending chart notes, Spending browser state, `chargeCents`, `chartCurrency`, `amountText`.

Notes for the spec: in `figureOf`, a card or Cash with a recorded amount for the month is `max(0, recorded − charge −
offsetCents(offsets, id, month))`, where `charge` is the existing `chargeCents` sum (zero when the payments are not
loaded); `reduced` is true when the result is zero and the charge or the offsets were above zero, so the source shows
`SGD 0.00` in the pie's list and a zero part in the year's month line, not `Not recorded`. A source with no recorded
amount is unchanged whatever its offsets. A card outside the chart currency is not a source, so its offsets are never
drawn or converted, and `notIncludedNotes` still names it. The Subscriptions source, `monthlyCents`, `chargeCents`,
`monthlyTotals`, the tag pie and its Left over are untouched; the monthly pie's Left over and over-income note and the
year's per-source totals use the lowered figures because they sum what is drawn. With `offsets` null the figures are
exactly today's; with `offsetsFailed` the `offsets-unreadable` note is added. The amounts form still shows the bill as
entered.
