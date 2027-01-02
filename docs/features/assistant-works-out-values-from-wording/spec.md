# Values In Everyday Wording Are Understood And Marked — Feature Specification

> Story: [story.md](story.md). Impact: [impact.md](impact.md). Design: docs/requirements/assistant-understands-free-wording-design.md.
> Version 7 · 2027-01-02

## 1. Scenarios

| Scenario (story.md) | Test rows |
| --- | --- |
| A figure, date, month or currency said in everyday words is worked out and marked | E2E-01, E2E-02, E2E-03, E2E-10, E2E-11, E2E-12, E2E-18, E2E-19, E2E-20, E2E-30 |
| A short form or an obvious typo is written out in full and marked | E2E-04, E2E-15, E2E-16, E2E-17, E2E-21, E2E-26, E2E-27, E2E-29 |
| A message that already uses exact values carries no worked-out mark | E2E-22 |
| A question about a month said in everyday words is answered | E2E-06 |
| A needed fact the words do not give is asked for and never guessed | E2E-23, E2E-28 |
| The reply names the part that could not be worked out | E2E-07, E2E-13, E2E-24, E2E-31 |
| Anyone but the owner is refused before anything is read or sent | E2E-33 |

## 2. Decisions

- D1 — A value may be worked out from the owner's words and is then marked with those words; this replaces the exact-words rule. [human: intent §4]
- D2 — The mark is the text `Worked out from "<words>"` beside the value. A value has the worked mark or "Suggested", never both. [auto]
- D3 — Copied (no mark): differs from the typed text only in capitals, repeated blanks, punctuation, thousands commas, a currency sign on a figure or an ordinal ending; a name that stands in the owner's words as today's typed test reads it; a month name with a four-digit year, a full date; the current-job and billing-period words of today. [auto]
- D4 — `$`, `dollars`, `bucks` name no currency (SGD, "Suggested"). `S$`, `ringgit` and other wording naming one held currency gives it, marked. The words that name each held currency, and the test for an unheld one, are in Contract § Currency words. A currency the site does not hold is asked about. When the model's code is not backed and the owner's words name exactly one held currency, that one is used, marked; otherwise SGD. [auto]
- D5 — An approximate figure ("about fifteen") is used, marked with the whole phrase. A range, two different values or a vague amount ("a few", "a couple", "some", "several") is asked about. [auto]
- D6 — Days count from today in Singapore: today, tomorrow, yesterday, in N days or weeks, N days or weeks ago; a weekday alone or with "next" is the first after today, "last" the most recent before. A day and month without a year is the nearest such date to today (a tie takes the later). "Next week" and "soon" are not understood. [auto]
- D7 — Typo and short-form limits (`wordFit`): a near spelling is one edit (a swap of neighbours counts as one) for words of 4 to 7 letters and two for 8 or more, none below 4. A short form is a prefix of 3 or more letters, or 2 to 4 letters that start the word and stand in it in order, in a word at least twice as long, or the initials of 2 or more consecutive words. Common words (a, an, the, my, to, of, in, on, add, for, and) are never short forms. [auto]
- D8 — A subscription's suggested billing period is only monthly; a yearly the words do not give is asked about. [auto]
- D9 — An unbacked card or Cash, payment, subscription tag, main topic or note course gets that section's existing question. Any other unbacked entry name asks `What is the name of this <noun>?`. An unbacked current-job flag asks for the end month. A question never quotes an unbacked or unread value as the entry's label. [auto]
- D10 — A `leftOut` item that is not the owner's words is dropped, never a refusal. [auto]
- D11 — A drafted figure or link with no basis is still the section's unclear reply in this slice (design, § Drafting). [auto]
- D12 — A new task's title the owner did not write is marked "Suggested"; its card then shows a Title row. [auto]
- D13 — Finding an entry by a loose name stays as today; the next slice changes it. [auto]
- D14 — Older tests that require a refusal for wording now accepted are changed to the new answer; what they protect (nothing invented, nothing saved before Approve, no stored data sent) stays asserted. [human: intent §4]
- D15 — An approved proposal saves what the card shows; a worked-out day is fixed when the proposal is made. Failures, duplicates, limits and gone entries behave as today. [auto]
- D16 — `phraseFit` of the design is added by the next slice, its first caller; this slice adds `wordFit` and `backsName`. [auto]

## 3. Contract

### Data and shared pieces

All in `src/lib/admin/`, relative imports only (plain Node loads them). Design boundaries, run as tests by the gate:

- B1: the new modules import no `server-only`, no `react`, nothing from `@/lib/server/` and no module whose name ends in `Client`, and hold no `fetch(`, `process.env` or `console.`.
- B2: `readNumber`, `dayOfWords`, `monthOfWords`, `wordFit`, `backsName`, `readFacts`, `FACT_READERS`, `isReplyMarks`, `factQuestion` and `checkDraftedText` are each exported by one file only.
- B3, B10: the text `Worked out from` is only in `assistantWorkedOut.ts`; of the components only `AssistantCardParts.tsx` imports `workedText`.
- B11: the new files never contain "spending", "repayment" or "subscriptionTag", in any capitals.

- `assistantNumbers.ts` (new): `readNumber(words: string): { kind: "value"; value: number } | { kind: "range" } | { kind: "vague" } | null`; `numberPhrases(text): { text: string; value: number }[]`. Digits with commas and decimals, `k`/`m` endings, number words with hyphens and hundred/thousand/million, "half", "a third", "double", ordinals ("3rd", "third" give 3); "half" is 0.5, "a third" 1/3, "double" 2. Currency words around a figure are ignored; "a" alone is no number.
- `assistantDay.ts` (new): `dayOfWords(words: string, today: string): string | null` (D6, `YYYY-MM-DD`, `D Month [YYYY]`, `Month D [YYYY]`, `D/M/YYYY`; impossible dates are null; a leading "on", "by" or "due" is ignored). It takes over `WEEKDAYS`, `dayOfWeek`, `resolveWeekday`; `assistant.ts` re-exports them and `assistantPosts.ts` imports them (no second copy).
- `assistantMonth.ts` (changed): `monthOfWords` also reads "this month", "last month", "last <month>" (most recent before the current month), "<month> last year", "Mar 25" (2025) and one month inside a phrase ("since March 2025"); two months give null. Every month it reads today is unchanged; the phrases listed here, which give null today, now give a month.
- `assistantWordFit.ts` (new): `wordFit(typed, word): "same" | "strong" | "weak" | null` and `backsName(value, words): string | null` (the typed words that fitted non-exactly, `""` when all are typed, null when not backed). D7. `same`: equal ignoring capitals and punctuation; `strong`: a near spelling, or a prefix short form; `weak`: the 2 to 4 letter in-order short form; `backsName` accepts all three, and initials of a run of words. A value word no typed word fits is allowed only between fitted words of an expanded short form, never at either end.
- `assistantWorkedOut.ts` (new):
  - `FactKind = "number" | "choice" | "month" | "day" | "name" | "exact" | "drafted" | "target" | "plain"`; a declaration is a `FactKind` or `{ fact, row?, compare? }` (`row` is the card row it marks; `compare` is the form two texts are compared in; the post reader hands `slugOf` over for the address). `FactsOf<G>` needs one entry per key of guard `G`, nested for objects and lists. `FACT_READERS: Record<FactKind, …>`.
  - `readFacts({ facts, values, from, earlier, ownerWords, today, subject }) → { values, worked: WorkedMark[], suggested: string[], absent: string[], unread: { key, words }[] }`.
  - `WorkedMark = { key: string; words: string; value?: string }`, `ReplyMarks = { worked?: WorkedMark[] }`, `isReplyMarks`, `workedText(mark): string` → `Worked out from "<words>"` (the only place that text is written).
  - A mark's `words` is the `from` words when they are the owner's and back the value, else what `backsName` returns, or the owner's phrase that gave the value. `value` is set only for one item of a list or one figure of a text.
