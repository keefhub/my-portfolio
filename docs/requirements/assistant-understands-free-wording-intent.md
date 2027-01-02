# Intent: The assistant understands free wording and drafts from points

- **Slug:** `assistant-understands-free-wording`
- **Owner:** Keith Lim
- **Status:** ready (confirmed by the owner on 2027-01-02)

## 1. Goal

The owner can talk to the Overview assistant the way they would talk to a person, with loose names, typos, number words, currency words and relative dates, and get a correct proposal or a short, useful question back. Given rough points, it writes the full entry. This is one behaviour, the same in every part of the panel the assistant touches: tasks, certifications, experience, projects, tech stack, profile, blog posts, study notes, subscriptions, subscription tags, spending cards, income, monthly spending, friend repayments, and the questions it answers. The model does the understanding, and no fixed list of accepted words decides whether a message is taken. Today many ordinary messages are refused unless they repeat the exact words, figures and titles the panel stores.

## 2. Business context

### 2.1 The problem today

The assistant often answers "could not prepare that, try rewording it" to messages a person would understand. Checked on the current code: "fifteen a month", "15 ringgit a month", a misspelt name, "for last month" and "1.2k" are all refused, "dentist appt" does not find "Book dentist appointment", and a study note is refused when it is lightly reworded. The owner asked it to add a new work experience and it could not: checked on the current code, "since March 2025" is refused because "since" is not on a list of words for a current job, and so are "last March", "Mar 25", "swe" for software engineer, a company name with its capitals and full stops tidied, and "three people" or "by half" written as a figure. The same checks refuse everyday wording in every other section: a project title with a typo fixed, "js" for JavaScript, a certification's short name written out, "five years" written as a figure in the profile, a blog draft with numbered steps, "5k a month" as income, "twenty" as a repayment, a misspelt card or tag name, and questions about "last month" or "this month". Only adding a task takes free wording. It also cannot move or finish a task, answer a question about tasks, or follow up on a change that was just approved. The owner has to retype in a fixed form or open the section and do it by hand.

### 2.2 Why now, and what success looks like

The assistant now covers every content section, so stiffness of wording is what limits its use. Success: the owner's first wording leads to a correct proposal, a correct answer or one short question, and "try rewording it" becomes rare.

### 2.3 Users and their situation

The owner only, signed in to the admin panel on a phone or a computer, typing short messages quickly. No visitor sees or is affected by it until the owner presses Publish.

### 2.4 Business rules

- The same rules hold in every section and for adding, changing, deleting and asking: no section is stricter, words its replies differently or lacks a rule below, except where its entries have nothing to draft.
- A message is never refused because of the words it uses. Wording that is understood leads to a proposal, and doubt leads to a question or a mark on the card.
- From rough points the assistant drafts the whole entry in clear, professional wording. This holds wherever an entry has text to write: tasks, experience entries, projects, tech stack categories, the profile, blog post drafts and study notes. Certifications, subscriptions, tags, cards, income, spending and repayments hold facts only: there the assistant tidies the wording, works out the facts and asks for what is missing.
- Every point the owner gives is used in the draft, or the assistant says which one it left out.
- A draft may reword, order and join the points. It may not add an achievement, figure, name, tool, date or link the owner did not give.
- When a needed fact is missing, the assistant asks for every missing one in one short question and keeps the points already given, so that the owner never types them again.
- The owner can adjust a draft in the chat ("shorter", "more formal", "drop the last point") and gets the full draft back with that change.
- Points may be pasted in as a long message, such as a section of a CV.
- A value may be worked out from the owner's own words: a number word ("fifteen"), a shortened number ("1.2k"), a currency word or symbol ("ringgit", "S$"), a relative month or day ("last month"), a short form, or an obvious typo.
- Every fact that was worked out rather than copied (a name, number, date, month or currency) is marked on the proposal card together with the owner's words it came from. Drafted wording carries the existing "Suggested" mark.
- A needed fact the owner's words do not give (a price, a renewal day, a company, a start month, an email address, a link) is still asked about and never guessed.
- The existing defaults stay as they are: SGD when no currency is given, and the current Singapore month when no month is given, each marked "Suggested".
- An existing entry may be named loosely (typos, short forms, another word order, part of the title). The site finds it itself, and the proposal shows the entry's full stored name.
- When several entries could be meant, or the only match is weak, the assistant asks which one with a short list instead of refusing or picking one.
- When something cannot be worked out, the reply says which part was not understood and asks for it, instead of a general "try rewording it".
- After a change is approved, the next messages may refer to it ("now make it high priority", "also tag it work"), and lead to a new proposal of their own.
- The owner can ask to move a task to a column or to mark it finished. The proposal shows the old and the new column, and says so when finishing a repeating task will create its next copy.
- The owner can ask about tasks: what is overdue, due today, due this week or in progress, what is in a named column, and when a named task is due. The answer is written by the site from the current board.
- A long draft is not reported as "not available". If a reply is still too long, the assistant says that it is too long and what to do.
- One message leads to at most one proposed change; when more was asked for, the assistant says what it left out.

