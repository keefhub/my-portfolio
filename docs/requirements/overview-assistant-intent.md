# Intent: An assistant in the Overview that makes panel changes from plain instructions

- **Slug:** `overview-assistant`
- **Owner:** Keith Lim (site owner)
- **Status:** ready

## 1. Goal

The owner can type a plain instruction into a chat in the admin panel's Overview, such as "add a task to finish the SIT checks by Friday, high priority, 3 points, tag infra" or "add my AWS Solutions Architect cert, issued March 2026", and the assistant prepares the complete change, fills every field the instruction implies in plain, specific wording, shows it, and saves it through the panel's normal saves once the owner approves. It covers tasks, the profile and list sections, blog posts and study notes, so routine panel edits take one sentence instead of a form.

## 2. Business context

### 2.1 The problem today

Every change in the panel means opening the right section, finding the entry and filling a form field by field. A task with tags, points, a due date and a checklist takes a dozen clicks; adding a certification or rewording a description means navigating to it first. The cost is time and friction on small, frequent edits.

### 2.2 Why now, and what success looks like

The panel now holds many sections (tasks, profile, lists, posts, notes), and the owner wants one place to drive them. Success: a routine edit (a new task with all its fields, a new cert, a changed description) is done from the Overview in one instruction plus one Approve, with the saved result needing no correction.

### 2.3 Users and their situation

The owner alone, signed in to the admin panel, on desktop or phone, several times a week. Visitors to the public site are affected only through what the owner later publishes.

### 2.4 Business rules

- Only the signed-in owner can use the assistant; it is never on a public page.
- Nothing is saved until the owner approves the exact change shown (create, edit or delete), field by field.
- A delete names exactly what will be deleted and happens only after the owner confirms it.
- The assistant never publishes; the public site changes only when the owner presses Publish.
- It can change tasks (every task field), the profile, experience, projects, certifications, tech stack, blog posts (as drafts) and study notes.
- Every save goes through the panel's existing saves, so their rules (validation, saved versions, searching set-up) apply unchanged.
- Text it writes is plain and specific to the instruction: no filler, no emoji, no invented facts, nothing the owner did not ask for.
- The owner's instruction and the records the assistant reads or changes are sent to Anthropic's Claude API, the provider Ask already uses, and nowhere else.
- Amended 2027-01-02: a value may be worked out from the owner's words and is then marked with those words; this replaces the exact-words rule (`assistant-understands-free-wording-intent.md` §4).

### 2.5 What happens when it goes wrong

The worst outcomes: a misheard instruction saved without the owner seeing it; the wrong entry changed or deleted; something published to the live site; invented details (a wrong date, a made-up cert) saved as fact; content or the key sent anywhere but Anthropic. A failed or unavailable assistant must leave every entry exactly as it was and say so plainly.

## 3. Non-goals

- Publishing, or anything that changes the public site directly.
- Changing images in the image library, Ask chats, usage counts, reminders or sign-in settings.
- Acting without the owner's approval, on a schedule, or on its own initiative.
- Any visitor-facing chatbot.

## 4. Pre-approved decisions

| Kind | What is approved | Why it is needed, and what it changes | Alternatives ruled out, and why | Cost or risk accepted |
| --- | --- | --- | --- | --- |
| New dependency | None | The existing Anthropic calls use `fetch`; no library is needed | — | — |
| New environment variable | None | Reuses `ANTHROPIC_API_KEY` | — | — |
| External service or provider | Anthropic's Claude API, model Claude Sonnet 5.5 (`claude-sonnet-5-5`), for the assistant only; Ask stays on its current model | Filling every field correctly across several steps and writing plain text needs a stronger model than Haiku | Claude Haiku 5.5: cheaper but more likely to miss fields or need a second try | Higher per-message cost than Haiku (cents per day for one owner); the instruction and the records involved are sent to Anthropic |
| Data store, sign-in or hosting change | None | | | |
| Other choice the agent would otherwise guess | None | | | |

## 5. Hard constraints

- The assistant and its route are owner-only: a signed-out or non-owner request is refused before anything is read or sent.
- No entry is created, changed or deleted until the owner presses Approve on that exact change.
- A delete happens only after the owner confirms the named item.
- The assistant never calls Publish and no public page, feed or sitemap changes until the owner presses Publish.
- Every save goes through the existing owner-only save routes and services; no direct database write bypasses their rules.
- Only Anthropic receives the instruction or content; `ANTHROPIC_API_KEY` is never sent to the browser or logged.
- Nothing outside §2.4's sections is changed (images, Ask chats, usage counts, reminders, settings).
- When the answer service is unavailable or answers badly, nothing is saved and the owner sees a plain message.
- No public page loads the assistant's code.

## 6. Definition of done

- [ ] Signed in as the owner, typing "add a task <title> due <day>, high priority, 3 points, tag <tag>" in the Overview chat shows a proposed task with those fields filled; after Approve it appears on the Tasks board with exactly those values.
- [ ] Typing an instruction to add a certification shows the proposed entry; after Approve it is in the Certifications list in the panel, and the public site does not show it until Publish is pressed.
- [ ] Typing an instruction to change a named entry's description shows the old and new text; after Approve the entry holds the new text and a saved version of the old one exists.
- [ ] Rejecting a proposed change leaves every entry unchanged.
- [ ] An instruction to delete a named task shows that task; it is deleted only after confirmation, and is untouched if cancelled.
- [ ] A blog post created through the assistant is a draft and is not on `/blog/` until Publish.
- [ ] A study note created through the assistant appears in the Knowledge base under its course.
- [ ] A signed-out or non-owner request to the assistant's route is refused and nothing is sent to Anthropic.
- [ ] With the answer service unavailable, the chat shows a plain message and nothing changes.
- [ ] Nothing in the assistant's proposed text for the scripted instructions contains emoji or text beyond what the instruction gives (checked against the stand-in answer service).

## 7. Human-only items

- Judging, on the live panel, that real proposals read as plain and unslopped (the tests use a stand-in answer service).
- Watching the Anthropic bill after the first weeks.
- `ANTHROPIC_API_KEY` is already set by the owner in Vercel; no new secret.

## 8. Notes for the agent (optional)

- Inferred, not said: problem, why now and users (§2.1–2.3) are drawn from the owner's request; the non-goals in §3 beyond "never publish" are inferred from "control everything" meaning the content sections the owner chose.
- Follow the Ask area's precedent for the stand-in answer service in tests (`stand-in:` settings in `playwright.config.ts`) and for how the Anthropic call is made in `src/lib/server/answer.ts`.
- The chat itself need not be stored; keep it in the open page unless a slice needs otherwise, and record the choice as `[auto]`.
- This is a large goal; expect several slices (the chat and approval flow first, then one slice per family of sections).