- `assistantDraft.ts` (new): `checkDraftedText({ texts: { key, text, linksOnly? }[], from, backing, ownerWords }) → { worked: WorkedMark[]; unbacked: { key, text }[] }`. A figure is backed when typed or in `backing` (the stored text of the same entry), or when a number phrase of the owner's gives it (marked with the quoted `from` words around the phrase, else the phrase; "by half" gives 50%, the only word read as a percentage). List and heading numbers are not figures. A link is backed only by an exact copy. It replaces `prose`, `proseTyped`, `figuresTyped`, `newTextTyped`, `proseSafe`.
- `assistantQuestion.ts`: `factQuestion(noun, label, unread, missing): string`: one `"<words>" was not understood.` per unread part, then the one existing question naming every unread and missing fact. Reason `ask`.
- `assistantParse.ts`: `ModelReply` gains `from?: { field: string; words: string; value?: unknown }[]`, taken off the model's object so `value` is what the shape guards check today. `field` is the key without `set.`; `value` names one list item; `value: null` in the field with `from` words means "said, not understood". A malformed `from`, or an entry whose words are not the owner's, is ignored.
- The exported readers (`readModelReply`, `readEditReply`, `readListReply`, `readProfileReply`, `readPostReply`, `readNoteReply`, `readIncomeReply`) keep their call shapes, since older specs call some directly.
- `ReplyFamily.facts` is one `FactsOf` record for each model kind the family claims (`{}` for a kind with no fields); the claimed kinds are `Object.keys(facts)`. It replaces `kinds`; `cutOffKinds` stays.
- `ReaderContext` gains an optional `earlierFrom` (the `from` entries of the open chat's earlier model replies, filled by `assistantStore.ts`).
- The period words are the one exported pair `MONTHLY_WORDS` / `YEARLY_WORDS` of `assistantSuggest.ts`.

### The rule (`readFacts`), first answer wins

1. **Unread**, checked before anything else: quoted `from` words the kind cannot read (no number, a range, vague, no day or month, a currency not held, or value null); for `number`, quoted words that read as another number than the model's value, or two different numbers for one fact; for `month` and `day` with no `from`, the field's own text is the words, and text `monthOfWords` / `dayOfWords` cannot read is unread (today's `YYYY-MM` and due-object shapes excepted).
2. Typed → **copied**. In a field the assistant may suggest, `suggestedKeys` stays the judge of "typed". For `month` and `day` only the forms of D3 are copied; other readable typed words ("last month", "tomorrow", "March") are worked out.
3. The owner's words give the value by the kind's rule → **worked**. Without `from`: an earlier reply's `from` entry for the same field whose words, read by the kind's rule, give the current value; else the phrase in the owner's messages (never searched in a `judgement` field, day words aside).
4. By the field's policy in `SUGGEST_FIELDS`: `judgement` → passes, "Suggested"; `default` → the default, "Suggested"; `worded` → tidied wording is "Suggested", other names absent; `fact`, `needed-fact`, none → **absent**, asked about when the model sent one. A `name` first falls back to the owner's quoted words. In a change of an existing entry an unbacked value is absent whatever the policy (task change: below).

The rules of two kinds:

- `choice`: worked when the `from` words are in the owner's words (`asap` → urgent). The period words (`MONTHLY_WORDS`, `YEARLY_WORDS`), today's current-job words and a typed currency code count as copied without `from`. A typed month name backs a renewal month. Currency: § Currency words.
- `target`: the words must be the owner's own, or the quoted `from` words are used; the search stays as today. Unbacked → D9 (a sprint or link asks `What is the name of this sprint?`, `… this note?` or `… this post?`).

In a **task change** only title, description, priority, points, due date, tags and checklist may pass as "Suggested". A repeat choice is marked when its `from` words are the owner's, else passes as today with no mark. A sprint or link is a `target`. Removed tags pass as today.

Kinds: `number` price, amounts, points, renewal day; `choice` currency, period, priority, repeats, current job, renewal month (a typed month name counts); `month` spending and repayment month, start, end; `day` task due, post date (the model sends the owner's words; today's `{date|weekday|relative}` and `YYYY-MM` shapes are still read: a typed form is copied, a weekday or "today"/"tomorrow" in the owner's words is worked out); `name` titles, companies, tools, tech and post tag names, card, tag and certification names, social labels, courses, a repayment's note, a post address; `exact` links, email, resume link, badge; `drafted` description, details, about, headline, excerpt, body, note text, checklist; `target` anything naming a stored record; `plain` `leftOut`, `more`, `question`.

Policy changes: `task.title` → `judgement`; `certifications.name` → `needed-fact`; a `subscription-tags: { name: "needed-fact" }` block; every list section is a `SuggestSubject`. A `default` currency or month is marked "Suggested" as today. A post date the words do not give: a day word passes as "Suggested", a calendar date becomes today's, "Suggested". A post address the words do not give is made from the title, "Suggested".

### Currency words

Capitals and a plural "s" aside: SGD "S$", "SGD", "Singapore dollar"; USD "US$", "USD", "US dollar"; EUR "€", "EUR", "euro"; GBP "£", "GBP", "pound", "sterling", "quid"; MYR "RM", "MYR", "ringgit"; AUD "A$", "AUD", "Australian dollar", "Aussie dollar"; JPY "¥", "JPY", "yen". "$", "dollar" and "bucks" alone name none. **Unheld** (→ unread, never SGD) is a three-letter code not in this list, or the last word of an `Intl.DisplayNames` currency name of such a code that is not a word above ("baht"), when it is found in the `from` words, or typed as the code the model sent, or, with the model's currency null or unbacked, standing right after a figure in the owner's words ("15 baht").

### Reply and screen

A proposal reply of every kind may carry a top-level `marks: ReplyMarks`, and has no `marks` key when nothing was worked out. `suggested` stays where it is and is added to the task edit. `assistantClient.ts` accepts `marks` through `isReplyMarks`. Only `AssistantCardParts.tsx` shows it: `markOf(marks, key)` gives a `worked` prop of `Line`, `Changed` and a `Rows` row, shown as text after the value, every mark of a row in list order (a new class in `panel.module.css`, tokens only, may wrap). Row keys are the sections' existing row keys (`price`, `currency`, `startMonth`, `tools`, `dueDate`, `about`, `title`, `amount`, `month`).

### Visible text

- `Worked out from "<words>"`.
- `"<words>" was not understood. What is the <fact> of <target>?` (`What are the a and b of …?` for several). `<target>` is `the <noun> "<label>"` or `this <noun>`, as `missingQuestion` builds it.
- Fact words: name, price, currency, billing period, renewal day, renewal month (subscription), month (others), amount, due date, date, priority, points, start month, end month, title, company, category name, tag, tech name, tool name, link, badge, GitHub link, demo link, email address, resume link, note, `<Label> address`.
- A subscription question with an unread month replies `ask`: `"<words>" was not understood. What is the month of this question?`. Its unbacked month is the current one; its unbacked card gets the card question. An unbacked currency of a month's spending is dropped (the card's is used); a backed one that differs keeps today's problem.
- Facts are named in the section's field order (else the order of the guard's keys); `repeats` is named repeat.
- In a change of an existing entry the entry is found first (not found and which-one come before any fact question), and a question names its stored label.
- The subscription payment and tag resolvers keep today's denial rule: a not-set word with no denial word in the owner's words asks the section's payment or tag question; an untyped "cash" is dropped.
- The "Try rewording it" texts stay only for a reply that cannot be read (not JSON, wrong shape, emoji, over a shape limit) and, in this slice, D11.

### Instruction text (`answer.ts`)

One constant of wording rules, said once for every kind: quote in `from` the owner's words each value came from; send `value` null with the words when not understood; for a month or day copy the owner's words and never work out a date; figures as digits; `$`, dollars and bucks mean null currency; a short form or obvious typo may be written out. Sentences that become false ("exactly as typed", "Write months as YYYY-MM", "copy it as typed" for names) are removed. Every phrase an older spec asserts stays, as do `max_tokens` 1536 and the user message layout.

### Must not

No route, table, migration, setting or dependency; no stored data sent to the answer service beyond today's; nothing saved before Approve; no change to Ask, Study or Summary; no public page.

## 4. Test rows

Unless a row says otherwise: signed-in owner, clock 15 January 2027 in Singapore, the answer stand-in holds the scripted reply, `POST /api/admin/assistant/`. "`from` f=w" means `{"field":"f","words":"w"}`. Module rows import by relative path. `marks` is compared with `arrayContaining` and no extra entry.

| ID | Scenario | Method | Start | Action | Expected |
| --- | --- | --- | --- | --- | --- |
| E2E-01 | worked out | e2e | modules | `readNumber` of `fifteen`, `1.2k`, `5k`, `twenty-one`, `5,000`, `S$15`, `about fifteen`, `five or six thousand`, `a few bucks`, `sometime` | 15, 1200, 5000, 21, 5000, 15, 15, range, vague, null; `numberPhrases("led three people by half")` holds 3 and 0.5 |
| E2E-02 | worked out | e2e | modules, today 2027-01-15 (a Friday) | `dayOfWords` of `tomorrow`, `yesterday`, `in 2 weeks`, `friday`, `next friday`, `last friday`, `3 February`, `5 December`, `30 February 2027`, `sometime soon` | 01-16, 01-14, 01-29, 01-22, 01-22, 01-08, 2027-02-03, 2026-12-05, null, null |
| E2E-03 | worked out | e2e | modules, today 2027-01-15 | `monthOfWords` of `this month`, `last month`, `last March`, `March last year`, `Mar 25`, `since March 2025`, `the other week`, `March or April` | 2027-01, 2026-12, 2026-03, 2026-03, 2025-03, 2025-03, null, null |
| E2E-04 | short form | e2e | modules | `backsName` for (`JavaScript`,`add js to frontend`), (`AWS Certified Solutions Architect - Associate`,`passed my aws saa`), (`Binary search trees`,`Binary serch trees`), (`Acme Pte Ltd`,`acme`), (`Globex`,`delete my Acme job`), (`Other Name`,`add a cert called Quarterly`) | non-null and naming `js`; non-null holding `saa`; `serch`; null; null; null; `wordFit("ab","abc")` is null |
| E2E-05 | — | — | — | — | — |
| E2E-06 | question about a month | e2e | card "DBS Altitude" (SGD) with 420 recorded for 2026-12 and 100 for 2027-01, income SGD 3000, no subscriptions | "what did I spend on dbs last month" → `sub-question` card-month, source `dbs`, month `last month`; then "what's left over this month" → left-over, month `this month` | reason `answer`: `DBS Altitude, December 2026: SGD 420.00.`; then `Left over in January 2027: SGD 2,900.00.`; no proposal; stored data unchanged |
| E2E-07 | part named | e2e | modules | `readFacts` with a currency from `currency=baht` value `THB`; a number from words `five or six`; `factQuestion("monthly income", null, [{key:"amount",words:"five or six"}], [])` | currency unread; amount unread; `"five or six" was not understood. What is the amount of this monthly income?` |
| E2E-08 | worked out | e2e | modules | `parseModelText` of a task reply with a valid `from`, and with `from: "x"`; `isReplyMarks` of `{worked:[{key:"price",words:"fifteen"}]}` and `{worked:[{key:1}]}` | `from` read and absent from `value`; malformed gives no `from` and the same kind; true, false; `workedText` gives `Worked out from "fifteen"` |
| E2E-09 | short form | e2e | modules | `checkDraftedText`: "I have 5 years of experience." with owner words "…say I have five years…"; "Cut time by 50%" with "cut report time by half"; "Led 40 farms" with "led farms"; "See https://example.com" with "see the site" | worked `five`/value `5` and no unbacked; no unbacked; unbacked 40; unbacked link |
| E2E-10 | worked out | e2e | card "DBS Altitude"; browser 375 wide | "I spent 1.2k on DBS last month" → `spend-set` source `DBS`, month `last month`, amount 1200, `from` amount=1.2k, month=last month | card shows "DBS Altitude", "December 2026", "SGD 1,200.00", `Worked out from "1.2k"` and `Worked out from "last month"`, no horizontal scroll; no amount stored until Approve; after Approve 1200 for 2026-12 |
| E2E-11 | worked out | e2e | no income | "I now earn 5k a month" → `income-set` 5000, currency null, `from` amount=5k | amount 5000, currency SGD, worked `amount` "5k", `suggested` `["currency"]` |
| E2E-12 | worked out | e2e | E2E-11's reply as an earlier turn | follow-up "make it SGD" → `income-set` 5000 `SGD`, no `from` | `marks.worked` still `amount` "5k"; no `suggested` |
| E2E-13 | part named | e2e | card "DBS Altitude" | "I spent 200 on DBS the other week" → source `DBS`, month `the other week`, amount 200; "I now earn five or six thousand a month" → amount 5500, `from` amount=five or six | reason `ask`: `"the other week" was not understood. What is the month of the spending "DBS Altitude"?`; `"five or six" was not understood. What is the amount of this monthly income?`; for "what did I spend on dbs the other week" (`sub-question` card-month, month `the other week`): `"the other week" was not understood. What is the month of this question?`; no card; nothing stored |
| E2E-14 | — | — | — | — | — |
| E2E-15 | short form | e2e | tech category "Frontend" | "add js to frontend" → `list-edit` tech-stack target `Frontend`, `addTools:["JavaScript"]`, `from` addTools=js value JavaScript | `list-edit`, tools hold `JavaScript`, worked `{key:"tools", words:"js", value:"JavaScript"}`; nothing stored |
| E2E-16 | short form | e2e | no certification | "passed my aws saa" → `cert-add` name `AWS Certified Solutions Architect - Associate`, link and badge null, `from` name=aws saa | `list-add` with that name, worked `name` "aws saa" |
| E2E-17 | short form | e2e | project "Garden tracker" | "rename the Garden tracker project to Gradening planner" → `list-edit` set title `Gardening planner`, `from` title=Gradening | after title "Gardening planner", worked `title` "Gradening" |
| E2E-18 | worked out | e2e | experience "Developer" at "Acme Pte Ltd", start 2024-01 | "change the start month of the Acme Pte Ltd job to last March" → `list-edit` set start `last March` | after `startMonth` "2026-03", worked `startMonth` "last March" |
| E2E-19 | worked out | e2e | none | "I just signed up for netflix, fifteen a month, comes out on the 3rd" → `sub-add` Netflix, 15, currency null, monthly, day 3, `from` price=fifteen; and "add netflix, 15 ringgit a month, renews on the 3rd" → currency `MYR`, `from` currency=ringgit | price 15, worked `price` "fifteen", `suggested` `["name","currency"]`; currency MYR, worked `currency` "ringgit" |
| E2E-20 | worked out | e2e | card "DBS Altitude" | "jo paid me back twenty on dbs" → `repay-add` jo, 20, source `dbs`, month null, `from` amount=twenty; "add a card called maybank in ringgit" → `card-add` Maybank `MYR`, `from` currency=ringgit | amount 20, month 2027-01, worked `amount` "twenty", `suggested` `["month"]`; card currency MYR, worked `currency` "ringgit"; nothing stored |
| E2E-21 | short form | e2e | subscription tag "Streaming" | "rename the Streaming tag to Entertanment" → `sub-tag-edit` target `Streaming`, set name `Entertainment`, `from` name=Entertanment | after "Entertainment", worked `name` "Entertanment" |
| E2E-22 | exact values [guard] | e2e | none | "add Netflix, SGD 15 a month, renews on the 3rd" → Netflix, 15, SGD, monthly, 3 | body has no `marks` and no `suggested`; no subscription stored; the message sent to the stand-in holds no stored value |
| E2E-23 | asked, never guessed | e2e | none | "add netflix, monthly, renews on the 3rd" with model price 15.98; "add netflix, a few bucks a month, on the 3rd" with price 3, `from` price=a few bucks; "add netflix, fifteen a month" with price 15, day 1, `from` price=fifteen | reason `ask`: `What is the price of the subscription "netflix"?`; `"a few bucks" was not understood. What is the price of the subscription "netflix"?`; `What is the renewal day of the subscription "netflix"?` (scripted name `netflix`); no card; nothing stored |
| E2E-24 | part named | e2e | none | "add netflix, 15 baht a month, renews on the 3rd" → name `Netflix`, 15, `THB`, monthly, 3, `from` currency=baht | `"baht" was not understood. What is the currency of the subscription "Netflix"?`, never SGD, no card |
| E2E-25 | — | — | — | — | — |
| E2E-26 | short form | e2e | profile saved | "change my about text to say I have five years of experience" → `profile-edit` addAbout `["I have 5 years of experience."]`, `from` addAbout=five years | `profile-edit`, worked `{key:"about", words:"five years", value:"5"}`; profile unchanged |
| E2E-27 | short form | e2e | none | "add a blog post titled My frist home server" → `post-add` title `My first home server`, other fields null or empty, `from` title=frist | title "My first home server", slug "my-first-home-server", status Draft, worked `title` "frist", `suggested` holds `slug`, `date`, not `title` |
| E2E-28 | asked, never guessed | e2e | profile saved | "change my email to my work one" → `profile-edit` set email `work@example.com` | `ask`: `What is the email address of this profile?`; profile unchanged |
| E2E-29 | short form | e2e | a note in course "Algorithms" | "add a study note called Binary serch trees for the course Algorithms" → `note-add` `Binary search trees`, `Algorithms`, text `## Binary search trees`, `from` title=serch | title "Binary search trees", worked `title` "serch"; no note added |
| E2E-30 | worked out | e2e | task "Book dentist appointment" | "move the due date of Book dentist appointment to tomorrow" → `edit` set due `tomorrow`; Approve in the browser | card shows the due date as `formatDay("2027-01-16")` and `Worked out from "tomorrow"`; the task's due date changes only after Approve, to 2027-01-16 |
| E2E-31 | part named | e2e | the same task | "make Book dentist appointment due sometime soon" → `edit` set due `sometime soon` | `ask`: `"sometime soon" was not understood. What is the due date of the task "Book dentist appointment"?`; task unchanged |
| E2E-32 | — | e2e | source files | read every file under `src/` | no file other than `assistantText.ts` and `assistantWorkedOut.ts` names `typedChecks`, `typedInLenient`, `typedExactly`, `numberTokens`, `CURRENT_WORDS` or `FieldRole`; none names `proseSafe`, `proseTyped`, `figuresTyped`, `newTextTyped`; only `assistantDraft.ts` among `assistant*` files holds `https?:` |
| E2E-33 | refused [guard] | e2e | signed out, then another Google account | send "I spent 1.2k on DBS last month" | refused as today; stand-in received nothing; nothing stored |
| E2E-34 | worked out | e2e | none | "add a task to call the bank on friday, worded by you" → `task` title `Phone the bank`, due `friday` | `marks.worked` `dueDate` "friday", `suggested` holds `title`, not `dueDate`; dueDate 2027-01-22 |
| E2E-35 | worked out | e2e | any instruction | read what the stand-in received; read `CLAUDE.md`, `Reference.md`, `docs/features/OVERVIEW.md` and the three amended intents | system text holds `never work out a date yourself` and `"from"`, not `exactly as typed`; `max_tokens` 1536; each document holds `worked out from the owner's words` |

## 8. Steps

Every Step that names an older spec: change only the assertions listed (and an expected `marks` key, mark text or "Suggested" entry where the new rule adds one to an exact comparison); keep every nothing-saved and nothing-sent assertion. "Asks X" means reason `ask` with `factQuestion`'s text for fact X.

### Step 1 — The site reads figures, days, months and short forms from words

- **Tests:** E2E-01, E2E-02, E2E-03, E2E-04, E2E-06
- **Depends on:** none
- **Files:**
  - add `src/lib/admin/assistantNumbers.ts`
  - add `src/lib/admin/assistantDay.ts`
  - add `src/lib/admin/assistantWordFit.ts`
  - change `src/lib/admin/assistantMonth.ts`
  - change `src/lib/admin/assistant.ts`
  - change `src/lib/admin/assistantPosts.ts`
  - change `e2e/assistant-manages-friend-repayments.spec.ts`
  - add `e2e/assistant-works-out-values-from-wording.spec.ts`
- **Risk:** low — pure readers; one month reader gains forms.
- **Verify:**
  - `npx playwright test e2e/assistant-works-out-values-from-wording.spec.ts -g "E2E-01|E2E-02|E2E-03|E2E-04|E2E-06"` → 5 passed
  - `npx playwright test e2e/assistant-records-income-and-spending.spec.ts e2e/assistant-adds-task.spec.ts e2e/assistant-manages-friend-repayments.spec.ts --workers=1` → all pass
- **Stop-if:** `monthOfWords` callers need a different answer for a month it reads today.
- **Notes:** Older assertion: friend-repayments E2E-05, the `last month` row shows the month before the test's current Singapore month, has no problem and Approve is enabled; the `March 1999` row is unchanged.

### Step 2 — One rule for a value, a draft check, the question and the envelope

- **Tests:** E2E-07, E2E-08, E2E-09
- **Depends on:** Step 1
- **Files:**
  - add `src/lib/admin/assistantWorkedOut.ts`
  - add `src/lib/admin/assistantDraft.ts`
  - change `src/lib/admin/assistantQuestion.ts`
  - change `src/lib/admin/assistantParse.ts`
  - change `src/lib/admin/assistantText.ts`
  - change `src/lib/admin/assistantSuggest.ts`
  - change `src/lib/admin/assistantMonth.ts`
  - change `e2e/assistant-works-out-values-from-wording.spec.ts`
- **Risk:** high — implements "never invented" of impact.md.
- **Verify:**
  - `npx playwright test e2e/assistant-works-out-values-from-wording.spec.ts -g "E2E-03|E2E-07|E2E-08|E2E-09"` → 4 passed (E2E-03 is Step 1's, unchanged)
- **Stop-if:** a module here needs a section module or `@/` import at run time.
- **Notes:** No reader calls the new code yet. `assistantSuggest.ts` only exports the period words here; policies change with their readers.
  1. A figure is typed only as the whole figure in the owner's words: "120k" never types 12, 120 or 1; "150k" never types 15; "1.5k" never types 1 or 1.5; "1,200" types 1200 only. E2E-07's test also asserts: model value 12, words "set my income to 120k", no `from` → 12 is not copied.
  2. `checkDraftedText`: a figure written in the same form in the owner's words or in `backing` (capitals and commas aside), k and m endings included, is backed with no mark; only a changed form ("15k" to "15,000", "five" to "5") is marked. E2E-09's test also asserts: backing "Grew to 15k users", draft "Grew to 15k users worldwide" → no unbacked entry and no mark.
  3. No function fills an argument it was given: the walk over nested fields returns its own result, the caller merges the results, and handling one field's outcome is its own small function. No function over 60 lines.
  4. The judge of "typed" (`suggestedKeys`) is asked with the key of `SUGGEST_FIELDS` that supplied the policy, also when the declared card row has another name.
  5. A number that starts a heading is skipped only when ".", ")" or ":" follows it, or when it follows step, part, phase, chapter or section and that word starts the line (after blanks, heading, list or bold marks). "## 40 farms led" is checked. E2E-09's test also asserts: draft "During the beta phase 300 users signed up.", words "say the beta went well" → unbacked figure "300".
  6. The bare word "may" is a month only with a year, or after in, since, from, until, till, to, by, last, this or next.
  7. When the quoted words name a month, a renewal month is worked out only when it is that month; otherwise it is unread.
  8. `monthTyped` and the current-job words end with one home, the worked-out module: Step 4 exports them and deletes the copies in `assistantListFields.ts`.
  9. Start from the last attempt in `.run-logs/assistant-works-out-values-from-wording/briefs/previous/`. Test author: apply `tests.patch.txt`, then add the cases of notes 5, 10 and 11. Implementer: copy each `<name>.ts.txt` to `src/lib/admin/<name>.ts` and change only what notes 5 and 10 to 15 need.
  10. One definition of a typed figure, used by `readFacts` and `checkDraftedText`: a written figure counts only when the `numberPhrases` phrase covering it has the same value and is that figure alone. So "120 thousand" never types 120, "5 hundred" never 5, "2 million" never 2; k and m forms follow. E2E-07's test also asserts, words "set my income to 120 thousand": model 120 is not copied; model 120000 is worked from "120 thousand".
  11. A draft figure in the same form in the owner's words or `backing` is backed only when its covering phrase there has the same value as the draft's own covering phrase. "15k" backs "15k", "2 million" backs "2 million". E2E-09's test also asserts: draft "2 users" against "2 million users" is unbacked.
  12. In a change of an entry, a null currency quoted only from "$", "dollar(s)" or "bucks" is no currency change: it is left out, never `absent`, so not asked about.
  13. "Sept" is read as September wherever a month name is: `monthOfWords` (`assistantMonth.ts`) and the month pattern of `assistantWorkedOut.ts` (`dayOfWords` reads it already). Nothing else `monthOfWords` reads changes.
  14. A bare weekday from the model is read with the owner's "last" or "next" before it, when the owner wrote one.
  15. A figure backed only by the stored text (`backing`) has no mark, in any form; note 2's mark is for a form changed from the owner's words.

### Step 3 — Marks reach the screen, for income and a month's spending

- **Tests:** E2E-10, E2E-11, E2E-12, E2E-13
- **Depends on:** Step 2
- **Files:**
  - change `src/lib/admin/assistantWorkedOut.ts`
  - change `src/lib/admin/assistantFamily.ts`
  - change `src/lib/server/assistantStore.ts`
  - change `src/lib/admin/assistantClient.ts`
  - change `src/lib/admin/assistantMoney.ts`
  - change `src/lib/admin/assistantAnswers.ts`
  - change `src/app/components/admin/AssistantCardParts.tsx`
  - change `src/app/components/admin/AssistantMoneyCards.tsx`
  - change `src/app/components/admin/AssistantChat.tsx`
  - change `src/app/components/admin/panel.module.css`
  - change `e2e/assistant-records-income-and-spending.spec.ts`
  - change `e2e/assistant-answers-subscription-questions.spec.ts`
  - change `e2e/assistant-manages-all-subscriptions-acceptance.spec.ts`
  - change `e2e/assistant-works-out-values-from-wording.spec.ts`
- **Risk:** high — implements "never invented" for money figures.
- **Verify:**
  - `npx playwright test e2e/assistant-works-out-values-from-wording.spec.ts -g "E2E-10|E2E-11|E2E-12|E2E-13"` → 4 passed
  - `npx playwright test e2e/assistant-records-income-and-spending.spec.ts e2e/assistant-answers-subscription-questions.spec.ts e2e/assistant-manages-all-subscriptions-acceptance.spec.ts --workers=1` → all pass
- **Stop-if:** `parseModelText`'s `from` cannot reach a family reader through `ReplyFamily.read`.
- **Notes:** `ReplyFamily` gains optional `facts` (required in Step 8). `assistantClient.ts` accepts an optional top-level `marks` on every proposal kind (task, list, profile, post, note, income, spending), so Steps 4 to 8 need no guard change for it. `AssistantChat.tsx` hands `reply.marks` to the two money builders; the list, post and note builders already get the whole reply. Older assertions: records-income E2E-10: "set my monthly income" with a model amount asks the amount; a model `USD` nobody typed gives an SGD proposal marked "Suggested" (update the card and message counts). E2E-14: a card nobody typed gets the existing card question. answers E2E-10 third case gets the card question. records-income E2E-07, the `CHF` case: asks currency (`"CHF" was not understood. What is the currency of this monthly income?`), no card is added (six cards; adjust the card and message counts); the other six cases are unchanged. A quoted range or vague amount that stops inside a longer figure ("five or six" of "five or six thousand", E2E-13) is unread by the shared rule in `assistantWorkedOut.ts`, not by a check of its own in `assistantMoney.ts`.

### Step 4 — Experience, projects, tech stack and certifications take everyday wording

- **Tests:** E2E-15, E2E-16, E2E-17, E2E-18
- **Depends on:** Step 3
- **Files:**
  - change `src/lib/admin/assistantSectionKit.ts`
  - change `src/lib/admin/assistantWorkedOut.ts`
  - change `src/lib/admin/assistantListSections.ts`
  - change `src/lib/admin/assistantListFields.ts`
  - change `src/lib/admin/assistantListKinds.ts`
  - change `src/lib/admin/assistantLists.ts`
  - change `src/lib/admin/assistantReader.ts`
  - change `src/lib/admin/assistantSuggest.ts`
  - change `src/lib/admin/assistantSectionExperience.ts`
  - change `src/lib/admin/assistantSectionProjects.ts`
  - change `src/lib/admin/assistantSectionTechStack.ts`
  - change `src/lib/admin/assistantSectionCertifications.ts`
  - change `src/app/components/admin/AssistantListCards.tsx`
  - change `e2e/assistant-manages-certifications.spec.ts`
  - change `e2e/assistant-manages-other-lists.spec.ts`
  - change `e2e/assistant-suggests-list-fields.spec.ts`
  - change `e2e/assistant-fills-missing-fields-acceptance.spec.ts`
  - change `e2e/assistant-works-out-values-from-wording.spec.ts`
- **Risk:** high — implements "never invented" for list entries.
- **Verify:**
  - `npx playwright test e2e/assistant-works-out-values-from-wording.spec.ts -g "E2E-15|E2E-16|E2E-17|E2E-18"` → 4 passed
  - `npx playwright test e2e/assistant-manages-certifications.spec.ts e2e/assistant-manages-other-lists.spec.ts e2e/assistant-suggests-list-fields.spec.ts e2e/assistant-fills-missing-fields-acceptance.spec.ts --workers=1` → all pass
- **Stop-if:** the four remaining sections cannot keep their current `role` path beside `fact`.
- **Notes:** `SectionField` gains optional `fact` and the reader uses `readFacts` for a section that declares it; Step 5 removes `role`. A `month` field accepts any text. Drafted fields go through `checkDraftedText`. When `assistantListFields.ts` moves over, `assistantWorkedOut.ts` exports `monthTyped` and the current-job words, and the older copies in `assistantListFields.ts` are deleted in this Step. Older assertions. certifications E2E-09: the blank-name add answers reason `ask`, `What is the name of this certification?`, with no proposal. certifications E2E-10, in order: asks link; asks badge; asks name; asks link; asks name; the untyped `leftOut` gives a proposal with no note. other-lists E2E-14: asks GitHub link; asks title; asks name; asks start month; asks end month; asks end month; asks start month; the two drafted rows stay unclear; untyped `leftOut` gives a proposal; 40 farms stays unclear. E2E-15: `start: "March 2024"` asks company. suggests-list E2E-07: RA2 asks start month; Globex asks company; Cloud Architect asks title; github asks GitHub link; drafted rows stay unclear. fills ACC-14: company asks company; github asks GitHub link.

### Step 5 — Subscriptions, tags, cards and repayments take everyday wording

- **Tests:** E2E-19, E2E-20, E2E-21, E2E-22, E2E-23, E2E-24
- **Depends on:** Step 4
- **Files:**
  - change `src/lib/admin/assistantSectionKit.ts`
  - change `src/lib/admin/assistantListFields.ts`
  - change `src/lib/admin/assistantLists.ts`
  - change `src/lib/admin/assistantReader.ts`
  - change `src/lib/admin/assistantSuggest.ts`
  - change `src/lib/admin/assistantSectionSubscriptions.ts`
  - change `src/lib/admin/assistantSectionSubscriptionTags.ts`
  - change `src/lib/admin/assistantSectionSpendingCards.ts`
  - change `src/lib/admin/assistantSectionSpendingOffsets.ts`
  - change `src/lib/admin/assistantSubscriptionTag.ts`
  - change `src/app/components/admin/AssistantListCards.tsx`
  - change `e2e/assistant-manages-subscriptions.spec.ts`
  - change `e2e/assistant-manages-subscription-tags.spec.ts`
  - change `e2e/assistant-manages-spending-cards.spec.ts`
  - change `e2e/assistant-manages-friend-repayments.spec.ts`
  - change `e2e/assistant-sets-subscription-payment.spec.ts`
  - change `e2e/assistant-suggests-note-and-subscription-fields.spec.ts`
  - change `e2e/assistant-fills-missing-fields-acceptance.spec.ts`
  - change `e2e/assistant-manages-all-subscriptions-acceptance.spec.ts`
  - change `e2e/assistant-works-out-values-from-wording.spec.ts`
- **Risk:** high — implements "never invented" for prices, currencies and days.
- **Verify:**
  - `npx playwright test e2e/assistant-works-out-values-from-wording.spec.ts -g "E2E-19|E2E-20|E2E-21|E2E-22|E2E-23|E2E-24"` → 6 passed
  - `npx playwright test e2e/assistant-manages-subscriptions.spec.ts e2e/assistant-manages-subscription-tags.spec.ts e2e/assistant-manages-spending-cards.spec.ts e2e/assistant-manages-friend-repayments.spec.ts e2e/assistant-sets-subscription-payment.spec.ts e2e/assistant-suggests-note-and-subscription-fields.spec.ts e2e/assistant-fills-missing-fields-acceptance.spec.ts e2e/assistant-manages-all-subscriptions-acceptance.spec.ts --workers=1` → all pass
- **Stop-if:** a section's `typed` extra guards something `readFacts` cannot express (the dropped untyped "cash" payment stays as it is).
- **Notes:** `fact` becomes required; `role`, `FieldRole` and the `typed` extras go. Older assertions (the facts asked are every one the words do not give). subscriptions E2E-06: name, price, period, day, month rows ask that fact; `currency: "USD"` and untyped `leftOut` give a proposal (currency per D4); `target: "Disney"` asks name; shape, emoji and cut-off rows stay unclear. suggests-note-and-subscription E2E-13: rows ask price and day; propose with SGD "Suggested"; ask day; ask period and renewal month; ask name. E2E-27, E2E-28: ask billing period. fills ACC-14 three subscription rows likewise. cards E2E-15: asks name; SGD "Suggested" proposal; asks currency. repayments E2E-14: asks note; asks amount; card question; current month "Suggested" proposal; asks amount. The unheld code `CHF` asks currency, with no proposal or card: subscriptions E2E-04 and E2E-21 `CHF` rows (the other rows are unchanged), cards E2E-04's `CHF` add, and the cards test that sends "add a card Zed in CHF" (three add cards stay).

### Step 6 — The profile and blog posts take everyday wording

- **Tests:** E2E-26, E2E-27, E2E-28
- **Depends on:** Step 5
- **Files:**
  - change `src/lib/admin/assistantProfile.ts`
  - change `src/lib/admin/assistantPosts.ts`
  - change `src/app/components/admin/AssistantProfileCard.tsx`
  - change `src/app/components/admin/AssistantPostCards.tsx`
  - change `src/app/components/admin/AssistantChat.tsx`
  - change `src/lib/server/answer.ts`
  - change `e2e/assistant-edits-profile.spec.ts`
  - change `e2e/assistant-drafts-blog-posts.spec.ts`
  - change `e2e/assistant-suggests-profile-and-post-fields.spec.ts`
  - change `e2e/assistant-fills-missing-fields-acceptance.spec.ts`
  - change `e2e/overview-assistant-acceptance.spec.ts`
  - change `e2e/assistant-works-out-values-from-wording.spec.ts`
- **Risk:** high — implements "never invented" for addresses, links and drafted text.
- **Verify:**
  - `npx playwright test e2e/assistant-works-out-values-from-wording.spec.ts -g "E2E-26|E2E-27|E2E-28"` → 3 passed
  - `npx playwright test e2e/assistant-edits-profile.spec.ts e2e/assistant-drafts-blog-posts.spec.ts e2e/assistant-suggests-profile-and-post-fields.spec.ts e2e/assistant-fills-missing-fields-acceptance.spec.ts e2e/overview-assistant-acceptance.spec.ts --workers=1` → all pass
- **Stop-if:** `slugOf` cannot be handed to `readFacts` as `compare`.
- **Notes:** `AssistantChat.tsx` hands `reply.marks` to `profileEditSpec`. `answer.ts`: only name the list sections `subscription-tags`, `spending-cards` and `spending-offsets` in the existing subscription tag, card and repayment sentences of `ASSISTANT_SYSTEM_TEXT` (E2E-ACC-20 of the overview acceptance spec fails on this since before the feature); the wording rules are Step 9's. A changed older test keeps its title. Older assertions. edits-profile E2E-07: email, resume link, social address ask; untyped `leftOut` gives a proposal; drafted figure and link stay unclear; shape rows unchanged. suggests-profile E2E-05: name and email ask. blog-posts: untyped address gives the title's address "Suggested"; untyped date gives today "Suggested"; "1 December 2026" gives 2026-12-01; E2E-10 title, tags, date rows ask; "5 December" gives 2026-12-05 marked; untyped `leftOut` proposes. suggests-post: "tomorrow" gives 2026-12-12 and "5 December" today, both "Suggested"; E2E-13 address and date rows propose. fills ACC-14: email asks; untyped post date proposes today.

### Step 7 — Study notes take everyday wording

- **Tests:** E2E-29
- **Depends on:** Step 6
- **Files:**
  - change `src/lib/admin/assistantNotes.ts`
  - change `src/app/components/admin/AssistantNoteCards.tsx`
  - change `e2e/assistant-writes-study-notes.spec.ts`
  - change `e2e/assistant-names-main-topic.spec.ts`
  - change `e2e/assistant-suggests-note-and-subscription-fields.spec.ts`
  - change `e2e/assistant-works-out-values-from-wording.spec.ts`
- **Risk:** high — implements "never invented" for courses and note text.
- **Verify:**
  - `npx playwright test e2e/assistant-works-out-values-from-wording.spec.ts -g "E2E-29"` → 1 passed
  - `npx playwright test e2e/assistant-writes-study-notes.spec.ts e2e/assistant-names-main-topic.spec.ts e2e/assistant-suggests-note-and-subscription-fields.spec.ts --workers=1` → all pass
- **Stop-if:** the note's word rule cannot stay as one function `noteWordsTyped` beside `checkDraftedText`.
- **Notes:** The word rule (every longer word typed, no untyped heading) stays; only figures and links move. Older assertions: writes E2E-05 course "Physics" gets the course question, untyped `leftOut` proposes; suggests-note E2E-05 course gets the course question, the untyped new title in the rename asks title; main-topic E2E-12 gets the existing main-topic question.

### Step 8 — Tasks take everyday wording, and every reply kind declares its facts

- **Tests:** E2E-30, E2E-31, E2E-32, E2E-33, E2E-34
- **Depends on:** Step 7
- **Files:**
  - change `src/lib/admin/assistant.ts`
  - change `src/lib/admin/assistantEdit.ts`
  - change `src/lib/admin/assistantTaskState.ts`
  - change `src/lib/admin/assistantTaskWire.ts`
  - change `src/lib/admin/assistantSuggest.ts`
  - change `src/lib/admin/assistantReader.ts`
  - change `src/lib/admin/assistantText.ts`
  - change `src/lib/admin/assistantFamily.ts`
  - change `src/lib/admin/assistantQuestion.ts`
  - change `src/lib/admin/assistantLists.ts`
  - change `src/lib/admin/assistantProfile.ts`
  - change `src/lib/admin/assistantPosts.ts`
  - change `src/lib/admin/assistantNotes.ts`
  - change `src/lib/admin/assistantMoney.ts`
  - change `src/lib/admin/assistantAnswers.ts`
  - change `src/lib/admin/assistantSectionSubscriptions.ts`
  - change `src/lib/admin/assistantSubscriptionTag.ts`
  - change `src/lib/server/assistantStore.ts`
  - change `src/lib/admin/assistantClient.ts`
  - change `src/app/components/admin/AssistantChangeCards.tsx`
  - change `src/app/components/admin/AssistantChat.tsx`
  - change `e2e/assistant-adds-task.spec.ts`
  - change `e2e/assistant-edits-and-deletes-tasks.spec.ts`
  - change `e2e/assistant-suggests-task-fields.spec.ts`
  - change `e2e/assistant-suggest-typed-values.spec.ts`
  - change `e2e/assistant-asks-when-unsure.spec.ts`
  - change `e2e/assistant-chat-follow-ups.spec.ts`
  - change `e2e/assistant-fills-missing-fields-acceptance.spec.ts`
  - change `e2e/overview-assistant-acceptance.spec.ts`
  - change `e2e/assistant-works-out-values-from-wording.spec.ts`
- **Risk:** high — implements "nothing invented" for tasks and the owner-only check row.
- **Verify:**
  - `npx playwright test e2e/assistant-works-out-values-from-wording.spec.ts -g "E2E-30|E2E-31|E2E-32|E2E-33|E2E-34"` → 5 passed
  - `npx playwright test e2e/assistant-adds-task.spec.ts e2e/assistant-edits-and-deletes-tasks.spec.ts e2e/assistant-suggests-task-fields.spec.ts e2e/assistant-suggest-typed-values.spec.ts e2e/assistant-asks-when-unsure.spec.ts e2e/assistant-chat-follow-ups.spec.ts e2e/assistant-fills-missing-fields-acceptance.spec.ts e2e/overview-assistant-acceptance.spec.ts --workers=1` → all pass
- **Stop-if:** a family still needs `kinds` once `facts` is required.
- **Notes:** `TASK_FACTS` in `assistant.ts`; `ReplyFamily.facts` replaces `kinds`; `typedChecks` is deleted. `assistantSectionSubscriptions.ts` and `assistantSubscriptionTag.ts` call `typedIn` in place of `typedInLenient` (E2E-32). `AssistantChat.tsx` hands `reply.marks` to `proposalSpec` and `taskEditSpec`. Task tags keep today's rule on an add (board tags pass, others kept only when typed); an edit's new tag neither on the board nor typed asks tag. `due` accepts plain words beside today's objects. Older assertions: edits E2E "Quarterly taxes" row asks name; where a task title is not in the instruction, `suggested` gains `title`. overview-assistant-acceptance reads the claimed kinds as `Object.keys(family.facts)`.

### Step 9 — The model is told the new wording rules, and the documents say them

- **Tests:** E2E-35
- **Depends on:** Step 8
- **Files:**
  - change `src/lib/server/answer.ts`
  - change `CLAUDE.md`
  - change `Reference.md`
  - change `docs/features/OVERVIEW.md`
  - change `docs/requirements/overview-assistant-intent.md`
  - change `docs/requirements/assistant-fills-missing-fields-intent.md`
  - change `docs/requirements/assistant-manages-all-subscriptions-intent.md`
  - change `e2e/assistant-works-out-values-from-wording.spec.ts`
- **Risk:** low — instruction and documents only.
- **Verify:**
  - `npx playwright test e2e/assistant-works-out-values-from-wording.spec.ts` → all pass
  - `npx playwright test e2e/assistant-suggests-task-fields.spec.ts e2e/assistant-suggests-list-fields.spec.ts e2e/assistant-suggests-note-and-subscription-fields.spec.ts e2e/assistant-suggests-profile-and-post-fields.spec.ts e2e/assistant-manages-friend-repayments.spec.ts e2e/assistant-manages-other-lists.spec.ts e2e/assistant-manages-certifications.spec.ts e2e/overview-assistant-acceptance.spec.ts --workers=1` → all pass
- **Stop-if:** an older spec asserts a sentence that the Contract removes.
- **Notes:** Each document gets one amendment holding the phrase `worked out from the owner's words` (marked with those words; replaces the exact-words rule; in the intents, dated and pointing to `assistant-understands-free-wording-intent.md` §4). Keep the phrases older specs read in these documents.

### Step 10 — thermos fix (B1): one currency, mark and reply rule for all readers

- **Tests:** B1-01 to B1-06, below.
- **Depends on:** Step 9
- **Files:**
  - change `src/lib/admin/assistantWorkedOut.ts`
  - change `src/lib/admin/assistantDraft.ts`
  - change `src/lib/admin/assistantReader.ts`
  - change `src/lib/admin/assistantListFields.ts`
  - change `src/lib/admin/assistantLists.ts`
  - change `src/lib/admin/assistantNotes.ts`
  - change `src/lib/admin/assistantPosts.ts`
  - change `src/lib/admin/assistantProfile.ts`
  - change `src/lib/admin/assistantQuestion.ts`
  - change `src/lib/admin/assistantText.ts`
  - change `src/lib/admin/assistantWordFit.ts`
  - change `src/lib/admin/assistantMonth.ts`
  - change `src/lib/admin/assistantNumbers.ts`
  - change `src/lib/admin/assistant.ts`
  - change `src/lib/admin/assistantEdit.ts`
  - add `e2e/assistant-understands-free-wording-thermos-b1.spec.ts`
- **Risk:** high — "never invented".
- **Done when:**
  - `assistantWorkedOut.ts` asks, before any held pattern and whatever the model sends, on an unheld `Intl.DisplayNames` name (two words or more, any capitals or plural, never a held one) or `HK$`, `NZ$`, `CA$`, `C$` (D4 wins).
  - `assistantReader.ts` alone declares `Heard` (no `Said`, `EditHeard` renamed), its builder and the `leftOut` keeper (D10); list, note, post, profile readers use them; only the keeper calls `leftOutTyped`.
  - `assistantDraft.ts` exports `draftMarks` (null if unbacked); only it calls `checkDraftedText` or reads `.unbacked`.
  - One `assistantWorkedOut.ts` function applies D2 for task, list, note, post, profile; `notWorked`, `onlyFiguresMarked` gone; `taskSuggested` filters no marks. Whole-value marks drop "Suggested"; figure marks keep it only for unowned text; lists only for unmarked items.
  - `buildProposal` (`assistant.ts`), `buildAdd` (`assistantNotes.ts`), `phraseAt` (`assistantNumbers.ts`), every edited function: 60 lines or fewer.
  - Only `assistantQuestion.ts` holds `was not understood`, in one builder notes use.
  - `titleMark` stays the only title marker.
  - `assistantText.ts` exports the one letters-digits word splitter for WordFit, Question, Month, `titleMark`.
- **Verify:**
  - `npm run typecheck`
  - `npm run lint:new`
  - `npx playwright test e2e/assistant-understands-free-wording-thermos-b1.spec.ts e2e/assistant-works-out-values-from-wording.spec.ts e2e/assistant-understands-free-wording-design.spec.ts e2e/assistant-drafts-blog-posts.spec.ts e2e/assistant-edits-profile.spec.ts e2e/assistant-writes-study-notes.spec.ts e2e/assistant-suggests-task-fields.spec.ts e2e/assistant-suggests-list-fields.spec.ts --workers=1` → all pass
- **Stop-if:** an existing test needs an edit.
- **Notes:** Tests call the assistant route; `[regression]` passes today.
  - B1-01: "add netflix, X a month, renews on the 3rd" (`sub-add`), X = HK$15, NZ$15, C$15, CA$15, 15 Hong Kong/Canadian/New Zealand dollars, 15 Egyptian pounds, 15 Indian rupees; any model currency → `ask` `"<sign or name>" was not understood. What is the currency of the subscription "Netflix"?`
  - B1-02 asks: "I earn HK$5000 a month" (`income-set`), "add a card called maybank in Hong Kong dollars" (`card-add`).
  - B1-03 `[regression]`: S$, A$ → SGD, AUD; `$15`, "15 dollars" → SGD Suggested; "15 pounds" → GBP.
  - B1-04: "set my headline to Grower of five farms", model "Grower of 5 farms" → mark "five", no `suggested`.
  - B1-05: project "Farm Planner: tracks five farms", description "Tracks 5 farms" → mark, not suggested.
  - B1-06 `[regression]`: description "A calm planner for 5 farms" → mark and suggested.

## Version history

| Version | Date | Change |
| --- | --- | --- |
| 7 (append) | 2027-01-02 | Step 10: thermos fix B1 |
