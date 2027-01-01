# Intent: A private study knowledge base in the admin panel

- **Slug:** `knowledge-base`
- **Owner:** Keith Lim, the site owner and its only user of this feature
- **Status:** ready

## 1. Goal

Give the owner a private place inside the admin panel to keep all their study notes, grouped by
course, and to ask questions of those notes and of their own blog posts. Each answer is written from
what the owner has written and says which notes or posts it came from. The owner is starting
university again and wants one trusted place to study from instead of paper and scattered apps.
Nothing about it is ever visible on the public site.

## 2. Business context

### 2.1 The problem today

The owner is starting university again. Their study notes today are on physical paper and scattered
across apps and files, and some do not exist yet. There is no single place that holds them, and no way
to ask a question and get an answer drawn from the owner's own notes. The owner's words: "a
centralized panel to store all my notes", only for the owner to see. The cost is time: finding what
was written and re-reading it before a test, with nothing connecting notes to each other or to the
owner's blog posts.

### 2.2 Why now, and what success looks like

Term is about to start, so the habit of keeping notes in one place is easiest to form now, before
material piles up in other tools.

A month into term the owner can ask a question about a topic they wrote down and get a correct answer
that points to their own note, within about 10 seconds. The owner also adds notes and asks questions
regularly during term, and no longer hunts across apps to find what they wrote.

### 2.3 Users and their situation

One user: the site owner, signed in to the admin panel, at a desk or on a phone, during term. They
write or paste notes after lectures and ask questions while revising. The notes are for private study.
Nobody else uses it. Visitors to the public site are not affected and cannot see any of it.

### 2.4 Business rules

- Only the owner, signed in with their own Google account, can see or use any part of the knowledge base.
- A note has a title, a course and its text, and stays until the owner deletes it; a delete asks for confirmation and is permanent.
- Notes come only from typing or pasting in the panel; the owner's blog posts, published and draft, are also searchable.
- Draft posts are used in answers and are labelled as drafts.
- An answer uses only the owner's own notes and posts and says which ones it used; when they do not cover the question, it says so and does not guess.
- Besides questions and answers, the owner can generate quiz questions or flashcards, and summaries, from their notes; these follow the same rule and cite their sources.
- An edited note replaces its old text, and a deleted note is gone from answers.
- The last 20 saves of each note are kept and the owner can restore one, as the panel already does elsewhere.
- The text of notes and posts and the owner's questions are sent to two outside services, Anthropic and DeepInfra, and nothing else is.
- Questions and answers are not saved; only a count of use is kept and shown to the owner.
- Cost is not limited by the app: the owner sees how much has been used and is never refused a question.

### 2.5 What happens when it goes wrong

The owner would treat any of these as unacceptable:

- **Notes visible to the public:** anyone outside the panel could read or find a note, a piece of one, or an answer.
- **A confident answer not backed by the notes:** an answer states something as fact that none of the owner's notes or posts say, with no way to tell. For someone studying, a wrong answer is worse than no answer.
- **A deleted or edited note still in answers:** old text keeps appearing after the owner changed or removed it.
- **A note lost or overwritten:** saving or searching damages or loses what the owner wrote.

## 3. Non-goals

- No importing of files, PDFs, slides or photos; notes come only from typing or pasting in the panel.
- Nothing visitor-facing: no public chat, public search or shared page, and no read-only view for anyone else.
- No self-hosted or local AI model; only outside AI services are used.
- No change to how the public site and the blog look, publish or read.
- No saved conversation history; questions and answers are not stored.
- No spending cap and no refusal of questions; usage is shown only.
- No answers from general knowledge outside the owner's notes and posts.

## 4. Pre-approved decisions

| Kind | What is approved | Why it is needed, and what it changes | Alternatives ruled out, and why | Cost or risk accepted |
| --- | --- | --- | --- | --- |
| New dependency | None. Both outside services are reached with plain web requests. | Keeps the site's package list unchanged. | Official client packages for either service; not approved, so anything that needs a new package stops the run. | None. |
| New environment variable | Two secret settings: `ANTHROPIC_API_KEY` (Claude) and `DEEPINFRA_API_KEY` (search service). Names only; the owner sets the values in Vercel for Production and SIT. | Each outside service needs its own key. | Keys in the repo or browser; never allowed. | Without a key set, the knowledge base shows a plain message and the rest of the panel is unaffected. |
| External service or provider | Anthropic's Claude API, default model Haiku, to write answers, quizzes, flashcards and summaries. DeepInfra, model `Qwen/Qwen3-Embedding-8B`, to turn text into searchable numbers (Anthropic offers no such service). Note text, post text and questions are sent to them under their data terms. | Answers need an AI model, and searching by meaning needs the second service. This is the one way data leaves the site. | Voyage AI and OpenAI for search (owner chose DeepInfra); Sonnet as the default answer model (Haiku chosen for speed and cost); a self-hosted model (ruled out). | Per-use charges with no cap, usage shown to the owner. A provider outage makes questions fail with a message until it returns. |
| Data store, sign-in or hosting change | Turn on Supabase's built-in vector search in the existing database and add tables for notes, their searchable pieces, saved note versions and usage counts. They reach the SIT and production databases through the existing database workflow. No new sign-in, hosting or separate service. | Searching by meaning needs numbers stored beside the text. | A separate vector database service; ruled out as another account and bill. | Larger database on the free plan; a paused Supabase project shows an error until restored. |
| Other choice the agent would otherwise guess | The agent may update the project's standing docs (`CLAUDE.md`, `Reference.md`, `docs/features/OVERVIEW.md`) to record the new settings, routes and rules so they stay true. Haiku is the approved default answer model. | The standing docs currently list seven settings and would otherwise become false. | Leaving the docs stale. | None. |

