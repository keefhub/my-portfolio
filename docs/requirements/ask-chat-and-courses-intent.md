# Intent: Ask as a saved chat, with several courses

- **Slug:** `ask-chat-and-courses`
- **Owner:** Keith Lim, the site owner and the only user of the knowledge base
- **Status:** ready

## 1. Goal

Make the knowledge base's Ask area work like a Claude chat. The owner asks in one ongoing conversation where a follow-up question builds on the turns before it, answers appear word by word as they are written, and past conversations are saved so the owner can reopen and continue them later. The owner can also limit a question to several courses at once by picking them from a searchable list. The aim is to study by conversation instead of firing one-off questions that are lost when the page closes.

## 2. Business context

### 2.1 The problem today

The Ask area answers one question at a time. Each new answer replaces the last, so a follow-up such as "explain the second point more simply" means retyping the whole context. Nothing is kept: when the page closes, every question and answer is gone, and the owner cannot look back at an explanation that helped. The course filter takes one course or all of them, so a question that spans two related courses either misses one or pulls in everything, blog posts included. The cost is study time: re-asking, retyping and re-reading.

### 2.2 Why now, and what success looks like

The knowledge base is live and in use this term. The owner has found that studying is a back-and-forth, and the single-answer screen gets in the way of that.

Success: the owner holds a conversation of several turns about a topic, and the follow-ups are answered correctly without restating the topic. A week later the owner reopens that conversation from a list and carries on from where they stopped. A question limited to two chosen courses uses only those two courses' notes.

### 2.3 Users and their situation

One user: the site owner, signed in to the admin panel, at a desk or on a phone, while revising during term, several times a week. Nobody else uses the knowledge base. Visitors to the public site are not affected and can see none of it.

### 2.4 Business rules

- Only the owner, signed in with their own Google account, can see, use, open or delete a conversation.
- Ask conversations (the questions, the answers, the sources they listed and the courses chosen) are stored in the owner's private database and kept until the owner deletes them. A delete asks for confirmation and is permanent.
- Quiz, flashcard and summary results are still never stored. The usage count still records no wording.
- A follow-up builds on the earlier turns of the same conversation. Only the most recent turns, up to a fixed cap, are sent with it, so the cost of one question stays bounded.
- For a follow-up, the earlier questions and answers of the same conversation are sent to Anthropic with the new question. Nothing else new leaves the site, and Anthropic and DeepInfra stay the only outside services.
- An answer is still written only from the owner's notes and posts. It lists the notes or posts it used. When they do not cover the question, it says so.
- The owner can pick any number of courses for a question. With courses picked, only those courses' notes are used and blog posts are not. With none picked, all notes and posts are used.
- The multi-course choice applies to the Ask area only. The Study area keeps its single course choice.
- Every answered question, follow-ups included, counts as one question in the usage count. The owner is never refused a question because of cost.

### 2.5 What happens when it goes wrong

The owner would treat any of these as unacceptable:

- **A saved conversation seen by others:** anyone signed out, any other Google account, or any public page can read a saved conversation or any part of one.
- **A conversation lost or cut short:** a question and an answer the owner saw finished on screen are missing or partial when the conversation is reopened.
- **Answers outside the chosen courses:** with courses picked, an answer uses a note from a course the owner did not pick, or uses a blog post.
- **A deleted conversation lingers:** after the owner deletes a conversation and confirms, it can still be opened or still appears in the list.

## 3. Non-goals

- No multi-course choice in the Study area (quiz, flashcards, summary); it keeps its single course choice.
- No storing of quiz, flashcard or summary results.
- No sharing or exporting of a conversation, and no public or read-only view of one.
- No answers from general knowledge outside the owner's notes and posts, follow-ups included.
- No change to how notes are written, saved, searched or versioned, and none to the Posts section.
- No spending cap and no refusal of questions; usage is shown only.
- No change to how the public site and the blog look, publish or read.

## 4. Pre-approved decisions