### 2.5 What happens when it goes wrong

The worst outcome is a wrong change that looks right: a misread amount or month, or a change or a delete of the wrong entry. Worked-out values are therefore marked, the full stored name is always shown, doubt leads to a question, and nothing is saved without Approve. The second worry is stored personal or money data reaching an outside service.

## 3. Non-goals

- Several proposed changes from one message, or approving changes in bulk.
- Sending more stored data to Anthropic so that it can match names by meaning.
- Undoing an approved change from the chat (saved versions stay where they exist today).
- Keeping or listing past assistant chats after the page is left or reloaded.
- Voice input.
- Publishing, images, Ask chats, usage counts, reminders or sign-in settings.
- Questions about sections other than Tasks and Subscriptions.
- A change to Ask, Study or Summary.
- Rewording text that is already saved when the owner does not paste or retype it, because that text would have to be sent to Anthropic.

## 4. Pre-approved decisions

| Kind | What is approved | Why it is needed, and what it changes | Alternatives ruled out, and why | Cost or risk accepted |
| --- | --- | --- | --- | --- |
| New dependency | None | | | |
| New environment variable | None | | | |
| External service or provider | None new. The existing assistant service and model stay | | Sending the titles of stored entries to Anthropic (the owner chose matching on the site) | A name that shares no words with the stored title is not found |
| Data store, sign-in or hosting change | None | | | |
| Other choice the agent would otherwise guess | Replace the rule "a value must appear in the owner's message exactly as typed" with "a value may be worked out from the owner's words, and is then marked with those words" | The exact-words rule is the main reason everyday wording is refused | Asking each time a value is worked out; showing it without a mark | A worked-out value may be wrong; it is marked and needs Approve |
| Other choice the agent would otherwise guess | Allow longer messages from the owner and longer assistant replies | Pasted points can exceed the present message limit, and long drafts can be cut off and then shown as "not available" | Keeping the present limit | A slightly higher cost and a longer wait for a long draft |

## 5. Hard constraints

- No entry is created, changed, moved, finished or deleted until the owner presses Approve on that exact proposal, and a delete still needs its separate confirmation.
- Every fact that was worked out rather than copied is marked on the card with the owner's words it came from.
- A draft never contains an achievement, figure, tool, name, date or link that the owner's words do not give.
- A price, amount, currency, date, month, link, email address, company or person the owner's words do not give is never invented.
- A change, move or delete proposal always shows the full stored name of the entry it acts on.
- When more than one entry fits equally well, no proposal is made until the owner has picked one.
- No stored data is sent to Anthropic or any other outside service beyond what the assistant sends today (tag names, the date, the summary of 30 recent tasks, column and sprint names, the owner's messages and the open chat's earlier turns).
- Answers about tasks are written on the site from data read fresh for that question, and change nothing.
- The assistant never publishes, and no public page changes until the owner presses Publish.
- The assistant stays owner-only: a signed-out or non-owner request is refused before anything is read or sent.
- The assistant's request itself writes nothing; every save goes through a section's existing owner-only save.
- Messages that work today still lead to the same proposals.

## 6. Definition of done

