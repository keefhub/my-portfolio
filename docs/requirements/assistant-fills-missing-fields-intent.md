# Intent: The Overview assistant fills in what the owner left out, like a secretary

- **Slug:** `assistant-fills-missing-fields`
- **Owner:** Keith Lim (site owner)
- **Status:** ready

## 1. Goal

When the owner asks the Overview assistant to add or change something in any section it covers (tasks, certifications, experience, projects, tech stack, profile, blog drafts, study notes, subscriptions), the assistant fills in the fields the owner left out with sensible suggestions, as accurately as it can, marks them as suggested, asks one short question when a missing detail cannot be guessed safely, and lets the owner adjust the proposal by replying in the chat before approving. The point is that the owner no longer has to think about what to write and type: one short instruction and a reply or two give a complete, correct entry.

## 2. Business context

### 2.1 The problem today

The assistant leaves every field the owner did not type empty (the earlier rule "no invented facts, nothing the owner did not ask for"), and each message is handled on its own with no back-and-forth. "Add a task to renew the domain" gives a bare title: no description, priority, points, tags or checklist. The owner still has to think up and type every detail, or open the form afterwards, which defeats the assistant's purpose.

### 2.2 Why now, and what success looks like

The assistant now covers every content section, so the missing piece is how much it does per instruction. Success: a one-line instruction produces a proposal with every judgement field sensibly filled, and the owner approves it as is or after one or two chat replies, without opening the section's form.

### 2.3 Users and their situation

The owner alone, signed in to the admin panel's Overview, on desktop or phone, several times a week. Visitors are affected only through what the owner later publishes.

### 2.4 Business rules