| Kind | What is approved | Why it is needed, and what it changes | Alternatives ruled out, and why | Cost or risk accepted |
| --- | --- | --- | --- | --- |
| New dependency | None. The searchable course list, the chat and the word-by-word answer are built with what the site already has. | Keeps the site's package list unchanged. | A dropdown or chat package; not approved by the owner, so anything that needs a new package stops the run. | None. |
| New environment variable | None. The existing `ANTHROPIC_API_KEY` and `DEEPINFRA_API_KEY` are reused. | No new outside service. | None. | None. |
| External service or provider | No new provider. Anthropic now also receives the earlier questions and answers of the same conversation, the most recent turns only, up to a fixed cap the agent picks (about the last 10 turns), and streams the answer back word by word. | Follow-ups need the earlier turns, and the owner wants answers to type out like a chat. | Sending the whole conversation every time; the owner chose a cap so cost stays bounded. | A follow-up costs more than a fresh question. Turns older than the cap are not remembered in a very long conversation. |
| Data store, sign-in or hosting change | One new table (or a pair, conversations and their turns) in the existing Supabase database for saved Ask conversations. It is created by a new migration through the existing database workflow and on first use, as the other knowledge base tables are. No new sign-in, hosting or service. | Conversations must survive closing the page. | Keeping conversations in the browser only; ruled out because the owner reopens them on another device. | A slightly larger database on the free plan. A paused Supabase project shows an error until restored. |
| Other choice the agent would otherwise guess | The agent amends the standing docs (`CLAUDE.md`, `Reference.md`, `docs/features/OVERVIEW.md` §2 items 12 and 14, and the knowledge-base intent's "never stored" wording only by reference) to the ruling in §2.4, so they stay true. | The standing rules say questions and answers are never stored, which this goal reverses on purpose (owner ruling, 2026-12-06). | Leaving the docs stale. | None. |

## 5. Hard constraints

- Only the owner (the verified Google account in `ADMIN_EMAIL`) can list, open, continue or delete a conversation. A signed-out request, or one from any other account, is refused before anything is read, stored or sent to an outside service.
- No saved question, answer or conversation title is reachable from any public page, public address, feed or sitemap.
- A question and answer that finished on screen are saved in full and in order, and reopening the conversation shows exactly them with the sources they listed.
- An answer that fails or is cut off partway is never saved as a finished answer. The owner sees a plain message, and the question can be asked again.
- With one or more courses picked, an answer uses only notes from those courses and no blog post, and every source it lists belongs to a picked course.
- After the owner deletes a conversation and confirms, it no longer appears in the list and cannot be opened.
- A follow-up sends Anthropic no more than the fixed cap of earlier turns from the same conversation, and never turns from another conversation.
- Only note text, post text, the owner's questions and the earlier questions and answers of the same conversation are sent to Anthropic and DeepInfra. No profile, image, experience, project, certification or tech stack content and no email address is sent.
- Quiz, flashcard and summary results are never stored, and the usage count stores no wording.
- No new package is added and no other outside service is called. No API key or secret is in the repo, the browser, a page or a log, and the test run uses stand-ins.
- The public site is unchanged: public pages, the blog, feeds and the sitemap load no knowledge base or admin code and read no new data.
- Every new or changed screen works at 375 pixels wide with no sideways scrolling, and reads correctly in the light and dark themes using only the tokens in `globals.css`.

## 6. Definition of done

- [ ] In the Ask area I can type to filter the course list, pick two or more courses, and ask. The answer uses notes from only those courses, and every source listed belongs to one of them.
- [ ] With courses picked, a question about something only in a blog post or in an unpicked course gets the "not covered" reply.
- [ ] With no course picked, a question can still be answered from any note or blog post, as before.
- [ ] I can ask a question, then a follow-up that refers to it without restating it ("explain that more simply"), and the follow-up is answered in the same conversation below the first.
- [ ] An answer appears word by word while it is being written, and its sources appear when it finishes.
- [ ] I can start a new conversation, and its first question does not use the turns of the previous one.
- [ ] After I close and reopen the panel, my past conversations appear in a list. Opening one shows every question and answer in order with their sources, and I can ask a further follow-up in it.
- [ ] I can delete a conversation after confirming. It disappears from the list and cannot be opened again.
- [ ] If the answer service fails partway, I see a plain message, no partial answer is saved, and the conversation's earlier turns are unchanged.
- [ ] Each answered question, follow-ups included, adds one to the day's question count.
- [ ] Signed out, or signed in with another Google account, every conversation request is refused and no conversation text appears.
- [ ] The Study area still offers a single course choice and stores nothing, and the public site, blog, feeds and sitemap look and behave as before.

## 7. Human-only items

- Merge the pull request into `develop`. The new table reaches SIT and production only through the existing database workflow.
- Manual check with real keys: hold a three-turn conversation about real course notes, and judge that the follow-ups are understood and the answers are correct, cited and type out word by word.
- Judge whether the turn cap feels right in real use (long enough that follow-ups work, short enough that cost is acceptable), and ask for a change if not.

## 8. Notes for the agent

- Source decomposition: `docs/requirements/ask-chat-and-courses.md` (owner-approved 2026-12-06), with three slices in order: `ask-several-courses`, `ask-follow-ups-in-a-chat`, `saved-ask-conversations`. Use it as the starting point for discovery.
- Follow the panel's precedents: the owner check before any other work, confirm-before-delete, the table created by a migration and on first use, test stand-ins so no real provider is called, and the e2e specs of the existing Ask slices updated where the screen changes.
- Retrieval for a follow-up must still find the right notes when the follow-up alone is vague ("what about the second one?"). Search with the follow-up plus enough of the recent turns, not the follow-up alone.
- Streaming runs inside the hosting plan's function time limit. The answer is saved only once it has finished. A failure partway shows a plain message.
- Scale is one owner and tens to hundreds of conversations. Decide the simple way: no paging, no search within conversations unless a slice needs it, and no concurrency handling beyond "the last save wins".
- How a conversation is named in the list, whether its course choice can change between turns, and what a reopened conversation shows for a source that was deleted since are the agent's to decide (`[auto]`).
- The standing rule in `docs/features/OVERVIEW.md` §2 item 9 (375 px, both themes, tokens only, no admin code on public pages) applies to every new or changed screen.