- [ ] For each of the fourteen kinds of content named in §1, an add or set message, a change message and, where deleting exists, a delete message in free wording (a typo, a short form, a number in words and a relative date, where they apply) gives the right proposal or one question, and none gives a refusal.
- [ ] The mark for a worked-out value, the question for a missing fact, the "which one" question and the reply for an unclear part look and read the same in every section.
- [ ] "add js to front end" proposes JavaScript in the category "Frontend"; "passed my aws saa" proposes the certification with its full name marked; "I now earn 5k a month" proposes an income of 5,000; "jo paid me back twenty on dbs" proposes a repayment of 20; "delete my dbs altitute card" shows the card "DBS Altitude".
- [ ] "what did I spend on dbs last month" and "what's left over this month" are answered.
- [ ] "add my new job, swe at acme pte ltd since March 2025, built a dashboard, led three people, cut report time by half" gives one experience proposal with a title, company, start month, current job, a description and detail lines that cover all three points.
- [ ] The same job written with "last March", "Mar 25" or "I joined in March 2025 and I'm still there" gives the right start month and a current job.
- [ ] The same points with no start month lead to one question for it, and answering only with the month gives the full proposal with every point kept.
- [ ] "make the description shorter" after that proposal gives the full entry again with only the description changed.
- [ ] A draft that holds a figure, tool or link with no basis in the owner's message shows it as a problem that must be settled before Approve, and never as an ordinary value.
- [ ] Rough points for a project, a profile paragraph, a blog post and a study note each give a full draft.
- [ ] A pasted message of about one page of points gives a proposal.
- [ ] "I just signed up for netflix, fifteen a month, comes out on the 3rd" gives a subscription proposal with the price 15, marked as worked out from "fifteen".
- [ ] "add netflix, 15 ringgit a month, renews on the 3rd" gives a proposal in MYR, marked as worked out from "ringgit".
- [ ] "I spent 1.2k on DBS last month" gives a proposal of 1,200 for that card in the previous Singapore month, with both values marked.
- [ ] A subscription message with no price still leads to a question about the price, and no proposal.
- [ ] "delete dentist appt" finds the task "Book dentist appointment" and shows that full title before anything can be approved.
- [ ] A misspelt name or a changed word order finds the right entry in every section the assistant covers.
- [ ] A follow-up that adjusts an open or just approved proposal works in every section.
- [ ] A loose name that fits two entries leads to a question listing both, and an answer to it leads to the right proposal.
- [ ] A message that cannot be worked out gets a reply that names the missing or unclear part.
- [ ] After a task proposal is approved, "now make it high priority" gives a proposal to change that same task.
- [ ] "I'm done with the dentist appointment" gives a proposal to move the task to the done column, and after Approve the board shows it finished with today's Singapore date.
- [ ] "Start the report" gives a proposal to move that task to a column of work in progress, or a question when the column is unclear.
- [ ] "What's due this week?" lists the same tasks as the Overview's My tasks card counts for that week, and changes nothing.
- [ ] A long blog draft or study note gives a proposal, and a reply that is still too long gives a message that says so.
- [ ] A message that asks for two changes gives one proposal and a line that says what was left out.

## 7. Human-only items

- Trying about 20 messages in the owner's own words in SIT with the real Anthropic key: the automated tests use scripted replies and cannot show how well the real model understands.
- Watching the Anthropic bill after the change.
- Merging the pull request.

## 8. Notes for the agent (optional)

- Said by the owner: it "needs to understand free form of words, not just from a specific library" and must "accept my words and help me draft the full experience based on the points given". The owner then asked to extend it beyond work experience: "It should be consistent for all the components where the assistant touches".
- Said by the owner: instructions should be picked up "in more free form rather than too structured"; worked-out values are shown and marked; matching happens on the site; follow-ups after Approve, moving and finishing tasks, questions about tasks and long replies are included.
- The owner skipped the question about several changes from one message, so the earlier ruling (one change at a time) stands.
- The fixed word lists and exact-words checks are the cause; adding more words to them does not meet this goal. Each section has its own copy of such checks, so the consistent result needs one shared rule that every section uses, and a section added later must get it too.
- Inferred, not said: §2.1 to §2.3, the remaining rules in §2.4, the non-goals, and the exact list of task questions.
- This goal amends the exact-words rules of `overview-assistant-intent.md`, `assistant-fills-missing-fields-intent.md` and `assistant-manages-all-subscriptions-intent.md`; amend the standing documents where they become false.
- Older assistant tests that require a refusal for wording this goal now accepts are expected to change; the safety checks they hold (nothing invented, nothing saved without Approve) are not.
- The test stand-in for the answer service does not apply the real service's "reply was cut off" check, so the long-reply case needs the stand-in to report it.
- The model never works out a calendar date itself; the site does, in Singapore days.