- Fields the owner left out that are a matter of judgement (wording such as a description, excerpt or detail lines; a task's priority, points, tags chosen from the existing board tags, checklist steps and a sensible due date; similar judgement fields in every other section) are filled by the assistant as suggestions.
- Every suggested value is visibly marked as suggested on the proposal, apart from what the owner typed.
- Facts the owner did not give are never invented: links, badge paths, prices, currencies, renewal days, real-world dates (issue dates, job months), email addresses, names of certifications, companies or people. When one is needed to save and cannot be left empty, the assistant asks one short question instead of guessing.
- When the owner's instruction is ambiguous (which entry they mean, which section), the assistant asks one short question before proposing.
- After a proposal is shown, the owner can reply in the chat ("make it high priority", "drop the checklist") and the same proposal is updated; nothing is saved until Approve.
- Every existing rule of the assistant still holds: owner-only, nothing saved before Approve, a delete only after confirmation, never publishes, blog posts only as drafts, saves only through the panel's existing saves.
- To fill task fields well, the assistant may send Anthropic a summary of up to 30 recent tasks (title, priority, points, tags) and the board's column and sprint names, in addition to the tag names, the date and the owner's messages. Task descriptions, notes, checklists, time entries and links are never sent.
- The chat (including earlier turns sent back for a follow-up) is kept only in the open page; it is never stored, logged or published.
- Amended 2027-01-02: a value may be worked out from the owner's words and is then marked with those words; this replaces the exact-words rule (`assistant-understands-free-wording-intent.md` §4).

### 2.5 What happens when it goes wrong

The worst outcomes: a guessed value saved as if the owner had said it, without the owner seeing it marked; an invented fact (a wrong link, price or date) saved; a follow-up applied to the wrong proposal or entry; something saved or published without Approve; more of the owner's content sent to Anthropic than the summary above. A failed or unavailable assistant leaves every entry as it was and says so plainly.

## 3. Non-goals

- Editing fields directly on the proposal card (the owner adjusts through chat replies, or in the section's form after saving).
- Storing or listing past assistant chats.
- Sending Anthropic the content of other sections (existing posts, notes, entries) to shape suggestions; only the task summary in §2.4 is added.
- Proposing several changes from one instruction, or acting without an instruction.
- Publishing, images, Ask chats, usage counts, reminders or sign-in settings.

## 4. Pre-approved decisions

| Kind | What is approved | Why it is needed, and what it changes | Alternatives ruled out, and why | Cost or risk accepted |
| --- | --- | --- | --- | --- |
| New dependency | None | | | |
| New environment variable | None | Reuses `ANTHROPIC_API_KEY` | | |
| External service or provider | Send Anthropic (the assistant's existing model, Claude Sonnet 5.5) a summary of up to 30 recent tasks (title, priority, points, tags) and the board's column and sprint names, and the earlier turns of the open chat for a follow-up | Guessing tags, points and wording the way the owner usually does needs examples; follow-up replies need the earlier proposal | Tag names only (today): generic guesses | Task titles and the chat's earlier turns leave the site for Anthropic; a little more cost per message |
| Data store, sign-in or hosting change | None | The chat stays in the open page | | |
| Other choice the agent would otherwise guess | Replace the earlier rule "leave every field the instruction does not state empty" (overview-assistant intent §2.4) with the rules in §2.4 here | The owner ruled that judgement fields are filled for every section | Fill only on request | Suggestions may be off; they are marked and need Approve |

## 5. Hard constraints

- No entry is created, changed or deleted until the owner presses Approve on that exact proposal; a delete still needs its separate confirmation.
- Every value the owner did not type is marked as suggested on the proposal card.
- The assistant never invents a link, badge path, price, currency, renewal day or month, issue date, job month, email address, or the name of a certification, company or person; such a field is left empty, taken from the owner's words, or asked about.
- Suggested task tags are only existing board tags.
- Only Anthropic receives anything, and beyond the tag names, the date and the owner's messages it receives only the task summary of §2.4 and the open chat's earlier turns; task descriptions, notes, checklists, time entries, links, and the content of posts, notes, entries and subscriptions are never sent for suggestions.
- The assistant route stays owner-only: a signed-out or non-owner request is refused before anything is read or sent.
- The assistant never publishes, and a blog post it adds is always a draft.
- The chat is never stored or logged.
- When the answer service is unavailable or answers badly, nothing is saved and the owner sees a plain message.

## 6. Definition of done

- [ ] Typing "add a task to renew the domain" shows a proposal with the title plus a suggested description, priority, points, checklist and (where they fit) existing tags, each marked as suggested; after Approve the task is on the board with those values.
- [ ] Replying "make it urgent and drop the checklist" after a task proposal shows the same proposal updated with priority urgent and no checklist; nothing is saved until Approve.
- [ ] An add instruction for each of experience, projects, tech stack, profile, blog draft and study note shows its judgement fields filled and marked as suggested; a subscription add suggests the tidied name and, when the owner gave none, a monthly billing period, both marked as suggested; a certification add (whose fields are all facts) shows only what the owner typed.
- [ ] Adding a subscription without a price makes the assistant ask for the price; answering it in the chat gives a complete proposal; no price is guessed.
- [ ] Adding a certification without a link gives a proposal with no link; no link, badge or date appears that the owner did not type.
- [ ] A change instruction naming an entry that matches two entries makes the assistant ask which one, and the reply picks it.
- [ ] Rejecting a proposal, or closing the page mid-conversation, leaves every entry unchanged.
- [ ] A suggested task tag is always one of the board's existing tags.
- [ ] The request sent to the answer service carries at most 30 task summaries (title, priority, points, tags) and never a task's description, notes, checklist or time (checked against the stand-in answer service).
- [ ] A signed-out or non-owner request to the assistant route is refused and nothing is sent to Anthropic.
- [ ] With the answer service unavailable, the chat shows a plain message and nothing changes.

## 7. Human-only items

- Judging on the live panel that real suggestions are accurate and useful (the tests use a stand-in answer service).
- Watching the Anthropic bill after the change.
- `ANTHROPIC_API_KEY` is already set; no new secret.

## 8. Notes for the agent (optional)

- Owner ruling after the read-back (2026-12-14): sections whose fields are all facts are exempt from suggestions; a subscription's billing period defaults to monthly as a marked suggestion; a certification gets no suggested field (§6 line 3 amended).
- Inferred, not said: §2.1–2.3, the non-goals in §3, the exact list of never-invented facts, and the 30-task limit were proposed by the agent; the owner chose "judgement fields, for every section", "follow-up replies" and "it asks when unsure", "every section", and "send recent task summaries".
- The earlier assistant intent (`docs/requirements/overview-assistant-intent.md`) and its slices are the precedent: the prompt lives in `src/lib/server/answer.ts`, the chat in `src/app/components/admin/AssistantChat.tsx`, the per-section proposal builders in `src/lib/server/assistant*.ts`. Amend its standing rules in `CLAUDE.md` where this intent changes them (what is sent to Anthropic, empty-by-default).
- Dates: keep the rule that the model never works out a date itself; a suggested due date is given as a weekday or relative day and resolved on the server.
- Large goal: expect slices such as the follow-up conversation, the "asks when unsure" turn, suggested fields for tasks (with the task summary), then the other sections.
