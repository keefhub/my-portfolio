# Record Friend Repayments — Feature Specification

> Story: [story.md](story.md). Impact: [impact.md](impact.md). Design: [docs/requirements/spending-friend-offsets-design.md](../../requirements/spending-friend-offsets-design.md) (this slice's section under `## Slices`).
> Version 3 · 2026-12-18

## 1. Scenarios

| Scenario (story.md) | Test rows |
| --- | --- |
| Owner adds a repayment and sees it listed for the month | E2E-01, E2E-02 |
| Owner changes a repayment and the change survives a reload | E2E-03, E2E-04 |
| Owner deletes a repayment after confirming | E2E-05, E2E-06 |
| Owner is refused a repayment that cannot be kept | E2E-07, E2E-08 |
| Repayment cannot be saved and the owner keeps what was typed | E2E-09, E2E-10, E2E-11 |
| Deleting a card removes only that card's repayments | E2E-12, E2E-16 |
| Nobody but the owner can read or change a repayment | E2E-13 |
| Repayments stay out of every other place | E2E-14, E2E-15 |

## 2. Decisions

- D1 — One new owner-only table `spending_offsets` in Supabase, created by a new migration and on first use, a card's offsets removed with the card (`on delete cascade`). [human: intent §4]
- D2 — The word on screen is "repayment"; the code, table, route and stand-in key say "offset". `spendingStore.ts` and `spendingClient.ts` must never contain the letters `payment` or `payer` (subscription-paid-by-card B4 pins them), so the word "repayment" lives only in `spendingOffsets.ts`, `useSpending.ts`, `SpendingOffsets.tsx`, `SpendingArea.tsx`, the route and the css. [auto]
- D3 — A repayment's rule: note trimmed, 1 to 100 characters, no NUL; amount a number above 0 up to 1,000,000,000 with at most two decimals; month `YYYY-MM` from 2000-01 to 2100-12; source `cash` or an existing card's id. Checks run in the order note, amount, month, so one problem is shown at a time. [auto]
- D4 — Every amount problem (empty, not a number, negative, zero, too large, more than two decimals) shows the one text "The amount is not valid. Use a number above 0 up to 1,000,000,000 with at most two decimals."; a note that is empty or over 100 characters shows "The note is required. Use 1 to 100 characters." (the story's wording for both). [auto]
- D5 — The list shows the repayments of the month the amounts area has chosen, in the order added; the area has its own form with its own month field that opens on that month, and re-opens on it whenever the amounts' month changes (typed note and amount are kept). A repayment saved for another month leaves the list of the shown month. The form's source starts on Cash. [auto]
- D6 — One read of every offset (single owner, a few a month), read once together with the cards; no per-year read, no paging. The list shows a repayment only when its source is Cash or a card in the held cards, so a card deleted while the read was in flight never leaves a stray row. [auto]
- D7 — Failed read: the area shows "The repayments could not be loaded." and a "Try again" button, never a row and never the empty text; "Try again" reads the repayments again and, when the cards read had failed too, the cards again, without a reload. An answer of a read that a newer read or a completed repayment write has overtaken is ignored, as the cards' read does. [auto]
- D8 — Delete asks inline first (a confirm group), as the cards area does. A save or delete that fails keeps the typed values or the row and shows its message; it never empties the list. A second press while a write runs is refused by the existing write guard and the button is disabled while busy, so one press adds one repayment. [auto]
- D9 — A repayment shows in its card's currency (`amountText`), Cash in `chartCurrency(income)` (SGD with no income), as monthly amounts do; nothing is converted or added. [auto]
- D10 — Nothing in this slice reads or writes `spending_amounts`, a bill, a chart, the monthly totals or the spend pie by tag; the figures slice is the next. [human: intent §5]
- D11 — Repayments are not published, not tracked by Publish, not in global search, Ask, the menu counts or the Overview, never sent to an outside service, never read or written by the assistant, have no saved versions and are on no public page, feed or sitemap. [human: intent §5]
- D12 — The migration holds exactly the statements appended to `SPENDING_SCHEMA_STATEMENTS`; it creates, indexes and secures the one table and inserts, deletes and alters nothing else (design B8). The offsets' SQL texts never name `spending_amounts` (design B4). [auto]
- D13 — The earlier monthly-card-spending design's B2 and B5 lines and its pinning spec are amended, nothing else of them: B2 adds the offsets route to the importers of `@/lib/server/spendingStore`; B5 adds `spendingOffsets.ts`, the offsets route and `SpendingOffsets.tsx` to the files that may hold the word `spending`. [auto]
- D14 — Phone and dark mode: the new area reuses the shared area classes and tokens; the owner checks it at 375 px and in dark mode (a human-only item of the intent), so no row checks a look. [human: intent §7]

## 3. Contract

### Data
```ts
// src/lib/admin/spendingOffsets.ts (client-safe)
type SpendingOffset = { id: string; note: string; amount: number; source: string; month: string }; // source: card id or CASH_SOURCE
type OffsetInput = { note: string; amount: number; source: string; month: string };
type OffsetOutcome = AmountOutcome; // { ok: true } | { ok: false; message: string; gone: boolean }
```
- Table `spending_offsets (seq bigint generated always as identity, id uuid primary key, card_id uuid references spending_cards (id) on delete cascade, note text not null, month text not null check (<the amounts' month pattern>), amount_cents bigint not null check (amount_cents > 0 and amount_cents <= 100000000000), created_at timestamptz not null default now())`, an index on `card_id`, row level security enabled; `card_id` null is Cash. Migration `supabase/migrations/20261218010000_spending_offsets.sql` with the same statements; runtime statements appended to `SPENDING_SCHEMA_STATEMENTS` after the amounts'.
- Stand-in key `spending_offsets`: array of `{ id, note, source, month, cents }`, in the order added; a change keeps the place; the stand-in list answers only Cash or existing cards; the stand-in card delete removes the card's amounts and offsets in one `writeStandInLists`. A migration of existing data: none (new table).

### Routes
`/api/admin/subscriptions/spending-offsets/`, `dynamic = "force-dynamic"`, every reply `no-store`. The owner check runs first in every handler, before the query, the body or any database call: signed out 401 `not-signed-in`, another account 403 `not-allowed`.

| Method | Query / body | 200 | Other |
| --- | --- | --- | --- |
| GET | none | `{ offsets: SpendingOffset[] }`, every offset, in the order added, only Cash or existing cards | 503 `unavailable` |
| POST | exactly `{ note, amount, source, month }` | `{ offset }` | 400 a problem code or `invalid`; 404 `card-not-found`; 503 |
| PUT | `?id=` (a `LIST_ID_PATTERN` id), same body | `{ offset }` | 400 as above (a bad id is `invalid`); 404 `not-found` or `card-not-found`; 503 |
| DELETE | `?id=` | `{ deleted: true }` | 400 `invalid`; 404 `not-found`; 503 |

Problem codes (`OFFSET_PROBLEMS`): `note-required`, `note-too-long`, `note-bad-character`, `amount-required`, `amount-not-number`, `amount-negative`, `amount-too-large`, `amount-decimals`, `amount-zero`, `month-invalid`. A body with another key set, a non-string note, source or month, or a source that is neither `cash` nor a `LIST_ID_PATTERN` id is `invalid`. A body missing a key is `invalid`. A foreign-key failure (`23503`) is `card-not-found`. On PUT a bad id is `invalid` first, then an unknown id is `not-found` before a deleted card is `card-not-found`. Every method answers 503 `unavailable` when storage fails.

### Visible text
Exactly: heading "Repayments"; "Loading repayments…"; "The repayments could not be loaded."; button "Try again"; empty "No repayments recorded for this month."; "Repayment saved" (add and change); "Repayment deleted"; "The repayment could not be saved."; "The repayment could not be deleted. Try again."; "The repayment was already removed."; add button "Add repayment"; change form button "Save repayment" with "Cancel" (`LIST_MESSAGES.cancel`); field labels "Note", "Amount", "Paid on" (select: Cash first, then every card by name), month field "Repayment month"; delete question `Delete the repayment "<note>"? This cannot be undone.`; confirm button "Confirm delete repayment". Problem texts: D4, "Remove the character that cannot be saved." (`note-bad-character`), and the existing `spendingMonthReason` text for `month-invalid`. A row shows the note, the source's name ("Cash" or the card name) and `amountText(currency, Math.round(amount * 100))` (it takes whole cents; for example "SGD 80.00"), with Change and Delete buttons named `Change repayment <note>` and `Delete repayment <note>`. The area is a `role="group"` named "Repayments" and the list a `ul` named "Repayments of the month". The card delete question stays word for word.

UI details: Change opens an inline form in that row, prefilled with note, amount (as text such as "80.00"), source and month, with its own "Repayment month" picker; opening one row's Change or Delete closes any other open one. After a successful add the source and month stay as they were. "Repayment saved" and "Repayment deleted" render as `role="status"` and the failure texts as `role="alert"`, inside the Repayments group. A repayment's month can be changed (a changed month leaves the shown list).

### Shared pieces
New, `src/lib/admin/spendingOffsets.ts` (declares these names, and no other file does): `OFFSET_NOTE_LIMIT = 100`, `OFFSET_PROBLEMS`, `checkOffset(input: { note: unknown; amount: unknown; source: unknown; month: unknown }): { ok: true; offset: { note: string; amount: number; cents: number; source: string; month: string } } | { ok: false; problem: OffsetProblem }` (note through `checkTagName(note, [], undefined, OFFSET_NOTE_LIMIT)` with its codes renamed, amount through `checkMoneyAmount` then above zero, month through `isSpendingMonth`), `offsetProblemMessage(problem)`, `offsetsOfMonth(offsets, month)` (the month's, in the order given), `offsetCents(offsets, source, month): number` (sum in whole cents of one source's offsets in one month, each rounded once with `Math.round(amount * 100)`; written here for the next slice, used by no figure in this slice), `offsetDeleteQuestion(note)`, `OFFSET_MESSAGES` (keys `loading`, `loadFailed`, `saveFailed`, `deleteFailed`, `goneMessage`, `empty`, `saved`, `deleted`, `add`, `retry`). Imports allowed: `./spending` (`CASH_SOURCE`, `isSpendingMonth`, `spendingMonthReason`, `Load`, `Message`, `AmountOutcome`), `./moneyAmount`, `./taskTags`; never `server-only`, `react`, `@/lib/server/`, `fetch(`, `/api/` or `process.env`.

Existing, reused: `checkMoneyAmount`, `parseMoneyText` (`moneyAmount.ts`); `checkTagName` (`taskTags.ts`); `CASH_SOURCE`, `isSpendingMonth`, `spendingMonthReason`, `cardGoneMessage` (`spending.ts`); `chartCurrency` (`spendingFigures.ts`); `amountText` (`subscriptions.ts`); `MonthPicker`; `Notice`, `buttonStyle`, `inputStyle`, `labelStyle` (`formParts.tsx`); `request`, `readEnvelope`, `readList`, `rejectIfRefused`, `readDeleteReply`, `Rejected` (`restClient.ts`); `hasOnlyKeys`, `isObject`, `requestFailure` (`wire.ts`); `LIST_ID_PATTERN`; `ownSchemaRunner`, `readStandInList`, `writeStandInList`, `writeStandInLists`; `ownerRefusal`, `guarded`, `problemReply`, `deleteReply`, `paramOf`, `readBody`, `reply` (`adminRoute.ts`).

Changed, with their new members:
- `spendingSql.ts`: the offsets' statements and `SPENDING_OFFSETS_LIST_SQL` (ordered by `seq`, the card read as `'cash'`), `SPENDING_OFFSET_INSERT_SQL`, `SPENDING_OFFSET_UPDATE_SQL`, `SPENDING_OFFSET_DELETE_SQL`; no text names `spending_amounts`, updates or deletes `spending_cards`.
- `spendingStore.ts`: `createSpendingOffsetService(): { list(): Promise<{ offsets: SpendingOffset[] }>; add(body); change(id, body); remove(id) }` through `runStore`, `exclusive` and the one `spending` step. Results: `{ offset }`, `{ problem: OffsetProblem | "invalid" | "card-not-found" | "not-found" }`, `"deleted" | "invalid" | "not-found"`. Never contains `payment`, `payer`, `answer`, `publish` or `embedding`.
- `spendingClient.ts`: `SpendingStore` gains `listOffsets()`, `addOffset(input)`, `changeOffset(id, input)`, `removeOffset(id)`; errors `SpendingOffsetRejected` (an `OFFSET_PROBLEMS` code or `invalid`), `SpendingOffsetGone`, `SpendingOffsetCardGone`; `SPENDING_OFFSETS_URL = "/api/admin/subscriptions/spending-offsets/"`, written here only; no `payment` or `payer` text (so its messages are not here).
- `useSpending.ts`: gains `offsets: { load: Load; list: SpendingOffset[] }`, `retryOffsets()`, `addOffset`, `changeOffset`, `removeOffset` (each an `OffsetOutcome` through the existing `write` guard). The offsets are their own request (`listOffsets`) started alongside the cards read, with the attempt/settled rule of D7; an offsets read failure sets only `offsets.load`, never the cards' load, and a card write does not overtake a held offsets read (the list filter hides a deleted card). `removeCard` also drops that card's offsets from the held list. A `card-not-found` answer re-reads the cards and says `cardGoneMessage`; a `not-found` answer re-reads the offsets and says `OFFSET_MESSAGES.goneMessage`. Stays the only importer of `spendingClient.ts`.
- `SpendingOffsets.tsx` (new): props `load`, `offsets`, `cards`, `month`, `cashCurrency`, `busy`, `onAdd`, `onChange`, `onDelete`, `onRetry`; never fetches; imports neither `spendingClient`, `./useSpending`, `recharts`, `next/dynamic` nor `@/lib/server/`.
- `SpendingArea.tsx`: renders `SpendingOffsets` after `MonthlySpending`, handing it the held offsets, the cards, `spendingMonth`, `chartCurrency(income ?? { state: "not-set" })`, `busy` and the writes; the cards' `onCardsChange` is not called for repayments, and no chart input is built from offsets.
- `subscriptions.module.css`: only classes the new area needs, on tokens.
- Standing documents: `CLAUDE.md` gains the route row (`/api/admin/subscriptions/spending-offsets/`) and a content-storage sentence (table `spending_offsets`, migration `20261218010000_spending_offsets.sql`, the `spending` first-use step, stand-in key `spending_offsets`, owner-only, not published, not tracked by Publish, not in global search, Ask, the menu counts or the Overview, never read or written by the assistant, no saved versions, sent nowhere, on no public page, feed or sitemap); `Reference.md` the same facts in the paragraph that begins "Spending cards:" (the sentence "Repayments: `SpendingArea` -> `useSpending` -> `spendingClient` -> `/api/admin/subscriptions/spending-offsets/` -> `spendingStore` (`createSpendingOffsetService`) -> the `spending_offsets` table through `spendingSql`, or the stand-in key `spending_offsets`; never published, searched, counted or sent anywhere." is appended); `docs/requirements/monthly-card-spending-design.md` and `e2e/monthly-card-spending-design.spec.ts` per D13.

### Must not
No chart, figure, total or bill change; no new dependency, setting, outside call or public route; no `spending_amounts` read or write by any offset code; no file of `src/` whose path contains `assistant`, nor `answer.ts`, `subscriptionTotals.ts`, `subscriptionBudget.ts`, `SubscriptionBudget.tsx` or `SubscriptionTotals.tsx`, may mention `repayment`, `spendingOffset`, `offsetCents`, `spending_offsets` or `spending-offsets` (design B7). The text `spending_offsets` stays in `spendingSql.ts` and `spendingStore.ts` only, `spending-offsets` in `spendingClient.ts` only (B2), and the repayment words only in the files listed under this slice (B6). No `dark:`, raw colour, `console.` or browser storage in an added file (B10).

## 4. Test rows

Every UI row starts signed in as the owner on the Subscriptions section with the stand-in database reset, "Visa Everyday" (SGD) recorded as 300.00 for Jun 2026 and "Jun 2026" chosen, unless said. API rows use the owner cookie and a card created through the cards route.

| ID | Scenario | Method | Start | Action | Expected |
| --- | --- | --- | --- | --- | --- |
| E2E-01 | Owner adds a repayment and sees it listed for the month | e2e | No repayments; the area shows "No repayments recorded for this month." | Type "Ben, dinner" as Note and "80" as Amount, choose "Visa Everyday" for Paid on, press "Add repayment" | The list shows "Ben, dinner", "Visa Everyday" and "SGD 80.00"; "Visa Everyday" still shows "SGD 300.00" in Monthly spending; the status "Repayment saved" is shown; the note and amount fields are empty; stored `spending_offsets` has one entry with cents 8000 and `spending_amounts` still has cents 30000 |
| E2E-02 | Owner adds a repayment and sees it listed for the month | e2e | Card exists | POST `{ note: "  Ben, dinner  ", amount: 80, source: <card id>, month: "2026-06" }`; POST Cash `{ note: "x".repeat(100), amount: 0.01, source: "cash", month: "2000-01" }`; POST `{ note: "Big", amount: 1000000000, source: "cash", month: "2100-12" }`; then GET | Each POST 200 with `offset` (the first `{ id, note: "Ben, dinner", amount: 80, source: <card id>, month: "2026-06" }`); GET 200 lists the three in that order |
| E2E-03 | Owner changes a repayment and the change survives a reload | e2e | "Ben, dinner" recorded as 80.00 on "Visa Everyday" for Jun 2026 | Press "Change repayment Ben, dinner"; set Note "Ben, dinner and taxi", Amount "95.50", Paid on "Cash"; press "Save repayment"; reload and choose Jun 2026 | The list shows "Ben, dinner and taxi", "Cash" and "SGD 95.50" and not "80.00"; the same after the reload; "Visa Everyday" still shows "SGD 300.00" in Monthly spending; stored amounts unchanged at 30000 |
| E2E-04 | Owner changes a repayment and the change survives a reload | e2e | Two offsets A (first) and B recorded | PUT A with `{ note: "Ben, lunch", amount: 20, source: "cash", month: "2026-07" }`; PUT the same valid body to a well-formed unknown id; PUT the same valid body to id "bad id"; PUT A with that body but a deleted card's id as source; GET | First 200 `{ offset }` with A's id; unknown id 404 `not-found`; bad id 400 `invalid`; deleted card 404 `card-not-found` and A unchanged; GET lists A before B |
| E2E-05 | Owner deletes a repayment after confirming | e2e | "Ben, dinner" recorded on "Visa Everyday" for Jun 2026 | Press "Delete repayment Ben, dinner", see `Delete the repayment "Ben, dinner"? This cannot be undone.`, press "Cancel"; press Delete again and "Confirm delete repayment"; reload and choose Jun 2026 | After Cancel the row stays and nothing is stored as deleted; after confirming the row is gone, "Repayment deleted" shows, also after the reload; "Visa Everyday" still shows "SGD 300.00" |
| E2E-06 | Owner deletes a repayment after confirming | e2e | One offset recorded | DELETE its id; DELETE it again; DELETE `?id=bad id`; DELETE with no id | 200 `{ deleted: true }`; 404 `not-found`; 400 `invalid`; 400 `invalid`; GET lists none |
| E2E-07 | Owner is refused a repayment that cannot be kept | e2e | Jun 2026 chosen, Cash selected | For each pair press "Add repayment": ("Ben, dinner","0"), ("Ben, dinner","-5"), ("Ben, dinner","10.123"), ("Ben, dinner","1000000000.01"), ("","20"), (101 letters,"20") | The text for the amount pairs is "The amount is not valid. Use a number above 0 up to 1,000,000,000 with at most two decimals." and for the note pairs "The note is required. Use 1 to 100 characters."; the typed note and amount stay in their fields; the list shows no new row; nothing is stored |
| E2E-08 | Owner is refused a repayment that cannot be kept | e2e | Card exists | POST amount 0, -5, 10.123, 1000000000.01, "80" (a string); note "" and 101 characters; month "2026-13" and "1999-12"; source "abc!"; an extra key `friend`; a note containing NUL | 400 with `amount-zero`, `amount-negative`, `amount-decimals`, `amount-too-large`, `amount-not-number`, `note-required`, `note-too-long`, `month-invalid`, `month-invalid`, `invalid`, `invalid`, `note-bad-character`; a well-formed unknown card id 404 `card-not-found`; nothing is stored |
| E2E-09 | Repayment cannot be saved and the owner keeps what was typed | e2e | Jun 2026 chosen; the `spendingUnreachable` stand-in flag set after the page loaded | Type "Ben, dinner" and "80", choose "Visa Everyday", press "Add repayment"; then clear the flag and press it again | The alert "The repayment could not be saved." is shown, "Ben, dinner" and "80" stay in their fields and the list shows no row; after the second press the row is listed and "Repayment saved" shows |
| E2E-10 | Repayment cannot be saved and the owner keeps what was typed | e2e | One offset recorded first, then the `spendingUnreachable` flag set, then the page loaded | Open the section, see the message, clear the flag, press "Try again" (no reload) | "The repayments could not be loaded." and a "Try again" button show, no repayment row and not "No repayments recorded for this month."; the cards area shows "The cards could not be loaded." (the flag fails the shared `spending` step); after Try again (which re-reads the cards too) the cards are listed again and the repayment is listed |
| E2E-11 | Repayment cannot be saved and the owner keeps what was typed | e2e | "Ben, dinner" on "Visa Everyday" and "Mia, tickets" on "Amex Travel" recorded; the browser's first read of the offsets is held until after the next action | Delete the card "Visa Everyday" and confirm; release the held read (it carries both offsets) | "Ben, dinner" is not shown at any time after the delete; "Mia, tickets" is listed once the read is released |
| E2E-12 | Deleting a card removes only that card's repayments | e2e | "Ben, dinner" (80) on card "Visa Everyday" and "Mia, tickets" (45) on card "Amex Travel" for 2026-06, created through the routes | DELETE the card "Visa Everyday" through the cards route; GET the offsets; read the stand-in file | GET answers one offset, `{ note: "Mia, tickets", amount: 45, source: <Amex id>, month: "2026-06" }`; the stored `spending_offsets` holds only Mia's; no entry has Visa's id |
| E2E-16 | Deleting a card removes only that card's repayments | e2e | Same two repayments, "Jun 2026" chosen in the panel | Delete the card "Visa Everyday" with its confirm; reload and choose Jun 2026 | "Ben, dinner" is gone from the list, also after the reload; "Mia, tickets" is still listed with "Amex Travel" and "SGD 45.00" |
| E2E-13 | Nobody but the owner can read or change a repayment | e2e | One offset "Ben, dinner" 80.00 recorded; no cookie, then a signed-in non-owner cookie | GET, POST (valid body), PUT `?id=` with amount 10, DELETE `?id=` each with both; also a POST with an unreadable body signed out | Signed out 401 `not-signed-in`, non-owner 403 `not-allowed`, bodies hold no note, amount, card or month; the unreadable body is 401 too; the stored offset is exactly as it was |
| E2E-14 | Repayments stay out of every other place | e2e | `[guard]` "Ben, dinner" 80.00 recorded on "Visa Everyday"; the assistant's stand-in reply file `assistant-reply` in the answer stand-in directory (as `e2e/assistant-adds-task.spec.ts` sets it) holds the plain message "I can't help with repayments."; the menu counts and the Overview text are read before the offset is recorded | As owner: global search "Ben"; read the menu counts and the Overview; POST `/api/admin/study-notes/ask/` with the question "What did Ben, dinner cost?"; POST `/api/admin/assistant/` with "list my repayments" and then "delete the repayment Ben, dinner"; GET `/`, `/blog/`, `/rss.xml`, `/sitemap.xml` signed out | Search shows no option; the Overview and menu counts do not contain "Ben, dinner" and equal the text read before the offset was recorded; the Ask answer and its sources contain no "Ben, dinner" and no repayment; both assistant replies hold no proposal; the offset is still stored; no public body contains "Ben, dinner" or "repayment" |
| E2E-15 | Repayments stay out of every other place | e2e | `CLAUDE.md` and `Reference.md` as the final Step leaves them | Read them | `CLAUDE.md` contains `subscriptions/spending-offsets` and `spending_offsets`; `Reference.md` contains `spending_offsets`; the migration file exists and contains `references spending_cards (id) on delete cascade` |

## 8. Steps

### Step 1 — The offset rules, the table, the service and the owner-only route
- **Tests:** E2E-02, E2E-04, E2E-06, E2E-08, E2E-12, E2E-13
- **Depends on:** none
- **Files:**
  - add `src/lib/admin/spendingOffsets.ts`
  - add `supabase/migrations/20261218010000_spending_offsets.sql`
  - add `src/app/api/admin/subscriptions/spending-offsets/route.ts`
  - change `src/lib/server/spendingSql.ts`
  - change `src/lib/server/spendingStore.ts`
  - change `docs/requirements/monthly-card-spending-design.md`
  - change `e2e/monthly-card-spending-design.spec.ts`
  - add `e2e/record-friend-repayments.spec.ts`
- **Risk:** high — implements who may read or change repayments (owner check before body or database) and the card-delete cascade.
- **Verify:**
  - `npx playwright test e2e/record-friend-repayments.spec.ts -g "E2E-02|E2E-04|E2E-06|E2E-08|E2E-12|E2E-13"` → 6 passed
  - `npx playwright test e2e/monthly-card-spending-design.spec.ts e2e/spending-friend-offsets-design.spec.ts e2e/subscription-paid-by-card-design.spec.ts e2e/manage-spending-cards.spec.ts --workers=1` → existing specs, all pass
- **Stop-if:** `ownSchemaRunner`'s one `spending` step cannot take more statements, or `writeStandInLists` cannot write two keys in one call; either would make the cascade untestable.
- **Notes:** E2E-12 checks the cascade through the routes and the stand-in file; the screen half is E2E-16 in Step 2. The route follows `cards/route.ts`. Keep the word `payment`, `payer`, `answer`, `publish` and `embedding` out of `spendingStore.ts` and the route, even in comments.

### Step 2 — The browser client, the held state and the Repayments area
- **Tests:** E2E-01, E2E-03, E2E-05, E2E-07, E2E-09, E2E-10, E2E-11, E2E-14, E2E-16
- **Depends on:** Step 1
- **Files:**
  - change `src/lib/admin/spendingClient.ts`
  - change `src/app/components/admin/useSpending.ts`
  - add `src/app/components/admin/SpendingOffsets.tsx`
  - change `src/app/components/admin/SpendingArea.tsx`
  - change `src/app/components/admin/subscriptions.module.css`
  - change `e2e/record-friend-repayments.spec.ts`
  - change `e2e/record-monthly-spending.spec.ts`
- **Risk:** low — a screen over a route Step 1 already proves; the one rule that could leak data (what is drawn) is covered by E2E-11 and E2E-14.
- **Verify:**
  - `npx playwright test e2e/record-friend-repayments.spec.ts -g "E2E-01|E2E-03|E2E-05|E2E-07|E2E-09|E2E-10|E2E-11|E2E-14|E2E-16"` → 9 passed
  - `npx playwright test e2e/record-monthly-spending.spec.ts e2e/manage-spending-cards.spec.ts e2e/spending-friend-offsets-design.spec.ts --workers=1` → existing specs, all pass
- **Stop-if:** `SpendingArea.tsx` is not the only user of `useSpending`, or `MonthPicker` cannot be rendered twice on one page with different ids.
- **Notes:** E2E-14 is titled `[guard]` (it checks that nothing leaks and passes before the screen exists, apart from its set-up through Step 1's route). The guard also holds the existing design spec rows B5, B6, B7 and B10. Step 1 appended three statements to `SPENDING_SCHEMA_STATEMENTS` (8 in all), so in `e2e/record-monthly-spending.spec.ts` E2E-09 change `toHaveLength(5)` to `toHaveLength(8)` and `statements.slice(3)` to `statements.slice(3, 5)` (the amounts statements only); nothing else in that file changes.

### Step 3 — The standing documents say repayments are private
- **Tests:** E2E-15
- **Depends on:** Step 2
- **Files:**
  - change `CLAUDE.md`
  - change `Reference.md`
  - change `e2e/record-friend-repayments.spec.ts`
- **Risk:** low — documents only.
- **Verify:**
  - `npx playwright test e2e/record-friend-repayments.spec.ts -g "E2E-15"` → 1 passed
  - `npx playwright test e2e/repo-policy.spec.ts` → existing spec, passes
- **Stop-if:** none
- **Notes:** The wording is the Contract's "Standing documents" item; `CLAUDE.md` keeps its route table order (the new row after `/api/admin/subscriptions/spending/`).

### Step 4 — thermos fix (T1): one loaded-list hook for the cards and the repayments
- **Tests:** none new; the slice's own spec and the existing spending specs in Verify show the held lists behave as before.
- **Depends on:** Step 3
- **Files:**
  - change `src/app/components/admin/useSpending.ts` (the hook is added in this file, its one user; no new file)
- **Risk:** high — rewrites the stale-answer rules every card and repayment read depends on.
- **Done when:**
  - `useSpending.ts` has one hook `useLoadedList(fetch)` (not exported) that holds `{ list, load, attempt, settled }` and returns `{ list, load, bump, settle, retry }`; its fetch effect keeps the `attempt` / `settled` / `live` rules exactly (an answer of an attempt that started before a completed write is ignored; a failed re-read of a loaded list keeps it; a first read or a retry shows the failure).
  - The cards are held by `useLoadedList(() => source.list())` and the repayments by `useLoadedList(() => source.listOffsets())`; the types `OffsetBoard` and `Board`, the names `bumpOffsets` and `settleOffsets`, the second fetch effect and the two board `useState` calls no longer exist in the file.
  - `retryOffsets` is the repayments list's own `retry` plus one line that calls the cards list's `retry` when the cards load is `failed`; it builds no board object by hand.
  - The choice-change rule (a changed month or year choice asks a failed cards read again) calls the cards list's `retry`, not a hand-built board object.
  - A card delete still removes that card's repayments from the held list, through the repayments list's `settle`, not through a direct board setter.
  - The returned shape of `useSpending` (names, types, `offsets: { load, list }`) is unchanged, so `SpendingArea.tsx`, `SubscriptionsSection.tsx` and `SpendingOffsets.tsx` are not edited.
- **Verify:**
  - `npm run typecheck`
  - `npm run lint:new`
  - `npx playwright test e2e/record-friend-repayments.spec.ts`
  - `npx playwright test e2e/record-monthly-spending.spec.ts e2e/manage-spending-cards.spec.ts e2e/spending-friend-offsets-design.spec.ts e2e/monthly-card-spending-design.spec.ts e2e/subscription-paid-by-card-design.spec.ts --workers=1`
- **Stop-if:** an existing e2e file would have to change to pass.
- **Notes:** Builds on the existing `Board` state pattern in `useSpending.ts`; no new module. Structure only: behaviour and the returned shape do not change.

### Step 5 — thermos fix (T2): one translation of a failed write, and no shadowed `source`
- **Tests:** none new; the slice's own spec and the existing spending specs in Verify show every write answers as before.
- **Depends on:** Step 4
- **Files:**
  - change `src/app/components/admin/useSpending.ts` (the helper is added in this file, its one user; no new file)
- **Risk:** high — rewrites the failure and card-gone handling of every card, repayment and amount write.
- **Done when:**
  - `useSpending.ts` has one module-level helper `settleWrite` (not exported) that awaits a write's `run`, answers `{ ok: true }` when it resolves, and when it throws answers what a per-kind `onError(error)` returns, else the given failure outcome `{ ok: false, message: failure, gone: false }`.
  - `cardWrite`, `offsetWrite` and the `saveAmount` write each call `settleWrite` and keep only their own error-class checks (`SpendingCardRejected` / `SpendingCardGone`, `SpendingOffsetRejected` / `SpendingOffsetCardGone` / `SpendingOffsetGone`, `SpendingAmountRejected` / `SpendingAmountCardGone`) and their own re-read calls (`bump`, `bumpOffsets`, the year re-ask) inside `onError`; none of the three has its own `try` / `catch` that builds `{ ok: true }` or the failure outcome any more.
  - The parameter of `offsetWrite` that names the card is `cardId`; no parameter, local or helper in `useSpending.ts` is named `source` except the store `source` of `useState`.
  - The messages, the `gone` flags, the busy message each `write(...)` call passes and the re-read each error triggers are exactly as before (the rejected `invalid` problem still answers the plain failure message).
  - The returned shape of `useSpending` is unchanged, so `SpendingArea.tsx`, `SubscriptionsSection.tsx` and `SpendingOffsets.tsx` are not edited.
- **Verify:**
  - `npm run typecheck`
  - `npm run lint:new`
  - `npx playwright test e2e/record-friend-repayments.spec.ts`
  - `npx playwright test e2e/record-monthly-spending.spec.ts e2e/manage-spending-cards.spec.ts e2e/spending-friend-offsets-design.spec.ts e2e/monthly-card-spending-design.spec.ts e2e/subscription-paid-by-card-design.spec.ts --workers=1`
- **Stop-if:** an existing e2e file would have to change to pass.
- **Notes:** Builds on the existing `write` guard and the three write kinds in `useSpending.ts`; no new module. Structure only: behaviour and the returned shape do not change.

### Step 6 — thermos fix (T3): no pre-read of the repayments list on a change
- **Tests:** none new; the slice's own spec and the existing spending specs in Verify show a change answers as before, an unknown id still `not-found` and a deleted card still `card-not-found`.
- **Depends on:** Step 5
- **Files:**
  - change `src/lib/server/spendingStore.ts`
- **Risk:** high — edits the server write path of a repayment change.
- **Done when:**
  - The `change` method of the offsets service in `spendingStore.ts` no longer calls `store.readOffsets()` and no longer holds the "unknown id is not-found" existence test or its `.some(...)` check; it calls `store.updateOffset(...)` directly inside `store.exclusive` and returns its `problem` when there is one.
  - `readOffsets` is still called only by the list read (`runStore("read", ...)`) in `spendingStore.ts`.
  - The existence check lives once, in `updateOffset` of each store: the SQL store's `rows.length === 0` answer and the stand-in store's `some` check, both already there and unchanged.
  - The stand-in `updateOffset` still tests the id before the card, and the SQL `update ... returning id` of an unknown id raises no foreign-key error, so an unknown id still answers `not-found` before a deleted card answers `card-not-found`; the comment on that order stays beside the `updateOffset` call and says where the order comes from.
  - The routes' answers, the shapes in the Contract and the SQL text are unchanged.
- **Verify:**
  - `npm run typecheck`
  - `npm run lint:new`
  - `npx playwright test e2e/record-friend-repayments.spec.ts`
  - `npx playwright test e2e/offsets-lower-card-month.spec.ts e2e/record-monthly-spending.spec.ts e2e/manage-spending-cards.spec.ts e2e/spending-friend-offsets-design.spec.ts --workers=1`
- **Stop-if:** an existing e2e file would have to change to pass.
- **Notes:** Builds on the `updateOffset` of both stores in `spendingStore.ts`, which already answer `not-found`; no new module. Structure only.

## Version history

| Version | Date | Change |
| --- | --- | --- |
| 1 | 2026-12-18 | First version. |
| 2 | 2026-12-18 | Review round: E2E-14 asks in Ask; E2E-10, E2E-04 and E2E-14 made literal; route edge cases, UI details and read isolation pinned. |
| 3 | 2026-12-18 | Plan correction (Section 8 only): Step 2 Files add `e2e/record-monthly-spending.spec.ts`, whose E2E-09 counted 5 schema statements. |
| 4 | 2026-12-18 | Thermos fix Step 4 (T1) appended: one loaded-list hook in `useSpending.ts`. |
| 5 | 2026-12-18 | Thermos fix Step 5 (T2) appended: one translation of a failed write; `source` no longer shadowed. |
| 6 | 2026-12-18 | Thermos fix Step 6 (T3) appended: no pre-read of the repayments list on a change. |