## 5. Hard constraints

- Only the owner (the verified Google account in `ADMIN_EMAIL`) can read or change anything in the knowledge base; a signed-out request, or one from any other account, is refused before anything is read, stored or sent to an outside service.
- No note text, searchable piece, question or answer is reachable from any public page, public address, feed or sitemap; a signed-out request for any of it is refused.
- An answer is written only from the owner's notes and posts; a question they do not cover gets an answer saying so, with no sources listed.
- Every source an answer lists opens the original note or post.
- After a note is edited, a question about it never shows the old text; after a note or post is deleted, it never appears in answers or source lists.
- Saving a note never loses or overwrites other content; if searching the note cannot be set up, the note is still saved and the owner sees that it is not yet searchable.
- The last 20 saves of each note are kept and a restore writes back through the normal save.
- Questions and answers are never stored; only a count of use is.
- Only note text, post text and the owner's question are sent to Anthropic and DeepInfra; no profile, image, experience, project, certification or tech stack content, and no email address, is sent.
- No API key or other secret is in the repo, the browser, a page or a log; the test run uses stand-ins and no real key.
- No new package is added and no other outside service is called.
- The public site is unchanged: public pages, the blog, feeds and the sitemap load no knowledge base or admin code and read no new data.
- Every knowledge base screen works at 375 pixels wide with no sideways scrolling and reads correctly in the light and dark themes using only the tokens in `globals.css`.

## 6. Definition of done

- [ ] Signed in as the owner, I can create a note with a title, a course and text, see it in a list of my notes, edit it, and delete it after confirming.
- [ ] After I save a note, a question that the note answers returns an answer that names that note, within a minute of saving.
- [ ] A question about something written in a published blog post, and one about something in a draft post, each return an answer that names that post; the draft is labelled as a draft.
- [ ] After I save, edit or delete a post in the Posts section, the knowledge base reflects the change within a minute.
- [ ] I can ask about one course only, or about everything, and a one-course question uses only that course's notes.
- [ ] Every answer lists the notes and posts it used, and each listed source opens the original.
- [ ] A question my notes do not cover gets an answer that says so, with no sources listed and no made-up content.
- [ ] After I change a statement in a note, asking about it uses the new text and never the old; after I delete a note, it no longer appears in any answer or source.
- [ ] I can generate quiz questions or flashcards for a course or topic, and a summary of a course or topic; each is drawn from my notes and cites them.
- [ ] After saving a note several times, I can see its earlier versions (up to the last 20) and restore one.
- [ ] The panel shows how many questions I asked today and this month.
- [ ] After I ask questions, no question or answer text is stored anywhere; only the counts.
- [ ] With the outside services answering instantly in the test run, an answer appears in under 3 seconds.
- [ ] If an outside service is down or a key is missing, I see a plain message, my notes are still saved, and no partial or garbled answer is shown.
- [ ] Signed out, or signed in with another Google account, every knowledge base request is refused and no note text appears.
- [ ] The public site, the blog, the feeds and the sitemap behave and look exactly as before, and none of them contains any note text.

## 7. Human-only items

- Create the Anthropic and DeepInfra accounts and API keys, and set `ANTHROPIC_API_KEY` and `DEEPINFRA_API_KEY` in Vercel for Production and SIT; the agent never enters a real secret.
- Confirm that the model `Qwen/Qwen3-Embedding-8B` is available on the DeepInfra account at the time of use, and that its price is acceptable.
- Check that both providers' data terms (what they keep, and whether they train on it) are acceptable for study notes; this is a judgement only the owner can make.
- Manual check with real keys: ask a real question about the owner's own course notes and judge that the answer is correct, cited, and arrives in about 10 seconds.
- Confirm the Supabase project can enable vector search, and merge the pull request into `develop`; the migration reaches production only through the existing workflow.

## 8. Notes for the agent

- Follow the precedents already in the panel: the owner check before any other work, the list and editor pattern, saved-versions history, confirm-before-delete, and the test stand-ins so no real provider is called in the test run.
- Knowledge base routes live under `/api/admin/*`, the only server route family allowed besides sign-in; admin code is never imported by a public page.
- The Posts section and its saving stay as they are; the knowledge base reads posts from the existing store and keeps in step with it. Drafts are included and labelled.
- Searching by meaning and by exact words together works better for course notes full of terms and codes than either alone; cutting notes along headings and naming each piece's heading path suits Markdown notes.
- Known pitfall: the chosen search model produces very long number lists (up to 4096 per piece), but the database's vector index supports only 2000 (or 4000 at half precision). Use a smaller size the model supports, or skip the index, since search over a few thousand pieces is fast without one. Store the model name and size with each piece so everything can be rebuilt.
- Qwen3 embedding models expect an instruction wording on the question side and none on the document side; follow the model's own documentation.
- Scale is one owner and hundreds to a few thousand notes; decide the simple way. Answers stream, and the hosting plan's function time limit applies.
- Save the note first and set up searching after, so a failure there never costs the note; offer a way to rebuild searching for everything.
- The standing rule in `docs/features/OVERVIEW.md` §2 item 9 (375 px, both themes, tokens only, no admin code on public pages) applies to every new screen.
